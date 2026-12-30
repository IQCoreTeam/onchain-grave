FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir pillow==11.0.0
COPY og.py ./
COPY assets/ assets/
USER nobody
CMD ["python", "og.py"]
