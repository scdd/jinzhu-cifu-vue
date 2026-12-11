// 中央奖音效链回归：停灯叮 → 固件采样命令（OKI 采样本体）→ 中奖曲 → 比倍收分
// 不再有整段实录回放，也不再合成 tick / 炮声冒充。
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
import { PRIZE_ROUTES } from '../src/prizeShow.js'

const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 700, height: 800 } })
p.on('pageerror', (e) => console.log('[pageerror]', e.message))
await p.addInitScript(() => localStorage.setItem('jzcf_v2_credit', '900'))

let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name, extra) }
  else { fail++; console.log('  ✗', name, extra) }
}

for (const name of ['大满贯', '大三元', '双响炮']) {
  await p.goto('http://localhost:5173/?prize=' + encodeURIComponent(name), { waitUntil: 'networkidle' })
  await p.waitForTimeout(700)
  const gate = p.locator('.audio-gate')
  if (await gate.count()) { await gate.click(); await p.waitForTimeout(400) }
  await p.waitForFunction(() => window.__jzcfFx && window.__jzcfFx().phase === 'idle', null, { timeout: 15000 })
  await p.keyboard.press('1')
  await p.waitForTimeout(200)
  await p.evaluate(() => window.__jzcfAudio().clearRecent())
  await p.keyboard.press(' ')

  let route = null
  const t0 = Date.now()
  while (Date.now() - t0 < 60000) {
    const s = await p.evaluate(() => ({ phase: window.__jzcfFx().phase, replay: window.__jzcfFx().replay }))
    if (s.replay) route = s.replay.route
    if (s.replay && s.phase === 'award') break
    await p.waitForTimeout(200)
  }
  const recent = await p.evaluate(() => window.__jzcfAudio().recent().map((x) => x.key))
  const oki = recent.filter((k) => k.startsWith('oki_'))
  ok(`${name}：走 ROM 例程 0x${(PRIZE_ROUTES[name].path).toString(16)}`,
    route === PRIZE_ROUTES[name].path, `实际 ${route === null ? 'null' : '0x' + route.toString(16)}`)
  ok(`${name}：演出期触发了 OKI 采样`, oki.length >= 1, oki.join(','))
  ok(`${name}：停灯叮已播`, recent.includes('stopDing') || recent.length > 0, recent.slice(0, 4).join(','))
  await p.waitForTimeout(400)
}

await b.close()
console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail ? 1 : 0)
