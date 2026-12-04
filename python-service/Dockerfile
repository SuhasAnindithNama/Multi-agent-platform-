FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir --require-hashes -r requirements.txt \
    && useradd --create-home --uid 10001 service \
    && mkdir -p /data/chroma && chown service:service /data/chroma
COPY --chown=service:service grounded ./grounded
COPY --chown=service:service migrations ./migrations
USER service
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s CMD python -c "import os,urllib.request; r=urllib.request.Request('http://localhost:8000/health',headers={'X-API-Key':os.environ['GROUNDED_API_KEY']}); urllib.request.urlopen(r,timeout=4)"
CMD ["sh", "-c", "python -m grounded.migrate && exec uvicorn grounded.api:app --host 0.0.0.0 --port 8000 --workers 1"]