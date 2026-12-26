// 푸른 바다 · 게임 본체 (상태·입력·카메라·낚시·캠핑·채집·저장)
import * as THREE from 'three';
import {
  DEFAULT_STATE, SAVE_KEY, MEMO_KEY, ISLANDS, FISH, FISH_BY_ID, clamp, lerp,
  pickFish, shoreInfo, walkHeightAt, placeOn, dockPoint, dockLocal, edgeR, terrainHeightAt, timePhase, waveHeightAt,
} from './data.js';
import { createWorld } from './world.js';
import { UI } from './ui.js';
import { Sound } from './audio.js';

const DAY_SECONDS = 600; // 실제 10분 = 하루 (게임 1분 ≈ 0.4초)
const BOAT_MAX_SPEED = 11.5;
const BOAT_TURN = 1.75;
const WALK_SPEED = 5.4;
const RUN_MULT = 1.75;        // 달리기 = 걷기의 1.75배 (뚜렷하게 빠른 이동)
const WALK_ANIM_FREQ = 11;    // 걷기 팔·다리 흔들림 각속도
const RUN_ANIM_FREQ = 19;     // 달리기 애니메이션 가속
const BOAT_MIN_T = 1.22;
const MAP_PX = 0.62;

// ── 캐릭터 메시 ───────────────────────────────────────────
function lamC(color, opts = {}) { return new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts }); }
function addM(parent, geo, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; }

function makeCharacter() {
  const g = new THREE.Group();
  const skin = lamC('#f2c49a'), shirt = lamC('#3f8fb5'), pants = lamC('#3a4a6e'), hair = lamC('#3d2c22'),
    hat = lamC('#e9c97d'), hatBand = lamC('#c95a48'), scarf = lamC('#d24b3f');
  const legL = new THREE.Group(); legL.position.set(-0.17, 0.66, 0); g.add(legL);
  addM(legL, new THREE.BoxGeometry(0.24, 0.64, 0.26), pants, 0, -0.32, 0);
  addM(legL, new THREE.BoxGeometry(0.26, 0.14, 0.36), lamC('#5a4028'), 0, -0.62, -0.05);
  const legR = new THREE.Group(); legR.position.set(0.17, 0.66, 0); g.add(legR);
  addM(legR, new THREE.BoxGeometry(0.24, 0.64, 0.26), pants, 0, -0.32, 0);
  addM(legR, new THREE.BoxGeometry(0.26, 0.14, 0.36), lamC('#5a4028'), 0, -0.62, -0.05);
  addM(g, new THREE.BoxGeometry(0.64, 0.66, 0.4), shirt, 0, 0.99, 0);
  addM(g, new THREE.BoxGeometry(0.68, 0.14, 0.44), scarf, 0, 1.28, 0);
  const armL = new THREE.Group(); armL.position.set(-0.42, 1.2, 0); g.add(armL);
  addM(armL, new THREE.BoxGeometry(0.17, 0.52, 0.2), shirt, 0, -0.24, 0);
  addM(armL, new THREE.IcosahedronGeometry(0.1, 0), skin, 0, -0.54, 0);
  const armR = new THREE.Group(); armR.position.set(0.42, 1.2, 0); g.add(armR);
  addM(armR, new THREE.BoxGeometry(0.17, 0.52, 0.2), shirt, 0, -0.24, 0);
  addM(armR, new THREE.IcosahedronGeometry(0.1, 0), skin, 0, -0.54, 0);
  addM(g, new THREE.IcosahedronGeometry(0.29, 1), skin, 0, 1.5, 0);
  const hr = addM(g, new THREE.IcosahedronGeometry(0.3, 1), hair, 0, 1.56, 0.07); hr.scale.set(1.02, 0.78, 1.0);
  // 밀짚모자
  const brim = addM(g, new THREE.CylinderGeometry(0.48, 0.5, 0.07, 8), hat, 0, 1.78, 0);
  addM(g, new THREE.CylinderGeometry(0.24, 0.3, 0.24, 8), hat, 0, 1.92, 0);
  addM(g, new THREE.CylinderGeometry(0.285, 0.31, 0.07, 8), hatBand, 0, 1.84, 0);
  // 얼굴 눈
  const eye = lamC('#2c2520');
  addM(g, new THREE.BoxGeometry(0.06, 0.07, 0.04), eye, -0.1, 1.5, -0.27);
  addM(g, new THREE.BoxGeometry(0.06, 0.07, 0.04), eye, 0.1, 1.5, -0.27);
  g.scale.setScalar(0.86);
  return { group: g, legL, legR, armL, armR };
}

