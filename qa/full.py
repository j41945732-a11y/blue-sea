import sys, time, json, math
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8137/"
SHOTS = sys.argv[2] if len(sys.argv) > 2 else "/workspace/blue-sea/shots"
TAG = sys.argv[3] if len(sys.argv) > 3 else "local"

results = []
def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + (" — " + str(detail) if detail != "" else ""))

def attach(page, errs, fails, bad_http):
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
    page.on("requestfailed", lambda r: fails.append(r.url + " :: " + str(r.failure)))
    page.on("response", lambda r: bad_http.append(f"{r.status} {r.url}") if r.status >= 400 else None)

with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"])
    ctx = b.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
    page = ctx.new_page()
    errs, fails, bad_http = [], [], []
    attach(page, errs, fails, bad_http)

    # 1) 타이틀
    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(2500)
    info = page.evaluate("""() => { const c = document.getElementById('scene'); const gl = c.getContext('webgl2') || c.getContext('webgl'); return {w:c.width,h:c.height,gl:!!gl,title:document.title, tsVisible: !document.getElementById('titleScreen').classList.contains('hidden')}; }""")
    check("title screen loaded + WebGL", info["title"].startswith("푸른 바다") and info["gl"] and info["tsVisible"], info)
    page.screenshot(path=f"{SHOTS}/title-or-home.png")

    # 2) 항해 시작 (실제 마우스 클릭 + 처리 지연 측정)
    t0 = time.time()
    page.click("#btnStart")
    page.wait_for_function("() => window.__blueSea.state.started === true", timeout=3000)
    dt_click = time.time() - t0
    page.wait_for_timeout(1200)
    check("start click works (Playwright roundtrip)", dt_click < 1.0, f"{dt_click*1000:.0f}ms incl. automation")
    # 처리 지연(핸들러~상태 반영) 측정
    lat = page.evaluate("""() => { window.__blueSea.state.started = false; const t0 = performance.now(); document.getElementById('btnStart').dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, cancelable:true})); return performance.now() - t0; }""")
    check("start handler latency < 400ms", lat < 400, f"{lat:.1f}ms")
    page.wait_for_timeout(300)
    check("HUD visible after start", page.evaluate("() => getComputedStyle(document.getElementById('hud')).opacity") == "1" or page.evaluate("() => document.body.classList.contains('playing')"))

    # 3) 키보드 항해
    st0 = page.evaluate("() => ({...window.__blueSea.state.boat})")
    page.keyboard.down("w")
    page.wait_for_timeout(2600)
    st1 = page.evaluate("() => ({...window.__blueSea.state.boat, sp: window.__blueSea.boatSpeed})")
    page.screenshot(path=f"{SHOTS}/sailing-day.png")
    page.keyboard.up("w")
    moved = math.hypot(st1["x"] - st0["x"], st1["z"] - st0["z"])
    check("keyboard W sails forward", moved > 1.5 and st1["sp"] > 3, f"moved={moved:.1f} speed={st1['sp']:.1f}")
    wake_active = page.evaluate("() => window.__blueSea.world.wake.items.filter(i=>i.active).length")
    check("wake particles emitted", wake_active > 0, f"active={wake_active}")
    page.wait_for_timeout(1600)

    # 4) 조이스틱 드래그
    st0 = page.evaluate("() => ({...window.__blueSea.state.boat})")
    box = page.locator("#joystick").bounding_box()
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(cx, cy); page.mouse.down(); page.mouse.move(cx + 40, cy - 30, steps=4)
    page.wait_for_timeout(2600)
    dragging_during = page.evaluate("() => window.__blueSea.ui.joy.active")
    page.mouse.up()
    st1 = page.evaluate("() => ({...window.__blueSea.state.boat, sp: window.__blueSea.boatSpeed})")
    moved = math.hypot(st1["x"] - st0["x"], st1["z"] - st0["z"])
    check("joystick drag sails boat", dragging_during and moved > 1.2, f"active={dragging_during} moved={moved:.1f}")
    page.wait_for_timeout(800)

    # 5) 카메라 드래그
    yaw0 = page.evaluate("() => window.__blueSea.camYaw")
    page.mouse.move(980, 300); page.mouse.down(); page.mouse.move(1120, 250, steps=5); page.mouse.up()
    page.wait_for_timeout(200)
    yaw1 = page.evaluate("() => window.__blueSea.camYaw")
    check("camera drag rotates view", abs(yaw1 - yaw0) > 0.2, f"dyaw={yaw1-yaw0:.2f}")

    # 6) 낚시
    page.evaluate("() => window.__blueSea.teleport(-3, 28, 0.06)")
    page.wait_for_timeout(600)
    page.click("#btnFish")
    page.wait_for_function("() => !document.getElementById('fishModal').classList.contains('hidden')", timeout=1500)
    check("fishing button opens UI", page.evaluate("() => !document.getElementById('fishModal').classList.contains('hidden')"))
    page.click("#fishClose"); page.wait_for_timeout(150)
    lat = page.evaluate("""() => { const t0 = performance.now(); document.getElementById('btnFish').dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, cancelable:true})); const dt = performance.now() - t0; return {dt, open: !document.getElementById('fishModal').classList.contains('hidden')}; }""")
    check("fishing handler latency < 400ms", lat["dt"] < 400 and lat["open"], lat)
    check("fishing phase awaiting", page.evaluate("() => window.__blueSea.fishing.phase") == "await")
    # 입질 대기
    page.wait_for_function("() => window.__blueSea.fishing.phase === 'bite'", timeout=25000)
    page.wait_for_timeout(150)
    page.screenshot(path=f"{SHOTS}/fishing-and-camping.png")
    # 초록 구간에서 Space
    done = False
    for _ in range(400):
        st = page.evaluate("() => ({p: window.__blueSea.fishing.phase, m: window.__blueSea.fishing.marker, c: window.__blueSea.fishing.zoneC, w: window.__blueSea.fishing.zoneW})")
        if st["p"] != "bite":
            break
        if abs(st["m"] - st["c"]) <= st["w"] / 2 - 0.02:
            page.keyboard.press(" ")
            done = True
            break
        page.wait_for_timeout(30)
    page.wait_for_timeout(500)
    caught = page.evaluate("() => { const s = window.__blueSea.state; return {counts: s.fishCounts, seen: s.seenFish, phase: window.__blueSea.fishing.phase, msg: document.getElementById('fishMsg').textContent}; }")
    check("fishing timing tap succeeds", done and sum(caught["counts"].values()) >= 1 and caught["phase"] == "done", caught)
    # 다시 던지기 → 닫기
    page.click("#fishAgain")
    page.wait_for_timeout(300)
    check("cast again restarts", page.evaluate("() => window.__blueSea.fishing.phase") == "await")
    page.click("#fishClose")
    page.wait_for_timeout(200)
    check("fishing modal closes", page.evaluate("() => document.getElementById('fishModal').classList.contains('hidden')"))

    # 7) 부두 접근 → 하선
    dock = page.evaluate("() => { const d = window.__blueSea.world; const s = window.__blueSea.state; return null; }")
    page.evaluate("""() => { const bs = window.__blueSea; const st = bs.state;
        // 부두 끝 앞바다로 이동
        const pt = { x: 2 + Math.sin(167*Math.PI/180)* (22*1.72), z: -16 - Math.cos(167*Math.PI/180)*(22*1.72) };
        st.boat.x = pt.x; st.boat.z = pt.z; st.boat.heading = Math.PI; bs.setCam(Math.PI); }""")
    page.wait_for_timeout(900)
    dis_state = page.evaluate("() => ({disabled: document.getElementById('btnDisembark').classList.contains('disabled'), label: document.getElementById('disembarkLabel').textContent})")
    check("disembark enabled near dock", dis_state["disabled"] is False and dis_state["label"] == "하선", dis_state)
    page.click("#btnDisembark")
    page.wait_for_timeout(700)
    check("disembark switches to walk mode", page.evaluate("() => window.__blueSea.state.mode") == "walk")
    page.screenshot(path=f"{SHOTS}/qa-walk-dock.png")
    # 도보 이동
    p0 = page.evaluate("() => ({...window.__blueSea.state.player})")
    page.keyboard.down("w"); page.wait_for_timeout(1800); page.keyboard.up("w")
    p1 = page.evaluate("() => ({...window.__blueSea.state.player})")
    wmoved = math.hypot(p1["x"] - p0["x"], p1["z"] - p0["z"])
    check("walk mode moves on island", wmoved > 1.0, f"moved={wmoved:.1f} y {p0.get('y',0):.2f}->{p1.get('y',0):.2f}")
    # 채집: 가장 가까운 노드로 이동
    node = page.evaluate("""() => { const bs = window.__blueSea; const n = bs.world.nodes.find(n => n.kind==='tree'); return {id:n.id, x:n.x, z:n.z, kind:n.kind}; }""")
    page.evaluate("(n) => window.__blueSea.teleportWalk(n.x + 1.2, n.z + 1.2)", node)
    page.wait_for_timeout(600)
    inter = page.evaluate("() => ({vis: !document.getElementById('btnInteract').classList.contains('hidden'), label: document.getElementById('interactLabel').textContent, cur: window.__blueSea.currentInteract && window.__blueSea.currentInteract.id})")
    check("collect prompt appears near tree", inter["vis"] and inter["label"] == "나무 베기", inter)
    log0 = page.evaluate("() => window.__blueSea.state.inv.log")
    page.click("#btnInteract")
    page.wait_for_timeout(300)
    log1 = page.evaluate("() => window.__blueSea.state.inv.log")
    check("collecting tree adds log", log1 == log0 + 1, f"{log0}->{log1}")
    # 보물상자
    chest = page.evaluate("() => { const n = window.__blueSea.world.nodes.find(n => n.kind==='chest'); return {id:n.id,x:n.x,z:n.z}; }")
    page.evaluate("(n) => window.__blueSea.teleportWalk(n.x + 1.5, n.z + 1.5)", chest)
    page.wait_for_timeout(500)
    page.keyboard.press("e")
    page.wait_for_timeout(300)
    tr = page.evaluate("() => window.__blueSea.state.inv.treasure")
    check("chest opened with E key", tr >= 1, f"treasure={tr}")
    # 탑승
    page.evaluate("() => { const s = window.__blueSea.state; window.__blueSea.teleportWalk(s.anchor.x, s.anchor.z); }")
    page.wait_for_timeout(500)
    bstate = page.evaluate("() => ({label: document.getElementById('disembarkLabel').textContent, disabled: document.getElementById('btnDisembark').classList.contains('disabled')})")
    check("board button label switches to 탑승", bstate["label"] == "탑승" and not bstate["disabled"], bstate)
    page.click("#btnDisembark")
    page.wait_for_timeout(400)
    check("board returns to boat mode", page.evaluate("() => window.__blueSea.state.mode") == "boat")

    # 8) 캠핑 모달: 생선 굽기 / 휴식 / 도감
    page.click("#btnCamp")
    page.wait_for_function("() => !document.getElementById('campModal').classList.contains('hidden')", timeout=1500)
    check("camp button opens modal", page.evaluate("() => !document.getElementById('campModal').classList.contains('hidden')"))
    lat = page.evaluate("""() => { window.__blueSea.ui.closeCamp(); const t0 = performance.now(); document.getElementById('btnCamp').dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, cancelable:true})); const dt = performance.now() - t0; return {dt, open: !document.getElementById('campModal').classList.contains('hidden')}; }""")
    check("camp handler latency < 400ms", lat["dt"] < 400 and lat["open"], lat)
    fish_before = page.evaluate("() => Object.values(window.__blueSea.state.fishCounts).reduce((a,b)=>a+b,0)")
    grilled0 = page.evaluate("() => window.__blueSea.state.inv.grilled")
    page.click(".cook-btn")
    page.wait_for_timeout(400)
    after_cook = page.evaluate("() => ({fish: Object.values(window.__blueSea.state.fishCounts).reduce((a,b)=>a+b,0), grilled: window.__blueSea.state.inv.grilled, stamina: window.__blueSea.state.stamina})")
    check("cooking fish consumes raw and adds grilled", after_cook["fish"] == fish_before - 1 and after_cook["grilled"] == grilled0 + 1, after_cook)
    page.screenshot(path=f"{SHOTS}/qa-camp-cook.png")
    page.click('.camp-tab[data-tab="rest"]')
    page.wait_for_timeout(200)
    day0 = page.evaluate("() => window.__blueSea.state.day")
    page.click('.rest-btn[data-rest="morning"]')
    page.wait_for_timeout(500)
    rs = page.evaluate("() => ({day: window.__blueSea.state.day, t: window.__blueSea.state.timeMin, stamina: window.__blueSea.state.stamina})")
    check("rest to next morning advances day & time", rs["day"] == day0 + 1 and abs(rs["t"] - 420) < 1, rs)
    page.click('.camp-tab[data-tab="book"]')
    page.wait_for_timeout(200)
    cards = page.evaluate("() => ({total: document.querySelectorAll('#campBody .book-card').length, unknown: document.querySelectorAll('#campBody .book-card.unknown').length, chips: document.querySelectorAll('#campBody .disc-chip').length, text: document.getElementById('campBody').innerText.slice(0, 120)})")
    check("encyclopedia shows 8 fish + 5 islands", cards["total"] == 8 and cards["chips"] == 5, cards)
    page.screenshot(path=f"{SHOTS}/qa-camp-book.png")
    # 9) 밤(21:00)으로 건너뛰어 등대 불빛
    page.click('.camp-tab[data-tab="rest"]')
    page.click('.rest-btn[data-rest="night"]')
    page.wait_for_timeout(300)
    page.click("#campClose")
    page.wait_for_timeout(2200)
    night = page.evaluate("() => ({h: window.__blueSea.state.timeMin/60, nk: window.__blueSea.world.nightK, beam: window.__blueSea.world.lighthouseRefs.beamMat.opacity, spot: window.__blueSea.world.lighthouseRefs.spot.intensity, beamVis: window.__blueSea.world.lighthouseRefs.beamGroup.visible})")
    check("night time: lighthouse beam on", night["nk"] > 0.8 and night["beam"] > 0.1 and night["beamVis"], night)
    # 등대가 잘 보이도록 배치
    page.evaluate("""() => { const bs = window.__blueSea; const s = bs.state; s.boat.x = -14; s.boat.z = 30; s.boat.heading = 0.3; bs.setCam(0.3, 0.15, 24); }""")
    page.wait_for_timeout(1500)
    page.screenshot(path=f"{SHOTS}/night-lighthouse.png")
    page.wait_for_timeout(100)

    # 10) 저장 & 새로고침 유지
    saved = page.evaluate("() => JSON.parse(localStorage.getItem('blue-sea-save-v1'))")
    check("localStorage save written", saved and saved["day"] >= 2 and sum(saved["fishCounts"].values()) >= 0, {"day": saved.get("day"), "fish": saved.get("fishCounts"), "inv": saved.get("inv"), "disc": list(saved.get("discovered", {}).keys())})
    before = page.evaluate("() => { const s = window.__blueSea.state; return {day:s.day, t:s.timeMin, fish:s.fishCounts, inv:s.inv, disc:Object.keys(s.discovered), seen:Object.keys(s.seenFish)}; }")
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(2000)
    cont_vis = page.evaluate("() => !document.getElementById('btnContinue').classList.contains('hidden')")
    check("reload shows 이어서 항해", cont_vis)
    page.click("#btnContinue")
    page.wait_for_timeout(1200)
    after = page.evaluate("() => { const s = window.__blueSea.state; return {day:s.day, t:s.timeMin, fish:s.fishCounts, inv:s.inv, disc:Object.keys(s.discovered), seen:Object.keys(s.seenFish)}; }")
    check("state restored after reload", after["day"] == before["day"] and after["fish"] == before["fish"] and after["inv"] == before["inv"] and after["disc"] == before["disc"], after)

    # 11) 콘솔/네트워크
    check("console errors 0", len(errs) == 0, errs[:5])
    check("page/request failures 0", len(fails) == 0, fails[:5])
    check("HTTP >=400 count 0", len(bad_http) == 0, bad_http[:5])

    check("desktop landscape overlay hidden", page.evaluate("() => getComputedStyle(document.getElementById('rotateOverlay')).display") == "none")
    # 12) 세로 390x844 회전 안내
    ctx.close()
    m = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                      user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")
    mp = m.new_page(); merr = []
    mp.on("console", lambda x: merr.append(x.text) if x.type == "error" else None)
    mp.on("pageerror", lambda e: merr.append("pageerror:" + str(e)))
    mp.goto(URL, wait_until="networkidle"); mp.wait_for_timeout(1800)
    ov = mp.evaluate("() => { const el = document.getElementById('rotateOverlay'); const cs = getComputedStyle(el); return {display: cs.display, cls: el.classList.contains('show'), w: innerWidth, h: innerHeight}; }")
    check("portrait 390x844 shows rotate overlay", ov["display"] == "flex", ov)
    mp.screenshot(path=f"{SHOTS}/portrait-rotate.png")
    mp.set_viewport_size({"width": 844, "height": 390}); mp.wait_for_timeout(600)
    ov2 = mp.evaluate("() => getComputedStyle(document.getElementById('rotateOverlay')).display")
    check("landscape 844x390 hides rotate overlay", ov2 == "none", ov2)
    check("mobile console errors 0", len(merr) == 0, merr[:3])
    mp.screenshot(path=f"{SHOTS}/qa-mobile-landscape.png")


    b.close()

print("\n==== SUMMARY", TAG, "====")
npass = sum(1 for r in results if r[1]); nfail = len(results) - npass
print(f"PASS {npass} / {len(results)}  FAIL {nfail}")
for name, ok, d in results:
    if not ok: print("  FAILED:", name, d)
