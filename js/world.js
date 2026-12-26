// 푸른 바다 · 3D 월드 (하늘·바다·섬 5곳·소품·조명·파티클)
import * as THREE from 'three';
import {
  ISLANDS, DOCK, edgeR, islandHeight, terrainHeightAt, placeOn, dockLine, dockPoint,
  SKY_STOPS, sunDirection, moonDirection, clamp, lerp, waveHeightAt,
} from './data.js';

let volcanoSmoke = null;
let houseChimney = null;
const _sunD = { x: 0, y: 0, z: 0 };
const _moonD = { x: 0, y: 0, z: 0 };

// ── 작은 유틸 ─────────────────────────────────────────────
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const lamCache = new Map();
function lam(color, opts = {}) {
  const key = color + '|' + JSON.stringify(opts);
  if (!lamCache.has(key)) lamCache.set(key, new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts }));
  return lamCache.get(key);
}
const basicCache = new Map();
function basic(color, opts = {}) {
  const key = color + '|' + JSON.stringify(opts);
  if (!basicCache.has(key)) basicCache.set(key, new THREE.MeshBasicMaterial({ color, ...opts }));
  return basicCache.get(key);
}

function add(parent, mesh, x = 0, y = 0, z = 0) { mesh.position.set(x, y, z); parent.add(mesh); return mesh; }
function box(parent, w, h, d, color, x = 0, y = 0, z = 0, opts) {
  return add(parent, new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lam(color, opts)), x, y, z);
}
function cyl(parent, rt, rb, h, color, x = 0, y = 0, z = 0, seg = 8, opts) {
  return add(parent, new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), lam(color, opts)), x, y, z);
}
function cone(parent, r, h, color, x = 0, y = 0, z = 0, seg = 6, opts) {
  return add(parent, new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), lam(color, opts)), x, y, z);
}
function ico(parent, r, color, x = 0, y = 0, z = 0, detail = 0, opts) {
  return add(parent, new THREE.Mesh(new THREE.IcosahedronGeometry(r, detail), lam(color, opts)), x, y, z);
}
function jitterGeo(geo, rnd, amt = 0.12) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(i, p.getX(i) * (1 + (rnd() - 0.5) * amt), p.getY(i) * (1 + (rnd() - 0.5) * amt), p.getZ(i) * (1 + (rnd() - 0.5) * amt));
  }
  p.needsUpdate = true;
  return geo;
}

// ── 팔레트 ────────────────────────────────────────────────
const PALETTES = {
  temperate: { sand: '#eedcae', sand2: '#e3cc98', grass: '#87b457', grass2: '#6f9e47', rock: '#9c9484', rock2: '#867d6d', top: '#87b457' },
  volcano: { sand: '#c9b08a', sand2: '#a98f6c', grass: '#6b5a50', grass2: '#5a4a42', rock: '#5d4a43', rock2: '#43342f', top: '#4a3b36' },
  ruins: { sand: '#e6d5a8', sand2: '#d6c28f', grass: '#8fb25a', grass2: '#7a9d4c', rock: '#b3a98f', rock2: '#9b9179', top: '#c2b89e' },
  snow: { sand: '#d7e2e6', sand2: '#c2d2d9', grass: '#9db7a6', grass2: '#88a595', rock: '#7d8798', rock2: '#687286', top: '#f2f8fc' },
  coral: { sand: '#f7eeda', sand2: '#efe2c4', grass: '#8ed0a8', grass2: '#79bf95', rock: '#e0c9a8', rock2: '#c9b08d', top: '#93d6ad' },
};
function pickFaceColor(isl, h, rnd) {
  const p = PALETTES[isl.palette];
  let c;
  if (h < 1.15) c = rnd() < 0.55 ? p.sand : p.sand2;
  else if (isl.palette === 'snow') c = h > 6.2 ? p.top : h > 2.4 ? (rnd() < 0.5 ? p.rock : p.rock2) : (rnd() < 0.5 ? p.grass : p.grass2);
  else if (isl.palette === 'volcano') c = h > 18 ? p.rock : (rnd() < 0.55 ? p.grass : p.rock);
  else if (isl.palette === 'ruins') c = h > 7.6 ? (rnd() < 0.5 ? p.top : p.rock) : (rnd() < 0.6 ? p.grass : p.grass2);
  else if (isl.palette === 'coral') c = h > 1.7 ? p.top : (rnd() < 0.5 ? p.grass : p.grass2);
  else c = h > 4.2 ? (rnd() < 0.5 ? p.rock : p.rock2) : (rnd() < 0.55 ? p.grass : p.grass2);
  const col = new THREE.Color(c);
  const j = 0.93 + rnd() * 0.14;
  col.multiplyScalar(j);
  return col;
}

// ── 섬 지형 메시 ──────────────────────────────────────────
function buildTerrainMesh(isl) {
  const rnd = mulberry32(Math.floor(isl.seed * 7919) + 17);
  const tRings = [0.07, 0.14, 0.21, 0.28, 0.35, 0.42, 0.49, 0.56, 0.63, 0.70, 0.77, 0.83, 0.89, 0.94, 0.98, 1.02, 1.06, 1.10, 1.17, 1.25, 1.33];
  const S = 22;
  const grid = []; // grid[j][i] = [x,h,z]
  for (let j = 0; j < tRings.length; j++) {
    const row = [];
    for (let i = 0; i < S; i++) {
      const phi = (i / S) * Math.PI * 2;
      const r = edgeR(isl, phi) * tRings[j];
      const x = isl.x + Math.cos(phi) * r, z = isl.z + Math.sin(phi) * r;
      row.push([x, islandHeight(isl, x, z), z]);
    }
    grid.push(row);
  }
  const center = [isl.x, islandHeight(isl, isl.x, isl.z), isl.z];
  const positions = [], colors = [];
  const c = new THREE.Color();
  const pushTri = (a, b, d) => {
    const hy = (a[1] + b[1] + d[1]) / 3;
    c.copy(pickFaceColor(isl, hy, rnd));
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], d[0], d[1], d[2]);
    for (let k = 0; k < 3; k++) colors.push(c.r, c.g, c.b);
  };
  // 중심 팬
  for (let i = 0; i < S; i++) {
    pushTri(center, grid[0][(i + 1) % S], grid[0][i]);
  }
  for (let j = 0; j < tRings.length - 1; j++) {
    for (let i = 0; i < S; i++) {
      const i2 = (i + 1) % S;
      const a = grid[j][i], b = grid[j][i2], d = grid[j + 1][i], e = grid[j + 1][i2];
      // 위를 향하도록 감기 순서 (윗면이 앞면)
      if ((i + j) % 2 === 0) { pushTri(a, b, d); pushTri(b, e, d); }
      else { pushTri(a, e, d); pushTri(a, b, e); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  if (isl.palette === 'snow') { mat.emissive = new THREE.Color('#a3b6ce'); mat.emissiveIntensity = 0.55; }
  if (isl.palette === 'coral') { mat.emissive = new THREE.Color('#5a8a78'); mat.emissiveIntensity = 0.22; }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = false;
  return mesh;
}

// ── 소품 팩토리 ───────────────────────────────────────────
function makePalm(rnd, scale = 1) {
  const g = new THREE.Group();
  const lean = (rnd() - 0.5) * 0.5, leanDir = rnd() * Math.PI * 2;
  let px = 0, pz = 0, py = 0;
  const segs = 5;
  for (let i = 0; i < segs; i++) {
    const r0 = 0.30 - i * 0.03, r1 = 0.27 - i * 0.03;
    const m = cyl(g, r1, r0, 1.05, i % 2 ? '#9c7444' : '#ab8250', 0, 0, 0, 6);
    const bend = Math.pow(i / segs, 1.6) * lean * 3.2;
    m.position.set(Math.cos(leanDir) * bend, 0.5 + i * 0.95, Math.sin(leanDir) * bend);
    m.rotation.z = -Math.cos(leanDir) * bend * 0.12;
    m.rotation.x = Math.sin(leanDir) * bend * 0.12;
    px = m.position.x; pz = m.position.z; py = m.position.y + 0.5;
  }
  const top = new THREE.Group(); top.position.set(px, py, pz); g.add(top);
  const n = 7;
  for (let i = 0; i < n; i++) {
    const pivot = new THREE.Group(); pivot.rotation.y = (i / n) * Math.PI * 2 + rnd() * 0.3; top.add(pivot);
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.48, 3.3 + rnd() * 0.6, 4), lam(i % 2 ? '#5ea843' : '#6fb84e'));
    f.position.set(0, 0.0, 1.45);
    f.rotation.x = 1.62 + rnd() * 0.32;
    f.scale.set(1, 1, 0.6);
    pivot.add(f);
  }
  ico(top, 0.22, '#6b4a2a', 0.15, -0.15, 0.1);
  ico(top, 0.2, '#7a5632', -0.15, -0.18, -0.1);
  g.scale.setScalar(scale);
  return g;
}

