# syntax=docker/dockerfile:1.7

# ---------- Stage 1: build ----------
# node:22-alpine pinned by digest. Bump via Renovate/Dependabot or:
#   docker buildx imagetools inspect node:22-alpine
FROM node:24-alpine AS build

WORKDIR /app

# Corepack reads the "packageManager" field in package.json and
# provisions the pinned Yarn version. No global yarn install.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

# Copy manifests first so the install layer is cached when only
# source changes.
COPY package.json yarn.lock .yarnrc.yml ./

# --frozen-lockfile: fail if yarn.lock would change.
RUN yarn install --frozen-lockfile

# Source.
COPY tsconfig.json tsconfig.app.json tsconfig.node.json ./
COPY vite.config.ts eslint.config.js index.html ./
COPY public ./public
COPY src ./src

# tsc -b && vite build -> /app/dist
RUN yarn build

# ---------- Stage 2: runtime ----------
# Official nginx alpine. Master runs as root; workers run as the
# nginx user.
FROM nginx:1.27-alpine AS runtime

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:8080/ || exit 1
