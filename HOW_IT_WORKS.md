# DataRescue — How It Works

**AI Data Pipeline Monitoring, CSV Analytics & Auto-Recovery Platform**

DataRescue watches live data pipelines the way a hospital monitors patients:
it detects failures and bad data in real time, explains *why* they happened
(with Gemini AI when configured), quarantines bad records, and automatically
recovers — asking a human only for risky actions.

---

## 1. The Big Picture

```
                 ┌─────────────────────────────────────────────────────┐
                 │                  DATARESCUE                          │
                 │                                                      │
  DATA SOURCES   │   STREAMING PATH (full mode)                        │
                 │                                                      │
  ┌──────────┐   │   ┌────────┐    ┌──────────────┐    ┌─────────────┐ │
  │ Feeder / │──▶│──▶│ Kafka  │──▶│ Spark        │──▶│  Backend    │ │
  │ your app │   │   │ topic  │    │ Structured   │    │ /api/ingest │ │
  └──────────┘   │   │events  │    │ Streaming    │    │             │ │
                 │   └────────┘    │ (checks)     │    └──────┬──────┘ │
                 │                 └──────────────┘           │        │
                 │                                             ▼        │
                 │                              ┌──────────────────────┐│
                 │                              │  SQLite + Recovery   ││
                 │                              │  Worker + Gemini AI  ││
                 │                              └──────────┬───────────┘│
                 │                                         │            │
                 │                              ┌──────────▼───────────┐│
                 │                              │  Angular Dashboard   ││
                 │                              │  (live WebSocket)    ││
                 │                              └──────────────────────┘│
                 │                                                      │
  BATCH PATH     │   CSV / Excel / JSON upload ──▶ /api/csv/analyze     │
                 │   (Power-BI style charts, quality score)              │
                 └─────────────────────────────────────────────────────┘
```

Two ways data enters:

| Path | Used in | What it does |
|---|---|---|
| **Streaming** | `MODE=full` (Docker) | Kafka topic → Spark checks → backend ingest → incidents + quarantine |
| **Streaming (simulated)** | `MODE=demo` (public link) | Built-in engine generates the same events every ~1.5 s — identical checks & recovery, no Kafka/Spark needed |
| **Batch** | both modes | Drag-drop CSV/XLSX/JSON → instant stats + auto charts |

The **public demo link runs in demo mode** so it works on free hosting.
Kafka + Spark only run locally via Docker (`docker-compose.full.yml`).

---

## 2. What Each Piece Does

### Kafka (the post office)
- A single-node **Apache Kafka in KRaft mode** (no ZooKeeper needed).
- Producers (the feeder, or *your* app via `POST /api/ingest`) write events to the `events` topic.
- Kafka stores events durably and lets many consumers read them independently.
- Think of it as a **buffered queue**: even if Spark or the backend restarts, no events are lost.

### Apache Spark Structured Streaming (the inspector)
- A PySpark job (`spark/job.py`) continuously reads the `events` topic.
- Every ~10 s it runs the **same rule checks** as demo mode:
  - `invalid_amount` — amount is null / non-numeric
  - `missing_field` — required field absent (e.g. `customer`)
  - `duplicate` — same record `id` seen twice
  - `schema_change` — unexpected new field appears (`new_field_xyz`)
- Each record gets a `problems[]` list and the whole batch is POSTed to
  `backend:3000/api/ingest` (API-key protected).

### Node.js backend (the brain)
- Express REST API + WebSocket event bus + `node:sqlite` database.
- `/api/ingest` stores flagged records in **quarantine** and raises
  **incidents** (bad data, duplicates, schema change).
- **Recovery Worker** runs every few seconds:
  1. **Retries** failed batches (up to 3×)
  2. **Quarantines** bad records automatically
  3. **Safe repairs** — drops duplicates, fills defaults
  4. **Restarts** stopped pipeline jobs
  5. **Risky actions** (delete data, change schema) → **Approval queue** for a human
