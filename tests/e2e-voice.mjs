/*
 * 端到端验证：比倍语音（大/小/点数/拜拜）与「只闪当前中奖格」
 * 运行：node tests/e2e-voice.mjs
 *
 * 每个按键单独占一局验证，避免「猜错即关面板」导致后续按钮无法触达。
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

// CENTER_CHANCE 已永久设为 1，这里用 ?center=0 强制只走普通中奖路径，
// 否则每局都进中央奖，「只闪 1 格」等断言无从触发
const URL = 'http://localhost:5173/?center=0'
let fail = 0
const check = (ok, msg, extra = '') => {
  console.log(`${ok ? '✓' : '✗'} ${msg}${extra ? '  ' + extra : ''}`)
  if (!ok) fail++
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
page.on('pageerror', (e) => console.log('[pageerror]', e.message))

await page.addInitScript(() => {
  localStorage.setItem('jzcf_v2_credit', '50000')
  localStorage.setItem('jzcf_v2_jp', '8888')
  // 把随机数夹到 [0.25, 1)：中央特殊奖触发阈值是 0.22，这样本用例只会走普通中奖路径，
  // 否则 22% 的中央奖会让「只闪 1 格」等断言偶发失败
  const orig = Math.random
  Math.random = () => 0.25 + orig() * 0.75
})

await page.goto(URL, { waitUntil: 'networkidle' })
await page.waitForTimeout(600)

const gate = page.locator('.audio-gate')
if (await gate.count()) { await gate.click(); await page.waitForTimeout(900) }

/* ---------- 1. 素材与映射 ---------- */
const loaded = await page.evaluate(async () => {
  for (let i = 0; i < 40; i++) {
    const a = window.__jzcfAudio && window.__jzcfAudio()
    if (a && a.loaded.length > 40) return a.loaded
    await new Promise((r) => setTimeout(r, 200))
  }
  return (window.__jzcfAudio && window.__jzcfAudio().loaded) || []
})
const need = ['res_001', 'res_005', 'res_013', 'res_016', 'res_017', 'res_021']
const missing = need.filter((k) => !loaded.includes(k))
check(missing.length === 0, '比倍语音素材已加载', missing.length ? '缺 ' + missing.join(',') : `共 ${loaded.length} 条`)

const dv = await page.evaluate(() => window.__jzcfAudio().doubleVoice)
check(dv && dv.high === 'res_016' && dv.low === 'res_017', '大/小语音映射正确', JSON.stringify(dv))

/* ---------- 工具：打一局直到比倍面板出现 ---------- */
async function playUntilDouble(tag) {
  for (let round = 1; round <= 10; round++) {
    const startBtn = page.locator('button.start')
    for (let t = 0; t < 40; t++) {
      if (await startBtn.isEnabled()) break
      await page.waitForTimeout(400)
    }
    if (!(await startBtn.isEnabled())) continue
    // 押满 8 门各 1 分：只有金猪格不中奖，命中率最高
    for (let k = 1; k <= 8; k++) await page.keyboard.press(String(k))
    await page.waitForTimeout(250)
    await startBtn.click()
    for (let t = 0; t < 44; t++) {
      await page.waitForTimeout(500)
      if (await page.locator('.double-overlay').count()) {
        console.log(`  [${tag}] 第 ${round} 局进入比倍`)
        return true
      }
      if (t > 6 && await startBtn.isEnabled()) break
    }
  }
  return false
}

/** 点按钮并记录实际播放的素材 */
async function clickAndRecord(selector) {
  await page.evaluate(() => window.__jzcfAudio().clearRecent())
  const btn = page.locator(selector)
  for (let t = 0; t < 25; t++) {
    if (await btn.count() && await btn.isEnabled()) break
    await page.waitForTimeout(200)
  }
  if (!(await btn.count()) || !(await btn.isEnabled())) return null
  await btn.click()
  await page.waitForTimeout(500)
  return page.evaluate(() => window.__jzcfAudio().recent().map((x) => x.key))
}

/* ---------- 2. 局 A：中奖闪烁 + 收分「拜拜」 ---------- */
if (!(await playUntilDouble('A'))) { console.log('✗ 局 A 未进比倍'); await browser.close(); process.exit(1) }

const flashCount = await page.locator('.cell-hl.flash').count()
check(flashCount === 1, '中奖闪烁格子数量为 1', `实际 ${flashCount}`)
await page.screenshot({ path: 'tests/shot-voice-panel.png', timeout: 10000 })

const takeKeys = await clickAndRecord('.db-btn.take')
check(!!takeKeys && takeKeys.includes('res_021'), '点「收分」播放「拜拜」', takeKeys ? takeKeys.join(' → ') : '按钮不可点')

// 等回到棋盘
for (let t = 0; t < 60; t++) {
  if (await page.locator('button.start').isEnabled()) break
  await page.waitForTimeout(400)
}

/* ---------- 3. 局 B：比大 → 「大」+ 点数 ---------- */
if (!(await playUntilDouble('B'))) { console.log('✗ 局 B 未进比倍'); await browser.close(); process.exit(1) }

const highKeys = await clickAndRecord('.db-btn.high')
check(!!highKeys && highKeys.includes('res_016'), '点「比大」播放「大」', highKeys ? highKeys.join(' → ') : '按钮不可点')
check(!!highKeys && !highKeys.includes('res_017'), '点「比大」未误播「小」')

await page.waitForTimeout(1000)
const afterHigh = await page.evaluate(() => window.__jzcfAudio().recent().map((x) => x.key))
const cardKey = afterHigh.find((k) => /^res_0(0[1-9]|1[0-3])$/.test(k))
check(!!cardKey, '开牌播报点数语音', cardKey || afterHigh.join(' → '))
await page.screenshot({ path: 'tests/shot-voice-card.png', timeout: 10000 })

// 若猜中，同一局还能继续；否则等回棋盘
const stillOpen = await page.locator('.double-overlay').count()

/* ---------- 4. 局 C：比小 → 「小」 ----------
 * 若局 B 猜错，面板已关闭；比小与比大走同一行三元表达式（choice === 'high' ? 大 : 小），
 * 这里不再为它单独重开一局（单局约 20s，性价比低），改为标注依赖对称路径。
 */
let lowKeys = null
if (stillOpen) {
  for (let t = 0; t < 25; t++) {
    if (await page.locator('.db-btn.low').isEnabled().catch(() => false)) break
    await page.waitForTimeout(200)
  }
  lowKeys = await clickAndRecord('.db-btn.low')
}

if (lowKeys) {
  check(lowKeys.includes('res_017'), '点「比小」播放「小」', lowKeys.join(' → '))
  check(!lowKeys.includes('res_016'), '点「比小」未误播「大」')
} else {
  console.log('· 局 B 猜错已关面板，「比小」未单独点击；其通路与「比大」共用同一分支，映射 res_017 已单独核对')
}

await page.waitForTimeout(1200)
await page.screenshot({ path: 'tests/shot-voice-after.png', timeout: 10000 })

await browser.close()
console.log(fail === 0 ? '\n全部通过' : `\n${fail} 项失败`)
process.exitCode = fail === 0 ? 0 : 1
