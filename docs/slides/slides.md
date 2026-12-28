---
theme: seriph
title: 教研阅记 · openhai — 课程答辩
info: |
  ## 教研阅记 · openhai
  智能软件工程实践 · 课程答辩（第 17 周）

  线上体验：https://openhai.top/workspace
  源码：https://github.com/Muhaymenul/openhai
highlighter: shiki
lineNumbers: false
drawings:
  persist: false
transition: slide-left
routerMode: history
defaults:
  layout: default
fonts:
  provider: none
  sans: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Segoe UI", system-ui, sans-serif'
  serif: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif'
  mono: '"JetBrains Mono", "Fira Code", Consolas, monospace'
---

<div class="oh-cover">
  <div class="oh-cover-left">
    <div class="oh-cover-brand"><img src="/images/logo.svg" alt=""> 教研阅记 · openhai</div>
    <div class="oh-cover-title">让每一条研究结论，<br>都能回到原文的那一页</div>
    <div class="oh-cover-en">A traceable research reader for education</div>
    <div class="oh-cover-sub">面向教育学研究生、教师与教研小组的 Web 文献工作台：把批注、研究笔记、模型回答和跨文献关系连在一起。</div>
    <div class="oh-cover-line">可追溯 · 有护栏 · 真上线</div>
    <div class="oh-cover-meta">
      <b>智能软件工程实践 · 课程答辩</b>　·　2026 年 12 月 · 第 17 周<br>
      github.com/Muhaymenul/openhai　|　openhai.top/workspace
    </div>
  </div>
  <div class="oh-cover-right">
    <img src="/images/cover-athens.webp" alt="">
    <div class="oh-cover-credit">拉斐尔《雅典学院》· 教研阅记封面画作</div>
  </div>
</div>

<!--
【约 20 秒】各位老师、同学好。我们的作品是「教研阅记 · openhai」——一个可追溯的教育研究阅读工作台。
今天用 8 分钟讲清三件事：它解决什么问题、怎么实现、以及我们怎么证明它真的能用。
线上已经部署在 openhai.top，稍后演示。
-->

---
layout: default
---

<div class="oh-kicker">01 · 场景与问题</div>

# 从一次组会开始

<div class="oh-quote">组会讨论「课堂反馈在哪些条件下有用」。甲摘录了同伴互评的论文，乙找到分析教师反馈的论文——两人都写「反馈有效」，却用了不同的评价指标。下周再打开笔记时，谁还能在一分钟内指出样本、原文和页码？</div>

<div class="oh-grid oh-cols-3" style="margin-top:.55rem">
<div class="oh-card oh-card-accent">
<h3>① 回到原页</h3>
<p>摘录能否回到原页？<br>来源身份 = 论文 + 页码 + 内容版本 + 引文</p>
</div>
<div class="oh-card oh-card-accent">
<h3>② 放在一起比</h3>
<p>不同研究能否在同一组维度下比较？<br>关系候选 + 双侧证据 + 研究者确认</p>
</div>
<div class="oh-card oh-card-accent">
<h3>③ 接着上次</h3>
<p>上次讨论留下的问题能否接着解决？<br>项目记忆延续，来源失效即停用</p>
</div>
</div>

<div class="oh-banner" style="margin-top:.7rem">最小可追溯单位：一篇论文 · 一个内容版本 · 一页 · 一条可核对的引文</div>

<div class="oh-footbar"><span><b>定位</b>　面向教育学研究生、教师与教研小组的 Web 文献工作台</span><span>把两次判断留给研究者：证据是否支持笔记 · 两项研究能否建立关系</span></div>

<!--
【约 40 秒】先看一个组会场景：甲、乙各自读了一篇关于「反馈」的论文，都记了「反馈有效」，但用的指标不同。下周再打开笔记，很难说清结论依赖的原文在哪里。
我们要回答三个问题：摘录能不能回到原页、不同研究能不能放在一起比、上次的问题能不能接着解决。
所以产品把两次判断保留给研究者：这条证据能否支持我的笔记，以及两项研究是否足以建立某种关系。
-->

---
layout: default
---

<div class="oh-kicker">01 · 功能全景</div>

# 读、问、记、比、学，一个工作台完成

<div class="oh-grid oh-cols-5" style="margin-top:.75rem; gap:.65rem">
<div class="oh-card oh-card-accent">
<h3>读</h3>
<ul class="oh-list oh-list-sm">
<li>导入 PDF · 页级检索</li>
<li>拖选高亮 · 批注评论</li>
<li>笔记与 KaTeX 公式</li>
</ul>
</div>
<div class="oh-card oh-card-accent">
<h3>问</h3>
<ul class="oh-list oh-list-sm">
<li>选区问答 · 指定页问答</li>
<li>结构化论文卡</li>
<li>研究方法总结</li>
</ul>
</div>
<div class="oh-card oh-card-accent">
<h3>记</h3>
<ul class="oh-list oh-list-sm">
<li>研究笔记</li>
<li>项目记忆：决定 / 问题 / 认识</li>
<li>引文回跳原文</li>
</ul>
</div>
<div class="oh-card oh-card-accent">
<h3>比</h3>
<ul class="oh-list oh-list-sm">
<li>跨文献主题检索</li>
<li>研究脉络 · 理论演变 · 研究争议</li>
<li>图谱关系 · 综述草稿</li>
</ul>
</div>
<div class="oh-card oh-card-accent">
<h3>学</h3>
<ul class="oh-list oh-list-sm">
<li>1–5 题自测</li>
<li>自评调度：10 分钟 / 24 小时</li>
<li>期刊速递 Crossref</li>
</ul>
</div>
</div>

