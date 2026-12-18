# Build context: repository root.
#   docker build -f servers/curlbus-relay/Dockerfile -t curlbus-relay .
#
# Stage 1 installs the workspace with `bun install` and compiles the server ahead
# of time with `bun build --compile --bytecode` into one self-contained executable.
# Bun canary until Bun 1.5 is released (same channel as .bun-version), pinned by digest.
FROM oven/bun:canary@sha256:73dac692ea1871243b4995c556362fa466c046440b89efe65c870cd83cb35c3e AS build
WORKDIR /repo
COPY package.json bun.lock bunfig.toml ./
COPY packages/logger/package.json packages/logger/
COPY servers/mcp-server/package.json servers/mcp-server/
COPY servers/curlbus-relay/package.json servers/curlbus-relay/
RUN bun install --frozen-lockfile --production --filter curlbus-relay
COPY packages/logger packages/logger
COPY servers/curlbus-relay servers/curlbus-relay
RUN bun --filter curlbus-relay build \
  && mkdir -p /out \
  && cp servers/curlbus-relay/dist/curlbus-relay /out/curlbus-relay

# Stage 2: distroless (no shell, no package manager, no runtime to tamper with),
# non-root, read-only binary. Only the executable is copied in.
FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f
ENV RELAY_HOST=0.0.0.0 \
    RELAY_PORT=3001 \
    LOG_FORMAT=json
WORKDIR /app
# The process always runs as `nonroot` (USER below). The file is owned by root
# and mode 555 only so that this non-root process can execute its binary but
# can never modify or replace it.
COPY --from=build --chown=root:root --chmod=555 /out/curlbus-relay /app/curlbus-relay
USER nonroot
EXPOSE 3001
# Flags, not env vars: --url=<health URL> and --timeout-ms=<ms> (default 3000).
HEALTHCHECK --interval=30s --timeout=5s CMD ["/app/curlbus-relay", "--healthcheck", "--timeout-ms=3000"]
ENTRYPOINT ["/app/curlbus-relay"]
