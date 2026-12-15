"""Run from the project root with Python 3.10+."""
import contextlib
import io
import os
from pathlib import Path
import secrets
import shutil
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from deploy import setup


class Deployment(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / "deploy").mkdir()
        shutil.copy(ROOT / "deploy/nginx.conf.template", self.root / "deploy")
        self.args = SimpleNamespace(public=False, host=None, port=None, cert=None, key=None, username="reader")

    def test_default_loopback(self):
        self.assertEqual(setup.domain_and_port(self.args), ("localhost", 18443))

    def test_public_requires_domain_and_certificate_pair(self):
        self.args.public = True
        with self.assertRaises(ValueError):
            setup.domain_and_port(self.args)

    def test_domain_and_port_rules(self):
        self.args.public = True
        self.args.cert, self.args.key = "chain", "key"
        for value in ("", "single-label", "read.example.org/path", "team.localhost", "a.example.org:8443"):
            self.args.host = value
            with self.assertRaises(ValueError):
                setup.domain_and_port(self.args)
        self.args.host = "Read.Example.ORG"
        self.assertEqual(setup.domain_and_port(self.args), ("read.example.org", 443))
        self.args.port = 65536
        with self.assertRaises(ValueError):
            setup.domain_and_port(self.args)

    def test_credentials(self):
        password = secrets.token_urlsafe(32)
        self.assertEqual(setup.validate_password(password, password), password.encode())
        for first, second in (("short", "short"), (password, "other"), ("a"*129, "a"*129)):
            with self.assertRaises(ValueError):
                setup.validate_password(first, second)

    def test_refuses_overwrite(self):
        path = self.root / ".env"
        path.write_text("existing", encoding="ascii")
        with self.assertRaises(ValueError):
            setup.initialize(self.args, self.root)
        self.assertEqual(path.read_bytes(), b"existing")

    def test_partial_failure_cleans_only_new_state(self):
        with patch.object(setup, "tls_files", side_effect=ValueError("fixture")), \
                patch.object(setup.os, "geteuid", return_value=0, create=True):
            with self.assertRaisesRegex(ValueError, "fixture"):
                setup.initialize(self.args, self.root, lambda: secrets.token_bytes(24))
        self.assertFalse((self.root / "config").exists())
        self.assertFalse((self.root / ".env").exists())
        self.assertTrue((self.root / "deploy").exists())

    def test_checksum_failure_never_imports(self):
        fake = self.root / "test.tar"
        fake.write_bytes(b"fixture")
        fake.with_suffix(".sha256").write_text("0"*64, encoding="ascii")
        with patch.object(setup, "ARCHIVE", fake), patch.object(setup.subprocess, "run") as run:
            with self.assertRaises(ValueError):
                setup.load_images()
            run.assert_not_called()

    @unittest.skipUnless(os.name == "nt" or os.geteuid() == 0, "requires permission to set service groups")
    def test_actual_initialization(self):
        password = secrets.token_urlsafe(32)
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            setup.initialize(self.args, self.root, lambda: password.encode())
        config = self.root / "config"
        values = dict(line.split("=", 1) for line in (self.root / ".env").read_text().splitlines())
        self.assertEqual(values["BIND_IP"], "127.0.0.1")
        tokens = [values[k] for k in ("DB_ADMIN_PASSWORD", "DB_PASSWORD", "RPC_TOKEN")]
        self.assertEqual(len(set(tokens)), 3)
        for token in tokens:
            self.assertRegex(token, "^[0-9a-f]{64}$")
            self.assertNotIn(token, output.getvalue())
        self.assertNotIn(password, output.getvalue())
        self.assertTrue((config / "auth/users").read_text().startswith("reader:$6$"))
        self.assertNotIn(password, (config / "auth/users").read_text())
        self.assertIn("PAPERFLOW_LLM_API_KEY=\n", (config / "model.env").read_text())
        self.assertNotIn("__AUTHORITY__", (config / "nginx.conf").read_text(encoding="utf8"))
        original = (config / "tls/fullchain.pem").read_bytes()
        with contextlib.redirect_stdout(io.StringIO()):
            setup.renew(self.root)
        self.assertNotEqual(original, (config / "tls/fullchain.pem").read_bytes())
        self.assertIn(values["RPC_TOKEN"], (self.root / ".env").read_text())

    @unittest.skipUnless(os.name == "nt" or os.geteuid() == 0, "requires permission to set service groups")
    def test_generate_public_config_and_check_domain(self):
        setup.openssl(self.root, "req", "-x509", "-nodes", "-newkey", "rsa:2048",
                      "-subj", "/CN=read.example.org", "-addext", "subjectAltName=DNS:read.example.org",
                      "-days", "2", "-out", "chain.pem", "-keyout", "key.pem")
        self.args.public = True
        self.args.cert, self.args.key = self.root/"chain.pem", self.root/"key.pem"
        self.args.host = "other.example.org"
        with self.assertRaises(ValueError):
            setup.initialize(self.args, self.root, lambda: secrets.token_urlsafe(32).encode())
        self.assertFalse((self.root/"config").exists())
        self.args.host = "read.example.org"
        with contextlib.redirect_stdout(io.StringIO()):
            setup.initialize(self.args, self.root, lambda: secrets.token_urlsafe(32).encode())
        self.assertIn("HTTPS_PORT=443", (self.root/".env").read_text())
        self.assertIn("https://read.example.org", (self.root/"config/nginx.conf").read_text(encoding="utf8"))
        with self.assertRaises(ValueError):
            setup.renew(self.root)
        with contextlib.redirect_stdout(io.StringIO()):
            setup.renew(self.root, self.args.cert, self.args.key)


if __name__ == "__main__":
    unittest.main(verbosity=2)

