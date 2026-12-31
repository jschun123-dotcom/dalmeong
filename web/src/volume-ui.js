// 설정의 '소리' 묶음(#70 ②): 음량 슬라이더 4개(전체·음악·외부 마이크·표정 소리). 숨소리 켜기는 #202 ⑤에서 뺌(숨소리 자체를 없앰).
// 값은 이 브라우저에 저장(volume.js). 소리 장치는 여기서 만들지 않고, 이미 있으면 바로 반영한다.
import { settingsStorage } from './settings-store.js'; // #169 내 설정 기억하기
import { VOLUME_CHANNELS, VOLUME_LABELS, loadVolumes, saveVolumes } from './volume.js';
import { peekHelmetAudio, rememberSettings } from './helmet-audio.js';

export function mountVolumeSettings() {
  const storage = settingsStorage();
  const vol = loadVolumes(storage);
  const fs = document.createElement('fieldset');
  fs.id = 'volume-settings';
  const legend = document.createElement('legend');
  legend.textContent = '소리 (헬멧 안)';
  fs.append(legend);
  for (const ch of VOLUME_CHANNELS) {
    const label = document.createElement('label');
    label.htmlFor = `vol-${ch}`;
    const row = document.createElement('span');
    row.className = 'row';
    const name = document.createElement('span');
    name.textContent = VOLUME_LABELS[ch];
    const value = document.createElement('span');
    row.append(name, value);
    const input = Object.assign(document.createElement('input'), { id: `vol-${ch}`, type: 'range', min: '0', max: '1', step: '0.01' });
    input.value = String(vol[ch]);
    const show = () => { value.textContent = `${Math.round(vol[ch] * 100)}`; };
    show();
    input.addEventListener('input', () => {
      vol[ch] = Number(input.value);
      show();
      saveVolumes(storage, vol);
      rememberSettings({ vol }); // 저장이 막혀도 소리 장치가 이 값으로 시작
      peekHelmetAudio()?.setVolumes(vol);
      globalThis.dispatchEvent?.(new CustomEvent('dalmeong-volume', { detail: { ...vol } })); // #312 ⓑ YouTube 음량도(main.js)
    });
    label.append(row, input);
    fs.append(label);
  }
  const settings = document.getElementById('settings');
  const firstFieldset = settings?.querySelector('fieldset');
  if (firstFieldset) settings.insertBefore(fs, firstFieldset);
  else settings?.append(fs);
}
