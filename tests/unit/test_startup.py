"""Launcher tests use synthetic configs and fake Docker calls only."""
import contextlib
import hashlib
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from deploy import local, setup


class Launcher(unittest.TestCase):
    def setUp(self):
        stack = contextlib.ExitStack()
        self.addCleanup(stack.close)
        self.root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        (self.root / "deploy").mkdir()
        for script in ("setup.py", "backup.py"):
            (self.root / "deploy" / script).write_text("# sample", encoding="ascii")
        self.output = stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
        self.bundle = self.root / "fixture.tar"
        self.bundle.write_bytes(b"fixture")
        self.digest = hashlib.sha256(b"fixture").hexdigest()
        self.bundle.with_suffix(".sha256").write_text(self.digest, encoding="ascii")
        stack.enter_context(patch.object(setup, "ARCHIVE", self.bundle))
        stack.enter_context(patch.object(setup, "ROOT", self.root))
        self.calls = stack.enter_context(patch.object(subprocess, "run"))
        self.query = stack.enter_context(patch.object(subprocess, "check_output"))
        self.popen = stack.enter_context(patch.object(subprocess, "Popen"))
        self.browser = stack.enter_context(patch.object(local.webbrowser, "open", return_value=True))
        self.calls.return_value = SimpleNamespace(returncode=0, stdout="web\nengine\ngateway\ndb\n")
        self.query.return_value = b""
        self.classroom = SimpleNamespace(command="classroom")

    def fixture(self, host="localhost", port=18515):
        bind = "127.0.0.1" if host == "localhost" else "0.0.0.0"
        config = self.root / "config"
        (config / "auth").mkdir(parents=True)
        (config / "tls").mkdir()
        (config / "tls/fullchain.pem").touch()
        (config / "tls/privkey.pem").touch()
        (config / "model.env").touch()
        (config / "auth/users").write_text("reader:placeholder", encoding="ascii")
        (config / "nginx.conf").write_text(f"  server_name {host};\n", encoding="utf8")
        (self.root / ".env").write_text(f"BIND_IP={bind}\nHTTPS_PORT={port}\n", encoding="ascii")

    def test_existing_classroom_reuses_login_and_displays_only_share_url(self):
        self.fixture("demo.example.org", 443)
        with patch("builtins.input", side_effect=AssertionError):
            setup.launch_server(self.classroom)
        self.assertIn("https://demo.example.org/workspace", self.output.getvalue())
        self.assertNotIn("placeholder", self.output.getvalue())
        self.assertNotIn("-p", self.calls.call_args.args[0])

    def test_old_local_tools_update_without_replacing_custom_compose(self):
        target = self.root / "old"
        (target / "deploy").mkdir(parents=True)
        (target / "deploy/setup.py").write_text("# old", encoding="ascii")
        (target / "docker-compose.yml").write_text("name: custom", encoding="ascii")
        local.refresh_tools(target)
        self.assertEqual((target / "deploy/setup.py").read_text(), "# sample")
        self.assertEqual((target / "deploy/backup.py").read_text(), "# sample")
        self.assertEqual((target / "docker-compose.yml").read_text(), "name: custom")

    def test_classroom_prompts_for_files_not_key_content(self):
        custom = self.root / "school certs"
        custom.mkdir()
        cert, key = custom / "fullchain.pem", custom / "privkey.pem"
        cert.touch()
        key.touch()
        with patch("builtins.input", side_effect=["https://Test.Example.org/", str(cert), str(key)]):
            args = setup.classroom_options()
        self.assertEqual(setup.domain_and_port(args), ("test.example.org", 443))
        self.assertEqual((args.cert, args.key), (cert, key))

    def gateway_fixture(self, host, port):
        self.fixture(host, port)
        authority = host if port == 443 else f"{host}:{port}"
        old = ('"__AUTHORITY__" 1;\n"https://__AUTHORITY__" same;\nserver_name __HOST__;\n'
               'proxy_redirect http://localhost:3000/ https://__AUTHORITY__/;\n')
        live = self.root / "config/nginx.conf"
        rendered = old.replace("__AUTHORITY__", authority).replace("__HOST__", host)
        live.write_bytes(rendered.replace("\n", "\r\n").encode())
        (self.root / "deploy/nginx.conf.template").write_bytes((old + "# classroom\n").encode())
        digest = patch.object(setup, "LEGACY_GATEWAY_SHA256", hashlib.sha256(old.encode()).hexdigest())
        digest.start()
        self.addCleanup(digest.stop)
        return live, rendered

    def test_gateway_rebinds_only_once_for_stock_local_configuration(self):
        live, rendered = self.gateway_fixture("localhost", 18515)
        with patch.object(setup, "grant") as grant:
            setup.start_services(self.root, "test")
            setup.start_services(self.root, "test")
        self.assertEqual(live.read_bytes(), (rendered + "# classroom\n").encode())
        grant.assert_called_once()
        self.assertEqual(grant.call_args.args[1:], (101, 0o640))
        commands = [call.args[0] for call in self.calls.call_args_list]
        self.assertEqual(len(commands), 3)
        self.assertEqual(commands[0][-1], "web")
        self.assertEqual(commands[1][-3:], ["--no-deps", "--force-recreate", "gateway"])
        self.assertNotIn("--force-recreate", commands[2])

    def test_customized_gateway_is_preserved(self):
        live, _ = self.gateway_fixture("demo.example.org", 443)
        custom = live.read_bytes() + b"# user edit\r\n"
        live.write_bytes(custom)
        setup.start_services(self.root)
        self.assertEqual(live.read_bytes(), custom)
        self.calls.assert_called_once()
        self.assertNotIn("--force-recreate", self.calls.call_args.args[0])

    def test_gateway_rebind_retries_after_interrupted_start(self):
        live, rendered = self.gateway_fixture("demo.example.org", 443)
        with patch.object(setup, "grant"):
            self.calls.side_effect = [None, subprocess.CalledProcessError(1, "up")]
            with self.assertRaises(ValueError):
                setup.start_services(self.root)
            self.calls.side_effect = None
            setup.start_services(self.root)
        self.assertEqual(live.read_text("utf8"), rendered + "# classroom\n")
        self.assertEqual(self.calls.call_args.args[0][-1], "gateway")
        self.assertFalse((self.root / "config/gateway-rebind").exists())

    def test_classroom_cannot_publish_local_workspace(self):
        self.fixture()
        with self.assertRaisesRegex(ValueError, "本机配置"):
            setup.launch_server(self.classroom)
        self.calls.assert_not_called()

    def test_first_use_refuses_existing_volumes(self):
        self.query.return_value = b"openhai-web_database\n"
        with self.assertRaisesRegex(ValueError, "数据卷"):
            local.run("start", self.root)
        self.calls.assert_not_called()

    def test_wrong_password_confirmation_retries_inline(self):
        with patch.object(sys.stdin, "isatty", return_value=True), \
                patch.object(setup.getpass, "getpass", side_effect=["short", "short", "a" * 16, "a" * 16]):
            self.assertEqual(setup.password_bytes(), b"a" * 16)
        self.assertNotIn("a" * 16, self.output.getvalue())

    def test_windows_updates_once_then_uses_existing_saved_port(self):
        self.fixture()
        with patch.dict(os.environ, {"BIND_IP": "0.0.0.0", "HTTPS_PORT": "443"}):
            local.run("start", self.root)
            local.run("start", self.root)
        self.browser.assert_called_with("https://localhost:18515/workspace")
        imports = [entry for entry in self.calls.call_args_list if "load" in entry.args[0]]
        self.assertEqual(len(imports), 1)
        env = self.calls.call_args.kwargs["env"]
        self.assertNotIn("BIND_IP", env)
        self.assertNotIn("HTTPS_PORT", env)
        self.assertEqual((self.root / "config/auth/users").read_text(), "reader:placeholder")

    def test_missing_images_trigger_reimport(self):
        self.fixture()
        setup.start_services(self.root, "test", self.digest)
        self.calls.return_value = SimpleNamespace(returncode=1, stdout="")
        self.assertEqual(setup.ensure_images(self.root), self.digest)
        self.assertEqual(self.calls.call_args.args[0], ["docker", "image", "load"])

    def test_corrupt_new_bundle_preserves_installed_config(self):
        self.fixture()
        self.bundle.with_suffix(".sha256").write_text("0" * 64)
        with self.assertRaisesRegex(ValueError, "校验失败"):
            local.run("start", self.root)
        self.assertTrue((self.root / ".env").exists())
        self.calls.assert_not_called()
        self.browser.assert_not_called()

    def test_no_browser_when_start_fails(self):
        self.fixture()
        with patch.object(setup, "ensure_images", return_value=None):
            self.calls.side_effect = subprocess.CalledProcessError(1, "up")
            with self.assertRaisesRegex(ValueError, "端口"):
                local.run("start", self.root)
        self.browser.assert_not_called()

    def test_auto_start_waits_until_docker_ready(self):
        self.query.return_value = "npipe:////./pipe/dockerDesktopLinuxEngine"
        with patch.dict(os.environ, {"ProgramFiles": str(self.root), "LOCALAPPDATA": str(self.root)}), \
                patch.object(local.shutil, "which", return_value="docker"), \
                patch.object(local, "docker_ready", side_effect=[False, False, True]), \
                patch.object(local.time, "sleep") as wait:
            local.ensure_docker()
        self.popen.assert_called_once()
        wait.assert_called_once()

    def test_stop_will_not_boot_desktop(self):
        self.query.return_value = "npipe:////./pipe/docker_engine"
        with patch.object(local.shutil, "which", return_value="docker"), \
                patch.object(local, "docker_ready", return_value=False), self.assertRaises(ValueError):
            local.ensure_docker(start=False)
        self.popen.assert_not_called()

    def test_remote_context_is_rejected(self):
        self.query.return_value = "ssh://example.invalid"
        with patch.object(local.shutil, "which", return_value="docker"), self.assertRaises(ValueError):
            local.ensure_docker()
        self.calls.assert_not_called()


if __name__ == "__main__":
    unittest.main(verbosity=2)
