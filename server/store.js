// Everything that's kept: people, who was invited, their boards, what they uploaded, and running games (so a restart doesn't end one).
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const SESSION_MS = 60 * 24 * 3600_000;
const hash = (secret) => createHash('sha256').update(secret).digest('hex');
const newId = () => randomBytes(12).toString('base64url');

export class Store {
  #db;
  #ready = new Map();

  constructor(file) {
    this.#db = new DatabaseSync(file);
    this.#db.exec(`
      PRAGMA busy_timeout = 2000;
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, subject TEXT NOT NULL UNIQUE, email TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS members (user TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, allowed INTEGER NOT NULL, since INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (secret TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS boards (
        id TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, body TEXT NOT NULL,
        version INTEGER NOT NULL, changed INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS boards_by_user ON boards (user, changed);
      CREATE TABLE IF NOT EXISTS media (
        file TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, bytes INTEGER NOT NULL, created INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS results (
        id TEXT PRIMARY KEY, board TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, played INTEGER NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS results_by_board ON results (board, played);
      CREATE TABLE IF NOT EXISTS games (code TEXT PRIMARY KEY, body TEXT NOT NULL, changed INTEGER NOT NULL);`);
  }
  #sql(sql) {
    if (!this.#ready.has(sql)) this.#ready.set(sql, this.#db.prepare(sql));
    return this.#ready.get(sql);
  }
  close() { this.#db.close(); }

  // People

  #user(subject, email) {
    this.#sql('INSERT INTO users (id, subject, email) VALUES (?, ?, ?) ON CONFLICT (subject) DO UPDATE SET email = excluded.email').run(newId(), subject, email);
    return this.#sql('SELECT id FROM users WHERE subject = ?').get(subject).id;
  }
  signIn(subject, email, now = Date.now()) {
    const id = this.#user(subject, email);
    const secret = randomBytes(32).toString('base64url');
    this.#sql('DELETE FROM sessions WHERE expires < ?').run(now);
    this.#sql('INSERT INTO sessions (secret, user, expires) VALUES (?, ?, ?)').run(hash(secret), id, now + SESSION_MS);
    return secret;
  }
  signOut(secret) { this.#sql('DELETE FROM sessions WHERE secret = ?').run(hash(secret)); }
  userBySession(secret, now = Date.now()) {
    return this.#sql(`SELECT u.id, u.email, m.allowed FROM sessions s JOIN users u ON u.id = s.user LEFT JOIN members m ON m.user = u.id
      WHERE s.secret = ? AND s.expires > ?`).get(hash(secret), now) ?? null;
  }

  // Invited board makers. Someone removed stays here as not allowed, so the link doesn't let them back in.

  /** The secret in the invite link. */
  invite() { return this.#sql("SELECT value FROM settings WHERE name = 'invite'").get()?.value ?? this.newInvite(); }
  newInvite() {
    const secret = randomBytes(16).toString('base64url');
    this.#sql("INSERT OR REPLACE INTO settings (name, value) VALUES ('invite', ?)").run(secret);
    return secret;
  }
  /** 1 when they may make boards, 0 when removed, null when never invited. */
  membership(subject) { return this.#sql('SELECT m.allowed FROM members m JOIN users u ON u.id = m.user WHERE u.subject = ?').get(subject)?.allowed ?? null; }
  addMember(subject, email) { this.#sql('INSERT INTO members (user, allowed, since) VALUES (?, 1, ?)').run(this.#user(subject, email), Date.now()); }
  setMember(user, allowed) { return this.#sql('UPDATE members SET allowed = ? WHERE user = ?').run(allowed ? 1 : 0, user).changes > 0; }
  countMembers() { return this.#sql('SELECT count(*) AS n FROM members WHERE allowed = 1').get().n; }
  members() {
    return this.#sql(`SELECT u.id, u.email, m.allowed, (SELECT count(*) FROM boards WHERE user = u.id) AS boards,
      (SELECT coalesce(sum(bytes), 0) FROM media WHERE user = u.id) AS bytes
      FROM members m JOIN users u ON u.id = m.user ORDER BY m.allowed DESC, u.email`).all().map((m) => ({ ...m, allowed: m.allowed === 1 }));
  }

  // Boards. Every method takes the person's id, so nobody reaches another's.

  boards(user) {
    return this.#sql('SELECT id, title, body, changed, (SELECT count(*) FROM results WHERE board = boards.id) AS games FROM boards WHERE user = ? ORDER BY changed DESC').all(user).map(({ body, ...rest }) => ({ ...rest, board: JSON.parse(body) }));
  }
  board(user, id) {
    const row = this.#sql('SELECT id, version, body FROM boards WHERE id = ? AND user = ?').get(id, user);
    return row ? { id: row.id, version: row.version, board: JSON.parse(row.body) } : null;
  }
  countBoards(user) { return this.#sql('SELECT count(*) AS n FROM boards WHERE user = ?').get(user).n; }
  addBoard(user, board) {
    const id = newId();
    this.#sql('INSERT INTO boards (id, user, title, body, version, changed) VALUES (?, ?, ?, ?, 1, ?)').run(id, user, board.title, JSON.stringify(board), Date.now());
    return id;
  }
  /** Saves over `version` and returns the new one, or null if the board has been saved from somewhere else since. */
  saveBoard(user, id, version, board) {
    const { changes } = this.#sql('UPDATE boards SET title = ?, body = ?, version = version + 1, changed = ? WHERE id = ? AND user = ? AND version = ?')
      .run(board.title, JSON.stringify(board), Date.now(), id, user, version);
    return changes ? version + 1 : null;
  }
  deleteBoard(user, id) { return this.#sql('DELETE FROM boards WHERE id = ? AND user = ?').run(id, user).changes > 0; }

  // Results of games that were played. They belong to a board, and go with it.

  /** The newest 100 are kept. Nothing happens if the board is gone. */
  keepResult(user, board, id, result, now = Date.now()) {
    if (!this.#sql('SELECT 1 FROM boards WHERE id = ? AND user = ?').get(board, user)) return;
    this.#sql('INSERT INTO results (id, board, played, body) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET body = excluded.body').run(id, board, now, JSON.stringify(result));
    this.#sql('DELETE FROM results WHERE board = ? AND id NOT IN (SELECT id FROM results WHERE board = ? ORDER BY played DESC LIMIT 100)').run(board, board);
  }
  results(user, board) {
    return this.#sql('SELECT r.id, r.played, r.body FROM results r JOIN boards b ON b.id = r.board WHERE b.id = ? AND b.user = ? ORDER BY r.played DESC').all(board, user).map(({ body, ...rest }) => ({ ...rest, ...JSON.parse(body) }));
  }
  deleteResult(user, id) { return this.#sql('DELETE FROM results WHERE id = ? AND board IN (SELECT id FROM boards WHERE user = ?)').run(id, user).changes > 0; }

  // Uploads

  mediaBytes(user) { return this.#sql('SELECT coalesce(sum(bytes), 0) AS n FROM media WHERE user = ?').get(user).n; }
  addMedia(user, file, bytes) { this.#sql('INSERT INTO media (file, user, bytes, created) VALUES (?, ?, ?, ?)').run(file, user, bytes, Date.now()); }
  /** Files older than `before` that no board and no running game uses. */
  unusedMedia(before) {
    return this.#sql(`SELECT file FROM media m WHERE created < ?
      AND NOT EXISTS (SELECT 1 FROM boards WHERE instr(body, m.file)) AND NOT EXISTS (SELECT 1 FROM games WHERE instr(body, m.file))`).all(before).map((r) => r.file);
  }
  forgetMedia(file) { this.#sql('DELETE FROM media WHERE file = ?').run(file); }

  // Running games

  games() { return this.#sql('SELECT body FROM games').all().map((r) => JSON.parse(r.body)); }
  saveGame(code, game) { this.#sql('INSERT OR REPLACE INTO games (code, body, changed) VALUES (?, ?, ?)').run(code, JSON.stringify(game), Date.now()); }
  deleteGame(code) { this.#sql('DELETE FROM games WHERE code = ?').run(code); }
}
