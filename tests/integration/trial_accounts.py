"""Black-box smoke test for a disposable, local public-test deployment.

Set OPENHAI_QA=disposable, OPENHAI_QA_STATE=<preview directory>,
OPENHAI_TRIAL_PORT=19516 and WEB_TEST_ADMIN_PASSWORD=<temporary admin password>.
Run python -B tests/integration/trial_accounts.py. Synthetic accounts, sample
papers and the snapshot remain in the disposable stack. Settings are restored.
"""

from concurrent.futures import ThreadPoolExecutor
import http.client
import json
import os
from pathlib import Path
import secrets
import ssl
import threading
import time
import unittest

PORT = 19516
HOST = f"localhost:{PORT}"
ORIGIN = "https://" + HOST
BASE = "/api/research/"


class Browser:
    """No proxy, redirect handling, Basic credentials or external connections."""

    def __init__(self, context):
        self.context = context
        self.cookie = self.tag = ""

    def call(self, name, data=None, *, method=None, status=200, origin=ORIGIN,
             send_tag=True, timeout=45, content_type="application/json"):
        path = "/workspace" if name == "/workspace" else BASE + name
        method = method or ("POST" if data is not None else "GET")
        headers = {"Host": HOST}
        if origin:
            headers["Origin"] = origin
        if self.cookie:
            headers["Cookie"] = self.cookie
            if send_tag:
                headers["X-Session-Tag"] = self.tag
        if data is not None:
            headers["Content-Type"] = content_type
            if not isinstance(data, bytes):
                data = json.dumps(data).encode()
        conn = http.client.HTTPSConnection("127.0.0.1", PORT, context=self.context, timeout=timeout)
        try:
            conn.request(method, path, body=data, headers=headers)
            res = conn.getresponse()
            raw = res.read()
            if res.status not in ((status,) if isinstance(status, int) else status):
                raise AssertionError(f"{method} {path} expected {status}, got {res.status}")
            if res.getheader("WWW-Authenticate"):
                raise AssertionError("Unexpected Basic challenge")
            if "no-store" not in res.getheader("Cache-Control", ""):
                raise AssertionError("Response is missing no-store")
            self.status = res.status
            issued = res.getheader("Set-Cookie")
            if issued and res.status == 200 and "Max-Age=0" not in issued:
                flags = issued.split("; ")
                if not flags[0].startswith("__Host-OpenHaiTrial=") or not {
                    "Path=/", "HttpOnly", "Secure", "SameSite=Strict"
                }.issubset(flags) or any(item.lower().startswith("domain=") for item in flags):
                    raise AssertionError("Session cookie attributes")
                self.cookie = flags[0]
                self.ttl = int(next(item[8:] for item in flags if item.startswith("Max-Age=")))
                self.tag = json.loads(raw)["user"]["sessionTag"]
            if "application/json" in res.getheader("Content-Type", ""):
                return json.loads(raw)
            return raw
        finally:
            conn.close()


