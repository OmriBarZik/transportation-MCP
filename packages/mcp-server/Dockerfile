# Build context: repository root.
#   docker build -f packages/mcp-server/Dockerfile -t israel-transit-mcp .
FROM node:26.15.1-alpine AS build
RUN npm install --global pnpm@12.30.1
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/mcp-server/package.json packages/mcp-server/
COPY packages/curlbus-relay/package.json packages/curlbus-relay/
RUN pnpm install --frozen-lockfile --filter israel-transit-mcp --prod
COPY packages/mcp-server packages/mcp-server
RUN pnpm deploy --filter israel-transit-mcp --prod /app

FROM node:26.15.1-alpine
ENV NODE_ENV=production \
    TRANSIT_TRANSPORT=http \
    HOST=0.0.0.0 \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=root:root /app /app
RUN rm -rf /app/test /app/scripts /app/Dockerfile \
  && mkdir -p /app/.cache/gtfs \
  && chown -R node:node /app/.cache
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
# Same Node permission model as `pnpm start`: read the app, write only the GTFS cache.
CMD ["node", "--use-env-proxy", "--permission", "--allow-net", "--allow-fs-read=/app", "--allow-fs-write=/app/.cache/*", "src/index.ts"]
