# syntax=docker/dockerfile:1
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
# Vite inlines VITE_* at build time, so they are build args, not runtime env.
ARG VITE_HL_NETWORK=Testnet
ARG VITE_ADDRESS_REGISTRY
ARG VITE_MOCK_BTC
ARG VITE_API_URL=/api
ARG VITE_HYPEREVM_RPC_URL
RUN npx vite build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
