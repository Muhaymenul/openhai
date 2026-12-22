"""Offline, same-release backup. Restore only a trusted archive to a NEW project."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
from pathlib import PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
VOLUMES = {"documents": "1000", "database": "70", "sessions": "10001"}
IMAGE = "openhai15/web:release"


def docker(*args):
    return subprocess.check_output(["docker", *args], cwd=ROOT, text=True).strip()


def hash_file(path):
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(block)
    return value.hexdigest()


def verify(path):
    manifest = json.loads((path / "manifest.json").read_text("ascii"))
    if manifest.get("format") != "openhai15-pg18-amd64-v1" or set(manifest["sha256"]) != set(VOLUMES):
        raise ValueError("备份版本或卷清单不符。")
    for key, digest in manifest["sha256"].items():
        archive = path / (key + ".tar")
        if not archive.is_file() or archive.is_symlink() or hash_file(archive) != digest:
            raise ValueError("卷校验失败 " + key)
        with tarfile.open(archive, "r:") as stream:
            for member in stream:
                name = PurePosixPath(member.name)
                if name.is_absolute() or ".." in name.parts or not (member.isfile() or member.isdir()):
                    raise ValueError("备份包含不支持的文件类型或路径。")
        print("OK", key, archive.stat().st_size, "bytes", digest)


def check_project(project, restore):
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", project):
        raise ValueError("项目名格式无效。")
    if docker("ps", "-q", "--filter", "label=com.docker.compose.project=" + project):
        raise ValueError("请先停止该项目的全部服务，确保没有写入。")
    present = set(docker("volume", "ls", "-q").splitlines())
    for key in VOLUMES:
        name = project + "_" + key
        if restore:
            if name in present:
                raise ValueError("拒绝覆盖已有卷 " + name)
        else:
            if name not in present:
                raise ValueError("缺少数据卷 " + name)
            labels = json.loads(docker("volume", "inspect", "--format", "{{json .Labels}}", name))
            if labels.get("com.docker.compose.project") != project or labels.get("com.docker.compose.volume") != key:
                raise ValueError("卷不属于目标项目。")
            if docker("ps", "-q", "--filter", "volume=" + name):
                raise ValueError("卷仍在使用 " + name)


def transfer(project, path, restore):
    if restore:
        verify(path)
    check_project(project, restore)
    if restore:
        docker("compose", "-p", project, "run", "--no-deps", "--rm", "volumes")
    else:
        path.mkdir(mode=0o700, parents=True, exist_ok=False)
    hashes = {}
    for key, uid in VOLUMES.items():
        archive = path / (key + ".tar")
        mount = f"type=volume,src={project}_{key},dst=/vol,volume-nocopy"
        command = ["docker", "run", "--rm", "--pull=never", "--network=none",
                   "--read-only", "--security-opt=no-new-privileges", "--cap-drop=ALL",
                   "--user", f"{uid}:{uid}", "--entrypoint", "tar", "--mount"]
        if restore:
            with archive.open("rb") as stream:
                subprocess.run(command + [mount, "-i", IMAGE, "-C", "/vol",
                               "--no-same-owner", "-xpf", "-"], stdin=stream, check=True)
        else:
            with archive.open("xb") as stream:
                subprocess.run(command + [mount + ",readonly", IMAGE, "-C", "/vol",
                               "-cf", "-", "."], stdout=stream, check=True)
            hashes[key] = hash_file(archive)
    if not restore:
        manifest = {"format": "openhai15-pg18-amd64-v1", "sha256": hashes}
        (path / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="ascii")
        verify(path)
    print("完成。请另行保管或还原同一次部署的 .env 和 config，再启动服务。")


def main():
    parser = argparse.ArgumentParser(description="教研阅记 · 停机备份与恢复")
    parser.add_argument("action", choices=["save", "verify", "restore"])
    parser.add_argument("path", type=Path)
    marker = ROOT / "config/trial"
    trial = marker.read_text("ascii") if marker.is_file() else None
    parser.add_argument("--project", default=trial or os.environ.get("COMPOSE_PROJECT_NAME", "openhai"))
    args = parser.parse_args()
    if args.action == "verify":
        verify(args.path)
    else:
        if trial and args.project != trial:
            raise ValueError("公开测试版必须使用原部署的独立项目名，请核对 config/trial。")
        transfer(args.project, args.path, args.action == "restore")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, tarfile.TarError, subprocess.SubprocessError) as exc:
        sys.exit(f"备份操作未完成。{exc}")