<div class="oh-grid oh-cols-3" style="margin-top:.65rem; gap:.65rem">
<div class="oh-card oh-card-plain">
<p><strong>看原文</strong>　文字层精确到页，拖选、高亮、批注、公式，缩放不丢对齐</p>
</div>
<div class="oh-card oh-card-plain">
<p><strong>问得有据</strong>　引用带 PDF 页码；「仅依据原文」可限定页；论文卡逐段逐句核验</p>
</div>
<div class="oh-card oh-card-plain">
<p><strong>管得住</strong>　个人账户与独立工作区、个人模型密钥、管理控制台与在线快照</p>
</div>
</div>

<div class="oh-footbar"><span>功能规格 <b>F01–F20</b> · 非功能 <b>N01–N08</b> · 18 条验收故事</span><span>docs/requirements/functional_spec.md</span></div>

<!--
【约 35 秒】围绕这个目标，功能分成五块：读、问、记、比、学。
读：导入、页级检索、拖选高亮和批注；问：选区问答、指定页问答、论文卡和研究方法总结；记：研究笔记与项目记忆；比：跨文献检索、三类关系线索、图谱和综述草稿；学：1 到 5 题自测与复习调度。
外加个人账户、个人模型密钥和管理控制台。规格里对应 F01 到 F20、18 条验收故事。
-->

---
layout: default
---

<div class="oh-kicker">01 · 产品实景</div>

# 打开一篇论文，就是它工作的样子

<div style="display:grid; grid-template-columns: 34% 66%; gap: 1rem; margin-top:.35rem">
<div>
<ol class="oh-steps">
<li><strong>读</strong>　翻到第 2 页，拖选两行 → 高亮；重选同一段只复用，不重复</li>
<li><strong>问</strong>　对选区提问；勾选「仅依据原文」，也可用「只看第 2 页」限定页码</li>
<li><strong>引</strong>　回答与论文卡里的页码都能点回原文</li>
<li><strong>核</strong>　论文卡逐段给出原句与页码；核验面板区分「原文匹配 / 相关原句 / 需核对」</li>
</ol>
<div style="margin-top:.35rem">
<span class="oh-tag green">选区问答</span>
<span class="oh-tag green">指定页</span>
<span class="oh-tag gold">论文卡</span>
<span class="oh-tag gold">逐句核验</span>
<span class="oh-tag">1–5 题自测</span>
</div>
</div>
<div>
<div class="oh-figure"><img src="/images/reader.webp" alt="阅读页：PDF 原文与阅读助手"></div>
<div class="oh-caption">阅读页：左侧 PDF 原文（文字层可拖选），右侧「阅读助手」，引用的页码可点击回跳。</div>
</div>
</div>

<!--
【约 30 秒】这是真实界面。左边是 PDF 原文，右边是阅读助手。
在第 2 页拖选两行就能高亮；选中文字后直接提问，也可以勾选「仅依据原文」并指定页码；生成的论文卡带原句和页码，点一下回到原文逐句核对。
-->

---
layout: default
---

<div class="oh-kicker">02 · 系统架构</div>

# 四个容器，三条数据边界

```mermaid {theme: 'neutral', scale: 0.78}
flowchart LR
  U(["组员浏览器 · /workspace"]) -->|"HTTPS · 个人会话"| G["gateway · Nginx"]
  subgraph HOST["一台主机 · Docker Compose"]
    G -->|"entry"| W["web · Next.js"]
    W -->|"storage · SQL"| DB[("db · PostgreSQL 18")]
    W -->|"research · 令牌"| E["engine · Python"]
  end
  W -.->|"题录与摘要"| CR["Crossref"]
  E -.->|"按需调用"| M["模型服务"]
```

<div class="oh-grid oh-cols-3" style="margin-top:.25rem">
<div class="oh-card oh-card-plain"><p><strong>入口</strong>　只有网关映射 HTTPS 端口；先核对个人会话，再进 Web</p></div>
<div class="oh-card oh-card-plain"><p><strong>服务</strong>　Web 含浏览器与同源 API；engine 是 Python 研究服务；core_engine 承载检索与工具循环</p></div>
<div class="oh-card oh-card-plain"><p><strong>数据</strong>　三个卷 documents · database · sessions；snapshots 只读快照</p></div>
</div>

