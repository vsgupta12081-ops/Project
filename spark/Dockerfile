# PySpark Structured Streaming job: Kafka -> checks -> backend /api/ingest.
FROM apache/spark:3.5.1-scala2.12-java11-ubuntu
ARG SPARK_VERSION=3.5.1
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL -o /opt/spark/jars/spark-sql-kafka-0-10_2.12-${SPARK_VERSION}.jar \
    https://repo1.maven.org/maven2/org/apache/spark/spark-sql-kafka-0-10_2.12/${SPARK_VERSION}/spark-sql-kafka-0-10_2.12-${SPARK_VERSION}.jar
WORKDIR /app
COPY job.py requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
CMD ["spark-submit", "--master", "local[*]", "--packages", "org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.1", "job.py"]
