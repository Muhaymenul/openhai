"""Run from removable Windows media. Keep deployment secrets on the user's computer."""
from argparse import ArgumentParser
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace
import webbrowser

if __package__:
    from . import setup
else:
    import setup


def docker_ready():
    try:
        result = subprocess.run(["docker", "info", "--format", "{{.OSType}}"],
                                timeout=6, capture_output=True)
    except subprocess.TimeoutExpired:
        return False
    if result.returncode:
        return False
    if result.stdout.strip() != b"linux":
        raise ValueError("请在 Docker Desktop 的菜单中切换到 Linux 容器，再次双击启动。")
    return True


def ensure_docker(start=True):
    print("正在检查 Docker Desktop…", flush=True)
    if not shutil.which("docker"):
        raise ValueError("未找到 Docker Desktop。请先安装并完成首次设置，选择 Linux 容器，再双击启动。")
    context = subprocess.check_output(["docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
                                      timeout=15, text=True).strip()
    if not context.startswith("npipe:////./pipe/"):
        raise ValueError("当前 Docker 连接未指向本机。请在 Docker Desktop 中选择本机 Linux 引擎。")
    if not docker_ready():
        if not start:
            raise ValueError("无法连接 Docker。如需暂停容器，请先打开 Docker Desktop，再双击停止。")
        locations = [Path(os.environ["ProgramFiles"]) / "Docker/Docker/Docker Desktop.exe",
                     Path(os.environ["LOCALAPPDATA"]) / "Programs/DockerDesktop/Docker Desktop.exe"]
        desktop = next((exe for exe in locations if exe.is_file()), None)
        print("正在启动 Docker Desktop。首次使用请根据 Docker 窗口的提示完成设置。", flush=True)
        launch = [str(desktop)] if desktop else ["docker", "desktop", "start"]
        subprocess.Popen(launch, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        deadline = time.monotonic() + 180
        while not docker_ready():
            if time.monotonic() >= deadline:
                raise ValueError("Docker 等待超时。请手动打开 Docker Desktop，确认引擎已就绪后再启动。")
            time.sleep(2)
    result = subprocess.run(["docker", "compose", "version"], capture_output=True, timeout=15)
    if result.returncode:
        raise ValueError("未找到 Docker Compose，请检查 Docker Desktop 安装。")


def refresh_tools(target):
    """Keep the maintenance commands current, without touching the saved Compose file or secrets."""
    folder = target / "deploy"
    folder.mkdir(exist_ok=True)
    for name in ("backup.py", "setup.py"):
        source = setup.ROOT / "deploy" / name
        live = folder / name
        if live.is_file() and live.read_bytes() == source.read_bytes():
            continue
        with tempfile.TemporaryDirectory(dir=folder) as temp:
            pending = Path(temp) / name
            shutil.copyfile(source, pending)
            os.replace(pending, live)


def run(action, target, project="openhai-web", password_source=setup.password_bytes, port=18443, show=True):
    if action == "stop":
        if not (target / ".env").is_file():
            raise ValueError("本机尚未初始化。")
        subprocess.run(["docker", "compose", "-p", project, "-f", "docker-compose.yml", "stop"],
                       cwd=target, check=True)
        print("已停止教研阅记。论文、笔记和会话仍保留在本机。")
        return
    if (target / ".env").is_file():
        site, username = setup.installed_address(target, public=False)
        loaded = setup.ensure_images(target)
    else:
        if (target / "config").exists():
            raise ValueError("配置不完整，请先检查本机备份。")
        setup.check_new_project(project)
        loaded = setup.load_images()
        target.mkdir(exist_ok=True, parents=True, mode=0o700)
        if os.name == "nt":
            setup.secure_windows(target)
        (target / "deploy").mkdir(exist_ok=True)
        for name in ["docker-compose.yml", "deploy/initialize.sql", "deploy/nginx.conf.template"]:
            shutil.copyfile(setup.ROOT / name, target / name)
        shutil.copytree(setup.ROOT / "examples", target / "examples", dirs_exist_ok=True)
        settings = SimpleNamespace(public=False, host=None, port=port, cert=None, key=None, username="reader")
        setup.initialize(settings, target, password_source)
        site, username = setup.installed_address(target, public=False)
    print("本机服务配置目录", target, flush=True)
    refresh_tools(target)
    setup.start_services(target, project, loaded)
    print(f"教研阅记已就绪。账号 {username}。本机演示使用自签证书。\n浏览器入口 {site}")
    if show and not webbrowser.open(site):
        input("请复制上方地址到浏览器打开。按回车关闭此窗口。")


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("action", choices=["start", "stop"])
    options = parser.parse_args()
    try:
        ensure_docker(start=options.action == "start")
        run(options.action, Path(os.environ["LOCALAPPDATA"]) / "OpenHaiWeb")
    except (EOFError, KeyboardInterrupt):
        sys.exit("已取消。")
    except ValueError as exc:
        sys.exit(f"未完成。{exc}")
    except (OSError, subprocess.SubprocessError) as exc:
        sys.exit(f"请检查 Docker Desktop 和本机存储权限，再次尝试。{exc}")

