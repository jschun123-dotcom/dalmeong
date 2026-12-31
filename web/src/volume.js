// 소리 크기(#70 ②, 사람 의견): 전체 / 음악 / 외부 마이크(파도) / 표정 소리. 슬라이더 값 0~1, 이 브라우저에 저장.
// 귀는 소리 크기를 비율로 느끼므로 슬라이더 값의 제곱을 음량(gain)으로 쓴다(절반 = 약 −12 dB).
// 기본값은 작게(사람 의견: 음악이 큼). 저장을 못 하거나 깨진 값이면 기본값으로 동작.

export const VOLUME_CHANNELS = ['master', 'music', 'mic', 'face'];
export const VOLUME_LABELS = { master: '전체 음량', music: '노래·우주 소리', mic: '파도', face: '표정 소리' }; // #169: 이름을 하는 일대로(외부 마이크 → 파도)
export const VOLUME_DEFAULTS = Object.freeze({ master: 0.8, music: 0.7, mic: 0.9, face: 0.8 }); // music 0.7: 사람 11/23 22시 고른 값(예전 0.6), 저장한 값이 있으면 그 값
const KEY = 'dalmeong.volume';

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** 슬라이더 값(0~1) → 음량. 범위 밖은 자름, 숫자가 아니면 0 */
export function sliderToGain(x) {
  const v = Number.isFinite(x) ? clamp01(x) : 0;
  return v * v;
}

/** 채널의 실제 음량 = 전체 × 채널 (둘 다 제곱 곡선) */
export function channelGain(vol, channel) {
  return sliderToGain(vol.master) * sliderToGain(vol[channel]);
}

/** 저장된 값(어떤 모양이든)을 4채널 값으로. 빠지거나 잘못된 채널은 기본값 */
export function normalizeVolumes(raw) {
  const out = { ...VOLUME_DEFAULTS };
  if (raw && typeof raw === 'object') {
    for (const ch of VOLUME_CHANNELS) {
      const v = raw[ch];
      if (typeof v === 'number' && Number.isFinite(v)) out[ch] = clamp01(v);
    }
  }
  return out;
}

export function loadVolumes(storage) {
  try {
    const s = storage?.getItem(KEY);
    return normalizeVolumes(s ? JSON.parse(s) : null);
  } catch {
    return { ...VOLUME_DEFAULTS };
  }
}

export function saveVolumes(storage, vol) {
  try {
    storage?.setItem(KEY, JSON.stringify(normalizeVolumes(vol)));
  } catch {
    /* 저장 못 하면 이번만 */
  }
}
