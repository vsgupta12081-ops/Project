# DataRescue 🛟

AI Data Pipeline Monitoring, CSV Analytics and Auto Recovery Platform.

- **Frontend:** Angular + TypeScript, Chart.js — dark/light theme, live dashboard
- **Backend:** Node.js + Express + SQLite, REST + WebSocket, JWT auth
- **Streaming:** demo mode = built-in simulator engine (Kafka + PySpark in full mode)
- **AI:** Google Gemini (explanations only; friendly mock answers when no key)

> **New here?** Read **[HOW_IT_WORKS.md](HOW_IT_WORKS.md)** — plain-English guide to the architecture, how Kafka/Spark fit in, and how to use every page.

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

1. Push this repo to GitHub (already done: `vsgupta12081-ops/Project`).
2. Go to https://render.com → sign up/login (GitHub login is fastest).
3. Dashboard → **New → Blueprint** → connect `vsgupta12081-ops/Project`.
4. Render reads `render.yaml` — click **Apply**.
5. When prompted, add env var `GEMINI_API_KEY` (optional — app works without it).
6. Wait ~5–10 min for build+deploy. Your URL is:
   `https://datarescue.onrender.com` (or `https://datarescue-xxxx.onrender.com` if the name was taken — Render shows the exact URL on the service page).
7. Open the URL → **Demo Login** → dashboard is live.
8. First visit after idle may take ~30s (free tier cold start) — just refresh.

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
