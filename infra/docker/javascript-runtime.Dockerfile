# Glide generic JavaScript/TypeScript deployment runtime
# Supports framework apps such as Next.js, Vite, NestJS, Express, and others.
# Image name: glide-javascript-runtime
# Image version: 0.1.0
FROM node:22-bookworm-slim

ENV BUN_INSTALL="/root/.bun"
ENV PATH="$BUN_INSTALL/bin:$PATH"

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates \
    git \
    python3 \
    make \
    g++ \
    curl \
    unzip \
  && corepack enable \
  && curl -fsSL https://bun.sh/install | bash \
  && apt-get purge -y --auto-remove curl unzip \
  && rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/*

WORKDIR /workspace
