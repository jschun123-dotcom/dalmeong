// 히마와리 타일 배치 (순수 함수). NICT 타일 이름 `{x}_{y}`: x = 왼쪽부터 열, y = 위에서부터 행.

/**
 * n×n 타일 중 (x, y)가 사진 전체(한 변 imageSide, 가운데 = 원점, 위 = +y) 안에서 차지하는 사각형.
 * @returns {{cx:number, cy:number, size:number}} 타일 중심과 한 변 길이
 */
export function tileRect(x, y, n, imageSide) {
  if (!(Number.isInteger(n) && n > 0) || x < 0 || y < 0 || x >= n || y >= n) {
    throw new RangeError('tile index out of range');
  }
  const size = imageSide / n;
  return {
    cx: -imageSide / 2 + (x + 0.5) * size,
    cy: imageSide / 2 - (y + 0.5) * size, // 행 번호는 아래로 늘지만 장면의 y는 위가 +
    size,
  };
}
