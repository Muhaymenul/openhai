# 参与教研阅记 Web 版

当前 Web 工程以 main 为基线。使用功能分支并提交 Pull Request。develop 仍保留旧项目结构，切换版本前请先核对目标分支。

1. 普通问题在 Issue 里描述场景与验收方式。涉及安全问题请按[安全说明](SECURITY.md)私下报告。使用合成材料，截图中隐藏个人账号、网页地址及模型配置。
2. 前端与同源 API 位于 code/frontend，研究服务位于 code/backend，公共引擎位于 code/core_engine。维护 docs 中对应的使用说明及架构。
3. 按[测试指南](tests/README.md)选择受影响的检查，修复缺陷时补上能复现原问题的测试。Web 与 PostgreSQL 采用 tests/unit/frontend/run-web-tests.ps1 运行，需 Docker。Python 引擎的依赖和测试命令见 [.github/workflows/ci.yml](.github/workflows/ci.yml)。
4. 账号、阅读器或图谱有改动时，按[验收记录](tests/reports/多用户与跨文献验收.md)复核独立测试实例。请勿将配置、令牌、研究资料或运行目录提交到仓库。
5. 合并请求附测试结果、界面变化与风险范围。发布时重新生成源码校验清单，完整镜像与对应校验值通过 Releases 分发。

[上一版贡献指南](legacy/desktop/CONTRIBUTING.md)随原版归档。
