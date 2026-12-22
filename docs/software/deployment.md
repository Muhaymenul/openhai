# 教研阅记部署与恢复手册

[返回首页](../../README.md) · [课堂快速上手](classroom.md) · [架构](architecture.md) · [验收](../../tests/reports/验收报告.md)

## 自主注册与管理控制台

新建班级测试站请先看[公开测试版部署、备份与恢复](public-test.md)。Windows 双击「启动公开测试版.cmd」。Linux 在独立空目录部署全包，运行 `sudo python3 -B deploy/trial.py public`。该模式使用独立的 `openhai-trial` 项目名和管理员账号。**下文的小组口令、旧资料认领及更换恢复项目名仅适用于原版。**

## 1　原版的安装方式

| 情况 | 首次运行 | 配置和数据 |
| --- | --- | --- |
| 小组成员 | 打开组长给的 HTTPS 网址，通过小组认证后注册或登录个人账户 | 组员只需浏览器。论文、笔记和会话按账户保存，模型可稍后配置 |
| Windows 本机体验 | 双击根目录「启动教研阅记.cmd」，自动检查并按需启动 Docker Desktop | 本机 `%LOCALAPPDATA%\OpenHaiWeb` 存配置及示例。Docker 项目名 `openhai-web` |
| Linux 服务器，带离线镜像 | 在项目根目录执行 `sudo python3 -B deploy/setup.py classroom` | 部署根目录 `.env` 与 `config/` 存配置。默认项目名 `openhai` |
| 仅有源码 | 先执行第 3 节 | 同上。手工构建后用 `init` 和 Compose 启动 |

准备 x86-64 主机、Python 3.10+、支持 `up --wait` 的 Docker Compose v2 和 Linux 容器。建议试用起步 2 核、6 GiB 内存、10 GiB 可用盘，另给 PDF 和备份预留空间。源码构建另配充足内存与磁盘。此建议来自服务限额和构建开销估算，未经最小配置压测。宿主机安装 OpenSSL 3 可简化证书操作。没有本机 OpenSSL 时脚本可使用已导入的 Web 镜像。

**组员首次进入分两步。** 浏览器弹窗使用 HTTP Basic 用户名（默认 `reader`）和小组口令。进入网页后点「注册账户」，自选 3–32 位用户名，支持中文、英文字母、数字和 `_ . -`，设置独立的 12–128 位密码，点击「注册并进入」。以后在网页使用个人用户名和密码登录。`owner` 专供管理员接管旧资料，普通组员请选择其他名称。

持有网关口令的人可以注册。请仅向获准测试的组员分发网址和小组凭据，勿将密码写入链接。个人会话有效期 12 小时。请先保存笔记与作答，再从个人账户退出。退出会影响同一浏览器的其他标签页并清理未提交草稿。浏览器还可能记住网关凭据，公用电脑请使用独立的隐私窗口，用完关闭全部隐私窗口。成员共用主机和服务容量，部署方仍有权维护数据卷与备份。

## 2　原版首次部署到公网

1. 在专用服务器新建仅管理员可写的本地目录，例如 `/opt/openhai`。复制干净发行包，保留 `images` 和 `examples`。不要把 Windows 的 `.env`、`config`、旧数据库、私有论文或 API Key 混入新包。生产目录应使用支持 Linux 权限的本地磁盘。
2. 将真实域名解析到服务器，获得与域名匹配的 PEM 格式完整证书链、未加密的私钥。限制私钥文件权限。对外业务入口只开放 443，维护端口限管理员。不要暴露 3000、5432、17437、Docker 控制端口。不要使用应用目录作为静态网站目录。研究服务保持默认的账号校验，禁止在公网实例中启用 `RESEARCH_ALLOW_UNSCOPED=1`。
3. 在部署根目录执行 `sudo python3 -B deploy/setup.py classroom`，按提示填写域名、完整证书链与私钥的文件路径。默认位置为 `/etc/letsencrypt/live/域名/fullchain.pem` 和 `privkey.pem`。该命令不会申请证书。首次会验证归档的 SHA-256，再导入四个镜像。按提示输入两次长度至少 12 个字符、最长 128 字节的独立密码。为兼容浏览器 Basic 登录，建议使用密码管理器生成较长的随机 ASCII 密码。

   如需自行指定端口、用户名或一次写好所有参数，请改用以下命令完成首装。已经执行课堂启动命令时，无需再次运行这段首装命令。

