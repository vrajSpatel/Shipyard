FROM node:22-alpine AS dashboard
WORKDIR /app
COPY package*.json ./
COPY dashboard/package.json dashboard/
RUN npm ci -w dashboard
COPY dashboard dashboard
RUN npm run build -w dashboard

FROM node:22-alpine
RUN apk add --no-cache git
WORKDIR /app
COPY package*.json ./
COPY server/package.json server/
RUN npm ci --omit=dev -w server
COPY server/src server/src
COPY --from=dashboard /app/dashboard/dist dashboard/dist
EXPOSE 4000
CMD ["node", "server/src/index.js"]
