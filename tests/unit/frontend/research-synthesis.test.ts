import { describe, expect, it, vi } from "vitest";
import { expandTerms, synthesize } from "@/lib/research/synthesis/search";
import { makeReview } from "@/lib/research/synthesis/draft";
import { workspaceCitationTarget } from "@/components/research/study/workspace-links";
import type { ResearchPaper } from "@/lib/research/types";

function paper(id: string, year = "2020"): ResearchPaper {
  return {
    id,
    title: "Paper " + id,
    year,
    authors: "Wu",
    pageCount: 8,
    contentRevision: "revision-" + id,
    tags: [],
    topic: "",
  } as ResearchPaper;
}

function compare(first: string, second: string, year = "2024") {
  return synthesize("反馈", [paper("new", year), paper("old", "2017")], (p) => [
    { page: p.id === "old" ? 4 : 2, text: p.id === "old" ? first : second },
  ]);
}

const early = "依据认知负荷理论，课堂反馈显著提高学业成绩。";
const late =
  "Based on self-determination theory, feedback had no significant effect on academic achievement.";

describe("跨文献逐页检索", () => {
  it("中英文术语双向检索，缩写不误配英文单词内部", () => {
    expect(expandTerms("formative assessment")[0]).toContain("形成性评价");
    const docs = [paper("a"), paper("b"), paper("c")];
    const text = ["Training is useful.", "AI in education", "人工智能与教育"];
    const result = synthesize("人工智能", docs, (p) => [
      { page: 1, text: text[docs.indexOf(p)] },
    ]);
    expect(result.studies.map((s) => s.id).sort()).toEqual(["b", "c"]);
  });
  it("覆盖多个概念的证据排在前面，保留断行与原始版本，不重复相同摘录", () => {
    const exact = "Feed-\nback and learning motivation.";
    const result = synthesize("反馈与学习动机", [paper("p")], () => [
      { page: 1, text: "反馈与评价。" },
      { page: 2, text: exact },
      { page: 3, text: exact },
    ]);
    expect(result.studies[0].hits).toHaveLength(2);
    expect(result.studies[0].hits[0].source).toMatchObject({
      page: 2,
      paperId: "p",
      quote: exact,
      contentRevision: "revision-p",
    });
  });
  it("仅正文匹配生成引用，跳过回收站、空白页、越界页与标题命中", () => {
    const read = vi.fn(() => [
      { page: 9, text: "反馈" },
      { page: 1, text: " " },
    ]);
    const result = synthesize(
      "反馈",
      [
        { ...paper("1"), title: "反馈" },
        { ...paper("2"), trashedAt: "today" },
      ],
      read,
    );
    expect(read).toHaveBeenCalledOnce();
    expect(result).toMatchObject({
      noText: 1,
      total: 1,
      matched: 0,
      studies: [],
      clues: [],
    });
  });
  it("按主题优先限制每次读取文献数、字符数和返回结果数", () => {
    const docs = Array.from({ length: 50 }, (_, i) => paper(String(i)));
    docs[49].tags = ["反馈"];
    const result = synthesize("反馈", docs, (p) => [
      {
        page: 1,
        text:
          p.id === "0" ? "x".repeat(120000) + "反馈" : "反馈能改善学习动机。",
      },
    ]);
    expect(result).toMatchObject({
      scanned: 40,
      total: 50,
      truncated: 1,
      matched: 39,
    });
    expect(result.studies).toHaveLength(12);
    expect(result.studies[0].id).toBe("49");
  });
});

describe("研究线索与来源绑定", () => {
  it("按时间排序，两篇原文均可追溯，跨语言候选包含理论和结论差异依据", () => {
    const result = compare(early, late);
    expect(result.clues.map((item) => item.kind)).toEqual([
      "thread",
      "theory",
      "debate",
    ]);
    for (const clue of result.clues) {
      expect(clue.evidence.map((s) => [s.paperId, s.page, s.quote])).toEqual([
        ["old", 4, early],
        ["new", 2, late],
      ]);
    }
    expect(result.clues[1].reason).toContain("自我决定理论");
    expect(result.clues[2].reason).toContain("未见显著差异");
  });
  it("缺少年份时不推断先后，同一理论不自动视作演变", () => {
    const result = compare(early, "认知负荷理论可用于解释反馈。", "");
    expect(result.clues.map((item) => item.label)).toEqual(["共同议题"]);
    expect(result.clues[0].reason).toContain("暂不判断先后");
  });
  it.each([
    "课堂反馈会降低学习动机。",
    "课堂反馈未能提高成绩。",
    "课堂反馈可能降低成绩。",
    "反馈降低成绩和动机。",
    "反馈提高学业成绩。",
    "课堂反馈是否降低成绩？",
  ])("指标、假设或方向不足时不生成争议（%s）", (quote) => {
    expect(
      compare(early, quote).clues.some((item) => item.kind === "debate"),
    ).toBe(false);
  });
  it("直接相反的方向作为候选保留，文献之间没有共同检索词时不连线", () => {
    expect(
      compare(early, "课堂反馈与成绩负相关。").clues.some(
        (c) => c.kind === "debate",
      ),
    ).toBe(true);
    const result = synthesize(
      "反馈 人工智能",
      [paper("a"), paper("b")],
      (p) => [
        { page: 1, text: p.id === "a" ? early : "人工智能辅助下成绩下降。" },
      ],
    );
    expect(result.clues).toEqual([]);
  });
});

describe("可回读的综述草稿", () => {
  it("仅引用所选文献；所有段落链接都能指向本地原文页，包含版本和逐字证据", () => {
    const result = compare(early, late);
    const draft = makeReview(result.question, result.studies, false)!;
    expect(draft.sources.map((item) => item.quote)).toEqual([early, late]);
    expect(draft.body).toContain("结论差异（候选）");
    const links = [...draft.body.matchAll(/\]\((\/workspace\?[^)]+)\)/g)];
    expect(links.length).toBeGreaterThan(2);
    for (const link of links) {
      const target = workspaceCitationTarget(link[1]);
      expect(target).not.toBeNull();
      expect(
        draft.sources.some(
          (source) =>
            source.paperId === target?.paperId &&
            source.page === target.page &&
            source.contentRevision === "revision-" + source.paperId,
        ),
      ).toBe(true);
    }
    const single = makeReview(
      result.question,
      result.studies.filter((s) => s.id === "old"),
      false,
    )!;
    expect(single.body).not.toContain("Paper new");
    expect(single.body).not.toContain("候选");
    expect(single.sources).toHaveLength(1);
    expect(makeReview(result.question, [], false)).toBeNull();
  });
  it("演示数据提示，用户问题、论文题目与摘录中的链接都只作普通文本", () => {
    const markup = "[offsite](https://invalid.example)";
    const result = synthesize(
      "反馈",
      [{ ...paper("x"), title: markup }],
      () => [{ page: 1, text: "合成功能测试材料。反馈" + markup }],
    );
    const draft = makeReview(markup, result.studies, result.demonstration)!;
    expect(draft.body).toContain("含演示材料");
    expect(draft.body).not.toContain(markup);
    expect(draft.sources[0].quote).toContain(markup);
  });
});
