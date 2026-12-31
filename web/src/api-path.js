// 화면이 api를 부르는 주소(#153). 앞단 caddy는 `/api/*`만 api로 넘기고 접두를 뗀다(deploy/Caddyfile).
// 그래서 계약의 api 경로(`/forecast` 3절, `/observatory` 15절)를 화면에서는 `/api` 뒤에 붙여 부른다.
// 개발 서버도 같은 주소: vite가 `/api/*`를 로컬 api로 넘기고 접두를 뗀다(vite.config.js).
export const API_BASE = '/api';

/** 계약의 api 경로('/forecast' 등)를 화면이 부를 주소('/api/forecast')로. */
export function apiUrl(path) {
  if (typeof path !== 'string' || !path.startsWith('/')) throw new Error(`api 경로는 '/'로 시작: ${path}`);
  return `${API_BASE}${path}`;
}

export const FORECAST_URL = apiUrl('/forecast');
export const OBSERVATORY_URL = apiUrl('/observatory');
export const SOLAR_WIND_URL = apiUrl('/solar-wind'); // 계약 17절(#150)
