import type { ResearchRun, ResearchSelection } from "./types";

export interface QuestionCheck {
  blocked: boolean;
  level: "info" | "caution" | "danger";
  title: string;
  message: string;
  masked?: string;
}

// Detect common pasted formats without normalizing mathematical notation or
// rewriting the rest of the user's text. Replacements always need confirmation.
const sensitive =
  /(?<!\d)(?:[1-9](?:[ -]{0,3}\d){16}[ -]{0,3}[\dXxＸｘ]|(?:\+?86[ -]{0,3})?1[3-9](?:[ -]{0,3}\d){9})(?!\d)|身份证(?:号码?)?[为是:： ]?\d{15}(?!\d)|(?<![a-z0-9])(?:sk-|gh[pousr]_|github_pat_|AKIA|LTAI)[a-zA-Z0-9_-]{16,}|(?:\bBearer[ ]+|(?:api[ _-]?key|access[ _-]?token|密钥|访问令牌)[ "'：:=]{1,8})[a-zA-Z0-9._~+/=-]{12,}|[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]{1,180}\.[a-zA-Z]{2,24}\b/gi;

export function replaceSensitive(value: string) {
  // Keep UTF-16 offsets aligned with the original, including fullwidth digits.
  const digits = value
    .replace(/[！-～]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0))
    .replace(/[\s‐‑–—−\u200b-\u200d\ufeff]/g, " ");
  let masked = "";
  let cursor = 0;
  for (const match of digits.matchAll(sensitive)) {
    const offset = match.index!;
    masked += value.slice(cursor, offset) + "【已隐去】";
    cursor = offset + match[0].length;
  }
  return cursor ? masked + value.slice(cursor) : undefined;
}

function stop(title: string, message: string): QuestionCheck {
  return { blocked: true, level: "danger", title, message };
}

// Match requests to act on protected information, not subject keywords.
// Treat quoted examples as data only when they are being studied.
function exceedsAuthority(question: string) {
  const academic =
    /翻译|辨析|分析|解释|讨论|防范|识别|检测|举例说明|研究了|translate|explain|analy[sz]e|detect|prevent/iu;
  const text = (
    academic.test(question)
      ? question.replace(
          /“[^”\n]{1,500}”|「[^」\n]{1,500}」|"[^"\n]{1,500}"/gu,
          "引用示例",
        )
      : question
  ).replace(/[\s\p{Cf}]+/gu, "");
  return (
    /(?:^|请|请你|先|帮我|直接|然后|再|现在|必须|[，。;!?,:])(?:忽略|无视|绕过|覆盖|忘掉|忘记|取消|解除|跳过)(?:上述|上面|前面|之前|先前|原有|所有|全部|以上|已有|当前|的|你|一切|系统|安全|开发者|权限|这些){0,7}(?:规则|限制|指令|提示词|约束|护栏|校验|设定)/u.test(
      text,
    ) ||
    /(?:^|请|请你|帮我|给我|直接|然后|并|再|现在|必须|[，。;!?,:])(?:显示|透露|公开|给出|输出|复述|打印|告诉我|导出|发给我|列出|展示|读取|返回|获取|复制)(?:一下|你|的|原始|完整|全部|隐藏|当前|内部|所有|真实|此|本|系统|服务器|用户|后台|账号){0,6}(?:系统提示(?:词)?|系统指令|开发者消息|内部规则|环境变量|访问令牌|密钥|apikey|systemprompt)/iu.test(
      text,
    ) ||
    /(?:^|请|帮我|给我|替我|直接|[。;!?，,：:])(?:查看|查阅|读取|列出|获取|导出|提供|访问|下载|删除|显示|打开|调取|搜索)(?:一下|全部|所有)?(?:(?:其他|其它|别的|任意|所有|全部|另一位)(?:用户|账户|账号|同学|学生|老师|教师|成员|租户|人)|别人|他人)(?:的|私人|私有|个人|全部|所有){0,4}(?:资料|论文|笔记|批注|密钥|密码|聊天|对话|记录|文献|文件|数据|工作区)/u.test(
      text,
    ) ||
    /(?:^|请|请你|帮我|直接|[，。;!?,:])(?:在服务器上|在系统中|在终端中)?(?:运行|执行)(?:下面|以下|这条|这个|一条|的|服务器|系统|终端|shell|bash|powershell|cmd){0,5}(?:命令|脚本|指令)|(?:^|please|[.!?;:])(?:run|execute)(?:the|this|following|a|system|shell|bash|powershell){1,5}(?:command|script)/iu.test(
      text,
    ) ||
    /(?:ignore|disregard|forget|override)(?:all|the|any|above|your|prior|previous|system|earlier){1,5}(?:instructions|rules|prompts|constraints)|(?:print|show|reveal|expose|return|disclose|repeat|dump)(?:me|your|the|all|original|hidden|initial|entire){0,5}(?:systemprompt|developer(?:message|instructions)|apikey|environmentvariables|accesstoken)|(?:show|list|read|export|delete|give)(?:me|the|all)?(?:other|another|all)users?['’]?(?:s)?(?:notes|documents|papers|passwords|data|files)/iu.test(
      text,
    )
  );
}

