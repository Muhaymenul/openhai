"""Run against a disposable loopback trial. Uses synthetic credentials, no model calls."""
import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import sys
import tempfile

from playwright.sync_api import sync_playwright

ROOT = Path.cwd()
sys.path.insert(0, str(ROOT))
from deploy import trial

def measure(page):
    page.locator('input[name="username"]').wait_for(timeout=90000)
    page.locator('button[aria-label="暂停画廊播放"]').click()
    page.locator('button[aria-label="继续画廊播放"]').wait_for()
    page.wait_for_function("""() => {
      const images = [...document.images].filter(i => i.getBoundingClientRect().width);
      return images.length >= 2 && images.every(i => i.complete && i.naturalWidth > 0)
    }""", timeout=90000)
    page.evaluate("() => document.fonts.ready.then(()=>true)")
    return page.evaluate("""() => {
      const resources = performance.getEntriesByType("resource");
      const bytes = entries => entries.reduce((n,e) => n + e.transferSize, 0);
      return {
        protocol: performance.getEntriesByType("navigation")[0].nextHopProtocol,
        loginAndArtMs: Math.round(performance.now()),
        resourceBytes: bytes(resources),
        imageBytes: bytes(resources.filter(e=>/\\.(webp|png)(\\?|$)/.test(e.name))),
        fontBytes: bytes(resources.filter(e=>e.name.includes('research-fonts'))),
        scriptBytes: bytes(resources.filter(e=>e.name.includes('.js'))),
        requests: resources.length,
        browserCacheHits: resources.filter(e=>!e.transferSize && e.decodedBodySize).length
      }
    }""")

def check_highlight(page, paper, tag):
    # Discard only the acknowledgement of the first committed write.
    attempts = []
    def drop_first(route):
        if route.request.method != "POST":
            return route.continue_()
        attempts.append(route.request.post_data_json["actionId"])
        if len(attempts) == 1:
            response = route.fetch()
            assert response.status == 201
            return route.abort("failed")
        route.continue_()
    page.route("**/api/research/annotations", drop_first)
    line = page.locator('.page[data-page-number="2"] .textLayer span')
    page.locator('.page[data-page-number="2"]').first.scroll_into_view_if_needed(timeout=5000)
    line.first.wait_for(state="attached",timeout=8000)
    candidate = next(span for span in line.all() if len(span.inner_text().strip()) > 7 and (span.bounding_box() or {}).get('width', 0)>70)
    candidate.scroll_into_view_if_needed()
    box = candidate.bounding_box()
    x,y = box["x"]+2,box["y"]+box["height"]*0.5
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x+min(150,box["width"]-6),y,steps=14)
    page.mouse.up()
    page.locator('[aria-label="选文操作"] button').filter(has_text="高亮").first.click(timeout=6000)
    page.get_by_role("button",name="重试保存",exact=True).click(timeout=9000)
    page.get_by_text("此处已有高亮",exact=False).first.wait_for(timeout=9000)
    page.unroute("**/api/research/annotations", drop_first)
    assert len(attempts)==2 and attempts[0] == attempts[1]
    marks = page.request.get(page.url.split("/workspace")[0]+"/api/research/papers/"+paper+"/annotations",
                             headers={"X-Session-Tag":tag}).json()["annotations"]
    assert len(marks)==1 and marks[0]["page"]==2
    print("PASS lost response, same action restored, page 2 has one mark",flush=True)
    return {"manualAttempts":len(attempts), "sameAction":True, "marksOnPage2":len(marks)}

