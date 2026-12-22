"""Self-registration edition. The only administrator is provisioned locally by the operator."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import unicodedata
import webbrowser

if __package__:
    from . import local, setup
else:
    import local
    import setup

PROJECT = "openhai-trial"
PORT = 19443


def compose(root, project, *args, **kwargs):
    if not re.fullmatch(r"openhai-trial(?:-[a-z0-9]+)?", project):
        raise ValueError("公开测试项目名无效。")
    env = {k: v for k, v in os.environ.items() if not k.startswith("COMPOSE_") and k not in {
        "BIND_IP", "HTTPS_PORT", "DB_ADMIN_PASSWORD", "DB_PASSWORD", "RPC_TOKEN", "OPENHAI_ACCESS"}}
    return subprocess.run(["docker", "compose", "-p", project, "--env-file", ".env", "-f",
                           "docker-compose.yml", "--profile", "trial", *args],
                          cwd=root, env=env, check=True, **kwargs)


def query(root, project, sql):
    # No password, API key or credential digest in a command line.
    command = 'PGPASSWORD="$APP_PASSWORD" exec psql -X -w -qAt -v ON_ERROR_STOP=1 -h 127.0.0.1 -U jiaoyan -d jiaoyan'
    result = compose(root, project, "exec", "-T", "db", "sh", "-ec", command,
                     input=sql.encode(), stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return result.stdout.decode("utf8").strip()


def valid_name(name):
    name = unicodedata.normalize("NFKC", name.strip())
    if not re.fullmatch(r"[\u3400-\u4dbf\u4e00-\u9fffA-Za-z0-9_.-]{3,32}", name) or name.lower() == "owner":
        raise ValueError("管理员用户名需为 3–32 个中文、英文、数字或 _ . - 字符，请保留 owner 给旧版资料。")
    return name


def provision(root, project, *, rotate=False, username=None, read_password=setup.password_bytes):
    current = query(root, project, "SELECT username FROM openhai_identity.accounts WHERE admin;")
    if current and not rotate:
        return current
    if rotate and not current:
        raise ValueError("还没有管理员，请先完成首次启动。")
    if current:
        name = valid_name(current)
    else:
        name = valid_name(username or input("首次设置管理员用户名 [admin]：").strip() or "admin")
    print(f"请为管理员 {name} 设置独立密码，勿使用数据库密码。", flush=True)
    raw = read_password()
    setup.validate_password(raw.decode("utf8"), raw.decode("utf8"))
    salt = secrets.token_hex(16)
    digest = salt + "." + hashlib.scrypt(raw, salt=salt.encode("ascii"), n=32768, r=8, p=3,
                                        dklen=32, maxmem=64 * 1024 * 1024).hex()
    if rotate:
        sql = f"""BEGIN;
        UPDATE openhai_identity.accounts SET digest='{digest}' WHERE admin RETURNING username;
        DELETE FROM openhai_identity.sessions WHERE account IN
          (SELECT id FROM openhai_identity.accounts WHERE admin);
        COMMIT;"""
    else:
        # Only validated identifiers and random hex are interpolated in the stdin payload.
        sql = f"""INSERT INTO openhai_identity.accounts(id,username,normalized,digest,admin)
          VALUES ('{secrets.token_hex(16)}','{name}','{name.lower()}','{digest}',true)
          ON CONFLICT DO NOTHING RETURNING username;"""
    if query(root, project, sql) != name:
        raise ValueError("该名称已存在。重新运行启动命令并选择其他名称，已有账户不会被提升。")
    return name


def verify(root, project, public):
    marker = root / "config/trial"
    if not marker.is_file() or marker.read_text("ascii") != project:
        raise ValueError("请选择独立的公开测试目录。不能把原有本机或小组版直接对外开放。")
    lines = (root / ".env").read_text("ascii").splitlines()
    params = dict(line.split("=", 1) for line in lines if "=" in line)
    if (len(lines) != len(params) or params.get("COMPOSE_PROJECT_NAME") != project or
            params.get("COMPOSE_PROFILES") != "trial" or params.get("OPENHAI_ACCESS") != "public-test"):
        raise ValueError("测试模式或项目名与配置不符，已停止。")
    nginx = (root / "config/nginx.conf").read_text("utf8")
    match = re.search(r"^\s*server_name ([a-z0-9.-]+);", nginx, re.M)
    if not match or "auth_basic off;" not in nginx:
        raise ValueError("测试版网关配置不完整。")
    host = match.group(1)
    if (public != (host != "localhost") or
            params.get("BIND_IP") != ("0.0.0.0" if public else "127.0.0.1")):
        raise ValueError("禁止原地切换公网与本机模式，请检查部署目录。")
    if public:
        setup.public_host(host)
    port = int(params["HTTPS_PORT"])
    if not 1 <= port <= 65535 or (public and port != 443):
        raise ValueError("监听端口无效。")
    authority = host if port == 443 else f"{host}:{port}"
    if f'"https://{authority}" same;' not in nginx or f'"{authority}" 1;' not in nginx:
        raise ValueError("网关域名与端口不一致。")
    return f"https://{authority}/workspace"


def start(root, project, *, public=False, settings=None, read_password=setup.password_bytes,
          username=None, load=True):
    if (root / ".env").is_file():
        url = verify(root, project, public)
        loaded = setup.ensure_images(root) if load else None
    else:
        if (root / "config").exists():
            raise ValueError("配置不完整，请先检查备份。")
        if settings is None:
            settings = setup.classroom_options() if public else argparse.Namespace(
                public=False, host=None, port=PORT, key=None, cert=None, username="admin")
        if public != settings.public:
            raise ValueError("启动模式与安装参数不一致。")
        setup.domain_and_port(settings)
        setup.check_new_project(project)
        loaded = setup.ensure_images(root) if load else None
        setup.initialize(settings, root, trial_project=project)
        url = verify(root, project, public)
    if loaded:
        ids = setup.image_ids()
        if not ids:
            raise ValueError("请重新导入完整运行镜像。")
        (root / "config/loaded-images").write_text("\n".join([loaded, *ids]), encoding="ascii")
    (root / "backups/online").mkdir(parents=True, mode=0o700, exist_ok=True)
    common = ("up", "-d", "--no-build", "--wait", "--wait-timeout", "180")
    print("等待数据库与应用就绪…", flush=True)
    compose(root, project, *common, "web")
    # Never publish a gateway in front of an old image without the new account controls.
    probe = ("fetch('http://127.0.0.1:3000/api/research/account').then(r=>r.json())"
             ".then(x=>process.exit(x.openTest===true?0:1))")
    compose(root, project, "exec", "-T", "web", "node", "-e", probe)
    name = provision(root, project, username=username, read_password=read_password)
    if setup.upgrade_gateway(root, trial_url=url):
        compose(root, project, *common, "--no-deps", "snapshots")
        compose(root, project, *common, "--no-deps", "--force-recreate", "gateway")
        (root / "config/gateway-rebind").unlink(missing_ok=True)
    else:
        compose(root, project, *common, "--no-deps", "snapshots", "gateway")
    print(f"教研阅记已启动。管理员 {name}\n访问地址 {url}")
    if not public:
        print("当前为本机预览，自签证书仅供此设备验证。")
    else:
        print("请先完成外部 HTTPS 访问和注册测试，再分享网址。请勿分享管理员口令。")
    return url


def windows_copy(root):
    root.mkdir(parents=True, exist_ok=True)
    if not (root / ".env").exists():
        setup.secure_windows(root)
    (root / "deploy").mkdir(exist_ok=True)
    for item in ("docker-compose.yml", "deploy/initialize.sql", "deploy/nginx.conf.template",
                 "deploy/snapshots.sh", "deploy/backup.py", "deploy/setup.py"):
        shutil.copyfile(setup.ROOT / item, root / item)
    shutil.copytree(setup.ROOT / "examples", root / "examples", dirs_exist_ok=True)


def main():
    parser = argparse.ArgumentParser(description="教研阅记 · 自主注册与管理后台")
    parser.add_argument("command", choices=["public", "preview", "stop", "admin-password"])
    args = parser.parse_args()
    root = setup.ROOT
    if os.name == "nt":
        if args.command == "public":
            raise ValueError("公网模式请在独立 Linux 服务器上运行。")
        local.ensure_docker(start=args.command != "stop")
        root = Path(os.environ["LOCALAPPDATA"]) / "OpenHaiTrial"
        if args.command == "preview":
            # Check the saved instance before updating any deployment files.
            if (root / ".env").exists():
                verify(root, PROJECT, False)
            elif (root / "config").exists():
                raise ValueError("公开测试版配置不完整，请从备份找回 .env 和 config。")
            windows_copy(root)
    if args.command in ("stop", "admin-password"):
        if not (root / "config/trial").is_file() or (root / "config/trial").read_text("ascii") != PROJECT:
            raise ValueError("此处没有公开测试版实例。")
        if args.command == "stop":
            compose(root, PROJECT, "stop")
            print("已停止。数据库、研究资料和备份均已保留。")
        else:
            provision(root, PROJECT, rotate=True)
            print("管理员密码已更新，旧登录已撤销。")
        return
    url = start(root, PROJECT, public=args.command == "public")
    if os.name == "nt":
        if not webbrowser.open(url):
            input("请复制上方地址到浏览器打开。按回车关闭此窗口。")


if __name__ == "__main__":
    try:
        main()
    except (EOFError, KeyboardInterrupt):
        sys.exit("已取消。重新启动可继续设置。")
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as exc:
        sys.exit(f"操作未完成。{exc}")
