# App only: the image contains no analysis data and no .env. Admin uploads stay closed
# because ADMIN_TOKEN is not set, and the Admin tab is compiled out (VITE_ENABLE_ADMIN=false).

FROM node:24-bookworm-slim AS build
# better-sqlite3 compiles from source when no prebuilt binary matches this platform.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV VITE_ENABLE_ADMIN=false
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 DB_PATH=data/app.db
WORKDIR /app
COPY package.json package-lock.json ./
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && npm ci --omit=dev \
    && apt-get purge -y python3 make g++ && apt-get autoremove -y \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p data && chown node:node data
COPY server ./server
COPY drizzle ./drizzle
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8080
CMD ["node", "server/index.ts"]
