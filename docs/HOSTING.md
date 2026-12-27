# Hosting the site

One container, one data folder. Image: `ghcr.io/nandminc/syeds-mega-quiz-night:main` (linux/amd64), rebuilt on every push to `main`.

## Task for Nathan's Claude
Run it on Nathan's server like the other apps there (TrueNAS app behind the Cloudflare Tunnel).

1. **Address.** Suggested: `https://syeds-mega-quiz-night.pacificfish.ca`. Nathan decides. `PUBLIC_URL` must match it exactly.
2. **From Matt, privately:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `ALLOWED_EMAILS` (only the admins: they
   invite everyone else with a link on the start page). Never in the repo, an issue, a log or a chat with Claude.
3. **Data folder.** Create one and `chown 568:568` it. It holds the boards, the uploads (up to 250 MB per board maker, see
   `MEDIA_MB_PER_PERSON`) and running games. Back up the whole folder.
4. **Run it** with `compose.yaml`, after filling in the `CHANGE` values.
5. **HTTPS.** Point the tunnel at port 4700. WebSockets (`/live`) must get through, and nothing else should ask for a login: players have none.
6. If pulling the image is denied, make the package public under NandMinc > Packages > Package settings. It holds no secrets.

**Done when** `<address>/healthz` says `ok` over https, two devices can join one game and buzz, and the game is still there after
the container restarts. Then tell Matt the address, for the Google redirect URI: `<address>/auth/google/callback`.
His Google app must be "In production" (Google Auth Platform > Audience): in "Testing", Google only lets in people added by hand.

**Updates** don't end games: they are saved, and pages reconnect by themselves within seconds. So auto-update is fine here.
**Rollback:** use the image tagged with an earlier commit's full SHA.
