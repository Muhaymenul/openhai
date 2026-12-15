# 教研阅记 Web 应用验证记录

2026 年 12 月 15 日在本机 Linux 容器完成。应用以小组共享工作区运行。此记录覆盖 Web 代码、生产构建和临时 PostgreSQL 的读写验证。

| 检查 | 实测结果 | 范围与证据 |
| --- | --- | --- |
| 生产构建 | 通过 | Next.js 16.5.1、Node.js 22.23.4，Turbopack 编译、类型检查和独立产物私有文件检查全部通过 |
| 类型与规范 | 通过 | TypeScript 5.9.3 执行 `tsc --noEmit`。ESLint 9.39.5 检查 156 个文件，0 个错误，0 个警告 |
| Web 回归 | 377/377 通过 | 56 个用例文件，包含实际 PDF 封面渲染和 10 个新增发布回归用例。见 [Vitest 原始报告](web-vitest.json) |
| PostgreSQL 18 集成 | 15/15 通过 | 工作区迁移与读写 10 项、知识与记忆 1 项、研究速递存储 4 项。见 [数据库原始报告](web-postgres.json) |
| 生产 npm 依赖 | 登记风险共 0 项 | `npm audit --omit=dev --package-lock-only --ignore-scripts`，见 [审计结果](web-npm-audit.json) |
| 容器运行环境 | 通过 | UID 与 GID 均为 1000，工作目录 `/app`。验证 OpenSSL 3.0.22 随机数生成、pdftotext 22.12.0 和 qpdf 11.3.0 版本命令 |

两组测试合计 392 项，跳过 0 项。统计取报告中的 `numPassedTests` 与 `numTotalTests`，用例文件数按 `testResults` 计。规范检查涵盖应用的研究逻辑、研究组件、PaperFlow 客户端、Web 请求代理及 Next.js、Vitest 配置。

## 关键行为

- 页面隐藏完整备份入口，设置只返回展示字段。Web 路由不再接受模型接入地址或密钥变更。Markdown 导出保留。管理员按部署文档维护备份与模型配置。
- 后端分析请求在每一帧发送内部认证字段，单元测试在回环接口上检查凭据、脱敏与远程服务缺失凭据时的拒绝行为。测试使用一次性随机值。
- 按接收字节限制 JSON 大小，覆盖中文多字节拆包、未提供长度头、错误 JSON。PDF 独立按 100 MiB 限制单个文件，并为上传表单预留 5 MiB。
- 图谱按标识索引节点。未变化的读取省去全工作区写入，更新时重新读取锁内数据。测试检查重复读取不会改变工作区版本，另含跨文献关系去重、确认状态和来源失效。
- 回归范围还包括 PDF 选区、批注恢复、数学公式、笔记冲突、文献导入、回收站、项目记忆、研究速递、复习和待办。示例 PDF 使用仓库自带的 `examples/01-formative-feedback.pdf`。

## 复跑

需启用 Docker Linux 容器。在仓库根目录用 PowerShell 执行

```powershell
./tests/unit/frontend/run-web-tests.ps1
```

脚本构建 Web 的 `build` 阶段，先做类型、规范检查与回归测试，再开独立的内部网络和一次性 PostgreSQL 数据库执行集成测试。示例和用例目录以只读方式挂载。脚本会更新本目录中的两份 Vitest JSON，结束后清理本次数据库、网络和临时镜像。无需输入管理员密码、模型令牌或生产数据库配置。

本轮通过脚本复跑时复用了本机依赖镜像，已按照锁文件更新 Next.js 与 ws 等依赖。普通构建默认使用 Dockerfile 内置的 `deps` 阶段，重新安装锁定的依赖。全新机器首次联网拉取全部依赖的过程未在本轮实测。

需要重做生产编译或查看最新依赖审计时，可分别在仓库根目录运行

```powershell
docker build -t openhai-web:check ./code/frontend
docker run --rm --mount "type=bind,source=$((Resolve-Path ./code/frontend).Path),target=/app,readonly" --workdir /app public.ecr.aws/docker/library/node:22-bookworm-slim npm audit --omit=dev --package-lock-only --ignore-scripts
```

## 适用边界

本次审计只覆盖 npm 生产依赖的已登记问题，未评估未知风险或所有系统包。Web 测试没有调用真实付费模型，未验证公开域名、远端证书配置和多人峰值负载。成员共享工作区，文献与笔记对同组成员可见。应按部署文档配置访问范围，再在目标主机上复验登录、上传、批注和恢复流程。

