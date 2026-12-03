# Org agent image: `docker build -t crispy-tenders-agent agent/`
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
# Headless Chromium for submit runs: Playwright's headless shell only (no full Chrome) and its system libraries.
# About +860 MB (1.05 to 1.91 GB on arm64): the shell ~290 MB, libraries and fonts the rest.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npm ci --omit=dev && npx playwright-core install --with-deps --only-shell chromium \
  && rm -rf /var/lib/apt/lists/* && npm cache clean --force
COPY *.ts ./
COPY fonts ./fonts
# Org data is behind our API. Only runtime state lives here: chat thread ids and the SDK's transcripts, on volumes.
RUN mkdir -p /data/state /home/node/.claude && chown -R node:node /data /home/node/.claude
VOLUME ["/data/state", "/home/node/.claude"]
ENV AGENT_STATE_DIR=/data/state PORT=8788 NODE_ENV=production
USER node
EXPOSE 8788
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:8788/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.ts"]
