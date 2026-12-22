"""Build-independent first run, certificate validation and local service control."""
import argparse
import csv
import datetime as dt
import getpass
import hashlib
import hmac
import os
from pathlib import Path
import re
import secrets
import shutil
import ssl
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "images" / "openhai-linux-amd64.tar"
WEB_IMAGE = "openhai15/web:release"
IMAGES = [WEB_IMAGE, "openhai15/engine:release", "openhai15/gateway:release", "openhai15/postgres:18"]
LEGACY_GATEWAY_SHA256 = "6dd2803d6ac144d48362d80df357710612ff6a5e749c9f2f5edeb5a9821b58d7"


def bundle_digest():
    checksum = ARCHIVE.with_suffix(".sha256")
    if not checksum.is_file() or not ARCHIVE.is_file():
        raise ValueError("请用完整发行包启动。images 目录需同时包含镜像包 .tar 和校验文件 .sha256。")
    fields = checksum.read_text("ascii").split()
    if not fields or not re.fullmatch("[a-fA-F0-9]{64}", fields[0]):
        raise ValueError("镜像校验文件格式有误，请重新复制 images 目录。")
    return fields[0].lower()


def load_images():
    expected = bundle_digest()
    print("正在核对并导入运行文件，首次启动或版本更新需要稍等。", flush=True)
    with ARCHIVE.open("rb") as f:
        digest = hashlib.sha256()
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(chunk)
        if not hmac.compare_digest(digest.hexdigest(), expected):
            raise ValueError("镜像校验失败，请重新复制发行包中的 images 目录。")
        f.seek(0)
        subprocess.run(["docker", "image", "load"], stdin=f, check=True)
    return expected


def image_ids():
    result = subprocess.run(["docker", "image", "inspect", "--format", "{{.Id}}", *IMAGES],
                            capture_output=True, text=True)
    ids = result.stdout.splitlines()
    if result.returncode or len(ids) != len(IMAGES):
        return []
    return ids


def ensure_images(root):
    """Fast path on unchanged installs. Never accept a changed digest without verifying the archive."""
    marker = root / "config" / "loaded-images"
    if not ARCHIVE.exists() and not ARCHIVE.with_suffix(".sha256").exists():
        ids = image_ids()
        if ids and (not marker.exists() or marker.read_text("ascii").splitlines()[1:] == ids):
            return  # Manual source builds and local copies without the archive.
        raise ValueError("缺少运行镜像，请从含 images 目录的完整发行包启动。")
    digest = bundle_digest()
    if marker.is_file():
        ids = image_ids()
        if ids and marker.read_text("ascii").splitlines() == [digest, *ids]:
            return
    return load_images()


def upgrade_gateway(root, *, trial_url=None):
    """Migrate only an exact, rendered copy of the previous stock gateway."""
    live = root / "config/nginx.conf"
    pending = root / "config/gateway-rebind"
    if live.is_symlink() or not live.is_file():
        return False
    current = live.read_text("utf8")
    if pending.is_file() and pending.read_text("ascii") == hashlib.sha256(current.encode()).hexdigest():
        return True  # An interrupted run installed the new file but did not rebind the gateway.
    site = trial_url or installed_address(root)[0]
    authority = site.removeprefix("https://").removesuffix("/workspace")
    host = authority.partition(":")[0]
    if "__HOST__" in current or "__AUTHORITY__" in current:
        return False
    original = (current.replace(f"https://{authority}", "https://__AUTHORITY__")
                       .replace(f'"{authority}" 1;', '"__AUTHORITY__" 1;')
                       .replace(f"server_name {host};", "server_name __HOST__;"))
    # Only update a byte-for-byte stock config for this access mode.
    previous = {
        LEGACY_GATEWAY_SHA256, "3fff03a180f0f747a2eb5eb0fadc2121d7f52f5055cb3c779726ffcce5db62ba",
        "87807727da857959076b16836645f96bfc515ddc0fecf419cb3230156905b9ad",
    }
    if trial_url:
        previous = {"443f539cfe09325e46df42c4af776de505ce68a2a24054633321bcf42b86725e"}
    if hashlib.sha256(original.encode()).hexdigest() not in previous:
        return False
    template = (ROOT / "deploy/nginx.conf.template").read_text("utf8")
    if "__AUTHORITY__" not in template or "__HOST__" not in template:
        raise ValueError("新版网关模板缺少域名占位，已保留原有配置。")
    if trial_url:
        template = trial_gateway(template)
    updated = template.replace("__AUTHORITY__", authority).replace("__HOST__", host)
    if updated == current:
        return False
    with tempfile.TemporaryDirectory(dir=live.parent) as temporary:
        fresh = Path(temporary) / "nginx.conf"
        fresh.write_bytes(updated.encode())
        grant(fresh, 101, 0o640)
        pending.write_text(hashlib.sha256(updated.encode()).hexdigest(), encoding="ascii")
        os.replace(fresh, live)
    print("已更新默认网关配置，正在刷新课堂访问入口。", flush=True)
    return True


