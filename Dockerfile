# gachamap API 이미지. 홈서버 스테이징과 (전환 후) Railway 운영이 같은 이미지를 쓴다.
# 빌드: docker build -t gachamap-api .
# 실행 전 마이그레이션: docker run --rm --env-file <env> gachamap-api node dist/scripts/migrate.js

FROM node:22-bookworm-slim AS build
WORKDIR /app
# bcrypt 미리 빌드된 바이너리를 못 받을 때를 대비한 컴파일 도구 (빌드 단계에만 있다)
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/sql ./sql
# 업로드 이미지 폴더. 배포해도 남도록 볼륨을 여기에 붙인다.
RUN mkdir -p uploads && chown node:node uploads
USER node
EXPOSE 8060
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8060)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
