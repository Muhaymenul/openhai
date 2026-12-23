# 教研阅记 · Web 系统架构

**同一小组共用一个网址，每位成员有自己的工作区。** 公开测试版由 HTTPS 网关接收访问，Web 服务确认个人身份，再按账号读取论文、笔记、记忆与会话。以选读论文第二页并追问为例，浏览器定位原文，Web 服务限定可引用的资料，Python 服务调用该账号的模型与工具，阅读者确认后由 Web 服务保存笔记。

[交互原型](prototype/index.html) · [功能规格](../requirements/functional_spec.md) · [算法与参数](../algorithm/research.md) · [部署操作](deployment.md) · [代码质量](code_quality.md) · [评审记录](code_review.md)

## 1　运行拓扑

```mermaid
flowchart TD
  U["组员浏览器 · /workspace"] -->|"HTTPS · 原版另有小组口令"| G
  subgraph H["一台部署主机 · Docker Compose"]
    G["gateway · Nginx · 8443"] -->|"entry · 个人会话"| W["web · Next.js · 3000"]
    W -->|"storage · SQL"| D["db · PostgreSQL · 5432"]
    W -->|"research · 令牌、账号与本次模型配置"| E["engine · Python · 17437"]
    W --> V1[("documents · 按账号存放原文")]
    D --> V2[("database · 身份表与个人 schema")]
    E --> V3[("sessions · 按账号存放会话与事件")]
    S["snapshots · 仅公开测试版"] -->|"取任务、导出数据库"| D
    S -->|"只读"| V1
    S -->|"只读"| V3
    S --> B[("服务器备份目录")]
  end
  W -. "期刊题录与摘要" .-> C["Crossref"]
  E -. "按需调用" .-> M["兼容接口的模型服务"]
```

数字为容器内端口。宿主机仅映射网关的 HTTPS 端口。网关只连接 `entry` 网络，数据库只连接内部 `storage` 网络，研究引擎通过 `research` 接收请求并可访问配置的外部模型。另有一次性 `volumes` 任务负责准备数据卷属主和访问权限，不处理浏览器请求。[运行配置](../../docker-compose.yml)是端口、挂载和限额的核对依据。

### 个人身份如何传到每次读写

1. **入口。** 公开测试版使用[专属启动器](../../deploy/trial.py)，先在主机创建唯一管理员，再启动网关。浏览器直接注册、登录。原版仍在网关校验小组口令。两种模式只转发各自的会话 Cookie 和允许的请求头。
2. **个人会话。** [账户服务](../../code/frontend/src/lib/research/account/session.ts)用加盐 scrypt 校验密码。登录后，浏览器收到默认 12 小时、选择保持登录后 7 天有效的会话 Cookie（公开测试版 `__Host-OpenHaiTrial`，原版 `__Host-OpenHai`），带 `Secure`、`HttpOnly` 和 `SameSite=Strict`。数据库保存会话令牌的摘要和失效时间。研究写请求还核对 `X-Session-Tag`，防止切换账号后旧标签页误写。
3. **资料范围。** Web 从有效会话确定账号，通过 [AsyncLocalStorage](../../code/frontend/src/lib/research/account/scope.ts) 传递给数据库、文件和 RPC 访问逻辑。普通账号使用随机生成的 32 位小写十六进制标识。原版保留账号 `owner` 对应 `legacy`，沿用旧资料位置，首次注册需在部署主机取得认领码。它没有跨账号查阅入口。
4. **管理权限。** [管理接口](../../code/frontend/src/lib/research/account/admin.ts)每次从数据库核验当前管理员身份和会话标记。注册只创建普通账户，注册和修改名额锁定同一设置行，避免最后一个名额被重复占用。停用和发放重置码撤销现有登录。密码重置完成后清空旧模型密钥。
5. **用量与备份。** [上传控制](../../code/frontend/src/lib/research/account/quota.ts)按账户串行核算 PDF 增量。管理员提交固定备份任务，独立服务只读挂载原文与研究会话卷，将数据库导出与文件归档写入专用目录。Web 服务无权传入备份路径或主机命令。[备份边界与恢复](public-test.md)。
6. **模型与任务。** Web 从服务器固定的 ChatECNU、DeepSeek、OpenAI 三个提供商中解析地址。个人密钥经 [AES-256-GCM 加密](../../code/frontend/src/lib/research/account/credentials.ts)后存入数据库，绑定账号、提供商和模型名。Web 在请求时解密，内部 RPC 以顶层 `_account` 和 `_model` 传递，后者为本次配置或 `null`。普通账号缺少密钥时仍可阅读和批注。只有 `legacy` 未设置个人密钥时可使用部署配置。

同一实例共享应用进程、数据库角色和主机资源。隔离依赖应用校验、数据库命名空间和文件目录，维护主机与备份的人员仍属受信方。研究服务的内部 TCP 连接承载明文凭据，必须限制在专用网络中。不同保密级别的课题组宜分开部署。

## 2　代码责任

