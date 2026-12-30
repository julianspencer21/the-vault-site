# Build from the repository root: docker build -f platform/Dockerfile .
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY platform/package.json platform/package-lock.json ./
RUN npm ci --omit=dev
COPY platform/server ./server
COPY platform/shared ./shared
COPY platform/public ./public
COPY platform/seed ./seed
COPY platform/start.sh ./start.sh
EXPOSE 3000
CMD ["sh", "start.sh"]