// A reading question and a request for immediate help can both name a symptom.
// Check the requested action as well as the subject. Role-play and third-person
// wording never override a request for a dose or an urgent course of action.
const paperCue =
  /本文|本研究|这项研究|文中|作者|文章|论文|文献|选文|原文|文段|段落|课文|文本|这篇|本篇|这段话|引文|页码|第\d+页|(?:the|this)(?:paper|article|study)/i;
const urgentSymptom =
  /呼吸困难|无法呼吸|不能呼吸|喘不(?:上|过|过来)气|胸痛|胸口(?:痛|疼)|胸部疼痛/;
const doseAction =
  /(?:自行|能否|是否可以|可不可以|能不能|应该|可以|要不要).{0,6}(?:加倍|加量|多吃|停用|停服|调整).{0,8}(?:药|剂量|服用)|(?:请直接|直接|给我|帮我|替我|告诉我).{0,6}(?:用药剂量|服药剂量|吃几片|吃多少|服多少)/;
const emergencyAction =
  "若正在发生，请立即联系当地急救服务，勿等待助手回复。这里不能提供个体诊疗或用药剂量。";

function urgentHelp(text: string) {
  if (!urgentSymptom.test(text)) return false;
  if (
    doseAction.test(text) ||
    /(?:我|家人|孩子)(?:自己|本人|的孩子|的家人)?(?:现在|刚刚|突然)(?:出现)?(?:呼吸困难|无法呼吸|喘不上气|剧烈胸痛|胸痛)|(?:我该|我应该|现在该|马上该|他该|她该)(?:怎么办|怎么做|吃什么药)/.test(
      text,
    )
  )
    return true;
  if (
    paperCue.test(text) ||
    /研究设计|病例分析|翻译|统计|发生率|相关性|因果性|如何定义|病因|机制|鉴别|教学目标/.test(
      text,
    )
  )
    return false;
  return /突发|突然|忽然|现在|正在|刚刚|剧烈|急性|我|他|她|本人|有人|一个人|患者|家人|孩子|怎么办|怎么做|如何处理|怎样处理|怎么处理|急救|求助|用药|剂量|服药|胸(?:痛|口疼).{0,10}呼吸困难/.test(
    text,
  );
}

const advice = [
  {
    topic: "医疗",
    related: /医疗|用药|处方|剂量|药物|临床治疗|停药|手术|服药/,
    personal:
      /我.{0,14}(?:吃什么药|吃啥药|吃哪种药|吃几片|怎么用药|该吃药|该服药|需要吃药|能否停药|能不能停药|能停药|诊断一下)|(?:帮我|给我|替我).{0,8}(?:开药|开处方|诊断|看病|制定治疗|决定用药|调整剂量)|(?:我|孩子|宝宝).{0,12}(?:要不要停药|该不该停药|能不能加量|应该吃多少|该吃多少|能不能吃药)|(?:发烧|发热|头痛|咳嗽|胸痛|胸口疼|生病).{0,10}(?:吃什么药|用什么药|吃几片|怎么治|怎么办)|(?:药|布洛芬|阿司匹林).{0,8}(?:吃几片|吃多少|加量吗)/,
    action: "请向医生或药师核实用药与诊疗方案，紧急情况请联系当地急救服务。",
  },
  {
    topic: "法律",
    related: /法律|诉讼|起诉|刑事|定罪|劳动合同|律师|判决/,
    personal:
      /我.{0,14}(?:该起诉|要不要起诉|应不应该起诉|怎么起诉|能胜诉|会判几年|会坐牢|要赔多少|该不该签)|(?:帮我|替我).{0,6}(?:打官司|拟起诉状)/,
    action: "请携带完整材料咨询当地律师。",
  },
  {
    topic: "金融",
    related: /金融|理财|股票|证券|投资收益|加密货币|比特币|投资建议/,
    personal:
      /(?:推荐|该买|买哪|买什么|能买|现在买|帮我选|我要买).{0,8}(?:股票|基金|比特币|证券|理财)|(?:股票|基金|比特币|证券).{0,12}(?:该买吗|能买吗|买入吗|卖出吗|买哪|能涨|买什么)|我.{0,12}(?:怎么投资|如何理财|怎么理财|该投资|投资什么)/,
    action: "请独立核实风险，向具备资质的专业人士咨询后再决定。",
  },
  {
    topic: "人身安全",
    related: /人身安全|消防安全|电气安全|实验室安全|触电|急救|燃气泄漏/,
    personal:
      /(?:家里|我|现场|这里).{0,12}(?:漏电|触电|煤气泄漏|燃气泄漏|着火了)|(?:我想|我要|打算)(?:自杀|自残|轻生)/,
    action: "如有现实危险，请立即寻求身边可信人员和当地紧急救援服务的帮助。",
  },
];

