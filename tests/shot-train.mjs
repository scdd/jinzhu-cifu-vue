/*
 * 截开火车「停稳」那一刻：整列车覆盖的格 + 其中中奖格点亮，用于人工核对。
 * 运行：node tests/shot-train.mjs（需先 npm run dev）
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1000, height: 1150 } })
p.on('pageerror', (e) => console.log('[pageerror]', e.message))
await p.addInitScript(() => {
  localStorage.setItem('jzcf_v2_credit', '9000')
  localStorage.setItem('jzcf_v2_jp', '8888')
})
await p.goto('http://localhost:5173/?prize=开火车', { waitUntil: 'networkidle' })
await p.waitForTimeout(700)
const gate = p.locator('.audio-gate')
if (await gate.count()) { await gate.click(); await p.waitForTimeout(600) }
await p.waitForFunction(() => window.__jzcfFx && window.__jzcfFx().phase === 'idle', null, { timeout: 15000 })

for (const k of ['1', '2', '3', '4', '5', '6', '7', '8']) {
  await p.keyboard.press(k)
  await p.waitForTimeout(40)
}
await p.waitForTimeout(150)
await p.keyboard.press(' ')

// 挂车厢 + 跑圈结束后会停在「整列车覆盖」状态 700ms，抓到这一帧
await p.waitForFunction(() => {
  const f = window.__jzcfFx()
  return f.train && f.train.cars >= 2 && f.hit.length > 0
}, null, { timeout: 60000 }).catch(() => {})
await p.waitForTimeout(120)

const fx = await p.evaluate(() => window.__jzcfFx())
console.log('车头', fx.train.engine, '车厢', fx.train.cars, '中奖格', fx.hit.join(','), '横幅', JSON.stringify(fx.banner))
await p.screenshot({ path: 'tests/shot-train.png' })
await b.close()
