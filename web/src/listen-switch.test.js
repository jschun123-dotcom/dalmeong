// 계약(#281, 사람 11/23): 달 라디오와 YouTube는 겹쳐 들리지 않음. YouTube를 열면 라디오 멈춤, 닫으면 켜져 있던 라디오만 다시,
// 라디오를 켜면 YouTube 닫힘.
import { describe, expect, it, vi } from 'vitest';
import { createListenSwitch } from './listen-switch.js';

function make(on = true) {
  const radio = { on, isOn: () => radio.on, pause: vi.fn(() => { radio.on = false; }), resume: vi.fn(() => { radio.on = true; }) };
  const youtube = { close: vi.fn() };
  const sent = [];
  return { radio, youtube, sent, sw: createListenSwitch({ radio, youtube, sendChannel: (ch) => sent.push(ch) }) };
}

describe('듣기 채널 전환', () => {
  it('YouTube를 열면 켜져 있던 라디오를 멈춤', () => {
    const { radio, sw } = make(true);
    sw.youtubeOpened();
    expect(radio.pause).toHaveBeenCalledOnce();
    expect(radio.on).toBe(false);
    expect(sw.channel).toBe('youtube');
  });
  it('YouTube를 닫으면 열기 전에 켜져 있던 라디오만 다시 켬', () => {
    const a = make(true);
    a.sw.youtubeOpened();
    a.sw.youtubeClosed();
    expect(a.radio.resume).toHaveBeenCalledOnce();
    const b = make(false);
    b.sw.youtubeOpened();
    b.sw.youtubeClosed();
    expect(b.radio.pause).not.toHaveBeenCalled();
    expect(b.radio.resume).not.toHaveBeenCalled();
  });
  it('YouTube 중에 라디오를 켜면 YouTube를 닫고, 뒤에 닫힘 알림이 와도 라디오를 또 켜지 않음', () => {
    const { radio, youtube, sw } = make(true);
    sw.youtubeOpened();
    radio.on = true; // 사람이 라디오를 켬
    sw.radioTurnedOn();
    expect(youtube.close).toHaveBeenCalledOnce();
    expect(sw.channel).toBe('radio');
    sw.youtubeClosed();
    expect(radio.resume).not.toHaveBeenCalled();
  });
  it('라디오 채널일 때 라디오를 켜도 YouTube는 건드리지 않음, 다른 영상을 열어도 두 번 멈추지 않음', () => {
    const { radio, youtube, sw } = make(true);
    sw.radioTurnedOn();
    expect(youtube.close).not.toHaveBeenCalled();
    sw.youtubeOpened();
    sw.youtubeOpened();
    expect(radio.pause).toHaveBeenCalledOnce();
  });
  it('YouTube 중에 공용 채널을 고르면 그 순간 YouTube를 닫고 달 라디오를 켜며 그 번호 전송 (사람 11/23)', () => {
    for (const on of [true, false]) {
      const { radio, youtube, sent, sw } = make(on);
      sw.youtubeOpened();
      sw.publicChannel(3);
      expect(youtube.close).toHaveBeenCalledOnce();
      expect(radio.on).toBe(true);
      expect(sw.channel).toBe('radio');
      expect(sent).toEqual([-1, 3]);
      sw.youtubeClosed(); // 닫힘 알림이 뒤에 와도 아무것도 안 함
      expect(sent).toEqual([-1, 3]);
      expect(radio.resume).toHaveBeenCalledOnce(); // 멈춰 있던 것도, 꺼져 있던 것도 한 번 켬
    }
  });
});
