# PROGRESS

## Done
- Milestone 6: render.yaml finalized for single-service deploy (build frontend+backend deps, start node directly, NODE_VERSION=22, JWT_SECRET auto-generated, DATA_DIR=/tmp). Deploy steps documented in README.
- Milestone 5: AI Assistant chat page (history, quick-action prompts, Gemini/mock), Alerts page (levels, mark read/all, webhook via WEBHOOK_URL env), Reports page (CSV export + print-to-PDF for incidents/quarantine/audit), Integrations page (API key CRUD, curl/Python/JS examples for /api/ingest).
- Milestone 4: Data Quality page (score gauge, 6 check types, repairs/quarantine stats via new /api/quality), Incidents page (expandable AI explanations, resolve), Auto Recovery page (approval queue approve/reject + recovery audit log), Quarantine page (bad records table, release).
- Milestone 3: Live Monitoring page (WS-driven KPIs, rolling throughput/latency chart, live event stream) + Data Simulator page (fault injection buttons: bad data, duplicates, schema, delay; start/stop pipeline; activity feed). Shared LiveService WS client with auto-reconnect. Engine: respects stopped status, auto-restarts after 6s, delay-fault lag detection.
- Milestone 2: CSV Analyzer — drag-drop CSV/XLSX/JSON upload, auto column-type detection, stats table, quality score 0-100, issues report, auto charts (bar/line/area/pie/donut/scatter/histogram/correlation heatmap), chart builder with X/Y/type + slicer filters, PNG export per chart, cleaned CSV export, print-to-PDF, 3 sample datasets (sales/students/bank). Backend: xlsx dep added, /api/csv/analyze returns full data+stats (cap 50k rows).
- Repo structure: backend (Express+SQLite+JWT+WS), frontend (Angular 19 standalone), Docker files, render.yaml, start scripts
- Backend: auth (signup/login/demo-login JWT), SQLite schema (users, pipelines, incidents, approvals, quarantine, alerts, audit, api_keys, chat), REST API, WebSocket event bus, Swagger at /docs
- Demo engine: generates live records, runs validation checks, quarantine + auto-recovery actions, incident raising, fault injection endpoints
- Gemini helper with friendly mock answers when GEMINI_API_KEY missing
- Frontend: landing page (hero, features, demo login), login/signup, dark/light theme, app shell (sidebar 16 nav items, topbar, toasts, skeleton styles), dashboard (KPI cards, Chart.js live chart, recent incidents, WS updates), stub pages
- /api/ingest API-key endpoint, /health

## Pending
- Milestone 7: Kafka+Spark full mode, Analytics/History/Settings/Pipelines pages, tests, CI

## Run
- Dev: `start.bat` / `start.sh` (or `npm --prefix backend run dev` + `npm --prefix frontend start`)
- Demo login works without any setup; set GEMINI_API_KEY for real AI text.
