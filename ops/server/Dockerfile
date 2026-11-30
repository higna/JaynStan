FROM node:22-bookworm-slim AS build

WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/server/package.json ./apps/server/package.json
COPY apps/client/package.json ./apps/client/package.json
RUN npm ci --no-audit --no-fund
COPY apps/server ./apps/server
RUN npm run build:server

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /repo

COPY --from=build /repo/package.json ./package.json
COPY --from=build /repo/package-lock.json ./package-lock.json
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/apps/server/package.json ./apps/server/package.json
COPY --from=build /repo/apps/server/dist ./apps/server/dist
COPY --from=build /repo/apps/server/public ./apps/server/public

WORKDIR /repo/apps/server
EXPOSE 2500
CMD ["npm", "run", "start:prod"]
