/*
 * 截取特殊奖（内圈）演出过程，用于人工核对点亮外观。
 * 强制 Math.random = 0.01 → willSpecial 必中，且落点固定为特殊格。
 * 运行：node tests/shot-special.mjs
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const URL = 'http://localhost:5173/'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 700, height: 800 } })
page.on('pageerror', (e) => console.log('[pageerror]', e.message))

await page.addInitScript(() => {
  Math.random = () => 0.01
  localStorage.setItem('jzcf_v2_credit', '500')
})

await page.goto(URL, { waitUntil: 'networkidle' })
await page.waitForTimeout(900)
await page.keyboard.press('1')
await page.waitForTimeout(200)
await page.keyboard.press('Space')

// 跑灯约 8.2s 停下，之后内圈逐圈点亮 1.1s
const shots = [7600, 8200, 8600, 9000, 9500, 10400, 11400, 12400]
let prev = 0
for (const [i, t] of shots.entries()) {
  await page.waitForTimeout(t - prev)
  prev = t
  await page.screenshot({ path: `tests/shot-special-${i}.png` })
  const lit = await page.$$eval('.circle-hl.on', (els) => els.length)
  const flash = await page.$$eval('.circle-hl.flash', (els) => els.length)
  console.log(`t=${t}ms  内圈点亮 ${lit} 个  闪烁阶段=${flash > 0}`)
}
await browser.close()