def start_services(root, project=None, loaded=None):
    if loaded:
        ids = image_ids()
        if not ids:
            raise ValueError("运行镜像不完整，请检查发行包版本。")
        marker = root / "config" / "loaded-images"
        marker.write_text("\n".join([loaded, *ids]), encoding="ascii")
    print("正在等待数据库、阅读器和研究服务就绪…", flush=True)
    # Stale shell settings must not expose a loopback install or change DB credentials.
    env = os.environ.copy()
    for key in ("BIND_IP", "HTTPS_PORT", "DB_ADMIN_PASSWORD", "DB_PASSWORD", "RPC_TOKEN",
                "COMPOSE_FILE", "COMPOSE_PROFILES", "OPENHAI_ACCESS", "COMPOSE_ENV_FILES", "COMPOSE_DISABLE_ENV_FILE"):
        env.pop(key, None)
    # Servers keep the project's name from Compose, including COMPOSE_PROJECT_NAME in .env.
    compose = ["docker", "compose"]
    if project is not None:
        compose += ["-p", project, "--env-file", ".env", "-f", "docker-compose.yml"]
    up = [*compose, "up", "-d", "--no-build", "--wait", "--wait-timeout", "180"]
    try:
        if upgrade_gateway(root):
            # A single-file bind mount can still refer to the old inode after os.replace.
            subprocess.run([*up, "web"], cwd=root, env=env, check=True)
            subprocess.run([*up, "--no-deps", "--force-recreate", "gateway"], cwd=root, env=env, check=True)
            (root / "config/gateway-rebind").unlink(missing_ok=True)
        else:
            subprocess.run(up, cwd=root, env=env, check=True)
    except subprocess.CalledProcessError as exc:
        raise ValueError("服务未能启动。请检查端口是否被占用、Docker 可用内存与磁盘空间。"
                         "请保留原有配置和数据卷，排除问题后再次启动。") from exc


def check_new_project(project):
    existing = subprocess.check_output(["docker", "volume", "ls", "-q", "--filter",
                                        "label=com.docker.compose.project=" + project])
    if existing.strip():
        raise ValueError("检测到同名数据卷。请从备份找回对应的 .env 和 config，避免生成错误的数据库密码。")


def installed_address(root, public=None):
    """Read the effective, non-secret access details from generated files."""
    config = root / "config"
    if (config / "trial").exists():
        raise ValueError("公开测试实例请通过 deploy/trial.py 启动。")
    if not all((config / f).is_file() for f in ("nginx.conf", "auth/users", "model.env",
                                                 "tls/fullchain.pem", "tls/privkey.pem")):
        raise ValueError("配置不完整，请从备份找回 config 文件夹，避免覆盖现有数据。")
    match = re.search(r"^\s*server_name ([a-z0-9.-]+);", (config / "nginx.conf").read_text("utf8"), re.M)
    if not match:
        raise ValueError("无法确认网关域名，请检查 config/nginx.conf。")
    host = match.group(1)
    private = host == "localhost"
    if public is True and private:
        raise ValueError("这是本机配置。请在服务器上的新目录中部署课堂版，避免意外公开本机资料。")
    if public is False and not private:
        raise ValueError("本机启动器只支持 localhost，不能启动对外服务。")
    settings = dict(re.findall(r"^(HTTPS_PORT|BIND_IP)=([0-9.]+)$", (root / ".env").read_text("ascii"), re.M))
    port = int(settings.get("HTTPS_PORT", "0"))
    if not (1 <= port <= 65535) or settings.get("BIND_IP") != ("127.0.0.1" if private else "0.0.0.0"):
        raise ValueError("网关模式与 .env 中的地址或端口不匹配。")
    username = (config / "auth/users").read_text("ascii").partition(":")[0]
    if not re.fullmatch(r"[a-zA-Z0-9_.-]{1,48}", username):
        raise ValueError("请检查登录账户配置。")
    authority = host if port == 443 else f"{host}:{port}"
    return f"https://{authority}/workspace", username


