FROM node:22-alpine
WORKDIR /workspace
COPY server/package*.json /workspace/server/
RUN cd /workspace/server && npm ci --omit=dev
COPY server /workspace/server
COPY ml /workspace/ml
EXPOSE 5000
CMD ["node", "server/index.js"]
