# DataRescue 🛟

AI Data Pipeline Monitoring, CSV Analytics and Auto Recovery Platform.

- **Frontend:** Angular + TypeScript, Chart.js — dark/light theme, live dashboard
- **Backend:** Node.js + Express + SQLite, REST + WebSocket, JWT auth
- **Streaming:** demo mode = built-in simulator engine (Kafka + PySpark in full mode)
- **AI:** Google Gemini (explanations only; friendly mock answers when no key)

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

1. Push this repo to GitHub.
2. Render dashboard → **New → Blueprint** → connect repo (uses `render.yaml`).
3. Set `GEMINI_API_KEY` in Environment (optional).
4. Open `https://datarescue.onrender.com` → Demo Login → inject faults from Data Simulator.

Health check: `GET /health`. API docs: `/docs`.

## Modes

- `MODE=demo` — simulated streaming engine, no external services. Used for public deploy.
- `MODE=full` — real Kafka + Spark (Docker Compose, milestone 7).

## Project layout

```
backend/   Express API, SQLite, demo engine, auth, WebSocket
frontend/  Angular app (landing, login, dashboard shell)
docker-compose.yml  demo services (full mode added later)
render.yaml         Render blueprint
```

See `PROGRESS.md` for milestone status.