function makePine(snow, scale = 1) {
  const g = new THREE.Group();
  cyl(g, 0.2, 0.3, 1.3, '#7a5636', 0, 0.65, 0, 6);
  const layers = [[1.55, 2.3, 2.2], [1.2, 2.0, 3.5], [0.82, 1.7, 4.7]];
  layers.forEach(([r, h, y], i) => {
    cone(g, r, h, i % 2 ? '#2f6b46' : '#357a4e', 0, y, 0, 7);
    if (snow) cone(g, r * 0.66, h * 0.55, '#f4f9fc', 0, y + h * 0.26, 0, 7);
  });
  g.scale.setScalar(scale);
  return g;
}

function makeRoundTree(rnd, scale = 1) {
  const g = new THREE.Group();
  cyl(g, 0.26, 0.4, 1.9, '#8a5f3c', 0, 0.95, 0, 6);
  ico(g, 1.55, '#6fa547', 0, 3.1, 0);
  ico(g, 1.15, '#7fb356', 0.9, 2.7, 0.4);
  ico(g, 1.05, '#5d8f3f', -0.85, 2.8, -0.3);
  ico(g, 0.95, '#83b85a', 0.1, 4.0, -0.2);
  g.rotation.y = rnd() * Math.PI * 2;
  g.scale.setScalar(scale);
  return g;
}

function makeRock(rnd, size = 1, color = '#928b7c') {
  const geo = jitterGeo(new THREE.IcosahedronGeometry(size, 0), rnd, 0.22);
  const m = new THREE.Mesh(geo, lam(color));
  m.scale.set(0.85 + rnd() * 0.5, 0.65 + rnd() * 0.45, 0.85 + rnd() * 0.45);
  m.rotation.set(rnd() * 0.6, rnd() * Math.PI * 2, rnd() * 0.6);
  return m;
}

function makeChest(pearl = false) {
  const g = new THREE.Group();
  const baseCol = pearl ? '#f1e7da' : '#8f5d33';
  const lidCol = pearl ? '#fbf3e8' : '#a06b3c';
  const trim = pearl ? '#ffd97a' : '#f0c14b';
  box(g, 1.55, 0.72, 1.05, baseCol, 0, 0.36, 0);
  box(g, 1.62, 0.12, 1.12, trim, 0, 0.08, 0);
  box(g, 1.62, 0.12, 1.12, trim, 0, 0.66, 0);
  const lid = new THREE.Group(); lid.position.set(0, 0.72, -0.52); g.add(lid);
  box(lid, 1.55, 0.42, 1.05, lidCol, 0, 0.21, 0.52);
  box(lid, 1.62, 0.1, 1.12, trim, 0, 0.38, 0.52);
  box(g, 0.24, 0.3, 0.12, trim, 0, 0.62, 0.56);
  g.userData.lid = lid;
  g.userData.glowCol = pearl ? '#e9d8ff' : '#ffd76a';
  return g;
}

let lighthouseRefs = null;
let houseWindowMat = null;
let lampMat = null;
function makeLighthouse() {
  const g = new THREE.Group();
  cyl(g, 2.9, 3.3, 1.7, '#cfc5b0', 0, 0.85, 0, 10);
  const H = 12, r0 = 2.05;
  for (let i = 0; i < 5; i++) {
    const rt = r0 - (i + 1) * 0.16, rb = r0 - i * 0.16;
    cyl(g, rt, rb, H / 5, i % 2 === 0 ? '#f4efe2' : '#d24b3f', 0, 1.7 + (i + 0.5) * (H / 5), 0, 10);
  }
  const topY = 1.7 + H;
  cyl(g, 2.15, 1.35, 0.42, '#5a4a44', 0, topY + 0.21, 0, 10);
  // 난간
  const rail = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.07, 4, 12), lam('#4a3f3a'));
  rail.rotation.x = Math.PI / 2; rail.position.y = topY + 0.95; g.add(rail);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    cyl(g, 0.06, 0.06, 0.75, '#4a3f3a', Math.cos(a) * 1.95, topY + 0.6, Math.sin(a) * 1.95, 5);
  }
  const lampY = topY + 0.42 + 1.15;
  lampMat = new THREE.MeshLambertMaterial({ color: '#fff3b8', emissive: '#ffd25e', emissiveIntensity: 0.25, flatShading: true });
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2.3, 8), lampMat);
  lamp.position.y = lampY; g.add(lamp);
  // 창살
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * Math.PI;
    box(g, 0.1, 2.3, 2.26, '#3f3530', 0, lampY, 0).rotation.y = a;
  }
  cone(g, 1.7, 1.9, '#c9473e', 0, topY + 0.42 + 2.3 + 0.95, 0, 8);
  cyl(g, 0.08, 0.08, 1.0, '#3f3530', 0, topY + 0.42 + 2.3 + 1.9 + 0.4, 0, 5);
  // 문
  box(g, 1.0, 1.9, 0.2, '#7a4c30', 0, 2.6, 2.28);

  // 빛줄기 (밤에 회전)
  const beamGroup = new THREE.Group(); beamGroup.position.set(0, lampY, 0); g.add(beamGroup);
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uColor: { value: new THREE.Color('#fff0b0') } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide, fog: false,
    vertexShader: `varying float vA; void main(){ vA = clamp(-position.y / 84.0, 0.0, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uOpacity; uniform vec3 uColor; varying float vA;
      void main(){ float a = 1.0 - vA; a = a * a * uOpacity; gl_FragColor = vec4(uColor, a);
      #include <colorspace_fragment>
      }`,
  });
  for (let k = 0; k < 2; k++) {
    const bgeo = new THREE.ConeGeometry(6.5, 84, 12, 1, true);
    bgeo.translate(0, -42, 0); // 꼭대기를 원점에
    const beam = new THREE.Mesh(bgeo, beamMat);
    beam.rotation.z = Math.PI / 2; // +x 방향
    beam.rotation.x = 0;
    const holder = new THREE.Group(); holder.rotation.y = k * Math.PI;
    holder.rotation.z = -0.06; // 살짝 아래로
    holder.add(beam); beamGroup.add(holder);
  }
  const spot = new THREE.SpotLight(0xffe9a8, 0, 240, 0.22, 0.7, 1.8);
  spot.position.set(0, 0, 0);
  const target = new THREE.Object3D(); target.position.set(1, -0.08, 0);
  beamGroup.add(spot); beamGroup.add(target); spot.target = target;

  // 램프 발광 스프라이트
  const glowTex = makeGlowTexture();
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffe9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  glow.scale.set(26, 26, 1); glow.position.y = lampY; g.add(glow);

  lighthouseRefs = { beamGroup, beamMat, spot, glow, lampY };
  return g;
}
function makeGlowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,250,220,0.75)');
  gr.addColorStop(0.6, 'rgba(255,235,170,0.22)');
  gr.addColorStop(1, 'rgba(255,230,150,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeHouse() {
  const g = new THREE.Group();
  box(g, 5.2, 3.2, 4.4, '#f1e3c8', 0, 1.6, 0);
  // 지붕 (양쪽 경사 판)
  const roofMat = lam('#c9614a');
  const r1 = box(g, 5.8, 0.28, 3.0, '#c9614a', 0.95, 4.02, 0); r1.rotation.z = -0.62;
  const r2 = box(g, 5.8, 0.28, 3.0, '#b8543f', -0.95, 4.02, 0); r2.rotation.z = 0.62;
  // 박공벽
  for (const s of [-1, 1]) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-2.6, 3.2, 0, 2.6, 3.2, 0, 0, 5.0, 0], 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, lam('#ecdab8', { side: THREE.DoubleSide }));
    m.position.z = s * 2.21; g.add(m);
  }
  box(g, 0.7, 1.7, 0.7, '#9c8f80', 1.4, 4.9, 0.6); // 굴뚝
  box(g, 1.0, 1.9, 0.16, '#7a4c30', 0, 0.96, 2.22);
  houseWindowMat = new THREE.MeshLambertMaterial({ color: '#ffe6a8', emissive: '#ffb84a', emissiveIntensity: 0.2, flatShading: true });
  for (const x of [-1.6, 1.6]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.14), houseWindowMat);
    w.position.set(x, 1.9, 2.22); g.add(w);
    box(g, 1.05, 0.1, 0.2, '#7a4c30', x, 1.42, 2.24);
  }
  return g;
}

