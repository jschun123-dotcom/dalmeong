// 곡 파일 받기(#11): web/music/catalog.json의 download_url에서 받아 SHA-256을 확인하고 web/public/music/에 둔다.
// 곡 파일은 용량이 커서(약 15.7 MB) 저장소에 넣지 않는다. web 이미지를 만들 때 Dockerfile의 music 단계가
// 이 스크립트로 받아 이미지에 넣는다(#205) — 해시가 다르거나 끝내 못 받으면 빌드가 실패한다.
// 사용: node web/tools/fetch_music.mjs   (이미 있고 해시가 맞으면 건너뜀. 의존성 없음, Node 18+)
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadVerified, sha256 } from './fetch-music-lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
// Wikimedia 정책: 무엇인지 알 수 있는 User-Agent. 개인 연락처는 넣지 않는다
const USER_AGENT = 'dalmeong-edu-project/0.1 (educational coursework; one-time download of a CC BY 3.0 recording)';

async function fetchTrack(track) {
  const out = join(WEB, 'public', track.file.replace(/^\//, ''));
  if (!track.download_url) {
    // #202: 저장소에 직접 넣은 곡(web/public/music/) — 받지 않음. 이미지에는 빌드 단계(public → dist)가 담고, 해시는 deploy 시험이 확인
    console.log(`저장소에 있음(받지 않음): ${track.file}`);
    return true;
  }
  if (existsSync(out) && sha256(readFileSync(out)) === track.sha256) {
    console.log(`있음(해시 일치): ${out}`);
    return true;
  }
  console.log(`받는 중: ${track.download_url}`);
  let buf;
  try {
    buf = await downloadVerified(track, { userAgent: USER_AGENT });
  } catch (e) {
    console.error(`실패: ${e.message}`);
    if (e.message.startsWith('HTTP 429')) {
      console.error(
        '  Wikimedia가 요청을 잠시 막았습니다(429). 몇 분~몇 시간 뒤 다시 실행하거나, 다른 네트워크(서버)에서 받거나,\n' +
          `  브라우저로 ${track.source_url} 의 원본 파일을 받아 ${out} 에 두세요(실행하면 해시를 확인합니다).`,
      );
    }
    return false;
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(`${out}.part`, buf);
  renameSync(`${out}.part`, out); // 다 받은 뒤에만 이름을 바꿔, 반쯤 받은 파일이 쓰이지 않게
  console.log(`완료: ${out} (${(buf.length / 1e6).toFixed(1)} MB, 해시 일치)`);
  return true;
}

const { tracks } = JSON.parse(readFileSync(join(WEB, 'music', 'catalog.json'), 'utf8'));
let ok = true;
for (const t of tracks) ok = (await fetchTrack(t)) && ok;
process.exit(ok ? 0 : 1);