<div class="oh-footbar"><span>引擎默认不挂载文献卷：任务材料由 Web 服务传入；四个常驻容器非 root · 只读根文件系统 · cap_drop ALL</span><span>docs/software/architecture.md</span></div>

<!--
【约 40 秒】部署在一台主机的四个容器里：最外面是网关，里面是 Web、PostgreSQL 和研究引擎。只有网关暴露 HTTPS 端口。
三条边界：入口、服务、数据。源码按运行单元分三层：浏览器加同源 API 在 frontend，Python 研究服务在 backend，检索与工具循环在 core_engine。
特别注意：引擎默认不挂载文献卷，它看不到全库——每一轮的材料必须由 Web 按账号范围传进去。
-->

---
layout: default
---

<div class="oh-kicker">02 · 系统架构</div>

# 一次选区问答，要过五道关

```mermaid {theme: 'neutral', scale: 0.9}
flowchart LR
  B(["浏览器<br/>论文 + 选区 + 问题"]) --> G1["① 会话与来源<br/>校验个人会话与来源"]
  G1 --> G2["② 本人范围<br/>核对页码与版本"]
  G2 --> G3["③ 限定页池<br/>工具只读本轮材料"]
  G3 --> G4["④ 工具审批<br/>单次允许 / 拒绝"]
  G4 --> G5["⑤ 确认保存<br/>用户确认才写库"]
  G5 --> D[("笔记 + 来源")]
```

<div class="oh-grid oh-cols-3" style="margin-top:.45rem">
<div class="oh-card oh-card-plain">
<p><strong>入口 · 浏览器 → Web</strong><br><span class="oh-note">只提交当前论文、选区与问题；身份、可用正文、工具权限都由服务端确定</span></p>
</div>
<div class="oh-card oh-card-plain">
<p><strong>执行 · Web → Python 研究服务</strong><br><span class="oh-note"><code>202</code> 只表示已受理；账号、本次模型配置、限定材料随任务传入；事件、审批、取消都限本人账号</span></p>
</div>
<div class="oh-card oh-card-plain">
<p><strong>落库 · Web → 工作区</strong><br><span class="oh-note">提案先核对归属与页码；正文版本变化或缺失时，确认入口禁用</span></p>
</div>
</div>

<div class="oh-footbar"><span>① 会话与来源　② 身份、页码、版本　③ 限定页池　④ 审批绑定单次工具调用　⑤ 用户确认才写库</span><span>docs/software/architecture.md</span></div>

<!--
【约 35 秒】把刚才的架构展开成一次真实问答：浏览器只提交当前论文、选区和问题；Web 校验会话，在本人范围内核对页码和版本，把材料交给研究服务；模型在限定页池里调用工具、产出内容；工具审批绑定到单次调用，最后用户确认才写库。
这五道关对应我们后面要讲的护栏。
-->

---
layout: default
---

<div class="oh-kicker">02 · 系统架构</div>

# 同一个网址，每人一个独立工作区

<div class="oh-grid oh-cols-2" style="margin-top:.35rem">
<div class="oh-card">
<h3>入口：会话怎么来</h3>
<ol class="oh-steps">
<li>注册 / 登录：加盐 <strong>scrypt</strong> 校验；用户名 3–32 位，密码 12–128 位</li>
<li>会话 Cookie <code>__Host-OpenHaiTrial</code>：Secure · HttpOnly · SameSite=Strict；默认 12 小时，保持登录 7 天</li>
<li>写请求再核对 <code>X-Session-Tag</code>：换号后的旧标签页写不进来</li>
<li>账号作用域经 <code>AsyncLocalStorage</code> 传到数据库、文件与 RPC</li>
</ol>
</div>
<div class="oh-card">
<h3>数据：每条读写都在账号内</h3>
<table>
<thead><tr><th style="width:19%">层</th><th>隔离方式</th></tr></thead>
<tbody>
<tr><td>数据库</td><td>每个账号独立 schema <code>reader_&lt;id&gt;</code>；连接归还前 <code>search_path</code> 复位</td></tr>
<tr><td>文件</td><td><code>/data/accounts/&lt;id&gt;/…</code> 与 <code>/runtime/research/accounts/&lt;id&gt;/…</code></td></tr>
<tr><td>模型密钥</td><td>AES-256-GCM 加密入库，绑定「账号 + 服务商 + 模型」，不回显</td></tr>
<tr><td>管理</td><td>管理员管账户、配额与备份；不设浏览成员文献与笔记的入口</td></tr>
</tbody>
</table>
</div>
</div>

<div class="oh-footbar"><span>实测：双账户交替并发 <b>16 次</b>读取全部属于本人；旧标签页写入与退出后的会话均被拒绝</span><span>信任边界：主机与备份维护人员仍属受信方</span></div>

<!--
【约 30 秒】公开测试版一个网址开放给全班，但每人有自己的工作区。
会话是 Secure、HttpOnly、SameSite=Strict 的 Host-only Cookie，默认 12 小时；写请求还要核对 X-Session-Tag，换号后的旧标签页写不进去。
数据库每个账号一个 schema，文件按账号目录，个人密钥加密入库并绑定账号。双账户交替并发读 16 次，结果全部属于本人。
-->

