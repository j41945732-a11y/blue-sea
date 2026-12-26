import sys, time, math, json
from playwright.sync_api import sync_playwright

# 푸른 바다 · 신규 기능 검증: 달리기 버튼(도보 전용·홀드) + 불편·버그 메모(자동 맥락·분리 저장·복사)
URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8137/"
SHOTS = sys.argv[2] if len(sys.argv) > 2 else "/workspace/blue-sea/shots"
TAG = sys.argv[3] if len(sys.argv) > 3 else "local"
SAVE_KEY = "blue-sea-save-v1"
MEMO_KEY = "blue-sea-memos-v1"

results = []
def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + (" — " + str(detail) if detail != "" else ""))

def overlaps(a, b, pad=0):
    return not (a["right"] + pad <= b["left"] or b["right"] + pad <= a["left"]
                or a["bottom"] + pad <= b["top"] or b["bottom"] + pad <= a["top"])

def box(page, sel):
    return page.evaluate("(s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return {x:r.x, y:r.y, left:r.left, top:r.top, right:r.right, bottom:r.bottom, w:r.width, h:r.height, display:cs.display, vis:cs.visibility}; }", sel)

def per_frame_move(page, n=10):
    return page.evaluate("""async (n) => {
      const bs = window.__blueSea;
      const p0 = { x: bs.state.player.x, z: bs.state.player.z };
      await new Promise(res => { let c = 0; const step = () => { if (++c >= n) res(); else requestAnimationFrame(step); }; requestAnimationFrame(step); });
      const p1 = bs.state.player;
      return Math.hypot(p1.x - p0.x, p1.z - p0.z) / n;
    }""", n)

def wait_walk_resume(page, limit_ms=1500):
    # 달리기 해제 후 걷기 상태·속도로 돌아오기까지 걸린 시간(ms)을 프레임 단위로 측정
    return page.evaluate("""async (limit) => {
      const bs = window.__blueSea;
      const t0 = performance.now();
      await new Promise(res => {
        const step = () => {
          if (!bs.running && !bs.runningNow && Math.abs(bs.walkSpeed - 5.4) < 0.05) return res();
          if (performance.now() - t0 > limit) return res();
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      return { ms: performance.now() - t0, run: bs.running, speed: bs.walkSpeed, on: document.getElementById('btnRun').classList.contains('on') };
    }""", limit_ms)

def wait_until(page, expr, limit_ms=1500):
    # 페이지 안에서 expr 이 참이 될 때까지 프레임 단위로 기다림 (항상 bool 반환)
    return page.evaluate("""async ([expr, limit]) => {
      const t0 = performance.now();
      while (performance.now() - t0 < limit) {
        try { if (Function('return (' + expr + ')')()) return true; } catch (e) {}
        await new Promise(r => requestAnimationFrame(r));
      }
      return false;
    }""", [expr, limit_ms])

def tp_walk_island(page, deg=0, t=0.55, yaw=math.pi):
    page.evaluate("""async ([deg, t, yaw]) => { const m = await import('./js/data.js'); const bs = window.__blueSea;
      const p = m.placeOn(m.ISLANDS[0], deg, t); bs.teleportWalk(p.x, p.z); bs.setCam(yaw, 0.48, 12); }""", [deg, t, yaw])
    page.wait_for_timeout(350)

def disembark_dock(page):
    page.evaluate("""() => { const bs = window.__blueSea; const st = bs.state;
        const pt = { x: 2 + Math.sin(167*Math.PI/180)*(22*1.72), z: -16 - Math.cos(167*Math.PI/180)*(22*1.72) };
        st.boat.x = pt.x; st.boat.z = pt.z; st.boat.heading = Math.PI; bs.setCam(Math.PI); }""")
    page.wait_for_timeout(800)
    page.click("#btnDisembark")
    page.wait_for_timeout(700)

