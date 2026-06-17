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
COPY packages/marketplace/package.json packages/marketplace/package.json
COPY apps/api/package.json apps/api/package.json

RUN pnpm install --frozen-lockfile

FROM deps AS build

COPY packages/shared packages/shared
COPY packages/marketplace packages/marketplace
COPY apps/api apps/api

RUN pnpm --filter @glide/shared build
RUN pnpm --filter @glide/marketplace build
RUN pnpm --filter @glide/api build

FROM base AS prod-deps

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/config/package.json packages/config/package.json
COPY packages/config/tsconfig packages/config/tsconfig
COPY packages/shared/package.json packages/shared/package.json
COPY packages/marketplace/package.json packages/marketplace/package.json
COPY apps/api/package.json apps/api/package.json

RUN pnpm install --prod --frozen-lockfile

FROM base AS runner

RUN apk add --no-cache docker-cli git

ENV NODE_ENV="production"
ENV API_HOST="0.0.0.0"
ENV API_PORT="3001"

COPY --from=prod-deps /app /app
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/packages/marketplace/dist packages/marketplace/dist
COPY --from=build /app/packages/marketplace/templates packages/marketplace/templates
COPY --from=build /app/apps/api/dist apps/api/dist
COPY scripts/addserver.sh scripts/addserver.sh

WORKDIR /app/apps/api

EXPOSE 3001

CMD ["node", "dist/index.js"]