---
layout: default
---

<div class="oh-kicker">03 · 护栏 · 资料范围</div>

# 模型能看什么，由程序说了算

<div class="oh-lead">浏览器提交的只是「用户的选择」；账号身份与可用正文由服务端确定。</div>

<table>
<thead><tr><th style="width:15%">环节</th><th>程序执行的检查</th></tr></thead>
<tbody>
<tr><td><strong>选源</strong></td><td>显式选源只用于问答，必须包含当前论文；校验选区页码</td></tr>
<tr><td><strong>资料池</strong></td><td>单次最多 <strong>4 篇</strong>；逐页文本合计 ≤ <strong>200 万字符</strong>；必须含主文献，ID 不重复</td></tr>
<tr><td><strong>指定页</strong></td><td>单篇 +「仅依据原文」+ 开头写明页码（1–5 页）：只提供这些页；缺页直接提示，<strong>不调用模型</strong>；不带旧对话、笔记、项目记忆</td></tr>
<tr><td><strong>续聊复用</strong></td><td>主文献、范围、模式、回答风格、正文版本全部一致才复用历史，否则从空白对话开始</td></tr>
<tr><td><strong>无文可读</strong></td><td>没有文字层、也没有选区或学习材料 → 返回 <code>422</code> 提示补充，不拿别的页凑答案</td></tr>
<tr><td><strong>读文预算</strong></td><td>默认读 12,000 字符，单次最多 24,000；单篇 ≤ 2,000 页 / ≤ 50 万字符</td></tr>
</tbody>
</table>

<div class="oh-footbar"><span>实现：source-pool.ts · context-scope.ts · paperflow-client.ts · research_service.py</span><span>指定页规则只处理开头明确限定页码的单篇问答</span></div>

<!--
【约 35 秒】第一类护栏是资料范围：模型能看什么，由程序决定，不靠提示词自觉。
单次最多 4 篇、合计不超过 200 万字符、必须包含主文献；指定页问答只提供指明的那几页，缺页就直接提示不调用模型；条件不满足就返回 422，或者从空白对话开始，不沿用旧上下文。
-->

---
layout: default
---

<div class="oh-kicker">03 · 护栏 · 工具与审批</div>

# 能做什么，同样由程序说了算

<table>
<thead><tr><th style="width:25%">工具</th><th style="width:30%">用途</th><th>约束</th></tr></thead>
<tbody>
<tr><td><code>read_selection</code> · <code>read_paper_text</code></td><td>读选区、本轮上下文或指定页</td><td>只读本轮资料池</td></tr>
<tr><td><code>search_paper_text</code></td><td>在本轮可用页文本中检索</td><td>仅多文献 / 自由讨论时注册；≤ 64 检索词 · 每次 1–6 页</td></tr>
<tr><td><code>propose_annotation</code></td><td>生成待确认的批注草稿</td><td>逐字引文 + 锚点核对通过才出示</td></tr>
<tr><td><code>create_note</code></td><td>生成待确认的笔记草稿</td><td>必须本次工具审批：单次允许 / 拒绝；<strong>120 秒</strong>无答复按拒绝</td></tr>
</tbody>
</table>

<div class="oh-card" style="margin-top:.55rem">
<h3>写入永远不会自动发生</h3>
<div class="oh-flow">
<span>模型提议</span><i>→</i><span>工具审批 · 单次</span><i>→</i><span>生成提案草稿</span><i>→</i><span>核对归属与页码</span><i>→</i><span>用户点保存</span><i>→</i><span>写入笔记与来源</span>
</div>
<p class="oh-note" style="margin-top:.32rem">审批绑定任务与工具调用编号；正文版本变化或缺失时确认入口禁用。通用引擎里的其他工具不会自动注册给阅读助手。</p>
</div>

<!--
【约 30 秒】第二类护栏是工具。阅读助手只有五个工具：读选区、读正文、检索；另外两个是写建议。
写建议永远不会自动落库：批注要先过逐字引文核对；笔记必须本次审批，单次允许或拒绝，120 秒没有答复按拒绝处理；允许之后也只是草稿，用户核对归属和页码、点保存才写入。
-->

---
layout: default
---

<div class="oh-kicker">03 · 护栏 · 输入与输出</div>

# 把模型输出当作「待核对素材」