function makeBoatMesh() {
  const g = new THREE.Group();
  const geo = new THREE.BoxGeometry(2.9, 1.5, 8.0, 2, 1, 8);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i); const z = pos.getZ(i);
    const b = clamp((4.0 - z) / 8.0, 0, 1); // 1 = 뱃머리(-z)
    const w = (0.70 + 0.30 * Math.sin(Math.min(1, b * 1.5) * Math.PI * 0.5)) * (1 - 0.87 * Math.pow(b, 1.9));
    x *= w;
    y = y + Math.pow(b, 2.0) * 1.1 + (y < 0 ? Math.pow(b, 1.5) * 0.4 : 0);
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  const hull = new THREE.Mesh(geo, lamC('#a26c3c'));
  hull.position.y = 0.34; g.add(hull);
  // 갑판
  addM(g, new THREE.BoxGeometry(2.05, 0.1, 6.0), lamC('#bb8550'), 0, 0.86, 0.55);
  addM(g, new THREE.BoxGeometry(1.5, 0.1, 1.2), lamC('#ab7644'), 0, 1.02, -2.5).rotation.x = 0.32;
  // 난간 (현측)
  addM(g, new THREE.BoxGeometry(0.16, 0.17, 5.6), lamC('#c9965b'), 1.17, 1.2, 0.7);
  addM(g, new THREE.BoxGeometry(0.16, 0.17, 5.6), lamC('#c9965b'), -1.17, 1.2, 0.7);
  addM(g, new THREE.BoxGeometry(2.4, 0.17, 0.18), lamC('#c9965b'), 0, 1.2, 3.45);
  // 돛대
  addM(g, new THREE.CylinderGeometry(0.13, 0.17, 7.4, 6), lamC('#8a5f36'), 0, 4.6, 0.5);
  addM(g, new THREE.CylinderGeometry(0.08, 0.08, 4.6, 5), lamC('#7a5230'), 0, 7.25, 0.5).rotation.z = Math.PI / 2;
  addM(g, new THREE.CylinderGeometry(0.09, 0.09, 4.6, 5), lamC('#7a5230'), 0, 2.6, 0.5).rotation.z = Math.PI / 2;
  // 돛
  const sgeo = new THREE.PlaneGeometry(4.3, 4.7, 6, 6);
  const sp = sgeo.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    let x = sp.getX(i); const y = sp.getY(i);
    const nx = x / 2.15;                 // -1..1
    const ny = (y + 2.35) / 4.7;         // 0..1
    x *= lerp(1.0, 0.5, Math.pow(ny, 0.9));
    const billow = (1 - nx * nx) * (0.45 + 0.55 * Math.sin(Math.min(1, Math.max(0, ny)) * Math.PI * 0.9 + 0.15));
    sp.setXYZ(i, x, y, -billow * 0.9);
  }
  sgeo.computeVertexNormals();
  const sailMat = new THREE.MeshLambertMaterial({ color: '#fff9ec', emissive: '#b8ad96', emissiveIntensity: 0.72, flatShading: true, side: THREE.DoubleSide });
  const sail = new THREE.Mesh(sgeo, sailMat);
  sail.position.set(0, 5.0, 0.46); g.add(sail);
  // 깃발
  const fgeo = new THREE.BufferGeometry();
  fgeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -0.55, 0, 0.95, -0.27, 0], 3));
  fgeo.computeVertexNormals();
  const flag = new THREE.Mesh(fgeo, new THREE.MeshLambertMaterial({ color: '#d24b3f', side: THREE.DoubleSide }));
  flag.position.set(0.05, 8.42, 0.5); g.add(flag);
  // 선원
  const sailor = makeCharacter();
  sailor.group.scale.setScalar(0.68);
  sailor.group.position.set(0, 0.5, 2.45);
  sailor.legL.rotation.x = -1.3; sailor.legR.rotation.x = -1.3;
  sailor.armL.rotation.x = -0.5; sailor.armR.rotation.x = -0.5;
  g.add(sailor.group);
  g.scale.setScalar(0.86);
  return { group: g, sail, sailor, flag };
}

// ── 초기화 ───────────────────────────────────────────────
const canvas = document.getElementById('scene');
const world = createWorld(canvas);
const sound = new Sound();
let state = loadState();
let ui;

const boatMesh = makeBoatMesh();
world.scene.add(boatMesh.group);
const explorer = makeCharacter();
explorer.group.rotation.order = 'YXZ'; // 달리기 전방 기울기(rotation.x) + 방향(rotation.y)
explorer.group.visible = false;
world.scene.add(explorer.group);

// 닻 표식 (도보 모드에서 배 위치 표시)
const anchorMesh = new THREE.Group();
{
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 2.2, 6), new THREE.MeshLambertMaterial({ color: '#7a5536', flatShading: true }));
  post.position.y = 1.1; anchorMesh.add(post);
  const buoy = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 0), new THREE.MeshLambertMaterial({ color: '#ffd257', emissive: '#c99420', emissiveIntensity: 0.4, flatShading: true }));
  buoy.position.set(0, 2.45, 0); anchorMesh.add(buoy);
  anchorMesh.visible = false;
  world.scene.add(anchorMesh);
}

let camYaw = state.camYaw;
let camPitch = 0.17;
let camDist = 25;
let camInit = false;
const camPos = new THREE.Vector3();
const camTarget = new THREE.Vector3();
const _fwd = new THREE.Vector3();

let boatSpeed = 0;
let tSec = 0;
let lastDragTime = -10;
let dragging = null;
const keys = { up: false, down: false, left: false, right: false, shift: false };
let runActive = false;   // 도보 + 달리기 입력(버튼 홀드 또는 Shift) + 모달 닫힘
let runningNow = false;  // 실제로 달리며 이동 중 (먼지·가속 애니메이션)
let curWalkSpeed = 0;    // 현재 도보 이동 속도 (m/s, 테스트·디버그용)
let dustAcc = 0;

// 낚시 미니게임 상태
const fishing = { phase: 'idle', t: 0, waitDur: 1.2, fish: null, zoneC: 0.5, zoneW: 0.25, marker: 0.5, dir: 1, biteT: 0, region: 'open' };
let currentInteract = null;
let saveTimer = 0;
let hudFrame = 0;
let lastBtnKey = '';

