# --- Stage 1: build the frontend ---
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# --- Stage 2: PocketBase serves the API and the built SPA from pb_public ---
FROM alpine:3.20
ARG PB_VERSION=0.39.5
RUN apk add --no-cache ca-certificates unzip
ADD https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_amd64.zip /tmp/pb.zip
RUN unzip /tmp/pb.zip pocketbase -d /pb && rm /tmp/pb.zip

WORKDIR /pb
COPY pb/pb_migrations ./pb_migrations
COPY pb/pb_hooks ./pb_hooks
COPY --from=build /app/dist ./pb_public

EXPOSE 8090
# pb_data is a volume so habits survive container rebuilds
CMD ["/pb/pocketbase", "serve", "--http=0.0.0.0:8090"]
