// 화면만 보기(H)·오른쪽 클릭 메뉴 막기(사람 11/23 #274)
import { describe, expect, it } from 'vitest';
import { blockContextMenu, isScreenOnlyKey, isTextEntry } from './screen-only.js';

/** closest만 흉내 낸 가짜 요소: box = 가장 가까운 입력 요소(없으면 null) */
const el = (box) => ({ closest: () => box });
const input = (type) => el({ tagName: 'INPUT', type });
const canvas = el(null);

describe('isTextEntry', () => {
  it('글 입력 칸·글 상자는 글쓰기, 체크 상자·슬라이더·캔버스는 아님', () => {
    expect(isTextEntry(input('text'))).toBe(true);
    expect(isTextEntry(input('search'))).toBe(true);
    expect(isTextEntry(el({ tagName: 'TEXTAREA' }))).toBe(true);
    expect(isTextEntry(input('checkbox'))).toBe(false);
    expect(isTextEntry(input('range'))).toBe(false);
    expect(isTextEntry(canvas)).toBe(false);
    expect(isTextEntry(null)).toBe(false);
  });
});

describe('오른쪽 클릭 메뉴', () => {
  it('입장 뒤 화면 어디서든 막고(캔버스·버튼·설정), 글 입력 칸은 예외, 입장 전엔 막지 않음', () => {
    expect(blockContextMenu(true, canvas)).toBe(true);
    expect(blockContextMenu(true, input('checkbox'))).toBe(true);
    expect(blockContextMenu(true, input('text'))).toBe(false);
    expect(blockContextMenu(false, canvas)).toBe(false);
  });
});

describe('H 키 화면만 보기', () => {
  const key = (over = {}) => ({ code: 'KeyH', repeat: false, ctrlKey: false, metaKey: false, altKey: false, target: canvas, ...over });
  it('입장 뒤 H 한 번이면 전환', () => {
    expect(isScreenOnlyKey(key(), true)).toBe(true);
  });
  it('입장 전·반복·조합키·다른 키·글 입력 칸에서는 아님', () => {
    expect(isScreenOnlyKey(key(), false)).toBe(false);
    expect(isScreenOnlyKey(key({ repeat: true }), true)).toBe(false);
    expect(isScreenOnlyKey(key({ ctrlKey: true }), true)).toBe(false);
    expect(isScreenOnlyKey(key({ code: 'KeyG' }), true)).toBe(false);
    expect(isScreenOnlyKey(key({ target: input('text') }), true)).toBe(false);
  });
});
