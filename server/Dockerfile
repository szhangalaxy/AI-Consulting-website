# Build from the repository root: docker compose build (see docker-compose.yml).
FROM node:26-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server/server.js ./
COPY server/src ./src
# The generated, self-contained website. Rebuild it first: node scripts/build-preview.mjs --apply
COPY index.html ./public/index.html

ENV SITE_FILE=/app/public/index.html \
    PORT=8080
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
CMD ["node", "server.js"]
