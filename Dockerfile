FROM node:24.19.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY patches/ patches/
RUN npm ci --no-audit --no-fund
COPY next.config.ts tsconfig.json next-env.d.ts eslint.config.mjs postcss.config.mjs tailwind.config.ts LICENSE ./
COPY scripts/build.mjs scripts/pack-cli.mjs scripts/
COPY scripts/db/migrate.ts scripts/db/reindex-document-links.ts scripts/db/
COPY scripts/db/make-image-copies.ts scripts/db/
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
# And the copies of older images. sharp is native, so the bundle uses the one in the app's own node_modules.
RUN node_modules/.bin/esbuild scripts/db/make-image-copies.ts --bundle --platform=node --format=esm --external:sharp \
    --banner:js="import { createRequire } from 'node:module';const require=createRequire(import.meta.url);" \
    --outfile=image-copies.mjs && node image-copies.mjs --help >/dev/null
RUN KM_DOCKER_BUILD=1 npm run build

FROM node:24.19.0-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build /app/migrate.mjs /app/reindex.mjs /app/LICENSE ./
COPY --from=build /app/image-copies.mjs ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]
