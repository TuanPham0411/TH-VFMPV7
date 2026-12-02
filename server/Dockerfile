FROM node:24-alpine
WORKDIR /app
COPY --chmod=0644 package.json package-lock.json ./
RUN npm ci --omit=dev && install -d -o node -g node /data
COPY --chmod=0644 api.mjs roads.mjs voice-chat.mjs ./
USER node
CMD ["node", "api.mjs"]
