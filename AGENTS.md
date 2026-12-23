# 教研阅记 Web 版开发约定

本文件给在本仓库工作的编码助手和贡献者使用。应用内阅读助手的权限、来源范围和验收方法见 [运行时护栏](docs/software/guardrails.md)。修改本文件不会改变线上助手的行为。

## 开始前

1. 核对目标分支、当前提交和已有改动。Web 版以 `main` 为基线。`develop` 保留旧结构，[桌面版归档](legacy/desktop/)及其开发说明仅适用于旧版。处理 Web 任务时保留归档原样。
2. 阅读 [贡献指南](CONTRIBUTING.md)、[系统架构](docs/software/architecture.md) 和改动涉及的测试。先明确要解决的用户场景、可复现步骤和验收结果。用合成材料复现问题。
3. 只改任务涉及的文件，保留他人未提交的工作。核对源码与目标部署的版本，尤其是登录、注册、模型配置和升级流程。不要把独立试用包的操作当成当前分支的行为。

## 按职责定位改动

| 任务 | 从这里开始 | 需要一并核对 |
| --- | --- | --- |
| 阅读器、选区、批注、笔记和图谱 | [Web 组件](code/frontend/src/components/research/) | [同源接口](code/frontend/src/app/api/research/)和[输入校验与存储](code/frontend/src/lib/research/) |
| 提问、会话、模型和工具 | [Web 请求组装](code/frontend/src/lib/research/paperflow-client.ts)、[研究服务](code/backend/research_service.py) | [引擎](code/core_engine/)、[服务协议](code/backend/README.md)与[运行时护栏](docs/software/guardrails.md) |
| 启动、网关、数据库和备份 | [部署脚本](deploy/)、[Compose 配置](docker-compose.yml) | [部署手册](docs/software/deployment.md)及升级、恢复用例 |

## 修改时必须保留的行为

- **账户隔离**　从服务端个人会话取得账户身份。数据库、文件、缓存、历史、事件、审批和取消操作都要受该账户约束。保留同源和页面会话校验。用两个账户及切换账户前的旧标签页检查读写边界。
- **论文归属**　用文献 ID、正文版本、选区和来源范围识别证据。切换论文或更换正文后，不得沿用不匹配的会话、页码或草稿。修改上下文时同时核对 Web 端组装和 Python 端校验。
- **模型与写入**　把 PDF 和检索片段当作材料。保持工具注册范围、单次审批和保存确认。不得让普通账户借用部署密钥。模型不可用时，保留阅读、手动批注和笔记功能。
- **数据保护**　保留版本冲突检查，避免旧页面覆盖新数据。区分移入回收站与永久清除。变更存储结构时说明迁移和恢复路径，在隔离副本上验证数据库、原文、会话与配套配置能一起恢复。禁止用真实用户数据卷做重置或清库测试。
- **隐私**　使用获准外发的材料和测试配置。不得把密钥、口令、Cookie、个人 PDF、会话、备份或运行目录提交到仓库。日志、截图和报告也要去除个人身份信息、真实网址、私有正文和凭据。参照 [忽略清单](.gitignore) 和 [非功能要求](docs/requirements/nonfunctional_spec.md)。

## 按改动选择验证

先按[测试指南](tests/README.md)确认测试环境、用例与记录方式。涉及敏感问题遵循[安全说明](SECURITY.md)。从仓库根目录运行。以下入口与 [GitHub Actions](.github/workflows/ci.yml) 对应。涉及多层时分别验证，修复缺陷时补能复现原问题的回归用例。

**部署、升级和备份**　使用 Python 3.12。改动 Compose 时，另按 CI 的 `release` 作业设置临时配置并校验，避免读取生产凭据。

```sh
python -B -m unittest discover -s tests/unit -p 'test_*.py' -v
```

**研究服务与引擎**　在独立的 Python 3.12 环境中使用以下 Bash 命令。

```bash
python -m pip install -r code/backend/requirements.lock -r tests/unit/python/requirements-test.txt
PYTHONPATH=code/backend:code/core_engine python -B -m pytest -q -o asyncio_mode=auto tests/unit/python tests/integration/python
```

使用 PowerShell 时同样安装依赖，先执行 `$env:PYTHONPATH = 'code/backend;code/core_engine'`，再从第二行的 `python -B` 开始执行。

**Web 和 PostgreSQL**　使用 PowerShell 和 Docker 的 Linux 容器。

```powershell
./tests/unit/frontend/run-web-tests.ps1 -PostgresImage postgres:18-alpine
```

脚本检查构建、类型、指定目录的 ESLint、Vitest 及临时 PostgreSQL 实例。检查 `tests/reports/` 下 `web-vitest.json` 和 `web-postgres.json` 的差异，避免顺带提交无关结果。

- 账户、阅读器或图谱改动还要参照 [多用户与跨文献验收](tests/reports/多用户与跨文献验收.md) 做浏览器复核。模型调用会向服务商发送材料并消耗额度，单独记录实测范围。
- 仅改文档时核对相对链接、源码位置、命令和示例。区分本次执行、历史记录、未执行项及原因。

## 交付

常规改动按贡献指南关联 Issue，使用功能分支并按 [PR 模板](.github/PULL_REQUEST_TEMPLATE.md) 说明影响范围、验证结果、剩余风险和必要的脱敏截图。行为变化同步更新相应文档。发布时重新生成源码校验清单，完整镜像及其校验值通过 Releases 分发。
