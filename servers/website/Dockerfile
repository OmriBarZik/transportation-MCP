# Build context: repository root.
#   docker build -f servers/website/Dockerfile -t transit-website .
#
# Same build as the other servers: stage 1 installs the workspace and compiles
# the site (pages, stylesheet and preview image embedded) to one executable with
# `bun compile --trim`. Bun 1.5.0 (same version as .bun-version), pinned by digest.
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS build
WORKDIR /repo
COPY package.json bun.lock bunfig.toml ./
COPY packages/logger/package.json packages/logger/
COPY servers/mcp-server/package.json servers/mcp-server/
COPY servers/curlbus-relay/package.json servers/curlbus-relay/
COPY servers/website/package.json servers/website/
RUN bun install --frozen-lockfile --production --filter transit-website
COPY packages/logger packages/logger
COPY servers/website servers/website
RUN bun --filter transit-website build \
  && mkdir -p /out \
  && cp servers/website/dist/transit-website /out/transit-website

# Stage 2: distroless, non-root, read-only binary (see servers/curlbus-relay/Dockerfile).
FROM gcr.io/distroless/base-nossl-debian12:nonroot@sha256:be40c00dfabd86576d92666e87e406714d5618342de1a0c213ad232de255172e
ENV SITE_HOST=0.0.0.0 \
    SITE_PORT=3002 \
    LOG_FORMAT=json
WORKDIR /app
COPY --from=build --chown=65532:65532 --chmod=555 /out/transit-website /app/transit-website
USER nonroot
EXPOSE 3002
# Flags, not env vars: --url=<health URL> and --timeout-ms=<ms> (default 3000).
HEALTHCHECK --interval=30s --timeout=5s CMD ["/app/transit-website", "--healthcheck", "--timeout-ms=3000"]
ENTRYPOINT ["/app/transit-website"]
