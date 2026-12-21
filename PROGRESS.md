# DataRescue — Progress

## Status: feature-complete, deploy live, freeze fixed, Postgres support added, crash-proof deploys
- 16 pages, Active Source system (upload/stream/simulated), source-scoped everything.
- Demo mode verified 14/14 smoke (backend/test/smoke2.mjs); full mode Kafka->Spark->ingest verified live.
- Render: https://datarescue-vansh.onrender.com — latest code confirmed in deployed bundle.
- DATABASE_URL -> persistent Postgres (Neon) via worker-thread sync bridge; SQLite fallback unchanged. Login tracking + admin Users page (/users, /api/admin/users, ADMIN_EMAIL). Verified on real Postgres 16.

## Freeze root cause (FIXED, commit 8d394e1)
IconComponent.svg returned a NEW SafeHtml every CD cycle -> innerHTML rewrote all SVGs -> DOM mutations re-triggered change detection = infinite loop. Only froze on live-update pages (Dashboard, Monitoring). Fix: memoized SafeHtml + position:relative chart containers. Verified via Playwright/CDP: 0 longtasks, stable heap, all routes respond.

## Done this round
- GET / -> /docs redirect when backend runs without frontend dist.
- GET /api/system/status: backend/db/ai + Kafka TCP check + Spark last-batch (full mode only).
- System page: live status panel + Frontend->Backend->DB->Kafka->Spark diagram + Open API docs / View health buttons.
- AI context capped at 2000 chars server-side.

## Open
- Spark checkpoint-corruption auto-recovery + named volume (in progress).
- Final 6-point verification pass + README handover.

- Item4 DONE: spark checkpoint auto-reset verified live (corrupt->clear->restart->incident+recovery.checkpoint_reset audit); named volume spark-checkpoint; docker kill needs manual docker start (Docker semantics, crashes auto-restart); spark image no longer pip-installs pyspark (uses image PYTHONPATH) - faster builds; spark-submit full path; driver-memory 1200m.

- FINAL VERIFY: smoke2 13/14 both modes (empty-workspace N/A on used DBs); full-mode Kafka->Spark->ingest live (920 quarantine, 409 incidents); checkpoint reset e2e verified; / ->302 /docs; frontend :4200 200; README updated. Render: check Events for latest deploy.

- Gemini resilient: 429/503 retry 1s/3s/8s, GEMINI_MODELS fallback + 5min good-model cache, built-in source summary on total failure (no raw errors to user), per-incident explanation cache, 20s UI timeout. Verified via simulated 503 test + fake-key e2e.

- AI resilience v2: 8s hard budget + per-attempt timeout (was: hung call=70s>20s UI timeout=toast). Verified LIVE on Render: chat 200 in 8.5s w/ ranked built-in summary.