| 层级 | 位置与主要技术 | 负责的决定 |
| --- | --- | --- |
| 浏览器交互 | [工作区](../../code/frontend/src/components/research/) · React、TypeScript、PDF.js、KaTeX、Cytoscape | 呈现论文和文字层，处理选区、高亮、笔记、公式、图谱、复习和计划 |
| Web API | [Next.js 路由](../../code/frontend/src/app/api/research/) · [业务入口](../../code/frontend/src/lib/research/api.ts) · Zod | 校验参数和来源，检查版本，执行文件与工作区变更，发起和查询研究任务 |
| 数据与证据 | [研究模块](../../code/frontend/src/lib/research/) · [PostgreSQL 适配](../../code/frontend/src/lib/research/postgres/) | 题录与页级检索、项目记忆召回、文献比较、关系复核、回收与恢复 |
| Python 研究服务 | [research_service.py](../../code/backend/research_service.py) · asyncio、Pydantic | 逐帧认证服务请求，验证来源，控制任务、审批、提案和会话事件 |
| 核心引擎 | [research_context.py](../../code/core_engine/research_context.py) · [PaperFlow](../../code/core_engine/paperflow/core/) | 裁剪讨论历史，依据授权材料找页，循环执行模型与工具，记录可追踪的结果 |
| 外部服务 | [期刊源](../../code/frontend/src/lib/research/discovery/sources.ts) · [模型适配](../../code/core_engine/paperflow/core/llm/) | 获取期刊元数据，按需调用外部模型。服务端配置与浏览器凭据分离 |
| 部署与访问 | [网关模板](../../deploy/nginx.conf.template) · [数据库初始化](../../deploy/initialize.sql) | 限定主机名、来源与路由，终止 TLS，限制请求速率，区分管理和应用数据库角色 |

目录按运行单元组织。`code/frontend` 同时包含浏览器和 Next.js 服务端代码。`code/backend` 是独立的 Python 研究服务。`code/core_engine` 承载 Python 核心逻辑，靠近数据库的检索与关系算法留在 Web 服务中。研究引擎的默认挂载不含文献卷，任务通过 Web 服务传入限定材料。

## 3　一次选区问答怎样完成

```mermaid
sequenceDiagram
  actor R as 阅读者
  participant W as 网关与 Web API
  participant D as 工作区与原文
  participant E as Python 研究服务
  participant M as 模型
  R->>W: 提交当前论文、第 2 页选区和问题
  W->>W: 校验个人会话与页面标记
  W->>D: 在本账号内检查活动来源、页码和版本
  D-->>W: 返回可用文本和匹配的项目记忆
  W->>E: 发送账号、本次模型配置、选区与限定材料
  W-->>R: 202 · 任务标识
  loop 根据任务状态继续
    E->>M: 问题与必要上下文
    M-->>E: 回复片段或工具请求
    E->>E: 在本次来源内查找片段、记录事件
    R->>W: 查询任务进度
    W-->>R: 当前内容、待处理动作或最终结果
  end
  opt 用户明确要求生成笔记建议
    R->>W: 单次允许或拒绝工具调用
    W->>E: 转交工具编号与决定
    E-->>W: 允许时返回待确认提案
    W-->>R: 展示提案和出处
    R->>W: 核对后选择保存
    W->>D: 写入笔记和来源
  end
```

- **选区与上下文。** 浏览器中的文字层决定能否拖选，提问阶段才会构造限定页池。页池优先保留当前选区页。没有可分析文字且未提供选区或学习材料的请求返回 `422`。
- **单篇指定页。** 没有选区时，在“仅依据原文”模式以“请只查阅本文 PDF 第 2 页和第 4 页”开头，Web 服务会[识别限定页码](../../code/frontend/src/lib/research/context-scope.ts)。命中规则后，[请求组装](../../code/frontend/src/lib/research/paperflow-client.ts)保留指定页的物理页码与正文，不带入旧对话、笔记或项目记忆。若指定页缺失，Web 直接返回缺页提醒，不调用模型。适用条件与验收方法见[运行时护栏](guardrails.md)。
- **工具范围。** `read_selection` 读取选区，`read_paper_text` 读取上下文或指定页，`search_paper_text` 在讨论材料中检索。`propose_annotation` 核对逐字引文和可选锚点。`create_note` 的工具授权窗口为 120 秒，允许与拒绝限本次调用。后两种写入建议还需要用户核对。
- **事件与响应。** 服务间以换行分隔的 JSON 传输。Python 每帧校验服务令牌，默认拒绝缺少任一账号上下文字段的请求。连接绑定一个账号，排队任务继承发起时的模型配置。事件订阅、历史、审批和取消均在所属账号内处理。全零标识在引擎中仅允许 `research.health` 与空模型。收到 `202` 只表明任务已受理。
- **记忆边界。** 近期讨论摘录和用户确认的项目条目分别加工。项目条目还需匹配文献范围和版本。图谱与文献对照跳过普通项目记忆注入，证据回到原文。

## 4　主要接口

以下路径均相对于 `/api/research`。浏览器通过网关访问同源地址，表中省略兼容入口。

