# syntax=docker/dockerfile:1
FROM node:26-bookworm-slim AS build
WORKDIR /app

# O lockfile do Baileys referencia libsignal via SSH. Use o repositório público por HTTPS.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git \
    && rm -rf /var/lib/apt/lists/* \
    && git config --global url.https://github.com/.insteadOf ssh://git@github.com/

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/whatsapp-worker/package.json apps/whatsapp-worker/
RUN npm ci --workspace=packages/shared --workspace=apps/whatsapp-worker --no-audit --no-fund

COPY packages/shared/tsconfig.json packages/shared/
COPY packages/shared/src packages/shared/src
COPY apps/whatsapp-worker/tsconfig.json apps/whatsapp-worker/
COPY apps/whatsapp-worker/src apps/whatsapp-worker/src
RUN npm run build:shared \
    && npm run build --workspace=apps/whatsapp-worker \
    && npm prune --omit=dev --workspace=packages/shared --workspace=apps/whatsapp-worker --no-audit --no-fund

FROM node:26-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/shared/package.json ./packages/shared/
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/apps/whatsapp-worker/package.json ./apps/whatsapp-worker/
COPY --from=build /app/apps/whatsapp-worker/dist ./apps/whatsapp-worker/dist

# Preserve o cache gravável do Tesseract para o usuário do processo.
WORKDIR /tmp
USER node
CMD ["node", "/app/apps/whatsapp-worker/dist/index.js"]