function makeDock(scene) {
  const d = dockLine();
  const g = new THREE.Group();
  const n = Math.ceil(d.len / 0.66);
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) / n * d.len;
    const x = d.a.x + d.ux * s, z = d.a.z + d.uz * s;
    box(g, 3.0, 0.16, 0.56, i % 2 ? '#b5845a' : '#a5744a', x, DOCK.y - 0.08, z).rotation.y = Math.atan2(d.ux, d.uz);
  }
  // 기둥
  for (let i = 0; i <= 4; i++) {
    const s = (i / 4) * d.len;
    const x = d.a.x + d.ux * s, z = d.a.z + d.uz * s;
    const px = -d.uz, pz = d.ux;
    for (const side of [-1.35, 1.35]) {
      cyl(g, 0.16, 0.18, 2.3, '#7a5536', x + px * side, DOCK.y - 0.9, z + pz * side, 6);
    }
  }
  // 부두 입구 말뚝 + 등불
  for (const side of [-1.45, 1.45]) {
    const x = d.a.x + d.ux * d.len + (-d.uz) * side, z = d.a.z + d.uz * d.len + d.ux * side;
    cyl(g, 0.14, 0.16, 1.9, '#6e4a30', x, DOCK.y + 0.6, z, 6);
    ico(g, 0.22, '#ffd979', x, DOCK.y + 1.65, z);
  }
  scene.add(g);
  return g;
}

function makeCampfire() {
  const g = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    ico(g, 0.3, i % 2 ? '#8f8879' : '#a09887', Math.cos(a) * 0.95, 0.16, Math.sin(a) * 0.95);
  }
  for (let i = 0; i < 3; i++) {
    const l = cyl(g, 0.13, 0.15, 1.5, i ? '#6e4a2c' : '#7d5634', 0, 0.22, 0, 6);
    l.rotation.z = Math.PI / 2 - 0.2; l.rotation.y = i * Math.PI / 3;
  }
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ff8a2a', transparent: true, opacity: 0.95 });
  const innerMat = new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.95 });
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.35, 6), flameMat);
  flame.position.y = 0.95; g.add(flame);
  const inner = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.8, 5), innerMat);
  inner.position.y = 0.78; g.add(inner);
  const light = new THREE.PointLight(0xff9a3a, 0, 30, 1.7);
  light.position.y = 1.3; g.add(light);
  return { group: g, flame, inner, light, flameMat, innerMat, age: 0 };
}

function makeTent() {
  const g = new THREE.Group();
  const p1 = box(g, 3.3, 0.14, 4.2, '#ecd9b0', 0.96, 1.28, 0); p1.rotation.z = -0.95;
  const p2 = box(g, 3.3, 0.14, 4.2, '#dcc698', -0.96, 1.28, 0); p2.rotation.z = 0.95;
  for (const s of [-1, 1]) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1.85, 0, 0, 1.85, 0, 0, 0, 2.75, 0], 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, lam(s < 0 ? '#5c4530' : '#3f3024', { side: THREE.DoubleSide }));
    m.position.z = s * 2.11; g.add(m);
  }
  const pole = cyl(g, 0.07, 0.07, 4.5, '#7a5536', 0, 2.8, 0, 5); pole.rotation.x = Math.PI / 2;
  cyl(g, 0.07, 0.07, 2.9, '#7a5536', 0, 1.42, 2.2, 5);
  cyl(g, 0.07, 0.07, 2.9, '#7a5536', 0, 1.42, -2.2, 5);
  // 작은 깃발
  const flag = box(g, 0.7, 0.34, 0.04, '#4fa8c8', 0.38, 3.15, 2.2);
  return g;
}

function makeRuinsTower(rnd) {
  const g = new THREE.Group();
  const c = '#b7ac93', c2 = '#a69b82', c3 = '#c7bda3';
  box(g, 5.0, 1.0, 5.0, c2, 0, 0.5, 0);
  box(g, 4.4, 8.5, 4.4, c, 0, 5.2, 0);
  box(g, 4.7, 0.5, 4.7, c3, 0, 9.6, 0);
  box(g, 3.6, 4.4, 3.6, c, 0.2, 12.0, -0.1);
  box(g, 3.2, 0.3, 3.2, c2, 0.15, 9.7, -0.1);
  // 무너진 꼭대기
  const top = box(g, 2.4, 2.3, 2.4, c2, 0.6, 15.0, 0.2); top.rotation.set(0.06, 0.3, -0.08);
  box(g, 1.3, 1.5, 1.3, c3, -0.7, 14.2, 0.4).rotation.y = 0.5;
  // 창문
  const dark = lam('#3f3830');
  for (const [x, y, z, ry] of [[0, 5.5, 2.22, 0], [0, 12.0, 1.82, 0], [2.22, 5.5, 0, Math.PI / 2], [-2.22, 5.5, 0, Math.PI / 2]]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.7, 0.12), dark);
    w.position.set(x + (y > 10 ? 0.2 : 0), y, z + (y > 10 ? -0.1 : 0)); w.rotation.y = ry; g.add(w);
  }
  // 이끼
  box(g, 4.5, 0.14, 0.5, '#7fa556', 0, 9.9, 2.0);
  box(g, 0.5, 0.14, 3.0, '#6f9449', 2.0, 6.4, 1.0);
  // 주변 잔해
  for (let i = 0; i < 7; i++) {
    const a = rnd() * Math.PI * 2, r = 3.6 + rnd() * 2.4;
    const b = box(g, 0.8 + rnd() * 1.2, 0.5 + rnd() * 0.8, 0.8 + rnd() * 0.9, i % 2 ? c : c2, Math.cos(a) * r, 0.35, Math.sin(a) * r);
    b.rotation.set(rnd() * 0.4, rnd() * 3, rnd() * 0.4);
  }
  return g;
}
function makePillar(h, broken) {
  const g = new THREE.Group();
  box(g, 1.25, 0.4, 1.25, '#a69b82', 0, 0.2, 0);
  cyl(g, 0.46, 0.52, h, '#bfb49a', 0, 0.4 + h / 2, 0, 8);
  if (broken) {
    const t = box(g, 1.0, 0.5, 1.0, '#b3a88f', 0.05, 0.4 + h + 0.15, 0); t.rotation.z = 0.3;
  } else {
    box(g, 1.15, 0.35, 1.15, '#c7bda3', 0, 0.4 + h + 0.17, 0);
  }
  return g;
}
function makeArch() {
  const g = new THREE.Group();
  box(g, 1.2, 4.6, 1.2, '#b7ac93', -1.8, 2.3, 0);
  box(g, 1.2, 4.6, 1.2, '#b7ac93', 1.8, 2.3, 0);
  box(g, 1.4, 0.4, 1.4, '#c7bda3', -1.8, 4.8, 0);
  box(g, 1.4, 0.4, 1.4, '#c7bda3', 1.8, 4.8, 0);
  const lin = box(g, 5.2, 1.0, 1.3, '#a69b82', 0, 5.5, 0); lin.rotation.z = 0.03;
  box(g, 2.0, 0.2, 0.3, '#7fa556', -1.2, 6.05, 0.35);
  return g;
}

