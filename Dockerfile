# API and worker image. Start the worker with: node dist/src/worker.js
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci
COPY server server
RUN npm run build -w server

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --omit=dev -w server
COPY --from=build /app/server/dist server/dist
USER node
WORKDIR /app/server
EXPOSE 8787
CMD ["node", "dist/src/main.js"]
