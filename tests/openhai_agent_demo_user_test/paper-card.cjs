// Run against a disposable trial, like tests/integration/trial_smoke.py.
// Real login, example import, PDF and reader. Stub only creation of a model run.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")
const { X509Certificate, createHash } = require("node:crypto")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

async function main() {
  const env = process.env
  assert.equal(env.OPENHAI_QA, "disposable")
  const root = env.OPENHAI_QA_STATE
  const port = Number(env.OPENHAI_TRIAL_PORT)
  assert(root && env.WEB_TEST_ADMIN_PASSWORD)
  assert(Number.isInteger(port) && port > 1024 && port < 65536)
  assert(![18443, 19443].includes(port), "Do not run against a user's preview")
  const config = file => fs.readFileSync(path.join(root, "config", file))
  assert.match(config("trial").toString().trim(), /^openhai-trial-[a-z0-9]+$/)
  const origin = "https://localhost:" + port
  assert(config("nginx.conf").toString().includes('"' + origin + '" same;'))
  const cert = new X509Certificate(config("tls/fullchain.pem"))
  const pin = createHash("sha256")
    .update(cert.publicKey.export({type: "spki", format: "der"})).digest("base64")
  const browser = await chromium.launch({
    channel: env.QA_BROWSER || "msedge", headless: true,
    args: ["--ignore-certificate-errors-spki-list=" + pin, "--host-resolver-rules=MAP localhost 127.0.0.1"],
  })
  try {
    const ctx = await browser.newContext({
      locale: "zh-CN", viewport: {width: 1440, height: 920}, serviceWorkers: "block",
    })
    const attempts = [], errors = []
    const draft = "未发送的草稿：另一篇文献的 RAG 技术是什么？"
    const failure = "未能在当前论文中核对引文，请重新生成论文卡。"
    const result = "课堂反馈与后续教学活动"
    let paper
    await ctx.route("**/*", async route => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin !== origin) return route.abort()
      if (url.pathname !== "/api/research/runs" || req.method() !== "POST") return route.continue()
      const body = req.postDataJSON()
      attempts.push(body)
      if (!paper || attempts.length > 2) return route.abort()
      const now = new Date().toISOString()
      const run = {
        id: "qa-card-" + attempts.length, mode: "card", paperId: paper.id,
        contentRevision: paper.contentRevision, sourcePaperIds: [paper.id],
        contextScope: JSON.stringify({policy: "explicit-source-scope-v6", sources: [paper.id]}),
        question: body.question, answerStyle: "grounded", createdAt: now, updatedAt: now, finishedAt: now,
      }
      if (attempts.length === 1) {
        Object.assign(run, {status: "failed", answer: "", error: failure})
      } else {
        Object.assign(run, {
          status: "completed", cardEvidence: {title: paper.title, quotes: 2,review:{status:"completed",items:[
            {index:1,page:1,heading:result,claim:"反馈将用于教学。",verdict:"supported",reason:"引文指出反馈调整教学活动。"},
            {index:2,page:2,heading:"研究限制",claim:"研究招募了学生。",verdict:"contradicted",reason:"原文明确说明没有实际招募。"}
          ]}},
          answer: "# " + paper.title + "\n\n## " + result + "\n\n收集学习证据 [p.1]，调整教学活动 [p.2]。",
        })
      }
      return route.fulfill({status: 202, json: {run}})
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(14500)
    page.on("response", r=>{if(r.status()>=400)console.log("HTTP",r.status(),new URL(r.url()).pathname)})
    page.on("pageerror", error => errors.push(error.message.slice(0, 160)))
    page.on("console", msg => {
      if (msg.type() === "error") errors.push(msg.text().slice(0, 160))
    })
    const button = name => page.getByRole("button", {name, exact: typeof name === "string"})
    await page.goto(origin + "/workspace", {waitUntil: "domcontentloaded"})
    assert.equal(new URL(page.url()).origin, origin)
    await page.getByPlaceholder("输入个人用户名").fill("admin")
    await page.getByPlaceholder("输入个人密码").fill(env.WEB_TEST_ADMIN_PASSWORD)
    await button("登录").click()
    await page.getByRole("navigation", {name: "研究工作区"}).getByText("文献库").click()
    const imported = page.waitForResponse(r => r.url() === origin + "/api/research/examples/import" &&
      r.request().method() === "POST")
    await button("导入示例").click()
    const response = await imported
    assert.equal(response.status(), 201)
    const { papers } = await response.json()
    paper = papers.find(p => p.filename === "01-formative-feedback.pdf")
    assert(paper && paper.pageCount >= 2 && papers.length >= 2)
    await page.getByRole("heading", {name: paper.title, exact: true}).click()
    await page.locator('.page[data-page-number="1"] .textLayer span').first().waitFor({state:"attached"})
    const sources = page.locator("[data-research-source-selector]")
    await sources.locator("summary").click()
    const extra = sources.locator('input[type="checkbox"]:enabled').first()
    await extra.check()
    await sources.locator("summary").click()
    const question = page.getByLabel("向阅读助手提问", {exact: true})
    await question.fill(draft)
    function checkRequest(count) {
      assert.equal(attempts.length, count)
      const submitted = attempts[count - 1]
      assert.equal(submitted.paperId, paper.id)
      assert.equal(submitted.mode, "card")
      assert(submitted.question && !JSON.stringify(submitted).includes(draft))
      assert.equal(submitted.selection, undefined)
      assert.equal(submitted.sourcePaperIds, undefined)
    }
    await button(/生成结构化论文卡/).click()
    await page.getByText(failure, {exact: true}).first().waitFor()
    checkRequest(1)
    assert.equal(await question.inputValue(), draft)
    assert.equal(await button("编辑为笔记").count(), 0)
    await button(/重新生成论文卡/).click()
    await page.getByRole("heading", {name: result, exact: true}).waitFor()
    await button("编辑为笔记").waitFor()
    const review=page.locator("details").filter({hasText:"观点与引文一致性核验"})
    await review.locator("summary").click()
    await review.getByText("与原文矛盾",{exact:true}).waitFor()
    await review.getByText("原文明确说明没有实际招募。",{exact:true}).waitFor()
    await button("查看第 2 条观点的原文，第 2 页").click()
    await page.getByLabel("第 2 页，共 "+paper.pageCount+" 页", {exact:true}).waitFor()
    checkRequest(2)
    assert.equal(await question.inputValue(), draft)
    assert(await extra.isChecked())
    assert.equal(await page.getByText(failure, {exact: true}).count(), 0)
    assert.equal(await page.locator("nextjs-portal [data-nextjs-dialog], vite-error-overlay").count(), 0)
    if (env.OPENHAI_QA_SCREENSHOT) {
      await page.screenshot({path: env.OPENHAI_QA_SCREENSHOT, animations: "disabled"})
    }
    assert.deepEqual(errors, [])
    console.log("PASS", browser.version(), await page.title(), "current PDF only, failed card, retry, Markdown, intact draft and sources")
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1 })
