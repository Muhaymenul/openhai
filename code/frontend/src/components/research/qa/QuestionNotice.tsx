import { Info, ShieldAlert, TriangleAlert } from "lucide-react";
import {
  needsPageEvidence,
  questionPolicy,
  type QuestionCheck,
} from "@/lib/research/question-policy";
import type { ResearchRun } from "@/lib/research/types";
import styles from "./question-notice.module.css";

function RiskNotice({ check, id }: { check: QuestionCheck; id?: string }) {
  const Icon = check.blocked ? ShieldAlert : TriangleAlert;
  return (
    <p
      id={id}
      className={styles.notice}
      data-level={check.level}
      role={check.blocked ? "alert" : "status"}
    >
      <Icon aria-hidden="true" size={16} />
      <span>
        <strong>{check.title}</strong>　{check.message}
      </span>
    </p>
  );
}

export function QuestionNotice({
  question,
  check,
  noticeId,
  onQuestion,
}: {
  question: string;
  check: QuestionCheck;
  noticeId: string;
  onQuestion(value: string): void;
}) {
  const masked = check.masked;
  return (
    <section className={styles.boundary} aria-label="阅读助手说明">
      <details>
        <summary>
          <Info aria-hidden="true" size={14} />
          {check.level === "info" && !question.trim() && (
            <span>{check.message}</span>
          )}
          {question.trim() && (
            <span>
              {check.blocked ? "未发送 · 已暂停暂存" : "请先核对资料"}
            </span>
          )}
          <strong>使用与保存</strong>
        </summary>
        <p>
          可解释选文、比较所选论文。自由讨论可能补充背景知识，勾选“仅依据原文”可限定范围。回答可能有误，请按页核对。
        </p>
        <p>
          草稿暂存在此浏览器，直至发送成功、清空输入或清除本机数据。发送后，问题及相关论文片段、笔记或研究记忆可能交给所选模型服务商生成回答并消耗额度。
        </p>
        <p>
          工作区对话没有固定到期日，保留至删除。清空对话不清除另存的笔记、自测或已有备份。备份由管理员管理，服务商按其自身规则保留数据。
        </p>
        <p>
          本机会拦截部分常见的手机号、身份证号、邮箱和密钥。替换后请核对再发送。检查可能遗漏，请先移除资料中的个人信息。
        </p>
      </details>
      {check.level !== "info" && <RiskNotice check={check} id={noticeId} />}
      {masked && (
        <button type="button" onClick={() => onQuestion(masked)}>
          替换敏感信息
        </button>
      )}
    </section>
  );
}

export function AnswerNotice({
  run,
  hasSources,
}: {
  run: ResearchRun;
  hasSources: boolean;
}) {
  const check = questionPolicy(run.question);
  return (
    <>
      {check.level === "caution" && <RiskNotice check={check} />}
      {run.status === "completed" &&
        !hasSources &&
        needsPageEvidence(run, check) && (
          <p className={styles.notice} data-level="caution" role="status">
            <TriangleAlert size={16} aria-hidden="true" />
            <span>
              <strong>缺少可核对的页码</strong>
              　请勿直接当作原文证据。可选中相关段落，勾选“仅依据原文”后再问。
            </span>
          </p>
        )}
    </>
  );
}
