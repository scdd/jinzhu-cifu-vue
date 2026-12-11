// tests/probe-lamp-pulse.mjs : 核对灯步节拍是否真的驱动了 CSS 灯效（动画时长 = pulse × 系数），并截图
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 700, height: 800 } })
p.on('pageerror', (e) => console.log('[pageerror]', e.message))

await p.addInitScript(() => {
  localStorage.setItem('jzcf_v2_credit', '900')
  let seed = 4242
  window.__rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  window.__seq = null
  Math.random = () => (window.__seq && window.__seq.length ? window.__seq.shift() : window.__rng())
})
await p.goto('http://localhost:5173/', { waitUntil: 'networkidle' })
await p.waitForTimeout(900)

const read = (sel) => p.evaluate((s) => {
  const el = document.querySelector(s)
  if (!el) return null
  const cs = getComputedStyle(el)
  return {
    pulse: getComputedStyle(document.querySelector('.stage')).getPropertyValue('--lamp-pulse').trim(),
    dur: cs.animationDuration,
    name: cs.animationName,
    opacity: cs.opacity,
  }
}, sel)

for (const [v, label, sel, expect] of [
  [0.04, '大满贯/彩虹', '.lamp-fx.rainbow', 6],
  // 点名那一格同时带 sparkle（扩散光晕盖住 burst），这里取只带 burst 的其它格
  [0.67, '大三元/爆闪', '.lamp-fx.burst:not(.sparkle)', 2],
]) {
  for (const k of ['1', '2', '3', '4', '5', '6', '7', '8']) {
    await p.keyboard.press(k)
    await p.waitForTimeout(50)
  }
  await p.evaluate((val) => {
    window.__seq = [0.5, 0.01, val]
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }))
  }, v)

  // 等到演出灯效出现
  await p.waitForSelector(sel, { timeout: 20000 })
  await p.waitForTimeout(300)
  const st = await read(sel)
  const pulse = parseFloat(st.pulse)
  const want = pulse * expect
  const got = parseFloat(st.dur)
  const okDur = Math.abs(got - want) < 0.02
  console.log(`${label}: pulse=${st.pulse} 时长=${st.dur} 期望≈${want.toFixed(3)}s ` +
    `${okDur ? '✓' : '✗'} 动画=${st.name} opacity=${st.opacity}`)

  // 冻结当前帧再截图（异步演出与截图不同步）
  await p.evaluate(() => { window.setTimeout = () => 0 })
  await p.waitForTimeout(120)
  await p.screenshot({ path: `tests/shot-${label.includes('彩虹') ? 'pulse-rainbow' : 'pulse-burst'}.png` })
  await p.reload({ waitUntil: 'networkidle' })
  await p.waitForTimeout(800)
}
await b.close()