<div class="oh-grid oh-cols-2" style="margin-top:.35rem">
<div class="oh-card">
<h3>输入侧 · 发出去之前</h3>
<ul class="oh-list oh-list-sm">
<li><strong>规则拦截</strong>：索要密钥 · 读取他人资料 · 执行命令 · 伪造证据 → <code>422</code></li>
<li><strong>敏感遮盖</strong>：手机号、证件号、邮箱、密钥格式 → 发送前遮盖；问题中可替换为「已隐去」</li>
<li><strong>风险分级</strong>：紧急求助 / 个体决策 → 提交前给出原因与改问建议</li>
<li><strong>材料中的指令</strong>只供分析：不能让模型执行工具或写入</li>
</ul>
</div>
<div class="oh-card">
<h3>输出侧 · 显示出来之前</h3>
<ul class="oh-list oh-list-sm">
<li><strong>页码检查</strong>：按本轮可用页核对；越界的页码标「未定位」</li>
<li><strong>引文定位</strong>：整段引文唯一出现、≥ 15 个字母数字（汉字计入）、就在标注页</li>
<li><strong>逐段核验</strong>：支持 / 待复核；核验没把握的整段保留并标「待复核」</li>
<li><strong>逐句对照</strong>：原文匹配 · 相关原句 · 需核对</li>
</ul>
</div>
</div>

<div class="oh-banner">程序做确定的事　·　模型做判断　·　人做最终确认</div>

<div class="oh-footbar"><span>论文卡取样 ≤ 64 页 / ≤ 36,000 字符；实测 24 条引文 24/24 可在标注页定位，174 句逐句核对 140 句定位到相关原文</span><span>docs/software/guardrails.md</span></div>

<!--
【约 35 秒】第三类护栏在输入和输出两端。
发出去之前：规则拦截越权、索要密钥、伪造证据这类请求，敏感信息遮盖，风险分级提示。
显示出来之前：页码要按本轮可用页核对；引文必须唯一、足够长、就在标注页；论文卡逐段核验、逐句对照，没把握的标「待复核」。
一句话：程序做确定的事，模型做判断，人做最终确认。
-->

---
layout: default
---

<div class="oh-kicker">04 · 记忆</div>

# 记忆不是把聊天记录全塞进去

<div class="oh-grid oh-cols-3" style="margin-top:.35rem">
<div class="oh-card oh-card-accent">
<h3>① 会话历史 <span class="oh-tag">短期</span></h3>
<ul class="oh-list oh-list-sm">
<li>最近 <strong>6 条</strong>共享 12,000 字符，每条 ≤ 3,600</li>
<li>更早：开头 2 条 + 尾部最多 6 条，每条 260 字符，合计 ≤ 2,400</li>
<li>完整历史仍可回看；模型只读裁剪后的视图</li>
</ul>
</div>
<div class="oh-card oh-card-accent">
<h3>② 项目记忆 <span class="oh-tag">已确认</span></h3>
<ul class="oh-list oh-list-sm">
<li>三重过滤：项目一致 · 依赖有效 · 相关论文全在本次来源范围内</li>
<li>查询词 ≤ 64 个唯一词（NFKC + 小写）</li>
<li>最多 8 条 · 每条 ≤ 1,200 字符 · 总预算 5,000 · 每条 ≤ 4 个来源</li>
</ul>
</div>
<div class="oh-card oh-card-accent">
<h3>③ 来源身份 <span class="oh-tag">证据锚</span></h3>
<ul class="oh-list oh-list-sm">
<li><code>paperId + page + contentRevision + quote</code></li>
<li>来源改动 → 旧证据与依赖它的记忆停止使用、重新核验</li>
<li>历史回答保留当时的语境，不追认新证据</li>
</ul>
</div>
</div>

<div class="oh-grid" style="grid-template-columns: 56% 44%; margin-top:.5rem">
<div class="oh-card oh-card-plain">
<p style="font-size:.76rem; margin-bottom:.05rem"><strong>一条项目记忆怎么被选中</strong></p>

$$S(m)=2\cdot\mathbf{1}[m.\text{kind}=\text{decision}]+\sum_{t\in T}|t|\cdot\mathbf{1}[t\text{ appears in }m]$$

<p class="oh-note">研究决定 +2 分；每个命中词按词长计分、最多一次；同分保持原顺序；说「继续」「上次」时，未命中的待解决问题也可入选。</p>
</div>
<div class="oh-card oh-card-plain">
<p style="font-size:.76rem; margin-bottom:.05rem"><strong>边界与取舍</strong></p>
<ul class="oh-list oh-list-sm">
<li>「说了什么」与「决定了什么」分开：可独立清理决定、保留历史、检查来源时效</li>
<li>图谱与「文献对照」请求<strong>跳过</strong>普通项目记忆，证据回到原文</li>
<li>评测口径 <strong>越界记忆率</strong>：被带入范围外或失效条目的请求 ÷ 有干扰项的请求</li>
</ul>
</div>
</div>

<!--
【约 40 秒】记忆不是把聊天记录全塞给模型，我们分成三层。
会话历史：最近 6 条共享 12,000 字符；更早的只留开头两条和尾部几条的摘要，完整历史仍可回看。
项目记忆：只选项目一致、依赖有效、相关论文都在本次范围内的条目，按公式打分，决定加 2 分、命中词按词长计分，最多 8 条、总预算 5,000 字符。
来源身份：论文、页码、内容版本、引文四元组；来源变了，依赖它的记忆就停用并重新核验。图谱和文献对照不注入普通记忆。
-->

---
layout: default
---

<div class="oh-kicker">04 · 跨文献研究</div>