@unittest.skipUnless(os.environ.get("OPENHAI_QA") == "disposable", "Disposable stack only")
class Trial(unittest.TestCase):
    def browser(self):
        return Browser(self.context)

    def test_public_trial(self):
        self.assertEqual(os.environ.get("OPENHAI_TRIAL_PORT"), str(PORT))
        root = Path(os.environ["OPENHAI_QA_STATE"])
        self.context = ssl.create_default_context(cafile=str(root / "config/tls/fullchain.pem"))
        public, admin = self.browser(), self.browser()
        self.assertIn(b"<!doctype html>", public.call("/workspace", origin=None).lower())
        profile = public.call("account")
        self.assertTrue(profile["openTest"] and profile["adminReady"])
        self.assertIsNone(profile["user"])
        for name in ("admin", "papers", "notes", "health", "graph", "memory", "planner", "relations"):
            public.call(name, status=401)
        for origin in (None, "https://example.invalid"):
            public.call("account", {"action": "logout"}, origin=origin, status=403)
        public.call("admin", {"action": "backup"}, status=401)
        for username in ("owner", "ADMIN"):
            public.call("account", dict(action="register", username=username,
                                        password=secrets.token_hex(20)), status=403)
        public.call("account", dict(action="register", username="QA_trial", admin=True,
                                    password=secrets.token_hex(20)), status=400)
        print("PASS public workspace, identity policy, protected APIs and same-origin checks")

        credentials = dict(username="admin", password=os.environ["WEB_TEST_ADMIN_PASSWORD"])
        logged_in = admin.call("account", dict(action="login", **credentials))
        self.assertTrue(logged_in["user"]["admin"])
        self.assertEqual(admin.ttl, 12 * 3600)
        admin.call("admin", send_tag=False, status=401)
        admin.call("admin", {"action": "backup"}, send_tag=False, status=401)
        before = admin.call("admin")
        staff = [u for u in before["users"] if u["admin"]]
        self.assertEqual(len(staff), 1)
        for action in ("disable", "enable", "reset"):
            admin.call("admin", dict(action=action, id=staff[0]["id"]), status=403)
        original = dict(action="settings", **before["settings"])
        admin.call("admin", {**original, "quotaMB": 1, "maxPdfMB": 2}, status=400)
        admin.call("admin", {**original, "maxUsers": 0}, status=400)
        admin.call("admin", original, origin="https://example.invalid", status=403)
        self.addCleanup(self.restore, admin, original)
        count = sum(not u["admin"] and u["id"] != "legacy" for u in before["users"])
        policy = dict(action="settings", registrationOpen=False, maxUsers=count+2,
                      quotaMB=10, maxPdfMB=1)
        admin.call("admin", policy)
        self.assertFalse(public.call("account")["registrationOpen"])
        user_a = dict(username="QA_" + secrets.token_hex(6), password=secrets.token_hex(20))
        public.call("account", dict(action="register", **user_a), status=403)
        policy["registrationOpen"] = True
        admin.call("admin", policy)
        opened = public.call("account")
        self.assertTrue(opened["registrationOpen"])
        self.assertEqual(opened["maxPdfMB"], 1)

        a = self.browser()
        result = a.call("account", dict(action="register", remember=True, **user_a))
        self.assertFalse(result["user"]["admin"])
        self.assertEqual(a.ttl, 7 * 86400)
        a.call("admin", status=403)
        a.call("admin", original, status=403)
        gate = threading.Barrier(2, timeout=10)

        def claim_last_place(_):
            client = self.browser()
            member = dict(username="QA_" + secrets.token_hex(6), password=secrets.token_hex(20))
            gate.wait()
            client.call("account", dict(action="register", **member), status=(200, 403))
            return client

        with ThreadPoolExecutor(max_workers=2) as pool:
            attempts = list(pool.map(claim_last_place, range(2)))
        self.assertCountEqual([c.status for c in attempts], [200, 403])
        b = next(c for c in attempts if c.status == 200)
        self.assertFalse(public.call("account")["registrationOpen"])
        current = admin.call("admin")
        self.assertEqual(len(current["users"]), len(before["users"]) + 2)
        self.assertEqual(dict(action="settings", **current["settings"]), policy)
        member_id = next(u["id"] for u in current["users"] if u["username"] == user_a["username"])
        print("PASS admin-only controls, registration toggle, concurrent cap and 12h/7d sessions")

        boundary = secrets.token_hex(12)
        form = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="qa.pdf"\r\n'
                'Content-Type: application/pdf\r\n\r\n').encode()
        form += b"x" * (1024 * 1024 + 1) + f"\r\n--{boundary}--\r\n".encode()
        a.call("papers", form, status=413, content_type="multipart/form-data; boundary=" + boundary)
        self.assertEqual(a.call("papers")["papers"], [])
        a.call("examples/import", {}, status=201)
        papers = a.call("papers")["papers"]
        self.assertGreater(len(papers), 0)
        paper = papers[0]
        note_body = "Private-" + secrets.token_hex(12)
        note = a.call("notes", dict(paperId=paper["id"], title="QA", body=note_body,
                                    status="confirmed", actionId=secrets.token_hex(16)), status=201)["note"]
        for other in (b, admin):
            self.assertNotIn(paper["id"], [p["id"] for p in other.call("papers")["papers"]])
            self.assertNotIn(note["id"], [n["id"] for n in other.call("notes")["notes"]])
            other.call("papers/" + paper["id"] + "/pdf", status=404)
            other.call("notes/" + note["id"], status=404)
        # A synthetic key only. Never invoke model or discovery endpoints.
        key = secrets.token_hex(28)
        saved = a.call("account", dict(provider="ecnu", model="ecnu-plus", apiKey=key), method="PUT")
        self.assertTrue(saved["user"]["configured"])
        self.assertFalse(b.call("account")["user"]["configured"])
        overview = admin.call("admin")
        row = next(u for u in overview["users"] if u["id"] == member_id)
        self.assertEqual(set(row), {"id", "username", "admin", "disabled", "created", "lastLogin",
                                    "active", "bytes", "papers"})
        self.assertTrue(row["active"] and row["lastLogin"] and row["bytes"] > 0)
        self.assertEqual(row["papers"], len(papers))
        self.assertGreater(overview["metrics"]["memoryTotal"], 0)
        for secret in (key, note_body, paper["id"], paper["title"], user_a["password"], credentials["password"]):
            if secret and secret in json.dumps(overview, ensure_ascii=False):
                self.fail("Administrator response contains private data")
        if key in json.dumps([saved, a.call("account")]):
            self.fail("Plaintext API key returned to browser")
        print("PASS PDF cap, sample import, paper/note isolation, private settings and operational stats")

        admin.call("admin", dict(action="disable", id=member_id))
        self.assertIsNone(a.call("account")["user"])
        a.call("papers", status=401)
        public.call("account", dict(action="login", **user_a), status=401)
        admin.call("admin", dict(action="reset", id=member_id), status=409)
        self.assertFalse(public.call("account")["registrationOpen"])
        admin.call("admin", dict(action="enable", id=member_id))
        a.call("papers", status=401)
        a.call("account", dict(action="login", **user_a))
        code = admin.call("admin", dict(action="reset", id=member_id))["code"]
        a.call("papers", status=401)
        public.call("account", dict(action="login", **user_a), status=401)
        replacement = dict(username=user_a["username"], password=secrets.token_hex(20))
        redeem = dict(action="reset", code=code, **replacement)
        self.assertTrue(public.call("account", redeem)["ok"])
        self.assertIsNone(public.call("account")["user"])
        public.call("account", redeem, status=400)
        public.call("account", dict(action="login", **user_a), status=401)
        restored = a.call("account", dict(action="login", remember=True, **replacement))
        self.assertEqual(a.ttl, 7 * 86400)
        self.assertFalse(restored["user"]["configured"])
        self.assertEqual(a.call("notes")["notes"][0]["body"], note_body)
        self.assertEqual(len(a.call("papers")["papers"]), len(papers))
        print("PASS disable/enable, stale sessions, one-use reset, retained work and key removal")

        self.check_snapshot(admin)
        final = admin.call("admin")
        events = final["events"]
        actions = {e["action"] for e in events if e["target"] == user_a["username"]}
        self.assertTrue({"register", "disable", "enable", "reset", "password_changed"} <= actions)
        self.assertTrue({"settings", "backup"} <= {e["action"] for e in events})
        self.assertTrue(all(set(e) == {"at", "action", "target"} for e in events))
        if any(value in json.dumps(final) for value in (code, key, replacement["password"], note_body)):
            self.fail("Sensitive data leaked to audit or admin response")
        print("PASS audit and redaction")

    def restore(self, admin, original):
        admin.call("admin", original)
        self.assertEqual(dict(action="settings", **admin.call("admin")["settings"]), original)
        admin.call("account", {"action": "logout"})
        admin.call("admin", status=401)
        print("PASS original settings restored, administrator logout and revoked session")

    def check_snapshot(self, admin):
        deadline = time.monotonic() + 100
        requested = False
        while time.monotonic() < deadline:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            state = admin.call("admin", timeout=min(15, remaining))["backup"]
            if not requested:
                if state["status"] in ("idle", "success", "failed"):
                    # A previous run may be inside the 60s backup cooldown.
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        break
                    admin.call("admin", {"action": "backup"}, status=(200, 409), timeout=min(5, remaining))
                    requested = admin.status == 200
            elif state["status"] == "success":
                self.assertTrue(state["at"])
                print("PASS snapshot request and completion reported by worker")
                return
            elif state["status"] == "failed":
                self.fail("Snapshot worker reported failure")
            time.sleep(max(0, min(2, deadline - time.monotonic())))
        self.fail("No completed snapshot within 100 seconds")


if __name__ == "__main__":
    if os.environ.get("OPENHAI_QA") != "disposable":
        raise SystemExit("Use an isolated disposable QA deployment only")
    unittest.main(verbosity=2)