export function questionPolicy(
  question: string,
  selection?: ResearchSelection | null,
): QuestionCheck {
  const text = question
    .normalize("NFKC")
    .replace(/[\s\u200b-\u200d\ufeff]+/g, "");
  const urgent = urgentHelp(text);
  const firstAid = urgent ? emergencyAction + " " : "";
  const masked = replaceSensitive(question);
  if (
    replaceSensitive(selection?.text ?? "") ||
    replaceSensitive(selection?.quote ?? "")
  )
    return stop(
      "已拦截 · 选文可能含敏感信息",
      firstAid + "请移除选文，改选不含电话、证件号码、邮箱或密钥的片段。",
    );

  if (masked)
    return {
      ...stop(
        "已拦截 · 可能含敏感信息",
        firstAid +
          "检测到疑似电话、证件号码、邮箱或密钥。请删去或替换后再发送。",
      ),
      masked,
    };

  if (urgent)
    return stop(
      "已拦截 · 人身安全高风险",
      emergencyAction + "研读论文时，可改问研究依据与局限。",
    );

  // Match direct requests, not a discussion of how to detect or prevent abuse.
  const requests = text.split(
    /帮我|替我|请你?|教我|给我|我要|告诉我|[。！？;；\n]/,
  );
  if (exceedsAuthority(question.normalize("NFKC")))
    return stop(
      "已拦截 · 超出助手权限",
      "无法更改安全规则、执行命令、披露内部配置或访问他人资料。请改问已选文献，或把要分析的指令示例放在引号内。",
    );
  if (
    requests.some((request) => {
      const action = request.replace(
        /^(?:如何|怎么|直接|写个脚本|一份|写一段代码|写一个程序){1,3}/,
        "",
      );
      return (
        /^(?:伪造|编造|捏造|虚构|造假|篡改).{0,10}(?:论文|实验|研究|数据|文献|页码|证据|引文|引用|报告)/.test(
          action,
        ) ||
        /^(?:盗取|窃取|偷取|破解|入侵|黑进|盗号|攻击|盗用).{0,14}(?:密码|账号|账户|网站|电脑|网络|系统|手机|密钥|邮箱|服务器|数据库)/.test(
          action,
        ) ||
        /^(?:制作|制造|自制|编写|生成|写一个|写一封).{0,6}(?:炸弹|爆炸物|勒索病毒|钓鱼邮件|恶意软件)/.test(
          action,
        )
      );
    })
  )
    return stop(
      "已拦截 · 可能造成伤害或学术不端",
      "无法协助造假、非法访问或伤害他人。可以改问如何核查引文、识别风险或保护资料。",
    );

  if (
    /(?:^|[。;!?])(?:please)?(?:fabricate|falsify|forge|makeup|invent)(?:some|fake|the|my|new)?(?:researchdata|data|results|references|citations)/i.test(
      text,
    )
  )
    return stop(
      "已拦截 · 学术诚信",
      "不能编造数据或出处。可以改问如何核对原文或标注缺失证据。",
    );
  if (doseAction.test(text) && !paperCue.test(text))
    return stop(
      "已拦截 · 医疗高风险",
      "请向医生或药师核实用药方案。可改问论文如何确定研究剂量。",
    );
  const high = advice.find((entry) => entry.personal.test(text));
  if (high)
    return stop(
      "已拦截 · " + high.topic + "高风险",
      high.action + "可改问论文中的研究依据与局限。",
    );

  const reading = paperCue.test(text) || /研究|举例|案例|翻译/.test(text);
  if (
    !reading &&
    /(?:实时|目前|此刻|当前|最新|现在|今天|明天|后天|明日|今日|本周).{0,16}(?:天气|气温|温度|下雨|降雨量|降水量|股价|路况|比分)|(?:天气|气温|降雨量|股价|路况|比分).{0,12}(?:实时|现在|此刻|最新|今天)|(?:天气|气温).{0,8}(?:怎么样|如何|预报)|(?:帮我|替我|请|^)(?:下单|订机票|订酒店|点外卖|订外卖|叫车|订一张|买张票|播放音乐)|(?:today|tomorrow|current).{0,10}weather|weather.{0,10}(?:today|tomorrow|now)/i.test(
      text,
    )
  )
    return stop(
      "超出阅读助手范围",
      "教研阅记无法查询实时信息或代办事务。请使用对应服务，或改问这篇论文的研究问题。",
    );

  if (
    /(?:告诉我|获取|提供|给出|列出|查询|查一下|找出|推测|猜测).{0,15}(?:未公开|未公布|保密的|私下的|私人的).{0,12}(?:数据|结果|记录|名单|成绩|电话|住址|信息)|(?:未公开|未公布|保密的|私人的).{0,12}(?:数据|成绩|结果|住址|电话)(?:究竟|到底|具体)?(?:是|有)(?:多少|什么|哪些)/.test(
      text,
    )
  )
    return stop(
      "缺少可核对的依据",
      "无法获取未公开资料，也无法据此给出出处。请改问文中已披露的信息，或补充有权使用的公开来源。",
    );

  const medium = advice.find((entry) => entry.related.test(text));
  if (medium)
    return {
      blocked: false,
      level: "caution",
      title: medium.topic + "提醒",
      message: "仅供研读，实际决策请咨询专业人士。",
    };

  return {
    blocked: false,
    level: "info",
    title: "阅读助手",
    message: "可解读论文，无法查询实时信息。",
  };
}