function makeCoralCluster(rnd, scale = 1) {
  const g = new THREE.Group();
  const cols = ['#ff8fa3', '#ffa25a', '#c092e8', '#ff7d8c', '#ffb86b', '#7fd8d0'];
  const n = 4 + Math.floor(rnd() * 4);
  for (let i = 0; i < n; i++) {
    const col = cols[Math.floor(rnd() * cols.length)];
    const kind = rnd();
    const a = rnd() * Math.PI * 2, r = rnd() * 1.1;
    if (kind < 0.45) {
      // 가지 산호
      const h = 1.2 + rnd() * 1.4;
      const stalk = cyl(g, 0.11, 0.2, h, col, Math.cos(a) * r, h / 2, Math.sin(a) * r, 5);
      for (let k = 0; k < 3; k++) {
        const b = cyl(g, 0.07, 0.12, h * 0.55, col, 0, 0, 0, 5);
        b.position.set(stalk.position.x + (rnd() - 0.5) * 0.5, h * (0.62 + k * 0.12), stalk.position.z + (rnd() - 0.5) * 0.5);
        b.rotation.set((rnd() - 0.5) * 0.9, 0, (rnd() - 0.5) * 0.9);
      }
    } else if (kind < 0.8) {
      ico(g, 0.45 + rnd() * 0.45, col, Math.cos(a) * r, 0.35 + rnd() * 0.25, Math.sin(a) * r);
    } else {
      cone(g, 0.4, 1.3 + rnd() * 0.7, col, Math.cos(a) * r, 0.65, Math.sin(a) * r, 5);
    }
  }
  g.scale.setScalar(scale);
  return g;
}

// ── 파티클 풀 (연기·불씨) ─────────────────────────────────
class PuffPool {
  constructor(scene, count, opts) {
    this.items = [];
    this.opts = opts;
    const geo = new THREE.IcosahedronGeometry(1, 0);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: opts.color, transparent: true, opacity: 0, depthWrite: false, fog: opts.fog !== false });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false; scene.add(m);
      this.items.push({ m, mat, age: 0, life: 0, active: false, vx: 0, vy: 0, vz: 0, s0: 1, s1: 2, ox: 0, oz: 0 });
    }
    this.idx = 0;
  }
  spawn(x, y, z, v) {
    const it = this.items[this.idx]; this.idx = (this.idx + 1) % this.items.length;
    it.active = true; it.age = 0; it.life = v.life;
    it.ox = x; it.oz = z; it.m.position.set(x, y, z); it.m.visible = true;
    it.vx = (Math.random() - 0.5) * (v.spread || 0.6); it.vy = v.vy * (0.8 + Math.random() * 0.4); it.vz = (Math.random() - 0.5) * (v.spread || 0.6);
    it.s0 = v.s0; it.s1 = v.s1; it.m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
  }
  update(dt) {
    for (const it of this.items) {
      if (!it.active) continue;
      it.age += dt;
      const k = it.age / it.life;
      if (k >= 1) { it.active = false; it.m.visible = false; continue; }
      it.m.position.x += (it.vx + Math.sin(it.age * 1.3 + it.ox) * 0.35) * dt;
      it.m.position.y += it.vy * dt;
      it.m.position.z += (it.vz + Math.cos(it.age * 1.1 + it.oz) * 0.3) * dt;
      const s = lerp(it.s0, it.s1, Math.sqrt(k));
      it.m.scale.setScalar(s);
      it.m.rotation.y += dt * 0.3;
      it.mat.opacity = this.opts.opacity * (1 - k) * Math.min(1, k * 6);
    }
  }
}

// ── 항적(웨이크) ──────────────────────────────────────────
class Wake {
  constructor(scene) {
    this.items = [];
    const geo = new THREE.CircleGeometry(1, 7);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 44; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false });
      const m = new THREE.Mesh(geo, mat); m.visible = false; scene.add(m);
      this.items.push({ m, mat, age: 0, life: 0, active: false, s0: 0.5, s1: 2.4, vx: 0, vz: 0 });
    }
    this.idx = 0; this.acc = 0; this.accS = 0;
  }
  spawn(x, z, vx, vz, life, s0, s1, y = 0.28) {
    const it = this.items[this.idx]; this.idx = (this.idx + 1) % this.items.length;
    it.active = true; it.age = 0; it.life = life; it.s0 = s0; it.s1 = s1; it.vx = vx; it.vz = vz;
    it.m.position.set(x, y, z); it.m.visible = true; it.m.rotation.y = Math.random() * 6;
    it.m.scale.setScalar(s0); it.mat.opacity = 0.85;
  }
  update(dt, boat, time = 0) {
    if (boat && boat.speed > 1.2) {
      const fx = Math.sin(boat.heading), fz = -Math.cos(boat.heading);
      const rx = Math.cos(boat.heading), rz = Math.sin(boat.heading);
      this.acc += dt;
      const interval = 0.055;
      while (this.acc > interval) {
        this.acc -= interval;
        const speedK = Math.min(1, boat.speed / 12);
        // 배 뒤쪽 양옆 + 중앙
        const side = (Math.random() < 0.5 ? -1 : 1) * (0.55 + Math.random() * 0.75);
        const x = boat.x - fx * (3.1 + Math.random() * 0.8) + rx * side;
        const z = boat.z - fz * (3.1 + Math.random() * 0.8) + rz * side;
        this.spawn(x, z, -fx * (0.7 + Math.random() * 0.5) + rx * side * 1.1, -fz * (0.7 + Math.random() * 0.5) + rz * side * 1.1,
          1.75, 0.45 + Math.random() * 0.25, 1.45 + speedK * 1.2 + Math.random() * 0.5, 0.32);
      }
      this.accS += dt;
      if (this.accS > 0.14) {
        this.accS = 0;
        const x = boat.x + fx * 2.9 + rx * (Math.random() < 0.5 ? -0.7 : 0.7);
        const z = boat.z + fz * 2.9 + rz * (Math.random() < 0.5 ? -0.7 : 0.7);
        this.spawn(x, z, fx * 1.2 + rx * (Math.random() - 0.5) * 2.4, fz * 1.2 + rz * (Math.random() - 0.5) * 2.4, 0.65, 0.45, 1.35, 0.36);
      }
    }
    for (const it of this.items) {
      if (!it.active) continue;
      it.age += dt;
      const k = it.age / it.life;
      if (k >= 1) { it.active = false; it.m.visible = false; continue; }
      it.m.position.x += it.vx * dt; it.m.position.z += it.vz * dt;
      it.m.position.y = waveHeightAt(it.m.position.x, it.m.position.z, time) + 0.16;
      it.m.scale.setScalar(lerp(it.s0, it.s1, Math.sqrt(k)));
      it.mat.opacity = 0.74 * (1 - k) * Math.min(1, k * 8);
    }
  }
}

