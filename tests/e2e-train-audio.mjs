/*
 * tests/e2e-train-audio.mjs : 开火车这一项的「声音是不是真的出来了」
 * 运行：node tests/e2e-train-audio.mjs（需先 npm run dev）
 *
 * 为什么单独测：开火车的音效不走采样文件，是 WebAudio 实时合成的（sound.js 的
 * playTrainStep / playHeavyHit），日志只能证明「调用了」，证明不了「有声音」。
 * 这里把 AnalyserNode 挂在 master 上，每 25ms 采一次，直接看有没有波形、
 * 主频落在哪 —— 参考实现的轮轨声是 60~200Hz，早前误用 778Hz 灯步敲击时才在 700Hz 以上。
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'
import PRIZE_REPLAY from '../src/data/prizeReplay.json' with { type: 'json' }

const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 900, height: 1000 } })
p.on('pageerror', (e) => console.log('[pageerror]', e.message))

let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name, extra) }
  else { fail++; console.log('  ✗', name, extra) }
}

await p.addInitScript(() => {
  localStorage.setItem('jzcf_v2_credit', '9000')
  localStorage.setItem('jzcf_v2_jp', '8888')
})
await p.goto('http://localhost:5173/?prize=开火车', { waitUntil: 'networkidle' })
await p.waitForTimeout(700)
const gate = p.locator('.audio-gate')
if (await gate.count()) { await gate.click(); await p.waitForTimeout(600) }
await p.waitForFunction(() => window.__jzcfFx && window.__jzcfFx().phase === 'idle', null, { timeout: 15000 })

// 押满 8 门 1 分
for (const k of ['1', '2', '3', '4', '5', '6', '7', '8']) {
  await p.keyboard.press(k)
  await p.waitForTimeout(40)
}
await p.waitForTimeout(150)

// 把分析器挂到 master 上（analyser 只做 sink 也能拿到数据）
const hooked = await p.evaluate(() => {
  const { ctx, master } = window.__jzcfAudio().nodes()
  if (!ctx || !master) return false
  const an = ctx.createAnalyser()
  an.fftSize = 2048
  an.smoothingTimeConstant = 0
  master.connect(an)
  window.__an = an
  window.__samples = []
  const td = new Float32Array(an.fftSize)
  const fd = new Uint8Array(an.frequencyBinCount)
  const hzPerBin = ctx.sampleRate / an.fftSize
  window.__t = setInterval(() => {
    an.getFloatTimeDomainData(td)
    let peak = 0
    for (let i = 0; i < td.length; i++) if (Math.abs(td[i]) > peak) peak = Math.abs(td[i])
    if (peak < 0.004) return
    an.getByteFrequencyData(fd)
    let bi = 0
    for (let i = 1; i < fd.length; i++) if (fd[i] > fd[bi]) bi = i
    window.__samples.push({ peak: +peak.toFixed(4), hz: Math.round(bi * hzPerBin), t: Date.now() })
  }, 25)
  return true
})
ok('分析器已挂到 master', hooked)

await p.evaluate(() => { window.__jzcfAudio().clearTrainSteps() })
await p.keyboard.press(' ')

// 跑完整个演出（挂车厢最多 4.5s + 跑动最多 11.8s + 收尾）
await p.waitForFunction(() => window.__jzcfFx().phase === 'award', null, { timeout: 60000 }).catch(() => {})
await p.waitForTimeout(500)

const data = await p.evaluate(() => { clearInterval(window.__t); return window.__samples })
const steps = await p.evaluate(() => window.__jzcfAudio().trainSteps())
const fx = await p.evaluate(() => window.__jzcfFx())

const peaks = data.map((d) => d.peak)
const loud = data.filter((d) => d.peak > 0.01)
const freqs = loud.map((d) => d.hz).sort((a, b) => a - b)
const medianHz = freqs.length ? freqs[Math.floor(freqs.length / 2)] : 0
const maxPeak = peaks.length ? Math.max(...peaks) : 0

console.log(`\n采样 ${data.length} 帧，有声 ${loud.length} 帧，主频中位 ${medianHz}Hz，峰值 ${maxPeak}`)
console.log(`轮轨声 ${steps.length} 下，判定结果 ${fx.win} 分\n`)

ok('跑动期间确实有声音（不是静音）', loud.length >= 20, `有声帧 ${loud.length}`)
ok('音量足够（峰值 > 0.05）', maxPeak > 0.05, `峰值 ${maxPeak}`)
ok('主频落在低频区（< 300Hz，是轮轨声不是 778Hz 灯步音）', medianHz > 0 && medianHz < 300, `中位 ${medianHz}Hz`)
const replayKey = PRIZE_REPLAY['开火车'].key
const recent = await p.evaluate(() => window.__jzcfAudio().recent().map((x) => x.key))
ok('开火车播放真机实录而非合成轮轨声',
  steps.length === 0 && recent.includes(replayKey), `${replayKey} / 合成 ${steps.length} 下`)
ok('没有再触发 778Hz 灯步敲击', (await p.evaluate(() => window.__jzcfAudio().ticks().length)) === 0)

console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`)
await b.close()
process.exit(fail ? 1 : 0)
