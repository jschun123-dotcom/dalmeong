// 가짜 `/observatory` 응답(contracts-1A 15절 형식). api가 생기기 전 화면 확인·시연 연습용.
// 화면에는 항상 "가짜 자료" 표시가 붙는다(?fake=1일 때만 씀). 같은 now면 같은 결과(시드 고정).
import { BLOCK_MS, SERIES_BLOCKS } from './data.js';

const DAY = 24 * 3600 * 1000;
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const r2 = (v) => Math.round(Math.min(9, Math.max(0, v)) * 100) / 100;

function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fakeObservatory(nowMs = Date.now()) {
  const to = Math.floor(nowMs / BLOCK_MS) * BLOCK_MS;
  const from = to - SERIES_BLOCKS * BLOCK_MS;
  const rand = rng(Math.floor(to / DAY));

  // 실제 Kp: 잔잔하다가 사흘 전쯤 한 번 G1 정도로 올라갔다 내려옴
  const blocks = [];
  let prevActual = 2;
  for (let i = 0; i < SERIES_BLOCKS; i++) {
    const storm = 3.2 * Math.exp(-(((i - 30) / 4) ** 2));
    const actual = r2(1.6 + 0.8 * Math.sin(i / 5) + storm + (rand() - 0.5) * 0.8);
    // 예보는 직전 값을 따라가며 조금 늦고 폭풍 꼭대기를 덜 맞힘
    const forecast = r2(0.55 * prevActual + 0.45 * (1.7 + storm * 0.7) + (rand() - 0.5) * 0.5);
    prevActual = actual;
    const age = SERIES_BLOCKS - i; // 최근 블록일수록 정답이 덜 확정
    blocks.push({
      target_start: iso(from + i * BLOCK_MS),
      forecast_kp: i === 41 ? null : forecast, // 입력 부족으로 못 낸 블록 하나
      actual_kp: age <= 1 ? null : actual, // 가장 최근 블록은 정답이 아직 없음
      actual_status: age <= 1 ? null : age <= 3 ? 'provisional_swpc' : age <= 16 ? 'provisional_gfz' : 'definitive',
    });
  }

  // 기록 시각이 now보다 미래가 되지 않게, 03:00 UTC를 지난 가장 최근 날을 기준으로
  const base = Math.floor((nowMs - 3 * 3600 * 1000) / DAY) * DAY;
  const day = (n, h, m = 0) => iso(base - n * DAY + (h * 60 + m) * 60000);
  const ver = (n) => new Date(base - n * DAY).toISOString().slice(0, 10) + '-01';
  const url = () => null; // 가짜 자료에는 실제 실행 링크가 없다
  const gatePass = { pass: true, checks: [
    { id: 'G1', pass: true, reason: '지속성 기준선보다 낮음' },
    { id: 'G2', pass: true, reason: '운영 모델 + 0.01 이내' },
    { id: 'G3', pass: true, reason: '폭풍 RMSE 상한 이내' },
    { id: 'G4', pass: true, reason: 'parity 최대 차이 < 1e-4' },
  ] };

  const retrains = [
    { at: day(0, 2, 41), outcome: 'gate_failed', candidate_version: ver(0), new_blocks: 8, gate: { pass: false, checks: [
      { id: 'G1', pass: true, reason: '지속성 기준선보다 낮음' },
      { id: 'G2', pass: false, reason: '운영 모델보다 RMSE가 0.03 높음(허용 0.01)' },
      { id: 'G3', pass: true, reason: '폭풍 RMSE 상한 이내' },
      { id: 'G4', pass: true, reason: 'parity 최대 차이 < 1e-4' },
    ] }, run_url: url(1006) },
    { at: day(1, 2, 39), outcome: 'promotable', candidate_version: ver(1), new_blocks: 8, gate: gatePass, run_url: url(1005) },
    { at: day(2, 2, 40), outcome: 'no_new_samples', candidate_version: null, new_blocks: 2, gate: null, run_url: url(1004) },
    { at: day(3, 2, 42), outcome: 'promotable', candidate_version: ver(3), new_blocks: 8, gate: gatePass, run_url: url(1003) },
  ];

  const events = [
    { at: day(1, 2, 52), kind: 'promote', from_version: ver(3), to_version: ver(1), ok: true,
      reason: '게이트·parity 통과, /health·/predict 확인', run_url: url(1005) },
    { at: day(2, 9, 5), kind: 'rollback', from_version: ver(3), to_version: ver(5), ok: true,
      reason: '사람이 수동 롤백(시연 연습)', run_url: url(2001) },
    { at: day(2, 9, 20), kind: 'rollback', from_version: ver(5), to_version: ver(3), ok: true,
      reason: '연습 뒤 원래 모델로', run_url: url(2002) },
    { at: day(3, 2, 55), kind: 'promote', from_version: ver(5), to_version: ver(3), ok: false,
      reason: '/predict 확인 실패 → 자동으로 이전 모델 복귀', run_url: url(1003) },
    { at: day(3, 3, 30), kind: 'promote', from_version: ver(5), to_version: ver(3), ok: true,
      reason: '다시 실행해 통과', run_url: url(1007) },
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  return {
    now: iso(nowMs - (nowMs % 1000)),
    model: { version: ver(1), since: events.find((e) => e.ok && e.to_version === ver(1)).at },
    series: { from: iso(from), to: iso(to), blocks },
    retrains,
    events,
  };
}
