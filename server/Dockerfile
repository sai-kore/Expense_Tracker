FROM node:22-bookworm-slim AS node-deps
WORKDIR /workspace/server
COPY server/package*.json ./
RUN npm ci --omit=dev

FROM python:3.12-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libstdc++6 libgcc-s1 libatomic1 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
COPY --from=node-deps /usr/local/bin/node /usr/local/bin/node
COPY server /workspace/server
COPY --from=node-deps /workspace/server/node_modules /workspace/server/node_modules
COPY ml /workspace/ml
RUN python -m pip install --no-cache-dir -r /workspace/ml/requirements.txt
ENV NODE_ENV=production \
    PORT=10000 \
    ML_SERVICE_URL=http://127.0.0.1:8001 \
    START_ML_SERVICE=true \
    PYTHONUNBUFFERED=1
EXPOSE 10000
CMD ["python", "server/container_entrypoint.py"]
