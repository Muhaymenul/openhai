# 教研阅记 · Web 版

从一段原文出发，把批注、研究笔记和跨文献关系连起来。公开测试版支持通过 HTTPS 自主注册，**每人注册自己的账户**。文献、批注、笔记、图谱、会话与回收站按账户分开。组员要比较同一份材料时，请各自导入获准使用的示例 PDF。

[公开测试版启动与管理](docs/software/public-test.md) · [阅读助手护栏](docs/software/guardrails.md) · [小组试用指南](docs/software/classroom.md) · [多用户与跨文献验收](tests/reports/多用户与跨文献验收.md) · [高亮和启动实测](tests/reports/高亮与课堂启动验收.md) · [系统架构](docs/software/architecture.md) · [部署与备份](docs/software/deployment.md) · [首次交付验收](tests/reports/验收报告.md)

[测试入口](tests/README.md) · [回归用例](tests/openhai_agent_demo_user_test/web-regression.md) · [学生评分表](tests/openhai_agent_demo_user_test/student-scorecard.md) · [学生实测表（12 月 24 日）](tests/reports/教研阅记用户测试表-学生版.md) · [优化前后对比](tests/reports/web-regression-20261223.md) · [安全与私密反馈](SECURITY.md)

**当前源码**　从 GitHub 下载的源码不含 Docker 镜像。首次运行请先按[从源码构建](docs/software/deployment.md#3从源码构建)准备四个镜像，再用 `python -B deploy/trial.py preview` 启动本机预览。已收到试用网址的同学使用浏览器即可。

**阅读助手**　打开一篇论文，可生成结构化论文卡或总结研究方法。段落下方附有代表性原句及 PDF 页码。点击引文查看上下文，逐句检查相关原文能否支持整段观点。若要限定页面，可只打开一篇论文，取消选区，勾选「仅依据原文」，明确写出要查看的 PDF 页码。自测支持每次生成 1 至 5 题，笔记和自测题均可单独删除。

**离线安装**　从 [GitHub Releases](https://github.com/Muhaymenul/openhai/releases/latest) 查看最近发行的安装包、版本说明与校验值。`main` 的更新不会自动替换已发布的安装包或运行中的服务。

本版将 Web 工程放在根目录。[原桌面版](legacy/desktop/)和[小组原评审与补丁](legacy/desktop/docs/software/)按提交 [8ad8dc2](https://github.com/Muhaymenul/openhai/commit/8ad8dc28717aa41db84ca6728def7081797193ba) 原样归档，保留原项目的启动脚本和原始分析结果。两套部署请分别使用独立的配置目录与数据卷。当前 Web 版的旧库认领仅适用于原 Web 实例。

**参加公开测试**　打开组长提供的 HTTPS 网址，点「注册账户」，输入用户名、密码和确认密码后直接进入。以后用个人账户登录。组员无需安装软件。注册开放期间，任何拿到链接的人都可以注册，组长可在成员到齐后关闭注册。

**阅读与标记**　导入示例 PDF，在同一页拖选几行并点「高亮」。连续标记可打开「更多批注工具 → 连续高亮」，拖选后松手保存，按 Esc 退出。重选已标记的文字会复用已有高亮，选区延长时只补上新文字。

**跨文献研究（P1）**　打开「跨文献研究」，输入主题检索个人库的逐页原文。按「研究脉络」「理论演变」「研究争议」查看候选线索，核对两侧页码与语境后再确认加入图谱。勾选「纳入综述」，在「综述草稿」中逐条核对引用，保存到研究笔记或下载 Markdown。这条流程按原文匹配和整理摘录，无需模型密钥。

**个人模型（可选）**　点击右上角个人账户图标，选 ChatECNU、DeepSeek 或 OpenAI，核对模型名称，填写自己的 API 密钥后点「保存配置」。用于分析的材料会发往所选服务商并消耗个人额度。先用获准的合成材料测试。退出前保存草稿，再点「退出登录 → 确认退出」。

![教研阅记首页实测](tests/reports/home.png)

## 自主注册与管理员后台

- 本机预览请双击 **启动公开测试版.cmd**。电脑需安装 Docker Desktop（Linux 容器）和 Python 3.10+。首次按提示创建唯一管理员，用户名可直接回车选用 `admin`，密码自行设置，至少 12 个字符。以后双击沿用原配置。预览地址为 [https://localhost:19443/workspace](https://localhost:19443/workspace)，配置在 `%LOCALAPPDATA%\OpenHaiTrial`。结束时双击 **停止公开测试版.cmd**。
- 登录管理员后打开「个人账户 → 管理控制台」。可停用和启用账户、生成一次性重置码、调整注册开关与名额、设置 PDF 限额、查看资源、备份和操作日志。默认 30 名成员，每人 500 MB，单篇 50 MB。
- 向同学开放时，把未初始化的完整发行包复制到具备 Docker Compose 和 Python 3.10+ 的独立 Linux x86-64 服务器。在项目根目录执行 `sudo python3 -B deploy/trial.py public`，按提示输入域名、证书链与私钥路径，再设置管理员。确认外网 HTTPS 正常后只发网址。详见[完整步骤](docs/software/public-test.md)。
- 新模式使用独立数据卷，不会导入旧版资料。以下保留原有带小组口令的两种启动方式，供已有实例继续使用。

## 原版 · Windows 本机使用

1. 在 Windows x64 电脑上安装 Docker Desktop（Linux 容器）和 Python 3.10+，首次打开 Docker Desktop 完成安装向导。保留随包的 `images` 文件夹。
2. 双击 **启动教研阅记.cmd**。启动器会按需启动 Docker Desktop。首次设置至少 12 个字符的小组入口密码，输入时不回显。后续启动沿用本机配置，版本未变时跳过镜像导入。
3. 浏览器会自动打开 [https://localhost:18443/workspace](https://localhost:18443/workspace)，小组入口用户名 `reader`。通过入口后还要注册或登录个人账户。本机使用自签证书，先核对地址和本机证书，勿忽略其他站点的证书警告。没有模型密钥也可以导入、阅读、划线和记笔记。
4. 选右上角「导入论文」，打开 `examples` 中第一份合成 PDF。到第二页拖选「调整教学活动」，点「高亮」。再进入研究笔记或知识图谱核对出处。
5. 用完双击 **停止教研阅记.cmd**。关闭浏览器只会关闭页面。停止服务保留数据。

首次安装把配置保存在 `%LOCALAPPDATA%\OpenHaiWeb`，文献、数据库和会话位于本机 Docker 卷。**仅复制本文件夹无法带走运行后新增的资料**。更换电脑前请先按部署文档备份，原硬盘上遗失的个人数据未包含在本包中。

## 原版 · 带小组口令的服务器部署

组长把未初始化的完整项目复制到专用 Linux x86-64 服务器。准备 Docker、Compose v2、Python 3.10+、已解析的域名、可信的证书链和私钥。在项目根目录执行以下命令。

```sh
sudo python3 -B deploy/setup.py classroom
```

首次按提示输入域名、证书路径和小组入口密码。以后启动仍用同一命令。服务就绪后，把显示的 `https://你的域名/workspace` 发给组员。正式使用前完成[上线检查、模型配置和恢复演练](docs/software/deployment.md)。没有 `images` 时按同页的源码构建步骤操作。每个实例需独立的配置与数据卷。请勿公开分发已初始化的目录。

**升级旧实例**　先备份三个卷、`.env` 与 `config/`。由管理员在实际配置目录按[部署手册](docs/software/deployment.md)取得认领码，首次注册保留名 `owner` 接管旧资料。该账户未配置个人密钥时可沿用部署模型。普通账户从个人空库开始，无法使用该额度。全新实例可直接注册普通账户。

## 项目导览

| 想了解的内容 | 路径 |
| --- | --- |
| 5W1H、产品描述、功能和验收条件 | [需求文档](docs/requirements/problem_definition.md) · [功能规格](docs/requirements/functional_spec.md) · [非功能规格](docs/requirements/nonfunctional_spec.md) · [用户故事](docs/requirements/user_stories.md) |
| 技术决策与工程质量 | [算法调研](docs/algorithm/research.md) · [质量报告](docs/software/code_quality.md) · [评审记录](docs/software/code_review.md) |
| 计划与复盘 | [沟通](docs/mgmt/communication_mgmt_plan.md) · [风险](docs/mgmt/risk_mgmt_plan.md) · [复盘](docs/retrospection/retrospective.md) |
| 生产代码 | [Web 与同源 API](code/frontend/) · [Python 研究服务](code/backend/) · [研究核心](code/core_engine/) |
| 测试与实测结果 | [单元](tests/unit/) · [集成](tests/integration/) · [用户任务](tests/openhai_agent_demo_user_test/) · [原始证据](tests/reports/) |

[第三方来源与画作署名](THIRD_PARTY_NOTICES.md) · [贡献指南](CONTRIBUTING.md)

本包保留 [Web 原许可](code/frontend/LICENSE)、[PaperFlow 原许可](code/core_engine/paperflow/LICENSE)与[字体许可](code/frontend/public/vendor/research-fonts/LICENSE.txt)。公开传播前由部署方核对拟展示的画作复刻、依赖、上传材料及模型服务使用条件。
