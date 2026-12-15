// Run only on a QA workspace seeded with test_stack.py --fixtures.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const { X509Certificate, createHash } = require('node:crypto')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const origin = 'https://localhost:18515'
const report = 'tests/reports/'
async function run() {
  assert.equal(process.env.OPENHAI_QA, 'disposable')
  const password = process.env.WEB_TEST_PASSWORD
  assert(password)
  const cert = new X509Certificate(fs.readFileSync(require('node:path').join(
    process.env.OPENHAI_QA_STATE || '.', 'config/tls/fullchain.pem')))
  const key = cert.publicKey.export({ type: 'spki', format: 'der' })
  const spki = createHash('sha256').update(key).digest('base64')
  const browser = await chromium.launch({
    channel: process.env.QA_BROWSER || 'msedge',
    headless: true,
    args: ['--ignore-certificate-errors-spki-list=' + spki, '--host-resolver-rules=MAP localhost 127.0.0.1']
  })
  try {
    const ctx = await browser.newContext({
      httpCredentials: { username: 'reader', password, origin },
      viewport: { width: 1440, height: 920 }, serviceWorkers: 'block', locale: 'zh-CN'
    })
    await ctx.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue()
      return route.abort()
    })
    const page = await ctx.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message.slice(0, 160)))
    page.on('response', response => {
      if (response.status() >= 400) errors.push(response.status() + ' ' + new URL(response.url()).pathname)
    })
    page.setDefaultTimeout(20000)
    console.log('Browser', browser.version(), 'desktop 1440×920, mobile viewport 390×844')
    await page.goto(origin + '/workspace', { waitUntil: 'domcontentloaded' })
    await require('./sign-in.cjs')(page)
    const gallery = page.getByRole('button', { name: '暂停画廊播放' })
    await gallery.click()
    await page.getByRole('button', { name: '继续画廊播放' }).waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: report + 'home.png', animations: 'disabled' })
    await page.getByRole('button', { name: '继续画廊播放' }).click()
    await gallery.waitFor()
    console.log('PASS gallery pause and resume')
    const library = page.getByRole('navigation', { name: '研究工作区' }).getByText('文献库')
    await page.setViewportSize({ width: 390, height: 844 })
    await library.waitFor()
    const size = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
    await page.screenshot({ path: report + 'mobile.png', animations: 'disabled', fullPage: true })
    assert(size[0] <= size[1], 'home wider than mobile viewport')
    console.log('PASS small-screen home navigation and width', size)
    await page.setViewportSize({ width: 1440, height: 920 })
    await library.click()
    const title = page.getByRole('heading', { name: 'OpenHai QA Study', exact: true })
    await title.waitFor()
    const search = page.getByLabel('搜索文献库', {exact: true})
    await search.fill('OpenHai QA')
    await page.waitForFunction(() => document.querySelectorAll('article h3').length === 1)
    console.log('PASS library search')
    await title.click()
    await page.locator('canvas').first().waitFor()
    await page.waitForFunction(() => [...document.querySelectorAll('canvas')].some(c => c.width > 350 && c.height > 400))
    await page.locator('.textLayer span').first().waitFor({ state: 'attached' })
    await page.screenshot({ path: report + 'reader.png', animations: 'disabled' })
    console.log('PASS PDF canvas and selectable text layer')
    await page.getByRole('button', {name:'下一页', exact:true}).click()
    const layer = page.locator('.page[data-page-number="2"] .textLayer')
    await layer.locator('span').first().waitFor({state: 'attached'})
    const line = layer.locator('span').filter({hasText: /调整教学活动/}).first()
    await line.scrollIntoViewIfNeeded()
    const box = await line.boundingBox()
    assert(box && box.width > 20)
    await page.mouse.move(box.x + 1, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + Math.min(box.width - 2, 190), box.y + box.height / 2, {steps: 18})
    await page.mouse.up()
    await page.getByText('第 2 页选文', {exact: true}).waitFor()
    const chosen = await page.evaluate(() => getSelection().toString().trim())
    assert(chosen.length > 1)
    const saving = page.waitForResponse(res => res.url().endsWith('/api/research/annotations')
      && res.request().method() === 'POST')
    await page.getByRole('button', {name: '高亮', exact:true}).click()
    const saved = await saving
    assert.equal(saved.status(), 201)
    const mark = (await saved.json()).annotation
    assert.equal(mark.page, 2)
    assert.equal(mark.quote.replace(/\s/g,''), chosen.replace(/\s/g,''))
    await page.getByText(/高亮已保存|此处已有高亮/).first().waitFor()
    await line.waitFor({state: 'visible'})
    await page.screenshot({path: report + 'highlight.png', animations: 'disabled'})
    console.log('PASS real mouse drag on page 2, exact quote and persisted highlight')
    await page.reload({waitUntil: 'domcontentloaded'})
    await page.locator('[data-research-home],canvas').first().waitFor()
    console.log('PASS reload')
    assert.deepEqual(errors, [])
    console.log('PASS no HTTP error responses or uncaught exceptions in observed journey')
  } finally {
    await browser.close()
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1 })