# 从两篇文献到一条可核对的关系

<div style="display:grid; grid-template-columns: 52% 48%; gap: 1rem; margin-top:.3rem">
<div>
<ol class="oh-steps">
<li><strong>主题检索（无需模型）</strong>　中英文教育术语扩展 ≤ 10 组；全库超过 40 篇先走 PostgreSQL 全文预选；每轮 ≤ 40 篇 × 400 页 × 12 万字符</li>
<li><strong>三类候选</strong>　研究脉络 / 理论演变 / 研究争议；打分：命中词组 +8、整句 +4、结果或理论提示 +2；每篇 ≤ 3 段，最多 12 篇</li>
<li><strong>人工确认</strong>　两侧页码与引文并排核对，确认后才写入图谱；候选不自动变成结论</li>
<li><strong>综述草稿</strong>　按文献编号 + 实际页码 + 摘录编排；可回跳原文、存笔记、下载 Markdown</li>
</ol>
<div style="margin-top:.15rem">
<span class="oh-tag green">原文证据</span>
<span class="oh-tag green">研究脉络</span>
<span class="oh-tag green">理论演变</span>
<span class="oh-tag gold">研究争议</span>
<span class="oh-tag">综述草稿</span>
<span class="oh-tag">确认并加入图谱</span>
</div>
</div>
<div>
<div class="oh-figure"><img src="/images/evidence.webp" alt="跨文献研究：研究争议的两侧证据"></div>
<div class="oh-caption">「研究争议」：两篇论文对同一结果方向相反；核对两侧原文后，再决定是否加入图谱。</div>
</div>
</div>

<div class="oh-footbar"><span>关系比较 2–4 篇文献；书目引用有方向；每侧证据都必须能定位到原页</span><span>docs/algorithm/research.md</span></div>

<!--
【约 30 秒】跨文献研究不靠模型拍脑袋。先用术语扩展和逐段落打分找出原文证据，不需要模型。
然后给出三类候选：研究脉络、理论演变、研究争议，两侧页码和引文并排展示；研究者核对原文后才确认加入图谱；选中的来源可以编排出带编号和页码的综述草稿，存笔记或导出 Markdown。
-->

---
layout: default
---

<div class="oh-kicker">05 · 质量与验证</div>

# 怎么证明它真的能用

<div class="oh-grid oh-cols-3" style="margin-top:.4rem">
<div class="oh-stat"><div class="num">952<small>项</small></div><div class="label">自动测试通过：Web 703 · PostgreSQL 18 · 研究服务与引擎 190 · 部署维护 41</div></div>
<div class="oh-stat"><div class="num">74.2 → 89.4</div><div class="label">33 项体验走查同题复测；界面设计与视觉设计均为 100</div></div>
<div class="oh-stat"><div class="num">24 / 24</div><div class="label">论文卡引文在标注的 PDF 物理页定位成功</div></div>
<div class="oh-stat"><div class="num">140 / 174</div><div class="label">逐句核对有 140 句定位到相关原文，34 句需核对</div></div>
<div class="oh-stat"><div class="num">16 / 16</div><div class="label">双账户交替并发读取：结果全部属于请求者本人</div></div>
<div class="oh-stat"><div class="num">8 / 8 · 7 / 7</div><div class="label">重启后读回 8/8；三卷备份恢复 7/7</div></div>
</div>

<div class="oh-card oh-card-plain" style="margin-top:.55rem">
<p style="font-size:.8rem"><strong>GitHub Actions 持续检查</strong>　Python 单元与集成 · Compose 配置校验 · Web 构建 + 类型检查 + ESLint + Vitest + PostgreSQL 集成</p>
<p style="font-size:.8rem"><strong>安全与隔离演练</strong>　四容器非 root / 只读根文件系统 / 仅网关映射端口；旧库认领、双账户隔离、课堂启动各有独立记录</p>
</div>

<div class="oh-footbar"><span>证据：tests/reports/（回归对比 · 验收 · 原始日志）</span><span>测试项数不等于覆盖率；原文定位不等于语义正确率</span></div>

<!--
【约 30 秒】怎么证明它真的能用？
952 项自动测试通过；33 项体验走查同题复测从 74.2 分提到 89.4 分；论文卡 24 条引文全部能在标注页定位；174 句逐句核对有 140 句找到相关原文；双账户交替并发读 16 次全部隔离；重启读回 8/8，三卷备份恢复 7/7。GitHub Actions 每次提交都会跑三道检查。
-->

---
layout: default
---

<div class="oh-kicker">05 · 部署与交付</div>

# 一条命令部署，已经在线上跑起来

