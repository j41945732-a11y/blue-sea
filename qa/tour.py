import sys, time, math
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8137/"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/blue-sea/shots"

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
    page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/_tour_title.png")
    page.click("#btnStart")
    page.wait_for_timeout(600)
    page.keyboard.down("w"); page.wait_for_timeout(1500)
    page.screenshot(path=f"{OUT}/_tour_sail_moving.png")
    page.keyboard.up("w")
    page.wait_for_timeout(300)

    views = [
        ("volcano", "(-95, -128)", (-95, -128), 20, 42, 0.16, 26),
        ("ruins", "(-36, -104)", (-36, -104), 17, 40, 0.16, 26),
        ("snow", "아", (86, -98), 21, 44, 0.16, 26),
        ("coral", "아", (118, 78), 13, 30, 0.22, 22),
    ]
    for name, label, (cx, cz), R, dist, pitch, camd in views:
        # 섬 남쪽 앞바다에서 북쪽(섬)을 바라봄
        bx, bz = cx + 2, cz + R * 1.4 + dist
        page.evaluate(f"() => {{ const bs = window.__blueSea; bs.teleport({bx}, {bz}, 0.0); bs.setCam(0.0, {pitch}, {camd}); }}")
        page.wait_for_timeout(2200)
        page.screenshot(path=f"{OUT}/_tour_{name}.png")
        print(name, page.evaluate("() => ({disc: Object.keys(window.__blueSea.state.discovered), err: 0})"))
    print("errors:", errs[:5])
    b.close()
