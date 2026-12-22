import Image from "next/image";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { FloatingGallery } from "../home/FloatingGallery";
import { requestAccount, resetPassword, type Account } from "./account";
import styles from "./account.module.css";

type Mode = "login" | "register" | "reset";

export function SignIn({
  account,
  onSuccess,
}: {
  account: Account;
  onSuccess: (account: Account) => void;
}) {
  const [mode, setMode] = useState<Mode>("login");
  const register = mode === "register";
  const reset = mode === "reset";
  const usernameField = useRef<HTMLInputElement>(null);
  const [username, setUsername] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const claim =
    register &&
    !account.openTest &&
    username.trim().normalize("NFKC").toLowerCase() === "owner";

  function switchMode(next: Mode, message = "") {
    setMode(next);
    setError("");
    setVisible(false);
    setNotice(message);
    requestAnimationFrame(() => usernameField.current?.focus());
  }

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
    if (register && account.openTest && name.toLowerCase() === "owner") {
      setError("此用户名已保留，请选择其他用户名。");
      return;
    }
    if (mode !== "login" && password !== form.get("confirmation")) {
      setError("两次输入的密码不一致，请重新确认。");
      return;
    }
    setBusy(true);
    setVisible(false);
    setError("");
    setNotice("");
    try {
      if (reset) {
        await resetPassword(
          name,
          password,
          String(form.get("code") ?? "").trim(),
        );
        switchMode("login", "密码已更新，请使用新密码登录。");
        setBusy(false);
        return;
      }
      const result = await requestAccount("POST", {
        action: register ? "register" : "login",
        username: name,
        password,
        remember: form.has("remember"),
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
      <div className={styles.art}>
        <FloatingGallery cover />
      </div>
      <section className={styles.panel} aria-labelledby="account-title">
        <div className={styles.brand}>
          <Image
            src="/vendor/research-cover/brand.webp"
            width={40}
            height={44}
            alt=""
          />
          教研阅记
        </div>
        <div className={styles.inner}>
          <h1 id="account-title">
            {reset ? "重置密码" : register ? "创建个人账户" : "登录个人工作区"}
          </h1>
          <p className={styles.lead}>
            {reset
              ? "向管理员索取 15 分钟内有效的一次性重置码。重置成功后，请重新配置个人模型密钥。"
              : register
                ? "注册后即可导入论文，模型密钥可稍后配置。"
                : "导入论文，向阅读助手提问。跟随引用回到原文，再把发现记进笔记。"}
          </p>
          <form
            key={mode}
            className={styles.form}
            onSubmit={submit}
            method="post"
          >
            <label>
              用户名
              <input
                ref={usernameField}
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
            {reset && (
              <label>
                一次性重置码
                <input
                  name="code"
                  type="password"
                  autoComplete="one-time-code"
                  spellCheck={false}
                  required
                  placeholder="粘贴管理员发来的重置码"
                />
              </label>
            )}
            <div>
              <label htmlFor="account-password">
                {reset ? "新密码" : "密码"}
              </label>
              <div className={styles.password}>
                <input
                  id="account-password"
                  name="password"
                  type={visible ? "text" : "password"}
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  minLength={mode === "login" ? undefined : 12}
                  maxLength={128}
                  placeholder={
                    mode === "login" ? "输入个人密码" : "12–128 个字符"
                  }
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
            {mode !== "login" && (
              <label>
                {reset ? "确认新密码" : "确认密码"}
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
                旧资料认领码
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
            {!reset && (
              <div className={styles.options}>
                <label>
                  <input type="checkbox" name="remember" />
                  在此设备保持登录 7 天
                </label>
                {!register && account.adminReady && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => switchMode("reset")}
                  >
                    忘记密码？
                  </button>
                )}
              </div>
            )}
            {notice && (
              <p role="status" className={styles.status}>
                {notice}
              </p>
            )}
            {register && !account.registrationOpen && (
              <p role="status" className={styles.error}>
                暂未开放注册，请联系管理员。
              </p>
            )}
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
            <button
              type="submit"
              className={styles.primary}
              disabled={busy || (register && !account.registrationOpen)}
            >
              {busy
                ? "请稍候…"
                : reset
                  ? "更新密码"
                  : register
                    ? "注册并进入"
                    : "登录"}
              {!busy && <ArrowRight size={18} aria-hidden="true" />}
            </button>
          </form>
          <div className={styles.switch}>
            {mode === "login" && !account.registrationOpen ? (
              "暂未开放注册，请联系管理员。"
            ) : (
              <>
                {register ? "已有个人账户？" : reset ? "" : "还没有个人账户？"}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    switchMode(mode === "login" ? "register" : "login")
                  }
                >
                  {mode === "login" ? "注册账户" : "返回登录"}
                </button>
              </>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
