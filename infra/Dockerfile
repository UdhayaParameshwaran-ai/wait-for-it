# Builds the api or the worker: docker build -f infra/Dockerfile --build-arg APP=api .
FROM node:24-alpine AS build
ARG APP
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter "@wfi/${APP}" build
# Copies the app with only its production dependencies into /out.
RUN pnpm --filter "@wfi/${APP}" deploy --prod --legacy /out

FROM node:24-alpine
ENV NODE_ENV=production HOST=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
CMD ["node", "--enable-source-maps", "dist/main.js"]
