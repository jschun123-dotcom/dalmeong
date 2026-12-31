// 빌드 뒤: 개발 서버용으로 받은 public/images/(태양 7일 등, git 제외)가 dist에 섞여 배포되지 않게 지운다.
// 배포에서는 caddy가 수집기 폴더를 /images/로 준다(계약 6·13절).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'images');
fs.rmSync(dir, { recursive: true, force: true });
