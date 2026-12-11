/*
 * 小奖（倍数<10）取消全屏确认闪探针
 * 固件行为（真机）：中奖倍数 <10 时，停灯后不做「单格亮 ↔ 全盘亮」交替闪，
 *   结果格常亮停顿后直接报名称出结果；倍数 ≥10 的局保留全盘确认闪。
 * 判据（按中央数码管在出分瞬间显示的倍数分类）：
 *   mult<10 中奖局：停点→出分之间 runs(点亮格数) ≥5 的帧数 = 0（无全盘闪）；
 *   mult≥10 中奖局：runs ≥5 的帧数 ≥ 6（全盘确认闪保留，20 次交替）。
 * 中央奖局（banner 非空）不参与判据；disp 未从押分值变化的不计（Joker 等特殊路径）。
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
  await page.keyboard.press('m')
  await page.waitForTimeout(150)
  await page.keyboard.press(' ')
  const rows = []
  const t0 = Date.now()
  for (let i = 0; i < 900; i++) {
    const s = await page.evaluate(() => {
      const fx = window.__jzcfFx()
      return {
        runs: document.querySelectorAll('.cell-hl.run').length,
        disp: fx.disp, win: fx.win, phase: fx.phase,
        banner: fx.banner, burst: fx.burst, sparkle: fx.sparkle,
      }
    })
    rows.push({ t: Date.now() - t0, ...s })
    const inDouble = await page.evaluate(() => !!document.querySelector('[class*=double], [class*=db-]'))
    if (inDouble) { await page.keyboard.press('s'); await page.waitForTimeout(40) }
    if (s.phase === 'idle' && rows.length > 10) break
    await page.waitForTimeout(30)
  }
  return rows
}

const smallRounds = [], bigRounds = [], skipped = []
const MAX_ROUNDS = 16
for (let r = 0; r < MAX_ROUNDS && (smallRounds.length < 2 || bigRounds.length < 2); r++) {
  const rows = await playRound()
  await page.waitForTimeout(1200)

  // 落格停点：run 计数从 >2（跑灯串）首次降到 ≤1
  let stop = -1
  for (let i = 1; i < rows.length; i++) {
    if (rows[i - 1].runs > 2 && rows[i].runs <= 1) { stop = i; break }
  }
  if (stop < 0) { skipped.push(`局${r + 1} 无停点`); continue }
  const seg = rows.slice(stop)
  if (seg.some((s) => s.banner)) { skipped.push(`局${r + 1} 中央奖`); continue }
  const winIdx = seg.findIndex((s) => s.win > 0)
  if (winIdx < 0) { skipped.push(`局${r + 1} 未中奖`); continue }

  // 出分瞬间的中央显示 = 倍数（padNum(mult,4)）；未从停点值变化的不计（Joker 等特殊路径）
  const dispAtWin = parseInt(seg[winIdx].disp, 10)
  const dispAtStop = parseInt(seg[0].disp, 10)
  if (!Number.isFinite(dispAtWin) || dispAtWin === dispAtStop || dispAtWin <= 0 || dispAtWin > 99) {
    skipped.push(`局${r + 1} disp@stop=${seg[0].disp} disp@win=${seg[winIdx].disp}`)
    continue
  }

  // 全盘确认闪帧：runs ≥5（单格慢闪只有 0/1 格）
  const fullFlash = seg.slice(0, winIdx).filter((s) => s.runs >= 5).length
  const rec = { mult: dispAtWin, fullFlash }
  if (dispAtWin < 10) smallRounds.push(rec); else bigRounds.push(rec)
  console.log(`  局${r + 1}: mult=${dispAtWin} 全盘闪帧=${fullFlash} 停点@${rows[stop].t}ms 出分@${seg[winIdx].t}ms`)
}

ok('采到 ≥2 个 mult<10 中奖局', smallRounds.length >= 2, `${smallRounds.length}${skipped.length ? ' 跳过:' + skipped.join(';') : ''}`)
ok('采到 ≥2 个 mult≥10 中奖局', bigRounds.length >= 2, `${bigRounds.length}`)
ok('mult<10 局停灯后无全盘闪（倍数<10 直接报名称出结果）',
  smallRounds.length > 0 && smallRounds.every((x) => x.fullFlash === 0),
  smallRounds.map((x) => `m${x.mult}:f${x.fullFlash}`).join(' '))
ok('mult≥10 局保留全盘确认闪（≥6 帧 runs≥5）',
  bigRounds.length > 0 && bigRounds.every((x) => x.fullFlash >= 6),
  bigRounds.map((x) => `m${x.mult}:f${x.fullFlash}`).join(' '))

console.log(`\n${fail === 0 ? '全部通过' : '有失败'}：${pass} 过 / ${fail} 败`)
await browser.close()
process.exit(fail ? 1 : 0)
