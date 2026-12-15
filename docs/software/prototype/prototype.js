"use strict";

const $ = id => document.getElementById(id);
const papers = [
  {
    title: "同伴反馈与论据修订", page: 2, topic: "形成性评价", heading: "2　反馈与修订",
    intro: "六年级学生写完初稿后，交换文章并指出哪些观点还需要证据。每名学生收到两位同伴的书面反馈。",
    quote: "研究者对照初稿与修订稿，记录学生为原有主张补充论据的次数。",
    closure: "编码只覆盖同一写作任务的两份稿件。研究团队还收集了学生对建议是否有用的说明。",
    answer: "这里的结果指标是补充论据的次数。要判断整篇文章质量是否提高，还需要整体质量评分。",
    initial: "同伴反馈的结果以补充论据的次数衡量。\n\n待核对：教师反馈的研究采用了相同指标吗？"
  },
  {
    title: "教师反馈与引用格式", page: 4, topic: "写作教学", heading: "3　评阅程序",
    intro: "大学一年级学生完成课程论文初稿，教师标注了文内引文与书目著录规则。学生据此修订初稿。",
    quote: "研究者对照初稿与修订稿，逐项核对文内引用格式是否符合课程规范。",
    closure: "每一处引文只记录一次格式判定，未评价所引证据与中心论点的关联程度。",
    answer: "记录的是引文格式合规情况。即使格式正确，也需另外评估证据能否支持文章的中心论点。",
    initial: "教师反馈后核对了引用格式，需与补充论据的次数分开报告。"
  },
  {
    title: "自我调节与修订计划", page: 3, topic: "学习策略", heading: "2　观察过程",
    intro: "学生根据阅读笔记列出想修改的段落。每周访谈开始时，他们需要回顾计划并说明做出调整的原因。",
    quote: "访谈将学生提出的修订目标逐条与其自述的完成情况配对。",
    closure: "研究团队没有取得修订稿，因此只能讨论计划执行的自我报告。",
    answer: "可以从访谈中了解学生如何描述自己的修订过程。实际改动仍需调取稿件核对。",
    initial: "计划执行来自学生自述。后续可加入稿件复核。"
  }
];
const state = {
  view: "home", paper: 0, note: 0, count: 2, confirmed: false,
  marks: new Set(), comments: new Map(), notes: new Map(), drafts: new Map()
};
let toastTimer;
function notify(message) {
  clearTimeout(toastTimer);
  $("toast").textContent = message;
  toastTimer = setTimeout(() => { $("toast").textContent = ""; }, 2800);
}

// The offline gallery keeps only two main paintings mounted.
const assets = "../../../code/frontend/public/vendor/research-cover/";
const paintings = [
  ["school-of-athens", "雅典学院", "拉斐尔"],
  ["delivery-of-the-keys", "授钥图", "佩鲁吉诺"],
  ["heliodorus", "逐出圣殿", "拉斐尔"],
  ["feast-in-the-house-of-levi", "利未家的宴会", "委罗内塞"],
  ["last-supper", "最后的晚餐", "达·芬奇"],
  ["saint-mark-preaching", "圣马可在亚历山大传教", "贝利尼兄弟"]
];
const imagePath = i => assets + paintings[(i + paintings.length) % paintings.length][0] + ".webp";
let current = 0;
let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
let slideTimer, sequence = 0;