// ── 저장 ─────────────────────────────────────────────────
function loadState() {
  const def = DEFAULT_STATE();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return def;
    const s = JSON.parse(raw);
    if (!s || typeof s !== 'object') return def;
    const merged = { ...def, ...s, boat: { ...def.boat, ...(s.boat || {}) }, player: { ...def.player, ...(s.player || {}) }, inv: { ...def.inv, ...(s.inv || {}) } };
    merged.fishCounts = s.fishCounts || {}; merged.seenFish = s.seenFish || {};
    merged.discovered = s.discovered || {}; merged.harvested = s.harvested || []; merged.openedChests = s.openedChests || [];
    merged.camYaw = typeof merged.camYaw === 'number' ? merged.camYaw : merged.boat.heading;
    return merged;
  } catch (e) { return def; }
}
let saveWarned = false;
function saveState() {
  try {
    state.camYaw = camYaw;
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch (e) { if (!saveWarned) { saveWarned = true; console.warn('save failed', e); } }
}
function hasSave() {
  try { const raw = localStorage.getItem(SAVE_KEY); if (!raw) return false; const s = JSON.parse(raw); return !!(s && s.started); } catch (e) { return false; }
}

// ── 노드 상태 반영 ───────────────────────────────────────
function applyAllNodeStates() {
  for (const n of world.nodes) {
    if (n.kind === 'chest') world.applyNodeState(n, state.openedChests.includes(n.id));
    else world.applyNodeState(n, state.harvested.includes(n.id));
  }
}

// ── UI 핸들러 ────────────────────────────────────────────
const handlers = {
  onAnyGesture() { sound.ensure(); },
  onStart(cont) { startGame(cont); },
  onFishBtn() {
    sound.ensure();
    if (!state.started) return;
    if (fishing.phase !== 'idle' || ui.isCampOpen()) return;
    if (state.mode === 'walk' && !nearWaterForFishing()) { ui.toast('물가 가까이에서만 낚시할 수 있어요'); return; }
    openFishing();
  },
  onDisembark() {
    sound.ensure();
    if (!state.started) return;
    if (state.mode === 'boat') tryDisembark();
    else tryBoard();
  },
  onCampBtn() { sound.ensure(); if (!state.started) return; sound.button(); ui.openCamp(); },
  onRunHold(down) { sound.ensure(); if (down) sound.button(); },
  onMemoToggle(open) {
    // 메모를 열면 이동·달리기 입력을 모두 놓는다
    if (open) { keys.up = false; keys.down = false; keys.left = false; keys.right = false; keys.shift = false; ui.setRunHeld(false); runActive = false; runningNow = false; }
  },
  onMemoSound(kind) {
    sound.ensure();
    if (kind === 'done') sound.collect(); else if (kind === 'save') sound.chest(); else if (kind !== 'bad') sound.button();
  },
  getMemoContext() { return currentMemoContext(); },
  onMute() { state.muted = !state.muted; sound.ensure(); sound.setMuted(state.muted); saveState(); ui.updateHud(state); },
  onInteract() { doInteract(); },
  onFishTap() { fishTap(); },
  onFishClose() { closeFishing(); },
  onFishAgain() { castAgain(); },
  onCook(id) { cookFish(id); },
  onRest(kind) { restAt(kind); },
  onCampClose() { sound.button(); ui.closeCamp(); saveState(); },
};

ui = new UI(handlers);
ui.state = state;
ui.init();
ui.totalChests = world.nodes.filter(n => n.kind === 'chest').length;
ui.showContinue(hasSave());
applyAllNodeStates();
ui.updateHud(state);

// ── 게임 시작 ────────────────────────────────────────────
function startGame(cont) {
  if (!cont) { state = DEFAULT_STATE(); ui.state = state; applyAllNodeStates(); }
  state.started = true;
  document.body.classList.add('playing');
  ui.hideTitle();
  sound.ensure();
  sound.setMuted(state.muted);
  camYaw = state.mode === 'boat' ? state.boat.heading : (state.camYaw || 0);
  camPitch = state.mode === 'boat' ? 0.17 : 0.48;
  camDist = state.mode === 'boat' ? 25 : 12;
  camInit = false;
  saveState();
  ui.updateHud(state);
  if (!cont) setTimeout(() => ui.toast('돛을 올렸어요! 조이스틱으로 항해해 보세요'), 500);
  else setTimeout(() => ui.toast('이어서 항해를 시작합니다'), 400);
}

// ── 각도 유틸 ────────────────────────────────────────────
function angDiff(a, b) { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
function rotY(obj, heading) { obj.rotation.y = -heading; }

// ── 입력 ─────────────────────────────────────────────────
window.addEventListener('keydown', e => {
  const tgt = e.target;
  const typing = tgt && (tgt.tagName === 'TEXTAREA' || tgt.tagName === 'INPUT');
  if (typing || ui.isMemoOpen()) return; // 메모 입력 중에는 게임 키(이동·Space·E) 무시
  const k = e.key.toLowerCase();
  if (['arrowup', 'w'].includes(k)) keys.up = true;
  else if (['arrowdown', 's'].includes(k)) keys.down = true;
  else if (['arrowleft', 'a'].includes(k)) keys.left = true;
  else if (['arrowright', 'd'].includes(k)) keys.right = true;
  else if (k === 'shift') keys.shift = true;
  else if (k === ' ' || k === 'enter') {
    if (ui.isFishOpen()) { e.preventDefault(); fishTap(); }
    else if (ui.isCampOpen()) { /* noop */ }
    else if (state.mode === 'walk' && currentInteract) { e.preventDefault(); doInteract(); }
  } else if (k === 'e' && state.mode === 'walk' && currentInteract && !ui.isFishOpen() && !ui.isCampOpen()) doInteract();
  else if (k === 'escape') { if (ui.isFishOpen()) closeFishing(); else if (ui.isCampOpen()) ui.closeCamp(); }
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
});
window.addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'w'].includes(k)) keys.up = false;
  else if (['arrowdown', 's'].includes(k)) keys.down = false;
  else if (['arrowleft', 'a'].includes(k)) keys.left = false;
  else if (['arrowright', 'd'].includes(k)) keys.right = false;
  else if (k === 'shift') keys.shift = false;
});
// 창 포커스를 잃으면 눌린 키·달리기 홀드 해제
window.addEventListener('blur', () => {
  keys.up = keys.down = keys.left = keys.right = keys.shift = false;
  if (ui) { ui.setRunHeld(false); ui.setRunning(false); }
  runActive = false; runningNow = false;
});

