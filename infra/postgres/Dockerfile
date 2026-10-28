FROM node:22-alpine@sha256:0a7108bf6c7bf5de370ffb1a3ed6be93d405b43ff159f681a8d18c0e2bc2e402
WORKDIR /app/api
COPY api/package.json api/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --chown=node:node api/src ./src
COPY --chown=node:node api/scripts/migrate-postgres.mjs api/scripts/configure-database-roles.mjs api/scripts/provision-postgres.mjs api/scripts/configurar-stripe.mjs api/scripts/sincronizar-precos-planos.mjs ./scripts/
COPY --chown=node:node infra /app/infra
USER node
ENTRYPOINT ["node"]
CMD ["scripts/migrate-postgres.mjs"]
