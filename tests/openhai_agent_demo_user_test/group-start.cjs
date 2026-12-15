// Four independent browser contexts share a single local gateway and IP.
// Each context starts cold. No requests leave the disposable test instance.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const { X509Certificate, createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const origin = 'https://localhost:18515'

async function main() {
  assert.equal(process.env.OPENHAI_QA, 'disposable')
  const password = process.env.WEB_TEST_PASSWORD
  assert(password)
  const cert = new X509Certificate(fs.readFileSync(path.join(
    process.env.OPENHAI_QA_STATE || '.', 'config/tls/fullchain.pem')))
  const pin = createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64')
  const browser = await chromium.launch({channel:process.env.QA_BROWSER || 'msedge',headless:true,
    args:['--ignore-certificate-errors-spki-list='+pin, '--host-resolver-rules=MAP localhost 127.0.0.1']})
  try {
    const failures = []
    const pages = await Promise.all(Array.from({length:4}, async (_,i) => {
      const context = await browser.newContext({httpCredentials:{origin,username:'reader',password},
        serviceWorkers:'block', viewport:{width:1280,height:820},locale:'zh-CN'})
      await context.route('**/*', r => new URL(r.request().url()).origin===origin ? r.continue() : r.abort())
      const page = await context.newPage()
      page.setDefaultTimeout(20000)
      const seen = {assets:0,api:0}
      page.on('pageerror', e => failures.push([i, e.message.slice(0,90)]))
      page.on('response', r => {
        const name = new URL(r.url()).pathname
        if (r.status() >= 400) failures.push([i, name, r.status()])
        if (r.status() !== 200) return
        const control = r.headers()['cache-control'] || ''
        if (name.startsWith('/_next/static/')) {
          seen.assets++
          if (!control.includes('private') || !control.includes('immutable')) failures.push([i,name,control])
        } else if (name.startsWith('/api/') || name === '/workspace') {
          if (name.startsWith('/api/')) seen.api++
          if (!control.includes('no-store')) failures.push([i,name,control])
        }
      })
      return {page,i,seen}
    }))
    await Promise.all(pages.map(async ({page,i,seen})=>{
      await page.goto(origin+'/workspace')
      await require('./sign-in.cjs')(page)
      await page.getByRole('navigation',{name:'研究工作区'}).getByText('文献库').click()
      await page.getByRole('heading',{name:'OpenHai QA Study',exact:true}).click()
      await page.locator('.page[data-page-number="1"] .textLayer span').first().waitFor()
      assert(seen.assets>0 && seen.api>0)
      console.log('Reader',i+1,'opened library and selectable PDF text layer',seen)
    }))
    assert.deepEqual(failures,[])
    console.log('PASS four simultaneous cold starts, static and private response policies, no HTTP errors',browser.version())
  } finally {await browser.close()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
