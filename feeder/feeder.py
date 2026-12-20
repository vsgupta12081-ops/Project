"""DataRescue demo feeder: emits fake e-commerce events to Kafka.
Simulates bad data, duplicates and schema drift at low rates so the
Spark checks + backend recovery pipeline can be exercised end-to-end.
"""
import json, os, random, time, uuid
from kafka import KafkaProducer
from kafka.admin import KafkaAdminClient

BOOTSTRAP = os.environ.get("BOOTSTRAP", "localhost:9092")
TOPIC = os.environ.get("TOPIC", "events")
RATE_MS = int(os.environ.get("RATE_MS", "1500"))
BAD_RATE = float(os.environ.get("BAD_RATE", "0.08"))

# wait for kafka broker (up to ~60s) before producing
for attempt in range(30):
    try:
        KafkaAdminClient(bootstrap_servers=BOOTSTRAP, request_timeout_ms=2000).list_topics(timeout=2)
        break
    except Exception:
        if attempt == 0:
            print("waiting for kafka...")
        time.sleep(2)

producer = KafkaProducer(
    bootstrap_servers=BOOTSTRAP,
    value_serializer=lambda v: json.dumps(v).encode(),
)

def record():
    r = {
        "id": f"ord-{uuid.uuid4().hex[:10]}",
        "customer": f"cust-{random.randint(1, 5000)}",
        "amount": round(random.uniform(5, 500), 2),
        "currency": "USD",
        "items": random.randint(1, 5),
        "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    roll = random.random()
    if roll < BAD_RATE * 0.4:      # bad data
        r["amount"] = "N/A" if random.random() < 0.6 else None
        if random.random() < 0.3:
            r.pop("customer", None)
    elif roll < BAD_RATE * 0.8:    # duplicates (repeated id)
        r["id"] = f"dup-{random.randint(1, 60)}"
    elif roll < BAD_RATE:          # schema drift
        r["new_field_xyz"] = round(random.random(), 4)
    return r

print(f"feeder -> {BOOTSTRAP} topic={TOPIC} rate={RATE_MS}ms")
while True:
    try:
        producer.send(TOPIC, record())
        producer.flush()
    except Exception:
        print("waiting for kafka...")
        time.sleep(3)
    time.sleep(RATE_MS / 1000)
