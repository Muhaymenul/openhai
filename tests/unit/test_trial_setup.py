"""Isolated trial launcher tests. No filesystem changes, Docker or network required."""

from contextlib import ExitStack, redirect_stdout
from io import StringIO
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from deploy import trial

ROOT = Path("mock-trial-root")
PROJECT = "openhai-trial-qa"
PASSWORD = "qa Test 2026 中英文".encode()


class Provision(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.output = stack.enter_context(redirect_stdout(StringIO()))
        self.process = stack.enter_context(patch.object(subprocess, "run"))
        self.read = Mock(return_value=PASSWORD)

    def provision(self, **kwargs):
        return trial.provision(ROOT, PROJECT, read_password=self.read, **kwargs)

    def test_name_normalization_and_reserved_names(self):
        self.assertEqual(trial.valid_name("  Ａdmin_李-1.  "), "Admin_李-1.")
        for name in ("", "ab", "a" * 33, "OwNeR", "ｏｗｎｅｒ", "a b", "bad'name", "a/b", "a\nb"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                trial.valid_name(name)

    def test_digest_matches_web_login_and_stays_off_command_line(self):
        # UTF-8 password, ASCII hex salt, scrypt N=32768/r=8/p=3/dkLen=32.
        salt = "000102030405060708090a0b0c0d0e0f"
        digest = salt + ".14388181a252e92a2ed70dad55754a60daa68f430778a297f0b3307dc552f3a4"
        self.process.side_effect = [Mock(stdout=b"\n"), Mock(stdout=b"Admin\n")]
        with patch.object(trial.secrets, "token_hex", side_effect=[salt, "b" * 32]):
            self.assertEqual(self.provision(username="Ａdmin"), "Admin")
        self.read.assert_called_once_with()
        call = self.process.call_args
        sql = call.kwargs["input"].decode()
        self.assertIn("INSERT INTO openhai_identity.accounts", sql)
        self.assertIn(f"'Admin','admin','{digest}',true", sql)
        self.assertNotIn(PASSWORD.decode(), sql)
        for value in (PASSWORD.decode(), digest):
            self.assertNotIn(value, " ".join(call.args[0]))
            self.assertNotIn(value, self.output.getvalue())

    def test_invalid_user_or_password_never_writes(self):
        with patch.object(trial, "query", return_value="") as query:
            with self.assertRaises(ValueError):
                self.provision(username="owner")
            self.read.assert_not_called()
            for password in (b"too-short", b" " * 12, b"q" * 129, b"abc\n" * 5):
                with self.subTest(length=len(password)), self.assertRaises(ValueError):
                    self.read.return_value = password
                    self.provision(username="admin")
            self.assertTrue(all(c.args[2].startswith("SELECT") for c in query.call_args_list))

    def test_existing_admin_is_reused_without_changing_password(self):
        with patch.object(trial, "query", return_value="Current") as query:
            self.assertEqual(self.provision(username="Other"), "Current")
            self.assertEqual(query.call_count, 1)
            self.assertTrue(query.call_args.args[2].startswith("SELECT"))
        self.read.assert_not_called()

    def test_name_conflict_never_promotes_a_member(self):
        with patch.object(trial, "query", side_effect=["", ""]) as query:
            with self.assertRaises(ValueError):
                self.provision(username="ExistingStudent")
            self.assertEqual(query.call_count, 2)
            sql = query.call_args.args[2]
            self.assertIn("ON CONFLICT DO NOTHING RETURNING username", sql)
            self.assertNotIn("UPDATE", sql)

    def test_rotation_requires_admin_and_revokes_sessions_after_locking_account(self):
        with patch.object(trial, "query", return_value=""):
            with self.assertRaises(ValueError):
                self.provision(rotate=True)
            self.read.assert_not_called()
        with patch.object(trial, "query", side_effect=["Current", "Current"]) as query:
            self.assertEqual(self.provision(rotate=True, username="Other"), "Current")
            sql = " ".join(query.call_args.args[2].split())
            self.assertTrue(sql.startswith("BEGIN; UPDATE openhai_identity.accounts SET digest="))
            self.assertIn("WHERE admin RETURNING username; DELETE FROM openhai_identity.sessions", sql)
            self.assertIn("SELECT id FROM openhai_identity.accounts WHERE admin", sql)
            self.assertTrue(sql.endswith("COMMIT;"))
            self.assertNotIn("Other", sql)


class TrialMode(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(redirect_stdout(StringIO()))
        self.files = {}
        stack.enter_context(patch.object(Path, "is_file", autospec=True, side_effect=self.files.__contains__))
        stack.enter_context(patch.object(Path, "read_text", autospec=True,
                                        side_effect=lambda path, *args, **kwargs: self.files[path]))
        stack.enter_context(patch.object(Path, "mkdir", autospec=True))
        self.compose = stack.enter_context(patch.object(trial, "compose"))
        self.provision = stack.enter_context(patch.object(trial, "provision", return_value="admin"))
        self.fixture()

    def fixture(self, host="localhost", port=19516):
        authority = host if port == 443 else f"{host}:{port}"
        bind = "127.0.0.1" if host == "localhost" else "0.0.0.0"
        self.files[ROOT / "config/trial"] = PROJECT
        self.files[ROOT / ".env"] = (f"COMPOSE_PROJECT_NAME={PROJECT}\nCOMPOSE_PROFILES=trial\n"
                                     f"OPENHAI_ACCESS=public-test\nBIND_IP={bind}\nHTTPS_PORT={port}\n")
        self.files[ROOT / "config/nginx.conf"] = (f"server_name {host};\nauth_basic off;\n"
                                                  f'"https://{authority}" same;\n"{authority}" 1;\n')

    def test_preview_and_public_are_separate(self):
        self.assertEqual(trial.verify(ROOT, PROJECT, False), "https://localhost:19516/workspace")
        with self.assertRaises(ValueError):
            trial.verify(ROOT, PROJECT, True)
        self.fixture("read.example.org", 443)
        self.assertEqual(trial.verify(ROOT, PROJECT, True), "https://read.example.org/workspace")
        with self.assertRaises(ValueError):
            trial.verify(ROOT, PROJECT, False)
        self.fixture("read.example.org", 8443)
        with self.assertRaises(ValueError):
            trial.verify(ROOT, PROJECT, True)

    def test_missing_or_mismatched_marker_blocks_startup(self):
        for marker in (None, "openhai", "openhai-trial-other"):
            with self.subTest(marker=marker):
                if marker is None:
                    del self.files[ROOT / "config/trial"]
                else:
                    self.files[ROOT / "config/trial"] = marker
                with self.assertRaises(ValueError):
                    trial.start(ROOT, PROJECT, load=False)
        self.compose.assert_not_called()
        self.provision.assert_not_called()

    def test_wrong_environment_or_gateway_fails_closed(self):
        for path, old, new in (
            (".env", PROJECT, "openhai"),
            (".env", "PROFILES=trial", "PROFILES=legacy"),
            (".env", "public-test", "group"),
            (".env", "127.0.0.1", "0.0.0.0"),
            (".env", "HTTPS_PORT=19516", "HTTPS_PORT=19516\nHTTPS_PORT=19516"),
            ("config/nginx.conf", "auth_basic off;", 'auth_basic "OpenHai";'),
            ("config/nginx.conf", '"https://localhost:19516"', '"https://localhost:19517"'),
            ("config/nginx.conf", '"localhost:19516" 1;', '"localhost:19517" 1;'),
        ):
            with self.subTest(field=old):
                self.fixture()
                self.files[ROOT / path] = self.files[ROOT / path].replace(old, new)
                with self.assertRaises(ValueError):
                    trial.start(ROOT, PROJECT, load=False)
        self.compose.assert_not_called()
        self.provision.assert_not_called()

    def test_failed_mode_probe_never_starts_gateway(self):
        self.compose.side_effect = [None, subprocess.CalledProcessError(1, "probe")]
        with self.assertRaises(subprocess.CalledProcessError):
            trial.start(ROOT, PROJECT, load=False)
        self.assertIn("openTest===true", self.compose.call_args.args[-1])
        self.provision.assert_not_called()
        self.assertFalse(any("gateway" in c.args for c in self.compose.call_args_list))

    def test_provision_failure_never_starts_gateway(self):
        self.provision.side_effect = ValueError("conflicting username")
        with self.assertRaisesRegex(ValueError, "conflicting"):
            trial.start(ROOT, PROJECT, load=False)
        self.assertFalse(any("gateway" in c.args for c in self.compose.call_args_list))


if __name__ == "__main__":
    unittest.main(verbosity=2)
