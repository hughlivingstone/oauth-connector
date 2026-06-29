FROM node:22.12-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY apps/dashboard/package.json apps/dashboard/package.json
COPY packages/crypto/package.json packages/crypto/package.json
COPY packages/policy/package.json packages/policy/package.json
COPY packages/providers/package.json packages/providers/package.json
COPY packages/server/package.json packages/server/package.json

RUN npm ci

COPY tsconfig.json tsconfig.base.json vitest.config.ts ./
COPY prisma prisma
COPY apps apps
COPY packages packages

RUN npm run db:generate
RUN npm run build
RUN npm prune --omit=dev

FROM node:22.12-alpine AS runtime

ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/worker/package.json ./apps/worker/package.json
COPY --from=build /app/apps/worker/dist ./apps/worker/dist
COPY --from=build /app/apps/dashboard/package.json ./apps/dashboard/package.json
COPY --from=build /app/apps/dashboard/dist ./apps/dashboard/dist
COPY --from=build /app/packages/crypto/package.json ./packages/crypto/package.json
COPY --from=build /app/packages/crypto/dist ./packages/crypto/dist
COPY --from=build /app/packages/policy/package.json ./packages/policy/package.json
COPY --from=build /app/packages/policy/dist ./packages/policy/dist
COPY --from=build /app/packages/providers/package.json ./packages/providers/package.json
COPY --from=build /app/packages/providers/dist ./packages/providers/dist
COPY --from=build /app/packages/server/package.json ./packages/server/package.json
COPY --from=build /app/packages/server/dist ./packages/server/dist

EXPOSE 3000

CMD ["npm", "run", "start:api"]
