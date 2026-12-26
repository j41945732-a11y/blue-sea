import sys, time, math
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8137/"
SHOTS = sys.argv[2] if len(sys.argv) > 2 else "/workspace/blue-sea/shots"
results = []
def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + (" — " + str(detail) if detail != "" else ""))

with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"])
    ctx = b.new_context(viewport={"width": 1280, "height": 720})
    page = ctx.new_page()
    errs = []
    page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append("pageerror " + str(e)))
    page.goto(URL, wait_until="networkidle")
    page.evaluate("() => localStorage.clear()")
    page.reload(wait_until="networkidle")
    page.wait_for_timeout(1800)
    page.click("#btnStart")
    page.wait_for_timeout(800)

    # 1) 충돌: 화산섬 쪽으로 계속 밀고 들어가기
    page.evaluate("""() => { const bs = window.__blueSea; bs.teleport(-95, -128 + 20*1.55, 0.0); bs.setCam(0.0); }""")
    page.wait_for_timeout(400)
    page.keyboard.down("w"); page.wait_for_timeout(3500); page.keyboard.up("w")
    col = page.evaluate("""() => { const bs = window.__blueSea; const s = bs.state; const sh = bs.world.nodes && null; return {boat: {...s.boat}}; }""")
    tcheck = page.evaluate("""() => { const bs = window.__blueSea; const b = bs.state.boat; const isl = {x:-95,z:-128,R:20,seed:2.7};
        const dx=b.x-isl.x, dz=b.z-isl.z; const dist=Math.hypot(dx,dz); const phi=Math.atan2(dz,dx); const s=isl.seed;
        const er = isl.R*(1+0.085*Math.sin(3*phi+s)+0.05*Math.sin(5*phi+s*1.7)+0.035*Math.sin(8*phi+s*0.6)); return dist/er; }""")
    check("boat collision keeps boat outside island", tcheck >= 1.21, f"t={tcheck:.3f} boat={col['boat']}")

    # 2) 해변 하선 (화산섬)
    page.evaluate("""() => { const bs = window.__blueSea; bs.teleport(-95, -128 + 20*1.62, 0.0); }""")
    page.wait_for_timeout(600)
    dis = page.evaluate("() => ({label: document.getElementById('disembarkLabel').textContent, disabled: document.getElementById('btnDisembark').classList.contains('disabled')})")
    page.click("#btnDisembark")
    page.wait_for_timeout(500)
    walk = page.evaluate("() => ({mode: window.__blueSea.state.mode, p: {...window.__blueSea.state.player}, disc: Object.keys(window.__blueSea.state.discovered)})")
    check("beach disembark on volcano island", dis["disabled"] is False and walk["mode"] == "walk" and "volcano" in walk["disc"], walk)
    page.screenshot(path=f"{SHOTS}/walking-volcano.png")
    # 돌 캐기
    rock = page.evaluate("() => { const n = window.__blueSea.world.nodes.find(n => n.island==='volcano' && n.kind==='rock'); return {id:n.id,x:n.x,z:n.z}; }")
    page.evaluate("(n) => window.__blueSea.teleportWalk(n.x + 1.2, n.z + 1.0)", rock)
    page.wait_for_timeout(500)
    lab = page.evaluate("() => document.getElementById('interactLabel').textContent")
    st0 = page.evaluate("() => window.__blueSea.state.inv.stone")
    page.click("#btnInteract"); page.wait_for_timeout(300)
    st1 = page.evaluate("() => window.__blueSea.state.inv.stone")
    check("collect rock adds stone", lab == "돌 캐기" and st1 == st0 + 1, f"{lab} {st0}->{st1}")
    # 탑승 복귀
    page.evaluate("() => { const s = window.__blueSea.state; window.__blueSea.teleportWalk(s.anchor.x, s.anchor.z); }")
    page.wait_for_timeout(400)
    page.click("#btnDisembark"); page.wait_for_timeout(400)
    check("board back on volcano shore", page.evaluate("() => window.__blueSea.state.mode") == "boat")

    # 3) 노드 구성 (섬 5곳 각각 상자 1개, 채집 노드)
    nodes = page.evaluate("() => window.__blueSea.world.nodes.map(n => ({id:n.id, kind:n.kind, island:n.island}))")
    by = {}
    for n in nodes:
        by.setdefault(n["island"], {"tree": 0, "rock": 0, "chest": 0})[n["kind"]] += 1
    ok = len(by) == 5 and all(v["chest"] == 1 and (v["tree"] + v["rock"]) >= 2 for v in by.values())
    check("all 5 islands have collectibles + 1 chest", ok, by)

    # 4) 물고기 출현 분포 (지역·시간대)
    dist = page.evaluate("""() => { const mod = window.__blueSea; const out = {};
      const samples = (region, hour) => { const c = {}; for (let i=0;i<1500;i++){ const f = window.__pickFish ? window.__pickFish(region, hour) : null; if(!f) return null; c[f.id]=(c[f.id]||0)+1;} return c; };
      return null; }""")
    fish = page.evaluate("""async () => {
      const m = await import('./js/data.js');
      const test = (region, hour) => { const c = {}; for (let i=0;i<1500;i++){ const f = m.pickFish(region, hour); c[f.id]=(c[f.id]||0)+1; } return c; };
      return { coralDay: test('coral', 12), snowDay: test('snow', 12), ruinsDay: test('ruins', 12), openDay: test('open', 12), openNight: test('open', 23), openSunset: test('open', 18.2), deepNightLighthouse: test('lighthouse', 23) };
    }""")
    ok = (set(fish["coralDay"]) <= {"bream", "puffer"} and "puffer" in fish["coralDay"]
          and set(fish["snowDay"]) <= {"mackerel", "salmon"} and "salmon" in fish["snowDay"]
          and set(fish["ruinsDay"]) <= {"mackerel", "bream", "goldcarp"} and "goldcarp" in fish["ruinsDay"]
          and "tuna" in fish["openDay"] and "marlin" not in fish["openDay"]
          and "marlin" in fish["openSunset"] and "moonfish" in fish["openNight"]
          and "moonfish" in fish["deepNightLighthouse"])
    check("fish species vary by region & time", ok, {k: {x: v for x, v in d.items()} for k, d in fish.items()})

    # 5) 나침반 회전 연동
    c0 = page.evaluate("() => document.getElementById('compassStrip').style.transform")
    page.mouse.move(900, 300); page.mouse.down(); page.mouse.move(1150, 300, steps=6); page.mouse.up()
    page.wait_for_timeout(400)
    c1 = page.evaluate("() => document.getElementById('compassStrip').style.transform")
    check("compass strip follows camera rotation", c0 != c1, f"{c0} -> {c1}")

    # 6) 음소거 토글 + 오디오
    a0 = page.evaluate("() => ({muted: window.__blueSea.state.muted, ctx: !!window.__blueSea.sound.ctx})")
    page.click("#muteBtn"); page.wait_for_timeout(200)
    a1 = page.evaluate("() => ({muted: window.__blueSea.state.muted, x: document.getElementById('muteX').style.display, saved: JSON.parse(localStorage.getItem('blue-sea-save-v1')).muted})")
    page.click("#muteBtn"); page.wait_for_timeout(200)
    a2 = page.evaluate("() => window.__blueSea.state.muted")
    check("audio context created + mute toggle works", a0["ctx"] and a0["muted"] is False and a1["muted"] is True and a2 is False, str([a0, a1, a2]))

    # 7) 방향키 이동
    p0 = page.evaluate("() => ({...window.__blueSea.state.boat})")
    page.evaluate("() => window.__blueSea.teleport(-3, 28, 0.06)")
    page.keyboard.down("ArrowUp"); page.wait_for_timeout(1500); page.keyboard.up("ArrowUp")
    p1 = page.evaluate("() => ({...window.__blueSea.state.boat})")
    check("arrow keys move boat", math.hypot(p1["x"] - (-3), p1["z"] - 28) > 1.5, f"({p1['x']:.1f},{p1['z']:.1f})")

    # 8) 시간 자동 진행 + 휴식(낮/노을)
    t0 = page.evaluate("() => window.__blueSea.state.timeMin")
    page.wait_for_timeout(2000)
    t1 = page.evaluate("() => window.__blueSea.state.timeMin")
    check("in-game clock advances automatically", t1 > t0 + 0.3, f"{t0:.1f} -> {t1:.1f}")
    page.click("#btnCamp"); page.wait_for_timeout(250)
    page.click('.camp-tab[data-tab="rest"]'); page.wait_for_timeout(150)
    page.click('.rest-btn[data-rest="sunset"]'); page.wait_for_timeout(250)
    r1 = page.evaluate("() => window.__blueSea.state.timeMin")
    page.click('.rest-btn[data-rest="noon"]'); page.wait_for_timeout(250)
    r2 = page.evaluate("() => ({t: window.__blueSea.state.timeMin, day: window.__blueSea.state.day})")
    page.click('.rest-btn[data-rest="night"]'); page.wait_for_timeout(250)
    r3 = page.evaluate("() => window.__blueSea.state.timeMin")
    check("rest skips to sunset / noon / night", abs(r1 - 1050) < 1 and abs(r2["t"] - 720) < 1 and abs(r3 - 1260) < 1, {"sunset": r1, "noon": r2, "night": r3})
    page.click("#campClose"); page.wait_for_timeout(200)

    # 9) 더블탭 확대 방지 설정
    vp = page.evaluate("() => ({meta: document.querySelector('meta[name=viewport]').content, body: getComputedStyle(document.body).touchAction, canvas: getComputedStyle(document.getElementById('scene')).touchAction})")
    check("viewport/touch-action anti-zoom setup", "user-scalable=no" in vp["meta"] and "maximum-scale=1" in vp["meta"] and vp["canvas"] == "none", vp)

    check("extra console errors 0", len(errs) == 0, errs[:4])
    b.close()

npass = sum(1 for r in results if r[1])
print(f"\n==== EXTRA SUMMARY: PASS {npass} / {len(results)} ====")
for name, ok, d in results:
    if not ok: print("  FAILED:", name, d)
