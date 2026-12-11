import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
import { CENTER_W, CENTER_PRIZES } from 'file:///C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/src/rules.js'

const cum = []
let acc = 0
for (const w of CENTER_W) { acc += w; cum.push(acc) }
const idx = Number(process.argv[2] ?? 1)  // 1 = 双响炮；其余奖同样验证奖框文字
const lo = idx === 0 ? 0 : cum[idx - 1]
const mid = (lo + cum[idx]) / 2

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 700, height: 800 } })
await page.addInitScript(() => {
  let seed = 12345
  window.__rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  window.__seq = null
  Math.random = () => (window.__seq && window.__seq.length ? window.__seq.shift() : window.__rng())
  localStorage.setItem('jzcf_v2_credit', '500')
})
console.log('step: goto')
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.goto('http://localhost:5173/?prize=' + encodeURIComponent('双响炮'), { waitUntil: 'networkidle' })
await page.waitForTimeout(900)
const gate = page.locator('.audio-gate')
if (await gate.count()) { await gate.click(); await page.waitForTimeout(500) }

console.log('step: gate ok')
let pass = 0, fail = 0
const ok = (n, c, e = '') => { if (c) { pass++; console.log(' ✓', n, e) } else { fail++; console.log(' ✗', n, e) } }

console.log('step: wait idle')
// —— 2) 待机轮播间隔实测 ——
console.log('step: poll start')
for (let i = 0; i < 100; i++) {
  const ph = await page.evaluate(() => (window.__jzcfFx ? window.__jzcfFx().phase : 'none'))
  if (i < 3 || i % 20 === 0) console.log('poll', i, ph)
  if (ph === 'idle') break
  await page.waitForTimeout(200)
  if (i === 99) { console.log('phase never idle:', ph) }
}
await page.waitForTimeout(3000) // 越过 2.5s hold
const changes = await page.evaluate(() => new Promise((res) => {
  const stamps = []
  let prev = window.__jzcfFx().disp
  const iv = setInterval(() => {
    const cur = window.__jzcfFx().disp
    if (cur !== prev) { stamps.push(Date.now()); prev = cur; if (stamps.length >= 6) { clearInterval(iv); res(stamps) } }
  }, 15)
}))
console.log('step: roll stamps', changes.length)
const gaps = changes.slice(1).map((t, i) => t - changes[i])
const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length
ok('轮播间隔 ≈ 500ms（固件 0x2F4=0x32）', Math.abs(avg - 500) < 60, `平均 ${avg.toFixed(0)}ms [${gaps.join(',')}]`)

// —— 1) 奖框命中：不得出现叠加文字 ——
await page.keyboard.press('1'); await page.waitForTimeout(250)
await page.evaluate((m) => { window.__seq = [0.5, 0.01, m] }, mid)
await page.keyboard.press(' ')
// 等进入 award（演出结束后）
for (let i = 0; i < 150; i++) {
  const ph = await page.evaluate(() => window.__jzcfFx().phase)
  if (ph === 'award') break
  await page.waitForTimeout(200)
}
const circleState = await page.evaluate(() => ({
  lit: window.__jzcfFx().litCircles,
  nameEls: document.querySelectorAll('.circle-name').length,
  onDisks: document.querySelectorAll('.circle-hl.on').length,
}))
ok('奖圈圆盘点亮', circleState.onDisks >= 1, `on=${circleState.onDisks} lit=${JSON.stringify(circleState.lit)}`)
ok('奖框内没有叠加文字（circle-name 已移除）', circleState.nameEls === 0)
// 检查横幅仍在（网页版可读性补足）
const banner = await page.evaluate(() => window.__jzcfFx().banner)
ok('中央横幅文字保留', banner && banner.name, JSON.stringify(banner))

console.log(`\n${fail === 0 ? '全部通过' : '有失败'}：${pass} 过 / ${fail} 败`)
await page.screenshot({ path: 'tests/fix-cannon-end.png', clip: { x: 0, y: 0, width: 700, height: 800 } })
await browser.close()
process.exit(fail ? 1 : 0)
