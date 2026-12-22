FROM node:22-alpine
WORKDIR /app
COPY scripts ./scripts
COPY shortlist.json ./shortlist.json
ENV NODE_ENV=production
USER node
CMD ["node", "scripts/cloud-server.mjs"]