// 카메라 드래그 (캔버스)
canvas.addEventListener('pointerdown', e => {
  e.preventDefault();
  sound.ensure();
  dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
});
canvas.addEventListener('pointermove', e => {
  if (!dragging || e.pointerId !== dragging.id) return;
  const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
  dragging.x = e.clientX; dragging.y = e.clientY;
  camYaw += dx * 0.0055;
  camPitch = clamp(camPitch + dy * 0.0030, 0.05, 1.02);
  lastDragTime = tSec;
});
const endDrag = e => { if (dragging && e.pointerId === dragging.id) dragging = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', e => { camDist = clamp(camDist + e.deltaY * 0.012, 7, 34); e.preventDefault(); }, { passive: false });
canvas.addEventListener('contextmenu', e => e.preventDefault());

function getInput() {
  let jx = ui.joy.x + (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  let jy = ui.joy.y + (keys.up ? 1 : 0) - (keys.down ? 1 : 0);
  const len = Math.hypot(jx, jy);
  if (len > 1) { jx /= len; jy /= len; }
  return { x: jx, y: jy, mag: Math.min(1, len) };
}

// ── 항해/도보 ────────────────────────────────────────────
function updateBoat(dt) {
  const b = state.boat;
  const inp = getInput();
  if (inp.mag > 0.12) {
    const desired = camYaw + Math.atan2(inp.x, inp.y);
    const diff = angDiff(desired, b.heading);
    const turnK = 0.45 + 0.55 * Math.min(1, inp.mag * 1.3);
    b.heading += clamp(diff, -BOAT_TURN * dt, BOAT_TURN * dt) * turnK;
    const target = BOAT_MAX_SPEED * Math.min(1, 0.32 + inp.mag * 0.68) * (Math.abs(diff) < 1.5 ? 1 : 0.55);
    boatSpeed = lerp(boatSpeed, target, Math.min(1, dt * 2.4));
  } else {
    boatSpeed = lerp(boatSpeed, 0, Math.min(1, dt * 1.7));
  }
  if (boatSpeed > 0.05) {
    let nx = b.x + Math.sin(b.heading) * boatSpeed * dt;
    let nz = b.z - Math.cos(b.heading) * boatSpeed * dt;
    const sh = shoreInfo(nx, nz);
    if (sh.t < BOAT_MIN_T) {
      // 밀어내기: 섬 중심에서 바깥으로
      const er = edgeR(sh.isl, sh.phi);
      const r = er * (BOAT_MIN_T + 0.01);
      const k = Math.hypot(sh.dx, sh.dz) || 1;
      nx = sh.isl.x + (sh.dx / k) * r; nz = sh.isl.z + (sh.dz / k) * r;
      boatSpeed *= 0.72;
    }
    b.x = nx; b.z = nz;
  }
  // 배가 너무 멀리 못 가게 (월드 경계)
  const dist0 = Math.hypot(b.x, b.z);
  if (dist0 > 235) { b.x *= 235 / dist0; b.z *= 235 / dist0; boatSpeed *= 0.5; }
}

function updateWalk(dt) {
  const p = state.player;
  const inp = getInput();
  const running = runActive;
  let moving = false;
  curWalkSpeed = 0;
  if (inp.mag > 0.12) {
    const dir = camYaw + Math.atan2(inp.x, inp.y);
    const spd = WALK_SPEED * (running ? RUN_MULT : 1) * Math.min(1, 0.45 + inp.mag * 0.55);
    curWalkSpeed = spd;
    const dx = Math.sin(dir) * spd * dt, dz = -Math.cos(dir) * spd * dt;
    const tryMove = (mx, mz) => {
      const w = walkHeightAt(p.x + mx, p.z + mz);
      if (w.walkable) { p.x += mx; p.z += mz; return true; }
      return false;
    };
    if (!tryMove(dx, dz)) { if (!tryMove(dx, 0)) tryMove(0, dz); }
    p.heading = p.heading + angDiff(dir, p.heading) * Math.min(1, dt * 10);
    moving = true;
  }
  runningNow = running && moving;
  // 고개 방향 + 걷기/달리기 애니메이션
  const w = walkHeightAt(p.x, p.z);
  p.y = w.y;
  explorer.group.visible = true;
  const animT = tSec * (runningNow ? RUN_ANIM_FREQ : WALK_ANIM_FREQ);
  const bobH = runningNow ? 0.16 : 0.08;
  explorer.group.position.set(p.x, p.y + 0.04 + (moving ? Math.abs(Math.sin(animT)) * bobH : 0), p.z);
  rotY(explorer.group, p.heading);
  explorer.group.rotation.x = runningNow ? -0.13 : 0; // 달릴 때 살짝 앞으로 기울기
  const sw = moving ? Math.sin(animT) * (runningNow ? 1.02 : 0.75) : 0;
  explorer.legL.rotation.x = sw; explorer.legR.rotation.x = -sw;
  explorer.armL.rotation.x = -sw * (runningNow ? 1.05 : 0.8); explorer.armR.rotation.x = sw * (runningNow ? 1.05 : 0.8);
  // 달리기 중 미세한 발밑 먼지
  if (runningNow) {
    dustAcc += dt;
    if (dustAcc >= 0.07) {
      dustAcc = 0;
      const bx = p.x - Math.sin(p.heading) * 0.35, bz = p.z + Math.cos(p.heading) * 0.35;
      world.dust.spawn(
        bx + (Math.random() - 0.5) * 0.4, p.y + 0.16, bz + (Math.random() - 0.5) * 0.4,
        { life: 0.5, vy: 0.5, s0: 0.13, s1: 0.42, spread: 1.3 }
      );
    }
  } else { dustAcc = 0; }
}

function tryDisembark() {
  if (fishing.phase !== 'idle') return;
  const b = state.boat;
  const dEnd = dockPoint(1.46);
  let px, pz, note, ax, az;
  if (Math.hypot(b.x - dEnd.x, b.z - dEnd.z) < 11) {
    const sp = dockPoint(1.36);
    px = sp.x; pz = sp.z; ax = dEnd.x; az = dEnd.z; note = '부두에 내렸어요!';
  } else {
    const sh = shoreInfo(b.x, b.z);
    if (!(sh.t < 1.9 && sh.t >= BOAT_MIN_T - 0.05)) { ui.toast('섬 해변 가까이 가면 내릴 수 있어요'); return; }
    const er = edgeR(sh.isl, sh.phi);
    let ok = false;
    for (const tt of [0.90, 0.87, 0.93, 0.96]) {
      px = sh.isl.x + Math.cos(sh.phi) * er * tt; pz = sh.isl.z + Math.sin(sh.phi) * er * tt;
      if (walkHeightAt(px, pz).walkable) { ok = true; break; }
    }
    if (!ok) { ui.toast('여기엔 내릴 해변이 없어요'); return; }
    // 닻 표식은 해변 가장자리 가운데서 3.2m 옆으로 비켜 세운다
    const phi2 = sh.phi + 3.2 / er;
    ax = sh.isl.x + Math.cos(phi2) * er * 1.04; az = sh.isl.z + Math.sin(phi2) * er * 1.04;
    note = `${sh.isl.name} 해변에 내렸어요!`;
  }
  const wh = walkHeightAt(px, pz);
  state.player.x = px; state.player.z = pz; state.player.y = wh.y; state.player.heading = b.heading;
  state.anchor = { x: ax, z: az };
  state.mode = 'walk';
  explorer.group.visible = true;
  boatMesh.group.visible = true;
  anchorMesh.position.set(state.anchor.x, Math.max(0.05, walkHeightAt(ax, az).y), state.anchor.z);
  anchorMesh.visible = true;
  camYaw = b.heading + 0.45; camDist = 12; camPitch = 0.48;
  sound.hop(); ui.toast(note);
  saveState();
}

function tryBoard() {
  if (!state.anchor) return;
  const p = state.player;
  if (Math.hypot(p.x - state.anchor.x, p.z - state.anchor.z) > 4.5) { ui.toast('돛단배가 있는 곳으로 돌아가세요'); return; }
  state.mode = 'boat';
  explorer.group.visible = false;
  explorer.group.rotation.x = 0;
  runActive = false; runningNow = false;
  ui.setRunHeld(false); ui.setRunning(false);
  anchorMesh.visible = false;
  camYaw = state.boat.heading; camDist = 25; camPitch = 0.17;
  sound.hop(); ui.toast('돛단배에 올랐어요!');
  saveState();
}

// ── 채집 ─────────────────────────────────────────────────
function updateInteract() {
  if (state.mode !== 'walk' || ui.isFishOpen() || ui.isCampOpen()) { currentInteract = null; }
  else {
    const p = state.player;
    let best = null, bd = 3.7;
    for (const n of world.nodes) {
      const collected = n.kind === 'chest' ? state.openedChests.includes(n.id) : state.harvested.includes(n.id);
      if (collected) continue;
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      if (d < bd) { bd = d; best = n; }
    }
    currentInteract = best;
  }
  ui.setInteract(currentInteract ? (currentInteract.kind === 'tree' ? '나무 베기' : currentInteract.kind === 'rock' ? '돌 캐기' : '보물상자 열기') : null);
}

function doInteract() {
  if (!currentInteract) return;
  const n = currentInteract;
  sound.ensure();
  if (n.kind === 'tree') {
    state.inv.log += 1; state.harvested.push(n.id); world.applyNodeState(n, true);
    sound.collect(); ui.toast('+1 통나무 🪵');
  } else if (n.kind === 'rock') {
    state.inv.stone += 1; state.harvested.push(n.id); world.applyNodeState(n, true);
    sound.collect(); ui.toast('+1 돌 🪨');
  } else {
    state.inv.treasure += 1; state.openedChests.push(n.id); world.applyNodeState(n, true);
    sound.chest(); ui.toast('보물상자를 열었다! +1 보물 💎');
  }
  // 반짝이 토스트 & 체력 회복 소소
  state.mood = Math.min(100, state.mood + 2);
  currentInteract = null;
  ui.setInteract(null);
  saveState();
  ui.updateHud(state);
}

function nearWaterForFishing() {
  const p = state.player;
  const dl = dockLocal(p.x, p.z);
  if (dl.s >= -0.5 && dl.s <= dl.len + 0.6 && dl.side <= 1.6) return true;
  const sh = shoreInfo(p.x, p.z);
  return sh.t > 0.9;
}

// ── 낚시 미니게임 ────────────────────────────────────────
function regionInfo() {
  const pos = state.mode === 'boat' ? state.boat : state.player;
  const sh = shoreInfo(pos.x, pos.z);
  if (sh.t < 2.6) return { region: sh.isl.id, label: `${sh.isl.name} 앞바다` };
  return { region: 'open', label: '먼바다' };
}
function openFishing() {
  const ri = regionInfo();
  fishing.region = ri.region;
  fishing.phase = 'await'; fishing.t = 0; fishing.waitDur = 0.85 + Math.random() * 1.25;
  const hour = (state.timeMin / 60) % 24;
  fishing.fish = pickFish(ri.region, hour);
  ui.openFish(ri.label);
  sound.cast();
}
function castAgain() {
  if (fishing.phase !== 'done') return;
  openFishing();
}
function closeFishing() {
  fishing.phase = 'idle';
  ui.closeFish();
}
function fishTap() {
  if (fishing.phase !== 'bite') return;
  const f = fishing.fish;
  const ok = Math.abs(fishing.marker - fishing.zoneC) <= fishing.zoneW / 2;
  fishing.phase = 'done';
  if (ok) {
    const isNew = !state.seenFish[f.id];
    state.fishCounts[f.id] = (state.fishCounts[f.id] || 0) + 1;
    state.seenFish[f.id] = true;
    state.mood = Math.min(100, state.mood + 3);
    ui.fishResult(true, f, isNew);
    sound.catch();
    ui.toast(`${f.name} 획득!` + (isNew ? ' ✨ 새 도감 등록' : ''));
    saveState(); ui.updateHud(state);
  } else {
    ui.fishResult(false, null, false);
    sound.miss();
  }
}
function updateFishing(dt) {
  if (fishing.phase === 'await') {
    fishing.t += dt;
    if (fishing.t >= fishing.waitDur) {
      const f = fishing.fish;
      fishing.phase = 'bite'; fishing.biteT = 0;
      fishing.zoneW = f.zone;
      fishing.zoneC = 0.12 + f.zone / 2 + Math.random() * (0.76 - f.zone);
      fishing.marker = Math.random(); fishing.dir = Math.random() < 0.5 ? 1 : -1;
      ui.fishZone(fishing.zoneC, fishing.zoneW);
      ui.fishBite(f);
      ui.fishMarker(fishing.marker);
      sound.bite();
    }
  } else if (fishing.phase === 'bite') {
    fishing.biteT += dt;
    const f = fishing.fish;
    fishing.marker += fishing.dir * f.speed * 0.72 * dt;
    if (fishing.marker >= 1) { fishing.marker = 1; fishing.dir = -1; }
    if (fishing.marker <= 0) { fishing.marker = 0; fishing.dir = 1; }
    ui.fishMarker(fishing.marker);
    if (fishing.biteT > 9) {
      fishing.phase = 'done';
      ui.fishResult(false, null, false, '물고기가 도망갔어요...');
      sound.miss();
    }
  }
}

// ── 캠핑 ─────────────────────────────────────────────────
function cookFish(id) {
  const n = state.fishCounts[id] || 0;
  if (n <= 0) return;
  const f = FISH_BY_ID[id];
  state.fishCounts[id] = n - 1;
  state.inv.grilled += 1;
  state.stamina = Math.min(100, state.stamina + 20);
  state.mood = Math.min(100, state.mood + 10);
  world.pulseCampfire();
  sound.cook();
  ui.toast(`${f.name} 구이 완성! 체력 +20 · 기분 +10`);
  ui.renderCamp(); ui.updateHud(state); saveState();
}
function restAt(kind) {
  const targets = { noon: 12 * 60, sunset: 17.5 * 60, night: 21 * 60 };
  let label = '';
  if (kind === 'morning') { state.day += 1; state.timeMin = 7 * 60; label = '아침'; }
  else {
    const tm = targets[kind];
    if (tm <= state.timeMin + 5) state.day += 1;
    state.timeMin = tm;
    label = kind === 'noon' ? '한낮' : kind === 'sunset' ? '노을' : '밤';
  }
  state.stamina = 100; state.mood = 100;
  // 나무·돌 다시 자라기 (상자는 그대로)
  state.harvested = [];
  applyAllNodeStates();
  world.pulseCampfire();
  sound.rest();
  ui.toast(`DAY ${state.day} · ${label}이 시작됐어요. 체력·기분 회복!`);
  ui.renderCamp(); ui.updateHud(state); saveState();
  camYaw = camYaw; // keep
}

// ── 카메라 ───────────────────────────────────────────────
function updateCamera(dt, snap = false) {
  const inBoat = state.mode === 'boat';
  const tr = inBoat ? { x: state.boat.x, y: 2.0, z: state.boat.z }
    : { x: state.player.x, y: state.player.y + 1.2, z: state.player.z };
  // 배 항해 중일 때 카메라가 뒤를 따라감
  if (!state.started) {
    camYaw = 0.06 + Math.sin(tSec * 0.12) * 0.22;
  } else if (inBoat && boatSpeed > 1.5 && tSec - lastDragTime > 2.2 && !dragging) {
    camYaw += angDiff(state.boat.heading, camYaw) * Math.min(1, dt * 1.1);
  }
  const pitch = camPitch, dist = camDist;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const fx = Math.sin(camYaw), fz = -Math.cos(camYaw);
  const rx = Math.cos(camYaw), rz = Math.sin(camYaw);
  const side = inBoat ? 8.0 : 1.6;
  const dx = tr.x - fx * dist * cp + rx * side;
  const dy = tr.y + (inBoat ? 2.4 : 0.6) + dist * sp;
  const dz = tr.z - fz * dist * cp + rz * side;
  const lx = tr.x + fx * (inBoat ? 10 : 2.5), ly = tr.y + (inBoat ? 4.3 : 1.0), lz = tr.z + fz * (inBoat ? 10 : 2.5);
  const k = snap || !camInit ? 1 : Math.min(1, dt * 7.5);
  camPos.x = lerp(camPos.x, dx, k); camPos.y = lerp(camPos.y, dy, k); camPos.z = lerp(camPos.z, dz, k);
  camTarget.x = lerp(camTarget.x, lx, k);
  camTarget.y = lerp(camTarget.y, ly, k);
  camTarget.z = lerp(camTarget.z, lz, k);
  camInit = true;
  world.camera.position.copy(camPos);
  world.camera.lookAt(camTarget);
}

// ── 발견 ─────────────────────────────────────────────────
function checkDiscovery() {
  const pos = state.mode === 'boat' ? state.boat : state.player;
  const sh = shoreInfo(pos.x, pos.z);
  if (sh.t < 2.5 && !state.discovered[sh.isl.id]) {
    state.discovered[sh.isl.id] = true;
    ui.toast(`새로운 섬 발견: ${sh.isl.name} 🏝`);
    sound.discover();
    saveState();
  }
}

// ── 버튼 상태 ────────────────────────────────────────────
function updateButtons() {
  const inBoat = state.mode === 'boat';
  let canDis = false, pulse = false, label = inBoat ? '하선' : '탑승', enabled = false;
  if (inBoat) {
    const b = state.boat;
    const dEnd = dockPoint(1.46);
    const sh = shoreInfo(b.x, b.z);
    canDis = (Math.hypot(b.x - dEnd.x, b.z - dEnd.z) < 11) || (sh.t < 1.9 && sh.t >= BOAT_MIN_T - 0.05);
    enabled = canDis; pulse = canDis;
  } else {
    const p = state.player;
    enabled = !!state.anchor && Math.hypot(p.x - state.anchor.x, p.z - state.anchor.z) < 4.5;
    pulse = enabled;
  }
  let fishVisible = true;
  if (!inBoat) fishVisible = nearWaterForFishing();
  const canRun = !inBoat && state.started; // 달리기: 도보 모드 전용
  const key = `${fishVisible}|${inBoat}|${enabled}|${label}|${pulse}|${canRun}`;
  if (key !== lastBtnKey) {
    lastBtnKey = key;
    ui.setButtonState({ fish: fishVisible, disembark: true, disembarkLabel: label, disembarkEnabled: enabled, pulse, run: canRun });
  }
}

// ── 메모 자동 맥락 (게임 날짜·시간 / 상태 / 가장 가까운 섬 / 좌표 / 화면) ──
function gameClockText() {
  const m = state.timeMin;
  const hh = Math.floor((m / 60) % 24), mm = Math.floor(m % 60);
  return `DAY ${state.day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
function currentMemoContext() {
  const pos = state.mode === 'boat' ? state.boat : state.player;
  const sh = shoreInfo(pos.x, pos.z);
  const isl = sh.isl;
  const dEdge = Math.max(0, sh.dist - edgeR(isl, sh.phi));
  const place = sh.t <= 1.12 ? `${isl.name} (섬 위)` : `${isl.name} 부근 · 약 ${Math.round(dEdge)}m`;
  const status = fishing.phase !== 'idle' ? '낚시' : (state.mode === 'boat' ? '항해' : '도보');
  return {
    gt: gameClockText(),
    dayNum: state.day,
    status,
    island: isl.name,
    place,
    x: Math.round(pos.x * 10) / 10,
    z: Math.round(pos.z * 10) / 10,
    vw: window.innerWidth,
    vh: window.innerHeight,
    dpr: window.devicePixelRatio || 1,
  };
}

// ── 프레임 루프 ──────────────────────────────────────────
let lastNow = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;
  tSec += dt;

  const modalOpen = ui.isFishOpen() || ui.isCampOpen() || ui.isMemoOpen();
  if (state.started) {
    runActive = state.mode === 'walk' && !modalOpen && (keys.shift || ui.runHeld);
    if (state.mode !== 'walk' && ui.runHeld) ui.setRunHeld(false);
    ui.setRunning(runActive);
    if (!modalOpen) {
      if (state.mode === 'boat') { updateBoat(dt); curWalkSpeed = 0; runningNow = false; }
      else updateWalk(dt);
      checkDiscovery();
      updateInteract();
    } else {
      runningNow = false; curWalkSpeed = 0;
      if (state.mode === 'walk') { explorer.group.position.set(state.player.x, state.player.y + 0.04, state.player.z); }
      updateInteractHidden();
    }
    // 시간 흐름 (모달 중엔 거의 멈춤)
    const dtTime = modalOpen ? dt * 0.05 : dt;
    state.timeMin += dtTime * (1440 / DAY_SECONDS);
    if (state.timeMin >= 1440) { state.timeMin -= 1440; state.day += 1; }
    // 낚시 업데이트
    if (fishing.phase !== 'idle') updateFishing(dt);
    // 자동 저장
    saveTimer += dt;
    if (saveTimer > 4) { saveTimer = 0; saveState(); }
    updateButtons();
  }

  // 배/선원/탐험가 메시 갱신
  const b = state.boat;
  const bob = Math.sin(tSec * 1.7) * 0.1 + 0.08;
  const seaH = waveHeightAt(b.x, b.z, tSec);
  boatMesh.group.position.set(b.x, seaH * 0.6 + bob - 0.12, b.z);
  boatMesh.group.rotation.y = -b.heading;
  boatMesh.group.rotation.z = Math.sin(tSec * 1.3) * 0.035 + Math.sin(tSec * 2.1) * 0.012 + Math.sin(b.heading) * 0.0;
  boatMesh.group.rotation.x = Math.sin(tSec * 1.1) * 0.02 + boatSpeed * 0.004 + (waveHeightAt(b.x + Math.sin(b.heading) * 2, b.z - Math.cos(b.heading) * 2, tSec) - seaH) * 0.12;
  const billow = clamp(boatSpeed / BOAT_MAX_SPEED, 0, 1);
  boatMesh.sail.material.emissiveIntensity = 0.72 * (1 - world.nightK * 0.82);
  boatMesh.sail.scale.z = 0.75 + billow * 0.5 + Math.sin(tSec * 3.4) * 0.06 * (0.4 + billow);
  boatMesh.sail.rotation.y = Math.sin(tSec * 1.9) * 0.06 * (0.3 + billow);
  boatMesh.sail.rotation.z = Math.sin(tSec * 2.3) * 0.02 * (0.3 + billow) - clamp(angDiff(camYaw, b.heading), -0.5, 0.5) * 0;
  boatMesh.sailor.group.position.y = 0.5 + Math.sin(tSec * 1.7 + 0.5) * 0.03;
  if (state.mode === 'walk') {
    anchorMesh.rotation.y = tSec * 0.6;
  }
  if (state.started && state.mode === 'walk' && !ui.isFishOpen() && !ui.isCampOpen()) {
    // 걷기 중 표정/이동 애니메이션은 updateWalk 에서 처리
  }
  if (state.mode === 'walk') explorer.group.visible = true; else explorer.group.visible = false;

  updateCamera(dt);

  const env = {
    time: tSec, timeMin: state.timeMin,
    camX: world.camera.position.x, camZ: world.camera.position.z,
    boat: { x: b.x, z: b.z, heading: b.heading, speed: state.started && !modalOpen ? boatSpeed : 0 },
  };
  world.update(dt, env);
  // 화면 환경음 (바다)
  if (sound.ready) sound.setAmbientLevel(state.mode === 'boat' ? 0.7 : 0.35);

  world.renderer.render(world.scene, world.camera);

  // HUD
  hudFrame++;
  if (hudFrame % 2 === 0) {
    ui.setCompass(camYaw * 180 / Math.PI);
    ui.updateHud(state);
  }
  if (hudFrame % 3 === 0) ui.drawMinimap(state);
}

function updateInteractHidden() {
  currentInteract = null;
  ui.setInteract(null);
}

// ── 리사이즈 & UI 스케일 ─────────────────────────────────
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  world.setSize(w, h);
  const k = clamp(Math.min(w / 1280, h / 720), 0.62, 1.15);
  document.documentElement.style.setProperty('--k', k.toFixed(3));
}
window.addEventListener('resize', resize);
resize();

window.addEventListener('beforeunload', () => { if (state.started) saveState(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && state.started) saveState(); });

requestAnimationFrame(frame);

// ── 디버그/테스트 훅 ─────────────────────────────────────
window.__blueSea = {
  get state() { return state; },
  world, ui, sound, fishing, explorer,
  start: startGame,
  setTime(hour, day) { if (day) state.day = day; state.timeMin = hour * 60; },
  teleport(x, z, heading) { state.boat.x = x; state.boat.z = z; if (heading !== undefined) state.boat.heading = heading; camYaw = state.boat.heading; },
  teleportWalk(x, z) { state.player.x = x; state.player.z = z; const w = walkHeightAt(x, z); state.player.y = w.y; camInit = false; },
  disembark: tryDisembark, board: tryBoard,
  interact: doInteract,
  fishTap, openFishing, closeFishing, castAgain, cookFish, restAt,
  saveState, loadState,
  get boatSpeed() { return boatSpeed; },
  get camYaw() { return camYaw; },
  get currentInteract() { return currentInteract; },
  get running() { return runActive; },
  get runningNow() { return runningNow; },
  get walkSpeed() { return curWalkSpeed; },
  get runMult() { return RUN_MULT; },
  memo: { key: MEMO_KEY, context: currentMemoContext, get list() { return ui.memoList; }, open: () => ui.openMemo(), close: () => ui.closeMemo() },
  setCam(yaw, pitch, dist) { camYaw = yaw; if (pitch !== undefined) camPitch = pitch; if (dist !== undefined) camDist = dist; camInit = false; },
  snapCamera() { camInit = false; },
};
