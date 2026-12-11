/*
 * 端到端验证：比倍面板的按钮形态与点击通路
 * 运行：node tests/e2e-double.mjs
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

// CENTER_CHANCE 已永久设为 1，这里用 ?center=0 只走普通中奖（比倍面板由普通中奖后触发）
const URL = 'http://localhost:5173/?center=0'
const shots = []

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })

page.on('pageerror', (e) => console.log('[pageerror]', e.message))
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()) })

await page.addInitScript(() => {
  localStorage.setItem('jzcf_v2_credit', '10000')
  localStorage.setItem('jzcf_v2_jp', '8888')
})

await page.goto(URL, { waitUntil: 'networkidle' })
await page.waitForTimeout(600)

// 进入游戏（音频解锁层）
const gate = page.locator('.audio-gate')
if (await gate.count()) { await gate.click(); await page.waitForTimeout(800) }

let found = false
for (let round = 1; round <= 10 && !found; round++) {
  // 押苹果（第 8 个下注区，4 个苹果格，命中率最高）
  await page.locator('.bet-zone').nth(7).click()
  await page.waitForTimeout(150)

  const startBtn = page.locator('button.start')
  if (await startBtn.isDisabled()) { await page.waitForTimeout(1000); continue }
  await startBtn.click()

  // 跑灯约 7s + 结果音 + 中奖曲起头
  for (let t = 0; t < 40; t++) {
    await page.waitForTimeout(500)
    if (await page.locator('.double-overlay').count()) { found = true; break }
    if (await page.locator('button.start').isEnabled()) break
  }
  if (!found) {
    // 未中奖：等回到 idle 再下一轮
    for (let t = 0; t < 20; t++) {
      if (await page.locator('button.start').isEnabled()) break
      await page.waitForTimeout(500)
    }
  }
}

if (!found) {
  console.log('✗ 10 轮内未触发比倍面板')
  await browser.close()
  process.exit(1)
}

console.log('✓ 比倍面板已出现')

// 检查三个按钮是否为真按钮
const btns = page.locator('.db-btn')
const n = await btns.count()
console.log(`  按钮数量：${n}`)
for (let i = 0; i < n; i++) {
  const label = (await btns.nth(i).innerText()).replace(/\s+/g, ' ')
  const tag = await btns.nth(i).evaluate((el) => el.tagName)
  const clickable = await btns.nth(i).isEnabled()
  console.log(`  [${i}] <${tag}> "${label}" 可点击=${clickable}`)
}

const amountBefore = (await page.locator('.db-amount').innerText()).trim()
console.log(`  当前奖金：${amountBefore}`)

await page.screenshot({ path: 'tests/shot-double-panel.png' })
shots.push('tests/shot-double-panel.png')

// 点击「比大」
const t0 = Date.now()
await page.locator('.db-btn.high').click()
console.log('  已点击「比大」')

// 等待开牌结果
let sawResult = false
for (let t = 0; t < 20; t++) {
  await page.waitForTimeout(150)
  if (await page.locator('.db-result').count()) { sawResult = true; break }
}
console.log(sawResult ? `✓ 开牌结果已显示（${Date.now() - t0}ms）` : '✗ 未出现开牌结果')
if (sawResult) console.log('  结果文案：' + (await page.locator('.db-result').innerText()).trim())

await page.screenshot({ path: 'tests/shot-double-result.png' })
shots.push('tests/shot-double-result.png')

// 再点收分，确认能退出比倍
await page.waitForTimeout(1200)
const takeBtn = page.locator('.db-btn.take')
if (await takeBtn.count() && await takeBtn.isEnabled()) {
  await takeBtn.click()
  console.log('  已点击「收分」')
}
for (let t = 0; t < 30; t++) {
  await page.waitForTimeout(300)
  if (!(await page.locator('.double-overlay').count())) break
}
const closed = !(await page.locator('.double-overlay').count())
console.log(closed ? '✓ 比倍面板已关闭，回到棋盘' : '✗ 比倍面板未关闭')

const credit = await page.evaluate(() => localStorage.getItem('jzcf_v2_credit'))
console.log(`  结算后积分：${credit}`)

await page.screenshot({ path: 'tests/shot-after.png' })
shots.push('tests/shot-after.png')

await browser.close()
console.log('\n截图：' + shots.join('  '))
console.log(closed ? '\n全部通过' : '\n存在失败项')
process.exitCode = closed ? 0 : 1
