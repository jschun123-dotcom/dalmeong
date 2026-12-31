# web 이미지 (이슈 #14, ARCHITECTURE 6-2 이미지 4개 중 web)
# 1단계: Vite로 화면을 빌드한다(check.sh와 같은 `npm ci` + `npm run build` — 빌드 전에 vitest가 돈다).
# 2단계: 빌드 결과(정적 파일)만 Caddy에 담아 8080에서 내준다. HTTPS·경로 나누기는 앞단 caddy(#22)가 한다.
# 곡(#182): 이미지에 넣지 않는다. 버킷 music/(music.yml이 올림) → 배포 때 서버 music/ → compose가 /srv/music으로 연결.
#   (예전 #205: 빌드 때 Wikimedia에서 받음 — 곡이 늘면 429로 빌드가 막혀서 바꿈)
# 빌드: docker build -t dalmeong-web web/
FROM node:26-slim AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM caddy:2.10-alpine
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /web/dist /srv
USER nobody
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
