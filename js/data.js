// 푸른 바다 · 데이터 & 지형 수학 (three 의존 없음)
export const SAVE_KEY = 'blue-sea-save-v1';
// 불편·버그 메모 전용 키 (게임 세이브와 완전히 분리 — 세이브 초기화·갱신에 영향 없음)
export const MEMO_KEY = 'blue-sea-memos-v1';
export const WORLD = { seaLevel: 0, mapRadius: 182 };

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

// ── 섬 5곳 ────────────────────────────────────────────────
export const ISLANDS = [
  { id: 'lighthouse', name: '등대 본섬', label: '등대', x: 2, z: -16, R: 22, peak: 6.2, profile: 'dome', palette: 'temperate', seed: 1.3, map: '#86b356', mapR: 15 },
  { id: 'volcano', name: '화산섬', label: '화산', x: -95, z: -128, R: 20, peak: 25, profile: 'volcano', palette: 'volcano', seed: 2.7, map: '#8a5a48', mapR: 15 },
  { id: 'ruins', name: '유적 탑 섬', label: '유적', x: -36, z: -104, R: 17, peak: 8.5, profile: 'mesa', palette: 'ruins', seed: 4.1, map: '#b9ad92', mapR: 12 },
  { id: 'snow', name: '설산 소나무섬', label: '설산', x: 86, z: -98, R: 21, peak: 23, profile: 'snow', palette: 'snow', seed: 5.6, map: '#e3eef6', mapR: 14 },
  { id: 'coral', name: '산호초 비밀섬', label: '산호초', x: 118, z: 78, R: 13, peak: 2.4, profile: 'coral', palette: 'coral', seed: 7.2, map: '#ffa0ae', mapR: 10 },
];

// 본섬 부두 (deg: 0=북, 90=동, 180=남)
export const DOCK = { island: 'lighthouse', deg: 167, t0: 0.93, t1: 1.52, halfW: 1.45, y: 0.98 };

export function edgeR(isl, phi) {
  const s = isl.seed;
  return isl.R * (1 + 0.085 * Math.sin(3 * phi + s) + 0.05 * Math.sin(5 * phi + s * 1.7) + 0.035 * Math.sin(8 * phi + s * 0.6));
}

export function islandHeight(isl, x, z) {
  const dx = x - isl.x, dz = z - isl.z;
  const dist = Math.hypot(dx, dz);
  const phi = Math.atan2(dz, dx);
  const er = edgeR(isl, phi);
  const t = dist / er;
  if (t >= 1.34) return -3.0;
  if (t >= 1.10) { const k = (1.34 - t) / 0.24; return -3.0 + 2.95 * k * k; }
  if (t >= 0.70) { const k = clamp((1.10 - t) / 0.40, 0, 1); return -0.05 + 0.95 * Math.pow(k, 0.8); }
  const u = (0.70 - t) / 0.70; // 0 (해변이 끝나는 곳) → 1 (중심)
  const p = isl.peak, s = isl.seed;
  let h;
  switch (isl.profile) {
    case 'volcano': {
      const ridge = 0.88 + 0.12 * Math.sin(2 * phi + s);
      h = 0.9 + p * ridge * smooth(0.02, 0.72, u) - 4.4 * smooth(0.76, 1.0, u);
      break;
    }
    case 'mesa':
      h = 0.9 + p * smooth(0, 0.42, u) + 0.25 * Math.sin(3 * phi + s) * smooth(0.3, 0.6, u);
      break;
    case 'snow': {
      const ridge = 0.84 + 0.16 * Math.sin(2 * phi + s) + 0.05 * Math.sin(5 * phi + s * 2);
      h = 0.9 + p * ridge * (0.32 * smooth(0, 0.35, u) + 0.68 * Math.pow(u, 1.15));
      break;
    }
    case 'coral':
      h = 0.9 + p * smooth(0, 0.6, u);
      break;
    default: // dome
      h = 0.9 + p * (0.5 * smooth(0, 0.5, u) + 0.5 * smooth(0.3, 1, u)) * (0.92 + 0.08 * Math.sin(3 * phi + s));
  }
  // 잔잔한 기복
  h += 0.18 * Math.sin(phi * 6 + t * 16 + s) * smooth(0.05, 0.4, u);
  return h;
}

