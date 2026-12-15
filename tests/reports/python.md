# 研究服务与核心引擎测试报告

2026-12-15 在 Docker Desktop Linux 容器实测，**88 项通过，0 失败、0 错误、0 跳过**。运行时间 3.337 秒，详见 [JUnit 逐项记录](python-junit.xml)。

| 测试范围 | 用例 | 核心检查 |
| --- | ---: | --- |
| 单元目录 | 57 | 讨论记忆、回复风格、检索排序和偏移、元数据、导读、模型配置、历史文件 |
| 集成目录 | 31 | 真实 TCP 连接、每帧鉴权、审批、重试、取消、队列、崩溃恢复、彻底删除、进程退出 |

沿用开发版本 58 项回归用例，按管理员只读配置与新认证协议调整原有断言。新增 30 项。测试使用合成文献和模拟模型，容器断网、只读根文件系统、移除 Linux 能力，内存上限 896 MiB。只在容器回环地址测试真实连接。未使用个人密钥、真实论文或外部模型服务。本报告单独覆盖 Python 部分。

## 结果与边界

- 每帧要求内部凭据。错误凭据无法触发删除，合法凭据也无法通过 RPC 修改管理员模型设置。配置、日志、响应和状态文件的合成凭据检查通过。
- 已完成的历史记录缺末尾换行时可恢复，损坏的未完成尾行会截断。已换行的中间记录损坏时保留原文件并停止加载。研究任务已满时保留幂等重试能力。
- [正式镜像检查](python-image.json) 覆盖 Python 3.12.16、OpenSSL 3.5.10、UID/GID 10001、41 个 Python 文件编译、21 条锁定依赖的版本比对和 `pip check`。
- 在 2,000 页、200 万字符合成样本上，偏移读取 1,200 个字符与全文切片一致。命中 2,000 页时返回前 4 页且同分顺序正确。两次调用的 Python 额外分配峰值分别为 20,757 和 134,185 字节。测量用 `tracemalloc`，排除样本构造，不代表进程总内存或并发承载量。
- [PyPI 版本公告核查](python-dependencies.json) 单独联网运行，只发送 21 项锁定包名称和版本。查询时均未返回未撤回的漏洞公告。该结果仅覆盖 PyPI 的这些版本记录。首次尝试的 pip-audit 在临时文件系统无法加载其二进制模块，最终采用 PyPI 每个版本的 JSON 公告字段完成核查。

## 复现

从仓库根目录执行。命令适用于 PowerShell 和 Bash，构建阶段需要联网。

```sh
docker build -f code/backend/Dockerfile -t openhai15/engine:release code
docker build -t openhai15/engine-tests:local tests/unit/python
docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --memory 896m --pids-limit 128 --tmpfs /tmp:rw,nosuid,noexec,nodev,size=96m,uid=10001,gid=10001,mode=0700 --mount "type=bind,source=$PWD/tests,target=/tests,readonly" --mount "type=bind,source=$PWD/tests/reports,target=/results" openhai15/engine-tests:local python -m pytest -q -p no:cacheprovider -o asyncio_mode=auto --junitxml=/results/python-junit.xml /tests/unit/python /tests/integration/python
docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --memory 896m --pids-limit 128 --tmpfs /tmp:rw,nosuid,noexec,nodev,size=96m,uid=10001,gid=10001,mode=0700 --mount "type=bind,source=$PWD/tests/unit/python,target=/checks,readonly" openhai15/engine:release python /checks/profile_engine.py
docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges --mount "type=bind,source=$PWD/tests/unit/python/check_dependencies.py,target=/check.py,readonly" openhai15/engine:release python /check.py
```

Linux 宿主机需允许 UID 10001 写入报告目录。仅查看用例结果可省略报告目录挂载与 `--junitxml` 参数。最后两个命令打印 JSON 供复查。
