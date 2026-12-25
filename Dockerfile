# Medusa v2 — one image for both the server and the worker (MEDUSA_WORKER_MODE).
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# package.json pins the version; this ARG mirrors it for the upgrade queue and
# fails the build if the two drift. Bump both together.
# upgrade: npm @medusajs/medusa
ARG MEDUSA_VERSION=2.22.6
RUN grep -q "\"@medusajs/medusa\": \"${MEDUSA_VERSION}\"" package.json \
 && npm install --no-audit --no-fund
COPY . .
RUN npx medusa build && cd .medusa/server && npm install --omit=dev --no-audit --no-fund
# Medusa's own fix for a denial of service in every v2 release before 2.25.4: a crafted query
# string could block the server, on any route and without an account (medusajs/medusa#18531).
# Same one-line change as their patch for 2.15.3-2.22.7. Fails the build if the line is gone.
RUN f=.medusa/server/node_modules/@medusajs/medusa/dist/loaders/api.js \
 && [ "$(grep -c 'arrayLimit: Infinity' "$f")" = 1 ] \
 && sed -i 's/arrayLimit: Infinity/arrayLimit: 1000/' "$f" && grep -q 'arrayLimit: 1000' "$f"

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=9000
COPY --from=build /app/.medusa/server ./
COPY entrypoint.sh /
COPY wait-for-migrations.js ./
RUN chmod +x /entrypoint.sh && mkdir -p /app/static
EXPOSE 9000
ENTRYPOINT ["/entrypoint.sh"]
