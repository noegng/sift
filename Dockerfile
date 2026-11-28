# Sift : un seul service (page web + API de risque + API de démo), devnet.
# Les clés ne sont JAMAIS dans l'image : SIFT_ORACLE_SECRET et SIFT_BOT_SECRET arrivent par l'hébergeur.
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY services/risk/package.json services/risk/
COPY services/agent/package.json services/agent/
RUN npm ci --omit=dev --workspaces --include-workspace-root && npm cache clean --force
COPY packages ./packages
COPY services ./services
COPY apps/web ./apps/web
COPY deploy ./deploy
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
USER node
CMD ["node", "services/app/server.mjs"]
