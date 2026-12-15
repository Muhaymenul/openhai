import type { Clue, Hit, Lens, Study } from "./types";

const theories: [string, RegExp][] = [
  ["自我决定理论", /自我决定理论|self[- ]determination theory/i],
  [
    "自我调节学习",
    /自我调[节控]学习(?:理论|模型|框架)|self[- ]regulated learning (?:theory|framework|model)/i,
  ],
  ["认知负荷理论", /认知负荷理论|cognitive load theory/i],
  ["社会认知理论", /社会认知理论|social cognitive theory/i],
  ["建构主义", /建构主义|constructivis[mt]/i],
  ["社会文化理论", /社会文化理论|sociocultural theory/i],
  ["期望价值理论", /期望价值理论|expectancy[- ]value theory/i],
  ["技术接受模型", /技术接受模型|technology acceptance model/i],
  ["活动理论", /活动理论|activity theory/i],
  ["行为主义", /行为主义|behaviou?ris[mt]/i],
  ["多媒体学习理论", /多媒体学习理论|theory of multimedia learning/i],
];

const outcomes: [string, RegExp][] = [
  [
    "学业表现",
    /成绩|学业表现|考试分数|achievement|academic performance|test scores?/i,
  ],
  ["学习动机", /动机|motivation/i],
  ["学习投入", /参与度|学习投入|engagement/i],
  [
    "认知负荷",
    /认知负荷(?!理论|框架|模型)|cognitive load(?! (?:theory|framework|model))/i,
  ],
  ["学习保持", /保持率|学习保持|retention/i],
  ["自我效能", /自我效能|self[- ]efficacy/i],
  ["学习效果", /学习效果|学习成效|learning outcomes?/i],
];

function theory(quote: string): string | undefined {
  return (
    theories.find(([, pattern]) => pattern.test(quote))?.[0] ??
    /(?:基于|依据|引入|发展|扩展|采用|提出|拓展|运用)(?:了)?(\p{Script=Han}{2,10}?(?:理论|模型|框架))/u.exec(
      quote,
    )?.[1]
  );
}

function outcome(quote: string) {
  const targets = outcomes.filter(([, pattern]) => pattern.test(quote));
  // A sentence with several measures or conflicting directions needs manual review.
  if (
    targets.length !== 1 ||
    /[?？]|可能|是否|假设|预计|\b(?:may|might|expect|hypothes\w*)\b/i.test(
      quote,
    )
  )
    return;
  const neutral =
    /(?:无|未见|未发现|没有|未能|未|不)(?:统计学)?显著|无明显(?:影响|变化|差异)|\b(?:not (?:statistically )?significant\w*|no (?:significant )?(?:effect|difference|impact|improvement)|non[- ]?significant)\b/i.test(
      quote,
    );
  const raised =
    /提高|上升|提升|增加|改善|促进|正向|正相关|\b(?:higher|increase[ds]?|improve[ds]?|positive)\b/i.test(
      quote,
    );
  const lowered =
    /降低|下降|减少|抑制|负向|负相关|\b(?:lower|decrease[ds]?|reduce[ds]?|negative)\b/i.test(
      quote,
    );
  if (raised && lowered) return;
  if (
    !neutral &&
    ((!raised && !lowered) ||
      /(?:不|没有|未|并非)|\b(?:not|no|never|failed|didn.t)\b/i.test(quote))
  )
    return;
  return {
    name: targets[0][0],
    sign: neutral
      ? "未见显著差异"
      : raised
        ? "上升或正向关系"
        : "下降或负向关系",
  };
}

export function chronological(studies: Study[]) {
  return [...studies].sort(
    (a, b) => (a.year ?? Infinity) - (b.year ?? Infinity),
  );
}

function signals(hit: Hit) {
  const quote = hit.source.quote.replace(/\s+/g, " ");
  return {
    ...hit,
    theory: theory(quote),
    outcome: outcome(quote),
    extension:
      /拓展|扩展|修订|修正|整合|改进|\b(?:extend\w*|revis\w*|adapt\w*|integrat\w*)\b/i.test(
        quote,
      ),
  };
}

export function deriveClues(studies: Study[]): Clue[] {
  const rows = chronological(studies).map((study) => ({
    ...study,
    hits: study.hits.map(signals),
  }));
  const clues: Clue[] = [];
  const counts = { thread: 0, theory: 0, debate: 0 };
  for (const [i, later] of rows.entries()) {
    let linked = false;
    for (let j = i - 1; j >= 0; j--) {
      const earlier = rows[j];
      const paired = new Set<Lens>();
      const dated = earlier.year && later.year && earlier.year < later.year;
      for (const a of earlier.hits) {
        for (const b of later.hits) {
          const topic = a.terms.find((term) => b.terms.includes(term));
          if (!topic) continue;
          const add = (kind: Lens, label: string, reason: string) => {
            if (paired.has(kind) || counts[kind] >= 12) return;
            clues.push({ kind, label, reason, evidence: [a.source, b.source] });
            counts[kind]++;
            paired.add(kind);
          };
          // A single nearest earlier match per study prevents a fully connected graph.
          if (!linked) {
            add(
              "thread",
              dated ? "同题研究" : "共同议题",
              dated
                ? `${earlier.year} 年与 ${later.year} 年的两篇研究都涉及“${topic}”，可对照研究对象和方法的变化。`
                : `两篇研究都涉及“${topic}”。同年或年份不全，暂不判断先后。`,
            );
            linked = true;
          }
          if (a.theory && b.theory && (a.theory !== b.theory || b.extension)) {
            const difference =
              a.theory === b.theory
                ? `两篇均提到“${a.theory}”，第二篇含有调整或扩展的表述。`
                : `两篇涉及“${topic}”的研究分别提到“${a.theory}”和“${b.theory}”。`;
            add(
              "theory",
              dated ? "理论演变线索" : "理论对照",
              difference +
                (dated
                  ? "可核查后文是否引用、扩展或修订了前文的解释。"
                  : "年份无法区分先后，可比较两种表述的适用范围。"),
            );
          }
          if (
            a.outcome &&
            b.outcome &&
            a.outcome.name === b.outcome.name &&
            a.outcome.sign !== b.outcome.sign
          ) {
            add(
              "debate",
              "结论差异线索",
              `围绕“${topic}”，两篇对“${a.outcome.name}”分别出现“${a.outcome.sign}”与“${b.outcome.sign}”的表述。请核对样本、测量方法和显著性。`,
            );
          }
        }
      }
    }
  }
  return clues;
}
