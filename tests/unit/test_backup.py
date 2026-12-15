"""Filesystem-only regression tests. Docker is mocked."""
import contextlib
import io
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from deploy import backup


class RecoveryPolicy(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dest = Path(temp.name)

    def fixtures(self, special=None):
        hashes = {}
        for name in backup.VOLUMES:
            path = self.dest / (name + ".tar")
            with tarfile.open(path, "w") as output:
                info = tarfile.TarInfo("./example")
                if special == name:
                    info.type = tarfile.SYMTYPE
                    info.linkname = "another"
                output.addfile(info)
            hashes[name] = backup.hash_file(path)
        manifest = {"format": "openhai15-pg18-amd64-v1", "sha256": hashes}
        (self.dest / "manifest.json").write_text(json.dumps(manifest))

    def test_complete(self):
        self.fixtures()
        with contextlib.redirect_stdout(io.StringIO()):
            backup.verify(self.dest)

    def test_interrupted_copy(self):
        self.fixtures()
        (self.dest / "documents.tar").write_bytes(b"short")
        with self.assertRaises(ValueError), patch.object(backup, "docker") as docker:
            backup.transfer("test", self.dest, True)
        docker.assert_not_called()

    def test_reject_links_before_import(self):
        self.fixtures("documents")
        with self.assertRaises(ValueError):
            backup.verify(self.dest)

    def test_no_live_backups(self):
        with patch.object(backup, "docker", return_value="running"), self.assertRaises(ValueError):
            backup.check_project("qa", False)

    def test_existing_volume_is_never_replaced(self):
        with patch.object(backup, "docker", side_effect=["", "qa_database"]), self.assertRaises(ValueError):
            backup.check_project("qa", True)


if __name__ == "__main__":
    unittest.main(verbosity=2)

