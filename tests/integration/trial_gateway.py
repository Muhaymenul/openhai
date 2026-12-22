"""Public configuration with a synthetic TLS name, bound strictly to IPv4 loopback."""
import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import ssl
import sys
import tempfile

from public_config import HOST, Loopback, ROOT
from deploy import trial


def exercise(tmp):
    project = "openhai-trial-" + secrets.token_hex(6)
    for name in ["deploy", "examples"]:
        shutil.copytree(ROOT / name, tmp / name)
    trial.setup.openssl(tmp, "req", "-x509", "-nodes", "-newkey", "rsa:2048", "-subj", "/CN=" + HOST,
                        "-addext", "subjectAltName=DNS:" + HOST, "-days", "2",
                        "-out", "chain.pem", "-keyout", "key.pem")
    args = argparse.Namespace(public=True, host=HOST, key=tmp / "key.pem", cert=tmp / "chain.pem",
                              port=443, username="reader")
    manifest = tmp / "docker-compose.yml"
    text = (ROOT / manifest.name).read_text("utf8")
    binding, = (line for line in text.splitlines() if "BIND_IP" in line)
    manifest.write_text(text.replace(binding, '      - "127.0.0.1:18516:8443"'), encoding="utf8")
    admin_name = "教研组长"
    password = secrets.token_urlsafe(24)
    ctx = ssl.create_default_context(cafile=str(args.cert))

    def request(path, data=None, status=200, cookie=None):
        headers = {"Host": HOST, "Origin": "https://" + HOST, "Content-Type": "application/json"}
        if cookie:
            headers["Cookie"] = cookie
        conn = Loopback(HOST, context=ctx)
        try:
            conn.request("POST" if data else "GET", path, json.dumps(data).encode() if data else None, headers)
            res = conn.getresponse()
            raw = res.read()
            assert res.status == status, (path, res.status)
            assert not res.getheader("WWW-Authenticate")
            assert "noindex" in res.getheader("X-Robots-Tag", "")
            content = json.loads(raw) if path.startswith("/api") else raw
            return content, res.getheader("Set-Cookie", "").split(";")[0]
        finally:
            conn.close()

    try:
        url = trial.start(tmp, project, public=True, settings=args, username=admin_name,
                          read_password=lambda: password.encode(), load=False)
        assert url == "https://" + HOST + "/workspace"
        assert (tmp / "config/auth/users").stat().st_size == 0
        assert b"<!doctype html>" in request("/workspace")[0].lower()
        request("/api/research/notes", status=401)
        account = "/api/research/account"
        state, _ = request(account)
        assert state["adminReady"] and state["registrationOpen"] and state["openTest"]
        current, cookie = request(account, dict(action="login", username=admin_name, password=password))
        assert current["user"]["admin"]
        assert request(account, cookie=cookie)[0]["user"]["username"] == admin_name
        ordinary, _ = request(account, dict(action="register", username="课堂同学", password=secrets.token_hex(20)))
        assert not ordinary["user"]["admin"]
        print("PASS public TLS configuration, Chinese admin login, private data gate and personal signup on loopback")
    finally:
        if (tmp / "config/trial").is_file() and (tmp / ".env").is_file():
            trial.compose(tmp, project, "down", "--volumes")


if __name__ == "__main__":
    if os.environ.get("OPENHAI_QA") != "disposable" or not __debug__:
        sys.exit("Requires OPENHAI_QA=disposable and Python assertions")
    with tempfile.TemporaryDirectory(dir=ROOT.parent) as folder:
        exercise(Path(folder))
