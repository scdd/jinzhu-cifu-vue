// tests/probe-tiannv.mjs : ?pig=1 走一遍天女散花，确认跑灯灯色不变 + 结算文字为「天女散花」
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const b = await chromium.launch()
let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name, extra) }
  else { fail++; console.log('  ✗', name, extra) }
}

const p = await b.newPage({ viewport: { width: 700, height: 820 } })
p.on('pageerror', (e) => console.log('[pageerror]', e.message))
await p.addInitScript(() => {
  localStorage.setItem('jzcf_v2_credit', '50000')
  localStorage.setItem('jzcf_v2_jp', '8888')
})
await p.goto('http://localhost:5173/?pig=1', { waitUntil: 'networkidle' })
await p.waitForTimeout(900)

// 进入游戏（音频解锁层）
const gate = p.locator('.audio-gate')
if (await gate.count()) { await gate.click(); await p.waitForTimeout(900) }

// 押苹果 + 开转（?pig=1 强制停在 Joker 格）
await p.locator('.bet-zone').nth(7).click()
await p.waitForTimeout(200)
await p.locator('button.start').click()

// 跑灯阶段采样：读所有 .cell-hl.run 的计算样式背景色
const sampleRun = async () => p.evaluate(() => {
  const out = []
  for (const el of document.querySelectorAll('.cell-hl.run')) {
    const cs = getComputedStyle(el)
    out.push(cs.backgroundColor + '|' + cs.boxShadow)
  }
  return out
})

const runColors = new Set()
const t0 = Date.now()
while (Date.now() - t0 < 9000) {
  for (const c of await sampleRun()) runColors.add(c)
  await p.waitForTimeout(60)
}
console.log('跑灯/指针期间出现的底灯样式种类:', runColors.size)
ok('跑灯全程只有一种灯色（未出现品红/青指针）',
  ![...runColors].some((c) => /255,\s*0,\s*210|0,\s*225,\s*255/.test(c)),
  [...runColors].slice(0, 3).join(' ; ').slice(0, 160))

// 等结算横幅出现
let banner = ''
const t1 = Date.now()
while (Date.now() - t1 < 25000) {
  banner = await p.evaluate(() => {
    const el = document.querySelector('.special-banner .sb-name')
    return el ? el.textContent.trim() : ''
  })
  if (banner) break
  await p.waitForTimeout(150)
}
console.log('结算横幅文字:', banner || '(空)')
ok('结算横幅 = 天女散花', banner === '天女散花', banner)
await p.screenshot({ path: 'tests/shot-tiannv-banner.png' })

// 再看结算 toast / 文案里是否还有 Joker 分牌
const bodyText = await p.evaluate(() => document.body.innerText)
ok('页面没有「Joker 分牌」字样', !bodyText.includes('Joker 分牌'))

await b.close()
console.log(`\n${fail === 0 ? '全部通过' : '有失败'}：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
