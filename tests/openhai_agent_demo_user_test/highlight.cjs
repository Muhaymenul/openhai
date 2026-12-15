// Browser regression using only a throw-away, local HTTPS instance and an original PDF.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const { X509Certificate, createHash, randomUUID } = require('node:crypto')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const origin = 'https://localhost:18515'
const before = process.argv.includes('--baseline')
const label = before ? 'before' : 'after'
const prefix = 'tests/reports/marks-' + label
const title = 'Annotation sample ' + randomUUID().slice(0, 6)

function sample() {
  const stream = [
    'BT /F2 21 Tf 52 721 Td (Reading across lines) Tj ET',
    'BT /F1 14 Tf 52 678 Td (Students read the ) Tj /F2 14 Tf (first chapter) Tj /F1 14 Tf ( on feedback.) Tj ET',
    'BT /F1 14 Tf 52 660 Td (Teachers used the evidence to ) Tj /F2 14 Tf (improve) Tj /F1 14 Tf ( each lesson.) Tj ET',
    'BT /F1 14 Tf 52 642 Td (These results apply to the whole classroom.) Tj ET',
    'BT /F1 14 Tf 52 598 Td (The study examined class participation and self-regu-) Tj ET',
    'BT /F1 14 Tf 52 580 Td (lation in the following semester.) Tj ET',
    'BT /F1 14 Tf 52 536 Td (Select just a few words for a margin test.) Tj ET',
  ].join('\n') + '\n'
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 4 0 R/F2 5 0 R>>>>/Contents 6 0 R>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>',
    '<</Length ' + stream.length + '>>\nstream\n' + stream + 'endstream',
    '<</Title (' + title + ')>>'
  ]
  let data = '%PDF-1.4\n'
  const offsets = objects.map((item, index) => {
    const offset = data.length
    data += (index + 1) + ' 0 obj\n' + item + '\nendobj\n'
    return String(offset).padStart(10,'0') + ' 00000 n \n'
  })
  const xref = data.length
  data += 'xref\n0 8\n0000000000 65535 f \n' + offsets.join('') +
    'trailer\n<</Size 8/Root 1 0 R/Info 7 0 R>>\nstartxref\n' + xref + '\n%%EOF\n'
  return Buffer.from(data, 'ascii').toString('base64')
}

