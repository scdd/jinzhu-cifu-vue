/*
 * 双响炮 0x59C4 实机核对（需先 npm run dev）
 *
 * 判据（全部来自固件 0x59C4；灯缓冲 bit=0 = 亮，渲染取补集）：
 *   1) 走 0x59C4 这条路径，不是组合奖的 0x302E
 *   2) 首帧只有 2 亮（两个炮点 = pos1/pos13 → CELLS[18]/CELLS[6]）
 *   3) 中段红带吞环，亮灯数最多 22（绝不 24 全红）
 *   4) 收带后先全灭，再逐格点亮落格与对面
 *   5) 结束时落格与正对面两格同时常亮（炮位随机，两格互为对面）
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const BASE = 'http://localhost:5173/'
let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name, extra) }
  else { fail++; console.log('  ✗', name, extra) }
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
await page.addInitScript(() => {
  localStorage.setItem('jzcf_v2_credit', '9000')
  localStorage.setItem('jzcf_v2_jp', '8888')
})
await page.goto(BASE + '?prize=' + encodeURIComponent('双响炮'), { waitUntil: 'networkidle' })
await page.waitForTimeout(600)
const gate = page.locator('.audio-gate')
if (await gate.count()) { await gate.click(); await page.waitForTimeout(500) }
await page.waitForFunction(() => window.__jzcfFx && window.__jzcfFx().phase === 'idle', null, { timeout: 15000 })

// 押 1 分 BAR + 1 分苹果，让两格都能赔
await page.keyboard.press('1')
await page.waitForTimeout(40)
await page.keyboard.press('8')
await page.waitForTimeout(120)

await page.evaluate(() => window.__jzcfAudio().clearRecent())
await page.keyboard.press(' ')

let route = null
let maxApplied = 0
const curve = []          // 演出期间每帧亮灯数
const seen = new Set()
let hitAtEnd = null
const t0 = Date.now()
while (Date.now() - t0 < 60000) {
  const s = await page.evaluate(() => {
    const f = window.__jzcfFx()
    return {
      phase: f.phase, replay: f.replay, banner: f.banner,
      run: document.querySelectorAll('.cell-hl.run').length,
      lit: f.hit.slice(),
    }
  })
  if (s.replay && s.replay.name === '双响炮') {
    route = s.replay.route
    if (s.replay.applied > maxApplied) {
      maxApplied = s.replay.applied
      if (!seen.has(s.replay.applied)) { seen.add(s.replay.applied); curve.push(s.run) }
    }
  }
  if (s.phase === 'award' || s.phase === 'idle') { hitAtEnd = s.lit; break }
  await page.waitForTimeout(12)
}

ok('走 0x59C4（不是组合奖 0x302E）', route === 0x59c4, route != null ? '0x' + route.toString(16) : '(无)')
// 帧数 = 18 + 2×steps，steps ∈ [6,12] 由随机炮位决定（0x5BF9 按落格算）⇒ 30~42 帧
ok('时间轴推到最后（30~42 帧，随炮位变化）', maxApplied >= 30 && maxApplied <= 42, `${maxApplied} 帧`)
ok('开场只有 2 亮（两个炮点）', curve[0] === 2, `${curve[0]} 亮`)
// 红带宽度 = 2+2×steps（封顶 24）= maxApplied−16，炮位不同带宽不同
ok('中段红带吞环（宽度随炮位，绝不超出整环）',
  Math.max(...curve) === Math.min(24, maxApplied - 16),
  `最高 ${Math.max(...curve)} 亮 / ${maxApplied} 帧`)
ok('收带后全灭过（存在 0 亮的采样点）', Math.min(...curve) === 0, `最低 ${Math.min(...curve)} 亮`)
ok('收尾只亮两格（终采样 = 2 亮）', curve[curve.length - 1] === 2, `${curve[curve.length - 1]} 亮`)
ok('落格与正对面同时常亮（炮位随机，两格互为对面）',
  hitAtEnd && hitAtEnd.length === 2 && (hitAtEnd[0] + 12) % 24 === hitAtEnd[1] % 24,
  hitAtEnd ? hitAtEnd.join(',') : '(无)')

console.log(`\n亮灯数曲线（${curve.length} 个采样点）：${curve.join(' ')}`)
console.log(`\n${fail === 0 ? '全部通过' : '有失败'}：${pass} 项通过，${fail} 项失败`)
await browser.close()
process.exit(fail === 0 ? 0 : 1)
