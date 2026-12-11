/*
 * 组合奖「图案点名全中」实机核对（需先 npm run dev）
 *
 * 用户规格：大三元 = BAR + 99 + 双星 全中；大四喜 = BAR + 99 + 星 + 西瓜 全中。
 * 判据（?prize=N 强制触发）：
 *   1) 走 0x302E 组合奖路径
 *   2) 每轮有「闪 3 下」点名（award 前存在亮→灭→亮的交替帧）
 *   3) 终态 = 目标图案全部格子常亮（BAR{2,3,4}+99{14,15}+双星{19,20}[+西瓜{7,8}]）
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const BASE = 'http://localhost:5173/'
let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name, extra) }
  else { fail++; console.log('  ✗', name, extra) }
}

const CASES = [
  { name: '大三元', route: 0x302e, want: [2, 3, 4, 14, 15, 19, 20] },
  { name: '大四喜', route: 0x302e, want: [2, 3, 4, 7, 8, 14, 15, 19, 20] },
]

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.addInitScript(() => { localStorage.setItem('jzcf_v2_credit', '999999') })

for (const cs of CASES) {
  await page.goto(BASE + '?prize=' + encodeURIComponent(cs.name), { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  const gate = page.locator('.audio-gate')
  if (await gate.count()) { await gate.click(); await page.waitForTimeout(500) }
  await page.waitForFunction(() => window.__jzcfFx && window.__jzcfFx().phase === 'idle', null, { timeout: 15000 })

  // 押满 8 个图案，保证目标图案都有注
  await page.keyboard.press('m')
  await page.waitForTimeout(150)

  let route = null
  let flashFrames = 0
  let lastLit = null
  let prevCount = -1
  let started = false
  const t0 = Date.now()
  await page.keyboard.press(' ')
  // 等演出真正启动（首轮采样可能还停留在 idle，直接判 idle 会提前退出）
  await page.waitForFunction(() => window.__jzcfFx().phase !== 'idle', null, { timeout: 10000 })
  while (Date.now() - t0 < 90000) {
    const s = await page.evaluate(() => {
      const f = window.__jzcfFx()
      return {
        phase: f.phase, replay: f.replay,
        run: document.querySelectorAll('.cell-hl.run').length,
        lit: document.querySelectorAll('.cell-hl.run').length,
      }
    })
    if (s.phase === 'spinning' || s.phase === 'award') started = true
    if (s.replay && s.replay.name === cs.name) {
      route = s.replay.route
      if (s.run !== prevCount) {
        // 计数回落（灭帧）即一次点名闪烁
        if (s.run < prevCount && prevCount > 0) flashFrames++
        prevCount = s.run
      }
    }
    if (s.phase === 'award' || (s.phase === 'idle' && started)) break
    await page.waitForTimeout(15)
  }
  // award 后读终态灯位（playPrizeShow 收尾把 cellLit 留在终帧）
  await page.waitForTimeout(300)
  const endLit = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('.cell-hl'))
    return els.map((el, i) => (el.classList.contains('run') ? i : -1)).filter((i) => i >= 0).sort((a, b) => a - b)
  })

  ok(`${cs.name} 走 0x302E 组合奖路径`, route === cs.route, route != null ? '0x' + route.toString(16) : '(无)')
  ok(`${cs.name} 每轮有图案点名闪烁`, flashFrames >= 3, `${flashFrames} 次回落`)
  const want = cs.want.join(',')
  ok(`${cs.name} 终态 = 目标图案全中（BAR+99+双星${cs.name === '大四喜' ? '+西瓜' : ''}）`,
    endLit.join(',') === want, endLit.join(','))
}

console.log(`\n${fail === 0 ? '全部通过' : '有失败'}：${pass} 项通过，${fail} 项失败`)
await browser.close()
process.exit(fail === 0 ? 0 : 1)
