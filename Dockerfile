# All of Twiggy in one image: web app, MCP server and Commerce API. deploy/start.mjs runs them.
# It needs DATABASE_URL, JWT_SECRET and GEMINI_API_KEY, and listens on PORT (3000 when not set).
FROM node:22-slim AS mcp
WORKDIR /srv
COPY mcp-server/package.json mcp-server/package-lock.json ./
RUN npm ci
COPY mcp-server .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim AS genie
WORKDIR /srv
COPY genie/package.json genie/package-lock.json ./
RUN npm ci
COPY genie .
RUN GENIE_STANDALONE=true npm run build

FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
ENV NODE_ENV=production PYTHONUNBUFFERED=1 PATH=/opt/venv/bin:$PATH
COPY requirements.txt .
RUN python3 -m venv /opt/venv && pip install --no-cache-dir -r requirements.txt
COPY alembic.ini .
COPY alembic alembic
COPY app app
COPY data data
COPY scripts/__init__.py scripts/seed.py scripts/
COPY deploy deploy
COPY --from=mcp /srv/node_modules mcp-server/node_modules
COPY --from=mcp /srv/dist mcp-server/dist
COPY --from=mcp /srv/package.json mcp-server/
COPY --from=genie /srv/.next/standalone genie
COPY --from=genie /srv/.next/static genie/.next/static
COPY --from=genie /srv/public genie/public
USER node
EXPOSE 3000
CMD ["node", "deploy/start.mjs"]
