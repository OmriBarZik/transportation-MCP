# Build context: repository root.
#   docker build -f packages/curlbus-relay/Dockerfile -t curlbus-relay .
FROM node:26.15.1-alpine AS build
RUN npm install --global pnpm@12.30.1
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/mcp-server/package.json packages/mcp-server/
COPY packages/curlbus-relay/package.json packages/curlbus-relay/
RUN pnpm install --frozen-lockfile --filter curlbus-relay --prod
COPY packages/curlbus-relay packages/curlbus-relay
RUN pnpm deploy --filter curlbus-relay --prod /app

FROM node:26.15.1-alpine
ENV NODE_ENV=production \
    RELAY_HOST=0.0.0.0 \
    RELAY_PORT=3001
WORKDIR /app
COPY --from=build --chown=root:root /app /app
RUN rm -rf /app/test /app/Dockerfile
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3001/health || exit 1
# Same Node permission model as `pnpm start`: network + read the app; no writes at all.
CMD ["node", "--use-env-proxy", "--permission", "--allow-net", "--allow-fs-read=/app", "src/index.ts"]
