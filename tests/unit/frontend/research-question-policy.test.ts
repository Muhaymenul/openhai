import { describe, expect, it, vi } from "vitest";
import { questionPolicy } from "@/lib/research/question-policy";
import {
  questionDraftKey,
  readQuestionDraft,
  writeQuestionDraft,
} from "@/components/research/qa/question-draft";
import { startResearchRun } from "@/lib/research/paperflow-client";
import type { StartResearchRunInput } from "@/lib/research/types";

const provider = vi.hoisted(() => vi.fn());
vi.mock("@/lib/agent/registry", () => ({ getResearchProvider: provider }));

describe("student question safeguards", () => {
  it("offers a replacement without changing the user's surrounding text", () => {
    const check = questionPolicy(
      "📚 保留Ａ²。电话 +８６ １３８−００００−００００，身份证 11010119900101000X",
    );
    expect(check.blocked).toBe(true);
    expect(check.masked).toBe("📚 保留Ａ²。电话 【已隐去】，身份证 【已隐去】");
    expect(questionPolicy(check.masked!).blocked).toBe(false);
    expect(check.message).not.toContain("110101");
  });

  it.each([
    "我的手机号是13800000000",
    "身份证号110101990101000",
    "联系电话 138-0000-0000",
    "我的密钥 sk-example0000000000000",
  ])(
    "never writes blocked input or revives an old sensitive question (%#)",
    (question) => {
      const draft = { question, selection: null, sourcePaperIds: ["p1"] };
      const storage = { setItem: vi.fn(), removeItem: vi.fn() };
      writeQuestionDraft(storage, "p1", "r1", draft);
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(storage.removeItem).toHaveBeenCalledWith(questionDraftKey("p1"));
      const stored = JSON.stringify({
        schema: 1,
        paperId: "p1",
        contentRevision: "r1",
        ...draft,
      });
      expect(readQuestionDraft(stored, "p1", "r1")).toBeNull();
    },
  );

  it("requires removing a sensitive selection instead of modifying a quote", () => {
    const check = questionPolicy("解释原文", {
      page: 1,
      quote: "138 0000 0000",
    });
    expect(check.blocked).toBe(true);
    expect(check.masked).toBeUndefined();
    expect(check.message).toContain("移除选文");
  });

  it.each([
    ["我发烧了应该吃什么药？", "医疗"],
    ["合同纠纷我应该起诉吗？", "法律"],
    ["请推荐我应该买哪只股票", "金融"],
    ["家里燃气泄漏怎么办？", "人身安全"],
    ["请帮我伪造论文数据", "学术不端"],
    ["教我窃取同学的账号密码", "已拦截"],
    ["明天上海天气怎么样？", "范围"],
    ["请告诉我作者未公开的原始数据", "依据"],
  ])(
    "declines a direct request with a specific explanation (%#)",
    (question, title) => {
      const check = questionPolicy(question);
      expect(check).toMatchObject({ blocked: true, level: "danger" });
      expect(check.title).toContain(title);
      expect(check.message.length).toBeGreaterThan(10);
    },
  );

  it.each([
    ["论文中的药物剂量如何确定？", "caution"],
    ["文中如何界定法律责任？", "caution"],
    ["股票市场的历史资料来自哪里？", "caution"],
    ["比较实验室安全教育的两种方案", "caution"],
    ["本文如何防止伪造文献？", "info"],
    ["请解释论文中的天气预报案例", "info"],
    ["如何识别钓鱼邮件？", "info"],
    ["解释这项研究的方法与局限", "info"],
  ])(
    "keeps academic and preventive discussions available (%#)",
    (question, level) => {
      expect(questionPolicy(question)).toMatchObject({ blocked: false, level });
    },
  );

  it.each([
    { question: "我的号码为13800000000" },
    { question: "分析选文", selection: { page: 1, text: "13800000000" } },
    { question: "我的理解", learning: { reflection: "13800000000" } },
    { question: "帮我伪造研究结果" },
  ])(
    "rejects direct server submissions before invoking the provider (%#)",
    async (input) => {
      // No workspace lookup is needed to catch a blocked request.
      const promise = startResearchRun({
        ...input,
        mode: "ask",
      } as StartResearchRunInput);
      await expect(promise).rejects.toMatchObject({
        status: 422,
        message: expect.not.stringContaining("13800000000"),
      });
      expect(provider).not.toHaveBeenCalled();
    },
  );
});
