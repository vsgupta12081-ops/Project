# PySpark Structured Streaming job: Kafka -> checks -> backend /api/ingest.
FROM apache/spark:3.5.1-scala2.12-java11-ubuntu
USER root
ARG SPARK_VERSION=3.5.1
RUN apt-get update && apt-get install -y --no-install-recommends \
      curl python3 python3-pip && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL -o /opt/spark/jars/spark-sql-kafka-0-10_2.12-${SPARK_VERSION}.jar \
    https://repo1.maven.org/maven2/org/apache/spark/spark-sql-kafka-0-10_2.12/${SPARK_VERSION}/spark-sql-kafka-0-10_2.12-${SPARK_VERSION}.jar \
 && curl -fsSL -o /opt/spark/jars/kafka-clients-3.6.1.jar \
    https://repo1.maven.org/maven2/org/apache/kafka/kafka-clients/3.6.1/kafka-clients-3.6.1.jar \
 && curl -fsSL -o /opt/spark/jars/spark-token-provider-kafka-0-10_2.12-${SPARK_VERSION}.jar \
    https://repo1.maven.org/maven2/org/apache/spark/spark-token-provider-kafka-0-10_2.12/${SPARK_VERSION}/spark-token-provider-kafka-0-10_2.12-${SPARK_VERSION}.jar \
 && curl -fsSL -o /opt/spark/jars/commons-pool2-2.11.1.jar \
    https://repo1.maven.org/maven2/org/apache/commons/commons-pool2/2.11.1/commons-pool2-2.11.1.jar \
 && curl -fsSL -o /opt/spark/jars/lz4-java-1.8.0.jar \
    https://repo1.maven.org/maven2/org/lz4/lz4-java/1.8.0/lz4-java-1.8.0.jar \
 && curl -fsSL -o /opt/spark/jars/snappy-java-1.1.10.3.jar \
    https://repo1.maven.org/maven2/org/xerial/snappy/snappy-java/1.1.10.3/snappy-java-1.1.10.3.jar
ENV PYSPARK_PYTHON=python3 \
    PYSPARK_DRIVER_PYTHON=python3
WORKDIR /app
COPY requirements.txt ./
RUN python3 -m pip install --no-cache-dir --timeout 120 --retries 5 -r requirements.txt
COPY job.py ./
CMD ["/opt/spark/bin/spark-submit", "--master", "local[*]", "--driver-memory", "1200m", "--jars", "/opt/spark/jars/spark-sql-kafka-0-10_2.12-3.5.1.jar,/opt/spark/jars/spark-token-provider-kafka-0-10_2.12-3.5.1.jar,/opt/spark/jars/kafka-clients-3.6.1.jar,/opt/spark/jars/commons-pool2-2.11.1.jar,/opt/spark/jars/lz4-java-1.8.0.jar,/opt/spark/jars/snappy-java-1.1.10.3.jar", "job.py"]