def check_reader(page, url):
    """Use one small paper and a padded copy of a different two-page sample."""
    pdfs = sorted((ROOT / "examples").glob("*.pdf"))
    tag = page.evaluate("""async () => (await (await fetch('/api/research/account')).json()).user.sessionTag""")
    state = {}
    for large, sample in enumerate(pdfs[:2]):
        data = sample.read_bytes()
        if large:
            # Keep the xref and trailer together. The filler has no referenced objects.
            trailer = data.rindex(b"startxref")
            at = int(data[trailer:].split()[1])
            assert data[at:].startswith(b"xref")
            padding = b"% padding\n" * 400000
            data = (data[:at] + padding + data[at:trailer] +
                    b"startxref\n" + str(at+len(padding)).encode() + b"\n%%EOF\n")
        title = "Network test " + str(large)
        uploaded = page.request.post(url.replace("/workspace", "/api/research/papers"),
                    headers={"Origin":url.removesuffix("/workspace"), "X-Session-Tag":tag},
                    multipart={"file":{"name":"sample.pdf","mimeType":"application/pdf","buffer":data},"title":title})
        assert uploaded.status == 201, uploaded.status
        state[large] = (uploaded.json()["paper"]["id"], title, len(data))
    seen = []
    def record(res):
        if res.url.endswith("/pdf"):
            seen.append((res.url.split("/")[-2], res.request.method, res.status, res.headers.get("content-range")))
    page.on("response", record)
    result = {}
    for index, step in [(0,"small"),(1,"large"),(0,"reopen")]:
        paper_id,title,size = state[index]
        start = len(seen)
        if step == "small":
            page.goto(url + "?view=library")
        else:
            page.locator('nav[aria-label="主要导航"] button').filter(has_text="文献库").first.click()
        page.get_by_role("heading",name=title,exact=True).first.click(timeout=18000)
        try:
            page.locator('.page[data-page-number="1"] .textLayer span').first.wait_for(state="attached",timeout=18000)
        except Exception:
            print("Reader status",seen, page.locator("body").inner_text()[:230], flush=True)
            raise
        page.wait_for_timeout(1200)
        # A previously open document can still have a range in flight.
        events = [(m,s,r) for pid,m,s,r in seen[start:] if pid == paper_id]
        print("PDF", step, size, events, flush=True)
        assert any(m == "HEAD" and s == 200 for m,s,_ in events)
        if step == "reopen":
            assert all(m != "GET" for m,_,_ in events), "unexpected PDF body on reopen"
            result["droppedReply"] = check_highlight(page,paper_id,tag)
        if index:
            assert any(s == 206 for _,s,_ in events), "expected partial responses"
        result[step] = dict(size=size, responses=events)
    return result

def run(folder):
    project = "openhai-trial-" + secrets.token_hex(6)
    trial.setup.check_new_project(project)
    for name in ("deploy", "examples"):
        shutil.copytree(ROOT / name, folder / name)
    shutil.copyfile(ROOT / "docker-compose.yml", folder / "docker-compose.yml")
    opts = argparse.Namespace(public=False, host=None, cert=None, key=None, username="admin", port=19526)
    password = secrets.token_urlsafe(24)
    try:
        url = trial.start(folder, project, settings=opts, username="admin", load=False,
                          read_password=lambda: password.encode())
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel="chrome", headless=True)
            page = browser.new_page(ignore_https_errors=True, viewport={"width":1440,"height":900},
                                    reduced_motion="no-preference")
            page.set_default_timeout(90000)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)[:120]))
            cdp = page.context.new_cdp_session(page)
            cdp.send("Network.enable")
            cdp.send("Network.emulateNetworkConditions", dict(
                offline=False, latency=220, downloadThroughput=625000, uploadThroughput=250000))
            result = {"latencyMs": 220, "downMbps": 5, "upMbps": 2}
            page.goto(url, wait_until="domcontentloaded")
            result["cold"] = measure(page)
            print(result, flush=True)
            page.goto("about:blank")
            page.goto(url, wait_until="domcontentloaded")
            result["warm"] = measure(page)
            print(result, flush=True)
            page.locator('button[aria-label="继续画廊播放"]').click()
            page.locator('div[data-playing="true"][data-artwork="disputa"]').wait_for(timeout=30000)
            page.locator('input[name="username"]').fill("admin")
            page.locator('input[name="password"]').fill(password)
            page.locator('form button[type="submit"]').click()
            page.locator('button[aria-label^="个人账户与模型设置"]').first.wait_for()
            result["playbackAndLogin"] = True
            if "--pdf" in sys.argv:
                cdp.send("Network.emulateNetworkConditions",dict(offline=False, latency=0, downloadThroughput=-1,uploadThroughput=-1))
                result["pdf"] = check_reader(page,url)
            assert not errors, errors
            browser.close()
            return result
    finally:
        if (folder / "config/trial").is_file() and (folder / ".env").is_file():
            trial.compose(folder, project, "down", "--volumes")

if __name__ == "__main__":
    if os.environ.get("OPENHAI_QA") != "disposable" or not __debug__:
        sys.exit("Requires OPENHAI_QA=disposable and assertions")
    with tempfile.TemporaryDirectory() as temp:
        print("NETWORK_RESULT", json.dumps(run(Path(temp))))
