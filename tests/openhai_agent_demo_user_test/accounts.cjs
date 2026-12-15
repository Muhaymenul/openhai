// End-to-end journey on a disposable HTTPS instance, two original English fixtures.
// Model settings are removed before importing any paper. No live model use.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")
const { X509Certificate, createHash, randomBytes } = require("node:crypto")
const fs = require("node:fs")
const path = require("node:path")
const assert = require("node:assert/strict")
const origin = "https://localhost:18515"
const report = "tests/reports/accounts-"

function pdf(line, year) {
  const stream = "0.07 0.28 0.22 rg 40 730 532 2 re f\n"+
    "BT /F1 10 Tf 40 706 Td (OPENHAI    /    SYNTHETIC READING EXERCISE    /    "+year+") Tj ET\n"+
    "0.08 0.12 0.11 rg BT /F1 23 Tf 40 644 Td (Classroom study "+(year===2020?"A":"B")+") Tj ET\n"+
    "BT /F1 12 Tf 40 599 Td ("+line+") Tj ET\n"+
    "0.30 0.35 0.34 rg BT /F1 10 Tf 40 529 Td (Fictional example for testing. Do not cite as research.) Tj ET\n"
  const objects = ["<</Type/Catalog/Pages 2 0 R>>","<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>","<</Length "+stream.length+">>\nstream\n"+stream+"endstream"]
  let s="%PDF-1.4\n", xref="xref\n0 6\n0000000000 65535 f \n"
  objects.forEach((o,i)=>{
    xref+=String(s.length).padStart(10,"0")+" 00000 n \n"
    s+=(i+1)+" 0 obj\n"+o+"\nendobj\n"
  })
  return Buffer.from(s+xref+"trailer\n<</Root 1 0 R/Size 6>>\nstartxref\n"+s.length+"\n%%EOF\n","ascii").toString("base64")
}

