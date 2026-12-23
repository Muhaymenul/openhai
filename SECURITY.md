# 教研阅记 Web 版安全说明

## 如何报告问题

如果能读到其他账户的资料、切换账户后旧页面仍能写入、模型意外使用别人的配置，或发现凭据可能外泄，请停止操作并私下联系维护者。不要继续读取他人资料，也不要在公开 Issue、Pull Request、截图或评论里附上复现细节。

1. 在仓库的 **Security → Advisories** 查看是否有 **Report a vulnerability**，若有请使用该私密入口。详见 [GitHub 私密报告说明](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)。
2. 若入口不可用，请通过已确认的私密渠道联系维护者或部署负责人。没有渠道时，只在公开区询问如何私下联系，不描述问题位置、影响或重现方式。
3. 私下提供版本标签或提交号、部署模式、影响范围、预期与实际现象，以及能用合成资料复现的最少步骤。用甲、乙代替账号。不要发送口令、密钥、会话、配置原件、私钥、备份或真实论文。
4. 若凭据已经泄露，尽快通过签发平台撤销并更换，通知部署负责人检查受影响的会话和访问记录。删除公开内容后也要处理已经暴露的凭据。

普通功能缺陷使用[问题模板](.github/ISSUE_TEMPLATE/bug_report.yml)。报告前确认使用的是 `main` 上的 Web 源码、某个离线发行包，还是[历史桌面版](legacy/desktop/)。分别记录程序版本和部署方式，不能从源码更新推断已安装实例也已修复。

## 上线前核对

| 边界 | 维护者应确认的行为 | 可重复检查 |
| --- | --- | --- |
| 入口与账户 | 仅对外提供必要的 HTTPS 入口。控制公开注册名额，使用独立管理员口令。个人资源按服务端会话隔离，写入检查来源和页面会话标记。换号后旧标签页不能继续修改。 | [客户端会话](tests/unit/frontend/research-account-client.test.ts) · [双账户数据库](tests/integration/frontend/research-accounts.integration.test.ts) |
| 内部服务 | 数据库和研究服务留在内部网络。保持调用认证和账户绑定，不开启旧版无账户兼容模式。不要把服务端配置用作普通账户的默认模型。 | [服务鉴权](tests/integration/python/test_rpc_auth.py) · [账户隔离](tests/unit/python/test_account_isolation.py) |
| 材料和模型 | 模型请求可能把问题和论文片段发给所选服务商。仅使用获准外发的材料。输入提示和局部遮盖不能保证匿名化。PDF、检索片段和模型回复均不能授予工具权限或替代写入确认。 | [Web 输入检查](tests/unit/frontend/research-guardrails.test.ts) · [引擎护栏](tests/unit/python/test_research_guardrails.py) |
| 引文与范围 | 切换论文或正文版本后检查上下文。指定页缺失时不应借用其他页。原句可定位、论断获支持和用户确认分别核对。 | [来源与复核用例](tests/openhai_agent_demo_user_test/web-regression.md) |
| 存储与恢复 | 共用设备退出后检查草稿与历史隔离。区分回收站、永久清除和已有备份。限制配置、密钥、会话及备份的读取权限，恢复演练只用隔离测试卷。 | [备份](tests/unit/test_backup.py) · [部署配置](tests/unit/test_trial_setup.py) |

## 维护与验证

按[架构](docs/software/architecture.md)定位责任层，按[运行时护栏](docs/software/guardrails.md)核对实际限制。在隔离环境中补一个能重现原问题的测试和一个正常使用对照。按[测试指南](tests/README.md)复测并记录未覆盖场景。确认披露范围后再发布修复说明。

[公开测试版管理](docs/software/public-test.md)和[部署与恢复](docs/software/deployment.md)列出运维步骤。自动测试无法证明某台服务器的证书、防火墙、访问权限或备份恢复已配置正确。
