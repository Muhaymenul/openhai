const assert = require('node:assert/strict')
module.exports = async function signIn(page) {
  assert.equal(process.env.OPENHAI_QA,'disposable')
  assert.equal(new URL(page.url()).origin,'https://localhost:18515')
  assert(process.env.WEB_TEST_PERSONAL)
  await page.getByPlaceholder('输入个人用户名').fill('DemoReader')
  await page.getByPlaceholder('输入个人密码').fill(process.env.WEB_TEST_PERSONAL)
  await page.getByRole('button',{name:'登录',exact:true}).click()
  await page.getByRole('navigation',{name:'研究工作区'}).waitFor()
}