```sh
cd /opt/openhai
sudo python3 -B deploy/setup.py start --public --host read.example.org \
  --cert /etc/letsencrypt/live/read.example.org/fullchain.pem \
  --key /etc/letsencrypt/live/read.example.org/privkey.pem
sudo docker compose ps -a
```

4. 浏览器访问 `https://read.example.org/workspace`，替换成实际域名。默认用户名 `reader`，首装可加 `--username group1`。脚本检查域名、证书时间及密钥配对，**公信链需在外部浏览器另行确认**。必须通过正常信任校验再输入凭据。手工输入网址时使用 HTTPS，本配置不提供 HTTP 重定向或自动签发。若用 `--port 9443`，网址和防火墙都要使用该端口。
5. 检查 `gateway`、`web`、`engine`、`db` 四个服务均为 healthy。一次性准备卷的 `volumes` 正常退出码为 0。用两个独立的浏览器配置文件注册甲、乙两个普通账号。甲导入一篇合成论文并保存批注、笔记，乙应查不到甲的论文或会话。甲重新登录后应能打开原文并看到标记。通过后再使用获准的材料。

本机 Linux 演示可省略 `--public` 及域名证书参数。默认仅监听 `127.0.0.1:18443`，本机临时自签证书有效期 30 天。Windows 本机启动器使用同一地址。核对证书时，可打开 `%LOCALAPPDATA%\OpenHaiWeb\config\tls\fullchain.pem` 查看本机生成证书。无需对系统或浏览器全局关闭证书验证。

### 已有配置及升级

```sh
sudo python3 -B deploy/setup.py stop
sudo python3 -B deploy/setup.py start
```

公网站点也可重复执行 `sudo python3 -B deploy/setup.py classroom`，服务就绪后会显示组员网址和账号。本机配置不会由此转换为公网配置。服务器原先手工指定过 `-p` 项目名时，每次都请传入同一个名称，例如 `sudo env COMPOSE_PROJECT_NAME=openhai-restored python3 -B deploy/setup.py classroom`。省略原项目名会导致看到不同的数据卷。不要删除 `.env` 重置账号，这会丢失数据库凭据。

**升级顺序。** 先按第 5 节停机备份，保留原版本镜像、`.env`、`config/` 和三个卷。更新程序与 `images`，沿用原项目名执行新版启动命令。启动器会按归档校验值、已加载版本和本机镜像 ID 判断是否需要重新导入。Windows 请从**新版发行目录**双击启动。原本机配置和 Compose 文件保留，实际配置目录中的 `deploy/setup.py`、`deploy/backup.py` 会更新。数据库跨大版本升级另行规划，此处恢复工具限同版本。

**网关迁移。** 新版启动器只自动更新能识别的旧版默认 `config/nginx.conf`，并重建网关以刷新文件挂载。手工定制的站点请在开放前对照[新版模板](../../deploy/nginx.conf.template)合并设置，保留域名、端口、TLS 和 Basic 认证。`__HOST__` 替换为域名，`__AUTHORITY__` 替换为域名及非默认端口。重点检查个人会话 Cookie 的筛选与透传、`X-Session-Tag`、网关固定写入的 `X-OpenHai-Gateway: 1`、账户接口限流及来源校验。保留原文件权限。仅重启可能仍挂载旧文件，手动合并后在配置目录重建网关。

- Linux 执行 `sudo docker compose up -d --no-build --no-deps --force-recreate --wait gateway`。
- Windows 执行 `docker compose -p openhai-web up -d --no-build --no-deps --force-recreate --wait gateway`。

### 管理员接管升级前的资料

