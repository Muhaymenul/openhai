# 代码评审记录

## 阅读助手与学习复习 · 2026-12-23

本轮按[回归用例](../../tests/openhai_agent_demo_user_test/web-regression.md)检查以下行为。实测范围、未测项及样本限制见[对比记录](../../tests/reports/web-regression-20261223.md)。

| 复查点 | 应保留的行为 | 仍需验证 |
| --- | --- | --- |
| 论文卡与方法 | 复核失败时保留整段并标明待核。切换正文后不能复用旧依据 | 扩充跨学科的人工语义核读 |
| 指定页与历史 | 请求范围、检索工具与引文跳转一致。分开不同来源的同题版本 | 多页范围、换版及旧记录兼容 |
| 出题与复习 | 显示当前论文和材料范围。跳过不改变掌握度 | 更多题型和不同长度的材料 |
| 操作与权限 | 危险动作需确认。未配置模型时保留手动阅读与笔记 | 键盘取消、模型首次配置与断网恢复 |

## 历史基线 · 个人账户与跨文献版复核

本次自查以 [新版验收结果](../../tests/reports/多用户与跨文献验收.md) 为准。以下初版记录用于追溯当时的设计。

| 复核点 | 处理方式 | 复核依据 |
| --- | --- | --- |
| 共用入口下的个人资料 | 请求先校验会话，写操作核对页面标识。文献和研究会话按账户分开，数据库连接归还前清除工作区选择 | [双账户测试](../../tests/integration/test_accounts.py)、[连接池并发](../../tests/integration/frontend/research-accounts.integration.test.ts) |
| 旧库接管与个人额度 | 原资料保留给本机认领的 owner，普通成员不继承旧模型。个人密钥加密并绑定账户、服务商与模型 | [升级演练](../../tests/integration/owner_upgrade.py)、[密钥落库检查](../../tests/integration/credential_storage.py) |
| 跨文献证据 | 服务端限定可见论文，原文提供页码与引文。推测的关系由读者确认后写入图谱 | [浏览器流程](../../tests/openhai_agent_demo_user_test/accounts.cjs) |

## 初版 Web 工程记录

| 项目 | 内容 |
| --- | --- |
| 日期与基线 | 2026-12-15，E 盘 `papernook-paperflow` 开发快照到本次 Web 工程。未虚构 Git 提交、组员签名或课堂评语 |
| 评审方式 | 工程重构时的代码自查、隔离回归、浏览器走查和备份试恢复。未进行独立人工签审 |
| 结论 | 可以交付互信小组试部署。实际站点放行条件见[部署手册](deployment.md)，多人独立租户不在本次范围 |

## 已处理事项

| 编号与影响 | 发现及处理决定 | 复核证据 |
| --- | --- | --- |
| R01　高 · 入口 | 原单机工作区依赖本地来源判断。增加 [HTTPS 网关](../../deploy/nginx.conf.template)，校验站点与写入来源，入口认证后只转发必要请求头。Web、数据库、研究服务不映射宿主端口 | [容器](../../tests/reports/container.txt)、[来源与访问](../../tests/reports/restart.txt)、[模拟域名](../../tests/reports/public-config.txt) |
| R02　高 · 管理权限 | 共享网页不应允许更换上游密钥或下载和恢复整库。移除相关 UI 能力，网关关闭对应路由，[管理员配置](../../code/backend/server_config.py)只读，模型地址和模型名缺失时不使用 Key。引擎逐帧验证内部令牌 | [Web 回归](../../tests/reports/web-verification.md)、[引擎回归](../../tests/reports/python.md) |
| R03　高 · 数据连续性 | 只持有代码无法恢复论文和笔记。增加[停机备份](../../deploy/backup.py)，校验三个卷、归档成员与摘要，恢复时拒绝覆盖旧卷。配置须另行加密保管 | [备份及还原](../../tests/reports/recovery.txt)、[恢复后读取](../../tests/reports/restored-stack.txt) |
| R04　中 · 请求大小 | 只看声明长度不能反映实际内容。Web 分块累计 JSON 字节。网关给新上传和批注保存的 PDF 都预留文件空间，限制并行大请求 | [Web 回归](../../tests/reports/web-vitest.json)、[网关限额](../../tests/reports/restart.txt) |
| R05　中 · 图谱与检索 | 未变化的图谱读取触发重复写入，长文本检索有额外中间集合。改为按需写入、锁内复查与有界候选集。保留同分排序与原文偏移 | [算法说明](../algorithm/research.md)、[合成样本](../../tests/reports/python-image.json) |
| R06　中 · 服务稳定性 | 限定待处理研究任务和单连接请求数，校验重复提交，识别未完成日志尾行。损坏的中间记录保留供维护者检查 | [逐项用例](../../tests/reports/python-junit.xml) |
| R07　中 · 阅读一致性 | 分开验证 PDF 写回、二次提交、实际拖选和版本冲突。在浏览器第二页拖选并对比引文，重启后读取同一段 | [浏览器](../../tests/reports/browser.txt)、[第二页](../../tests/reports/highlight.png)、[重启](../../tests/reports/restart.txt) |
| R08　中 · 移动盘 | 移动盘使用 exFAT。Windows 入口改在本机用户目录保存配置，源码与未初始化包可单独携带 | [启动逻辑](../../deploy/local.py)、[实际加载](../../tests/reports/install.txt) |

## 保留项与复核人

- **部署维护者**在上线日检查域名、证书续期、备份保密性、数据库权限和组员名单。失去共享密码控制时立即限制入口并更换密码。
- **教研负责人**核实文献展示授权和模型外发范围。初版共用资料库的限制已在个人账户版处理。服务器维护者仍有备份和主机访问能力。
- **测试负责人**用[用户任务记录表](../../tests/openhai_agent_demo_user_test/README.md)收集独立参与者反馈，补充真实网络、设备、长文档和模型表现。本记录不代表上述负责人已经签字。
