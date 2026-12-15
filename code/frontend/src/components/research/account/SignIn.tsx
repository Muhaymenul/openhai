import Image from "next/image";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { requestAccount, type Account } from "./account";
import styles from "./account.module.css";

export function SignIn({
  onSuccess,
}: {
  onSuccess: (account: Account) => void;
}) {
  const [register, setRegister] = useState(false);
  const [username, setUsername] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const claim =
    register && username.trim().normalize("NFKC").toLowerCase() === "owner";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const name = username.trim().normalize("NFKC");
    const password = String(form.get("password") ?? "");
    if (!/^[\p{Script=Han}A-Za-z0-9_.-]{3,32}$/u.test(name)) {
      setError("用户名限 3–32 个中文、英文字母、数字或 _ . - 符号。");
      return;
    }
    if (register && password !== form.get("confirmation")) {
      setError("两次输入的密码不一致，请重新确认。");
      return;
    }
    setBusy(true);
    setVisible(false);
    setError("");
    try {
      const result = await requestAccount("POST", {
        action: register ? "register" : "login",
        username: name,
        password,
        ...(claim
          ? { ownerCode: String(form.get("ownerCode") ?? "").trim() }
          : {}),
      });
      if (!result.user) throw new Error("请重新登录。");
      onSuccess(result);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "暂时无法连接工作区，请重试。",
      );
      setBusy(false);
    }
  }

  return (
    <main className={styles.entry}>
      <figure className={styles.art}>
        <figcaption>
          雅典学院 <span>拉斐尔</span>
        </figcaption>
      </figure>
      <section className={styles.panel} aria-labelledby="account-title">
        <div className={styles.brand}>
          <Image src="/logo.png" width={40} height={44} alt="" />
          教研阅记
        </div>
        <div className={styles.inner}>
          <h1 id="account-title">
            {register ? "创建个人账户" : "登录个人工作区"}
          </h1>
          <p className={styles.lead}>
            {register
              ? "注册后即可导入论文，模型密钥可稍后配置。"
              : "继续阅读，整理批注与研究笔记。"}
          </p>
          <form
            key={String(register)}
            className={styles.form}
            onSubmit={submit}
          >
            <label>
              用户名
              <input
                name="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={
                  register ? "3–32 个字符，可使用中文" : "输入个人用户名"
                }
                required
              />
            </label>
            <div>
              <label htmlFor="account-password">密码</label>
              <div className={styles.password}>
                <input
                  id="account-password"
                  name="password"
                  type={visible ? "text" : "password"}
                  autoComplete={register ? "new-password" : "current-password"}
                  minLength={register ? 12 : undefined}
                  maxLength={128}
                  placeholder={register ? "12–128 个字符" : "输入个人密码"}
                  required
                />
                <button
                  type="button"
                  onClick={() => setVisible(!visible)}
                  aria-label={visible ? "隐藏密码" : "显示密码"}
                >
                  {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
            {register && (
              <label>
                确认密码
                <input
                  name="confirmation"
                  type="password"
                  autoComplete="new-password"
                  placeholder="再次输入密码"
                  required
                  maxLength={128}
                />
              </label>
            )}
            {claim && (
              <label>
                管理员认领码
                <input
                  type="password"
                  name="ownerCode"
                  autoComplete="off"
                  required
                />
                <small>
                  owner 用于接管旧版资料。管理员可在部署目录运行
                  <code>python -B deploy/setup.py owner-code</code>
                  查看认领码。普通组员请换用其他用户名。
                </small>
              </label>
            )}
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
            <button type="submit" className={styles.primary} disabled={busy}>
              {busy ? "请稍候…" : register ? "注册并进入" : "登录"}
              {!busy && <ArrowRight size={18} aria-hidden="true" />}
            </button>
          </form>
          <div className={styles.switch}>
            {register ? "已有个人账户？" : "还没有个人账户？"}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setRegister(!register);
                setError("");
                setVisible(false);
              }}
            >
              {register ? "返回登录" : "注册账户"}
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
