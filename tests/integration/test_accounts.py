"""Functional privacy checks against an isolated, loopback-only deployment with synthetic test data."""
import base64
import concurrent.futures
import http.client
import json
import os
from pathlib import Path
import secrets
import ssl
import unittest

ORIGIN = "https://localhost:18515"
BASE = "/api/research/"


class Browser:
    def __init__(self):
        self.tag = self.cookie = ""
        self.context = ssl.create_default_context(cafile=str(Path(os.environ["OPENHAI_QA_STATE"]) / "config/tls/fullchain.pem"))
        self.group = base64.b64encode(("reader:" + os.environ["WEB_TEST_PASSWORD"]).encode()).decode()

    def call(self, path, method="GET", data=None, status=200, session=True, tag=None):
        conn = http.client.HTTPSConnection("127.0.0.1", 18515, context=self.context, timeout=20)
        headers = {"Host": "localhost:18515", "Origin": ORIGIN, "Content-Type": "application/json",
                   "Authorization": "Basic " + self.group}
        if session and self.cookie:
            headers.update({"Cookie": self.cookie, "X-Session-Tag": self.tag if tag is None else tag})
        try:
            conn.request(method, BASE + path if path else BASE.rstrip("/"), json.dumps(data) if data is not None else None, headers)
            res = conn.getresponse()
            raw = res.read()
            if res.status != status:
                raise AssertionError(f"{method} {path} expected {status}, got {res.status}")
            if "no-store" not in res.getheader("Cache-Control", ""):
                raise AssertionError("private response cache policy")
            if "application/json" not in res.getheader("Content-Type", ""):
                return raw
            payload = json.loads(raw)
            issued = res.getheader("Set-Cookie")
            if issued and status == 200 and payload.get("user"):
                for flag in ["__Host-OpenHai=", "; HttpOnly", "; Secure", "; SameSite=Strict", "; Path=/"]:
                    if flag not in issued:
                        raise AssertionError("session cookie flags")
                self.cookie = issued.split(";")[0]
                self.tag = payload["user"]["sessionTag"]
            return payload
        finally:
            conn.close()


@unittest.skipUnless(os.environ.get("OPENHAI_QA") == "disposable", "isolated local instance required")
class Isolation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.a, cls.b = Browser(), Browser()
        cls.a.call("account", "POST", dict(action="login", username="DemoReader", password=os.environ["WEB_TEST_PERSONAL"]))
        cls.login = dict(username="QA_" + secrets.token_hex(6), password=secrets.token_hex(20))
        cls.b.call("account", "POST", dict(action="register", **cls.login))
        cls.paper = next(p for p in cls.a.call("papers")["papers"] if p["title"] == "OpenHai QA Study")
        cls.note = next(n for n in cls.a.call("notes")["notes"] if n["paperId"] == cls.paper["id"])

    def test_group_access_alone_does_not_open_personal_data(self):
        for path in ["", "health", "papers", "notes", "graph", "memory", "planner", "discovery", "relations"]:
            self.b.call(path, status=401, session=False)
        self.b.call("synthesis", "POST", {"query":"反馈"}, 401, False)

    def test_identity_and_reauthentication(self):
        self.b.call("account", "POST", dict(action="register", **self.login), 409)
        self.b.call("account", "POST", dict(action="login", username=self.login["username"],
                    password=secrets.token_hex(20)), 401)
        self.b.call("account", "POST", dict(action="register", username="owner",
                    password=secrets.token_hex(16)), 403)
        self.b.call("account", "POST", dict(action="register", username="testname", password="short"), 400)

    def test_documents_notes_search_and_synthesis(self):
        self.assertEqual(self.b.call("papers")["papers"], [])
        self.assertEqual(self.b.call("notes")["notes"], [])
        doc = "papers/" + self.paper["id"]
        for path in [doc, doc+"/pdf", doc+"/text", doc+"/cover", doc+"/annotations", "notes/"+self.note["id"]]:
            self.b.call(path, status=404)
        self.b.call("synthesis", "POST", dict(query="反馈", paperIds=[self.paper["id"]]), 404)
        self.assertEqual(self.b.call("synthesis", "POST", dict(query="反馈"))["total"], 0)
        self.assertGreaterEqual(self.a.call("synthesis", "POST", dict(query="课堂反馈"))["matched"], 1)
        self.assertNotIn(self.note["body"].encode(), self.b.call("export?format=markdown"))
        self.assertNotIn(self.paper["id"], json.dumps(self.b.call("graph")))

    def test_personal_key_lifecycle_and_no_fallback(self):
        key = secrets.token_hex(28)
        data = dict(provider="ecnu", model="ecnu-plus", apiKey=key)
        self.b.call("account","PUT",dict(**data,baseUrl="https://example.invalid"),400)
        self.b.call("account","PUT",data,401,tag=self.a.tag)
        try:
            result = self.b.call("account", "PUT", data)
            self.assertTrue(result["user"]["configured"])
            for path in ["account", "health", ""]:
                response = self.b.call(path)
                if key in json.dumps(response) or "apiKey" in json.dumps(response):
                    self.fail("private field returned")
            self.assertTrue(self.b.call("health")["health"]["configured"])
            self.assertFalse(self.a.call("health")["health"]["configured"])
            self.assertFalse(self.a.call("account")["user"]["configured"])
        finally:
            self.b.call("account","DELETE")
        self.assertFalse(self.b.call("health")["health"]["configured"])

    def test_parallel_readers_do_not_swap_pool_context(self):
        def read(i):
            return len((self.a if i % 2 else self.b).call("papers")["papers"]) > 0
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            self.assertEqual(list(pool.map(read, range(16))), [False, True] * 8)

    def test_wrong_tab_cannot_write_and_logout_invalidates_cookie(self):
        self.b.call("examples/import","POST",{},401,tag=self.a.tag)
        self.b.call("examples/import","POST",{},401,tag="")
        self.b.call("account","POST",dict(action="logout"))
        self.b.call("papers",status=401)
        self.assertIsNone(self.b.call("account")["user"])
        self.b.call("account","POST",dict(action="login",**self.login))
        self.assertEqual(self.b.call("papers")["papers"],[])


if __name__ == "__main__":
    unittest.main(verbosity=2)

