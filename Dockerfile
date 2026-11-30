# portfolio-2027 — Vite build, served by nginx
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Optional analytics (self-hosted Umami); set as build variables in Coolify.
ARG VITE_UMAMI_SRC=""
ARG VITE_UMAMI_WEBSITE_ID=""
ENV VITE_UMAMI_SRC=$VITE_UMAMI_SRC VITE_UMAMI_WEBSITE_ID=$VITE_UMAMI_WEBSITE_ID
# Optional error reporting (self-hosted GlitchTip DSN).
ARG VITE_SENTRY_DSN=""
ENV VITE_SENTRY_DSN=$VITE_SENTRY_DSN
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-security.conf /etc/nginx/snippets/security.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
