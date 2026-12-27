// Settings from the environment (.env.example lists them). Refuses to start on a mistake, naming the setting and never its value.
const LOCAL = ['localhost', '127.0.0.1', '[::1]'];

export function readConfig(env) {
  const port = Number(env.PORT || 4700);
  const url = new URL(env.PUBLIC_URL || `http://localhost:${port}`);
  const local = LOCAL.includes(url.hostname);
  if (url.pathname !== '/' || url.search) throw new Error('PUBLIC_URL must be only the address, without a path.');
  if (!local && url.protocol !== 'https:') throw new Error('PUBLIC_URL must use https.');
  const google = env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } : null;
  if (!local && !google) throw new Error('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set.');
  const allowedEmails = new Set((env.ALLOWED_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean));
  if (google && allowedEmails.size === 0) throw new Error('ALLOWED_EMAILS must list the admins, who can invite others.');
  const devLogin = env.DEV_LOGIN === '1';
  if (devLogin && !local) throw new Error('DEV_LOGIN only works on localhost.');
  const quotaMb = Number(env.MEDIA_MB_PER_PERSON || 250);
  if (!(quotaMb > 0)) throw new Error('MEDIA_MB_PER_PERSON must be a number.');
  return { port, host: env.HOST || '127.0.0.1', origin: url.origin, secure: url.protocol === 'https:', google, allowedEmails, devLogin, dataDir: env.DATA_DIR || 'data', quota: quotaMb * 1e6 };
}
