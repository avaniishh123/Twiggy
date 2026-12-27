FROM node:22-slim AS build
WORKDIR /srv
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN GENIE_STANDALONE=true npm run build

FROM node:22-slim
WORKDIR /srv
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /srv/.next/standalone .
COPY --from=build /srv/.next/static .next/static
COPY --from=build /srv/public public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