async function run() {
  assert.equal(process.env.OPENHAI_QA,'disposable')
  const password = process.env.WEB_TEST_PASSWORD
  assert(password)
  const cert = new X509Certificate(fs.readFileSync(require('node:path').join(
    process.env.OPENHAI_QA_STATE || '.', 'config/tls/fullchain.pem')))
  const spki = createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64')
  const browser = await chromium.launch({
    channel: process.env.QA_BROWSER || 'msedge', headless:true,
    args:['--ignore-certificate-errors-spki-list=' + spki,'--host-resolver-rules=MAP localhost 127.0.0.1']
  })
  const issues = []
  const ctx = await browser.newContext({httpCredentials:{username:'reader',password,origin},
    viewport:{width:1440,height:920},locale:'zh-CN',serviceWorkers:'block'})
  const page = await ctx.newPage()
  page.setDefaultTimeout(11000)
  await ctx.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort())
  page.on('pageerror', error => issues.push(error.message.slice(0,160)))
  page.on('console', msg => {
    if (['warning','error'].includes(msg.type())) console.log(msg.type(),msg.text().slice(0,160))
    if (msg.type() === 'error') issues.push(msg.text().slice(0,160))
  })
  page.on('response', res => {
    if (res.status() >= 400) issues.push(res.status() + ' ' + new URL(res.url()).pathname)
  })
  try {
    await page.goto(origin + '/workspace')
    if (!before) await require('./sign-in.cjs')(page)
    await page.getByRole('navigation',{name:'研究工作区'}).waitFor()
    console.log('Edge',browser.version(),page.url(),await page.title(),label,'1440 x 920')
    assert.equal(page.url(),origin + '/workspace')
    assert(await page.title())
    const id = await page.evaluate(async ({title, data, before}) => {
      const form = new FormData()
      const blob = new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'application/pdf'})
      form.append('file',blob,'lesson.pdf')
      form.append('title',title)
      const profile = before ? null : await fetch('/api/research/account')
      const headers = profile?.ok ? {'X-Session-Tag':(await profile.json()).user.sessionTag} : {}
      const res = await fetch('/api/research/papers',{method:'POST',body:form,headers})
      if(!res.ok) throw new Error('fixture import: '+res.status)
      return (await res.json()).paper.id
    }, {title,data:sample(),before})
    const marks = () => page.evaluate(async id => (await (await fetch('/api/research/papers/'+id+'/annotations')).json()).annotations,id)
    const word = text => page.locator('.page[data-page-number="1"] .textLayer span').filter({hasText:text}).first()
    async function open() {
      await page.goto(origin+'/workspace')
      await page.getByRole('navigation',{name:'研究工作区'}).getByText('文献库').click()
      await page.getByRole('heading',{name:title,exact:true}).click()
      await word('Students').waitFor()
      assert.equal(await page.locator('nextjs-portal [data-nextjs-dialog-overlay]').count(),0)
    }
    async function drag(first, u, last, v, reverse=false, auto=false) {
      await word(first).waitFor()
      const a = await word(first).boundingBox(), b = await word(last).boundingBox()
      const points=[[a.x+a.width*u,a.y+a.height/2],[b.x+b.width*v,b.y+b.height/2]]
      if(reverse) points.reverse()
      await page.mouse.move(...points[0])
      await page.mouse.down()
      await page.mouse.move(...points[1],{steps:16})
      await page.mouse.up()
      const quote = await page.evaluate(()=>getSelection().toString().trim())
      assert(quote.length>1)
      if (!auto) await page.getByText('第 1 页选文',{exact:true}).waitFor()
      return quote
    }
    async function mark(quote) {
      const wait = page.waitForResponse(r=>r.url().endsWith('/annotations')&&r.request().method()==='POST')
      await page.getByRole('button',{name:'高亮',exact:true}).click()
      const response = await wait
      const result = await response.json()
      if(response.status() !== 201) throw Error('HTTP '+response.status()+' '+result.error)
      console.log('saved',JSON.stringify(quote),'created',result.created,'rects',result.annotation.rects.length)
      await page.getByText(/高亮已保存|此处已有高亮/).first().waitFor()
      await page.getByText('第 1 页选文',{exact:true}).waitFor({state:'hidden'})
      return result
    }
    async function imageOfPage(suffix) {
      const target = page.locator('.page[data-page-number="1"]')
      await target.locator('.textLayer span').first().waitFor()
      const box = await target.boundingBox()
      await page.screenshot({path:prefix+suffix+'.png',animations:'disabled',
        clip:{x:Math.round(box.x)+30,y:Math.round(box.y)+40,width:Math.min(Math.round(box.width)-60,680),height:355}})
    }
    await open()
    const original = await drag('Students',.02,'These results',.46)
    assert(original.includes('Teachers') && original.includes('These'))
    const first = await mark(original)
    assert(first.created)
    await open()
    await imageOfPage('-initial')
    const part = await mark(await drag('first chapter',.06,'improve',.95,true))
    await open()
    const extended = await mark(await drag('These results',.15,'These results',.995))
    await open()
    await imageOfPage('-overlap')
    const stored = await marks()
    console.log('after reloading, annotations:',stored.length, 'geometry:',JSON.stringify(stored.map(a=>a.rects.map(r=>r.map(n=>+n.toFixed(1))))))
    if(!before) {
      assert.equal(first.annotation.rects.length,3)
      assert.equal(part.created,false)
      assert.equal(stored.length,2)
      assert(extended.created)
    }
    const hyphen = await drag('The study',.35,'lation in',.93,true)
    assert(hyphen.includes('regu-') && hyphen.includes('lation'))
    const wrapped = await mark(hyphen)
    if(!before) assert.equal(wrapped.annotation.rects.length,2)
    await open()
    await imageOfPage('-final')
    if(!before) {
      const toggle = async () => {
        await page.getByRole('button',{name:'更多批注工具'}).click()
        await page.getByRole('menuitemradio',{name:'连续高亮'}).click()
        await page.getByRole('button',{name:'退出连续高亮'}).waitFor()
      }
      const auto = async () => {
        const pending = page.waitForResponse(r=>r.url().endsWith('/annotations')&&r.request().method()==='POST')
        await drag('Select just',.01,'Select just',.81,false,true)
        const response = await pending
        assert.equal(response.status(),201)
        assert.equal((await response.json()).created,true)
        await page.getByText(/高亮已保存/).first().waitFor()
        await word('Select just').waitFor()
      }
      await toggle()
      await auto()
      const deletion = page.waitForResponse(r=>r.url().includes('/annotations/')&&r.request().method()==='DELETE')
      await page.getByRole('button',{name:'撤销',exact:true}).click()
      assert((await deletion).ok())
      await page.getByText(/高亮已保存/).first().waitFor({state:'hidden'})
      await page.keyboard.press('Escape')
      await page.getByRole('button',{name:'选择',exact:true}).waitFor()
      await open()
      assert.equal((await marks()).length,3)
      await toggle()
      await auto()
      await page.getByRole('button',{name:'退出连续高亮'}).click()
      await open()
      assert.equal((await marks()).length,4)
      console.log('PASS continuous highlight, undo, Esc, mark again, exit, persisted count')
    }
    assert.deepEqual(issues,[])
    console.log('PASS all reader actions with no uncaught errors or failed HTTP responses')
  } catch (e) {
    await page.screenshot({path:'../marks-debug.png'})
    throw e
  } finally { await browser.close() }
}
run().catch(e=>{console.error(e.message);process.exitCode=1})

