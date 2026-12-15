# 教研阅记研究服务

Python 进程仅供 Web 服务在内部网络调用。浏览器通过 Next.js 访问工作区，外部部署只发布 HTTPS 入口。请在项目根目录使用 [部署手册](../../docs/software/deployment.md) 中的 Compose 配置。单独构建研究镜像可运行以下命令。

```sh
docker build -f code/backend/Dockerfile -t openhai15/engine:release code
```

## 运行与权限

- 容器以 `10001:10001` 运行。源码目录 `/services` 只读，`/runtime/research` 持久保存会话和事件。一个数据目录仅允许一个研究服务实例写入。备份前先暂停写入，同时保留整个目录。
- 服务在容器内使用 TCP 17437。每一帧为一行 UTF-8 JSON，顶层含 `id`、`method`、`params` 和 `token`。连接使用内部明文协议，请勿把端口映射到宿主机或公网。
- `RESEARCH_RPC_TOKEN` 仅由 Web 服务和研究服务持有，缺失或去除首尾空白后少于 32 字节会拒绝启动。每次请求使用恒定时间比较校验凭据。轮换时同步更新两个服务并重建容器。
- 每条内部 RPC 在顶层携带 `_account` 和 `_model`。Web 服务从登录会话获取 32 位小写十六进制账号，从服务端允许的提供商列表选取 HTTPS 地址。`_model` 是 `null` 或含 `apiKey`、`model`、`baseUrl` 的对象。每条连接绑定一个账号，模型凭据仅供本次请求及其发起的任务使用。普通账号未配置密钥时可以查阅已有记录，不能调用管理员模型。
- 普通账号的数据位于 `/runtime/research/accounts/<id>/`。管理员的 `legacy` 沿用原目录 `/runtime/research/`，仅在此账号传 `_model=null` 时应用只读文件 `/private/model.env` 中的 `PAPERFLOW_LLM_PROVIDER`（`openai` 或 `anthropic`）、`PAPERFLOW_LLM_BASE_URL`（HTTPS）、`PAPERFLOW_LLM_DEFAULT_MODEL` 和 `PAPERFLOW_LLM_API_KEY`。同名环境变量优先。修改后重启服务生效。
- 全零账号只接受 `research.health` 和空模型，不访问用户数据。默认拒绝缺少任一账户字段的请求。仅为离线单用户旧客户端兼容，可显式设置 `RESEARCH_ALLOW_UNSCOPED=1`，此时同时缺少两个字段的请求会访问管理员旧资料。公网部署务必保持关闭。
- Web 版本拒绝 `research.configure`，忽略旧版 `provider.json`。健康响应只提供配置状态、模型名、服务商类型和活动任务数。
- 每账号最多 8 个未完成任务，服务总上限 32 个。普通账号内存缓存最多 32 个，优先释放最久未使用的空闲账号。同一连接最多并发处理 8 个请求。模型调用默认全局串行。任务过多会返回 `busy`，同一请求的有效重试仍能查询已有结果。

## 代码职责

| 文件 | 职责 |
| --- | --- |
| [research_service.py](research_service.py) | 请求校验、上下文绑定、会话管理、工具授权、事件订阅和进程退出 |
| [server_config.py](server_config.py) | 只读模型配置与端点检查 |
| [event_journal.py](event_journal.py) | 私有临时文件、落盘后原子替换、逐条校验历史、修复未完成的最后一行 |
| [research_purge.py](research_purge.py) | 清理已删除文献的关联记录，重启后继续执行中断的清理 |
| [研究引擎](../core_engine/README.md) | 检索、讨论记忆、元数据提取、导读和模型调用 |

出现已换行的无效历史记录或序号逆序时，服务停止读取，保留原文件。管理员应在停止服务后备份 `state.json`、`events.jsonl`、会话目录和清理标记，再从一致的备份恢复。研究记录含用户输入和文献内容，应限制备份和数据卷访问。

测试复现步骤见 [Python 测试报告](../../tests/reports/python.md)。
