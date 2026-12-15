"""Run from the repository root against a disposable, empty local QA stack only."""
import base64
import hashlib
import http.client
import json
import os
from pathlib import Path
import ssl
import sys
import unittest
import uuid

ROOT = Path(__file__).resolve().parents[2]
BASE = "/api/research"
PORT = 18515
ORIGIN = f"https://localhost:{PORT}"
LABEL = "OpenHai QA Study"
BODY = "Confirmed finding QA 1215"
EXAMPLES = sorted((ROOT / "examples").glob("*.pdf"))


class Gateway(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if os.environ.get("OPENHAI_QA") != "disposable":
            raise unittest.SkipTest("Requires OPENHAI_QA=disposable and a dedicated test instance")
        state = Path(os.environ.get("OPENHAI_QA_STATE", ROOT))
        cls.context = ssl.create_default_context(cafile=str(state / "config/tls/fullchain.pem"))
        password = os.environ["WEB_TEST_PASSWORD"]
        cls.auth = "Basic " + base64.b64encode(("reader:" + password).encode()).decode()
        cls.cookie = ""
        cls.tag = ""
        bootstrap = cls("test_authentication")
        action = "register" if cls is EmptyWorkspace else "login"
        profile = bootstrap.api("account", "POST", dict(action=action, username="DemoReader",
                                password=os.environ["WEB_TEST_PERSONAL"]))
        cls.cookie = bootstrap.headers_seen["Set-Cookie"].split(";")[0]
        cls.tag = profile["user"]["sessionTag"]

    def call(self, path, method="GET", data=None, expect=200, login=True, origin=ORIGIN, **headers):
        if login:
            headers["Authorization"] = self.auth
            if self.cookie:
                headers["Cookie"] = self.cookie
                headers["X-Session-Tag"] = self.tag
        if origin:
            headers["Origin"] = origin
        if isinstance(data, dict):
            headers["Content-Type"] = "application/json"
            data = json.dumps(data).encode()
        headers.setdefault("Host", f"localhost:{PORT}")
        conn = http.client.HTTPSConnection("127.0.0.1", PORT, context=self.context, timeout=50)
        try:
            conn.request(method, path, data, headers)
            response = conn.getresponse()
            raw = response.read()
            self.assertIn(response.status, (expect,) if isinstance(expect, int) else expect,
                          f"{method} {path} -> {response.status} {raw[:160] if response.status >= 400 else ''}")
            self.headers_seen = response.headers
            if "application/json" in response.headers.get("Content-Type", ""):
                return json.loads(raw)
            return raw
        finally:
            conn.close()

    def api(self, name, *args, **kwargs):
        return self.call(f"{BASE}/{name}", *args, **kwargs)

    def test_authentication(self):
        for route in ("/workspace", BASE + "/papers", BASE + "/health"):
            self.call(route, login=False, expect=401)
            self.assertIn("Basic", self.headers_seen["WWW-Authenticate"])

    def test_tls_and_browser_policy(self):
        page = self.call("/workspace", origin=None)
        self.assertIn(b"<!doctype html>", page.lower())
        headers = self.headers_seen
        self.assertIn("max-age=", headers["Strict-Transport-Security"])
        self.assertIn("no-store", headers["Cache-Control"])
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(headers["X-Frame-Options"], "DENY")
        self.assertEqual(headers["Referrer-Policy"], "no-referrer")
        self.assertIn("frame-ancestors 'none'", headers["Content-Security-Policy"])
        self.assertIn("object-src 'none'", headers["Content-Security-Policy"])
        self.assertIsNone(headers.get("Access-Control-Allow-Origin"))
        self.assertIsNone(headers.get("Set-Cookie"))

    def test_gateway_administrative_routes(self):
        for route in ("/api/v1", BASE + "/settings/provider", BASE + "/backup", BASE + "/restore"):
            self.call(route, expect=404)

    def test_same_origin_required(self):
        self.api("health", expect=421, Host="example.invalid")
        for origin in (None, "https://example.invalid"):
            self.api("notes", "POST", {}, origin=origin, expect=403)
        self.api("notes", "POST", {}, expect=403, **{"Sec-Fetch-Site": "cross-site"})

    def test_rpc_without_model(self):
        state = self.api("health")["health"]
        self.assertTrue(state["ok"])
        self.assertFalse(state["configured"])

    def test_write_size_limit(self):
        self.api("notes", "POST", {"body": "z" * (2 * 1024 * 1024)}, 413)

    def test_read_modules(self):
        for resource in ("graph", "memory", "relations", "planner"):
            with self.subTest(resource=resource):
                self.assertIsInstance(self.api(resource), dict)


class EmptyWorkspace(Gateway):
    def test_create_and_recover(self):
        self.assertEqual(self.api("papers")["papers"], [], "Test requires an empty fixture database")
        self.assertEqual(self.api("trash")["papers"], [])
        self.assertFalse(self.api("health")["health"]["configured"])
        data = EXAMPLES[0].read_bytes()
        boundary = uuid.uuid4().hex
        multipart = (f'--{boundary}\r\nContent-Disposition: form-data; name="title"\r\n\r\n{LABEL}\r\n'
                     f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="qa.pdf"\r\n'
                     'Content-Type: application/pdf\r\n\r\n').encode() + data + f'\r\n--{boundary}--\r\n'.encode()
        p = self.api("papers", "POST", multipart, 201,
                     **{"Content-Type": "multipart/form-data; boundary=" + boundary})["paper"]
        self.assertEqual(p["originalHash"], hashlib.sha256(data).hexdigest())
        self.assertEqual(p["title"], LABEL)
        doc = "papers/" + p["id"]
        self.assertEqual(self.api(doc + "/pdf"), data)
        etag = self.headers_seen["ETag"]
        self.assertTrue(self.api(doc + "/cover"))
        pages = self.api(doc + "/text")["pages"]
        self.assertTrue(pages[0]["text"].strip())
        print("PASS PDF upload, original hash, cover and full text. Pages:", len(pages))
        page = pages[min(1, len(pages) - 1)]
        mark = dict(paperId=p["id"], page=page["page"], quote=page["text"].strip()[:20],
                    pdfEtag=etag, rects=[[60, 710, 205, 724]], actionId=uuid.uuid4().hex)
        a = self.api("annotations", "POST", mark, 201)
        self.assertTrue(a["created"])
        self.assertFalse(self.api("annotations", "POST", mark, 201)["created"])
        self.assertEqual(len(self.api(doc + "/annotations")["annotations"]), 1)
        self.assertNotEqual(data, self.api(doc + "/pdf"))
        print("PASS PDF highlight, replay and readback on page", page["page"])
        draft = dict(paperId=p["id"], title="QA reading", body="Preliminary", status="confirmed",
                     actionId=uuid.uuid4().hex)
        note = self.api("notes", "POST", draft, 201)["note"]
        self.assertEqual(note["id"], self.api("notes", "POST", draft, 201)["note"]["id"])
        path = "notes/" + note["id"]
        patch = dict(version=note["version"], body=BODY)
        saved = self.api(path, "PATCH", patch)["note"]
        self.assertGreater(saved["version"], note["version"])
        self.api(path, "PATCH", patch, (409, 412))
        self.assertTrue(self.api(path + "/history")["versions"])
        self.assertIn(BODY.encode(), self.api("export?format=markdown"))
        print("PASS note replay, edit, stale edit rejected, history and Markdown export")
        p = self.api("papers")["papers"][0]
        removed = self.api(doc, "DELETE", dict(version=p["version"]))["paper"]
        self.assertEqual(self.api("papers")["papers"], [])
        self.assertEqual(self.api("trash")["papers"][0]["id"], p["id"])
        self.api(doc + "/restore", "POST", dict(version=removed["version"]))
        self.assertEqual(self.api("trash")["papers"], [])
        self.assertEqual(self.api(path)["note"]["body"], BODY)
        print("PASS trash, restore, associated note")
        self.api("examples/import", "POST", {}, 201)
        self.assertEqual(len(self.api("papers")["papers"]), 3)
        print("PASS example import and duplicate filtering")


class ReadBack(Gateway):
    def test_after_restart(self):
        papers = self.api("papers")["papers"]
        self.assertEqual(len(papers), 3)
        p = next(x for x in papers if x["title"] == LABEL)
        annotations = self.api("papers/" + p["id"] + "/annotations")["annotations"]
        self.assertTrue(any(a["page"] == 2 for a in annotations))
        if os.environ.get("OPENHAI_BROWSER_RAN"):
            self.assertTrue(any("调整教学" in a["quote"] for a in annotations))
        self.assertTrue(self.api("papers/" + p["id"] + "/pdf").startswith(b"%PDF"))
        self.assertIn(BODY, [n["body"] for n in self.api("notes")["notes"] if n["paperId"] == p["id"]])


if __name__ == "__main__":
    mode = {"--fixtures": EmptyWorkspace, "--persisted": ReadBack}.get(sys.argv[-1], Gateway)
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(mode)
    sys.exit(not unittest.TextTestRunner(verbosity=2, stream=sys.stdout).run(suite).wasSuccessful())

