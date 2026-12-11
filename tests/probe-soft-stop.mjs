/*
 * 跑灯软着陆探针：跑灯落格前最后 2 步间隔必须 ≥160ms（指数刹停段跑满）。
 * 旧代码 steps<14 才补圈，停点距离 14~16 步的局没有刹停段，落格前间隔只有 17~33ms，
 * 观感「最后停得有点突然」。现最小步距 26，刹停段 ≥10 步，末两步 ~240/311ms。
 * 判据：每局落格事件（落格后 ≥500ms 无灯位变化）前两个间隔 ≥160ms。
 */
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 700, height: 800 } })
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 300)))
await page.addInitScript(() => { localStorage.setItem('jzcf_v2_credit', '999999') })
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle' })
const gate = page.locator('.audio-gate')
if (await gate.count()) { await gate.click(); await page.waitForTimeout(600) }

for (let i = 0; i < 100; i++) {
  const ph = await page.evaluate(() => (window.__jzcfFx ? window.__jzcfFx().phase : 'none'))
  if (ph === 'idle') break
  await page.waitForTimeout(200)
}

// 页面内 8ms 采样：记录外圈灯位签名变化时刻
function installSampler() {
  return page.evaluate(() => {
    window.__stopEv = []
    if (window.__stopTimer) clearInterval(window.__stopTimer)
    let last = ''
    window.__stopTimer = window.setInterval(() => {
      const sig = Array.from(document.querySelectorAll('.cell-hl.run')).map((el) =>
        Array.prototype.indexOf.call(document.querySelectorAll('.cell-hl'), el)).join(',')
      if (sig !== last) { window.__stopEv.push(performance.now()); last = sig }
    }, 8)
  })
}

let pass = 0, fail = 0
const ok = (n, c, e = '') => { if (c) { pass++; console.log(' ✓', n, e) } else { fail++; console.log(' ✗', n, e) } }

const rounds = []
for (let r = 0; r < 3; r++) {
  await installSampler()
  await page.keyboard.press('m')
  await page.waitForTimeout(150)
  await page.keyboard.press(' ')
  const t0 = Date.now()
  for (let i = 0; i < 600; i++) {
    const ph = await page.evaluate(() => window.__jzcfFx().phase)
    const db = await page.evaluate(() => !!document.querySelector('[class*=double], [class*=db-]'))
    if (db) { await page.keyboard.press('s'); await page.waitForTimeout(40) }
    if (ph === 'idle' && i > 20) break
    await page.waitForTimeout(150)
    if (Date.now() - t0 > 60000) break
  }
  const ev = await page.evaluate(() => { clearInterval(window.__stopTimer); return window.__stopEv.splice(0) })
  // 落格事件：其后 ≥500ms 无灯位变化（末步 sleep ~311ms + 常亮停顿 1.4s）
  let land = -1
  for (let i = 0; i < ev.length - 1; i++) {
    if (ev[i + 1] - ev[i] > 500) { land = i; break }
  }
  if (land < 2) { console.log(`  局${r + 1}: 事件不足（${ev.length} 个）`); continue }
  const g1 = ev[land] - ev[land - 1]   // 落格点亮前最后一步间隔（=倒数第二个 k 的 sleep）
  const g2 = ev[land - 1] - ev[land - 2]
  rounds.push({ g1, g2 })
  console.log(`  局${r + 1}: 落格前最后两步间隔 = ${g2.toFixed(0)}ms / ${g1.toFixed(0)}ms`)
}

ok('采到 ≥2 局', rounds.length >= 2, `${rounds.length}`)
// steps=26 时曲线末端：g1≈239ms、g2≈199ms；步数更大时逐步逼近 283/283
ok('每局落格前最后一步 ≥230ms（刹停曲线跑满）', rounds.length > 0 && rounds.every((x) => x.g1 >= 230), rounds.map((x) => x.g1.toFixed(0)).join('/'))
ok('每局落格前倒数第二步 ≥180ms', rounds.length > 0 && rounds.every((x) => x.g2 >= 180), rounds.map((x) => x.g2.toFixed(0)).join('/'))

console.log(`\n${fail === 0 ? '全部通过' : '有失败'}：${pass} 过 / ${fail} 败`)
await browser.close()
process.exit(fail ? 1 : 0)
