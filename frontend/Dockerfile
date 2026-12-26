# AEGENTIX frontend container: build the Vite bundle, serve it with nginx.
# nginx also proxies /api/ to the backend service so the browser stays same-origin
# (cookies + CSRF behave exactly as in local development).

# ---- Build stage -----------------------------------------------------------
FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY tsconfig.json tsconfig.app.json tsconfig.node.json ./
COPY vite.config.ts index.html postcss.config.js tailwind.config.js ./
COPY src ./src

# Typecheck and build the application only. The root `tsconfig.json` also
# references `tsconfig.node.json` (vite/playwright configs and e2e tests), which
# are intentionally excluded from the production image context, so the image
# compiles `tsconfig.app.json` directly and then bundles with Vite.
RUN npx tsc -p tsconfig.app.json --noEmit && npx vite build

# ---- Runtime stage ---------------------------------------------------------
FROM nginx:1.27-alpine

RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
