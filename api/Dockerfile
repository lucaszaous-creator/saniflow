FROM node:22-alpine@sha256:0a7108bf6c7bf5de370ffb1a3ed6be93d405b43ff159f681a8d18c0e2bc2e402
# Correções de segurança do Alpine que saem antes de a imagem do Node ser
# reconstruída (o Trivy do CI reprova HIGH/CRITICAL com correção). Tenta até 3
# vezes, como o npm ci abaixo.
RUN for tentativa in 1 2 3; do \
      apk upgrade --no-cache && ok=1 && break; \
      echo "apk upgrade falhou (tentativa $tentativa de 3)"; sleep 15; \
    done; [ "$ok" = 1 ]
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
# O npm ci tenta até 3 vezes: uma queda de rede do registro do npm não derruba
# o build (a imagem do Caddy faz o mesmo com os módulos Go). Se as 3 falharem,
# o build falha.
RUN for tentativa in 1 2 3; do \
      npm ci --omit=dev --ignore-scripts --fetch-retries=4 && ok=1 && break; \
      echo "npm ci falhou (tentativa $tentativa de 3)"; rm -rf node_modules; sleep 15; \
    done; [ "$ok" = 1 ] \
    && npm cache clean --force \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --chown=node:node src ./src
USER node
EXPOSE 8080
CMD ["node", "src/server.js"]
