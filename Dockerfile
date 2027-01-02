FROM node:24.19.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY patches/ patches/
RUN npm ci --no-audit --no-fund
COPY next.config.ts tsconfig.json next-env.d.ts eslint.config.mjs postcss.config.mjs tailwind.config.ts LICENSE ./
COPY scripts/build.mjs scripts/pack-cli.mjs scripts/
COPY scripts/db/migrate.ts scripts/db/reindex-document-links.ts scripts/db/
COPY scripts/db/delete-account.ts scripts/db/
COPY scripts/eslint/ scripts/eslint/
COPY tools/knowledge-hub/ tools/knowledge-hub/
COPY src/ src/
COPY public/ public/
# Bundle the existing migration CLI (including its locked driver), leaving
# TypeScript, build dependencies and the Next compiler cache in this stage.
RUN node_modules/.bin/esbuild scripts/db/migrate.ts --bundle --platform=node --format=esm \
    --banner:js="import { createRequire } from 'node:module';const require=createRequire(import.meta.url);" \
    --outfile=migrate.mjs && node migrate.mjs --help >/dev/null
# Bundle the link index repair too, so self-hosted upgrades can repair derived link rows
# without publishing or exposing the private database.
RUN node_modules/.bin/esbuild scripts/db/reindex-document-links.ts --bundle --platform=node --format=esm \
    --banner:js="import { createRequire } from 'node:module';const require=createRequire(import.meta.url);" \
    --outfile=reindex.mjs && node reindex.mjs --help >/dev/null
# The offline operator command uses the app's private DB network and requires an interactive confirmation.
RUN node_modules/.bin/esbuild scripts/db/delete-account.ts --bundle --platform=node --format=esm \
    --banner:js="import { createRequire } from 'node:module';const require=createRequire(import.meta.url);" \
    --outfile=delete-account.mjs && node delete-account.mjs --help >/dev/null
RUN KM_DOCKER_BUILD=1 npm run build

FROM node:24.19.0-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build /app/migrate.mjs /app/reindex.mjs /app/LICENSE ./
COPY --from=build /app/delete-account.mjs ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]
