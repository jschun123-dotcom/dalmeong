// 개발 서버만: /api/* 를 로컬 api로(아래), /room/* 를 로컬 room(기본 http://localhost:8001)으로 넘긴다(웹소켓 포함). 배포에서는 caddy가 같은 일을 한다.
// Host를 바꾸지 않으므로(changeOrigin: false) room의 "같은 출처만 허용" 검사를 그대로 통과한다.
// 페이지 두 개: 힐링 공간(index.html)과 관측소(observatory.html, #85). 빌드하면 dist/observatory.html이 생긴다.
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    proxy: {
      // /api/* → 로컬 api(기본 http://localhost:8000), 접두를 뗌 — 배포의 caddy handle_path /api/*와 같게(#153)
      '^/api/': {
        target: process.env.API_URL || 'http://localhost:8000',
        rewrite: (p) => p.replace(/^\/api/, ''),
      },
      '/room': {
        target: process.env.ROOM_URL || 'http://localhost:8001',
        ws: true,
        rewrite: (p) => p.replace(/^\/room/, ''),
      },
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        observatory: resolve(import.meta.dirname, 'observatory.html'),
      },
    },
  },
});