export function terrainHeightAt(x, z) {
  let h = -3.0;
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z;
    const maxR = isl.R * 1.2;
    if (dx * dx + dz * dz > maxR * maxR * 1.34 * 1.34) continue;
    const hh = islandHeight(isl, x, z);
    if (hh > h) h = hh;
  }
  return h;
}

// 가장 가까운 섬의 정규화 거리 t (1.0 = 해변 가장자리)
export function shoreInfo(x, z) {
  let best = null;
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z;
    const dist = Math.hypot(dx, dz);
    const phi = Math.atan2(dz, dx);
    const t = dist / edgeR(isl, phi);
    if (!best || t < best.t) best = { isl, t, phi, dist, dx, dz };
  }
  return best;
}

// 섬 위의 한 점: deg(0=북, 90=동) 방향, t(1=해변 가장자리)
export function placeOn(isl, deg, t) {
  const a = deg * Math.PI / 180;
  const d = { x: Math.sin(a), z: -Math.cos(a) };
  const phi = Math.atan2(d.z, d.x);
  const r = edgeR(isl, phi) * t;
  return { x: isl.x + d.x * r, z: isl.z + d.z * r };
}

// 부두 직선 좌표
let _dockCache = null;
export function dockLine() {
  if (_dockCache) return _dockCache;
  const isl = ISLANDS.find(i => i.id === DOCK.island);
  const a = placeOn(isl, DOCK.deg, DOCK.t0);
  const b = placeOn(isl, DOCK.deg, DOCK.t1);
  const dx = b.x - a.x, dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  _dockCache = { a, b, len, ux: dx / len, uz: dz / len };
  return _dockCache;
}

export function dockPoint(t) {
  const isl = ISLANDS.find(i => i.id === DOCK.island);
  return placeOn(isl, DOCK.deg, t);
}

export function dockLocal(x, z) {
  const d = dockLine();
  const px = x - d.a.x, pz = z - d.a.z;
  const s = px * d.ux + pz * d.uz;         // 부두 방향 거리
  const side = Math.abs(px * (-d.uz) + pz * d.ux); // 옆 방향 거리
  return { s, side, len: d.len };
}

// 도보 높이: 부두 위면 부두 높이, 아니면 지형 높이
export function walkHeightAt(x, z) {
  const dl = dockLocal(x, z);
  if (dl.s >= -0.9 && dl.s <= dl.len + 0.7 && dl.side <= DOCK.halfW) {
    return { y: DOCK.y + (dl.s < 0 ? dl.s * 0.5 : 0), walkable: true, dock: true };
  }
  const h = terrainHeightAt(x, z);
  return { y: h, walkable: h > 0.12, dock: false };
}

