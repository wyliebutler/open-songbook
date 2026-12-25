FROM node:24-alpine

RUN apk add --no-cache poppler-utils font-liberation tesseract-ocr tesseract-ocr-data-eng su-exec

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/app/data \
    PUID=1000 \
    PGID=1000 \
    OMP_THREAD_LIMIT=1 \
    NODE_OPTIONS="--max-old-space-size=256"

COPY package.json server.js seed-data.js ./
COPY public ./public

RUN mkdir -p /app/data && chown -R node:node /app \
    && printf '%s\n' \
      '#!/bin/sh' \
      'set -e' \
      'if [ "$(id -u)" = "0" ]; then' \
      '  TARGET_UID="${PUID:-1000}"' \
      '  TARGET_GID="${PGID:-1000}"' \
      '  case "$TARGET_UID" in ""|*[!0-9]*) TARGET_UID=1000 ;; esac' \
      '  case "$TARGET_GID" in ""|*[!0-9]*) TARGET_GID=1000 ;; esac' \
      '  DATA_PATH="${DATA_DIR:-/app/data}"' \
      '  mkdir -p "$DATA_PATH" 2>/dev/null || true' \
      '  chown "$TARGET_UID:$TARGET_GID" "$DATA_PATH" 2>/dev/null || true' \
      '  for f in "$DATA_PATH"/songbook.sqlite*; do' \
      '    [ -e "$f" ] && chown "$TARGET_UID:$TARGET_GID" "$f" 2>/dev/null || true' \
      '  done' \
      '  exec su-exec "$TARGET_UID:$TARGET_GID" "$@"' \
      'fi' \
      'exec "$@"' \
      > /usr/local/bin/docker-entrypoint.sh \
    && chmod 0755 /usr/local/bin/docker-entrypoint.sh

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/healthz >/dev/null || exit 1

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server.js"]