旧文献、笔记和会话沿用原数据库位置与原目录，只有 `owner` 账户可通过网页访问。普通成员注册后进入各自的工作区。全新实例无需认领旧资料即可注册普通账号。旧实例首次认领时，确认已启用新版服务，然后在**该实例实际配置目录**用本机终端执行以下命令。只选对应平台的一组。

Linux 示例，替换为实际含 `.env` 和 `config/` 的目录。

```sh
cd /opt/openhai
sudo python3 -B deploy/setup.py owner-code
```

Windows 本机启动器示例，使用 PowerShell。

```powershell
Set-Location "$env:LOCALAPPDATA\OpenHaiWeb"
python -B deploy/setup.py owner-code
```

通过网关后点「注册账户」，用户名填 `owner`，设置个人密码，在出现的「管理员认领码」框内填入终端显示的认领码。**请勿转发、截图或在投影时执行。** 已注册的 `owner` 直接用个人密码登录。此命令读取该实例 `.env` 生成认领码，不能重置密码。Windows 发行包目录与实际配置目录通常不同。

在原浏览器、原站点登录 `owner` 后，若出现「发现旧版草稿」，建议先「导出备份」，再「恢复旧版草稿」并逐项保存。已有同名新稿会保留。浏览器内的草稿未进入数据库卷备份。

## 3　从源码构建

运行环境的镜像拉取策略为 `never`。没有离线归档时，在具备网络条件的 Linux x86-64 Docker 主机上进入根目录，执行下列命令。PostgreSQL 18.7 使用本次交付的上游摘要，Web 与研究服务分别安装锁定的应用依赖。系统包升级随软件源变化，重新构建后要重跑测试。

```sh
pg=public.ecr.aws/docker/library/postgres@sha256:4239b4eefbca93fc6c8acc998198c6fdccfdf74d1c05f4aebf882998bdc01411
docker pull "$pg"
docker tag "$pg" openhai15/postgres:18
docker build -t openhai15/web:release code/frontend
docker build -f code/backend/Dockerfile -t openhai15/engine:release code
docker build -f deploy/gateway.Dockerfile -t openhai15/gateway:release deploy
```

