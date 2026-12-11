/*
 * 特殊奖核对：固件例程驱动的灯位时间轴 + 采样命令 + 赔付规则
 *
 * 运行：node tests/e2e-center-spec.mjs（需先 npm run dev）
 * 判据：
 *   1) 每个奖项走 ROM 里对应的例程（replay.route = 0x302e / 0x4164 / 0x2a14 / 0x563e）
 *   2) 时间轴按帧推进（applied 递增），且期间不出现臆造的 tick / 彩虹 / 火车 / 炮声
 *   3) 采样命令走 OKI 采样本体（audio.recent 里出现 oki_XX）
 *   4) 赔付仍按 ROM 规则（押注 × 倍率，无保底）
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
import { PRIZE_ROUTES } from '../src/prizeShow.js'

const BASE = 'http://localhost:5173/'
let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name, extra) }
  else { fail++; console.log('  ✗', name, extra) }
}
const browser = await chromium.launch()

async function spin(prize, bets) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.on('pageerror', (e) => console.log('[pageerror]', e.message))
  await page.addInitScript(() => {
    localStorage.setItem('jzcf_v2_credit', '9000')
    localStorage.setItem('jzcf_v2_jp', '8888')
  })
  await page.goto(BASE + '?prize=' + encodeURIComponent(prize), { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  const gate = page.locator('.audio-gate')
  if (await gate.count()) { await gate.click(); await page.waitForTimeout(500) }
  await page.waitForFunction(() => window.__jzcfFx && window.__jzcfFx().phase === 'idle', null, { timeout: 15000 })

  for (const [k, n] of Object.entries(bets)) {
    for (let i = 0; i < n; i++) { await page.keyboard.press(k); await page.waitForTimeout(35) }
  }
  await page.evaluate(() => window.__jzcfAudio().clearRecent())
  const before = await page.evaluate(() => window.__jzcfFx().credit)
  await page.keyboard.press(' ')
  await page.waitForTimeout(300)

  let replay = null, banner = null, maxApplied = 0, invented = 0
  const t0 = Date.now()
  while (Date.now() - t0 < 120000) {
    const s = await page.evaluate(() => {
      const f = window.__jzcfFx(), a = window.__jzcfAudio()
      return {
        phase: f.phase, banner: f.banner, replay: f.replay,
        burst: f.burst, rainbow: f.rainbow, sparkle: f.sparkle,
        ticks: a.ticks().length, cannons: a.cannons().length, trainSteps: a.trainSteps().length,
      }
    })
    if (s.replay) { replay = s.replay; maxApplied = Math.max(maxApplied, s.replay.applied || 0) }
    if (s.banner) banner = s.banner
    if (s.rainbow || s.sparkle || s.burst || s.ticks || s.cannons || s.trainSteps) invented++
    if (s.phase === 'award') {
      const take = page.locator('.db-btn.take')
      if (await take.count()) { await take.click(); await page.waitForTimeout(160) }
    }
    if (s.phase === 'idle' && banner) break
    await page.waitForTimeout(200)
  }
  const after = await page.evaluate(() => window.__jzcfFx().credit)
  const recent = await page.evaluate(() => window.__jzcfAudio().recent().map((x) => x.key))
  await page.close()
  return { gained: after - before, replay, maxApplied, banner, invented, recent }
}

console.log('\n【1】每个奖项走自己的 ROM 例程')
/* 小四喜 / 天女散花 不在 CENTER_PRIZES 里（?prize= 无法强制）：
 *   小四喜与大四喜共用同一 0x302e 例程（大四喜已测）；天女散花由 ?pig=1 的金猪格路径触发
 *   （探针 probe-win-blink 等已覆盖），此处跳过以免普通局随机奖污染断言。 */
const SKIP_ROUTE = new Set(['小四喜', '天女散花'])
for (const name of Object.keys(PRIZE_ROUTES)) {
  if (SKIP_ROUTE.has(name)) { console.log(`  - ${name}：跳过（?prize= 不支持，见上方说明）`); continue }
  const r = await spin(name, name === '大满贯' || name === '通通有奖' ? { 1: 2, 8: 1 } : { 1: 1 })
  const want = PRIZE_ROUTES[name].path
  ok(`${name}：例程 = 0x${want.toString(16)}`,
    !!r.replay && r.replay.route === want, JSON.stringify(r.replay))
  ok(`${name}：时间轴按帧推进`, r.maxApplied > 20, `${r.maxApplied} 帧`)
  ok(`${name}：无臆造特效（彩虹/爆闪/tick/炮声/火车）`, r.invented === 0, `观测 ${r.invented} 次`)
}

console.log('\n【2】采样命令走 OKI 采样本体')
{
  const r = await spin('彩金', { 1: 1 })
  const oki = r.recent.filter((k) => k.startsWith('oki_'))
  ok('彩金：至少触发 3 个 OKI 采样', oki.length >= 3, oki.join(','))
  ok('彩金：含 0x88（ROM 0x563E 首音）', oki.includes('oki_88'), oki.join(','))
}
{
  const r = await spin('通通有奖', { 1: 1 })
  const oki = r.recent.filter((k) => k.startsWith('oki_'))
  ok('通通有奖：含 0xAB（ROM 0x4164 首音）', oki.includes('oki_AB'), oki.join(','))
}

console.log('\n【3】赔付仍按 ROM 规则')
{
  const r = await spin('大三元', { 1: 1 })
  ok('大三元：押 BAR 1 分 → 80', r.gained === 80, `${r.gained}`)
  ok('大三元：横幅 ×80', r.banner && r.banner.mult === 80, JSON.stringify(r.banner))
}
{
  const r = await spin('大三元', { 8: 1 })
  ok('大三元：没押目标图案 → 0（无保底）', r.gained === 0, `${r.gained}`)
  ok('大三元：0 分不挂倍率', r.banner && r.banner.mult === null, JSON.stringify(r.banner))
}
{
  const r = await spin('小三元', { 4: 2, 5: 1 })
  ok('小三元：西瓜 2 + 铃铛 1 → 90', r.gained === 90, `${r.gained}`)
}
{
  const r = await spin('通通有奖', { 1: 2, 8: 1 })
  ok('通通有奖：总押注 3 ×20 → 60', r.gained === 60, `${r.gained}`)
}
{
  const r = await spin('大满贯', { 1: 2, 8: 1 })
  ok('大满贯：押 BAR 2 × 30 → 60 [ROM 0x1C7F]', r.gained === 60, `${r.gained}`)
}
{
  const r = await spin('大满贯', { 8: 1 })
  ok('大满贯：没押 BAR → 0（无保底）', r.gained === 0, `${r.gained}`)
}

await browser.close()
console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`)
process.exit(fail ? 1 : 0)
