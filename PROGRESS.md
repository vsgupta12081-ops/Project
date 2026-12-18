# DataRescue — Progress

## Done
- M1-M7 complete. Full stack: Angular 19 + Express + node:sqlite + WS + JWT.
- 16 pages: landing, auth, dashboard, pipelines, monitoring, CSV analyzer (8 charts+slicers+exports), quality, incidents, AI chat, recovery/approvals, quarantine, alerts, analytics, reports, history, simulator, integrations, settings.
- Auto-recovery: retries, quarantine, safe repairs, approval queue, audit log.
- Tests: 8/8 pass. CI: GitHub Actions.
- FULL MODE VERIFIED on Docker: kafka(KRaft)+feeder+pyspark streaming+backend+frontend(nginx :4200). Real records flow -> quarantine + incidents via /api/ingest. Open http://localhost:4200
- Demo mode for Render deploy: MODE=demo, render.yaml ready.

## Pending
- Optional: Render blueprint deploy (user action).

## Run
- Demo: `cd backend && node src/index.js` (serves frontend/dist)
- Full: `docker compose -f docker-compose.full.yml up --build` -> http://localhost:4200


## Source-centric rework (final)
- Active Source concept: per-user sources (file/stream/simulated), topbar selector, ?source= filtering on all endpoints, localStorage persistence, derived data deleted with source.
- File uploads derive quality findings, quarantine rows, incidents, alerts, audit, approval queue (risky fixes), cleaned-file download.
- Pages: guided start on dashboard, pipeline table + KPI explainers, empty states everywhere, System page with architecture diagram + mode badge.
- AI: gemini-2.0-flash, real error reporting, /api/ai/status, source-aware chat context.
- Smoke: backend/test/smoke2.mjs — 14/14 demo mode, 13/14 full mode (empty-workspace N/A on live full-mode DB).