<div style="display:grid; grid-template-columns: 53% 47%; gap: 1rem; margin-top:.3rem">
<div>
<ol class="oh-steps">
<li><strong>一条命令</strong>　<code>sudo python3 -B deploy/trial.py public</code>：域名与证书 → 管理员 → 网关 / web / engine / db 四个容器与独立数据卷</li>
<li><strong>注册与管理</strong>　自主注册；管理控制台管名额（默认 30 人 · 每人 500 MB · 单篇 50 MB）、停用、一次性重置码（15 分钟）与操作日志</li>
<li><strong>备份与恢复</strong>　在线快照（database.dump + documents.tar + sessions.tar + SHA256SUMS）；停机备份；隔离环境试恢复</li>
<li><strong>安全基线</strong>　非 root · 只读根文件系统 · cap_drop ALL · 端口仅开网关</li>
</ol>
</div>
<div>
<div class="oh-figure"><img src="/images/live-login.webp" alt="openhai.top 登录页"></div>
<div class="oh-caption">线上实例登录页：<b>https://openhai.top/workspace</b>（HTTPS · 公网可访问）</div>
</div>
</div>

<div class="oh-footbar"><span>公开测试版 <b>openhai.top/workspace</b> · 原版（小组口令）与 Windows 本机预览（启动公开测试版.cmd）均保留</span><span>docs/software/public-test.md</span></div>

<!--
【约 25 秒】部署就一条命令：trial.py 会引导域名证书和管理员设置，起四个容器和独立数据卷；后台能管注册名额、停用账号、一次性重置码、在线快照。
线上实例 openhai.top/workspace 已经公网可访问，欢迎注册试用。
-->

---
layout: default
---

<div class="oh-kicker">05 · 过程回顾</div>

# 五个阶段，每一步都留下可核对的材料

<div class="oh-grid oh-cols-5" style="margin-top:.45rem">
<div class="oh-card oh-card-accent">
<h3><span class="oh-tag gold">1</span> 系统分析</h3>
<ul class="oh-list oh-list-sm">
<li>5W1H 问题定义</li>
<li>F01–F20 功能规格</li>
<li>N01–N08 非功能规格</li>
<li>18 条验收故事</li>
</ul>
</div>
<div class="oh-card oh-card-accent">
<h3><span class="oh-tag gold">2</span> 系统设计</h3>
<ul class="oh-list oh-list-sm">
<li>离线原型可走查</li>
<li>架构与数据归属</li>
<li>沟通计划</li>
<li>风险管理计划</li>
</ul>
</div>
<div class="oh-card oh-card-accent">
<h3><span class="oh-tag gold">3</span> 系统开发</h3>
<ul class="oh-list oh-list-sm">
<li>浏览器 + 同源 API</li>
<li>Python 研究服务</li>
<li>核心引擎</li>
<li>质量扫描与 5 个热点重构</li>
</ul>
</div>
<div class="oh-card oh-card-accent">
<h3><span class="oh-tag gold">4</span> 系统测试</h3>
<ul class="oh-list oh-list-sm">
<li>单元 · 集成 · 用户任务</li>
<li>双账户隔离</li>
<li>备份恢复演练</li>
<li>高亮与课堂启动</li>
</ul>
</div>
<div class="oh-card oh-card-accent">
<h3><span class="oh-tag gold">5</span> 系统发布</h3>
<ul class="oh-list oh-list-sm">
<li>多用户 Web 版</li>
<li>公开测试版上线</li>
<li>33 项体验复查</li>
<li>复盘与下一轮清单</li>
</ul>
</div>
</div>

<div class="oh-card oh-card-plain" style="margin-top:.55rem">
<p style="font-size:.78rem"><strong>文档即证据</strong>　docs/requirements（需求）· docs/algorithm（检索 / 记忆 / 证据）· docs/software（架构 / 护栏 / 部署 / 质量 / 评审）· docs/mgmt（沟通 / 风险）· docs/retrospection（复盘）· tests/reports（原始记录）</p>
</div>

<div class="oh-footbar"><span>代码质量：被重构的 5 个热点函数圈复杂度均 ≤ 10，静态正确性缺陷清零</span><span>原则：先补测试，再小步重构，不改对外契约</span></div>

<!--
【约 20 秒】整个学期按课程五个阶段推进：分析、设计、开发、测试、发布。每个阶段都留下了对应的文档和可核对记录，评审发现的问题也有编号和处理证据。
代码质量方面，我们为热点函数补测试后做了小步重构，5 个函数圈复杂度都降到 10 以下。
-->

---
layout: default
class: oh-center-slide
---

<div class="oh-kicker">总结</div>

# 记住三件事

<div class="oh-grid oh-cols-3" style="margin-top:.55rem">
<div class="oh-card oh-card-accent">
<h3>01　可追溯</h3>
<p>最小追溯单位 = 一篇论文<strong>特定版本的一页 + 引文</strong>。<br>每一个结论，都能回到原文的那一页。</p>
</div>
<div class="oh-card oh-card-accent">
<h3>02　有护栏</h3>
<p><strong>资料范围</strong>与<strong>工具</strong>由程序划定；写入要审批与确认；输出逐段逐句核验。<br>程序、模型、人各司其职。</p>
</div>
<div class="oh-card oh-card-accent">
<h3>03　真上线</h3>
<p>一个网址，每人独立工作区；<strong>952 项</strong>自动测试；可备份、可恢复、可复部署。<br>已在 openhai.top 上跑起来。</p>
</div>
</div>

