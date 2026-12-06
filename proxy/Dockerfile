# Tripwire proxy. Build from the repo root:
#   npm run build:proxy && docker build -f proxy/Dockerfile -t tripwire-proxy .
# [Ember, 30 Nov 2026] The bundle carries its one dependency, so no npm install here.
FROM node:22-alpine
WORKDIR /app
COPY proxy/dist/server.js ./server.js
ENV NODE_ENV=production
EXPOSE 3001
USER node
CMD ["node", "server.js"]
