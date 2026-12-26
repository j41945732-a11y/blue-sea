from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist","--enable-webgl"])
    pg = b.new_context(viewport={"width":1280,"height":720}).new_page()
    logs=[]
    pg.on("console", lambda m: logs.append((m.type,m.text)))
    pg.on("pageerror", lambda e: logs.append(("pageerror",str(e))))
    pg.goto("http://127.0.0.1:8137/", wait_until="networkidle")
    pg.wait_for_timeout(1500)
    pg.click("#btnStart"); pg.wait_for_timeout(1500)
    print(pg.evaluate("() => { const b=window.__blueSea; return {cam: b.world.camera.position.toArray(), boat: b.world.islandGroups ? 'ok':'', sc: b.world.camera.fov, inst: b.world.lighthouseRefs ? 1:0, nodes: b.world.nodes.length}; }"))
    print([l for l in logs if l[0] in ('error','pageerror')][:5])
    r = pg.evaluate("() => performance.getEntriesByType('resource').map(e=>e.name.split('/').slice(-2).join('/'))")
    print(r)
    b.close()
