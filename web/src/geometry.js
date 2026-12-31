// 크기·시야 계산 (순수 함수). 화면 출처 패널의 "계산" 항목이 이 값들이다.

export const EARTH_RADIUS_KM = 6371; // 지구 평균 반지름
export const GEO_ORBIT_RADIUS_KM = 42164; // 정지궤도: 지구 중심에서의 거리 (고도 약 35,786 km)

const DEG = Math.PI / 180;

/** 반지름 r인 구를 중심 거리 d에서 볼 때의 겉보기 지름(도). 정지궤도의 지구 ≈ 17.4° */
export function apparentDiameterDeg(radiusKm = EARTH_RADIUS_KM, distanceKm = GEO_ORBIT_RADIUS_KM) {
  if (!(radiusKm > 0) || !(distanceKm > radiusKm)) {
    throw new RangeError('distance must be greater than radius (> 0)');
  }
  return (2 * Math.asin(radiusKm / distanceKm)) / DEG;
}

/** 카메라에서 distance 떨어진 원판이 angleDeg로 보이려면 필요한 지름 */
export function diskSizeForAngle(angleDeg, distance) {
  if (!(angleDeg > 0 && angleDeg < 180) || !(distance > 0)) {
    throw new RangeError('angle must be in (0, 180) and distance > 0');
  }
  return 2 * distance * Math.tan((angleDeg * DEG) / 2);
}

/** 가로 시야(도)와 화면 비율(가로/세로)로 three.js 카메라에 넣을 세로 시야(도) */
export function verticalFovDeg(horizontalFovDeg, aspect) {
  if (!(horizontalFovDeg > 0 && horizontalFovDeg < 180) || !(aspect > 0)) {
    throw new RangeError('fov must be in (0, 180) and aspect > 0');
  }
  return (2 * Math.atan(Math.tan((horizontalFovDeg * DEG) / 2) / aspect)) / DEG;
}
