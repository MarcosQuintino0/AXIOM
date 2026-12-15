FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4
WORKDIR /app
COPY server.mjs ./
USER node
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=6 CMD wget -qO- http://127.0.0.1:8089/healthz || exit 1
CMD ["node", "server.mjs"]