def classroom_options():
    print("请准备已指向此服务器的域名、完整证书链和未加密的 PEM 私钥。证书已放在默认位置时直接回车。")
    answer = input("课堂域名，如 read.example.org：").strip().lower()
    host = public_host(answer.removeprefix("https://").rstrip("/"))
    args = argparse.Namespace(public=True, host=host, port=443, username="reader")
    directory = Path("/etc/letsencrypt/live") / host
    for field, prompt, filename in (("cert", "证书链", "fullchain.pem"), ("key", "私钥", "privkey.pem")):
        default = directory / filename
        path = Path(input(f"{prompt}文件路径 [{default}]：").strip() or default)
        if not path.is_file():
            raise ValueError(f"未找到{prompt}文件，请核对路径。")
        setattr(args, field, path)
    return args


def launch_server(args):
    classroom = args.command == "classroom"
    if (ROOT / ".env").is_file():
        if not classroom and (args.public or args.host or args.cert or args.key or
                              args.port is not None or args.username != "reader"):
            raise ValueError("已存在配置，请直接运行 start。切换访问方式需要独立部署目录和项目名。")
        site, username = installed_address(ROOT, public=True if classroom else None)
        loaded = ensure_images(ROOT)
    else:
        if (ROOT / "config").exists():
            raise ValueError("缺少 .env，请先检查配置备份。")
        if classroom:
            args = classroom_options()
        domain_and_port(args)
        check_new_project(os.environ.get("COMPOSE_PROJECT_NAME", "openhai"))
        loaded = load_images()
        initialize(args, ROOT)
        site, username = installed_address(ROOT)
    start_services(ROOT, loaded=loaded)
    print(f"教研阅记已启动。用户名 {username}\n访问地址 {site}")
    if classroom:
        print("请先在外部浏览器确认登录和证书正常，再把上述地址发给组员，密码另行告知。")


def public_host(name):
    name = name.lower()
    label = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    if (len(name) > 253 or not re.fullmatch(rf"(?:{label}\.)+[a-z]{{2,63}}", name)
            or name.endswith(".localhost")):
        raise ValueError("请输入完整域名，不带协议、路径或端口。")
    return name


def domain_and_port(args):
    if args.public:
        if not args.host or not args.cert or not args.key:
            raise ValueError("公网模式请同时提供 --host、--cert 和 --key。")
        name = public_host(args.host)
    else:
        if args.host or args.cert or args.key:
            raise ValueError("指定外部域名或证书时需要 --public。")
        name = "localhost"
    port = args.port if args.port is not None else (443 if args.public else 18443)
    if not 1 <= port <= 65535:
        raise ValueError("端口应在 1 至 65535 之间。")
    return name, port


def password_bytes():
    if not sys.stdin.isatty():
        raise ValueError("请在交互终端中设置登录密码。")
    while True:
        first = getpass.getpass("设置登录密码，至少 12 个字符，输入时不显示：")
        again = getpass.getpass("再次输入密码：")
        try:
            return validate_password(first, again)
        except ValueError as exc:
            print(exc, "请重新输入，或按 Ctrl+C 取消。")


def validate_password(first, again):
    raw = first.encode("utf8")
    if not first.strip() or len(first) < 12 or len(raw) > 128 or not first.isprintable():
        raise ValueError("密码需要至少 12 个可打印字符，最长 128 字节。")
    if not hmac.compare_digest(raw, again.encode("utf8")):
        raise ValueError("两次输入的密码不同。")
    return raw


def openssl(directory, *args, data=b""):
    exe = shutil.which("openssl")
    git = shutil.which("git")
    if not exe and os.name == "nt" and git:
        candidate = Path(git).resolve().parents[1] / "usr/bin/openssl.exe"
        if candidate.is_file():
            exe = str(candidate)
    # Keep the private key and password out of argv, logs and shell history.
    command = [exe] if exe else [
        "docker", "run", "--rm", "--pull=never", "--network", "none", "-i",
        "--read-only", "--user=0:0", "--cap-drop=ALL", "--security-opt=no-new-privileges",
        "--mount", f"type=bind,source={directory},target=/tls", "-w", "/tls",
        "--entrypoint", "openssl", WEB_IMAGE,
    ]
    result = subprocess.run([*command, *args], cwd=directory, input=data, capture_output=True)
    if result.returncode:
        raise ValueError(f"证书工具处理 {args[0]} 失败。请核对证书格式，或先导入应用镜像。")
    return result.stdout.strip()


