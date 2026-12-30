# Family Hub: one image for the Home Assistant add-on and for standalone Docker.

# Stage 1: build the web UI (needs the network for npm; the runtime image does not).
FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS web
WORKDIR /build
# SECURITY: npm ci installs exactly the reviewed lockfile (no version drift at build time).
COPY web/package.json web/package-lock.json ./
RUN npm install --global "$(node -p "require('./package.json').packageManager")"
RUN npm ci --no-audit --no-fund
COPY web/ ./
# The web build reads the languages from ../../../translations (see web/src/lib/i18n.svelte.ts).
COPY translations /translations
RUN npm run build

# Stage 2: backend dependencies. The only runtime dependency is `sharp` (photo frame); its prebuilt libvips binary
# for the build platform (linux-arm64 / linux-x64, glibc) comes from npm.
# SECURITY: lockfile only, no dev dependencies, no install scripts (not needed by sharp >= 0.33).
FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS backend-deps
WORKDIR /deps
COPY package.json package-lock.json ./
RUN npm install --global "$(node -p "require('./package.json').packageManager")"
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# Stage 3: runtime. Everything else in the backend is Node built-ins (node:sqlite, node:http, WebSocket).
FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
# SECURITY: nothing installs packages at run time, so the bundled npm (and its own dependencies) is removed.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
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
