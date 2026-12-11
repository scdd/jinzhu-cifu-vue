/* 采集游戏演出截图 v2：状态驱动（轮询 fx.replay 进度） */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const OUT = 'C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/docs/screenshots'
const URL = 'http://localhost:5173/'

const browser = await chromium.launch()
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  deviceScaleFactor: 2,
})
const page = await ctx.newPage()
// 隐藏调试角标（README 截图不需要它）
await page.addInitScript(() => {
  const st = document.createElement('style')
  st.textContent = '.debug-badge,.debug-panel{display:none!important}'
  document.addEventListener('DOMContentLoaded', () => document.head.appendChild(st))
})

async function open(prize) {
  const u = URL + (prize ? '?prize=' + encodeURIComponent(prize) : '')
  await page.goto(u, { waitUntil: 'networkidle' })
  await page.waitForTimeout(800)
  const gate = page.locator('.audio-gate')
  if (await gate.count()) { await gate.click(); await page.waitForTimeout(600) }
  await page.waitForFunction(() => window.__jzcfFx && window.__jzcfFx().phase === 'idle', null, { timeout: 15000 })
}

async function finishRound() {
  const t0 = Date.now()
  for (let i = 0; i < 800; i++) {
    const s = await page.evaluate(() => {
      const f = window.__jzcfFx()
      return { phase: f.phase, db: !!document.querySelector('[class*=db-]') }
    })
    if (s.db) { await page.keyboard.press('s'); await page.waitForTimeout(60); continue }
    if (s.phase === 'idle' && i > 20) return true
    await page.waitForTimeout(150)
    if (Date.now() - t0 > 120000) return false
  }
  return false
}

/** 等待 replay 演出进行到 [lo,hi] 帧比例区间再截屏 */
async function shotAtReplay(lo, hi, file) {
  const t0 = Date.now()
  for (let i = 0; i < 3000; i++) {
    const rp = await page.evaluate(() => {
      const f = window.__jzcfFx()
      return f.replay ? { name: f.replay.name, a: f.replay.applied, n: f.replay.frames } : null
    })
    if (rp && rp.n > 4 && rp.a / rp.n >= lo && rp.a / rp.n <= hi) {
      await page.screenshot({ path: OUT + '/' + file })
      console.log(`  ✓ ${file} @ ${rp.name} ${rp.a}/${rp.n}`)
      return true
    }
    await page.waitForTimeout(40)
    if (Date.now() - t0 > 120000) break
  }
  console.log(`  ✗ ${file} 未等到演出区间`)
  return false
}

/* 1. 解锁层 */
await page.goto(URL, { waitUntil: 'networkidle' })
await page.waitForTimeout(1200)
await page.screenshot({ path: OUT + '/01-gate.png' })

/* 2. 押满待机 */
await open()
for (const k of ['1', '2', '3', '4', '5', '6', '7', '8']) {
  await page.keyboard.press(k); await page.waitForTimeout(90)
}
await page.waitForTimeout(300)
await page.screenshot({ path: OUT + '/02-bet-idle.png' })

/* 3. 跑灯滚动中 */
await page.keyboard.press(' ')
await page.waitForTimeout(2600)
await page.screenshot({ path: OUT + '/03-spinning.png' })
await finishRound()

/* 4. 双响炮：红带吞环中段 */
await open('双响炮')
await page.keyboard.press('1'); await page.waitForTimeout(80)
await page.keyboard.press('8'); await page.waitForTimeout(80)
await page.keyboard.press(' ')
await shotAtReplay(0.35, 0.6, '04-cannon.png')
await finishRound()

/* 5. 大三元：终态目标图案全亮 */
await open('大三元')
await page.keyboard.press('1'); await page.waitForTimeout(80)
await page.keyboard.press('8'); await page.waitForTimeout(80)
await page.keyboard.press(' ')
await shotAtReplay(0.9, 1.0, '05-combo3.png')
await finishRound()

/* 6. 天女散花：逐格点亮中段 */
await open('天女散花')
await page.keyboard.press('1'); await page.waitForTimeout(80)
await page.keyboard.press('8'); await page.waitForTimeout(80)
await page.keyboard.press(' ')
await shotAtReplay(0.3, 0.55, '06-tiannv.png')
await finishRound()

/* 7. 比倍面板：自然局循环直到开出比倍（开出后直接截屏，不再按键） */
await open()
for (const k of ['1', '2', '3', '4', '5', '6', '7', '8']) {
  await page.keyboard.press(k); await page.waitForTimeout(80)
}
let got = false
for (let r = 0; r < 30 && !got; r++) {
  await page.keyboard.press(' ')
  const t0 = Date.now()
  for (let i = 0; i < 800; i++) {
    const db = await page.evaluate(() => !!document.querySelector('[class*=db-]'))
    if (db) { got = true; break }
    const ph = await page.evaluate(() => window.__jzcfFx().phase)
    if (ph === 'idle' && i > 20) break
    await page.waitForTimeout(150)
    if (Date.now() - t0 > 90000) break
  }
}
if (got) {
  await page.waitForTimeout(800)
  await page.screenshot({ path: OUT + '/07-double.png' })
  console.log('  ✓ 07-double.png')
} else {
  console.log('  ✗ 比倍未触发（随机）')
}

await browser.close()
console.log('done')
