// 푸른 바다 · HUD / 모달 / 조이스틱 UI
import { FISH, FISH_BY_ID, ISLANDS, WORLD, MEMO_KEY, clamp, timePhase } from './data.js';

export function fishSvg(f) {
  const c = f.color, a = f.accent;
  return `<svg viewBox="0 0 120 80" aria-hidden="true">
    <path d="M64 40 L106 12 L99 40 L106 68 Z" fill="${a}"/>
    <path d="M44 15 L55 3 L66 15 Z" fill="${a}"/>
    <ellipse cx="55" cy="40" rx="44" ry="27" fill="${c}"/>
    <path d="M30 19 Q52 29 74 21" stroke="${a}" stroke-width="7" fill="none" stroke-linecap="round" opacity=".5"/>
    <path d="M26 61 Q50 51 72 59" stroke="${a}" stroke-width="7" fill="none" stroke-linecap="round" opacity=".5"/>
    <circle cx="29" cy="33" r="5.2" fill="#fff"/><circle cx="28" cy="33" r="2.7" fill="#2b2b33"/>
    <path d="M10 45 Q16 48 21 45" stroke="${a}" stroke-width="3" fill="none" stroke-linecap="round"/>
  </svg>`;
}
const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);

export class UI {
  constructor(handlers) {
    this.h = handlers;
    this.state = null;
    this.joy = { x: 0, y: 0, active: false };
    this.campTab = 'cook';
    this.dom = {};
    // 달리기 버튼 홀드 상태 / 메모 상태
    this.runHeld = false;
    this.runPointerId = null;
    this.lastRunning = null;
    this.memoOpen = false;
    this.memoList = [];
    this.memoConfirm = false;
    this.memoConfirmT = 0;
  }

