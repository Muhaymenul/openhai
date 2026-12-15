"""Test public-mode configuration over IPv4 loopback. No DNS, ACME or external connections."""
import argparse
import base64
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from deploy import setup

HOST = "read.example.org"


class Loopback(http.client.HTTPSConnection):
    def connect(self):
        raw = socket.create_connection(("127.0.0.1", 18516), timeout=20)
        self.sock = self._context.wrap_socket(raw, server_hostname=HOST)


def exercise(tmp):
    project = "openhai-probe-" + secrets.token_hex(6)
    password = secrets.token_urlsafe(30)
    for name in ["deploy", "examples"]:
        shutil.copytree(ROOT / name, tmp / name)
    setup.openssl(tmp, "req", "-x509", "-nodes", "-newkey", "rsa:2048", "-subj", "/CN=" + HOST,
                  "-addext", "subjectAltName=DNS:" + HOST, "-days", "2",
                  "-out", "chain.pem", "-keyout", "key.pem")
    args = argparse.Namespace(public=True, host=HOST, key=tmp / "key.pem", cert=tmp / "chain.pem",
                              port=443, username="reader")
    setup.initialize(args, tmp, lambda: password.encode())
    rendered = (tmp / "config/nginx.conf").read_text("utf8")
    assert "https://" + HOST in rendered
    manifest = tmp / "docker-compose.yml"
    text = (ROOT / manifest.name).read_text("utf8")
    binding, = (line for line in text.splitlines() if "BIND_IP" in line)
    manifest.write_text(text.replace(binding, '      - "127.0.0.1:18516:8443"'), encoding="utf8")
    compose = ["docker", "compose", "-f", str(manifest), "-p", project]

    def execute(*cmd):
        subprocess.run([*compose, *cmd], cwd=tmp, check=True, stdout=subprocess.DEVNULL)

    try:
        execute("up", "-d", "--no-build", "--wait", "--wait-timeout", "180")
        ctx = ssl.create_default_context(cafile=str(args.cert))
        auth = "Basic " + base64.b64encode(("reader:" + password).encode()).decode()
        headers = {"Origin": "https://" + HOST, "Authorization": auth, "Content-Type": "application/json"}
        for method, route, code in (("GET", "/workspace", 200), ("POST", "/api/research/account", 200),
                                    ("GET", "/api/research/health", 200),
                                    ("POST", "/api/research/examples/import", 201)):
            conn = Loopback(HOST, context=ctx)
            try:
                body = b"{}" if method == "POST" else None
                if route.endswith("/account"):
                    body = json.dumps(dict(action="register", username="DemoReader", password=secrets.token_hex(24)))
                conn.request(method, route, body, headers)
                res = conn.getresponse()
                assert res.status == code, (route, res.status)
                data = res.read()
                assert data
                if route.endswith("/account"):
                    headers["Cookie"] = res.getheader("Set-Cookie").split(";")[0]
                    headers["X-Session-Tag"] = json.loads(data)["user"]["sessionTag"]
                print("PASS", method, route, code)
            finally:
                conn.close()
        print("PASS synthetic TLS name and same-origin writes, loopback binding only")
    finally:
        execute("down", "--volumes")


if __name__ == "__main__":
    if os.environ.get("OPENHAI_QA") != "disposable" or not __debug__:
        sys.exit("Requires OPENHAI_QA=disposable and Python assertions")
    with tempfile.TemporaryDirectory(dir=ROOT.parent) as folder:
        exercise(Path(folder))

