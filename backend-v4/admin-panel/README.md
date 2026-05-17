# backend-v4 — Admin Panel

A zero-build, vanilla HTML/JS admin panel that talks to your local `server.js`.

## Run locally

```bash
# 1) start the backend
node server.js                 # API + sockets on :4000

# 2) start the bot swarm (optional, but recommended for live events)
node bot.js

# 3) start the admin panel static server
node admin-panel/server.js     # http://localhost:4100
```

Open http://localhost:4100 — set the **API base** field to `http://localhost:4000`
(default), click **save**, then **Login** or **Sign up**.

## Expose with ngrok

```bash
# expose the backend API
ngrok http 4000
# expose the admin panel UI
ngrok http 4100
```


CORS: the backend's allowlist is set in `.env` (`CORS_ORIGINS`). Add your
ngrok-panel URL there before opening over the public tunnel.

## Tabs

- **Login** — signup / login / paste raw token / set X-Admin-Bot-Key
- **Dashboard** — /api/health, /api/version, /api/admin/metrics, trending, crisis state
- **Moderation** — live queue + resolve / triage, mod log, appeals, manual report
- **Admin Actions** — full ladder (warn → mute → shadow → channel-lock → temp_ban → ban / unban), broadcast, notify-mods
- **Crisis** — enable / disable lockdown with TTL + unlockKey, emergency broadcast
- **Users** — search, profile lookup, grant/revoke mod
- **Bots** — list / create user bots, provision system bots (X-Admin-Bot-Key)
- **XP / Leaderboards** — me, inspect, all 4 leaderboards, award XP
- **Audit** — /api/audit/recent tail
- **Live Events** — Socket.IO console subscribed to every event in `config/events.js`
- **Endpoint Tester** — call any path with any method + JSON body
- **System Tests** — runs real health / auth / crisis-gate test steps against the configured base
- **Endpoint Reference** — loads `ENDPOINTS.txt` for browsing

## Auth handling

- access + refresh tokens are stored in `localStorage` under `bv4.*`
- 401 responses auto-trigger `/api/auth/refresh` and retry once
- `Authorization: Bearer <token>` is added to every request
- `X-Admin-Bot-Key` is added only on `/api/admin/bots/*`, `/api/bot/*`, and `/api/admin/notify-mods`
