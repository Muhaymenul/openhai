import { Copy, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  executeAdmin,
  getDashboard,
  type Dashboard,
  type Limits,
  type Member,
} from "./admin-client";
import { RECHECK_SESSION } from "./session-fetch";
import styles from "./admin.module.css";

const pages = ["用户管理", "注册设置", "资源与备份", "操作日志"] as const;
type Page = (typeof pages)[number];
type Choice =
  | { action: "disable" | "enable" | "reset"; member: Member }
  | { action: "backup" };
const labels = {
  disable: "停用账户",
  enable: "启用账户",
  reset: "生成重置码",
  backup: "创建备份",
  password_changed: "完成密码重置",
  settings: "更新注册设置",
  register: "注册账户",
};
const backupLabels = {
  idle: "尚无备份记录",
  pending: "等待执行",
  running: "正在备份",
  success: "备份成功",
  failed: "备份失败，请检查服务器日志和剩余空间。",
  unavailable: "当前部署未启用备份",
};

function date(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return new Date(value).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function bytes(value: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return String(Number(value.toFixed(1))) + " " + units[unit];
}

function managed(user: Member) {
  return !user.admin && user.id !== "legacy";
}

function useModal() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return ref;
}

function Members({
  data,
  choose,
}: {
  data: Dashboard;
  choose: (item: Choice) => void;
}) {
  const [search, setSearch] = useState("");
  const users = data.users;
  const visible = users.filter((user) =>
    user.username.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <dl className={styles.stats}>
        <div>
          <dt>成员名额</dt>
          <dd>
            {users.filter(managed).length}
            <small> / {data.settings.maxUsers}</small>
          </dd>
        </div>
        <div>
          <dt>登录中</dt>
          <dd>
            {users.filter((user) => user.active).length}
            <small> 人</small>
          </dd>
        </div>
        <div>
          <dt>文献总数</dt>
          <dd>
            {users.reduce((n, u) => n + u.papers, 0)}
            <small> 篇</small>
          </dd>
        </div>
        <div>
          <dt>文献占用</dt>
          <dd>{bytes(users.reduce((n, u) => n + u.bytes, 0))}</dd>
        </div>
      </dl>
      <div className={styles.tools}>
        <h3>账户列表</h3>
        <label>
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            placeholder="搜索用户名"
            aria-label="搜索用户名"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      <table className={styles.users} aria-label="账户列表">
        <thead>
          <tr>
            <th>用户名</th>
            <th>账户状态</th>
            <th>文献与用量</th>
            <th>最近登录 / 注册时间</th>
            <th>管理</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((user) => (
            <tr key={user.id}>
              <th scope="row">
                {user.username}
                {!managed(user) && (
                  <small>{user.admin ? "管理员" : "旧版账户"}</small>
                )}
              </th>
              <td
                className={
                  user.disabled
                    ? styles.danger
                    : user.active
                      ? styles.good
                      : undefined
                }
              >
                {user.disabled ? "已停用" : user.active ? "登录中" : "未登录"}
              </td>
              <td data-label="文献与用量">
                {user.papers} 篇 · {bytes(user.bytes)}
              </td>
              <td data-label="最近登录 / 注册时间">
                {date(user.lastLogin)}
                <small>{date(user.created)}</small>
              </td>
              <td>
                {managed(user) && (
                  <div className={styles.controls}>
                    {!user.disabled && (
                      <button
                        type="button"
                        onClick={() =>
                          choose({ action: "reset", member: user })
                        }
                      >
                        重置密码
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        choose({
                          action: user.disabled ? "enable" : "disable",
                          member: user,
                        })
                      }
                      className={user.disabled ? styles.good : styles.danger}
                    >
                      {user.disabled ? "启用" : "停用"}
                    </button>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {visible.length === 0 && <p className={styles.empty}>没有匹配的账户</p>}
      <p className={styles.muted}>
        登录中表示账户仍有有效会话。文献用量包含回收站里的 PDF。
      </p>
    </>
  );
}

function Registration({
  settings,
  busy,
  save,
}: {
  settings: Limits;
  busy: boolean;
  save: (limits: Limits) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    save({
      registrationOpen: form.has("registrationOpen"),
      maxUsers: Number(form.get("maxUsers")),
      quotaMB: Number(form.get("quotaMB")),
      maxPdfMB: Number(form.get("maxPdfMB")),
    });
  }
  return (
    <form onSubmit={submit} className={styles.settings}>
      <label>
        <span>
          开放注册<small>关闭后，已有账户仍可登录。</small>
        </span>
        <input
          type="checkbox"
          name="registrationOpen"
          defaultChecked={settings.registrationOpen}
        />
      </label>
      <label>
        <span>
          成员人数上限
          <small>可设 1–500 人，含已停用成员。管理员和旧版账户不占名额。</small>
        </span>
        <input
          type="number"
          name="maxUsers"
          min={1}
          max={500}
          required
          defaultValue={settings.maxUsers}
        />
      </label>
      <label>
        <span>
          每人文献空间（MB）
          <small>可设 1–102400 MB。降低限额时保留已有文献。</small>
        </span>
        <input
          type="number"
          name="quotaMB"
          min={1}
          max={102400}
          required
          defaultValue={settings.quotaMB}
        />
      </label>
      <label>
        <span>
          单篇 PDF 上限（MB）
          <small>可设 1–100 MB，且不能超过每人文献空间。</small>
        </span>
        <input
          type="number"
          name="maxPdfMB"
          min={1}
          max={100}
          required
          defaultValue={settings.maxPdfMB}
        />
      </label>
      <button type="submit" className={styles.primary} disabled={busy}>
        保存设置
      </button>
    </form>
  );
}

function Resources({ data, backup }: { data: Dashboard; backup: () => void }) {
  const m = data.metrics;
  const usage = (used: number | null, total: number | null) =>
    used === null || !total ? null : (100 * used) / total;
  const readings = [
    { name: "CPU 使用率", value: m.cpuPercent },
    {
      name: "内存使用量",
      value: usage(m.memoryUsed, m.memoryTotal),
      used: m.memoryUsed,
      total: m.memoryTotal,
    },
    {
      name: "数据盘使用量",
      value: usage(m.diskUsed, m.diskTotal),
      used: m.diskUsed,
      total: m.diskTotal,
    },
  ];
  const { status, at } = data.backup;
  return (
    <>
      <h3>服务器资源</h3>
      <p className={styles.muted}>
        CPU 和内存取自 Docker 所在的主机或虚拟机，磁盘统计覆盖整个数据分区。
      </p>
      <div className={styles.resources}>
        {readings.map(({ name, value, used, total }) => (
          <div key={name}>
            <span>{name}</span>
            <strong>
              {value === null ? "暂无数据" : Math.round(value) + "%"}
            </strong>
            {value !== null && (
              <progress aria-label={name} max={100} value={value} />
            )}
            {used != null && !!total && (
              <small>
                {bytes(used)} / {bytes(total)}
              </small>
            )}
          </div>
        ))}
      </div>
      <h3>服务器备份</h3>
      <p className={styles.muted}>
        将数据库、文献和会话备份至服务器。建议避开集中使用时段。
      </p>
      <div className={styles.backup}>
        <span role="status">
          {backupLabels[status]}
          {at && <small>{date(at)}</small>}
        </span>
        <button
          type="button"
          className={styles.primary}
          disabled={["pending", "running", "unavailable"].includes(status)}
          onClick={backup}
        >
          创建备份
        </button>
      </div>
    </>
  );
}

function ConfirmAction({
  choice,
  close,
  refresh,
}: {
  choice: Choice;
  close: () => void;
  refresh: (message: string) => void;
}) {
  const ref = useModal();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const action = choice.action;
  const description = {
    backup: "备份将保存在服务器上，期间可能占用较多磁盘和内存。",
    disable: "该用户将立即退出，重新启用前无法登录。文献和笔记会保留。",
    enable: "该用户可以重新登录，继续访问原有资料。",
    reset:
      "请先核验本人身份。该用户将退出所有会话，旧密码在重置码有效期内暂停使用。完成重置后，用户需重新配置个人 API 密钥。",
  };
  async function submit() {
    if (busy || code) return;
    setBusy(true);
    setError("");
    try {
      const result = await executeAdmin(
        choice.action === "backup"
          ? { action: "backup" }
          : { action: choice.action, id: choice.member.id },
      );
      if (result.code) {
        setCode(result.code);
        refresh("");
      } else {
        refresh(
          action === "backup"
            ? "已提交备份任务。"
            : action === "enable"
              ? "账户已启用。"
              : "账户已停用。",
        );
        close();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "操作失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setError("");
      setCopied(true);
    } catch {
      setError("请选中重置码并手动复制。");
    }
  }
  return (
    <dialog
      ref={ref}
      className={styles.confirm}
      aria-labelledby="admin-confirm-title"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <h3 id="admin-confirm-title">{code ? "一次性重置码" : labels[action]}</h3>
      {choice.action !== "backup" && <strong>{choice.member.username}</strong>}
      <p>
        {code
          ? "仅显示一次，15 分钟内有效。请私下发给本人，提醒对方在登录页选择「忘记密码」。"
          : description[action]}
      </p>
      {code && <code>{code}</code>}
      {error && (
        <p role="alert" className={styles.danger}>
          {error}
        </p>
      )}
      <div className={styles.controls}>
        <button type="button" onClick={close} disabled={busy}>
          {code ? "关闭" : "取消"}
        </button>
        {code ? (
          <button type="button" className={styles.primary} onClick={copy}>
            <Copy size={15} aria-hidden="true" />
            {copied ? "已复制" : "复制重置码"}
          </button>
        ) : (
          <button
            type="button"
            className={styles.primary}
            disabled={busy}
            onClick={submit}
          >
            {busy ? "处理中…" : "确认" + labels[action]}
          </button>
        )}
      </div>
    </dialog>
  );
}

export default function AdminPanel({ onClose }: { onClose: () => void }) {
  const ref = useModal();
  const [page, setPage] = useState<Page>("用户管理");
  const [data, setData] = useState<Dashboard | null>(null);
  const [request, setRequest] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [choice, setChoice] = useState<Choice | null>(null);

  function refresh(notice = "") {
    setBusy(true);
    setError("");
    setMessage(notice);
    setRequest((n) => n + 1);
  }
  useEffect(() => {
    const abort = new AbortController();
    getDashboard(abort.signal)
      .then(
        (next) => {
          if (!abort.signal.aborted) setData(next);
        },
        (reason) => {
          if (!abort.signal.aborted) {
            setError(
              reason instanceof Error
                ? reason.message
                : "获取管理数据失败，请刷新。",
            );
          }
        },
      )
      .finally(() => {
        if (!abort.signal.aborted) setBusy(false);
      });
    return () => abort.abort();
  }, [request]);

  const status = data?.backup.status;
  useEffect(() => {
    if (
      page !== "资源与备份" ||
      busy ||
      choice ||
      error ||
      (status !== "pending" && status !== "running")
    )
      return;
    const timer = window.setTimeout(() => refresh(), 5000);
    return () => window.clearTimeout(timer);
  }, [page, busy, status, choice, error]);

  async function save(settings: Limits) {
    if (busy) return;
    setMessage("");
    setError("");
    if (settings.maxPdfMB > settings.quotaMB) {
      setError("单篇 PDF 上限不能超过每人文献空间。");
      return;
    }
    setBusy(true);
    try {
      await executeAdmin({ action: "settings", ...settings });
      window.dispatchEvent(new Event(RECHECK_SESSION));
      refresh("注册与用量设置已保存。");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存失败，请重试。");
      setBusy(false);
    }
  }
  return (
    <>
      <dialog
        ref={ref}
        className={styles.panel}
        aria-labelledby="admin-title"
        onCancel={(e) => {
          e.preventDefault();
          onClose();
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header className={styles.header}>
          <h2 id="admin-title">管理控制台</h2>
          <button
            type="button"
            aria-label="刷新管理数据"
            title="刷新管理数据"
            onClick={() => refresh()}
            disabled={busy}
          >
            <RefreshCw size={17} aria-hidden="true" />
          </button>
          <button type="button" aria-label="关闭管理控制台" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <nav className={styles.tabs} aria-label="管理控制台">
          {pages.map((name) => (
            <button
              type="button"
              key={name}
              aria-current={page === name ? "page" : undefined}
              onClick={() => {
                setPage(name);
                setMessage("");
              }}
            >
              {name}
            </button>
          ))}
        </nav>
        <div className={styles.content} key={page}>
          {error && (
            <p role="alert" className={styles.danger}>
              {error}
            </p>
          )}
          {message && (
            <p role="status" className={styles.good}>
              {message}
            </p>
          )}
          {busy && !data && <p role="status">正在读取管理数据…</p>}
          {data && (
            <>
              {page === "用户管理" && (
                <Members data={data} choose={setChoice} />
              )}
              {page === "注册设置" && (
                <Registration
                  key={JSON.stringify(data.settings)}
                  settings={data.settings}
                  busy={busy}
                  save={save}
                />
              )}
              {page === "资源与备份" && (
                <Resources
                  data={data}
                  backup={() => setChoice({ action: "backup" })}
                />
              )}
              {page === "操作日志" &&
                (data.events.length ? (
                  <ol className={styles.events}>
                    {data.events.map(({ action, at, target }, index) => (
                      <li key={at + index}>
                        <time dateTime={at}>{date(at)}</time>
                        <span>
                          {labels[action as keyof typeof labels] ?? action}
                        </span>
                        <strong>{target}</strong>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className={styles.empty}>暂无操作记录</p>
                ))}
            </>
          )}
        </div>
      </dialog>
      {choice && (
        <ConfirmAction
          choice={choice}
          close={() => setChoice(null)}
          refresh={refresh}
        />
      )}
    </>
  );
}
