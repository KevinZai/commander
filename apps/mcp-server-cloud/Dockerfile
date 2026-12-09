# Multi-stage production image for Fly.io.
# Secrets are injected at runtime with `fly secrets set`; never bake them here.

FROM node:22-alpine AS deps

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --prefer-offline --no-audit

FROM node:22-alpine AS builder

WORKDIR /app

COPY tsconfig.json ./
COPY src/ ./src/
COPY scripts/ ./scripts/
# The catalog: registry.yaml plus every file it references, bundled into the
# build context by `node scripts/bundle-catalog.mjs` before this build. The
# context is this directory, so the repo's skills/ are not visible from here.
COPY data/ ./data/
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/package.json ./package.json

# prebuild has no repo to bundle from in here, so it verifies data/ against its
# manifest instead and fails the build when the catalog is missing or incomplete.
RUN npm run build

FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package.json package-lock.json* ./
RUN npm ci --prefer-offline --omit=dev --no-audit \
  && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/data ./data
COPY scripts/bundle-catalog.mjs scripts/check-image-catalog.mjs ./scripts/

RUN addgroup -g 1001 -S nodejs && adduser -S commander -u 1001
USER commander

# Acceptance check on the finished image, as the runtime user: the built server
# returns a known skill from /app/data with fetch disabled, or the build fails.
RUN node scripts/check-image-catalog.mjs

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:8080/health || exit 1

# node --experimental-vm-modules not needed for ESM top-level await in Node 22
CMD ["node", "dist/index.js"]
