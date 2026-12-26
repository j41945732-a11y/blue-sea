import sys, time, json
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8137/"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/workspace/blue-sea/shots/_smoke"

with sync_playwright() as p:
    b = p.chromium.launch(args=[
        "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
        "--enable-webgl", "--disable-web-security-sandbox",
    ])
    ctx = b.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
    page = ctx.new_page()
    logs = []
    page.on("console", lambda m: logs.append((m.type, m.text)))
    page.on("pageerror", lambda e: logs.append(("pageerror", str(e))))
    page.on("requestfailed", lambda r: logs.append(("requestfailed", r.url + " " + str(r.failure))))
    page.on("response", lambda r: logs.append(("http" + str(r.status), r.url)) if r.status >= 400 else None)
    page.goto(URL, wait_until="networkidle")
    page.wait_for_timeout(2500)
    page.screenshot(path=OUT + "_title.png")
    info = page.evaluate("""() => {
      const c = document.getElementById('scene');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      return { w: c.width, h: c.height, hasBS: !!window.__blueSea, gl: !!gl, title: document.title };
    }""")
    print("INFO", info)
    page.click("#btnStart")
    page.wait_for_timeout(2500)
    page.screenshot(path=OUT + "_sail.png")
    st = page.evaluate("""() => { const s = window.__blueSea.state; return {mode: s.mode, boat: s.boat, time: s.timeMin, camYaw: window.__blueSea.camYaw, bs: window.__blueSea.boatSpeed}; }""")
    print("STATE", st)
    print("LOGS:")
    for t, m in logs:
        print(" ", t, m[:300])
    b.close()
