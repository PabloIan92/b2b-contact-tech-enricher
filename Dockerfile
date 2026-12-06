FROM apify/actor-node:22

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY .actor ./.actor
COPY src ./src

RUN mkdir -p /app/storage && chown -R node:node /app/storage

ENV NODE_ENV=production
USER node
CMD ["node", "src/main.js"]