// ── 물고기 8종 ────────────────────────────────────────────
export const FISH = [
  { id: 'mackerel', name: '고등어', stars: 1, color: '#5b96b8', accent: '#2f5d7a', desc: '어디서나 잘 잡히는 바다의 친구', zone: 0.34, speed: 1.0, regions: ['open', 'lighthouse', 'snow', 'ruins', 'volcano'], times: null, weight: 40 },
  { id: 'bream', name: '도미', stars: 2, color: '#e88088', accent: '#c95564', desc: '붉은 빛깔의 복을 부르는 생선', zone: 0.27, speed: 1.28, regions: ['lighthouse', 'ruins', 'coral'], times: ['day'], weight: 24 },
  { id: 'puffer', name: '복어', stars: 2, color: '#e9c56a', accent: '#b9903c', desc: '산호초 얕은 바다의 통통이', zone: 0.25, speed: 1.34, regions: ['coral'], times: null, weight: 28 },
  { id: 'salmon', name: '연어', stars: 3, color: '#ff9273', accent: '#d9604a', desc: '차가운 바다에서 힘차게 헤엄치는 생선', zone: 0.21, speed: 1.5, regions: ['snow'], times: null, weight: 22 },
  { id: 'tuna', name: '참치', stars: 3, color: '#46618f', accent: '#2c4068', desc: '먼바다 깊은 곳의 대물', zone: 0.19, speed: 1.62, regions: ['open'], times: null, weight: 16 },
  { id: 'marlin', name: '청새치', stars: 4, color: '#2e7fb0', accent: '#1a5a8a', desc: '노을과 밤에 먼바다를 가르는 창잡이', zone: 0.145, speed: 1.86, regions: ['open'], times: ['sunset', 'night', 'dawn'], weight: 9 },
  { id: 'goldcarp', name: '황금잉어', stars: 4, color: '#f2c14e', accent: '#c98f1e', desc: '유적 탑 섬 앞바다에 깃든 전설의 잉어', zone: 0.145, speed: 1.9, regions: ['ruins'], times: null, weight: 9 },
  { id: 'moonfish', name: '전설의 달고기', stars: 5, color: '#b9b6f0', accent: '#7f7ad6', desc: '달빛 아래에서만 모습을 드러내는 전설의 물고기', zone: 0.095, speed: 2.15, regions: ['open', 'lighthouse', 'ruins', 'snow', 'coral', 'volcano'], times: ['night'], weight: 2.4 },
];
export const FISH_BY_ID = Object.fromEntries(FISH.map(f => [f.id, f]));

export function timePhase(hour) {
  if (hour < 5 || hour >= 19.5) return 'night';
  if (hour < 6.5) return 'dawn';
  if (hour < 17) return 'day';
  return 'sunset';
}

export function pickFish(regionId, hour, rand = Math.random) {
  const phase = timePhase(hour);
  let list = FISH.filter(f => f.regions.includes(regionId) && (!f.times || f.times.includes(phase)));
  if (!list.length) list = [FISH[0]];
  const total = list.reduce((s, f) => s + f.weight, 0);
  let r = rand() * total;
  for (const f of list) { r -= f.weight; if (r <= 0) return f; }
  return list[list.length - 1];
}

// ── 시간대별 하늘/조명 팔레트 ─────────────────────────────
export const SKY_STOPS = [
  { h: 0.0, top: '#081428', hor: '#182c4e', fog: '#13233f', sun: '#a9c0ff', sunI: 0.95, hemiS: '#4f6fa8', hemiG: '#243650', hemiI: 0.88, cloud: '#5c6f93', night: 1 },
  { h: 4.6, top: '#081428', hor: '#182c4e', fog: '#13233f', sun: '#a9c0ff', sunI: 0.95, hemiS: '#4f6fa8', hemiG: '#243650', hemiI: 0.88, cloud: '#5c6f93', night: 1 },
  { h: 5.6, top: '#3a4a86', hor: '#f0956a', fog: '#c7877c', sun: '#ffb37a', sunI: 1.1, hemiS: '#8a7fa8', hemiG: '#5a4a52', hemiI: 0.8, cloud: '#e8b09a', night: 0.35 },
  { h: 7.0, top: '#5fa2dd', hor: '#ffe6c2', fog: '#f6dcb9', sun: '#fff0c8', sunI: 2.0, hemiS: '#bfe0ff', hemiG: '#c9b48a', hemiI: 1.05, cloud: '#fff4e4', night: 0 },
  { h: 10.0, top: '#57a6e0', hor: '#cdeff2', fog: '#c6e8ee', sun: '#fff8e6', sunI: 2.35, hemiS: '#cfeaff', hemiG: '#c2b592', hemiI: 1.1, cloud: '#ffffff', night: 0 },
  { h: 13.0, top: '#69b0e2', hor: '#e1f1e8', fog: '#d8ecea', sun: '#fff6dc', sunI: 2.35, hemiS: '#d4ecff', hemiG: '#c4b48e', hemiI: 1.1, cloud: '#fffaf0', night: 0 },
  { h: 15.33, top: '#8caed4', hor: '#f6e0b8', fog: '#eed9b9', sun: '#ffedc2', sunI: 2.15, hemiS: '#d2e3f5', hemiG: '#c8b184', hemiI: 1.05, cloud: '#fff1dc', night: 0 },
  { h: 17.2, top: '#7d74ad', hor: '#ffab70', fog: '#f0a67e', sun: '#ffb56e', sunI: 1.7, hemiS: '#d6b0c4', hemiG: '#8a6a58', hemiI: 0.9, cloud: '#ffc9a0', night: 0.1 },
  { h: 18.6, top: '#3d3f7e', hor: '#e8756a', fog: '#b96a78', sun: '#ff8e6a', sunI: 0.6, hemiS: '#7c6fa8', hemiG: '#4a3c50', hemiI: 0.65, cloud: '#b97a92', night: 0.75 },
  { h: 20.0, top: '#081428', hor: '#182c4e', fog: '#13233f', sun: '#a9c0ff', sunI: 0.95, hemiS: '#4f6fa8', hemiG: '#243650', hemiI: 0.88, cloud: '#5c6f93', night: 1 },
  { h: 24.0, top: '#081428', hor: '#182c4e', fog: '#13233f', sun: '#a9c0ff', sunI: 0.95, hemiS: '#4f6fa8', hemiG: '#243650', hemiI: 0.88, cloud: '#5c6f93', night: 1 },
];

