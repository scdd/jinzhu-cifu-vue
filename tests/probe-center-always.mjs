// tests/probe-center-always.mjs : 验证 ?center=1 / ?prize= 调试开关
import { chromium } from 'file:///C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs'

const b = await chromium.launch()
let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name, extra) }
  else { fail++; console.log('  ✗', name, extra) }
}

async function open(query) {
  const p = await b.newPage({ viewport: { width: 700, height: 800 } })
  p.on('pageerror', (e) => console.log('[pageerror]', e.message))
  await p.addInitScript(() => {
    localStorage.setItem('jzcf_v2_credit', '50000')
    localStorage.setItem('jzcf_v2_jp', '8888')
  })
  await p.goto('http://localhost:5173/' + query, { waitUntil: 'networkidle' })
  await p.waitForTimeout(900)
  return p
}

async function spinOnce(p) {
  for (const k of ['1', '2', '3', '4', '5', '6', '7', '8']) {
    await p.keyboard.press(k)
    await p.waitForTimeout(40)
  }
  await p.waitForTimeout(150)
  await p.keyboard.press(' ')
  return p
}

/* ---- 1. ?center=1：必进中央奖 ---- */
{
  const p = await open('?center=1')
  const badge = await p.textContent('.debug-badge').catch(() => null)
  ok('角标提示调试模式', !!badge && badge.includes('100%'), badge || '(无)')

  let centerCount = 0
  for (let i = 0; i < 3; i++) {
    await spinOnce(p)
    // 进中央奖会点亮一个奖名圈
    const hit = await p.waitForSelector('.circle-hl.on', { timeout: 25000 }).catch(() => null)
    if (hit) centerCount++
    const name = await p.evaluate(() => {
      const el = document.querySelector('.circle-hl.on .circle-name')
      return el ? el.textContent.trim() : ''
    })
    ok(`第 ${i + 1} 局进中央奖`, !!hit, name)
    // 收分收尾
    const btn = await p.waitForSelector('.db-btn.take', { timeout: 30000 }).catch(() => null)
    if (btn) { await btn.click(); await p.waitForTimeout(2500) }
    else await p.waitForTimeout(8000)
  }
  ok('3 局全部命中中央奖', centerCount === 3, `${centerCount}/3`)
  await p.close()
}

/* ---- 2. ?prize=双响炮：固定奖项 ---- */
{
  const p = await open('?prize=双响炮')
  const badge = await p.textContent('.debug-badge').catch(() => null)
  ok('角标显示固定奖项', !!badge && badge.includes('双响炮'), badge || '(无)')
  await spinOnce(p)
  const hit = await p.waitForSelector('.circle-hl.on', { timeout: 25000 }).catch(() => null)
  const name = await p.evaluate(() => {
    const el = document.querySelector('.circle-hl.on .circle-name')
    return el ? el.textContent.trim() : ''
  })
  ok('固定为「双响炮」', name === '双响炮', name || '(无)')
  // 等炮响跑完（双响炮 = 跑灯 70+ 下 + 一炮两响），再核对两响间隔与两个命中格
  let prev = -1
  for (let i = 0; i < 60; i++) {
    const n = await p.evaluate(() => window.__jzcfAudio().ticks().length)
    if (n === prev) break
    prev = n
    await p.waitForTimeout(400)
  }
  const ticks = await p.evaluate(() => window.__jzcfAudio().ticks())
  const cannons = await p.evaluate(() => window.__jzcfAudio().cannons())
  const gap = cannons.length === 2 ? cannons[1] - cannons[0] : -1
  ok('双响炮一炮两响', cannons.length === 2, `${cannons.length} 响，跑灯 ${ticks.length} 下`)
  ok('两响间隔 ≈ 80ms', gap >= 40 && gap <= 260, `${gap}ms`)
  await p.close()
}

/* ---- 3. 不带参数：仍是 22%，角标不出现 ---- */
{
  const p = await open('')
  const badge = await p.$('.debug-badge')
  ok('默认无角标', !badge)
  await p.close()
}

console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`)
await b.close()
process.exit(fail ? 1 : 0)