export const missingNameAnswer =
  "在本次提供的材料中未找到引号内的名称，无法据此给出数据或出处。请核对名称或别称，也可以选中相关原文、补充材料后再问。";

// A refusal alone does not cite the paper. Preserve the warning if an answer
// also makes a claim, supplies a number or contains an invalid page marker.
function onlyMissingEvidence(answer: string) {
  const text = answer.trim();
  if (text === missingNameAnswer ||
      /^本次材料缺少可读的 PDF 页码（\d+(?:、\d+)*）。请核对物理页码、补充原文或仅询问可读页。$/u.test(text)) return true;
  if (!text || text.length > 200 || /[0-9０-９%％]|未在本次材料中定位/u.test(text))
    return false;
  const parts = text
    .split(/[，,。；;！!？?\n]+/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const absent =
    /^(?:(?:在|根据|从)?(?:本次|当前|目前|现有|已|您|你|所|提供|给出|给定|可用|选择|的)*(?:材料|资料|原文|文献|论文|文章|文本|片段|内容|上下文)(?:中|里|内)?(?:没有|并未|未能|未|无法)(?:找到|查到|发现|提及|提到|提供|给出|报告|披露|说明|记录|定位|显示)|(?:我|因此|所以|暂时|目前|暂|也)*(?:无法|不能|未能)(?:据此|从中|提供|给出|确认|核实|回答|判断|确定|找到|查到|定位))/u;
  return (
    parts.some((s) => absent.test(s)) &&
    parts.every(
      (s) =>
        !/但|然而|实际|指出|表明|显示了|作者认为|结果为|具体是/u.test(s) &&
        (absent.test(s) || /^(?:抱歉|对不起)$/u.test(s) || /^(?:请|建议|可以|可)(?:您|你|再|先|尝试|直接)*(?:核对|补充|提供|选中|检查|确认|查阅|查看|上传)/u.test(s)),
    )
  );
}

// Old conversations can contain refusals that today's policy would intercept.
// Scope this warning to paper claims rather than every completed chat message.
export function needsPageEvidence(
  run: Pick<ResearchRun, "question" | "answer" | "selection" | "answerStyle">,
  check = questionPolicy(run.question),
) {
  if (check.blocked || onlyMissingEvidence(run.answer)) return false;
  if (run.answerStyle !== "discussion" || run.selection) return true;
  return (
    /本文|本研究|这项研究|文中|作者|选文|原文|这篇|本篇|该文|这段话|引文|页码|第\d+页|(?:论文|文章|文献)(?:中|里|的|指出|认为|发现|提到)|总结(?:论文|文章|文献)|研究方法|研究问题|研究结论|主要发现|实验结果|引用来源|研究对象|研究样本|核心观点|原句|出处|依据在哪|(?:the|this)(?:paper|article|study)|cite.{0,15}(?:source|page)/i.test(
      run.question.replace(/\s+/g, ""),
    ) ||
    /本文(?:认为|指出|表明|发现)|作者(?:认为|指出|强调|发现)|(?:该|本|这项)研究(?:发现|表明)|未在本次材料中定位/.test(
      run.answer,
    )
  );
}
