"""Run against the installed release images. Only synthetic data and loopback HTTPS."""
import argparse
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
from deploy import trial
from trial_accounts import Browser, PORT


def check_storage(admin, ctx):
    previous = dict(action="settings", **admin.call("admin")["settings"])
    reader = Browser(ctx)
    reader.call("account", dict(action="register", username="QuotaTest", password=secrets.token_hex(20)))

    def upload(file, status):
        pdf = file.read_bytes()
        # Padding before startxref preserves the original PDF object positions.
        pos = pdf.rindex(b"startxref")
        pdf = pdf[:pos] + b"% padding\n" * 60000 + pdf[pos:]
        boundary = secrets.token_hex(12)
        form = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="qa.pdf"\r\n'
                'Content-Type: application/pdf\r\n\r\n').encode() + pdf + f"\r\n--{boundary}--\r\n".encode()
        return reader.call("papers", form, status=status, content_type="multipart/form-data; boundary=" + boundary)

    try:
        admin.call("admin", {**previous, "quotaMB": 1, "maxPdfMB": 1})
        first, second = sorted((ROOT / "examples").glob("*.pdf"))[:2]
        doc = upload(first, 201)["paper"]
        upload(second, 413)
        deleted = reader.call("papers/" + doc["id"], {"version": doc["version"]}, method="DELETE")["paper"]
        upload(second, 413)
        reader.call("trash/" + doc["id"], {"version": deleted["version"]}, method="DELETE")
        upload(second, 201)
        print("PASS aggregate PDF quota, trash retention and release after permanent deletion")
    finally:
        admin.call("admin", previous)


def check(root):
    project = "openhai-trial-" + secrets.token_hex(6)
    trial.setup.check_new_project(project)
    for name in ("deploy", "examples"):
        shutil.copytree(ROOT / name, root / name)
    shutil.copyfile(ROOT / "docker-compose.yml", root / "docker-compose.yml")
    settings = argparse.Namespace(public=False, host=None, cert=None, key=None, username="admin", port=PORT)
    password = secrets.token_urlsafe(24)
    try:
        trial.start(root, project, settings=settings, username="admin", load=False,
                    read_password=lambda: password.encode())
        env = dict(os.environ, OPENHAI_QA_STATE=str(root), OPENHAI_TRIAL_PORT=str(PORT),
                   WEB_TEST_ADMIN_PASSWORD=password)
        subprocess.run([sys.executable, "-B", str(Path(__file__).with_name("trial_accounts.py"))],
                       env=env, check=True)
        ctx = ssl.create_default_context(cafile=str(root / "config/tls/fullchain.pem"))
        admin = Browser(ctx)
        admin.call("account", dict(action="login", username="admin", password=password))
        check_storage(admin, ctx)
        new_password = secrets.token_urlsafe(24)
        trial.provision(root, project, rotate=True, read_password=lambda: new_password.encode())
        admin.call("admin", status=401)
        admin.call("account", dict(action="login", username="admin", password=password), status=401)
        trial.compose(root, project, "stop")
        trial.start(root, project, load=False, read_password=lambda: sys.exit("unexpected reinitialization"))
        admin.call("account", dict(action="login", username="admin", password=new_password))
        accounts = admin.call("admin")["users"]
        assert len([u for u in accounts if u["admin"]]) == 1
        assert any(u["username"] == "QuotaTest" and u["papers"] == 1 for u in accounts)
        print("PASS offline administrator password rotation, session revocation and restart")
    finally:
        if (root / "config/trial").is_file() and (root / ".env").is_file():
            trial.compose(root, project, "down", "--volumes")


if __name__ == "__main__":
    if os.environ.get("OPENHAI_QA") != "disposable" or not __debug__:
        sys.exit("Requires OPENHAI_QA=disposable and Python assertions")
    with tempfile.TemporaryDirectory(dir=ROOT.parent) as folder:
        check(Path(folder))
