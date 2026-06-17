FROM node:22-alpine AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"

RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

WORKDIR /app

FROM base AS deps

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY packages/config/package.json packages/config/package.json
COPY packages/config/tsconfig packages/config/tsconfig
COPY packages/shared/package.json packages/shared/package.json
COPY apps/worker/package.json apps/worker/package.json

RUN pnpm install --frozen-lockfile

FROM deps AS build

COPY packages/shared packages/shared
COPY apps/worker apps/worker

RUN pnpm --filter @glide/shared build
RUN pnpm --filter @glide/worker build

FROM base AS prod-deps

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/config/package.json packages/config/package.json
COPY packages/config/tsconfig packages/config/tsconfig
COPY packages/shared/package.json packages/shared/package.json
COPY apps/worker/package.json apps/worker/package.json

RUN pnpm install --prod --frozen-lockfile

FROM base AS runner

RUN apk add --no-cache docker-cli docker-cli-compose

ENV NODE_ENV="production"
ENV WORKER_HOST="0.0.0.0"
ENV WORKER_PORT="3002"

COPY --from=prod-deps /app /app
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/worker/dist apps/worker/dist

WORKDIR /app/apps/worker

EXPOSE 3002

CMD ["node", "dist/index.js"]