| 任务 | 方法与路径 | 关键约束 |
| --- | --- | --- |
| 个人身份 | `GET /account`、`POST /account` | 查询个人会话与可选提供商。提交注册、登录、密码重置或退出动作 |
| 管理员 | `GET /admin`、`POST /admin` | 读取账户状态、容量和最近事件。开关注册、修改限制、停用或启用账户、发放重置码及提交备份 |
| 个人模型 | `PUT /account`、`DELETE /account` | 保存或移除个人密钥，响应仅返回配置状态、提供商、模型及账户信息。移除密钥保留账号和资料 |
| 工作区加载 | `GET /`、`GET /health` | 加载时检查未完成的导入、清除及批注操作。健康状态另行读取 |
| 文献入库 | `POST /papers`、`POST /papers/{id}/metadata` | 先解析和存档，再进行可选题录识别。上传返回文献、是否新增及版本 |
| 阅读与批注 | `GET /papers/{id}/pdf`、`POST /papers/{id}/comments`、`POST /annotations` | 原生评论以 `If-Match` 校验文件摘要，业务批注走独立记录 |
| 库内查找 | `GET /search` | 搜索活动论文，正文命中携带页码和内容版本 |
| 研究任务 | `POST /runs`、`GET /runs/{id}`、`POST /runs/{id}/permission`、`POST /runs/{id}/cancel` | 指定来源的问答必须包含主论文。审批按工具调用编号响应 |
| 笔记与项目 | `/notes`、`/memory`、`/relations`、`/graph` | 业务对象版本、来源范围与引文共同约束写入 |
| 复习与期刊 | `/review`、`/planner`、`/discovery` | 计划和速递使用专门的路由。期刊目录与已入库论文分别管理 |
| 生命周期 | `DELETE /papers/{id}`、`POST /papers/{id}/restore`、`DELETE /trash/{id}` | 移入回收站、恢复、永久删除分为三项操作 |

## 5　数据归属与一致性

| 位置 | 主要内容 | 恢复时验证 |
| --- | --- | --- |
| `database` · PostgreSQL | `openhai_identity` 存账号、密码摘要、会话与个人模型密文。每位普通成员使用 `reader_<id>` schema，旧工作区默认使用 `public`。个人库内分表保存文献、页文、笔记、批注、图谱、记忆和计划等 | 两个账号分别登录，各自仅查到本人资料。旧账号核对升级前记录 |
| `documents` · `/data` | 普通账号在 `/data/accounts/<id>/` 下保存 `papers` 与 `library`，研究操作文件位于 `/data/research/accounts/<id>/`。旧资料仍在 `/data/papers`、`/data/library`、`/data/research` | 能打开原文，定位已有批注，检索和图谱关系对应同一账号的文献 |
| `sessions` · `/runtime` | 普通账号在 `/runtime/research/accounts/<id>/` 保存任务状态、会话与事件。旧工作区沿用 `/runtime/research/` | 重启后能继续查阅本人的历史，另一个账号不能访问同一任务 |
| 主机部署配置 | `.env` 与 `config/` 含数据库和 RPC 凭据、网关口令摘要、TLS 私钥及可选旧模型配置 | 必须与三卷配套。`RPC_TOKEN` 和 `DB_PASSWORD` 共同参与个人模型密钥的加密，需另行加密保管 |

[数据库连接池](../../code/frontend/src/lib/research/postgres/client.ts)按请求设置 `search_path`，归还时恢复为 `pg_catalog`，异常时丢弃连接。[工作区实现](../../code/frontend/src/lib/research/postgres/workspace.ts)使用事务与行锁串行更新单个账号的状态。业务对象版本检查防止旧页面覆盖新值。文件写入采用同目录临时文件、同步与改名，跨介质操作另外使用恢复记录。数据库回滚不能撤销已经完成的文件操作。

备份时暂停写入，在隔离环境试恢复。浏览器中尚未提交的草稿、个人下载和已发给外部模型的片段均不在服务器恢复范围内。

## 6　容量与故障边界

- [数据库连接池](../../code/frontend/src/lib/research/postgres/client.ts)每个 Web 进程最多 4 条连接，连接超时 5 秒，空闲和语句超时均为 30 秒。工作区更新涉及多个集合。增加实例前应先观察锁等待、写入量与跨实例文件协调。
- 研究服务默认串行调用模型。研究任务每账号最多 8 个未完成，服务合计最多 32 个。每条连接同时最多处理 8 个请求。引擎最多缓存 32 个普通工作区，优先释放空闲者，资料保留在卷中。多人同时提问可能等待。
- 网关限制请求速率、并发上传和包体，阻断旧的全局模型配置、整库备份及恢复入口。个人模型通过账户接口维护。公开 Web 容器端口会绕过网关约束。
- 模型失败时先确认文献仍可阅读，避免重复触发有费用的任务。期刊查询失败时区分已有缓存与新结果。发现异常写入先暂停相关操作，保留脱敏记录，再按[风险计划](../mgmt/risk_mgmt_plan.md)处理。

课堂演示可用两个独立浏览器配置文件登录。甲导入合成论文，追问「哪一页支持这个判断」并保存笔记。乙在自己的文献库检索同一标题，核对该笔记、论文和会话不会出现在乙的工作区。