function galleryCaption() {
  const item = paintings[current];
  $("caption").textContent = item[2] + " · " + item[1];
  $("playState").textContent = paused ? "已暂停 · 单击继续" : "单击画作暂停";
  $("gallery").setAttribute("aria-label", item[1] + "，" + $("playState").textContent);
  $("gallery").setAttribute("aria-pressed", String(paused));
  document.querySelector(".wing.left").src = imagePath(current - 1);
  document.querySelector(".wing.right").src = imagePath(current + 1);
}
function scheduleSlide() {
  clearTimeout(slideTimer);
  const request = ++sequence;
  if (paused || state.view !== "home" || $("overlay").open || document.hidden) return;
  slideTimer = setTimeout(async () => {
    const next = (current + 1) % paintings.length;
    const outgoing = document.querySelector(".art.current");
    const incoming = document.querySelector(".art:not(.current)");
    incoming.src = imagePath(next);
    try { await incoming.decode(); } catch {
      if (request === sequence) scheduleSlide();
      return;
    }
    if (request !== sequence) return;
    incoming.alt = paintings[next][1];
    outgoing.alt = "";
    incoming.classList.add("current");
    outgoing.classList.remove("current");
    current = next;
    galleryCaption();
    scheduleSlide();
  }, 7800);
}
$("gallery").onclick = () => { paused = !paused; galleryCaption(); scheduleSlide(); };
document.addEventListener("visibilitychange", scheduleSlide);

