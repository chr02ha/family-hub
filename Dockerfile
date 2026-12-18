# Family Hub: one image for the Home Assistant add-on and for standalone Docker.

# Stage 1: build the web UI (needs the network for npm; the runtime image does not).
FROM node:22-bookworm-slim AS web
WORKDIR /build
# SECURITY: npm ci installs exactly the reviewed lockfile (no version drift at build time).
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# Stage 2: backend dependencies. The only runtime dependency is `sharp` (photo frame); its prebuilt libvips binary
# for the build platform (linux-arm64 / linux-x64, glibc) comes from npm.
# SECURITY: lockfile only, no dev dependencies, no install scripts (not needed by sharp >= 0.33).
FROM node:22-bookworm-slim AS backend-deps
WORKDIR /deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# Stage 3: runtime. Everything else in the backend is Node built-ins (node:sqlite, node:http, WebSocket).
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=8099 \
    DATA_DIR=/data \
    STATIC_DIR=/app/web
WORKDIR /app
COPY package.json ./
COPY --from=backend-deps /deps/node_modules ./node_modules
COPY server ./server
COPY --from=web /build/dist ./web
# NOTE: runs as root because the Home Assistant Supervisor mounts /data root-owned. For standalone use you may
# chown /data and add `USER node`.
EXPOSE 8099
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:8099/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--experimental-strip-types", "--disable-warning=ExperimentalWarning", "server/main.ts"]
