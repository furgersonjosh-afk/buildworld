#!/usr/bin/env python3
"""v29 Playwright: garage stays in view, 6 back-to-back chat messages
(including after a picture and after an error), picture zoom, and per-player isolation.
"""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import json, threading, time, io, base64
from playwright.sync_api import sync_playwright

ROOT = Path("/workspace/buildworld_v25")
OUT = Path("/workspace/chapters")
PORT = 8802
API = "https://jax-buildworld-ai.vercel.app"
TINY_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAhElEQVR4nO3NMQEAIAwDsLF/54MHghQNkp1Z2TPz/dcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAbwM8AAEdehXSAAAAAElFTkSuQmCC"

calls = []

class GameHandler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)
    def log_message(self, *a):
        pass

def mock_api(route):
    req = route.request
    url = req.url
    method = req.method
    calls.append(method + " " + url)
    if "/api/chat" in url and method == "GET":
        return route.fulfill(status=200, content_type="application/json",
            body=json.dumps({"ok": True, "setup": True, "pictures": True, "textModel": "mock-gpt", "messageDailyCap": 500, "messagesRemaining": 499, "photoDailyCap": 200, "photosRemaining": 200, "imageDailyCap": 200}))
    if "/api/chat" in url and method == "POST":
        try:
            body = req.post_data_json or {}
        except Exception:
            body = {}
        msgs = body.get("messages") or []
        last = ""
        for m in reversed(msgs):
            if m.get("role") == "user":
                c = m.get("content")
                last = c if isinstance(c, str) else "photo"
                break
        if "FORCE_ERROR" in last:
            return route.fulfill(status=502, content_type="application/json",
                body=json.dumps({"error": "mock timeout"}))
        text = "Mock reply to: " + last[:80]
        if "turbo" in last.lower():
            text = "A turbocharger forces more air into the engine so it can burn more fuel and make more power. The exhaust spins a turbine, which spins a compressor on the intake side."
        want_stream = bool(body.get("stream"))
        payload = {"text": text, "model": "mock-gpt", "draw": False, "usage": {"input_tokens": 20, "output_tokens": 40}}
        if want_stream:
            sse = "data: " + json.dumps({"delta": text}) + "\n\n" + "data: " + json.dumps(dict(payload, done=True)) + "\n\n"
            return route.fulfill(status=200, content_type="text/event-stream; charset=utf-8", body=sse)
        return route.fulfill(status=200, content_type="application/json", body=json.dumps(payload))
    if "/api/image" in url:
        return route.fulfill(status=200, content_type="application/json",
            body=json.dumps({"image": TINY_PNG}))
    return route.fallback()

def open_game(page):
    page.goto(f"http://127.0.0.1:{PORT}/index.html?v=29test", wait_until="networkidle", timeout=90000)
    page.evaluate("""()=>{
      if(navigator.serviceWorker) return navigator.serviceWorker.getRegistrations().then(rs=>Promise.all(rs.map(r=>r.unregister())));
    }""")
    page.evaluate("""()=>{
      if(typeof closeModal==='function') closeModal();
    }""")

def chat_ready(page):
    page.evaluate("""()=>{
      if(typeof openAIChat==='function') openAIChat();
      if(typeof _aiSetup!=='undefined') _aiSetup = true;
      if(typeof setAIBusy==='function') setAIBusy(false);
    }""")
    page.wait_for_timeout(200)

def send_and_wait(page, text, timeout_ms=8000):
    page.evaluate("""(t)=>{
      const input=document.getElementById('aichatinput');
      if(input) input.value=t;
      if(typeof sendAIChat==='function') sendAIChat(t);
    }""", text)
    page.wait_for_function("() => window._aiBusy === false", timeout=timeout_ms)
    send_disabled = page.evaluate("""() => {
      const b=document.getElementById('aichatsend');
      return !!(b && (b.disabled || b.hidden));
    }""")
    return not send_disabled