构建完成后，选择一种启动方式。公开测试版首次启动使用独立的空配置目录和数据卷，已有实例先按[备份与恢复](public-test.md#备份和恢复)操作。使用离线包启动过的实例请继续使用配套的新镜像归档升级。

| 使用场景 | 在仓库根目录执行 |
| --- | --- |
| 公开测试版本机预览 | `python3 -B deploy/trial.py preview`，Windows 可双击「启动公开测试版.cmd」 |
| 公开测试版 Linux 服务器 | `sudo python3 -B deploy/trial.py public`，按[部署步骤](public-test.md#放到服务器上)设置证书和管理员 |
| 停止公开测试版并保留数据 | 用与启动相同的权限执行 `python3 -B deploy/trial.py stop` |

若需使用带小组口令的原版，在空目录准备上述源码和镜像后执行以下命令。

```sh
sudo python3 -B deploy/setup.py init --public --host read.example.org \
  --cert /etc/letsencrypt/live/read.example.org/fullchain.pem \
  --key /etc/letsencrypt/live/read.example.org/privkey.pem
sudo docker compose up -d --no-build --wait --wait-timeout 180
```

本机源码试用可将含 `init` 的命令精简到 `sudo python3 -B deploy/setup.py init`。源码构建与运行须指向同一个 Docker 引擎。不要将未验证的新构建覆盖到旧包。要在新发行目录重新生成离线归档，先创建空 `images` 目录，再用 `docker image save -o images/openhai-linux-amd64.tar openhai15/web:release openhai15/engine:release openhai15/gateway:release openhai15/postgres:18`，随后在该目录运行 `sha256sum openhai-linux-amd64.tar > openhai-linux-amd64.sha256`。同目录校验文件用于检查复制损坏，分发方应另行通过可信渠道提供校验值。

## 4　模型接入与证书维护

### 组员配置个人 API 密钥

登录后点击个人头像或「管理个人 API 密钥」，在「个人模型」中选服务商、核对模型名、粘贴自己的 API 密钥并点击「保存配置」。只粘贴密钥本身。服务地址由服务器固定，页面不回显已保存的密钥。以下为程序预填值，可用模型与额度以个人服务商账户为准。

| 服务商 | 预填模型 | 固定接口基地址 |
| --- | --- | --- |
| 华东师范大学 · ChatECNU | `ecnu-plus` | `https://chat.ecnu.edu.cn/open/api/v1` |
| DeepSeek | `deepseek-chat` | `https://api.deepseek.com/v1` |
| OpenAI | `gpt-4.1-mini` | `https://api.openai.com/v1` |

**华师大用户**登录 [ChatECNU](https://chat.ecnu.edu.cn/)，点击左下角头像，进入「我的令牌」获取个人密钥。回到教研阅记选 ChatECNU，可先用 `ecnu-plus`。参见学校的[令牌说明](https://developer.ecnu.edu.cn/vitepress/llm/authorization.html)和[首次调用](https://developer.ecnu.edu.cn/vitepress/llm/index.html)。

保存成功仅表示配置已写入。选取合成论文中的一句话提问，确认能收到回复。模型请求会将选定的材料与问题发送到相应服务商并消耗对应额度，请仅使用获准发送的内容。普通账号不配置密钥仍可阅读、批注、写笔记。点击「移除个人密钥」后，已有文献和笔记保留。如密钥泄露，还应到提供商平台撤销。移除操作不会改变已提交任务启动时使用的配置。

### 仅供 `owner` 沿用的部署配置

仅当 `owner` 没有个人密钥时才使用这里的设置，普通组员无法借用此额度。管理员可在**实际配置目录**编辑 `config/model.env`，不需要模型时保持空白。使用 OpenAI 兼容服务时，在基地址中填入 HTTPS 地址，不要附加 `/chat/completions`。此文件也支持 `anthropic`。

```dotenv
PAPERFLOW_LLM_PROVIDER=openai
PAPERFLOW_LLM_BASE_URL=
PAPERFLOW_LLM_DEFAULT_MODEL=
PAPERFLOW_LLM_API_KEY=
```

期刊速递依赖服务器外网和上游服务。个人密钥通过页面保存即可，无需重启。以下刷新挂载步骤仅用于管理员修改 `config/model.env`。

Linux 上确保 `config/model.env` 由 root 持有、组为 10001、模式 0640。编辑器可能替换文件，请执行 `sudo docker compose up -d --no-build --force-recreate --wait engine` 刷新挂载。Windows 上在 `%LOCALAPPDATA%\OpenHaiWeb` 用 `docker compose -p openhai-web up -d --no-build --force-recreate --wait engine`。密钥勿粘贴到聊天、截图或版本库。

### 证书维护

公网站点续签后，执行以下命令重新校验证书并替换副本。请在到期前设置提醒或由管理员的证书续签流程调用。

```sh
sudo python3 -B deploy/setup.py renew --cert /etc/letsencrypt/live/read.example.org/fullchain.pem \
  --key /etc/letsencrypt/live/read.example.org/privkey.pem
sudo docker compose restart gateway
```

本机证书到期时，在配置目录运行 `python -B deploy/setup.py renew`，然后停止并重新启动服务。Windows 可在 PowerShell 用 `Set-Location "$env:LOCALAPPDATA\OpenHaiWeb"` 进入配置目录。

## 5　停机备份与恢复

**备份三卷，并另行加密保存同一次部署的 `.env` 与整个 `config/`。** `database` 含身份表、登录会话摘要、个人模型密文、各账号独立 schema 及旧库。`documents` 含 PDF 与附属资料。`sessions` 含研究会话和事件。Docker 管理这些卷，项目所在盘符不能反映数据盘。卷备份含明文研究资料，目标请选择加密、限权、与运行机不同的存储。建议每天收工及升级前备份，定期在隔离环境试恢复。

**切勿删除或重新生成 `.env` 来重置账户。** 备份命令仅处理卷。服务器用 `.env` 中的 `RPC_TOKEN` 和 `DB_PASSWORD` 共同生成用于保护个人 API 密钥的加密密钥。前者还用于生成管理员认领码。丢失或直接替换任一项可能导致已有个人密钥无法解密，更换数据库凭据还可能造成连接失败。需要轮换时先停机并保留可回退的配套配置，规划密钥迁移或由成员重新填写。限制访问原始配置和备份，勿提交版本库。

Linux 示例使用默认项目名 `openhai`。自定义过项目名时，Compose 命令加 `-p 原项目名`，备份命令加 `--project 原项目名`。请确认没有人编辑、上传或运行研究任务。将路径替换为另一个磁盘上尚不存在的备份目录。

```sh
sudo docker compose stop
sudo python3 -B deploy/backup.py save /mnt/secure/openhai-001
sudo python3 -B deploy/backup.py verify /mnt/secure/openhai-001
sudo docker compose up -d --no-build --wait
```

Windows 示例。先双击「停止教研阅记.cmd」，再在 PowerShell 中执行。另行保管配置，成功后双击启动脚本。

```powershell
Set-Location "$env:LOCALAPPDATA\OpenHaiWeb"
python -B deploy/backup.py save "D:\安全备份\教研阅记-001" --project openhai-web
python -B deploy/backup.py verify "D:\安全备份\教研阅记-001"
```

恢复时使用同版本的干净目录、已导入的镜像和**全新的卷名**。从可信备份取回配套的 `.env` 和 `config/`，保留所属组及权限。停止原实例以免端口冲突。下例给新项目命名 `openhai-restored`。之后所有管理命令均需使用相同的 `-p` 名称。Windows 换机时可恢复之前整个本机配置目录，并改用默认名 `openhai-web`，先从发行包运行 `python -B deploy/setup.py load`。

```sh
sudo python3 -B deploy/backup.py restore /mnt/secure/openhai-001 --project openhai-restored
sudo docker compose -p openhai-restored up -d --no-build --wait
```

工具会检查摘要、归档类型与目标卷，拒绝覆盖同名卷。请仅恢复可信归档。恢复中断后换新项目名重试。开放前核对 `owner` 旧库、两个测试账号的独立文献库、批注页码、笔记版本、会话与图谱。获授权后可用测试账号验证个人密钥可解密、模型能回复。请勿使用 `docker compose down -v` 清理正常实例。

## 6　常见情况

| 现象 | 检查步骤 |
| --- | --- |
| 未加载镜像或 Docker 无响应 | Windows 双击启动时会检查 Python 和 Docker，必要时自动启动 Docker Desktop 并等待约 3 分钟。首次使用请按 Docker 提示完成设置。若仍无响应，检查本机 Linux 容器模式及磁盘空间，核对归档与校验文件是否齐全，再双击启动 |
| 组员打不开网址 | 确认分享的是服务器域名，非 `localhost` 地址。检查 DNS、证书有效期及 443 端口，并在一台外部电脑上正常验证后再分发密码 |
| 登录后反复回到登录页或无法保存 | 核对 HTTPS、域名与端口。确认新版网关透传个人会话及页面标记。切换过账号时关闭旧标签页重新进入。过于频繁时稍后重试 |
| 上传失败或保存超时 | 单 PDF 上限 100 MiB。网关普通写入上限 2 MiB，PDF 上传和保存路径预留至 105 MiB。先查文献库状态，再决定是否重试 |
| 服务未就绪 | 用 `docker compose ps -a`、`docker compose logs --tail 40 web engine db gateway` 在本地查看。分享记录前脱敏，避免输出整份环境配置 |
| 启动后文献库为空 | 先确认登录的是原个人账户。升级前的旧资料由 `owner` 接管。再核对 Docker 上下文、项目名、三个卷与备份日期，先不要重新初始化或删除旧卷 |
| 恢复后个人工作区不可用 | 核对原 `.env`、数据库连接与个人密钥配置是否匹配。若只有个别成员的密钥失效，请在个人账户中移除或重新填写 |
| 网关口令或上游密钥泄露 | 先限制访问。小组口令可用 `openssl passwd -6` 交互生成新摘要，替换 `config/auth/users` 中对应用户冒号后的值，保留原权限并重建网关。个人密码独立。上游密钥到提供商撤销后再更新 |
