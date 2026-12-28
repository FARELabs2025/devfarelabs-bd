FROM node:22-alpine AS base
RUN apk add --no-cache chromium nss freetype harfbuzz ca-certificates ttf-freefont libstdc++ gcompat
ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser
WORKDIR /app

FROM base AS deps
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS builder
COPY . .
RUN npm run build

FROM builder AS production-deps
RUN npm prune --omit=dev && npm cache clean --force

FROM base AS runner
ENV NODE_ENV=production \
    PORT=3002
COPY --from=builder /app/package.json ./
COPY --from=builder /app/dist ./dist
COPY --from=production-deps /app/node_modules ./node_modules
RUN mkdir -p logs temp uploads && chown -R node:node logs temp uploads

USER node
EXPOSE 3002
CMD ["node", "dist/server.js"]
