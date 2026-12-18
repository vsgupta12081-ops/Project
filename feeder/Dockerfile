FROM python:3.11-slim
WORKDIR /app
RUN pip install --no-cache-dir kafka-python==2.0.2
COPY feeder.py .
CMD ["python", "feeder.py"]
