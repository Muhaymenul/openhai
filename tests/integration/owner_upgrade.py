"""In-place upgrade rehearsal with two sets of preloaded images, never user data."""
import argparse
import base64
import hashlib
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import ssl
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from deploy import setup


def exercise(root, template):
    project = "openhai-migration-" + secrets.token_hex(6)
    setup.check_new_project(project)
    for name in ("deploy", "examples"):
        shutil.copytree(ROOT / name, root / name)
    old = template.read_text("utf8")
    assert hashlib.sha256(old.encode()).hexdigest() == "3fff03a180f0f747a2eb5eb0fadc2121d7f52f5055cb3c779726ffcce5db62ba"
    (root / "deploy/nginx.conf.template").write_bytes(old.encode())
    group = secrets.token_hex(24)
    setup.initialize(argparse.Namespace(public=False, host=None, port=18517, username="reader",
                                        cert=None, key=None), root, lambda: group.encode())
    context = ssl.create_default_context(cafile=str(root / "config/tls/fullchain.pem"))
    auth = {"Host": "localhost:18517", "Origin": "https://localhost:18517", "Content-Type": "application/json",
            "Authorization": "Basic " + base64.b64encode(("reader:" + group).encode()).decode()}

    def request(headers, path, data=None, status=200):
        conn = http.client.HTTPSConnection("127.0.0.1", 18517, context=context, timeout=40)
        try:
            conn.request("POST" if data is not None else "GET", "/api/research/" + path,
                         json.dumps(data) if data is not None else None, headers)
            response = conn.getresponse()
            assert response.status == status, (path, response.status, status)
            raw = response.read()
            if path.endswith("/pdf"):
                return hashlib.sha256(raw).digest()
            result = json.loads(raw)
            if path == "account" and status == 200:
                headers["Cookie"] = response.getheader("Set-Cookie").split(";")[0]
                headers["X-Session-Tag"] = result["user"]["sessionTag"]
            return result
        finally:
            conn.close()

    def compose(*args):
        subprocess.run(["docker", "compose", "-p", project, "--env-file", ".env", "-f", "docker-compose.yml",
                        *args], cwd=root, check=True, stdout=subprocess.DEVNULL)

    def versions(prefix):
        text = (ROOT / "docker-compose.yml").read_text("utf8")
        for service in ("web", "engine"):
            text = text.replace("openhai15/" + service + ":release", os.environ[prefix + service.upper()])
        (root / "docker-compose.yml").write_bytes(text.encode())

    versions("OLD_")
    try:
        compose("up", "-d", "--no-build", "--wait", "--wait-timeout", "180")
        request(auth, "examples/import", {}, 201)
        papers = request(auth, "papers")["papers"]
        assert papers
        source = "papers/" + papers[0]["id"] + "/pdf"
        digest = request(auth, source)
        print("PASS old gateway and release imported fixture PDF", flush=True)
        versions("NEW_")
        setup.start_services(root, project)
        request(auth, "papers", status=401)
        reader, owner = auth.copy(), auth.copy()
        request(reader, "account", dict(action="register", username="Guest", password=secrets.token_hex(20)))
        assert request(reader, "papers")["papers"] == []
        request(reader, source, status=404)
        print("PASS automatic gateway upgrade and empty first member workspace", flush=True)
        claim = dict(action="register", username="owner", password=secrets.token_hex(20))
        request(owner, "account", claim, 403)
        claim["ownerCode"] = setup.owner_code(root)
        assert request(owner, "account", claim)["user"]["legacy"]
        assert {p["id"] for p in request(owner, "papers")["papers"]} == {p["id"] for p in papers}
        assert request(owner, source) == digest
        request(auth, "account", claim, 409)
        assert request(reader, "papers")["papers"] == []
        print("PASS owner code required, original paper IDs and PDF checksum, no duplicate claim", flush=True)
    finally:
        compose("down", "--volumes")


if __name__ == "__main__":
    if os.environ.get("OPENHAI_QA") != "disposable" or not __debug__:
        sys.exit("Requires OPENHAI_QA=disposable and Python assertions")
    with tempfile.TemporaryDirectory(dir=ROOT.parent) as folder:
        exercise(Path(folder), Path(sys.argv[1]))