def main():
    httpd = ThreadingHTTPServer(("127.0.0.1", PORT), GameHandler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    time.sleep(0.2)
    fails = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True,
            args=["--use-gl=angle","--use-angle=swiftshader"])
        ctx = browser.new_context(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True, device_scale_factor=2)
        page = ctx.new_page()
        page.route("https://jax-buildworld-ai.vercel.app/**", mock_api)
        open_game(page)

        # Garage in-viewport
        page.evaluate("""()=>{
          if(typeof grantVehicle==='function') grantVehicle('supercar');
          if(typeof state!=='undefined'){ state.current='supercar'; state.shopLedIdx=0; }
          if(typeof setScreen==='function') setScreen('garage');
        }""")
        page.wait_for_timeout(800)
        for i in range(4):
            page.evaluate("""(i)=>{ const c=document.querySelectorAll('.vcard'); if(c[i]) c[i].click(); }""", i)
            page.wait_for_timeout(250)
            out = page.evaluate("""() => {
              const vw=innerWidth, vh=innerHeight, bad=[];
              ['top','screen','nav'].forEach(id=>{
                const el=document.getElementById(id); if(!el) return bad.push(id+' missing');
                const b=el.getBoundingClientRect();
                if(b.left<-2||b.top<-2||b.right>vw+2||b.bottom>vh+2) bad.push(id);
              });
              return {ok:!bad.length, bad, scrollY};
            }""")
            if not out["ok"]:
                fails.append("garage viewport "+str(out))
        print("GARAGE_VIEWPORT", "PASS" if not any("garage" in f for f in fails) else fails)

        # Chat 6 back-to-back
        chat_ready(page)
        # clear seed so we can count
        seq = [
            "How does a turbocharger work?",
            "Give me a short joke.",
            "Name three chassis types.",
            "What's a good first upgrade?",
            "draw a red cube",
            "FORCE_ERROR this should fail",
        ]
        # 5 real + 1 error + 1 recovery = more than 6 sends. Spec: at least 6 including after picture and after error.
        results = []
        for i, msg in enumerate(seq):
            ok = send_and_wait(page, msg, 8000)
            results.append((i, msg[:24], ok, page.evaluate("() => !!window._aiBusy")))
            if not ok:
                fails.append("busy after msg %s %s" % (i, msg[:30]))
        # recovery after error
        ok = send_and_wait(page, "Still here after the error?", 8000)
        results.append(("recovery", ok))
        if not ok:
            fails.append("could not send after error")
        print("CHAT_SEQUENTIAL", results)

        # Zoom: click last image or inject
        page.evaluate("""(src)=>{
          if(typeof addAIBubble==='function') addAIBubble('bot', 'zoom test', src, 'Test picture');
        }""", TINY_PNG)
        page.wait_for_timeout(200)
        page.locator("#aichatlog img").last.click()
        page.wait_for_timeout(200)
        zoom = page.evaluate("""() => {
          const z=document.getElementById('piczoom');
          return {show: !!(z && !z.hidden && (z.classList.contains('show') || getComputedStyle(z).display!=='none')),
                  src: (document.getElementById('piczoomimg')||{}).src || ''};
        }""")
        print("ZOOM_OPEN", zoom)
        if not zoom.get("show"):
            fails.append("zoom did not open")
        else:
            page.screenshot(path=str(OUT/"v29_chat_zoom.png"), full_page=False)
            page.locator("#piczoomclose").click()
            page.wait_for_timeout(200)
            still = page.evaluate("() => { const z=document.getElementById('piczoom'); return !!(z && !z.hidden && z.classList.contains('show')); }")
            if still: fails.append("zoom did not close")

        # Profiles isolation
        page.evaluate("""()=>{
          if(typeof newAIChat==='function') newAIChat({silent:true});
          const log=document.getElementById('aichatlog'); if(log) log.innerHTML='';
        }""")
        send_and_wait(page, "JAX_SECRET_TOKEN_ONLY", 8000)
        jax_has = page.evaluate("() => (document.getElementById('aichatlog')||{}).innerText || ''")
        page.evaluate("() => { if(typeof setCurrentAIPlayer==='function') setCurrentAIPlayer('daniel'); }")
        page.wait_for_timeout(200)
        dan_has = page.evaluate("() => (document.getElementById('aichatlog')||{}).innerText || ''")
        send_and_wait(page, "DANIEL_SECRET_TOKEN_ONLY", 8000)
        dan_after = page.evaluate("() => (document.getElementById('aichatlog')||{}).innerText || ''")
        page.evaluate("() => { if(typeof setCurrentAIPlayer==='function') setCurrentAIPlayer('jax'); }")
        page.wait_for_timeout(200)
        jax_back = page.evaluate("() => (document.getElementById('aichatlog')||{}).innerText || ''")
        print("PROFILES", {
            "jax_has_secret": "JAX_SECRET_TOKEN_ONLY" in jax_has,
            "daniel_saw_jax": "JAX_SECRET_TOKEN_ONLY" in dan_has,
            "daniel_has_own": "DANIEL_SECRET_TOKEN_ONLY" in dan_after,
            "jax_saw_daniel": "DANIEL_SECRET_TOKEN_ONLY" in jax_back,
            "jax_back": "JAX_SECRET_TOKEN_ONLY" in jax_back,
        })
        if "JAX_SECRET_TOKEN_ONLY" not in jax_has: fails.append("jax missing own message")
        if "JAX_SECRET_TOKEN_ONLY" in dan_has: fails.append("daniel saw jax chat")
        if "DANIEL_SECRET_TOKEN_ONLY" not in dan_after: fails.append("daniel missing own message")
        if "DANIEL_SECRET_TOKEN_ONLY" in jax_back: fails.append("jax saw daniel chat")
        if "JAX_SECRET_TOKEN_ONLY" not in jax_back: fails.append("jax history not restored")

        # composer check
        bar = page.evaluate("""() => {
          const form=document.getElementById('aichatform');
          const ids=[...form.querySelectorAll('button')].filter(b=>!b.hidden).map(b=>b.id);
          return {ids, mic: ids.includes('aichatmic'), speak:!!document.querySelector('#aichatform #aichatspeak')};
        }""")
        print("BAR", bar)
        if bar["mic"] or bar["speak"]:
            fails.append("mic/speak visible in composer: "+str(bar))

        ctx.close(); browser.close()
    httpd.shutdown()
    if fails:
        print("FAIL", fails)
        raise SystemExit(1)
    print("V29_TESTS_PASS")

if __name__ == "__main__":
    main()
