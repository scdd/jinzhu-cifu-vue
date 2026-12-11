/**
 * 探针：比倍规则 = 系统随机 2~13、7 不出现；小 2~6 / 大 8~13（用户规格）。
 *
 * 流程：?center=0（关中央奖）→ 押满开跑 → 等到中奖局进比倍邀请 →
 * 连续比小/比大直到输光或手动收分，全程采集每一张开出的牌。
 *
 * 判据：
 *   1) 所有开出的牌 ∈ [2..13] 且 ≠ 7
 *   2) 比小赢的牌全部 ≤ 6；比大赢的牌全部 ≥ 8
 *   3) 输的牌：比小时 > 6（即 8..13），比大时 < 8（即 2..6）
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 300)))
await page.addInitScript(() => { localStorage.setItem('jzcf_v2_credit', '999999') })
await page.goto('http://localhost:5173/?center=0', { waitUntil: 'networkidle' })
await page.waitForTimeout(600)
const gate = page.locator('.audio-gate')
if (await gate.count()) { await gate.click(); await page.waitForTimeout(800) }
await page.waitForFunction(() => window.__jzcfFx && window.__jzcfFx().phase === 'idle', null, { timeout: 15000 })

let pass = 0, fail = 0
const ok = (n, c, e = '') => { if (c) { pass++; console.log(' ✓', n, e) } else { fail++; console.log(' ✗', n, e) } }

const seenCards = new Set()   // 所有开出过的牌
const judge = []              // { choice, card, win }
let doubleSeen = false
const t0 = Date.now()

for (let round = 0; round < 20 && !doubleSeen; round++) {
  await page.keyboard.press('m'); await page.waitForTimeout(150)
  await page.keyboard.press(' ')
  for (let i = 0; i < 600; i++) {
    const s = await page.evaluate(() => window.__jzcfFx())
    // 比倍面板出现 → 交替比小/比大，直到面板消失
    if (s.double) {
      doubleSeen = true
      const choice = s.double.round % 2 === 1 ? 'l' : 'h'
      await page.keyboard.press(choice)
      await page.waitForTimeout(1600)
      const s2 = await page.evaluate(() => window.__jzcfFx())
      if (s2.double) {
        for (const c of s2.double.cards) seenCards.add(c)
        if (s2.double.cards.length > judge.length) {
          // 从历史徽标取最后一手的胜负（w=赢 / l=输）
          const winCls = await page.evaluate(() => {
            const chips = document.querySelectorAll('.db-chip')
            return chips.length ? chips[chips.length - 1].classList.contains('w') : null
          })
          judge.push({ choice: choice === 'l' ? 'low' : 'high',
            card: s2.double.cards[s2.double.cards.length - 1], win: winCls })
        }
        if (s2.double.amount === 0) break
        continue
      } else break
    }
    const db = await page.evaluate(() => !!document.querySelector('[class*=double], [class*=db-]'))
    if (db) { await page.keyboard.press('s'); await page.waitForTimeout(40) }
    if (s.phase === 'idle' && i > 20) break
    await page.waitForTimeout(150)
    if (Date.now() - t0 > 240000) break
  }
}

ok('采到比倍局', doubleSeen, `${judge.length} 次开牌`)
ok('所有牌 ∈ 2~13 且不含 7', seenCards.size > 0 && [...seenCards].every((c) => c >= 2 && c <= 13 && c !== 7),
  [...seenCards].sort((a, b) => a - b).join(','))
const wins = judge.filter((j) => j.win !== null)
ok('采到判定样本', wins.length > 0, `${wins.length} 条`)
// 开牌结果必须与规则一致：小赢 ⇔ 牌 ≤6；大赢 ⇔ 牌 ≥8（输牌反向亦然）
ok('每手开牌的胜负都与「小2~6 / 大8~13」一致',
  wins.every((j) => j.win === (j.choice === 'low' ? j.card <= 6 : j.card >= 8)),
  wins.map((j) => `${j.choice === 'low' ? '小' : '大'}${j.card}${j.win ? '赢' : '输'}`).join(' '))
await browser.close()
console.log(`\n${pass} pass / ${fail} fail`)
process.exit(fail ? 1 : 0)
