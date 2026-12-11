// tests/probe-idle-roll.mjs : 未押注时中央数码管 1111 → 9999 循环轮播（固件 0x727F）
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const b = await chromium.launch()
let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name, extra) }
  else { fail++; console.log('  ✗', name, extra) }
}

const p = await b.newPage({ viewport: { width: 760, height: 900 } })
p.on('pageerror', (e) => console.log('[pageerror]', e.message))
await p.addInitScript(() => {
  localStorage.setItem('jzcf_v2_credit', '50000')
  localStorage.setItem('jzcf_v2_jp', '8888')
})
await p.goto('http://localhost:5173/?center=0', { waitUntil: 'networkidle' })
await p.waitForTimeout(900)
const gate = p.locator('.audio-gate')
if (await gate.count()) { await gate.click(); await p.waitForTimeout(700) }

// ① 未押注：采 3 秒，看变化序列
const seq = []
const t0 = Date.now()
while (Date.now() - t0 < 3000) {
  const d = await p.evaluate(() => window.__jzcfFx().disp)
  if (seq[seq.length - 1] !== d) seq.push(d)
  await p.waitForTimeout(30)
}
const shown = seq.filter((s) => /^[1-9]{4}$/.test(s))
console.log('轮播序列:', seq.join(' '))
ok('未押注时在轮播（3 秒内换了 ≥6 个数）', shown.length >= 6, `${shown.length} 个`)
ok('四个数字完全相同（1111/2222/…）', shown.every((s) => s[0] === s[1] && s[1] === s[2] && s[2] === s[3]))
const digits = [...new Set(shown.map((s) => s[0]))]
ok('只出现 1~9（没有 0000）', digits.every((d) => d >= '1' && d <= '9'), digits.join(''))
// 单调递增且 9 之后回到 1
let mono = true
for (let i = 1; i < shown.length; i++) {
  const prev = Number(shown[i - 1][0]), cur = Number(shown[i][0])
  if (!(cur === prev + 1 || (prev === 9 && cur === 1))) mono = false
}
ok('顺序递增 1→9 后回卷到 1', mono, shown.map((s) => s[0]).join('→'))
ok('覆盖到 9 且过后回到 1', shown.some((s) => s[0] === '9') && mono, '')

// ② 押注后停止轮播，改显示押分总额
await p.locator('.bet-zone').nth(2).click()
await p.locator('.bet-zone').nth(2).click()
await p.waitForTimeout(400)
const betShown = []
for (let i = 0; i < 12; i++) { betShown.push(await p.evaluate(() => window.__jzcfFx().disp)); await p.waitForTimeout(60) }
const betSet = [...new Set(betShown)]
console.log('押注后显示:', betSet.join(' | '))
ok('押注后不再轮播（读数稳定）', betSet.length === 1, betSet.join('|'))
ok('押注后显示押分总额 2', Number(betSet[0].trim()) === 2, betSet[0])

// ③ 开转后仍是押分总额（不闪随机数）
await p.locator('button.start').click()
const spinShown = new Set()
for (let i = 0; i < 10; i++) { spinShown.add(await p.evaluate(() => window.__jzcfFx().disp)); await p.waitForTimeout(200) }
console.log('跑灯期间显示:', [...spinShown].join(' | '))
ok('跑灯期间显示押分总额', spinShown.size === 1 && Number([...spinShown][0].trim()) === 2, [...spinShown].join('|'))

await p.locator('.led-row').nth(2).screenshot({ path: 'tests/shot-idle-roll.png' }).catch(() => {})
await b.close()
console.log(`\n${fail === 0 ? '全部通过' : '有失败'}：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
