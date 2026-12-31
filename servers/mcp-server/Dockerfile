# Build context: repository root.
#   docker build -f servers/mcp-server/Dockerfile -t mcp-server .
#
# Stage 1 installs the workspace with `bun install` and compiles the server to
# machine code with Bun's ahead-of-time compiler and `trim` (see scripts/build.ts): one
# self-contained executable without the bun CLI, the JIT or the Bun APIs the
# server never calls. Bun 1.5.0 (same version as .bun-version), pinned by digest.
# `bun compile` builds for the platform it runs on, so the image is built per arch.
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS build
WORKDIR /repo
COPY package.json bun.lock bunfig.toml tsconfig.json ./
COPY packages/brand/package.json packages/brand/
COPY packages/internal/package.json packages/internal/
COPY packages/lint/package.json packages/lint/
COPY packages/logger/package.json packages/logger/
COPY packages/metrics/package.json packages/metrics/
COPY packages/pictures/package.json packages/pictures/
COPY packages/storybook/package.json packages/storybook/
COPY servers/mcp-server/package.json servers/mcp-server/
COPY servers/curlbus-relay/package.json servers/curlbus-relay/
COPY servers/website/package.json servers/website/
RUN bun install --frozen-lockfile --production --filter israel-transit-mcp
COPY packages/brand packages/brand
COPY packages/internal packages/internal
COPY packages/logger packages/logger
COPY packages/metrics packages/metrics
COPY servers/mcp-server servers/mcp-server
RUN bun --filter israel-transit-mcp build \
  && mkdir -p /out \
  && cp servers/mcp-server/dist/mcp-server /out/mcp-server \
  && mkdir -p /out/.cache/gtfs /out/.data

# Stage 2: distroless (no shell, no package manager, no runtime to tamper with),
# non-root, read-only binary. Only the executable is copied in. It links only
# glibc (Bun carries its own TLS), so the base is glibc without OpenSSL or libstdc++.
FROM gcr.io/distroless/base-nossl-debian12:nonroot@sha256:be40c00dfabd86576d92666e87e406714d5618342de1a0c213ad232de255172e
ENV HOST=0.0.0.0 \
    PORT=3000 \
    LOG_FORMAT=json
WORKDIR /app
COPY --from=build --chown=65532:65532 /out/.cache /app/.cache
COPY --from=build --chown=65532:65532 /out/.data /app/.data
# Everything at runtime belongs to `nonroot` (uid 65532), the user the process
# runs as. Mode 555: readable and executable, with no write bit set.
COPY --from=build --chown=65532:65532 --chmod=555 /out/mcp-server /app/mcp-server
USER nonroot
EXPOSE 3000
# Flags, not env vars: --url=<health URL> and --timeout-ms=<ms> (default 3000).
HEALTHCHECK --interval=30s --timeout=5s CMD ["/app/mcp-server", "--healthcheck", "--timeout-ms=3000"]
ENTRYPOINT ["/app/mcp-server"]
