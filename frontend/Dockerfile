# Frontend image for local parity: `next dev` with the API proxied to the
# backend container, so cookies stay first-party exactly as in production.
#
# Node 22 (LTS) rather than the CI's newer runtime: this image is for local
# development only, and 22 is the oldest version Next 16 supports.
FROM node:22-alpine

WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

EXPOSE 3000

# Binds all interfaces inside the container; only the published port reaches the
# host, and the dev server refuses by default to be reached from another origin.
CMD ["npm", "run", "dev", "--", "-H", "0.0.0.0", "-p", "3000"]
