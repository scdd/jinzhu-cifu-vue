/*
 * 小奖出分前闪烁探针（固件小奖演出：全灭 → 落格慢闪 2 下 → 常亮 → 才出分）
 * 判据：押满后普通中奖局，跑灯停下（灯数 从>2 掉到 ≤1）之后，
 *   .cell-hl.run 计数出现 ≥2 次「灭→亮」交替（全灭→闪2下→常亮），
 *   且 winDisp(win) 只在最后一次 OFF→ON 之后才跳到 >0（先闪后出结果）。
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 700, height: 800 } })
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)))
await page.addInitScript(() => {
  localStorage.setItem('jzcf_v2_credit', '50000')
})
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle' })
const gate = page.locator('.audio-gate')
if (await gate.count()) { await gate.click(); await page.waitForTimeout(600) }

let pass = 0, fail = 0
const ok = (n, c, e = '') => { if (c) { pass++; console.log(' ✓', n, e) } else { fail++; console.log(' ✗', n, e) } }

for (let i = 0; i < 100; i++) {
  const ph = await page.evaluate(() => (window.__jzcfFx ? window.__jzcfFx().phase : 'none'))
  if (ph === 'idle') break
  await page.waitForTimeout(200)
}

async function playRound() {
  await page.keyboard.press('m')   // 每局重新押满（endSpin 会清空押注）
  await page.waitForTimeout(150)
  await page.keyboard.press(' ')
  const rows = []
  const t0 = Date.now()
  for (let i = 0; i < 700; i++) {
    const s = await page.evaluate(() => {
      const fx = window.__jzcfFx()
      return { runs: document.querySelectorAll('.cell-hl.run').length, win: fx.win, phase: fx.phase }
    })
    rows.push({ t: Date.now() - t0, ...s })
    const inDouble = await page.evaluate(() => !!document.querySelector('[class*=double], [class*=db-]'))
    if (inDouble) { await page.keyboard.press('s'); await page.waitForTimeout(40) }
    if (s.phase === 'idle' && rows.length > 10) break
    await page.waitForTimeout(25)
  }
  return rows
}

const results = []
for (let r = 0; r < 4; r++) {
  results.push(await playRound())
  await page.waitForTimeout(1200)
}

let blinkRounds = 0, winAfterBlink = 0, checked = 0, winRounds = 0
const winBad = []
for (const rows of results) {
  // 落格停点：run 计数从 >2（跑灯串）首次降到 ≤1
  let stop = -1
  for (let i = 1; i < rows.length; i++) {
    if (rows[i - 1].runs > 2 && rows[i].runs <= 1) { stop = i; break }
  }
  if (stop < 0) continue
  checked++
  const seg = rows.slice(stop, stop + 400)   // 出奖段 ~10s
  let downs = 0, ups = 0, last = seg[0].runs
  let winIdx = seg.findIndex((s) => s.win > 0)
  let lastUpIdx = -1
  const scanEnd = winIdx >= 0 ? winIdx : seg.length
  for (let i = 1; i < scanEnd; i++) {
    if (seg[i].runs === 0 && last > 0) downs++
    if (seg[i].runs > 0 && last === 0) { ups++; lastUpIdx = i }
    last = seg[i].runs
  }
  const hasWin = winIdx >= 0
  if (hasWin) {
    winRounds++
    if (downs >= 2 && ups >= 2) blinkRounds++
    else winBad.push(`局${checked} downs=${downs} ups=${ups}`)
    if (lastUpIdx >= 0 && lastUpIdx <= winIdx) winAfterBlink++
    else winBad.push(`局${checked} 出分早于最后一次点亮 winIdx=${winIdx} lastUp=${lastUpIdx}`)
  }
  console.log(`  局${checked}: 停点@${rows[stop].t}ms downs=${downs} ups=${ups} win=${hasWin} winIdx=${winIdx} 最后点亮=${lastUpIdx}`)
}

ok(`采到 ≥2 个普通中奖局`, winRounds >= 2, `winRounds=${winRounds}/${checked}`)
ok('所有中奖局出分前都有 ≥2 次灭→亮交替（全灭→闪2下→常亮）', blinkRounds === winRounds, `${blinkRounds}/${winRounds}${winBad.length ? ' ' + winBad.join('; ') : ''}`)
ok('所有中奖局 winDisp 都在最后一次点亮之后才出现（先闪后出结果）', winAfterBlink === winRounds, `${winAfterBlink}/${winRounds}`)

console.log(`\n${fail === 0 ? '全部通过' : '有失败'}：${pass} 过 / ${fail} 败`)
await browser.close()
process.exit(fail ? 1 : 0)
