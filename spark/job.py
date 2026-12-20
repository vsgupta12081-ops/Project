"""DataRescue Spark Structured Streaming job.

Reads events from Kafka, runs data-quality checks (missing fields,
duplicate IDs, invalid amounts, schema drift), then POSTs the batch to
the backend /api/ingest endpoint which records good/quarantined records
and raises incidents. Gemini is only used downstream for explanations.
"""
import json
import os
import shutil
import socket
import time

import requests
from pyspark.sql import SparkSession

KAFKA = os.environ.get("KAFKA_BOOTSTRAP", "kafka:9092")
TOPIC = os.environ.get("KAFKA_TOPIC", "events")
API_URL = os.environ.get("API_URL", "http://backend:3000")
API_KEY = os.environ.get("API_KEY", "")
CHECKPOINT = os.environ.get("CHECKPOINT_DIR", "/tmp/checkpoint")


def wait_for(desc, fn, tries=30, delay=2):
    for i in range(tries):
        try:
            fn()
            return
        except Exception:
            if i == 0:
                print(f"waiting for {desc}...")
            time.sleep(delay)
    raise RuntimeError(f"{desc} not reachable after {tries * delay}s")


def wait_kafka():
    host, port = KAFKA.split(":")[0], int(KAFKA.split(":")[-1])
    s = socket.create_connection((host, port), timeout=3)
    s.close()


def wait_backend():
    r = requests.get(f"{API_URL}/api/health", timeout=3)
    if not r.ok:
        raise RuntimeError("health not ok")


wait_for("kafka", wait_kafka)
wait_for("backend", wait_backend)

spark = (
    SparkSession.builder.appName("datarescue-streaming")
    .config("spark.sql.shuffle.partitions", "2")
    .getOrCreate()
)
spark.sparkContext.setLogLevel("WARN")

schema = (
    "id STRING, customer STRING, amount DOUBLE, currency STRING, "
    "items INT, ts STRING, new_field_xyz DOUBLE"
)


def check(rec):
    """Same rule set as the demo engine."""
    problems = []
    amt = rec.get("amount")
    if amt is None or (isinstance(amt, str) and not str(amt).replace(".", "", 1).isdigit()):
        problems.append("invalid_amount")
    if not rec.get("customer"):
        problems.append("missing_field")
    if rec.get("new_field_xyz") is not None:
        problems.append("schema_change")
    return problems


def process_batch(batch_df, batch_id):
    rows = batch_df.collect()
    if not rows:
        return
    seen = set()
    events = []
    for r in rows:
        rec = r.asDict(recursive=True)
        problems = check(rec)
        rid = str(rec.get("id"))
        if rid.startswith("dup-") or rid in seen:
            problems.append("duplicate")
        seen.add(rid)
        rec["problems"] = problems
        events.append(rec)
    # retry ingest POST a few times; never crash the streaming query
    for attempt in range(4):
        try:
            r = requests.post(
                f"{API_URL}/api/ingest",
                headers={"X-API-Key": API_KEY, "Content-Type": "application/json"},
                json={"pipeline": "spark-orders", "events": events},
                timeout=10,
            )
            if r.ok:
                return
            print(f"ingest POST failed: HTTP {r.status_code}, retrying...")
        except Exception:
            print("waiting for backend...")
        if attempt < 3:
            time.sleep(2)
    print("ingest POST failed after retries — batch dropped")


stream = (
    spark.readStream.format("kafka")
    .option("kafka.bootstrap.servers", KAFKA)
    .option("subscribe", TOPIC)
    .option("startingOffsets", "latest")
    .option("failOnDataLoss", "false")
    .load()
    .selectExpr("CAST(value AS STRING) AS json")
    .selectExpr(f"from_json(json, '{schema}') AS e")
    .select("e.*")
)

def notify_reset(detail):
    try:
        requests.post(
            f"{API_URL}/api/ingest",
            headers={"X-API-Key": API_KEY, "Content-Type": "application/json"},
            json={"pipeline": "spark-orders", "events": [
                {"id": "sys-spark-checkpoint", "problems": ["checkpoint_reset"], "detail": detail},
            ]},
            timeout=10,
        )
    except Exception as e:
        print(f"reset notify failed: {e}")


def is_checkpoint_error(e):
    m = str(e).lower()
    return "checkpoint" in m or "incomplete log" in m or "corrupt" in m


attempt = 0
while True:
    try:
        query = (
            stream.writeStream.foreachBatch(process_batch)
            .option("checkpointLocation", CHECKPOINT)
            .trigger(processingTime="10 seconds")
            .start()
        )
        print("spark streaming job started")
        query.awaitTermination()
        break
    except Exception as e:
        if not is_checkpoint_error(e) or attempt >= 3:
            raise
        attempt += 1
        print("Checkpoint corrupted, reset and restarted")
        shutil.rmtree(CHECKPOINT, ignore_errors=True)
        notify_reset(str(e)[:300])
        time.sleep(3)