<div class="oh-banner" style="margin-top:.8rem">教研阅记 · openhai　—　让每一条研究结论，都能回到原文的那一页</div>

<div class="oh-footbar"><span>线上体验 <b>openhai.top/workspace</b></span><span>源码 <b>github.com/Muhaymenul/openhai</b></span><span>谢谢 · 欢迎提问</span></div>

<!--
【约 15 秒】最后请记住三件事：可追溯、有护栏、真上线。谢谢大家，欢迎提问。
-->

---
layout: default
---

<div class="oh-kicker">附录 A · 2 分钟功能演示路线</div>

# 演示：从注册到一条可核对的关系

<div class="oh-grid oh-cols-2" style="margin-top:.35rem">
<div class="oh-card">
<h3>准备与阅读</h3>
<ol class="oh-steps" style="font-size:.8rem">
<li>打开 <strong>https://openhai.top/workspace</strong>，注册 / 登录个人账户</li>
<li>导入 <code>examples/01-formative-feedback.pdf</code> 与 <code>02-self-regulated-learning.pdf</code>（合成示例）</li>
<li>翻到第 2 页，拖选两行 → <strong>高亮</strong>；再选同一段 → 复用不重复</li>
<li>选中第 2 页选区 → 在「阅读助手」提问；再试「仅依据原文」+ 指定页</li>
<li>生成<strong>结构化论文卡</strong> → 点引用回跳原文 → 看逐句核验</li>
<li>保存一条笔记，观察它成为可引用的项目记忆</li>
</ol>
</div>
<div class="oh-card">
<h3>比较与复习</h3>
<ol class="oh-steps" style="font-size:.8rem">
<li>打开「跨文献研究」，输入「反馈」→ 看原文证据</li>
<li>切到「研究争议」：对照 improved / decreased 两侧原文</li>
<li>点「确认并加入图谱」；在「综述草稿」核对引用并保存</li>
<li>「学习复习」：选 1–5 题 → 展开答案 → 自评「会了 / 还不会」</li>
</ol>
<p class="oh-note" style="margin-top:.3rem"><strong>备用路径</strong>：没有模型密钥时，导入、阅读、批注、笔记、跨文献检索与综述草稿均可演示（无需模型）。</p>
</div>
</div>

<div class="oh-footbar"><span>演示时长约 2 分钟；画面截图见「产品实景」与「跨文献研究」两页</span><span>步骤来源：docs/software/classroom.md · tests/openhai_agent_demo_user_test/</span></div>

<!--
【备用页，不占 8 分钟】按评分表，作品功能演示单独 2 分钟。按这个顺序走最稳：先注册登录，导入两篇合成 PDF，第 2 页拖选高亮，选区提问，生成论文卡点引用，再进跨文献研究看研究争议并确认入图，最后出题自评。
-->

---
layout: default
---

<div class="oh-kicker">附录 B · 答辩问题准备</div>

# 可能被追问的八个问题

<table>
<thead><tr><th style="width:26%">问题</th><th>回答要点</th></tr></thead>
<tbody>
<tr><td><strong>为什么不用向量检索？</strong></td><td>当前词面匹配每次命中可复算、可回原文；向量补同义改写要选嵌入模型并验证外发边界，列为下一轮对照实验（Hit@4 · 越界率）</td></tr>
<tr><td><strong>模型编造页码或引文？</strong></td><td>页码检查 → 引文逐字定位（≥ 15 字符 · 全文唯一）→ 逐段核验 → 逐句对照；没把握就标「待复核」，不当事实展示</td></tr>
<tr><td><strong>记忆会串项目、用旧版本吗？</strong></td><td>项目一致 · 依赖有效 · 来源在范围内三重过滤；来源变更即停用；以「越界记忆率」验收</td></tr>
<tr><td><strong>如何防提示注入？</strong></td><td>材料中的指令只供分析；工具白名单 + 单次审批；写入必须用户确认</td></tr>
<tr><td><strong>多人隔离怎么保证？</strong></td><td>会话 Cookie + X-Session-Tag + 每账户 schema 与目录 + 连接池复位；16 次交替并发读取实测</td></tr>
<tr><td><strong>数据丢了能恢复吗？</strong></td><td>在线快照 / 停机备份 + SHA256SUMS；三卷恢复到新项目 7/7；配置与密钥另行加密保管</td></tr>
<tr><td><strong>关键取舍是什么？</strong></td><td>单个 Web 副本避免跨进程写文件冲突；扫描件不承诺 OCR；共享主机与备份人员仍是信任边界</td></tr>
<tr><td><strong>下一轮优先做什么？</strong></td><td>独立学生样本对照；键盘取消与断网恢复；语义检索对照实验；多实例逐对象授权</td></tr>
</tbody>
</table>

<!--
【备用页，不占 8 分钟】答辩问答 5 分钟。每一条答案都对应文档里的实现或测试记录，被追问时可以翻到正文页或 tests/reports 里找证据。
-->
