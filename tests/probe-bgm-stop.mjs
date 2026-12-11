/**
 * 探针：演出背景乐（OKI 0xB4，7.75s）必须在演出结束时停止。
 *
 * 背景：playOki 之前没有句柄管理，短演出（小三元 3~4s 等）结束后 BGM
 * 会一直压在中奖曲甚至下一局上 —— 用户反馈「有多余的背景音乐」。
 * 修复：playPrizeShow 演出到点即 stopOkiBgm(0.6)；endSpin/startWin 兜底。
 *
 * 判据（?prize=小三元 强制短组合奖局）：
 *   1) 演出期间 fx.bgm === true（B4 起播且句柄被跟踪）
 *   2) 演出结束（离开 show/replay 阶段）后 2s 内 fx.bgm === false
 *   3) 回到 idle 后仍为 false（不拖进下一局）
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 300)))
await page.addInitScript(() => { localStorage.setItem('jzcf_v2_credit', '999999') })
await page.goto('http://localhost:5173/?prize=' + encodeURIComponent('小三元'), { waitUntil: 'networkidle' })
await page.waitForTimeout(600)
const gate = page.locator('.audio-gate')
if (await gate.count()) { await gate.click(); await page.waitForTimeout(800) }
await page.waitForFunction(() => window.__jzcfFx && window.__jzcfFx().phase === 'idle', null, { timeout: 15000 })

let pass = 0, fail = 0
const ok = (n, c, e = '') => { if (c) { pass++; console.log(' ✓', n, e) } else { fail++; console.log(' ✗', n, e) } }

// 开局
await page.keyboard.press('m'); await page.waitForTimeout(150)
await page.keyboard.press(' ')

// 逐 100ms 采样 bgm / phase / replay
const trace = []
const t0 = Date.now()
let sawRound = false
for (let i = 0; i < 600; i++) {
  const s = await page.evaluate(() => {
    const f = window.__jzcfFx()
    return { phase: f.phase, bgm: !!f.bgm, replay: f.replay ? `${f.replay.name}@${f.replay.applied}/${f.replay.frames}` : null }
  })
  trace.push({ ...s, t: Date.now() - t0 })
  if (s.replay && s.replay.includes('小三元')) sawRound = true
  const db = await page.evaluate(() => !!document.querySelector('[class*=double], [class*=db-]'))
  if (db) { await page.keyboard.press('s'); await page.waitForTimeout(40) }
  if (s.phase === 'idle' && i > 20) break
  await page.waitForTimeout(100)
  if (Date.now() - t0 > 90000) break
}

const bgmOn = trace.filter((x) => x.bgm)
const lastOn = bgmOn.length ? bgmOn[bgmOn.length - 1].t : -1
// 演出结束点：最后一次带 replay 名的采样
const rp = trace.filter((x) => x.replay && x.replay.includes('小三元'))
const showEnd = rp.length ? rp[rp.length - 1].t : -1
// 结束后是否还有 bgm=true
const afterEnd = showEnd >= 0 ? trace.filter((x) => x.t > showEnd + 700 && x.bgm) : []

ok('采到小三元演出', sawRound, showEnd >= 0 ? `演出 ${((showEnd) / 1000).toFixed(1)}s 结束` : '(未采到)')
ok('演出期间背景乐在播（句柄被跟踪）', bgmOn.length > 0, bgmOn.length ? `首响 @${bgmOn[0].t}ms` : '(无)')
ok('演出结束后 0.7s 内背景乐已停', afterEnd.length === 0,
  afterEnd.length ? `结束后仍响了 ${afterEnd.length} 拍（至 @${afterEnd[afterEnd.length - 1].t}ms）` : '干净')
// 回到待机后无残留：最后一拍必须是 idle 且 bgm 停止
//（循环在首个 idle 采样即 break，尾部会混有 award 样本，只看最后一拍）
const lastS = trace[trace.length - 1]
ok('回到待机后无残留背景乐', lastS.phase === 'idle' && !lastS.bgm,
  `last=${lastS.phase}/bgm=${lastS.bgm ? 1 : 0}`)

await browser.close()
console.log(`\n${pass} pass / ${fail} fail`)
process.exit(fail ? 1 : 0)