function show(view) {
  clearTimeout(toastTimer);
  $("toast").textContent = "";
  state.view = view;
  for (const section of document.querySelectorAll(".view")) section.hidden = section.id !== view;
  $("nav").hidden = view === "home";
  for (const button of $("nav").children) {
    if (button.dataset.page === (view === "reader" ? "library" : view)) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  if (view === "home") {
    const p = papers[state.paper];
    $("resumeLabel").textContent = p.title + " · 第 " + p.page + " 页";
  } else if (view === "library") {
    $("paperCount").textContent = state.count + " 篇合成文献";
    listPapers($("list"), "");
  } else if (view === "notes") renderNote();
  else if (view === "graph") renderGraph();
  scheduleSlide();
  window.scrollTo(0, 0);
  if (view !== "home") $(view).querySelector("h1").focus({preventScroll:true});
}

function listPapers(container, keyword) {
  container.replaceChildren();
  papers.slice(0,state.count).forEach((p,i) => {
    if (![p.title,p.topic,p.intro,p.quote,p.closure].join(" ").includes(keyword.trim())) return;
    const row = document.createElement("button");
    row.className = "paperRow";
    row.dataset.open = String(i);
    const index = document.createElement("strong");
    const main = document.createElement("span");
    const title = document.createElement("b");
    const meta = document.createElement("small");
    const arrow = document.createElement("span");
    index.textContent = "0" + (i+1);
    title.textContent = p.title;
    meta.textContent = p.topic + " · 摘录第 " + p.page + " 页";
    arrow.textContent = "→";
    main.append(title, meta);
    row.append(index,main,arrow);
    container.append(row);
  });
  if (!container.childElementCount) container.textContent = "没有匹配的文献，试试「反馈」或「修订」。";
}
function markCurrent() {
  const active = state.marks.has(state.paper);
  $("quote").setAttribute("aria-pressed", String(active));
  $("evidence").hidden = !active;
  $("guide").hidden = active;
}
function read(i, marked=false) {
  state.paper = i;
  const p = papers[i];
  for (const field of ["heading","intro","quote","closure","answer"]) $(field).textContent = p[field];
  $("paperTitle").textContent = p.title;
  $("leaf").textContent = "教学研究示例　/　" + p.topic;
  $("folio").textContent = "—　" + p.page + "　—";
  $("excerpt").textContent = p.quote;
  $("comment").value = state.comments.get(i) || "";
  if (marked) state.marks.add(i);
  markCurrent();
  show("reader");
}
$("resume").onclick = () => read(state.paper);
$("quote").onclick = () => {
  if (state.marks.has(state.paper)) state.marks.delete(state.paper);
  else state.marks.add(state.paper);
  markCurrent();
  if (state.marks.has(state.paper) && window.innerWidth < 721) $("evidence").scrollIntoView({block:"center"});
};
$("commentSave").onclick = () => {
  state.comments.set(state.paper, $("comment").value.trim());
  notify("评论已暂存至本页");
};
$("compose").onclick = () => {
  state.note = state.paper;
  if (!state.notes.has(state.note) && !state.drafts.has(state.note)) {
    state.drafts.set(state.note, $("comment").value.trim() || papers[state.note].initial);
  }
  show("notes");
};

function renderNote() {
  const i = state.note;
  const p = papers[i];
  $("noteQuote").textContent = p.quote;
  $("noteSource").textContent = p.title + " · 第 " + p.page + " 页 ↗";
  $("draft").value = state.drafts.get(i) ?? state.notes.get(i) ?? p.initial;
  $("saveLabel").textContent = state.drafts.has(i) ? "本页草稿 · 待保存" :
      state.notes.has(i) ? "本页已保存 · 刷新后重置" : "示例判断 · 可编辑";
  $("noteIndex").replaceChildren();
  for (const id of new Set([...state.notes.keys(), ...state.drafts.keys()])) {
    if (id === i) continue;
    const item = document.createElement("button");
    item.className = "link";
    item.textContent = "另读 · " + papers[id].title;
    item.onclick = () => { state.note = id; renderNote(); };
    $("noteIndex").append(item);
  }
}
$("noteSource").onclick = () => read(state.note,true);
$("draft").oninput = () => {
  state.drafts.set(state.note,$("draft").value);
  $("saveLabel").textContent = "本页草稿 · 待保存";
};
$("saveNote").onclick = () => {
  if (!$("draft").value.trim()) return notify("请先写下判断");
  state.notes.set(state.note, $("draft").value);
  state.drafts.delete(state.note);
  renderNote();
  notify("笔记和原文出处已暂存");
};

function renderGraph() {
  $("edge").classList.toggle("confirmed",state.confirmed);
  $("status").textContent = state.confirmed ? "关系已确认" : "待核对证据";
  $("approve").textContent = state.confirmed ? "撤回确认" : "确认关系";
  $("approve").setAttribute("aria-pressed", String(state.confirmed));
  $("pair").replaceChildren();
  papers.slice(0,2).forEach((p,i) => {
    const cell = document.createElement("article");
    const label = document.createElement("h3");
    const quote = document.createElement("blockquote");
    const link = document.createElement("button");
    label.textContent = (i===0 ? "A　" : "B　") + p.title;
    quote.textContent = p.quote;
    link.className = "link";
    link.textContent = "查看第 " + p.page + " 页 ↗";
    link.dataset.open = String(i);
    cell.append(label,quote,link);
    $("pair").append(cell);
  });
}
$("approve").onclick = () => {
  state.confirmed = !state.confirmed;
  renderGraph();
  notify(state.confirmed ? "已确认两篇文献采用共同方法" : "已撤回，等待复核");
};

function dialog(mode) {
  $("dialogTitle").textContent = {find:"搜索文献库",upload:"导入论文",feed:"教育研究速递"}[mode];
  for (const id of ["find","upload","feed"]) $(id).hidden = id !== mode;
  $("sample").textContent = state.count === 3 ? "查看已导入文献" : "导入示例文献";
  $("openFeed").textContent = state.count === 3 ? "打开已保存文献 →" : "将示例加入文献库 →";
  $("overlay").showModal();
  scheduleSlide();
  if (mode === "find") {
    $("keyword").value = "";
    listPapers($("results"), "");
    $("keyword").focus();
  }
}
$("search").onclick = () => dialog("find");
$("keyword").oninput = () => listPapers($("results"),$("keyword").value);
$("import").onclick = () => dialog("upload");
$("journal").onclick = () => dialog("feed");
$("openFeed").onclick = $("sample").onclick = () => {
  const exists = state.count === papers.length;
  state.count = papers.length;
  $("overlay").close();
  if (exists) read(2);
  else { show("library"); notify("示例文献已加入文献库"); }
};
document.querySelector(".close").onclick = () => $("overlay").close();
$("overlay").addEventListener("close", scheduleSlide);
document.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.page) show(button.dataset.page);
  if (button.dataset.open !== undefined) {
    if ($("overlay").open) $("overlay").close();
    read(Number(button.dataset.open), state.view === "graph");
  }
});
document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !$("overlay").open) {
    event.preventDefault();
    dialog("find");
  }
});
galleryCaption();
show("home");