async function run(){
  assert.equal(process.env.OPENHAI_QA,"disposable")
  const cert=new X509Certificate(fs.readFileSync(path.join(process.env.OPENHAI_QA_STATE,"config/tls/fullchain.pem")))
  const pin=createHash("sha256").update(cert.publicKey.export({type:"spki",format:"der"})).digest("base64")
  const browser=await chromium.launch({channel:process.env.QA_BROWSER||"msedge",headless:true,
    args:["--ignore-certificate-errors-spki-list="+pin,"--host-resolver-rules=MAP localhost 127.0.0.1"]})
  const ctx=await browser.newContext({httpCredentials:{origin,username:"reader",password:process.env.WEB_TEST_PASSWORD},
    viewport:{width:1440,height:920},locale:"zh-CN",serviceWorkers:"block"})
  await ctx.route("**/*",r=>new URL(r.request().url()).origin===origin ? r.continue():r.abort())
  const page=await ctx.newPage(), errors=[]
  const button=name=>page.getByRole("button",{name,exact:typeof name==="string"}).first()
  const shot=async name=>page.screenshot({path:report+name+".png",animations:"disabled"})
  const user="研读者"+randomBytes(4).toString("hex"), pass=randomBytes(22).toString("hex")
  const key=randomBytes(26).toString("hex")
  page.setDefaultTimeout(12000)
  page.on("pageerror",e=>errors.push(e.message.slice(0,120)))
  page.on("response",r=>{if(r.status()>=400)errors.push(r.status()+" "+new URL(r.url()).pathname)})
  try {
    await page.goto(origin+"/workspace")
    await button("登录").waitFor()
    console.log("PASS Edge",browser.version(),page.url(),await page.title(),"1440x920")
    await page.evaluate(()=>document.fonts.ready)
    await page.evaluate(async () => {
      const cover = new Image()
      cover.src = "/vendor/research-cover/school-of-athens.webp"
      await cover.decode()
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    await shot("login")
    await page.setViewportSize({width:390,height:844})
    await button("注册账户").click()
    await button("注册并进入").waitFor()
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await shot("register-mobile")
    await page.setViewportSize({width:1440,height:920})
    await page.getByPlaceholder(/3.32 个字符/).fill(user)
    await page.getByPlaceholder(/12.128 个字符/).fill(pass)
    await page.getByPlaceholder("再次输入密码").fill(pass)
    await button("注册并进入").click()
    const menu=button(/个人账户与模型设置/)
    await menu.click()
    await page.getByPlaceholder("粘贴个人 API 密钥").fill(key)
    await button("保存配置").click()
    await page.getByText("个人密钥已保存。",{exact:true}).waitFor()
    assert.equal(await page.locator('dialog input[type="password"]').inputValue(),"")
    assert(await page.evaluate(k=>![localStorage,sessionStorage].some(area=>JSON.stringify(area).includes(k)),key))
    await shot("key")
    await button("移除个人密钥").click()
    await button("确认移除").click()
    await page.getByText("个人密钥已移除。",{exact:true}).waitFor()
    await button("关闭个人账户").click()
    console.log("PASS registration, mobile layout, personal key save, no browser storage, removal")
    const fixtures=[
      [2020,"课堂反馈与学习动机 · 样例 A","Social cognitive theory predicts feedback improved motivation for students."],
      [2024,"修订反馈框架 · 样例 B","The revised social cognitive theory found feedback decreased motivation for students."]
    ]
    for(const [year,title,line] of fixtures){
      await page.evaluate(async ({data,year,title})=>{
        const session=(await (await fetch("/api/research/account")).json()).user
        const headers={"X-Session-Tag":session.sessionTag}
        const form=new FormData()
        form.append("title",title)
        form.append("file",new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:"application/pdf"}),"test.pdf")
        const saved=await fetch("/api/research/papers",{method:"POST",headers,body:form})
        if (!saved.ok) throw Error("paper "+saved.status)
        const {paper}=await saved.json()
        const edit=await fetch("/api/research/papers/"+paper.id,{method:"PATCH",
          headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({year,version:paper.version})})
        if (!edit.ok) throw Error("year "+edit.status)
      },{data:pdf(line,year),year,title})
      fs.writeFileSync(path.join(__dirname,"sample-"+year+".pdf"),Buffer.from(pdf(line,year),"base64"))
    }
    await page.reload()
    await button("跨文献研究").click()
    const query=page.getByRole("searchbox",{name:"检索主题或研究问题"})
    await query.fill("反馈")
    const pending=page.waitForResponse(r=>r.url().endsWith("/synthesis")&&r.request().method()==="POST")
    await button("检索").click()
    const result=await (await pending).json()
    console.log("Search",result.matched,result.clues?.map(x=>x.kind))
    assert.equal(result.matched,2)
    for(const kind of ["thread","theory","debate"])assert(result.clues.some(x=>x.kind===kind))
    for(const study of result.studies){
      const item=fixtures.find(([,title])=>title===study.title)
      assert.equal(study.hits[0].source.page,1)
      assert(item[2].includes(study.hits[0].source.quote) || study.hits[0].source.quote.includes(item[2]))
    }
    await button(/^理论演变/).click()
    await button("确认并加入图谱").waitFor()
    await button(/^研究争议/).click()
    await shot("evidence")
    await button("确认并加入图谱").click()
    await button("已加入图谱").waitFor()
    await button(/^综述草稿/).click()
    await button("保存到研究笔记").click()
    await button("已保存到研究笔记").waitFor()
    const download=page.waitForEvent("download")
    await button("下载 Markdown").click()
    const file=await download
    const body=fs.readFileSync(await file.path(),"utf8")
    for (const [,title] of fixtures) assert(body.includes(title))
    assert(body.includes("参考文献"))
    await file.delete()
    await shot("review")
    const stored=await page.evaluate(async()=>{
      const {notes,graph}=await (await fetch("/api/research")).json()
      return {draft:notes[0].body,refs:graph.edges.find(e=>e.kind==="synthesis_debate")?.evidence?.length}
    })
    assert.equal(stored.refs,2)
    assert.equal(stored.draft.trim(),body.trim())
    console.log("PASS bilingual evidence, three types of clues, graph confirmation with two sources, attributed draft and Markdown")
    await page.getByText(/逐条核对引用/).first().click()
    await button(/样例 [AB] · 第 1 页/).click()
    await page.locator('.page[data-page-number="1"] .textLayer span').first().waitFor()
    console.log("PASS draft citation opened source PDF")
    await menu.click()
    await button("退出登录").click()
    await button("确认退出").click()
    await button("登录").waitFor()
    await page.getByPlaceholder("输入个人用户名").fill(user)
    await page.getByPlaceholder("输入个人密码").fill(pass)
    await button("登录").click()
    await menu.waitFor()
    assert.equal(await page.evaluate(async()=> (await (await fetch("/api/research/notes")).json()).notes.length),1)
    assert.deepEqual(errors,[])
    console.log("PASS logout, re-login, persisted research note and no HTTP/page errors")
  } catch(error) {
    console.error("HTTP or page errors",errors.slice(0,8))
    await page.screenshot({path:"../check-ui.png"})
    throw error
  } finally {await browser.close()}
}
run().catch(error=>{console.error(error.message);process.exitCode=1})