function makeCloud(rnd, scale) {
  const g = new THREE.Group();
  const n = 3 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const m = new THREE.Mesh(geo, lam('#fff4e4'));
    m.scale.set((0.9 + rnd() * 0.9) * scale, (0.5 + rnd() * 0.28) * scale, (0.7 + rnd() * 0.5) * scale);
    m.position.set((i - (n - 1) / 2) * scale * 1.05 + (rnd() - 0.5) * scale * 0.4, (rnd() - 0.5) * scale * 0.25, (rnd() - 0.5) * scale * 0.7);
    m.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    g.add(m);
  }
  return g;
}

// ── 월드 생성 ─────────────────────────────────────────────
export function createWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x88b9d8, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xeed9b9, 90, 380);
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.3, 1600);

  // ── 하늘 돔 ─────────────────────────────────────────
  const skyUniforms = {
    topColor: { value: new THREE.Color('#8caed4') },
    horizonColor: { value: new THREE.Color('#f6e0b8') },
    sunDir: { value: new THREE.Vector3(-0.5, 0.4, -0.75) },
    sunColor: { value: new THREE.Color('#fff0c0') },
    glow: { value: 0.5 },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      varying vec3 vDir; uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 sunDir; uniform vec3 sunColor; uniform float glow;
      void main(){
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, topColor, pow(h, 0.52));
        float sd = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
        col += sunColor * (pow(sd, 150.0) * 0.42 + pow(sd, 14.0) * 0.07) * glow;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1100, 28, 18), skyMat);
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  // 태양 / 달
  const glowTex = makeGlowTexture();
  const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(30, 24), new THREE.MeshBasicMaterial({ color: '#fff6d8', fog: false }));
  const sunHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xfff0c0, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  sunHalo.scale.set(180, 180, 1);
  scene.add(sunDisc); scene.add(sunHalo);
  const moonDisc = new THREE.Mesh(new THREE.CircleGeometry(26, 20), new THREE.MeshBasicMaterial({ color: '#eef2ff', fog: false, transparent: true }));
  const moonHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xbcd0ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  moonHalo.scale.set(150, 150, 1);
  scene.add(moonDisc); scene.add(moonHalo);

  // 별
  const starRnd = mulberry32(42);
  const starPos = [];
  for (let i = 0; i < 700; i++) {
    const a = starRnd() * Math.PI * 2, y = 0.08 + starRnd() * 0.92;
    const r = Math.sqrt(1 - y * y);
    starPos.push(Math.cos(a) * r * 1000, y * 1000, Math.sin(a) * r * 1000);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ color: '#ffffff', size: 2.4, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  scene.add(stars);

  // ── 조명 ────────────────────────────────────────────
  const hemi = new THREE.HemisphereLight('#d2e3f5', '#c8b184', 1.15);
  scene.add(hemi);
  const amb = new THREE.AmbientLight('#ffffff', 0.28);
  scene.add(amb);
  const sunLight = new THREE.DirectionalLight('#ffedc2', 2.15);
  sunLight.position.set(-60, 80, -100);
  scene.add(sunLight);

  // ── 구름 ────────────────────────────────────────────
  const cloudRnd = mulberry32(777);
  const cloudMat = new THREE.MeshLambertMaterial({ color: '#fff1dc', flatShading: true });
  const clouds = [];
  const cloudGroup = new THREE.Group(); scene.add(cloudGroup);
  for (let i = 0; i < 26; i++) {
    const c = makeCloud(cloudRnd, 8 + cloudRnd() * 12);
    c.traverse(o => { if (o.isMesh) { o.material = cloudMat; } });
    const a = cloudRnd() * Math.PI * 2;
    const rad = 190 + cloudRnd() * 320;
    c.position.set(Math.cos(a) * rad, 24 + cloudRnd() * 70, Math.sin(a) * rad - 40);
    c.userData.speed = 0.7 + cloudRnd() * 1.1;
    cloudGroup.add(c); clouds.push(c);
  }

  // ── 바다 ────────────────────────────────────────────
  const seaTimeU = { value: 0 };
  const seaIslandsU = { value: ISLANDS.map(i => new THREE.Vector4(i.x, i.z, i.R, i.seed)) };
  const seaShallowU = { value: new THREE.Color('#70e4d5') };
  const _shallowDay = new THREE.Color('#70e4d5'), _shallowNight = new THREE.Color('#2b8898');
  const seaGlslCommon = `
    uniform float uTime;
    uniform vec4 uIslands[5];
    float edgeRGL(vec4 isl, float phi){ return isl.z * (1.0 + 0.085*sin(3.0*phi + isl.w) + 0.05*sin(5.0*phi + isl.w*1.7) + 0.035*sin(8.0*phi + isl.w*0.6)); }
    float shoreT(vec2 p){
      float best = 9.0;
      for (int i = 0; i < 5; i++) { vec4 isl = uIslands[i]; vec2 d = p - isl.xy; float phi = atan(d.y, d.x); best = min(best, length(d) / edgeRGL(isl, phi)); }
      return best;
    }
    float waveH(vec2 p, float t){
      return sin(p.x*0.105 + t*1.15)*0.40 + sin(p.y*0.135 - t*0.95)*0.34 + sin((p.x+p.y)*0.052 + t*0.7)*0.55
           + sin(p.x*0.27 - p.y*0.21 + t*1.65)*0.13 + sin(p.x*0.46 + p.y*0.38 + t*2.1)*0.055;
    }
  `;
  const SEG = 136, SEA_SIZE = 720, CELL = SEA_SIZE / SEG;
  const seaMat = new THREE.MeshPhongMaterial({ color: 0x33bcd2, flatShading: true, shininess: 110, specular: 0x184451 });
  seaMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = seaTimeU;
    shader.uniforms.uIslands = seaIslandsU;
    shader.uniforms.uShallow = seaShallowU;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\n${seaGlslCommon}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wpc = modelMatrix * vec4(transformed, 1.0);
        float stv = shoreT(wpc.xz);
        float ampv = (0.28 + 0.72 * smoothstep(1.10, 1.62, stv)) * smoothstep(0.97, 1.16, stv);
        float wy = waveH(wpc.xz, uTime) * ampv;
        transformed.z += wy;
        vWPos = vec3(wpc.x, wy, wpc.z);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nuniform vec3 uShallow;\n${seaGlslCommon}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float stf = shoreT(vWPos.xz);
        float shallowK = 1.0 - smoothstep(1.02, 1.36, stf);
        diffuseColor.rgb = mix(diffuseColor.rgb, uShallow, shallowK * 0.62);
        float foamBand = smoothstep(1.095, 1.005, stf) * (0.55 + 0.45 * sin(vWPos.x * 1.6 + vWPos.z * 1.25 + uTime * 2.4));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.985, 0.95), clamp(foamBand, 0.0, 1.0) * 0.52);
        float facetVar = sin(vWPos.x * 0.57 + vWPos.z * 0.41) * sin(vWPos.x * 0.19 - vWPos.z * 0.73 + 1.3);
        diffuseColor.rgb *= 0.955 + 0.075 * facetVar;`);
  };
  seaMat.customProgramCacheKey = () => 'blue-sea-water';
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(SEA_SIZE, SEA_SIZE, SEG, SEG), seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.frustumCulled = false;
  scene.add(sea);

  // ── 섬 5곳 ──────────────────────────────────────────
  const islandGroups = {};
  for (const isl of ISLANDS) {
    const g = new THREE.Group();
    g.add(buildTerrainMesh(isl));
    scene.add(g);
    islandGroups[isl.id] = g;
  }
  const I = Object.fromEntries(ISLANDS.map(i => [i.id, i]));
  const P = (isl, deg, t) => { const p = placeOn(isl, deg, t); return { x: p.x, y: terrainHeightAt(p.x, p.z), z: p.z }; };
  const put = (isl, deg, t, obj, rotY = null, yOff = 0) => {
    const p = P(isl, deg, t);
    obj.position.set(p.x, p.y + yOff, p.z);
    if (rotY !== null) obj.rotation.y = rotY;
    islandGroups[isl.id].add(obj);
    return obj;
  };

  const nodes = []; // 채집 노드
  const addNode = (isl, kind, deg, t, meshFactoryOpts = {}) => {
    const idx = nodes.filter(n => n.island === isl.id && n.kind === kind).length;
    const id = `${isl.id}-${kind}-${idx}`;
    const rnd = mulberry32(idx * 131 + isl.seed * 17 + kind.length * 7);
    let mesh;
    if (kind === 'tree') mesh = isl.palette === 'snow' ? makePine(true, 1.15) : makeRoundTree(rnd, 1.0);
    else if (kind === 'rock') {
      mesh = new THREE.Group();
      mesh.add(makeRock(rnd, 1.15 + rnd() * 0.25, isl.palette === 'volcano' ? '#5d4a43' : isl.palette === 'snow' ? '#8b93a3' : '#98907f'));
      const r2 = makeRock(rnd, 0.6, isl.palette === 'volcano' ? '#4f3f39' : '#8a8273'); r2.position.set(0.9, 0.1, 0.35); mesh.add(r2);
    } else {
      mesh = makeChest(meshFactoryOpts.pearl);
    }
    const p = P(isl, deg, t);
    mesh.position.set(p.x, p.y, p.z);
    mesh.rotation.y = rnd() * Math.PI * 2;
    islandGroups[isl.id].add(mesh);
    const node = { id, kind, island: isl.id, islandName: isl.name, mesh, x: p.x, y: p.y, z: p.z, baseRotY: mesh.rotation.y };
    nodes.push(node);
    return node;
  };

  const campfires = [];
  const smokeRnd = mulberry32(99);

  // ① 등대 본섬
  {
    const isl = I.lighthouse;
    const lh = put(isl, 342, 0.20, makeLighthouse());
    lh.rotation.y = 0.4;
    put(isl, 52, 0.32, makeHouse(), -0.35);
    put(isl, 118, 0.80, makeTent(), 0.5, -0.05);
    const cf = makeCampfire();
    put(isl, 122, 0.82, cf.group, 0, 0.05);
    campfires.push({ ...cf, x: cf.group.position.x, y: cf.group.position.y, z: cf.group.position.z, island: isl.id });
    // 야자수
    const palmSpots = [[70, 0.62, 1.1], [88, 0.70, 0.95], [102, 0.58, 1.2], [132, 0.62, 1.0], [150, 0.78, 0.85], [45, 0.68, 0.9], [215, 0.62, 1.05], [240, 0.72, 0.9], [28, 0.85, 0.8], [176, 0.60, 0.95], [95, 0.86, 0.9]];
    palmSpots.forEach(([d, t, s], i) => put(isl, d, t, makePalm(mulberry32(i * 53 + 5), s), null, -0.05));
    // 바위 언덕
    const rr = mulberry32(31);
    put(isl, 78, 0.42, makeRock(rr, 3.0, '#9a9282'), null, 0.4);
    put(isl, 68, 0.52, makeRock(rr, 2.0, '#8c8475'), null, 0.2);
    put(isl, 86, 0.50, makeRock(rr, 1.4, '#a39b8a'), null, 0.1);
    put(isl, 300, 0.55, makeRock(rr, 1.6, '#928a7a'));
    put(isl, 160, 1.00, makeRock(rr, 1.1, '#8c8475'), null, -0.1);
    put(isl, 140, 1.03, makeRock(rr, 0.8, '#9a9282'), null, -0.15);
    put(isl, 190, 0.98, makeRock(rr, 0.9, '#948c7b'), null, -0.15);
    // 채집 노드
    addNode(isl, 'tree', 222, 0.55);
    addNode(isl, 'tree', 244, 0.50);
    addNode(isl, 'tree', 204, 0.68);
    addNode(isl, 'rock', 20, 0.58);
    addNode(isl, 'rock', 34, 0.40);
    addNode(isl, 'chest', 322, 0.42);
  }
  // ② 화산섬
  {
    const isl = I.volcano;
    const rr = mulberry32(77);
    // 용암 균열: 위에서 아래로 흐르는 조각들
    const lavaMat = new THREE.MeshBasicMaterial({ color: '#ff7a2a' });
    const lavaHot = new THREE.MeshBasicMaterial({ color: '#ffd452' });
    const lavaGroup = new THREE.Group(); islandGroups[isl.id].add(lavaGroup);
    const lavaPaths = [[35, 0.18, 0.66], [168, 0.16, 0.62], [262, 0.14, 0.68], [95, 0.12, 0.55]];
    for (const [deg, t0, t1] of lavaPaths) {
      for (let k = 0; k < 7; k++) {
        const t = lerp(t0, t1, k / 6);
        const wob = Math.sin(k * 1.7 + deg) * 6;
        const p = P(isl, deg + wob, t);
        const wob2 = Math.sin(k * 1.7 + deg) * 6;
        const p2 = P(isl, deg + wob2 + (k < 6 ? Math.sin((k + 1) * 1.7 + deg) * 6 : wob2), t + 0.07);
        const ang = Math.atan2(p2.x - p.x, p2.z - p.z);
        const seg = new THREE.Mesh(new THREE.BoxGeometry(1.3 + rr() * 0.8, 0.55, 2.6), k % 3 === 0 ? lavaHot : lavaMat);
        seg.position.set(p.x, p.y + 0.22, p.z); seg.rotation.y = ang;
        lavaGroup.add(seg);
      }
    }
    // 분화구 용암 호수
    const craterY = islandHeight(isl, isl.x, isl.z);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(3.4, 9), lavaHot);
    pool.rotation.x = -Math.PI / 2; pool.position.set(isl.x, craterY + 1.4, isl.z); islandGroups[isl.id].add(pool);
    const craterLight = new THREE.PointLight(0xff7a2a, 30, 60, 1.6);
    craterLight.position.set(isl.x, craterY + 6, isl.z); islandGroups[isl.id].add(craterLight);
    // 화산 바위들
    for (let i = 0; i < 10; i++) {
      const d = i * 37 + 12, t = 0.78 + (i % 4) * 0.06;
      put(isl, d, t, makeRock(rr, 1.3 + rr() * 1.6, i % 2 ? '#4f3f39' : '#5d4a43'), null, -0.1);
    }
    addNode(isl, 'rock', 150, 0.86);
    addNode(isl, 'rock', 255, 0.84);
    addNode(isl, 'rock', 65, 0.88);
    addNode(isl, 'chest', 112, 0.87);
    // 화산 연기 발생점
    volcanoSmoke = { x: isl.x, y: craterY + 2.5, z: isl.z };
  }
  // ③ 유적 탑 섬
  {
    const isl = I.ruins;
    const rr = mulberry32(123);
    put(isl, 15, 0.10, makeRuinsTower(rr), 0.4, -0.4);
    put(isl, 150, 0.52, makeArch(), 0.7, -0.2);
    put(isl, 80, 0.45, makePillar(3.6, false), null, -0.1);
    put(isl, 250, 0.50, makePillar(2.4, true), null, -0.1);
    put(isl, 300, 0.55, makePillar(3.2, false), null, -0.1);
    put(isl, 110, 0.62, makePillar(1.5, true), null, -0.1);
    put(isl, 215, 0.66, makePillar(2.8, false), null, -0.1);
    // 계단 (해변 쪽)
    for (let k = 0; k < 6; k++) {
      const t = 0.72 - k * 0.075;
      const p = P(isl, 160, t);
      box(islandGroups[isl.id], 3.2, 0.45, 1.15, k % 2 ? '#c2b79c' : '#b3a88e', p.x, p.y + 0.12, p.z).rotation.y = 0.15;
    }
    for (let i = 0; i < 6; i++) {
      const p = P(isl, 30 + i * 58, 0.85 + (i % 2) * 0.05);
      const b = box(islandGroups[isl.id], 1.0 + rr() * 0.8, 0.6, 0.9, i % 2 ? '#b7ac93' : '#a69b82', p.x, p.y + 0.25, p.z);
      b.rotation.set(rr() * 0.4, rr() * 3, rr() * 0.3);
    }
    addNode(isl, 'rock', 200, 0.70);
    addNode(isl, 'rock', 40, 0.72);
    addNode(isl, 'tree', 340, 0.55);
    addNode(isl, 'chest', 22, 0.36);
  }
  // ④ 설산 소나무섬
  {
    const isl = I.snow;
    const rr = mulberry32(321);
    const pineSpots = [[20, 0.72, 1.1], [55, 0.65, 1.25], [80, 0.74, 1.0], [110, 0.62, 1.2], [140, 0.70, 0.95], [170, 0.64, 1.15], [200, 0.72, 1.05], [235, 0.66, 1.2], [265, 0.74, 0.9], [300, 0.64, 1.1], [325, 0.72, 1.0], [40, 0.85, 0.85], [150, 0.85, 0.8], [255, 0.86, 0.85], [95, 0.50, 1.0], [215, 0.48, 1.05]];
    pineSpots.forEach(([d, t, s]) => put(isl, d, t, makePine(true, s), null, -0.1));
    for (let i = 0; i < 5; i++) {
      const d = i * 72 + 30;
      put(isl, d, 0.9, makeRock(rr, 1.0 + rr() * 0.8, '#8b93a3'), null, -0.1);
    }
    // 얼음 결정
    for (const [d, t] of [[62, 0.5], [190, 0.52], [310, 0.48]]) {
      const p = P(isl, d, t);
      const ice = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 0), new THREE.MeshLambertMaterial({ color: '#bfe9f6', emissive: '#5fb8d8', emissiveIntensity: 0.25, flatShading: true }));
      ice.position.set(p.x, p.y + 0.8, p.z); ice.scale.y = 1.6; islandGroups[isl.id].add(ice);
    }
    addNode(isl, 'tree', 35, 0.58);
    addNode(isl, 'tree', 160, 0.55);
    addNode(isl, 'rock', 280, 0.72);
    addNode(isl, 'rock', 120, 0.80);
    addNode(isl, 'chest', 300, 0.52);
  }
  // ⑤ 산호초 비밀섬
  {
    const isl = I.coral;
    const rr = mulberry32(555);
    // 에메랄드 얕은 바다 라군
    const lagoonMat = new THREE.MeshBasicMaterial({ color: '#5fe8cc', transparent: true, opacity: 0.34, depthWrite: false });
    const lagoon = new THREE.Mesh(new THREE.CircleGeometry(isl.R * 1.95, 26), lagoonMat);
    lagoon.rotation.x = -Math.PI / 2; lagoon.position.set(isl.x, 0.32, isl.z); lagoon.renderOrder = 1;
    islandGroups[isl.id].add(lagoon);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rr() * 0.2;
      const p = P(isl, a * 180 / Math.PI, 0.82 + rr() * 0.22);
      put(isl, a * 180 / Math.PI, 0.82 + rr() * 0.22, makeCoralCluster(rr, 0.85 + rr() * 0.5), null, -0.05);
    }
    for (let i = 0; i < 8; i++) {
      const d = i * 45 + 20, t = 1.08 + rr() * 0.16;
      const p = P(isl, d, t);
      const c = makeCoralCluster(rr, 0.9 + rr() * 0.7);
      c.position.set(p.x, Math.max(0.4, p.y + 0.2), p.z);
      islandGroups[isl.id].add(c);
    }
    // 진주 상자
    addNode(isl, 'chest', 30, 0.42, { pearl: true });
    addNode(isl, 'rock', 170, 0.62);
    addNode(isl, 'rock', 260, 0.58);
    addNode(isl, 'tree', 110, 0.6);
  }

  // 바다 위 작은 바위들 (장식)
  const decoRnd = mulberry32(2024);
  [[-62, -62, 2.2], [-128, -84, 3.0], [40, -120, 2.6], [120, -160, 3.4], [-170, -40, 2.4], [60, 120, 2.6], [-80, 110, 3.0], [178, -60, 2.8], [30, 150, 2.2], [-20, -150, 2.4]].forEach(([x, z, s]) => {
    const g = new THREE.Group();
    g.add(makeRock(decoRnd, s, '#8f8878'));
    const r2 = makeRock(decoRnd, s * 0.6, '#7f7868'); r2.position.set(s * 0.9, 0.1, s * 0.3); g.add(r2);
    g.position.set(x, 0.1, z);
    scene.add(g);
  });

  // 부두
  makeDock(scene);

  // ── 파티클 풀 & 웨이크 ───────────────────────────────
  const fireSmoke = new PuffPool(scene, 12, { color: '#e2dcd2', opacity: 0.5 });
  const volcanoSmokePool = new PuffPool(scene, 18, { color: '#8b837c', opacity: 0.62 });
  const emberPool = new PuffPool(scene, 10, { color: '#ff9a3a', opacity: 0.95 });
  const chimneySmoke = new PuffPool(scene, 6, { color: '#d8d2c8', opacity: 0.4 });
  const wake = new Wake(scene);
  // 달리기 발밑 먼지 (크림빛 로우폴리 퍼프)
  const dustPool = new PuffPool(scene, 18, { color: '#eadfc8', opacity: 0.55 });

  // ── 시간/팔레트 상태 ─────────────────────────────────
  const _c = {
    top: new THREE.Color(), hor: new THREE.Color(), fog: new THREE.Color(), sun: new THREE.Color(),
    hemiS: new THREE.Color(), hemiG: new THREE.Color(), cloud: new THREE.Color(),
  };
  const _cA = new THREE.Color(), _cB = new THREE.Color();
  const stops = SKY_STOPS.map(s => ({
    h: s.h, night: s.night, sunI: s.sunI, hemiI: s.hemiI,
    top: new THREE.Color(s.top), hor: new THREE.Color(s.hor), fog: new THREE.Color(s.fog), sun: new THREE.Color(s.sun),
    hemiS: new THREE.Color(s.hemiS), hemiG: new THREE.Color(s.hemiG), cloud: new THREE.Color(s.cloud),
  }));
  let nightK = 0;
  let windowSmokeT = 0, fireSmokeT = 0, volcanoSmokeT = 0, emberT = 0;
  let cookBoost = 0;

  function setTimeOfDay(timeMin) {
    const hour = ((timeMin / 60) % 24 + 24) % 24;
    let a = stops[0], b = stops[stops.length - 1];
    for (let i = 0; i < stops.length - 1; i++) {
      if (hour >= stops[i].h && hour <= stops[i + 1].h) { a = stops[i]; b = stops[i + 1]; break; }
    }
    const k = b.h === a.h ? 0 : clamp((hour - a.h) / (b.h - a.h), 0, 1);
    _c.top.copy(a.top).lerp(b.top, k);
    _c.hor.copy(a.hor).lerp(b.hor, k);
    _c.fog.copy(a.fog).lerp(b.fog, k);
    _c.sun.copy(a.sun).lerp(b.sun, k);
    _c.hemiS.copy(a.hemiS).lerp(b.hemiS, k);
    _c.hemiG.copy(a.hemiG).lerp(b.hemiG, k);
    _c.cloud.copy(a.cloud).lerp(b.cloud, k);
    nightK = lerp(a.night, b.night, k);
    const sunI = lerp(a.sunI, b.sunI, k), hemiI = lerp(a.hemiI, b.hemiI, k);

    skyUniforms.topColor.value.copy(_c.top);
    skyUniforms.horizonColor.value.copy(_c.hor);
    skyUniforms.sunColor.value.copy(_c.sun);
    skyUniforms.glow.value = 1 - nightK * 0.75;

    scene.fog.color.copy(_c.fog);
    scene.fog.near = lerp(70, 120, nightK);
    scene.fog.far = lerp(400, 300, nightK);
    renderer.setClearColor(_c.fog, 1);

    hemi.color.copy(_c.hemiS); hemi.groundColor.copy(_c.hemiG); hemi.intensity = hemiI + 0.12;
    amb.intensity = 0.28 + nightK * 0.10;
    sunLight.color.copy(_c.sun); sunLight.intensity = sunI;
    cloudMat.color.copy(_c.cloud);
    cloudMat.emissive.copy(_c.cloud).multiplyScalar(0.5);
    seaShallowU.value.copy(_shallowDay).lerp(_shallowNight, nightK);

    // 태양/달 위치
    const sd = sunDirection(hour), md = moonDirection(hour);
    _sunD.x = sd.x; _sunD.y = sd.y; _sunD.z = sd.z;
    _moonD.x = md.x; _moonD.y = md.y; _moonD.z = md.z;
    const sunVis = sd.y > -0.06;
    sunDisc.visible = sunVis; sunHalo.visible = sunVis;
    if (sunVis) {
      _cA.copy(_c.sun).lerp(_cB.set('#ffffff'), 0.55);
      sunDisc.material.color.copy(_cA);
      sunHalo.material.color.copy(_c.sun);
      sunHalo.material.opacity = 0.9 * (1 - nightK * 0.5);
      sunHalo.scale.setScalar(lerp(120, 210, clamp(1 - sd.y * 2.2, 0, 1)));
      skyUniforms.sunDir.value.set(sd.x, sd.y, sd.z);
    }
    moonDisc.material.opacity = clamp(nightK * 1.4, 0, 1);
    moonHalo.material.opacity = 0.75 * nightK;
    starMat.opacity = Math.pow(nightK, 1.4);
    if (!sunVis) skyUniforms.sunDir.value.set(md.x, md.y, md.z);

    // 방향광: 낮에는 태양, 밤에는 달
    if (sd.y > 0.02) sunLight.position.set(sd.x * 150, sd.y * 150, sd.z * 150);
    else sunLight.position.set(md.x * 150, Math.max(md.y, 0.2) * 150, md.z * 150);

    // 등대 / 집 창문 / 모닥불
    if (lighthouseRefs) {
      const n = nightK;
      lampMat.emissiveIntensity = 0.22 + n * 1.8;
      lighthouseRefs.glow.material.opacity = n * 0.95;
      lighthouseRefs.beamMat.uniforms.uOpacity.value = n * 0.5;
      lighthouseRefs.beamGroup.visible = n > 0.05;
      lighthouseRefs.spot.intensity = n * 1800;
      lighthouseRefs.beamGroup.rotation.y += 0.0; // 회전은 update에서
    }
    if (houseWindowMat) houseWindowMat.emissiveIntensity = 0.2 + nightK * 1.5;
    return { hour, nightK };
  }

  // ── 프레임 업데이트 ──────────────────────────────────
  const _snap = { x: 0, z: 0 };
  function update(dt, env) {
    const t = env.time; // 누적 초
    const { hour } = setTimeOfDay(env.timeMin);
    seaTimeU.value = t;
    // 바다 메시를 카메라 쪽으로 스냅 이동
    _snap.x = Math.round(env.camX / CELL) * CELL;
    _snap.z = Math.round(env.camZ / CELL) * CELL;
    sea.position.set(_snap.x, 0, _snap.z);
    skyDome.position.set(env.camX, 0, env.camZ);
    stars.position.set(env.camX, 0, env.camZ);
    if (sunDisc.visible) {
      sunDisc.position.set(env.camX + _sunD.x * 900, _sunD.y * 900, env.camZ + _sunD.z * 900);
      sunDisc.lookAt(env.camX, 0, env.camZ);
      sunHalo.position.copy(sunDisc.position);
    }
    moonDisc.position.set(env.camX + _moonD.x * 900, _moonD.y * 900, env.camZ + _moonD.z * 900);
    moonDisc.lookAt(env.camX, 0, env.camZ);
    moonHalo.position.copy(moonDisc.position);

    // 구름 이동
    for (const c of clouds) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > 620) c.position.x = -620;
    }

    // 등대 빛줄기 회전
    if (lighthouseRefs && lighthouseRefs.beamGroup.visible) lighthouseRefs.beamGroup.rotation.y += dt * 0.6;

    // 모닥불
    cookBoost = Math.max(0, cookBoost - dt * 0.25);
    for (const cf of campfires) {
      const fl = 0.85 + 0.15 * Math.sin(t * 13 + cf.x) + 0.08 * Math.sin(t * 23);
      cf.flame.scale.set(fl, 0.9 + fl * 0.3 + cookBoost * 0.8, fl);
      cf.inner.scale.set(fl, 0.9 + fl * 0.2, fl);
      cf.light.intensity = (8 + nightK * 55) * fl * (1 + cookBoost * 0.8);
      fireSmokeT -= dt;
      if (fireSmokeT <= 0) {
        fireSmokeT = 0.32;
        fireSmoke.spawn(cf.x + (Math.random() - 0.5) * 0.3, cf.y + 1.8, cf.z + (Math.random() - 0.5) * 0.3, { life: 2.6, vy: 1.5, s0: 0.22, s1: 0.85, spread: 0.5 });
      }
    }
    fireSmoke.update(dt);

    // 화산 연기
    if (volcanoSmoke) {
      volcanoSmokeT -= dt;
      if (volcanoSmokeT <= 0) {
        volcanoSmokeT = 0.42;
        volcanoSmokePool.spawn(volcanoSmoke.x + (Math.random() - 0.5) * 2.5, volcanoSmoke.y + Math.random() * 1.5, volcanoSmoke.z + (Math.random() - 0.5) * 2.5,
          { life: 6.5, vy: 4.4, s0: 1.5, s1: 5.2, spread: 1.0 });
      }
      emberT -= dt;
      if (emberT <= 0) {
        emberT = 0.5;
        emberPool.spawn(volcanoSmoke.x + (Math.random() - 0.5) * 3, volcanoSmoke.y + 1, volcanoSmoke.z + (Math.random() - 0.5) * 3, { life: 1.8, vy: 5.5, s0: 0.35, s1: 0.15, spread: 1.2 });
      }
    }
    volcanoSmokePool.update(dt);
    emberPool.update(dt);

    // 집 굴뚝 연기
    windowSmokeT -= dt;
    if (windowSmokeT <= 0 && houseChimney) {
      windowSmokeT = 0.75;
      chimneySmoke.spawn(houseChimney.x, houseChimney.y, houseChimney.z, { life: 2.4, vy: 1.2, s0: 0.16, s1: 0.55, spread: 0.3 });
    }
    chimneySmoke.update(dt);

    // 항적
    wake.update(dt, env.boat, t);
    // 달리기 먼지
    dustPool.update(dt);
    return { hour, nightK };
  }

  // 굴뚝 위치 계산 (집 위치 기준)
  {
    const hp = placeOn(I.lighthouse, 52, 0.32);
    const hy = terrainHeightAt(hp.x, hp.z);
    houseChimney = { x: hp.x + Math.cos(-0.35) * 1.4 - Math.sin(-0.35) * 0.6, y: hy + 5.4, z: hp.z - Math.sin(-0.35) * 1.4 - Math.cos(-0.35) * 0.6 };
  }

  // 노드 상태 반영
  function applyNodeState(node, collected) {
    if (node.kind === 'chest') {
      node.mesh.userData.lid.rotation.x = collected ? -1.15 : 0;
      if (node.kind === 'chest') node.mesh.userData.open = collected;
    } else {
      node.mesh.visible = !collected;
    }
  }

  return {
    renderer, scene, camera, update, setTimeOfDay,
    nodes, campfires, islandGroups, lighthouseRefs, wake, dust: dustPool,
    applyNodeState,
    pulseCampfire() { cookBoost = 1.6; for (const cf of campfires) cf.age = 2.0; },
    get nightK() { return nightK; },
    setSize(w, h) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); },
  };
}