- Every action is written to an audit log.
- **Gemini** is used ONLY to explain incidents and answer chat questions.
  Without `GEMINI_API_KEY` it returns friendly built-in explanations.

### Angular frontend (the dashboard)
- 16 pages, dark/light theme, all updates **live via WebSocket** — no refresh needed.
- Pages: Dashboard, Pipelines, Live Monitoring, CSV Analyzer, Data Quality,
  Incidents, AI Assistant, Auto Recovery, Quarantine, Alerts, Analytics,
  Reports, History, Data Simulator, Integrations, Settings.

---

## 3. How the Auto-Recovery Works (the important part)

```
Fault injected ──▶ detection ──▶ incident raised ──▶ AI explanation
                                          │
                                          ▼
                              Recovery Worker decides:
              safe? ──▶ do it + log      risky? ──▶ Approval queue
                                          │              │
                                          ▼              ▼
                                    audit log      human Approve/Reject
```

- **Safe** (automatic): retry batch ×3, quarantine bad rows, drop duplicates,
  fill defaults, restart a stopped job.
- **Risky** (human approval): deleting data, schema changes.
- Every step is timestamped in the Recovery Audit log.

---

## 4. Docker Compose — who is who

`docker-compose.full.yml` starts **5 containers**:

| Service | Image | Role |
|---|---|---|
| `kafka` | apache/kafka (KRaft) | message broker, port 9092 |
| `feeder` | python:3.12-slim | fake event producer (8% bad/dup/schema) |
| `spark` | apache/spark:3.5.1 | PySpark streaming checks |
| `backend` | node:22-alpine | API + DB + recovery worker, port 3000 |
| `frontend` | nginx | serves Angular build, proxies `/api`+`/ws`, port **4200** |

Start everything:

```bash
docker compose -f docker-compose.full.yml up --build
# open http://localhost:4200
```

Ports: **4200** = UI, **3000** = API, **9092** = Kafka (internal).

---

## 5. How to Use It (tour)

1. **Landing page** → click **Demo Login** (or Sign up).
2. **Data Simulator** — the fun page:
   - **Inject bad data** → watch a `bad_data` incident appear, bad rows land in Quarantine, recovery fixes them.
   - **Inject duplicates** → duplicate records get detected & dropped.
   - **Change schema** → creates an entry in the **Approval queue** (risky action).
   - **Add delay** → lag incident; clears when fault expires.
   - **Stop pipeline** → recovery worker auto-restarts it.
3. **Live Monitoring** — throughput, latency, lag charts + live event table.
4. **CSV Analyzer** — drag-drop a CSV/XLSX/JSON (or pick a sample dataset) →
   quality score, 8 auto charts, chart builder, slicer filters, PNG/PDF/CSV export.
5. **Incidents / Auto Recovery / Quarantine / Alerts** — the ops pages.
6. **AI Assistant** — ask questions about your data & incidents.
7. **Integrations** — create an API key, copy ready-made cURL/Python/JS
   snippets for `POST /api/ingest`.

### Try the acceptance flow (30 seconds)
Demo Login → **Data Simulator** → **Inject bad data** → open **Incidents**
(see it detected + AI explanation) → **Quarantine** (bad rows) →
**Auto Recovery** (repair logged) → status returns green. All live, no refresh.

---

## 6. Public Link (shareable)

The app deploys to Render in **demo mode** — no Docker needed:

1. Push repo to GitHub (already done: `vsgupta12081-ops/Project`).
2. render.com → **New → Blueprint** → connect the repo → Apply.
3. Wait ~5–10 min → open `https://<service>.onrender.com`.

Env vars (optional): `GEMINI_API_KEY` for real AI answers, `JWT_SECRET`
(auto-generated if blank). First load after idle takes ~30 s (free tier sleeps).

---

## 7. Sending your own data

```
POST /api/ingest
X-API-Key: <key from Integrations page>
{"pipeline": "my-pipeline", "events": [{...}, {...}]}
```

Events with problems are quarantined; clean events are counted. In full mode,
your producer can also publish straight to the Kafka `events` topic and Spark
does the checking for you.
