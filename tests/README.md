# 教研阅记 Web 版测试指南

先确认提交号和运行模式。自动化测试、浏览器验收、真实模型抽查分别记录。请从仓库根目录执行以下命令，使用独立工作目录和临时配置。不要对个人或课堂实例执行清库、恢复或升级演练。

## 根据改动选入口

| 涉及的功能 | 自动检查 | 还需人工核对 |
| --- | --- | --- |
| 登录、换号、删除、旧页面写入 | [Web 单元测试](unit/frontend/)和[数据库集成](integration/frontend/) | [U0–U11](openhai_agent_demo_user_test/README.md) 中的账户与回收站任务 |
| 论文卡、方法、引文与问答 | [引擎单元测试](unit/python/)和[研究服务集成](integration/python/)，同时跑 Web | [OH 系列与指定页场景](openhai_agent_demo_user_test/web-regression.md)，逐条核读原文、页码和结论 |
| 出题、作答、历史与窄屏 | [复习状态](unit/frontend/research-review-session.test.ts)和[讨论版本](unit/frontend/discussion-versions.test.ts) | 选文、跳过、自评、重试、键盘取消与 375 像素窗口 |
| 启动、升级、备份与恢复 | [维护脚本测试](unit/)和 Compose 配置检查 | 在隔离实例验证恢复后账户、原文、笔记和会话一致 |

## 复现 GitHub Actions

命令对应 [CI 的三个作业](../.github/workflows/ci.yml)。Python 使用 3.12 和独立环境，部署测试需可用的 OpenSSL。Docker 使用 Linux 容器。

### release · 部署、升级和备份

```sh
python -B -m unittest discover -s tests/unit -p 'test_*.py' -v
```

另在没有真实配置的临时 Bash 会话中验证 Compose。此处只解析配置，不启动服务。

```bash
(
  export BIND_IP=127.0.0.1 HTTPS_PORT=18515
  export DB_PASSWORD=$(openssl rand -hex 32)
  export DB_ADMIN_PASSWORD=$(openssl rand -hex 32)
  export RPC_TOKEN=$(openssl rand -hex 32)
  docker compose config --no-env-resolution --quiet
)
```

### research · 研究服务与引擎

```bash
python -m pip install -r code/backend/requirements.lock -r tests/unit/python/requirements-test.txt
PYTHONPATH=code/backend:code/core_engine python -B -m pytest -q -o asyncio_mode=auto tests/unit/python tests/integration/python
```

PowerShell 安装相同依赖后，先执行 `$env:PYTHONPATH = 'code/backend;code/core_engine'`，再从第二行的 `python -B` 开始执行。

### web · Web 与 PostgreSQL

```powershell
./tests/unit/frontend/run-web-tests.ps1 -PostgresImage postgres:18-alpine
```

[脚本](unit/frontend/run-web-tests.ps1)执行构建、类型检查、指定范围的 ESLint、Vitest 和临时 PostgreSQL 测试。脚本会写入 `tests/reports/web-vitest.json` 和 `tests/reports/web-postgres.json`，提交前核对差异，避免把临时报告混入变更。

## 浏览器验收与评分

1. 按[本机预览说明](../docs/software/public-test.md)准备隔离实例。使用[三份合成 PDF](../examples/)和两个普通测试账户，按[用户任务](openhai_agent_demo_user_test/README.md)检查基本流程。
2. 按[17 个回归场景](openhai_agent_demo_user_test/web-regression.md)执行 12 项原问题、3 个页码场景和 2 个数据场景。只操作本次新建的测试记录。记录使用的材料、页码、观察结果与未测原因。
3. 按[33 项评分表](openhai_agent_demo_user_test/student-scorecard.md)评价可用性。历史结果见[12 月 23 日优化前后对比](reports/web-regression-20261223.md)和[12 月 24 日学生实测表](reports/教研阅记用户测试表-学生版.md)。两次记录的测试环境不同，请分别解读。评分、用例数、自动测试数的分母各自独立。
4. [integration 目录](integration/)根部的独立脚本有额外环境要求，不包含在上述三项作业的默认测试范围中。先核实目标实例、凭据、写入和清理范围，再选择执行。模型调用会外发材料并可能产生费用，未经授权时标记未测。

发现问题时记录提交号、环境、复现条件、期望与实际结果。上传前移除个人资料、地址、配置、身份信息和私有原文。涉及越权或泄漏时按[安全说明](../SECURITY.md)私下报告。