def tls_files(folder, host, args):
    cert, key = folder / "fullchain.pem", folder / "privkey.pem"
    if args.public:
        shutil.copyfile(args.cert, cert)
        shutil.copyfile(args.key, key)
        ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER).load_cert_chain(cert, key, password=lambda: "")
        match = openssl(folder, "x509", "-in", cert.name, "-noout", "-checkhost", host)
        if b"does match certificate" not in match:
            raise ValueError("域名和证书不匹配。")
        dates = openssl(folder, "x509", "-in", cert.name, "-noout", "-dates").decode("ascii")
        bounds = dict(item.split("=", 1) for item in dates.splitlines())
        now = dt.datetime.now(dt.timezone.utc).timestamp()
        if not ssl.cert_time_to_seconds(bounds["notBefore"]) <= now < ssl.cert_time_to_seconds(bounds["notAfter"]):
            raise ValueError("证书未生效或已过期。")
    else:
        openssl(folder, "req", "-x509", "-sha256", "-newkey", "rsa:3072", "-nodes",
                "-days", "30", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
                "-keyout", key.name, "-out", cert.name)
    return cert, key


def secure_windows(folder):
    account = subprocess.check_output(["whoami.exe", "/user", "/fo", "csv", "/nh"])
    sid = next(csv.reader([account.decode("ascii", "replace").strip()]))[-1]
    if not re.fullmatch("S-1-[0-9-]+", sid):
        raise ValueError("无法读取 Windows 账户 SID。")
    subprocess.run(["icacls.exe", str(folder), "/inheritance:r", "/grant:r",
                    f"*{sid}:(OI)(CI)F", "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F"],
                   check=True, capture_output=True)


def grant(path, gid, mode):
    if os.name == "posix":
        os.chown(path, -1, gid)
        path.chmod(mode)


def trial_gateway(rendered):
    # Only a new, explicitly selected installation can omit the shared password.
    old = '        auth_basic "OpenHai";\n        auth_basic_user_file /run/auth/users;'
    if rendered.count(old) != 1:
        raise ValueError("公开测试网关模板不匹配。")
    rendered = rendered.replace("__Host-OpenHai=", "__Host-OpenHaiTrial=")
    return rendered.replace(old, '        auth_basic off;\n        add_header X-Robots-Tag "noindex, nofollow" always;')


def initialize(args, root=ROOT, password_source=password_bytes, *, trial_project=None):
    host, port = domain_and_port(args)
    if not re.fullmatch(r"[a-zA-Z0-9_.-]{1,48}", args.username):
        raise ValueError("用户名可使用英文字母、数字、点、下划线与连字符，最长 48 位。")
    config, env = root / "config", root / ".env"
    if os.path.lexists(config) or os.path.lexists(env):
        raise ValueError("检测到已有配置，初始化已取消。现有实例请用 docker compose up -d --no-build --wait。")
    if os.name == "posix" and os.geteuid() != 0:
        raise ValueError("在 Linux 上请用 sudo 运行初始化以设置服务组权限。")
    if trial_project and not re.fullmatch(r"openhai-trial(?:-[a-z0-9]+)?", trial_project):
        raise ValueError("无效的公开测试项目名。")
    password = None if trial_project else password_source()
    authority = host if port == 443 else f"{host}:{port}"
    template = (root / "deploy/nginx.conf.template").read_text("utf8")
    if "__AUTHORITY__" not in template or "__HOST__" not in template:
        raise ValueError("网关模板缺少域名占位。")
    rendered = template.replace("__AUTHORITY__", authority).replace("__HOST__", host)
    if trial_project:
        rendered = trial_gateway(rendered)
    config.mkdir(mode=0o700)
    try:
        if os.name == "nt":
            secure_windows(config)
        tls = config / "tls"
        auth = config / "auth"
        tls.mkdir(mode=0o700)
        auth.mkdir(mode=0o700)
        cert, key = tls_files(tls, host, args)
        users = auth / "users"
        if trial_project:
            (config / "trial").write_text(trial_project, encoding="ascii")
            users.touch()
        else:
            hashed = openssl(tls, "passwd", "-6", "-stdin", data=password + b"\n")
            if not re.fullmatch(rb"\$6\$[./A-Za-z0-9]{1,16}\$[./A-Za-z0-9]{86}", hashed):
                raise ValueError("密码摘要格式错误。")
            users.write_bytes(args.username.encode("ascii") + b":" + hashed + b"\n")
        nginx = config / "nginx.conf"
        nginx.write_bytes(rendered.encode("utf8"))
        model = config / "model.env"
        model.write_bytes(b"PAPERFLOW_LLM_PROVIDER=openai\nPAPERFLOW_LLM_BASE_URL=\n"
                          b"PAPERFLOW_LLM_DEFAULT_MODEL=\nPAPERFLOW_LLM_API_KEY=\n")
        grant(model, 10001, 0o640)
        for folder in (auth, tls):
            grant(folder, 101, 0o750)
        for path in (cert, key, nginx, users):
            grant(path, 101, 0o640)
        pending = config / "install.env"
        with os.fdopen(os.open(pending, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600),
                       "w", newline="\n", encoding="ascii") as stream:
            stream.write(f"BIND_IP={'0.0.0.0' if args.public else '127.0.0.1'}\nHTTPS_PORT={port}\n")
            if trial_project:
                stream.write(f"COMPOSE_PROJECT_NAME={trial_project}\nCOMPOSE_PROFILES=trial\nOPENHAI_ACCESS=public-test\n")
            for name in ("DB_ADMIN_PASSWORD", "DB_PASSWORD", "RPC_TOKEN"):
                stream.write(f"{name}={secrets.token_hex(32)}\n")
        if os.name == "nt":
            pending.rename(env)
        else:
            os.link(pending, env)
            pending.unlink()
    except BaseException:
        if os.path.lexists(env) and (config / "install.env").exists() and os.path.samefile(env, config / "install.env"):
            env.unlink()
        shutil.rmtree(config)
        raise
    if not trial_project:
        print(f"初始化完成。账号 {args.username}，启动后访问 https://{authority}/workspace")


