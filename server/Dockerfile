FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.mjs chain.mjs ./
ENV DATA_DIR=/app/data PORT=8791
USER node
CMD ["node", "server.mjs"]