with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"])
    ctx = b.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
    ctx.grant_permissions(["clipboard-read", "clipboard-write"])
    page = ctx.new_page()
    errs, fails, bad_http = [], [], []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
    page.on("requestfailed", lambda r: fails.append(r.url + " :: " + str(r.failure)))
    page.on("response", lambda r: bad_http.append(f"{r.status} {r.url}") if r.status >= 400 else None)

    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(1400)
    check("title shows MADE BY 강석", "MADE BY 강석" in page.inner_text(".title-card .made-by"), page.inner_text(".title-card .made-by" if page.locator(".title-card .made-by").count() else "body"))
    page.evaluate("() => localStorage.clear()")
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(1600)
    page.click("#btnStart")
    page.wait_for_function("() => window.__blueSea.state.started === true", timeout=3000)
    page.wait_for_timeout(700)

    # ── A. 항해 모드: 달리기 버튼 숨김, 메모 버튼 정상 배치 ──────────
    boat_state = page.evaluate("""() => {
      const run = document.getElementById('btnRun'), memo = document.getElementById('memoBtn'), mute = document.getElementById('muteBtn'), mini = document.getElementById('minimapWrap');
      const R = e => { const r = e.getBoundingClientRect(); return {left:r.left, top:r.top, right:r.right, bottom:r.bottom}; };
      return { runHidden: run.classList.contains('hidden'), runW: run.getBoundingClientRect().width,
               memo: R(memo), memoText: memo.innerText, mute: R(mute), mini: R(mini),
               vw: innerWidth, vh: innerHeight, badgeHidden: document.getElementById('memoBadge').classList.contains('hidden') }; }""")
    check("boat mode: 달리기 버튼 숨김", boat_state["runHidden"] and boat_state["runW"] == 0, boat_state["runHidden"])
    mb = boat_state["memo"]
    check("우상단 📝 메모 버튼 표시(음소거 옆·HUD 안 가림)",
          "📝" in boat_state["memoText"] and mb["right"] <= boat_state["vw"] and mb["top"] > 138 and not overlaps(mb, boat_state["mute"], 2) and not overlaps(mb, boat_state["mini"]),
          mb)
    check("메모 배지 초기 숨김(0건)", boat_state["badgeHidden"])

    # 항해 회귀 스크린샷 (sailing-day-v2)
    st0 = page.evaluate("() => ({...window.__blueSea.state.boat})")
    page.keyboard.down("w"); page.wait_for_timeout(2400)
    page.screenshot(path=f"{SHOTS}/sailing-day-v2.png")
    st1 = page.evaluate("() => ({...window.__blueSea.state.boat, sp: window.__blueSea.boatSpeed})")
    page.keyboard.up("w")
    moved = math.hypot(st1["x"] - st0["x"], st1["z"] - st0["z"])
    wake_active = page.evaluate("() => window.__blueSea.world.wake.items.filter(i=>i.active).length")
    check("항해 회귀: W 항해·항적 정상", moved > 1.2 and st1["sp"] > 2 and wake_active > 0, f"moved={moved:.1f} sp={st1['sp']:.1f} wake={wake_active}")
    page.wait_for_timeout(500)

    # ── B. 도보 모드: 달리기 버튼 표시·배치·스타일 ───────────────────
    disembark_dock(page)
    check("부두 하선 → 도보 모드", page.evaluate("() => window.__blueSea.state.mode") == "walk")
    wb = page.evaluate("""() => {
      const ids = ['btnRun','btnFish','btnDisembark','btnCamp','joystick'];
      const o = {};
      for (const id of ids) { const e = document.getElementById(id); const r = e.getBoundingClientRect(); o[id] = {left:r.left, top:r.top, right:r.right, bottom:r.bottom, w:r.width, h:r.height, hidden:e.classList.contains('hidden')}; }
      const run = document.getElementById('btnRun'); const cs = getComputedStyle(run);
      o.runText = run.innerText.trim(); o.touch = cs.touchAction; o.userSelect = cs.userSelect;
      o.borderW = parseFloat(cs.borderTopWidth); o.bg = cs.backgroundImage; o.vw = innerWidth; o.vh = innerHeight;
      return o; }""")
    check("도보 모드: 달리기 버튼 표시 + 문구", (not wb["btnRun"]["hidden"]) and "달리기" in wb["runText"] and wb["btnRun"]["w"] > 40, wb["runText"])
    check("달리기 버튼이 화면 안·다른 버튼/조이스틱과 안 겹침",
          wb["btnRun"]["left"] >= 0 and wb["btnRun"]["right"] <= wb["vw"] and wb["btnRun"]["bottom"] <= wb["vh"]
          and not overlaps(wb["btnRun"], wb["btnFish"], 2) and not overlaps(wb["btnRun"], wb["btnDisembark"], 2)
          and not overlaps(wb["btnRun"], wb["btnCamp"], 2) and not overlaps(wb["btnRun"], wb["joystick"], 2),
          {k: [round(wb[k]["left"]), round(wb[k]["top"]), round(wb[k]["w"]), round(wb[k]["h"])] for k in ["btnRun", "btnFish", "btnDisembark", "btnCamp"]})
    check("달리기 버튼 크림 톤 + 얇은 갈색 테두리", wb["bg"] != "none" and 1 <= wb["borderW"] <= 3 and wb["borderW"] <= 2.5, f"border={wb['borderW']}px")
    check("달리기 버튼 더블탭 확대 방지(touch-action/user-select)", wb["touch"] in ("none", "manipulation") and wb["userSelect"] == "none", f"{wb['touch']} / {wb['userSelect']}")

    # ── C. 걷기 vs 달리기(Shift 홀드) 속도·애니메이션·복귀 ────────────
    tp_walk_island(page)
    page.keyboard.down("w"); page.wait_for_timeout(350)
    speed_walk = page.evaluate("() => window.__blueSea.walkSpeed")
    move_walk = per_frame_move(page, 12)
    rot_walk = page.evaluate("() => window.__blueSea.explorer.group.rotation.x")
    page.keyboard.up("w"); page.wait_for_timeout(250)
    check("걷기 기본 속도(WALK_SPEED=5.4)", abs(speed_walk - 5.4) < 0.2 and move_walk > 0.1, f"speed={speed_walk:.2f} perFrame={move_walk:.3f}")

    tp_walk_island(page)
    page.keyboard.down("w"); page.wait_for_timeout(300)
    page.keyboard.down("Shift")
    run_on = wait_until(page, "window.__blueSea.running === true")
    page.wait_for_timeout(250)
    run_flag = page.evaluate("() => ({run: window.__blueSea.running, now: window.__blueSea.runningNow, on: document.getElementById('btnRun').classList.contains('on'), pressed: document.getElementById('btnRun').getAttribute('aria-pressed')})")
    speed_run = page.evaluate("() => window.__blueSea.walkSpeed")
    move_run = per_frame_move(page, 12)
    rot_run = page.evaluate("() => window.__blueSea.explorer.group.rotation.x")
    ratio_speed = speed_run / speed_walk
    ratio_move = move_run / move_walk
    check("Shift 홀드: 달리기 상태·버튼 하이라이트", run_on and run_flag["run"] and run_flag["now"] and run_flag["on"] and run_flag["pressed"] == "true", run_flag)
    check("달리기 속도 뚜렷하게 증가(1.75배)", abs(ratio_speed - 1.75) < 0.03 and ratio_move > 1.25, f"speed x{ratio_speed:.2f} move/frame x{ratio_move:.2f} ({speed_walk:.2f}→{speed_run:.2f})")
    check("달리기 자세 피드백(앞으로 기울기)", rot_run < -0.08 and abs(rot_walk) < 0.01, f"walk={rot_walk:.3f} run={rot_run:.3f}")
    page.keyboard.up("Shift")
    rel = wait_walk_resume(page, 1500)
    speed_back = rel["speed"]
    move_back = per_frame_move(page, 10)
    check("Shift 떼면 0.4초 이내 걷기 복귀", (not rel["run"]) and (not rel["on"]) and abs(speed_back - speed_walk) < 0.1 and rel["ms"] <= 400 and move_back / move_walk < 1.35,
          f"복귀 {rel['ms']:.0f}ms speed={speed_back:.2f} move/frame x{move_back/move_walk:.2f}")
    page.keyboard.up("w"); page.wait_for_timeout(250)

    # ── D. 달리기 버튼 포인터 홀드 (누르는 동안만) ────────────────────
    tp_walk_island(page)
    rb = box(page, "#btnRun")
    cx, cy = rb["x"] + rb["w"] / 2, rb["y"] + rb["h"] / 2
    page.keyboard.down("w"); page.wait_for_timeout(300)
    page.mouse.move(cx, cy); page.mouse.down()
    hold_on = wait_until(page, "window.__blueSea.running === true")
    page.wait_for_timeout(460)
    hold = page.evaluate("""() => ({run: window.__blueSea.running, now: window.__blueSea.runningNow, on: document.getElementById('btnRun').classList.contains('on'),
        dust: window.__blueSea.world.dust.items.filter(i => i.active).length, speed: window.__blueSea.walkSpeed})""")
    page.screenshot(path=f"{SHOTS}/walk-run-button.png")
    move_hold = per_frame_move(page, 10)
    check("달리기 버튼 홀드 중 달리기 + 먼지 피드백",
          hold_on and hold["run"] and hold["now"] and hold["on"] and hold["dust"] > 0 and abs(hold["speed"] - speed_run) < 0.1 and move_hold / move_walk > 1.25,
          f"dust={hold['dust']} speed={hold['speed']:.2f} move/frame x{move_hold/move_walk:.2f}")
    page.mouse.up()
    up = wait_walk_resume(page, 1500)
    move_up = per_frame_move(page, 8)
    check("달리기 버튼 떼면 즉시 걷기 복귀(0.4초 이내)", (not up["run"]) and (not up["on"]) and abs(up["speed"] - speed_walk) < 0.1 and up["ms"] <= 400 and move_up / move_walk < 1.35,
          f"복귀 {up['ms']:.0f}ms speed={up['speed']:.2f} move/frame x{move_up/move_walk:.2f}")
    # pointerleave
    page.mouse.move(cx, cy); page.mouse.down()
    held = wait_until(page, "window.__blueSea.running === true")
    page.mouse.move(cx - 260, cy - 200, steps=4)
    left = wait_walk_resume(page, 1500)
    left["held"] = page.evaluate("() => window.__blueSea.ui.runHeld")
    check("버튼 밖으로 포인터 이탈(pointerleave) → 즉시 해제", held and (not left["run"]) and (not left["held"]) and (not left["on"]) and left["ms"] <= 400, f"held={held} → {left}")
    page.mouse.up()
    # pointercancel
    page.evaluate("""() => { const el = document.getElementById('btnRun'); el.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, cancelable:true, pointerId: 77})); }""")
    c0 = wait_until(page, "window.__blueSea.running === true")
    page.evaluate("""() => { const el = document.getElementById('btnRun'); el.dispatchEvent(new PointerEvent('pointercancel', {bubbles:true, cancelable:true, pointerId: 77})); }""")
    c1 = wait_walk_resume(page, 1500)
    c1["held"] = page.evaluate("() => window.__blueSea.ui.runHeld")
    check("pointercancel → 즉시 해제", c0 and (not c1["run"]) and (not c1["held"]) and c1["ms"] <= 400, f"{c0} → {c1}")
    page.keyboard.up("w"); page.wait_for_timeout(200)

    # ── E. 항해로 복귀 → 달리기 버튼 숨김 ────────────────────────────
    page.evaluate("() => { const s = window.__blueSea.state; window.__blueSea.teleportWalk(s.anchor.x, s.anchor.z); }")
    page.wait_for_timeout(500)
    page.click("#btnDisembark"); page.wait_for_timeout(500)
    boat_again = page.evaluate("() => ({mode: window.__blueSea.state.mode, run: window.__blueSea.running, hidden: document.getElementById('btnRun').classList.contains('hidden')})")
    check("탑승 후 항해 모드: 달리기 버튼 다시 숨김", boat_again["mode"] == "boat" and (not boat_again["run"]) and boat_again["hidden"], boat_again)

    # ── F. 불편·버그 메모: 열기·자동 맥락·저장 ────────────────────────
    disembark_dock(page)
    tp_walk_island(page, deg=30, t=0.5)
    page.evaluate("() => window.__blueSea.setTime(9.5, 3)")
    page.wait_for_timeout(400)
    pre = page.evaluate("() => ({p: {...window.__blueSea.state.player}, day: window.__blueSea.state.day, tm: window.__blueSea.state.timeMin})")
    page.click("#memoBtn"); page.wait_for_timeout(350)
    mo = page.evaluate("""() => {
      const modal = document.getElementById('memoModal'); const sheet = modal.querySelector('.memo-sheet').getBoundingClientRect();
      return { open: window.__blueSea.ui.memoOpen, hidden: modal.classList.contains('hidden'),
        ctx: document.getElementById('memoCtx').innerText, title: modal.querySelector('.sheet-title').innerText,
        foot: modal.querySelector('.sheet-foot').innerText, sheet: {left:sheet.left, top:sheet.top, right:sheet.right, bottom:sheet.bottom},
        vw: innerWidth, vh: innerHeight, count: document.getElementById('memoCount').innerText }; }""")
    ctx_text = mo["ctx"]
    coord_ok = page.evaluate("""() => { const el = document.getElementById('memoCtx'); const st = window.__blueSea.memo.context(); return el.innerText.includes('(' + st.x + ', ' + st.z + ')'); }""")
    check("📝 탭 → 메모 모달 열림(화면 안·MADE BY 강석)", mo["open"] and (not mo["hidden"]) and mo["sheet"]["left"] >= 0 and mo["sheet"]["right"] <= mo["vw"] and mo["sheet"]["bottom"] <= mo["vh"] + 1 and "MADE BY 강석" in mo["foot"] and "불편·버그 메모" in mo["title"], mo["title"])
    check("자동 맥락: 날짜·시간 / 상태 / 가장 가까운 섬 / 좌표 / 뷰포트",
          ("DAY 3" in ctx_text) and ("09:3" in ctx_text) and ("도보" in ctx_text) and ("등대 본섬" in ctx_text) and coord_ok and ("1280×720" in ctx_text) and ("@1x" in ctx_text),
          ctx_text.replace("\n", " | "))

    # 모달 중 게임 일시정지 + 입력 차단(타이핑이 게임 키로 새지 않음)
    t0 = page.evaluate("() => window.__blueSea.state.timeMin")
    page.wait_for_timeout(650)
    t1 = page.evaluate("() => window.__blueSea.state.timeMin")
    check("메모 열면 게임 시간 거의 정지", abs(t1 - t0) < 0.4, f"dt={t1 - t0:.3f}min")
    page.click("#memoText")
    page.keyboard.type("wasd e ")
    page.wait_for_timeout(250)
    typed = page.evaluate("() => ({v: document.getElementById('memoText').value, p: {...window.__blueSea.state.player}, log: window.__blueSea.state.inv.log})")
    check("메모 입력 중 WASD·Space·E 가 게임으로 새지 않음",
          typed["v"] == "wasd e " and abs(typed["p"]["x"] - pre["p"]["x"]) < 0.01 and abs(typed["p"]["z"] - pre["p"]["z"]) < 0.01,
          f"value={typed['v']!r}")

    # 빈 메모 저장 거부
    page.fill("#memoText", "")
    page.click("#memoSave"); page.wait_for_timeout(200)
    empty_save = page.evaluate("() => ({hint: document.getElementById('memoHint').innerText, n: document.querySelectorAll('.memo-item').length, ls: localStorage.getItem('blue-sea-memos-v1')})")
    check("빈 메모 저장 거부 + 안내", "적어 주세요" in empty_save["hint"] and empty_save["n"] == 0 and empty_save["ls"] is None, empty_save)

    memo1 = "달리기 버튼 누르면 발밑에 먼지가 잘 보여요. 경사진 곳에서 살짝 미끄러지는 느낌도 있어요."
    page.fill("#memoText", memo1)
    page.click("#memoSave"); page.wait_for_timeout(300)
    saved = page.evaluate("""() => ({ list: JSON.parse(localStorage.getItem('blue-sea-memos-v1') || '[]'), items: document.querySelectorAll('.memo-item').length,
      text: document.querySelector('.memo-item .memo-text')?.innerText || '', meta: document.querySelector('.memo-item .memo-meta')?.innerText || '',
      status: document.querySelector('.memo-item .memo-status')?.innerText || '',
      count: document.getElementById('memoCount').innerText, badge: document.getElementById('memoBadge').innerText, badgeHidden: document.getElementById('memoBadge').classList.contains('hidden'),
      toast: document.getElementById('toasts').innerText, save: localStorage.getItem('blue-sea-save-v1') })""")
    m1 = saved["list"][0] if saved["list"] else {}
    p_after = page.evaluate("() => ({...window.__blueSea.state.player})")
    check("메모 저장: 목록·배지·토스트 반영", len(saved["list"]) == 1 and saved["items"] == 1 and saved["text"] == memo1 and saved["count"] == "1건" and saved["badge"] == "1" and (not saved["badgeHidden"]) and "저장됨" in saved["toast"],
          f"count={saved['count']} badge={saved['badge']}")
    check("저장된 메모에 자동 맥락 필드 기록(날짜·시간/상태/섬/좌표/화면)",
          m1.get("t") == memo1 and m1.get("status") == "도보" and m1.get("island") == "등대 본섬" and "등대 본섬" in m1.get("place", "")
          and m1.get("gt", "").startswith("DAY 3 · 09:3") and abs(m1.get("x", 99) - p_after["x"]) < 0.15 and abs(m1.get("z", 99) - p_after["z"]) < 0.15
          and m1.get("vw") == 1280 and m1.get("vh") == 720 and m1.get("dpr") == 1 and isinstance(m1.get("ts"), int),
          {k: m1.get(k) for k in ["gt", "status", "island", "place", "x", "z", "vw", "vh", "dpr"]})
    check("목록 메타에 자동 맥락 표시", ("DAY 3" in saved["meta"]) and ("등대 본섬" in saved["meta"]) and ("1280×720" in saved["meta"]) and saved["status"] == "도보", saved["status"] + " · " + saved["meta"])
    check("게임 세이브와 분리: 세이브 키에 메모 없음·키 상이", MEMO_KEY != SAVE_KEY and (memo1 not in (saved["save"] or "")) and ("memos" not in json.loads(saved["save"] or "{}")), [SAVE_KEY, MEMO_KEY])

    # 닫기 → 게임 재개 (일시정지 중 시간 흐름과 비교)
    t_p0 = page.evaluate("() => window.__blueSea.state.timeMin")
    page.wait_for_timeout(650)
    t_p1 = page.evaluate("() => window.__blueSea.state.timeMin")
    pause_dt = t_p1 - t_p0
    page.click("#memoClose"); page.wait_for_timeout(250)
    closed = page.evaluate("() => ({open: window.__blueSea.ui.memoOpen, hidden: document.getElementById('memoModal').classList.contains('hidden')})")
    t2 = page.evaluate("() => window.__blueSea.state.timeMin")
    page.wait_for_timeout(700)
    t3 = page.evaluate("() => window.__blueSea.state.timeMin")
    check("닫기 → 모달 닫힘·게임 재개", (not closed["open"]) and closed["hidden"] and (t3 - t2) > max(0.25, pause_dt * 3),
          f"일시정지 {pause_dt:.3f}min → 재개 {t3 - t2:.2f}min")

    # 두 번째 메모 (다른 날·시간)
    page.evaluate("() => window.__blueSea.setTime(21.5, 4)")
    page.wait_for_timeout(350)
    page.click("#memoBtn"); page.wait_for_timeout(300)
    page.fill("#memoText", "밤에 등대 불빛이 예뻐요")
    page.click("#memoSave"); page.wait_for_timeout(300)
    two = page.evaluate("""() => ({ n: document.querySelectorAll('.memo-item').length, ctx: document.getElementById('memoCtx').innerText,
      list: JSON.parse(localStorage.getItem('blue-sea-memos-v1') || '[]') })""")
    check("두 번째 메모 누적(DAY 4 · 21:30 맥락)", two["n"] == 2 and len(two["list"]) == 2 and two["list"][0]["gt"].startswith("DAY 4 · 21:3") and "DAY 4 · 21:3" in two["ctx"] and two["list"][0]["status"] == "도보",
          [m.get("gt") for m in two["list"]])
    # 스크린샷 (토스트가 사라진 뒤, 자동 맥락이 담긴 메모 2건이 보이는 모달)
    page.wait_for_timeout(3000)
    page.screenshot(path=f"{SHOTS}/memo-modal.png")

    # ── G. 복사: 전체/개별, Clipboard API 경로, textarea fallback ──────
    page.click("#memoCopyAll"); page.wait_for_timeout(350)
    cp_all = page.evaluate("""async () => ({ toast: document.getElementById('toasts').innerText, clip: await navigator.clipboard.readText().catch(e => 'ERR ' + e),
      boxHidden: document.getElementById('memoCopyBox').classList.contains('hidden') })""")
    clip = cp_all["clip"]
    check("전체 복사: 2건 헤더·본문·자동 맥락·토스트",
          ("복사됨" in cp_all["toast"]) and "[푸른 바다 불편·버그 메모 2건]" in clip and memo1 in clip and "밤에 등대 불빛이 예뻐요" in clip
          and "DAY 3" in clip and "DAY 4" in clip and "등대 본섬" in clip and "1280×720" in clip and cp_all["boxHidden"],
          cp_all["toast"])
    page.wait_for_timeout(300)
    page.click(".memo-item .memo-copy-one"); page.wait_for_timeout(350)
    cp_one = page.evaluate("""async () => ({ toast: document.getElementById('toasts').innerText, clip: await navigator.clipboard.readText().catch(e => 'ERR ' + e) })""")
    check("개별 복사: 최신 1건만 + 토스트",
          ("복사됨" in cp_one["toast"]) and "[푸른 바다 불편·버그 메모]" in cp_one["clip"] and "밤에 등대 불빛이 예뻐요" in cp_one["clip"] and memo1 not in cp_one["clip"],
          cp_one["toast"])
    page.wait_for_timeout(2800)

    # Clipboard API 경로 (execCommand 실패 가정 → navigator.clipboard.writeText 사용)
    page.evaluate("""() => {
      window.__origExec = document.execCommand.bind(document);
      document.execCommand = () => false;
      window.__copied = null;
      window.__origWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
      Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: (t) => { window.__copied = t; return Promise.resolve(); } });
    }""")
    page.click("#memoCopyAll"); page.wait_for_timeout(350)
    path_api = page.evaluate("() => ({ copied: window.__copied, toast: document.getElementById('toasts').innerText, boxHidden: document.getElementById('memoCopyBox').classList.contains('hidden') })")
    check("Clipboard API 경로(navigator.clipboard.writeText)", path_api["copied"] and "2건]" in path_api["copied"] and memo1 in path_api["copied"] and "복사됨" in path_api["toast"] and path_api["boxHidden"], path_api["toast"])
    page.wait_for_timeout(2800)

    # textarea fallback (execCommand·Clipboard API 모두 실패)
    page.evaluate("""() => {
      Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: () => Promise.reject(new Error('denied')) });
    }""")
    page.click("#memoCopyAll"); page.wait_for_timeout(400)
    fb = page.evaluate("""() => { const b = document.getElementById('memoCopyBox'); const r = b.getBoundingClientRect();
      return { hidden: b.classList.contains('hidden'), value: b.value, toast: document.getElementById('toasts').innerText,
               inView: r.top >= 0 && r.bottom <= innerHeight + 1, sel: b.selectionEnd - b.selectionStart, len: b.value.length }; }""")
    check("복사 둘 다 실패 → textarea fallback 표시·선택·안내",
          (not fb["hidden"]) and memo1 in fb["value"] and fb["sel"] == fb["len"] and fb["len"] > 0 and "길게 눌러" in fb["toast"],
          f"hidden={fb['hidden']} sel={fb['sel']}/{fb['len']} toast={fb['toast']}")
    page.evaluate("""() => { document.execCommand = window.__origExec; Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: window.__origWrite }); }""")
    page.wait_for_timeout(200)

    # ── H. 새로고침 유지 + 세이브와 분리 ─────────────────────────────
    page.click("#memoClose"); page.wait_for_timeout(250)
    before = page.evaluate("() => JSON.parse(localStorage.getItem('blue-sea-memos-v1') || '[]')")
    page.reload(wait_until="networkidle"); page.wait_for_timeout(1500)
    after_reload = page.evaluate("""() => ({ memos: JSON.parse(localStorage.getItem('blue-sea-memos-v1') || '[]'), badge: document.getElementById('memoBadge').innerText,
      badgeHidden: document.getElementById('memoBadge').classList.contains('hidden'), cont: !document.getElementById('btnContinue').classList.contains('hidden') })""")
    check("새로고침 후 메모 유지 + 배지 2", len(after_reload["memos"]) == 2 and after_reload["badge"] == "2" and (not after_reload["badgeHidden"]) and after_reload["cont"],
          f"badge={after_reload['badge']}")
    page.click("#btnContinue"); page.wait_for_timeout(700)
    page.click("#memoBtn"); page.wait_for_timeout(350)
    after_open = page.evaluate("""() => ({ items: document.querySelectorAll('.memo-item').length,
      texts: Array.from(document.querySelectorAll('.memo-item .memo-text')).map(e => e.innerText), boxHidden: document.getElementById('memoCopyBox').classList.contains('hidden') })""")
    check("이어서 항해 → 메모 목록 그대로 복원", after_open["items"] == 2 and set(after_open["texts"]) == {memo1, "밤에 등대 불빛이 예뻐요"} and after_open["boxHidden"], after_open["items"])
    page.click("#memoClose"); page.wait_for_timeout(200)

    # 게임 세이브 삭제 후에도 메모 유지 (beforeunload 자동 저장과 무관하게 직후 상태 확인 + 새로고침 후 재확인)
    page.evaluate("() => localStorage.removeItem('blue-sea-save-v1')")
    imm = page.evaluate("() => ({ save: localStorage.getItem('blue-sea-save-v1'), memos: JSON.parse(localStorage.getItem('blue-sea-memos-v1') || '[]').length })")
    page.reload(wait_until="networkidle"); page.wait_for_timeout(1500)
    no_save = page.evaluate("""() => ({ memos: JSON.parse(localStorage.getItem('blue-sea-memos-v1') || '[]').length,
      badge: document.getElementById('memoBadge').innerText })""")
    check("게임 세이브 삭제 직후·새로고침 후에도 메모 2건 유지", imm["save"] is None and imm["memos"] == 2 and no_save["memos"] == 2 and no_save["badge"] == "2", [imm, no_save])
    # 새 게임 시작(세이브 초기화·갱신) 후에도 메모 유지
    page.click("#btnStart"); page.wait_for_timeout(700)
    page.click("#memoBtn"); page.wait_for_timeout(350)
    newgame = page.evaluate("""() => ({ items: document.querySelectorAll('.memo-item').length, day: window.__blueSea.state.day, mode: window.__blueSea.state.mode,
      texts: Array.from(document.querySelectorAll('.memo-item .memo-text')).map(e => e.innerText) })""")
    check("새 게임 시작(세이브 초기화) 후에도 메모 유지", newgame["items"] == 2 and newgame["day"] == 1 and newgame["mode"] == "boat" and set(newgame["texts"]) == {memo1, "밤에 등대 불빛이 예뻐요"}, f"day={newgame['day']} items={newgame['items']}")

    # ── I. 개별 삭제 / 전체 비우기 ───────────────────────────────────
    page.click(".memo-item .memo-del"); page.wait_for_timeout(250)
    del1 = page.evaluate("""() => ({ n: document.querySelectorAll('.memo-item').length, ls: JSON.parse(localStorage.getItem('blue-sea-memos-v1') || '[]'), count: document.getElementById('memoCount').innerText, badge: document.getElementById('memoBadge').innerText })""")
    check("개별 삭제: 1건 남음", del1["n"] == 1 and len(del1["ls"]) == 1 and del1["ls"][0]["t"] == memo1 and del1["count"] == "1건" and del1["badge"] == "1", [m["t"][:12] for m in del1["ls"]])
    page.click("#memoClear"); page.wait_for_timeout(200)
    conf = page.evaluate("() => ({ vis: !document.getElementById('memoConfirm').classList.contains('hidden'), n: document.querySelectorAll('.memo-item').length })")
    page.click("#memoClearNo"); page.wait_for_timeout(200)
    conf_no = page.evaluate("() => ({ vis: !document.getElementById('memoConfirm').classList.contains('hidden'), n: document.querySelectorAll('.memo-item').length })")
    check("비우기 확인 단계(취소 시 유지)", conf["vis"] and conf_no["n"] == 1 and (not conf_no["vis"]), f"{conf} → {conf_no}")
    page.click("#memoClear"); page.wait_for_timeout(150)
    page.click("#memoClearYes"); page.wait_for_timeout(300)
    cleared = page.evaluate("""() => ({ n: document.querySelectorAll('.memo-item').length, ls: JSON.parse(localStorage.getItem('blue-sea-memos-v1') || '[]'),
      empty: !!document.querySelector('.memo-empty'), count: document.getElementById('memoCount').innerText,
      badgeHidden: document.getElementById('memoBadge').classList.contains('hidden'), copyDisabled: document.getElementById('memoCopyAll').disabled,
      clearDisabled: document.getElementById('memoClear').disabled, toast: document.getElementById('toasts').innerText })""")
    check("전체 비우기: 목록·저장소 0건·배지 숨김·버튼 비활성", cleared["n"] == 0 and len(cleared["ls"]) == 0 and cleared["empty"] and cleared["count"] == "0건" and cleared["badgeHidden"] and cleared["copyDisabled"] and cleared["clearDisabled"], cleared["count"])
    page.click("#memoClose"); page.wait_for_timeout(250)
    check("메모 모달 닫힘", page.evaluate("() => document.getElementById('memoModal').classList.contains('hidden') && !window.__blueSea.ui.memoOpen"))

    # ── J. 데스크톱 콘솔/네트워크 0건 ────────────────────────────────
    check("console errors 0", len(errs) == 0, errs[:5])
    check("page/request failures 0", len(fails) == 0, fails[:5])
    check("HTTP >=400 count 0", len(bad_http) == 0, bad_http[:5])
    ctx.close()

    # ── K. 모바일 가로(844×390) 터치: 배치·모달·회전 안내 유지 ────────
    m = b.new_context(viewport={"width": 844, "height": 390}, device_scale_factor=2, is_mobile=True, has_touch=True,
                      user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")
    mp = m.new_page(); merr = []; mfails = []
    mp.on("console", lambda x: merr.append(x.text) if x.type == "error" else None)
    mp.on("pageerror", lambda e: merr.append("pageerror:" + str(e)))
    mp.on("requestfailed", lambda r: mfails.append(r.url))
    mp.goto(URL, wait_until="networkidle"); mp.wait_for_timeout(1400)
    mp.evaluate("() => localStorage.clear()")
    mp.reload(wait_until="networkidle"); mp.wait_for_timeout(1500)
    mp.tap("#btnStart"); mp.wait_for_timeout(700)
    mob0 = mp.evaluate("""() => ({ rot: getComputedStyle(document.getElementById('rotateOverlay')).display, memo: document.getElementById('memoBtn').getBoundingClientRect().toJSON(), vw: innerWidth, vh: innerHeight,
      runHidden: document.getElementById('btnRun').classList.contains('hidden') })""")
    check("모바일 가로: 회전 안내 숨김·📝 버튼 화면 안·항해 중 달리기 숨김",
          mob0["rot"] == "none" and mob0["memo"]["right"] <= mob0["vw"] and mob0["memo"]["bottom"] <= mob0["vh"] and mob0["memo"]["left"] >= 0 and mob0["runHidden"], mob0["memo"])
    mp.evaluate("""() => { const bs = window.__blueSea; const st = bs.state;
        const pt = { x: 2 + Math.sin(167*Math.PI/180)*(22*1.72), z: -16 - Math.cos(167*Math.PI/180)*(22*1.72) };
        st.boat.x = pt.x; st.boat.z = pt.z; st.boat.heading = Math.PI; bs.setCam(Math.PI); }""")
    mp.wait_for_timeout(800)
    mp.tap("#btnDisembark"); mp.wait_for_timeout(700)
    mob1 = mp.evaluate("""() => { const ids = ['btnRun','btnFish','btnDisembark','btnCamp']; const o = {};
      for (const id of ids) { const e = document.getElementById(id); const r = e.getBoundingClientRect(); o[id] = {left:r.left, top:r.top, right:r.right, bottom:r.bottom, w:r.width, h:r.height, hidden:e.classList.contains('hidden')}; }
      o.vw = innerWidth; o.vh = innerHeight; return o; }""")
    run_in = mob1["btnRun"]["left"] >= 0 and mob1["btnRun"]["right"] <= mob1["vw"] and mob1["btnRun"]["top"] >= 0 and mob1["btnRun"]["bottom"] <= mob1["vh"]
    no_ov = not overlaps(mob1["btnRun"], mob1["btnFish"], 1) and not overlaps(mob1["btnRun"], mob1["btnDisembark"], 1) and not overlaps(mob1["btnRun"], mob1["btnCamp"], 1)
    check("모바일 도보: 달리기 버튼 화면 안·겹침 없음", (not mob1["btnRun"]["hidden"]) and run_in and no_ov, {k: [round(mob1[k]["left"]), round(mob1[k]["top"]), round(mob1[k]["w"])] for k in ["btnRun", "btnFish", "btnCamp"]})
    # 터치 홀드로 달리기
    mbx = mp.locator("#btnRun").bounding_box()
    mcx, mcy = mbx["x"] + mbx["width"] / 2, mbx["y"] + mbx["height"] / 2
    mp.evaluate("""() => { const bs = window.__blueSea; bs.teleportWalk(bs.state.player.x, bs.state.player.z); }""")
    mp.wait_for_timeout(200)
    mp.touchscreen.tap(mcx, mcy)  # tap → pointerdown+up 즉시 해제 확인용
    mp.wait_for_timeout(150)
    after_tap = mp.evaluate("() => ({run: window.__blueSea.running, held: window.__blueSea.ui.runHeld})")
    check("모바일 터치 탭(짧게)은 달리기 유지 안 함", (not after_tap["run"]) and (not after_tap["held"]), after_tap)
    mp.tap("#memoBtn"); mp.wait_for_timeout(400)
    mobm = mp.evaluate("""() => { const modal = document.getElementById('memoModal'); const s = modal.querySelector('.memo-sheet').getBoundingClientRect();
      const ta = document.getElementById('memoText').getBoundingClientRect(); const sv = document.getElementById('memoSave').getBoundingClientRect();
      return { open: window.__blueSea.ui.memoOpen, sheet: {left:s.left, top:s.top, right:s.right, bottom:s.bottom}, taTop: ta.top, svBottom: sv.bottom, vw: innerWidth, vh: innerHeight,
        ctx: document.getElementById('memoCtx').innerText, foot: modal.querySelector('.sheet-foot').innerText }; }""")
    check("모바일 가로: 📝 모달이 화면 안에 들어옴 + 맥락 표시",
          mobm["open"] and mobm["sheet"]["left"] >= 0 and mobm["sheet"]["right"] <= mobm["vw"] and mobm["sheet"]["top"] >= 0 and mobm["sheet"]["bottom"] <= mobm["vh"] + 1
          and "DAY 1" in mobm["ctx"] and "도보" in mobm["ctx"] and "844×390" in mobm["ctx"] and "MADE BY 강석" in mobm["foot"],
          f"sheet={mobm['sheet']} ctx={mobm['ctx'].replace(chr(10), ' | ')}")
    mp.tap("#memoClose"); mp.wait_for_timeout(250)
    check("모바일 가로: 모달 닫힘", mp.evaluate("() => document.getElementById('memoModal').classList.contains('hidden')"))
    check("mobile console errors 0", len(merr) == 0, merr[:3])
    check("mobile request failures 0", len(mfails) == 0, mfails[:3])
    m.close()
    b.close()

npass = sum(1 for r in results if r[1]); nfail = len(results) - npass
print(f"\n==== FEATURES SUMMARY ({TAG}) ====")
print(f"PASS {npass} / {len(results)}  FAIL {nfail}")
for name, ok, d in results:
    if not ok: print("  FAILED:", name, "—", d)