def renew(root=ROOT, cert=None, key=None):
    """Prepare and validate the pair before installing it. Restart the gateway after success."""
    config = root / "config"
    rendered = (config / "nginx.conf").read_text("utf8")
    match = re.search(r"^\s*server_name ([a-z0-9.-]+);", rendered, re.M)
    if not match:
        raise ValueError("无法确认现有网关域名。")
    host = match.group(1)
    args = argparse.Namespace(public=host != "localhost", host=None if host == "localhost" else host,
                              cert=cert, key=key, port=None)
    domain_and_port(args)
    live = config / "tls"
    with tempfile.TemporaryDirectory(dir=config) as folder:
        tmp = Path(folder)
        fresh = tls_files(tmp, host, args)
        for part in fresh:
            grant(part, 101, 0o640)
        old = tmp / "previous.pem"
        os.replace(live / fresh[0].name, old)
        try:
            for part in fresh:
                os.replace(part, live / part.name)
        except BaseException:
            os.replace(old, live / fresh[0].name)
            raise
    print("证书已更新。请重启 gateway 服务以生效。")


def owner_code(root):
    secret = re.search(r"^RPC_TOKEN=([0-9a-f]{64})$", (root / ".env").read_text("ascii"), re.M)
    if not secret:
        raise ValueError("请先启动工作区，在实际配置目录执行本命令。")
    return hmac.new(secret.group(1).encode(), b"openhai/owner/1", hashlib.sha256).hexdigest()


def main():
    parser = argparse.ArgumentParser(description="教研阅记 · Web 部署管理")
    cmds = parser.add_subparsers(dest="command", required=True)
    cmds.add_parser("owner-code", help="仅管理员在本机查看旧资料领取码")
    cmds.add_parser("load", help="校验并导入 Linux AMD64 镜像")
    cmds.add_parser("classroom", help="首次按提示部署 HTTPS 课堂服务，之后直接启动并显示小组网址")
    rotation = cmds.add_parser("renew", help="更新现有实例的证书，不更改登录和数据")
    rotation.add_argument("--cert", type=Path)
    rotation.add_argument("--key", type=Path)
    cmds.add_parser("stop", help="停止服务并保留数据")
    for action in ("init", "start"):
        sub = cmds.add_parser(action, help="生成独立配置" if action == "init" else "首次安装或启动已有实例")
        sub.add_argument("--public", action="store_true")
        sub.add_argument("--host")
        sub.add_argument("--port", type=int)
        sub.add_argument("--cert", type=Path)
        sub.add_argument("--key", type=Path)
        sub.add_argument("--username", default="reader")
    args = parser.parse_args()
    if args.command == "owner-code":
        print("仅用于首次注册 owner，严禁转发或录屏。")
        print(owner_code(ROOT))
    elif args.command == "load":
        load_images()
    elif args.command == "renew":
        renew(cert=args.cert, key=args.key)
    elif args.command == "init":
        initialize(args)
    elif args.command == "stop":
        subprocess.run(["docker", "compose", "stop"], cwd=ROOT, check=True)
    else:
        launch_server(args)


if __name__ == "__main__":
    try:
        main()
    except (EOFError, KeyboardInterrupt):
        sys.exit("已取消。")
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        sys.exit(f"操作未完成。{exc}")