  init() {
    const $ = id => document.getElementById(id);
    const d = this.dom;
    ['compassStrip', 'dayClock', 'fishCount', 'logCount', 'minimap', 'muteBtn', 'muteWave', 'muteX',
      'joystick', 'joyKnob', 'btnFish', 'btnDisembark', 'disembarkLabel', 'btnCamp', 'btnInteract', 'interactLabel',
      'toasts', 'fishModal', 'fishRegion', 'fishClose', 'fishArt', 'fishMsg', 'fishSub', 'fishBar', 'fishZone',
      'fishMarker', 'fishTap', 'fishAgain', 'campModal', 'campStats', 'campClose', 'campBody', 'campTabs',
      'titleScreen', 'btnStart', 'btnContinue', 'rotateOverlay', 'sunMoonIco', 'scene',
      'btnRun', 'memoBtn', 'memoBadge', 'memoModal', 'memoCount', 'memoCloseX', 'memoCtx', 'memoText', 'memoSave',
      'memoHint', 'memoList', 'memoCopyBox', 'memoConfirm', 'memoClearYes', 'memoClearNo', 'memoCopyAll', 'memoClear', 'memoClose'].forEach(k => d[k] = $(k));
    d.campTabs = Array.from(document.querySelectorAll('.camp-tab'));

    // 나침반 눈금
    const dirs = ['N', 'E', 'S', 'W'];
    let html = '';
    for (let deg = -360; deg <= 720; deg += 45) {
      if (deg % 90 === 0) {
        const idx = ((deg / 90) % 4 + 4) % 4;
        const ch = dirs[idx];
        html += `<span class="c-item ${ch === 'N' ? 'north' : ''}" style="left:calc(${deg * 0.62}px * var(--k))">${ch}</span>`;
      } else {
        html += `<span class="c-dot" style="left:calc(${deg * 0.62}px * var(--k))"></span>`;
      }
    }
    d.compassStrip.innerHTML = html;

    // 조이스틱
    const joy = d.joystick;
    let joyId = null;
    const setJoy = (e) => {
      const r = joy.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const maxR = r.width * 0.34;
      let dx = e.clientX - cx, dy = e.clientY - cy;
      const len = Math.hypot(dx, dy);
      if (len > maxR) { dx = dx / len * maxR; dy = dy / len * maxR; }
      this.joy.x = dx / maxR; this.joy.y = -dy / maxR; this.joy.active = true;
      d.joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    };
    const endJoy = () => {
      joyId = null; this.joy.x = 0; this.joy.y = 0; this.joy.active = false;
      d.joyKnob.style.transform = 'translate(-50%, -50%)';
    };
    joy.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (joyId !== null) return;
      joyId = e.pointerId;
      try { joy.setPointerCapture(e.pointerId); } catch (_) {}
      setJoy(e);
      this.h.onAnyGesture && this.h.onAnyGesture();
    });
    joy.addEventListener('pointermove', e => { if (e.pointerId === joyId) { e.preventDefault(); setJoy(e); } });
    joy.addEventListener('pointerup', e => { if (e.pointerId === joyId) endJoy(); });
    joy.addEventListener('pointercancel', e => { if (e.pointerId === joyId) endJoy(); });
    joy.addEventListener('lostpointercapture', () => { if (joyId !== null) endJoy(); });
    this.resetJoy = () => { if (joyId !== null) { try { joy.releasePointerCapture(joyId); } catch (_) {} } endJoy(); };

    // 버튼 (pointerdown 으로 즉각 반응)
    const press = (el, fn) => {
      el.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation();
        fn();
      });
    };
    press(d.btnFish, () => this.h.onFishBtn());
    press(d.btnDisembark, () => this.h.onDisembark());
    press(d.btnCamp, () => this.h.onCampBtn());
    press(d.btnInteract, () => this.h.onInteract());
    press(d.muteBtn, () => this.h.onMute());
    d.muteBtn.addEventListener('pointerdown', e => e.stopPropagation());
    press(d.memoBtn, () => this.openMemo());

    // 달리기: 누르고 있는 동안만 (pointerdown ~ pointerup/cancel/leave) — 떼면 즉시 걷기 복귀
    d.btnRun.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      if (!this.state || !this.state.started || this.state.mode !== 'walk') return;
      this.runPointerId = e.pointerId;
      this.setRunHeld(true);
      if (this.h.onRunHold) this.h.onRunHold(true);
    });
    const releaseRun = e => {
      // 다른 손가락(조이스틱 등)의 pointerup 과는 구분 — 달리기를 누른 포인터만 해제
      if (e && e.pointerId !== undefined && this.runPointerId !== null && e.pointerId !== this.runPointerId) return;
      if (e && e.cancelable) e.preventDefault();
      if (this.runHeld) { this.runPointerId = null; this.setRunHeld(false); if (this.h.onRunHold) this.h.onRunHold(false); }
    };
    ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'].forEach(ev => d.btnRun.addEventListener(ev, releaseRun));
    // 버튼 밖에서 손을 떼도 확실히 풀리도록 창 단위 폴백
    window.addEventListener('pointerup', releaseRun, true);
    window.addEventListener('pointercancel', releaseRun, true);

    // 불편·버그 메모 모달
    const mp = (el, fn) => el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); fn(); });
    mp(d.memoCloseX, () => this.closeMemo());
    mp(d.memoClose, () => this.closeMemo());
    mp(d.memoSave, () => this.memoAdd());
    mp(d.memoCopyAll, () => this.memoCopyAll());
    mp(d.memoClear, () => this.memoClearStep());
    mp(d.memoClearYes, () => this.memoClearYes());
    mp(d.memoClearNo, () => this.memoCancelClear());
    d.memoModal.addEventListener('pointerdown', e => { if (e.target === d.memoModal) this.closeMemo(); });
    d.memoText.addEventListener('input', () => { if (d.memoHint.textContent) d.memoHint.textContent = ''; });
    window.addEventListener('keydown', e => { if (e.key === 'Escape' && this.memoOpen) { e.preventDefault(); this.closeMemo(); } });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', () => { if (this.memoOpen) this.memoFitVV(); });
      window.visualViewport.addEventListener('scroll', () => { if (this.memoOpen) this.memoFitVV(); });
    }
    this.memoLoad(); this.updateMemoBadge();

    // 타이틀 (pointerdown 으로 즉각 반응)
    d.btnStart.addEventListener('pointerdown', e => { e.preventDefault(); this.h.onStart(false); });
    d.btnContinue.addEventListener('pointerdown', e => { e.preventDefault(); this.h.onStart(true); });

    // 낚시 모달
    d.fishClose.addEventListener('click', () => this.h.onFishClose());
    d.fishAgain.addEventListener('click', () => this.h.onFishAgain());
    d.fishTap.addEventListener('pointerdown', e => { e.preventDefault(); this.h.onFishTap(); });
    d.fishBar.addEventListener('pointerdown', e => { e.preventDefault(); this.h.onFishTap(); });

    // 캠핑 모달
    d.campClose.addEventListener('click', () => this.h.onCampClose());
    d.campTabs.forEach(t => t.addEventListener('click', () => {
      this.campTab = t.dataset.tab;
      d.campTabs.forEach(x => x.classList.toggle('active', x === t));
      this.renderCamp();
      this.h.onAnyGesture && this.h.onAnyGesture();
    }));
    d.campModal.addEventListener('pointerdown', e => { if (e.target === d.campModal) this.h.onCampClose(); });
    d.fishModal.addEventListener('pointerdown', e => { if (e.target === d.fishModal) this.h.onFishClose(); });

    // 더블탭 확대 방지
    let lastTouchEnd = 0;
    document.addEventListener('touchend', e => {
      const now = Date.now();
      if (now - lastTouchEnd <= 350) e.preventDefault();
      lastTouchEnd = now;
    }, { passive: false });
    document.addEventListener('gesturestart', e => e.preventDefault());
    document.addEventListener('contextmenu', e => e.preventDefault());

    // 세로 회전 안내
    const checkOrient = () => {
      const show = window.innerHeight > window.innerWidth && window.innerWidth < 900;
      d.rotateOverlay.classList.toggle('show', show);
    };
    window.addEventListener('resize', checkOrient);
    window.addEventListener('orientationchange', () => setTimeout(checkOrient, 60));
    checkOrient();
  }

  setPlaying() { document.body.classList.add('playing'); }
  hideTitle() { this.dom.titleScreen.classList.add('hidden'); }
  showContinue(show) { this.dom.btnContinue.classList.toggle('hidden', !show); }

  // ── HUD ────────────────────────────────────────────
  setCompass(bearingDeg) {
    const b = ((bearingDeg % 360) + 360) % 360;
    this.dom.compassStrip.style.transform = `translateX(calc(${-b * 0.62}px * var(--k)))`;
  }

  updateHud(state) {
    const m = state.timeMin;
    const hh = Math.floor((m / 60) % 24), mm = Math.floor(m % 60);
    this.dom.dayClock.textContent = `DAY ${state.day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    let fishTotal = 0; for (const k in state.fishCounts) fishTotal += state.fishCounts[k];
    this.dom.fishCount.textContent = fishTotal;
    this.dom.logCount.textContent = state.inv.log;
    // 해/달 아이콘
    const ph = timePhase(hh);
    this.dom.sunMoonIco.innerHTML = ph === 'night'
      ? '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M15.5 3.2a9 9 0 1 0 5.3 12.1A7.4 7.4 0 0 1 15.5 3.2z" fill="#7f95d6"/></svg>'
      : '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="4.8" fill="#f2b84b"/><g stroke="#f2b84b" stroke-width="2.1" stroke-linecap="round"><path d="M12 1.8v2.6M12 19.6V22.2M1.8 12h2.6M19.6 12H22.2M4.7 4.7l1.9 1.9M17.4 17.4l1.9 1.9M19.3 4.7l-1.9 1.9M6.6 17.4l-1.9 1.9"/></g></svg>';
    // 음소거 아이콘
    this.dom.muteWave.style.display = state.muted ? 'none' : '';
    this.dom.muteX.style.display = state.muted ? '' : 'none';
  }

  setButtonState({ fish, disembark, disembarkLabel, disembarkEnabled, pulse, run }) {
    const d = this.dom;
    d.btnFish.classList.toggle('hidden', !fish);
    d.btnDisembark.classList.toggle('hidden', !disembark);
    const dis = d.btnDisembark;
    dis.classList.toggle('disabled', !disembarkEnabled);
    dis.classList.toggle('pulse', !!pulse && disembarkEnabled);
    if (disembarkLabel) d.disembarkLabel.textContent = disembarkLabel;
    if (typeof run === 'boolean') d.btnRun.classList.toggle('hidden', !run);
    if (run === false) { this.runHeld = false; this.setRunning(false); }
  }

  // ── 달리기 버튼 상태 ─────────────────────────────────
  setRunHeld(on) { this.runHeld = !!on; if (!on) this.runPointerId = null; }
  setRunning(on) {
    on = !!on;
    if (this.lastRunning === on) return;
    this.lastRunning = on;
    const b = this.dom.btnRun; if (!b) return;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  setInteract(label) {
    const el = this.dom.btnInteract;
    if (label) { el.classList.remove('hidden'); this.dom.interactLabel.textContent = label; }
    else el.classList.add('hidden');
  }

  toast(text) {
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = text;
    this.dom.toasts.appendChild(t);
    setTimeout(() => { t.remove(); }, 2500);
  }

  // ── 미니맵 ─────────────────────────────────────────
  drawMinimap(state) {
    const cv = this.dom.minimap, ctx = cv.getContext('2d');
    const W = cv.width, R = W / 2 - 6, cx = W / 2, cy = W / 2;
    const scale = R / WORLD.mapRadius;
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    // 바다
    const g = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R);
    g.addColorStop(0, '#58c4d8'); g.addColorStop(0.65, '#3aa9c6'); g.addColorStop(1, '#2a8fb3');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, W);
    // 은은한 물결
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath(); ctx.ellipse(cx - 30 + i * 22, cy - 40 + i * 32, R * 0.7, R * 0.28, 0.5, 0, Math.PI * 2); ctx.stroke();
    }
    // 섬들
    for (const isl of ISLANDS) {
      const x = cx + isl.x * scale, y = cy + isl.z * scale;
      const r = Math.max(10, isl.R * scale * 1.8);
      const disc = !!state.discovered[isl.id];
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.12, r * 0.92, 0.3, 0, Math.PI * 2);
      ctx.fillStyle = isl.map; ctx.globalAlpha = disc ? 0.98 : 0.62; ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 3.5; ctx.strokeStyle = '#f6efdd'; ctx.stroke();
      if (isl.id === 'lighthouse') {
        ctx.fillStyle = '#d24b3f'; ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
      } else if (isl.id === 'coral') {
        ctx.fillStyle = '#ff6f86'; ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.fill();
      } else if (isl.id === 'volcano') {
        ctx.fillStyle = '#ff8a2a'; ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    const drawBoat = (x, y, heading, alpha, size) => {
      ctx.save();
      ctx.translate(cx + x * scale, cy + y * scale);
      ctx.rotate(heading);
      ctx.globalAlpha = alpha;
      // 배 모양 (머리가 -y = 북)
      ctx.beginPath();
      ctx.moveTo(0, -size * 1.25); ctx.lineTo(size * 0.85, size * 0.55); ctx.lineTo(0, size * 1.0); ctx.lineTo(-size * 0.85, size * 0.55); ctx.closePath();
      ctx.fillStyle = '#fbf5e6'; ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = '#7a5a38'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -size * 0.9); ctx.lineTo(0, size * 0.95); ctx.strokeStyle = '#7a5a38'; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
    };
    if (state.mode === 'boat') {
      drawBoat(state.boat.x, state.boat.z, state.boat.heading, 1, 21);
    } else {
      drawBoat(state.boat.x, state.boat.z, state.boat.heading, 0.55, 15);
      // 탐험가 점
      const px = cx + state.player.x * scale, py = cy + state.player.z * scale;
      ctx.beginPath(); ctx.arc(px, py, 13, 0, Math.PI * 2); ctx.fillStyle = '#ffd257'; ctx.fill();
      ctx.lineWidth = 5; ctx.strokeStyle = '#7a5a38'; ctx.stroke();
    }
    ctx.restore();
    // 북쪽 표시
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.font = 'bold 22px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('N', cx, 18);
  }

  // ── 낚시 모달 ──────────────────────────────────────
  openFish(regionLabel) {
    const d = this.dom;
    d.fishModal.classList.remove('hidden');
    d.fishRegion.textContent = regionLabel;
    d.fishArt.innerHTML = '<span class="qmark">?</span>';
    d.fishMsg.className = 'fish-msg'; d.fishMsg.textContent = '미끼를 던졌어요...';
    d.fishSub.textContent = '입질을 기다리는 중이에요. 잠시만요!';
    d.fishBar.classList.add('idle');
    d.fishTap.disabled = true;
    d.fishTap.classList.remove('hidden');
    d.fishAgain.classList.add('hidden');
  }
  fishBite(fish) {
    const d = this.dom;
    d.fishArt.innerHTML = `<span class="qmark" style="color:${fish.color}">!</span>`;
    d.fishMsg.className = 'fish-msg'; d.fishMsg.textContent = '입질! 초록 구간에서 탭!';
    d.fishSub.textContent = '움직이는 표시가 초록 구간에 들어오면 낚기 / Tap / Space';
    d.fishBar.classList.remove('idle');
    d.fishTap.disabled = false;
    this.dom.fishTap.textContent = '낚기!';
  }
  fishMarker(p) { this.dom.fishMarker.style.left = `${clamp(p, 0, 1) * 100}%`; }
  fishZone(center, width) {
    const z = this.dom.fishZone;
    z.style.left = `${(center - width / 2) * 100}%`;
    z.style.width = `${width * 100}%`;
  }
  fishResult(ok, fish, isNew, reason) {
    const d = this.dom;
    d.fishBar.classList.add('idle');
    d.fishTap.disabled = true;
    d.fishTap.classList.add('hidden');
    d.fishAgain.classList.remove('hidden');
    if (ok) {
      d.fishArt.innerHTML = fishSvg(fish);
      d.fishMsg.className = 'fish-msg good';
      d.fishMsg.textContent = `${fish.name} 를 낚았다! ${stars(fish.stars)}`;
      d.fishSub.textContent = `${fish.desc}${isNew ? ' · ✨ 새 도감 등록!' : ''}`;
      d.fishAgain.textContent = '한 번 더 던지기';
    } else {
      d.fishArt.innerHTML = '<span class="qmark">💧</span>';
      d.fishMsg.className = 'fish-msg bad';
      d.fishMsg.textContent = reason || '놓쳤어요!';
      d.fishSub.textContent = '표시가 초록 구간에 있을 때 탭해야 해요. 다시 도전!';
      d.fishAgain.textContent = '다시 던지기';
    }
  }
  closeFish() { this.dom.fishModal.classList.add('hidden'); }
  isFishOpen() { return !this.dom.fishModal.classList.contains('hidden'); }

  // ── 캠핑 모달 ──────────────────────────────────────
  openCamp() {
    this.campTab = 'cook';
    this.dom.campTabs.forEach(x => x.classList.toggle('active', x.dataset.tab === 'cook'));
    this.dom.campModal.classList.remove('hidden');
    this.renderCamp();
  }
  closeCamp() { this.dom.campModal.classList.add('hidden'); }
  isCampOpen() { return !this.dom.campModal.classList.contains('hidden'); }

  renderCamp() {
    const s = this.state; if (!s) return;
    const d = this.dom;
    d.campStats.textContent = `♥ 체력 ${Math.round(s.stamina)} · ☺ 기분 ${Math.round(s.mood)} · 🐟 구운 생선 ${s.inv.grilled}`;
    if (this.campTab === 'cook') {
      const rows = [];
      for (const f of FISH) {
        const n = s.fishCounts[f.id] || 0;
        if (n <= 0) continue;
        rows.push(`<div class="cook-row">${fishSvg(f)}
          <div><div class="cname">${f.name}</div><div class="cmeta">${stars(f.stars)} · 구우면 체력 +20, 기분 +10</div></div>
          <span class="ccount">×${n}</span>
          <button class="cook-btn" data-cook="${f.id}">생선 굽기</button></div>`);
      }
      d.campBody.innerHTML = `<div class="camp-section-title">🔥 모닥불에 생선 굽기 (구운 생선 ${s.inv.grilled}마리)</div>` +
        (rows.length ? rows.join('') : `<div class="empty-note">아직 잡은 물고기가 없어요.<br>바다에서 <b>낚시</b>로 물고기를 잡아 보세요!</div>`);
      d.campBody.querySelectorAll('[data-cook]').forEach(b => b.addEventListener('click', () => this.h.onCook(b.dataset.cook)));
    } else if (this.campTab === 'rest') {
      d.campBody.innerHTML = `<div class="camp-section-title">⛺ 텐트에서 쉬며 시간 건너뛰기</div>
        <div class="rest-grid">
          <button class="rest-btn" data-rest="morning"><b>🌅 다음 날 아침</b><span>DAY ${s.day + 1} · 07:00</span></button>
          <button class="rest-btn" data-rest="noon"><b>☀️ 낮</b><span>12:00</span></button>
          <button class="rest-btn" data-rest="sunset"><b>🌇 노을</b><span>17:30</span></button>
          <button class="rest-btn" data-rest="night"><b>🌙 밤</b><span>21:00</span></button>
        </div>
        <div class="rest-note">텐트에서 푹 쉬면 <b>체력 · 기분이 가득</b> 회복되고, 베어 낸 나무와 캔 돌이 다시 자라나요. 낚시 도감·보물은 그대로 남아요.</div>`;
      d.campBody.querySelectorAll('[data-rest]').forEach(b => b.addEventListener('click', () => this.h.onRest(b.dataset.rest)));
    } else {
      const cards = FISH.map(f => {
        const seen = !!s.seenFish[f.id];
        const n = s.fishCounts[f.id] || 0;
        const hint = f.times ? (f.times[0] === 'night' ? '밤에만 출현' : f.times[0] === 'sunset' ? '노을·밤에 출현' : '낮에 출현') : '언제나 출현';
        return seen
          ? `<div class="book-card">${fishSvg(f)}<div><div class="book-name">${f.name}</div><div class="book-meta"><span class="star">${stars(f.stars)}</span> · ×${n}</div></div></div>`
          : `<div class="book-card unknown"><span class="q">?</span><div><div class="book-name">???</div><div class="book-meta">${stars(f.stars)} · ${hint}</div></div></div>`;
      }).join('');
      const disc = ISLANDS.map(i => s.discovered[i.id]
        ? `<div class="disc-chip"><b>${i.label}</b>발견 ✓</div>`
        : `<div class="disc-chip off"><b>???</b>미발견</div>`).join('');
      const found = ISLANDS.filter(i => s.discovered[i.id]).length;
      const totalChests = this.totalChests || 5;
      d.campBody.innerHTML = `<div class="camp-section-title">📖 물고기 도감 (${Object.keys(s.seenFish).filter(k => s.seenFish[k]).length} / ${FISH.length})</div>
        <div class="book-grid">${cards}</div>
        <div class="camp-section-title">🧭 섬 발견 ${found} / ${ISLANDS.length} · 💎 보물 ${s.inv.treasure} / ${totalChests} · 🪵 통나무 ${s.inv.log} · 🪨 돌 ${s.inv.stone}</div>
        <div class="disc-grid">${disc}</div>`;
    }
  }

  // ── 불편·버그 메모 (게임 세이브와 별도 localStorage 키) ──────────
  memoLoad() {
    try {
      const raw = localStorage.getItem(MEMO_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      this.memoList = Array.isArray(arr) ? arr.filter(m => m && typeof m.t === 'string') : [];
    } catch (e) { this.memoList = []; }
  }
  memoPersist() { try { localStorage.setItem(MEMO_KEY, JSON.stringify(this.memoList)); } catch (e) { } }
  fmtStamp(ts) {
    const d = new Date(ts), p = n => String(n).padStart(2, '0');
    return p(d.getMonth() + 1) + '/' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  memoContext() { return this.h.getMemoContext ? this.h.getMemoContext() : null; }
  renderMemoCtx() {
    const el = this.dom.memoCtx; if (!el) return;
    const c = this.memoContext(); el.innerHTML = '';
    if (!c) return;
    const add = (txt, cls) => { const s = document.createElement('span'); if (cls) s.className = cls; s.textContent = txt; el.appendChild(s); };
    add('📍 ' + (c.place || c.island || '위치 정보 없음'), 'ctxMain');
    add('🕒 ' + (c.gt || ''));
    add((c.status === '항해' ? '⛵ ' : c.status === '낚시' ? '🎣 ' : '🚶 ') + (c.status || ''));
    add('📐 (' + c.x + ', ' + c.z + ')');
    add('🖥 ' + c.vw + '×' + c.vh + ' @' + c.dpr + 'x');
  }
  renderMemoList() {
    const box = this.dom.memoList; if (!box) return; box.innerHTML = '';
    if (!this.memoList.length) {
      const e = document.createElement('div'); e.className = 'memo-empty';
      e.textContent = '아직 저장된 메모가 없어요.\n불편한 점이나 버그를 적어 보세요!';
      box.appendChild(e); return;
    }
    this.memoList.forEach((m, idx) => {
      const it = document.createElement('div'); it.className = 'memo-item';
      const hd = document.createElement('div'); hd.className = 'memo-hd';
      const st = document.createElement('span'); st.className = 'memo-status'; st.textContent = m.status || '메모';
      const ts = document.createElement('span'); ts.className = 'memo-ts'; ts.textContent = this.fmtStamp(m.ts);
      const cp = document.createElement('button'); cp.type = 'button'; cp.className = 'memo-item-btn memo-copy-one'; cp.textContent = '📋 복사';
      cp.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); this.memoCopyOne(idx); });
      const del = document.createElement('button'); del.type = 'button'; del.className = 'memo-item-btn memo-del'; del.textContent = '삭제';
      del.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); this.memoDelete(idx); });
      hd.append(st, ts, cp, del);
      const meta = document.createElement('div'); meta.className = 'memo-meta';
      meta.textContent = `🕒 ${m.gt || ''} · 📍 ${m.place || m.island || ''} · 📐 (${m.x}, ${m.z}) · 🖥 ${m.vw}×${m.vh} @${m.dpr}x`;
      const tx = document.createElement('div'); tx.className = 'memo-text'; tx.textContent = m.t;
      it.append(hd, meta, tx);
      box.appendChild(it);
    });
  }
  updateMemoBadge() {
    const n = this.memoList.length;
    const b = this.dom.memoBadge;
    if (b) { b.textContent = n > 99 ? '99+' : String(n); b.classList.toggle('hidden', n === 0); }
    const cnt = this.dom.memoCount; if (cnt) cnt.textContent = n + '건';
    const cp = this.dom.memoCopyAll, cl = this.dom.memoClear;
    if (cp) cp.disabled = n === 0;
    if (cl) cl.disabled = n === 0;
  }
  renderMemoConfirm() { const el = this.dom.memoConfirm; if (el) el.classList.toggle('hidden', !this.memoConfirm); }
  memoCancelClear() { this.memoConfirm = false; clearTimeout(this.memoConfirmT); this.renderMemoConfirm(); }
  memoFitVV() {
    const wrap = this.dom.memoModal, vv = window.visualViewport;
    if (!wrap || !vv) return;
    wrap.style.top = Math.round(vv.offsetTop) + 'px';
    wrap.style.height = Math.round(vv.height) + 'px';
    wrap.style.bottom = 'auto';
  }
  memoResetVV() { const w = this.dom.memoModal; if (w) { w.style.top = ''; w.style.height = ''; w.style.bottom = ''; } }
  openMemo() {
    if (this.memoOpen) return;
    if (!this.state || !this.state.started) return;
    this.memoOpen = true; this.memoConfirm = false; clearTimeout(this.memoConfirmT);
    if (this.resetJoy) this.resetJoy();
    if (this.runHeld) { this.runHeld = false; if (this.h.onRunHold) this.h.onRunHold(false); }
    if (this.h.onMemoToggle) this.h.onMemoToggle(true);
    this.memoLoad();
    this.dom.memoHint.textContent = '';
    this.dom.memoText.value = '';
    this.dom.memoCopyBox.classList.add('hidden');
    this.renderMemoCtx(); this.renderMemoList(); this.renderMemoConfirm(); this.updateMemoBadge();
    this.dom.toasts.classList.add('memo-mode');
    this.dom.memoModal.classList.remove('hidden');
    this.memoFitVV();
    if (this.h.onMemoSound) this.h.onMemoSound('open');
  }
  closeMemo() {
    if (!this.memoOpen) return;
    this.memoOpen = false; this.memoConfirm = false; clearTimeout(this.memoConfirmT);
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT')) ae.blur();
    this.dom.memoModal.classList.add('hidden');
    this.dom.toasts.classList.remove('memo-mode');
    this.memoResetVV();
    if (this.h.onMemoToggle) this.h.onMemoToggle(false);
    if (this.h.onMemoSound) this.h.onMemoSound('close');
  }
  isMemoOpen() { return this.memoOpen; }
  memoAdd() {
    const ta = this.dom.memoText, hint = this.dom.memoHint, txt = ta.value.trim();
    if (!txt) {
      hint.textContent = '메모 내용을 먼저 적어 주세요 ✍️';
      ta.classList.remove('shake'); void ta.offsetWidth; ta.classList.add('shake');
      setTimeout(() => ta.classList.remove('shake'), 350);
      if (this.h.onMemoSound) this.h.onMemoSound('bad');
      return;
    }
    hint.textContent = '';
    const c = this.memoContext() || {};
    const m = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      t: txt, ts: Date.now(),
      gt: c.gt || '', dayNum: c.dayNum, status: c.status || '',
      island: c.island || '', place: c.place || '',
      x: c.x, z: c.z, vw: c.vw, vh: c.vh, dpr: c.dpr,
    };
    this.memoList.unshift(m); this.memoPersist();
    ta.value = ''; this.memoConfirm = false; clearTimeout(this.memoConfirmT);
    this.renderMemoCtx(); this.renderMemoList(); this.renderMemoConfirm(); this.updateMemoBadge();
    this.toast('📝 메모 저장됨');
    if (this.h.onMemoSound) this.h.onMemoSound('save');
  }
  memoDelete(idx) {
    if (idx < 0 || idx >= this.memoList.length) return;
    this.memoList.splice(idx, 1); this.memoPersist();
    this.renderMemoList(); this.updateMemoBadge();
    this.toast('메모 삭제됨');
    if (this.h.onMemoSound) this.h.onMemoSound('close');
  }
  memoFormatOne(m, i) {
    const head = (i != null ? (i + 1) + '. ' : '') + `[${m.status || '메모'}] ${m.gt || ''} (저장 ${this.fmtStamp(m.ts)})`;
    const meta = `   📍 ${m.place || m.island || ''} · (${m.x}, ${m.z}) · 🖥 ${m.vw}×${m.vh} @${m.dpr}x`;
    const body = '   ' + String(m.t).split('\n').join('\n   ');
    return [head, meta, body].join('\n');
  }
  memoFormatAll() {
    const n = this.memoList.length; if (!n) return '';
    const lines = [`[푸른 바다 불편·버그 메모 ${n}건]`];
    this.memoList.forEach((m, i) => { lines.push(''); lines.push(this.memoFormatOne(m, i)); });
    return lines.join('\n');
  }
  memoFormatSingle(m) {
    return ['[푸른 바다 불편·버그 메모]', this.memoFormatOne(m, null)].join('\n');
  }
  copyToClipboard(text, okMsg) {
    const box = this.dom.memoCopyBox;
    const done = () => { box.classList.add('hidden'); this.toast(okMsg); if (this.h.onMemoSound) this.h.onMemoSound('done'); };
    const showBox = () => {
      box.value = text; box.classList.remove('hidden');
      try { box.focus({ preventScroll: true }); box.select(); box.setSelectionRange(0, text.length); } catch (e) { }
      this.toast('아래 상자를 길게 눌러 복사해 주세요');
    };
    // 1) 탭 제스처 안에서 동기 execCommand (아이폰·안드로이드 웹뷰에서도 동작)
    let ok = false;
    try {
      box.value = text; box.classList.remove('hidden');
      box.focus({ preventScroll: true }); box.select(); box.setSelectionRange(0, text.length);
      ok = document.execCommand('copy');
    } catch (e) { ok = false; }
    if (ok) { done(); return; }
    box.classList.add('hidden');
    // 2) Clipboard API
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(showBox);
        return;
      }
    } catch (e) { }
    // 3) 둘 다 실패 → 미리 선택된 textarea 로 길게 눌러 복사
    showBox();
  }
  memoCopyAll() {
    if (!this.memoList.length) { this.toast('복사할 메모가 없어요'); return; }
    this.copyToClipboard(this.memoFormatAll(), `📋 메모 ${this.memoList.length}건 복사됨`);
  }
  memoCopyOne(idx) {
    const m = this.memoList[idx]; if (!m) return;
    this.copyToClipboard(this.memoFormatSingle(m), '📋 메모 1건 복사됨');
  }
  memoClearStep() {
    if (!this.memoList.length) { this.toast('비울 메모가 없어요'); return; }
    this.memoConfirm = true; this.renderMemoConfirm();
    if (this.h.onMemoSound) this.h.onMemoSound('open');
    clearTimeout(this.memoConfirmT);
    this.memoConfirmT = setTimeout(() => { this.memoConfirm = false; this.renderMemoConfirm(); }, 5000);
  }
  memoClearYes() {
    this.memoList = []; this.memoPersist(); this.memoConfirm = false; clearTimeout(this.memoConfirmT);
    this.renderMemoConfirm(); this.renderMemoList(); this.updateMemoBadge();
    this.toast('메모를 모두 비웠어요');
    if (this.h.onMemoSound) this.h.onMemoSound('close');
  }
}
