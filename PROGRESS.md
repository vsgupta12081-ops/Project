# PROGRESS

## Done
- Repo structure: backend (Express+SQLite+JWT+WS), frontend (Angular 19 standalone), Docker files, render.yaml, start scripts
- Backend: auth (signup/login/demo-login JWT), SQLite schema (users, pipelines, incidents, approvals, quarantine, alerts, audit, api_keys, chat), REST API, WebSocket event bus, Swagger at /docs
- Demo engine: generates live records, runs validation checks, quarantine + auto-recovery actions, incident raising, fault injection endpoints
- Gemini helper with friendly mock answers when GEMINI_API_KEY missing
- Frontend: landing page (hero, features, demo login), login/signup, dark/light theme, app shell (sidebar 16 nav items, topbar, toasts, skeleton styles), dashboard (KPI cards, Chart.js live chart, recent incidents, WS updates), stub pages
- /api/ingest API-key endpoint, /health

## Pending
- Milestone 2: CSV Analyzer UI (drag-drop, charts, sample datasets, exports)
- Milestone 3: Live Monitoring page, Simulator page UI (backend endpoints exist)
- Milestone 4: Quality, Incidents, Recovery+Approvals, Quarantine pages
- Milestone 5: AI Assistant chat, Alerts, Reports, Integrations pages
- Milestone 6: Render deploy verification
- Milestone 7: Kafka+Spark full mode, tests, CI workflow

## Run
- Dev: `start.bat` / `start.sh` (or `npm --prefix backend run dev` + `npm --prefix frontend start`)
- Demo login works without any setup; set GEMINI_API_KEY for real AI text.
