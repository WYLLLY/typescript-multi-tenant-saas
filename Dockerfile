FROM node:24.23.0-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 CI=true COREPACK_HOME=/opt/corepack
RUN corepack enable && corepack prepare pnpm@11.25.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --strict-peer-dependencies
COPY scripts/container-prisma-engines.mjs ./scripts/container-prisma-engines.mjs
RUN node scripts/container-prisma-engines.mjs

FROM dependencies AS build
COPY . .
RUN pnpm exec prisma generate --config infra/prisma-generate.config.ts
RUN pnpm build
RUN pnpm exec tsc --module commonjs --target ES2022 --moduleResolution node --esModuleInterop --skipLibCheck --outDir migration-tool scripts/provision.ts

FROM dependencies AS security-patch
COPY infra/image-policy.json ./infra/image-policy.json
COPY scripts/container-patch-runtime.mjs ./scripts/container-patch-runtime.mjs
RUN node scripts/container-patch-runtime.mjs

FROM build AS production-dependencies
RUN pnpm prune --prod --ignore-scripts

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:29ee70762214fe8190cea04ef1c0a84a8365879e047ce8f911ae5a5ab2355fa2 AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=dependencies /usr/local/bin/node /usr/local/bin/node
COPY --from=security-patch /patched/ /
ENV PATH=/usr/local/bin:/usr/bin:/bin
USER 1000:1000

FROM runtime AS web
COPY --from=build --chown=1000:1000 /app/apps/web/.next/standalone ./
EXPOSE 3100
ENV PORT=3100 HOSTNAME=0.0.0.0
CMD ["node", "apps/web/server.js"]

FROM runtime AS api
COPY --from=production-dependencies --chown=1000:1000 /app/node_modules ./node_modules
COPY --from=build --chown=1000:1000 /app/dist ./dist
EXPOSE 4100
CMD ["node", "dist/apps/api/src/main.js"]

FROM api AS worker
CMD ["node", "dist/apps/worker/src/main.js"]

# Explicit one-shot tool image. Never used as an application runtime.
FROM runtime AS migrate
COPY --from=build --chown=1000:1000 /app/node_modules ./node_modules
COPY --from=build --chown=1000:1000 /app/migration-tool ./migration-tool
COPY --from=build --chown=1000:1000 /app/prisma ./prisma
COPY --from=build --chown=1000:1000 /app/prisma.config.ts ./prisma.config.ts
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

# Inspect this target to prove exactly which inputs entered the build context.
FROM scratch AS context-audit
COPY . /context/
