FROM node:24-alpine

RUN apk add --no-cache poppler-utils font-liberation tesseract-ocr tesseract-ocr-data-eng

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/app/data \
    OMP_THREAD_LIMIT=1 \
    NODE_OPTIONS="--max-old-space-size=256"

COPY package.json server.js seed-data.js ./
COPY public ./public

RUN mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/healthz >/dev/null || exit 1

CMD ["node", "server.js"]