export function sunDirection(hour) {
  const t = (hour - 6) / 12; // 0..1 낮
  const a = (0.5 - t) * 2 * 0.62;
  let elev;
  if (t <= 0 || t >= 1) elev = -0.22;
  else elev = Math.pow(Math.sin(Math.PI * t), 1.25) * 0.42 + 0.02;
  const ce = Math.cos(Math.max(elev, -1.2));
  return { x: Math.sin(a) * ce, y: Math.sin(elev), z: -Math.cos(a) * ce };
}
export function moonDirection(hour) {
  const h = (hour + 12) % 24;
  const t = (h - 6) / 12;
  const a = (0.5 - t) * 2 * 0.72 + 0.25;
  const elev = Math.pow(Math.sin(Math.PI * clamp(t, 0.02, 0.98)), 1.0) * 0.40 + 0.08;
  const ce = Math.cos(elev);
  return { x: Math.sin(a) * ce, y: Math.sin(elev), z: -Math.cos(a) * ce };
}

// 바다 파도 높이 (world.js GLSL waveH 와 동일한 식)
export function waveHeightAt(x, z, time) {
  let st = 9;
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z;
    const dist = Math.hypot(dx, dz);
    if (dist > isl.R * 3) continue;
    const t = dist / edgeR(isl, Math.atan2(dz, dx));
    if (t < st) st = t;
  }
  const amp = (0.28 + 0.72 * smooth(1.10, 1.62, st)) * smooth(0.97, 1.16, st);
  const h = Math.sin(x * 0.105 + time * 1.15) * 0.40 + Math.sin(z * 0.135 - time * 0.95) * 0.34
    + Math.sin((x + z) * 0.052 + time * 0.7) * 0.55 + Math.sin(x * 0.27 - z * 0.21 + time * 1.65) * 0.13
    + Math.sin(x * 0.46 + z * 0.38 + time * 2.1) * 0.055;
  return h * amp;
}

export const DEFAULT_STATE = () => ({
  v: 1,
  day: 1,
  timeMin: 15 * 60 + 20,
  mode: 'boat',
  boat: { x: -3, z: 28, heading: 0.06 },
  player: { x: 0, z: 0 },
  anchor: null,
  fishCounts: {},          // id → 잡은 총 수
  seenFish: {},            // id → true
  inv: { log: 0, stone: 0, treasure: 0, grilled: 0 },
  discovered: {},
  harvested: [],           // 채집된 노드 id
  openedChests: [],
  stamina: 100,
  mood: 100,
  muted: false,
  camYaw: 0.06,
  started: false,
});
