# DataRescue 🛟

AI Data Pipeline Monitoring, CSV Analytics and Auto Recovery Platform.

- **Frontend:** Angular + TypeScript, Chart.js — dark/light theme, live dashboard
- **Backend:** Node.js + Express + SQLite, REST + WebSocket, JWT auth
- **Streaming:** demo mode = built-in simulator engine (Kafka + PySpark in full mode)
- **AI:** Google Gemini (explanations only; friendly mock answers when no key)

> **New here?** Read **[HOW_IT_WORKS.md](HOW_IT_WORKS.md)** — plain-English guide to the architecture, how Kafka/Spark fit in, and how to use every page.

## Where is the backend?

- **Public site (Render):** API docs at https://datarescue-vansh.onrender.com/docs · health at https://datarescue-vansh.onrender.com/api/health
- **Local Docker full mode:** docs at http://localhost:3000/docs · health at http://localhost:3000/api/health
- **Local dev:** backend on :3000, UI on :4200

## Quick start (demo mode)

Windows: `start.bat` &nbsp;|&nbsp; macOS/Linux: `./start.sh`

Or manually:

```bash
cp .env.example .env          # set JWT_SECRET, optionally GEMINI_API_KEY
npm --prefix backend install
npm --prefix frontend install
npm --prefix backend run dev  # API + WS on :3000
npm --prefix frontend start   # UI on :4200 (proxies /api and /ws)
```

Open http://localhost:4200 → **Demo Login** → dashboard goes live.

## Deploy to Render (free, public link)

To redeploy after changes: Render auto-deploys on every push to `main` (watch Events tab). To redeploy manually: render.com → service → **Manual Deploy → Deploy latest commit**.

1. Push this repo to GitHub (already done: `vsgupta12081-ops/Project`).
2. Go to https://render.com → sign up/login (GitHub login is fastest).
3. Dashboard → **New → Blueprint** → connect `vsgupta12081-ops/Project`.
4. Render reads `render.yaml` — click **Apply**.
5. When prompted, add env var `GEMINI_API_KEY` (optional — app works without it).
6. Wait ~5–10 min for build+deploy. Your URL is:
   `https://datarescue.onrender.com` (or `https://datarescue-xxxx.onrender.com` if the name was taken — Render shows the exact URL on the service page).
7. Open the URL → **Demo Login** → dashboard is live.
8. First visit after idle may take ~30s (free tier cold start) — just refresh.

Keep-awake: a GitHub Action pings `/health` every 10 min. Note: scheduled runs can be delayed (GitHub cron is best-effort), and Render free-tier / Neon limits can change without notice — the app now degrades gracefully if the database sleeps (red banner, auto-retry every 30s).

Health check: `GET /health`. API docs: `/docs`. WebSocket: `wss://<host>/ws`.

## Modes

- `MODE=demo` — simulated streaming engine, no external services. Used for public deploy.
- `MODE=full` — real Kafka (KRaft) + PySpark Structured Streaming:

```bash
docker compose -f docker-compose.full.yml up --build
# UI on http://localhost:4200 (nginx proxies /api + /ws to backend :3000)
# feeder -> kafka -> spark checks -> backend /api/ingest -> live dashboard
```

Components: `feeder/` (fake event producer), `spark/` (Structured Streaming checks job), `docker-compose.full.yml`.

## Project layout

```
backend/   Express API, SQLite, demo engine, auth, WebSocket
frontend/  Angular app (landing, login, dashboard shell)
docker-compose.yml  demo services (full mode added later)
render.yaml         Render blueprint
```

See `PROGRESS.md` for milestone status.

## Docker full mode — copy-paste

```bash
git clone https://github.com/vsgupta12081-ops/Project.git && cd Project
cp .env.example .env            # optional: set JWT_SECRET, GEMINI_API_KEY, INGEST_API_KEY
docker compose -f docker-compose.full.yml up --build --wait
# UI: http://localhost:4200   API docs: http://localhost:3000/docs
# Ports: 4200 = app UI · 3000 = backend/API docs · 8081 = Kafka UI (topics, messages, consumers)
```

Clean reset: `docker compose -f docker-compose.full.yml down -v && docker compose -f docker-compose.full.yml up --build`

### Troubleshooting

- **Port already in use** — stop local dev servers / other compose projects first (`docker ps`, `netstat -ano | findstr :3000`).
- **Spark keeps restarting** — check `docker logs projcet-spark-1`. Corrupt checkpoints now auto-reset (logs "Checkpoint corrupted, reset and restarted" and posts an incident). Manual fix: `docker compose -f docker-compose.full.yml down && docker volume rm projcet_spark-checkpoint`.
- **Low RAM laptop (6–8 GB)** — Spark runs with `--driver-memory 1200m`; close other apps. Everything else is lightweight.
- **Windows line endings** — scripts are LF-normalized; if you edit files keep LF endings.
- **Kafka not ready** — services wait on Kafka's healthcheck automatically; first boot takes ~1–2 min before records flow.
