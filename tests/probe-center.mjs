/*
 * 中央特殊奖逐帧探针：强制命中指定奖项，记录灯效层状态并截图。
 * 运行：node tests/probe-center.mjs <奖项下标> [截图间隔ms,...]
 *   0 大满贯 / 1 双响炮 / 2 彩金 / 3 大四喜 / 4 通通有奖 / 5 小三元 / 6 大三元 / 7 开火车
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
import { CENTER_W, CENTER_PRIZES } from '../src/rules.js'

const idx = Number(process.argv[2] ?? 6)
const shots = process.argv[3] ? process.argv[3].split(',').map(Number) : [7200, 7800, 8400, 9200, 10400, 12000]

const cum = []
let acc = 0
for (const w of CENTER_W) { acc += w; cum.push(acc) }
const lo = idx === 0 ? 0 : cum[idx - 1]
const mid = (lo + cum[idx]) / 2

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 700, height: 800 } })
page.on('pageerror', (e) => console.log('[pageerror]', e.message))

await page.addInitScript(() => {
  let seed = 12345
  window.__rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  window.__seq = null
  Math.random = () => (window.__seq && window.__seq.length ? window.__seq.shift() : window.__rng())
  localStorage.setItem('jzcf_v2_credit', '500')
})

await page.goto('http://localhost:5173/', { waitUntil: 'networkidle' })
await page.waitForTimeout(900)
await page.keyboard.press('1')
await page.waitForTimeout(250)

// 只在此刻起用脚本序列：pickCell → 是否中奖 → 抽哪一项
await page.evaluate((midVal) => { window.__seq = [0.5, 0.01, midVal] }, mid)
await page.keyboard.press('Space')

let prev = 0
for (const [i, t] of shots.entries()) {
  await page.waitForTimeout(t - prev)
  prev = t
  const st = await page.evaluate(() => ({
    circle: document.querySelectorAll('.circle-hl.on').length,
    big: document.querySelectorAll('.circle-hl.big').length,
    burst: document.querySelectorAll('.lamp-fx.burst').length,
    sparkle: document.querySelectorAll('.lamp-fx.sparkle').length,
    rainbow: document.querySelectorAll('.lamp-fx.rainbow').length,
    engine: document.querySelectorAll('.lamp-fx.engine').length,
    car: document.querySelectorAll('.lamp-fx.car').length,
    banner: document.querySelector('.special-banner .sb-name')?.textContent || '',
    center: [...document.querySelectorAll('.led-row')][2]?.textContent?.trim() || '',
  }))
  console.log(`t=${t}ms`, JSON.stringify(st))
  await page.screenshot({ path: `tests/center-${idx}-${i}.png` })
}
console.log('奖项:', CENTER_PRIZES[idx].name)
await browser.close()
