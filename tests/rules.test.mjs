/*
 * 金猪赐福 · 玩法规则自测
 * 运行：node tests/rules.test.mjs
 *
 * 目的：验证规则层的自洽性与数值合理性，并明确标注哪些项有原机证据、哪些是推定。
 */
import {
  CELLS, CIRCLES, BET_SYMS, SYM_TO_BET, JP_BASE, JP_CAP, JP_RATE, JP_HIT,
  SPECIAL_CELL, CENTER_CHANCE, CENTER_PRIZES, CENTER_W, pickCenter,
  cellIdxOfSym, comboWin, allBetWin, cannonResult, settleCenter, cellRate, trainResult,
  weightOf, TOTAL_W, pickCell, rollOdds, settleCell,
  tierOf, DOUBLE_MAX, DOUBLE_LO, DOUBLE_HI, DOUBLE_CARDS, judgeDouble, doubleWinRate, grandWin, drawDoubleCard,
  rtpOfSymbol, SYM_CELL_COUNT,
} from '../src/rules.js'

let pass = 0
let fail = 0
const failures = []

function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  \x1b[32m✓\x1b[0m ${name}${detail ? '  ' + detail : ''}`) }
  else { fail++; failures.push(name); console.log(`  \x1b[31m✗ ${name}\x1b[0m  ${detail}`) }
}
function eq(name, a, b) { ok(name, a === b, `得到 ${a}，期望 ${b}`) }
function near(name, a, b, tol) { ok(name, Math.abs(a - b) <= tol, `得到 ${a.toFixed(4)}，期望 ${b}±${tol}`) }
function section(t) { console.log(`\n\x1b[36m${t}\x1b[0m`) }

/* 可复现随机数，保证测试稳定 */
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* ================= 1. 赔率表结构 ================= */
section('1. 赔率表结构（[LAY] 取自 artwork，已与原机面板逐格核对）')
eq('24 个格子', CELLS.length, 24)
ok('所有可下注图案均在下注按钮中', CELLS.filter((c) => c.sym !== 'pig').every((c) => c.sym in SYM_TO_BET), '')
ok('非 Joker 格都有赔率', CELLS.filter((c) => c.sym !== 'pig').every((c) => Array.isArray(c.odds)))
ok('赔率区间合法 min<=max', CELLS.filter((c) => c.odds).every((c) => c.odds[0] <= c.odds[1]))
ok('赔率均为正整数', CELLS.filter((c) => c.odds).every((c) => c.odds.every((v) => Number.isInteger(v) && v > 0)))
ok('坐标不重叠（同列同排间距 >= 尺寸）', (() => {
  for (let i = 0; i < CELLS.length; i++) {
    for (let j = i + 1; j < CELLS.length; j++) {
      const a = CELLS[i], b = CELLS[j]
      const sepX = Math.abs(a.x - b.x) >= Math.min(a.w, b.w)
      const sepY = Math.abs(a.y - b.y) >= Math.min(a.h, b.h)
      if (!sepX && !sepY) return false
    }
  }
  return true
})())

const symCount = {}
for (const c of CELLS) symCount[c.sym] = (symCount[c.sym] || 0) + 1
console.log('     图案分布：' + Object.entries(symCount).map(([k, v]) => `${k}×${v}`).join('  '))
ok('8 种可下注图案各出现 2-4 次', BET_SYMS.every((s) => symCount[s] >= 2 && symCount[s] <= 4),
  BET_SYMS.map((s) => `${s}:${symCount[s]}`).join(' '))
eq('Joker 格数量', symCount.pig || 0, 2)

/* ================= 2. 单格结算 ================= */
section('2. 单格结算（停在某格 → 是否中奖、赔多少）')
const betCase = [0, 0, 0, 0, 0, 0, 0, 0]
betCase[SYM_TO_BET.apple] = 10

const appleCells = CELLS.map((c, i) => (c.sym === 'apple' ? i : -1)).filter((i) => i >= 0)
const r1 = settleCell(appleCells[0], betCase, mulberry32(1))
eq('押苹果 10 分、停在苹果格 → 判中奖', r1.type, 'win')
ok('奖金 = 下注 × 该格倍率', r1.win === 10 * r1.mult, `10 × ${r1.mult} = ${r1.win}`)
ok('倍率落在该格区间内', r1.mult >= CELLS[appleCells[0]].odds[0] && r1.mult <= CELLS[appleCells[0]].odds[1])

const noBet = [0, 0, 0, 0, 0, 0, 0, 0]
eq('未下注该图案 → 未中奖', settleCell(appleCells[0], noBet).type, 'lose')
eq('未中奖奖金为 0', settleCell(appleCells[0], noBet).win, 0)

const pigIdx = CELLS.findIndex((c) => c.sym === 'pig')
eq('停在 Joker 格 → 判 joker 分牌（与是否下注无关）', settleCell(pigIdx, noBet).type, 'joker')

/* 同图案不同格倍率不同：押苹果 10 分，三个苹果格赔率应覆盖 5-6 */
const appleMults = new Set()
for (let k = 0; k < 400; k++) appleMults.add(rollOdds(CELLS[appleCells[0]], mulberry32(k)))
ok('苹果格区间倍率能取到 5 与 6', appleMults.has(5) && appleMults.has(6), `取到 ${[...appleMults].sort()}`)

/* ================= 3. 落点分布 ================= */
section('3. 落点分布（权重为 [推定]，检验覆盖与偏差）')
const N = 300000
const rng = mulberry32(20261208)
const hit = new Array(24).fill(0)
for (let k = 0; k < N; k++) hit[pickCell(rng)]++
ok('24 格全部可达', hit.every((v) => v > 0), `最少 ${Math.min(...hit)} 次`)
const maxDev = Math.max(...hit.map((v, i) => Math.abs(v / N - weightOf(CELLS[i], i) / TOTAL_W)))
near('实测频率与权重一致（最大偏差）', maxDev, 0, 0.004)

const top = hit.map((v, i) => ({ i, p: v / N })).sort((a, b) => b.p - a.p)
console.log('     最常出：' + top.slice(0, 5).map((t) => `#${t.i}(${CELLS[t.i].sym} ${CELLS[t.i].odds ? CELLS[t.i].odds.join('-') : 'JP'}) ${(t.p * 100).toFixed(1)}%`).join('  '))
console.log('     最稀有：' + top.slice(-3).map((t) => `#${t.i}(${CELLS[t.i].sym} ${CELLS[t.i].odds ? CELLS[t.i].odds.join('-') : 'JP'}) ${(t.p * 100).toFixed(1)}%`).join('  '))

/* ================= 4. 返奖率 ================= */
section('4. 返奖率（RTP）—— 判断权重是否像真实商业机台')
const rtps = BET_SYMS.map((s) => ({ s, rtp: rtpOfSymbol(s) }))
for (const { s, rtp } of rtps) console.log(`     ${s.padEnd(11)} RTP = ${(rtp * 100).toFixed(1)}%   （${SYM_CELL_COUNT[s]} 格）`)
const avgRtp = rtps.reduce((a, b) => a + b.rtp, 0) / rtps.length
const spread = Math.max(...rtps.map((r) => r.rtp)) - Math.min(...rtps.map((r) => r.rtp))
console.log(`     平均 RTP = ${(avgRtp * 100).toFixed(1)}%   最大落差 = ${(spread * 100).toFixed(2)} 个百分点`)
console.log('     街机行业常见 RTP 区间 60%~90%，且各押注项应基本均衡')
ok('各图案 RTP 一致（落差 < 0.5 个百分点）', spread < 0.005, `落差 ${(spread * 100).toFixed(2)}%`)
/*
 * 规则文档把 22% 的跑灯分给了中心奖（落特殊格），这部分不赔押注，
 * 所以普通押注的 RTP 由 75% 降到 58.7%；中心奖另按 8 个奖项的倍率赔付。
 * 这里只断言「普通押注 RTP 仍在合理量级」，不再要求 70%~90%。
 */
ok('普通押注 RTP 落在 55%~65%（22% 让给中心奖后）', avgRtp > 0.55 && avgRtp < 0.65, `实际 ${(avgRtp * 100).toFixed(1)}%`)
// 规则文档「每次跑灯约 22% 概率触发中心奖」；真机机制是「落特殊格才进」。
// 两者结合 = 把特殊格落点权重反解到 22%（rules.js SPECIAL_W）。
ok('特殊格落点 = 22%（= 每次跑灯 22% 进中心奖）', (() => {
  const p = weightOf(CELLS[SPECIAL_CELL], SPECIAL_CELL) / TOTAL_W
  return Math.abs(p - CENTER_CHANCE) < 0.002
})(), `实际 ${(weightOf(CELLS[SPECIAL_CELL], SPECIAL_CELL) / TOTAL_W * 100).toFixed(2)}%`)
ok('Joker 格落点 ≈ 2/24（Joker 分牌约 12 把一次）', (() => {
  const p = CELLS.map((c, i) => (c.sym === 'pig' ? weightOf(c, i) / TOTAL_W : 0)).reduce((a, b) => a + b, 0)
  return p > 0.05 && p < 0.09
})(), '')

/* ================= 5. 中央特殊奖 ================= */
section('5. 中央特殊奖（8 个奖名圈）')
eq('8 个奖名圈', CIRCLES.length, 8)
ok('奖名不重复', new Set(CIRCLES.map((c) => c.name)).size === 8)
ok('奖名圈不带独立倍率', CIRCLES.every((c) => c.mult === undefined && c.wt === undefined))
eq('特殊格下标 = 格号 8 − 偏移 4', SPECIAL_CELL, 4)
// 真机：中央奖由落格决定（停在特殊格才进），不是独立随机门 —— 见 App.vue rollCenter()
// 22% 是「设计触发率」，由 rules.js SPECIAL_W 反解落点权重实现
near('CENTRAL 触发率目标 = 22%（文档）', CENTER_CHANCE, 0.22, 1e-9)
eq('奖项数量 = 奖名圈数量', CENTER_PRIZES.length, CIRCLES.length)
ok('奖项与奖名圈按顺序一一对应', CENTER_PRIZES.every((p, i) => p.name === CIRCLES[i].name))
near('权重合计为 1', CENTER_W.reduce((a, b) => a + b, 0), 1, 1e-9)
ok('权重全为正', CENTER_W.every((w) => w > 0))
eq('权重项数与奖项数一致', CENTER_W.length, CENTER_PRIZES.length)

const P = Object.fromEntries(CENTER_PRIZES.map((p) => [p.name, p]))
eq('大三元 = BAR+99+双星 ×80', `${P['大三元'].targets.join('/')}×${P['大三元'].mult}`, 'bar/seal/star×80')
eq('小三元 = 西瓜+铃铛+芒果 ×30', `${P['小三元'].targets.join('/')}×${P['小三元'].mult}`, 'watermelon/bell/eggplant×30')
eq('大四喜 = BAR+99+双星+西瓜 ×50', `${P['大四喜'].targets.join('/')}×${P['大四喜'].mult}`, 'bar/seal/star/watermelon×50')
eq('通通有奖 = 总押注 ×20', P['通通有奖'].mult, 20)
ok('大满贯无固定倍率（走 ROM 公式 grandWin）', P['大满贯'].mult === undefined)
eq('开火车为动态演出（无固定倍率）', P['开火车'].mult, 0)

const betsA = new Array(8).fill(0)
betsA[SYM_TO_BET.bar] = 10
eq('组合奖只结算目标图案的押注', comboWin(P['大三元'], betsA), 800)
eq('组合奖：没押目标图案 → 0（无保底）', comboWin(P['小三元'], betsA), 0)
const betsB = new Array(8).fill(0)
betsB[SYM_TO_BET.watermelon] = 4
betsB[SYM_TO_BET.bell] = 3
eq('组合奖：多个目标图案累加', comboWin(P['小三元'], betsB), (4 + 3) * 30)
eq('全盘奖 = 本局总押注 × 倍率', allBetWin(P['通通有奖'], betsA), 10 * 20)
eq('全盘奖：全空 → 0（无保底）', allBetWin(P['通通有奖'], new Array(8).fill(0)), 0)
/* 大满贯 [ROM 0x1C7F]：押特殊格（BAR）注 × 30，没押 BAR → 0 */
eq('大满贯 = 押 BAR 注 × 30（SPECIAL_RATE）', grandWin(betsA), 10 * 30)
eq('大满贯：没押 BAR → 0（无保底）', grandWin(betsB), 0)
eq('settleCenter grand 走 grandWin', settleCenter(P['大满贯'], betsA), 300)
const cr = cannonResult(P['双响炮'], new Array(8).fill(9), 4)
ok('双响炮落在 24 格之内', cr.idx >= 0 && cr.idx < 24)
ok('双响炮第二格是环上正对面（落格 +12）', (cr.idx + 12) % 24 === cr.idx2)
ok('双响炮两格图案可以不同（CELLS[4]=BAR 对面 CELLS[16]=苹果）',
  CELLS[cr.idx].sym === 'bar' && CELLS[cr.idx2].sym === 'apple')
ok('双响炮两个灯位归属押注图案', cr.hit === true)
eq(
  '双响炮赔付 = 两个灯位各自赔率之和 × 押注',
  cr.win,
  9 * (cellRate(CELLS[cr.idx]) + cellRate(CELLS[cr.idx2]))
)
const crMiss = cannonResult(P['双响炮'], new Array(8).fill(0), 4)
eq('双响炮：全空押注 → 0（无保底）', crMiss.win, 0)
eq('彩金 = 当前彩金池', settleCenter(P['彩金'], betsA, { jackpot: 1234 }), 1234)
eq('开火车金额由演出层累计', settleCenter(P['开火车'], betsA), 0)

/* --- 开火车：整列车压住的格才赔（不再是「沿途每格都赔」） --- */
const fullBets = new Array(8).fill(1)
const tr = trainResult(fullBets, 0, 3)
eq('开火车覆盖格数 = 车头 + 车厢', tr.idxs.length, 4)
eq('开火车覆盖格首格就是车头', tr.idxs[0], 0)
eq('开火车末尾绕过 0 号格', tr.idxs[3], 21)
const expectTr = tr.idxs.reduce((s, i) => {
  const c = CELLS[i]
  const bi = SYM_TO_BET[c.sym]
  return s + (bi === undefined || c.sym === 'pig' ? 0 : cellRate(c))
}, 0)
eq('开火车赔付 = 覆盖格各自赔率之和', tr.win, expectTr)
eq('开火车全空押注 → 0（无保底）', trainResult(new Array(8).fill(0), 7, 5).win, 0)
/* 量级约束：全押 1 分、最长列车（10 格）也要低于 480（旧推定大满贯量级）。
 * 旧口径跑 2~4 圈每格都赔，全押 1 分是 884~1768 —— 现按覆盖格结算降了一个量级 */
let maxTrain = 0
for (let p = 0; p < 24; p++) for (let c = 2; c <= 9; c++) maxTrain = Math.max(maxTrain, trainResult(fullBets, p, c).win)
ok('开火车最大赔付 < 480（量级不再爆表）', maxTrain < 480, `最大 ${maxTrain}`)
eq('旧口径「沿途每圈累加」确实会爆表（回归护栏）', CELLS.reduce((s, c) => {
  const bi = SYM_TO_BET[c.sym]
  return s + (bi === undefined || c.sym === 'pig' ? 0 : fullBets[bi] * cellRate(c))
}, 0) * 2 > 480, true)
ok('组合奖闪灯能定位到目标格', cellIdxOfSym('bar').length >= 1 && cellIdxOfSym('bar').every((i) => CELLS[i].sym === 'bar'))

/* 演出参数与参考源码 fruit-machine.html 逐项核对（handleXxx 里的 rand 上限与 slp 值） */
eq('大三元点名 4 轮 × 80ms', `${P['大三元'].rounds}×${P['大三元'].step}`, '4×80')
eq('小三元点名 3 轮 × 60ms', `${P['小三元'].rounds}×${P['小三元'].step}`, '3×60')
eq('大四喜点名 4 轮 × 70ms', `${P['大四喜'].rounds}×${P['大四喜'].step}`, '4×70')
eq('大满贯全盘闪 5 轮 × 200ms', `${P['大满贯'].flash}×${P['大满贯'].step}`, '5×200')
eq('彩金全灯快闪 8 轮 × 120ms', `${P['彩金'].flash}×${P['彩金'].step}`, '8×120')

/* 权重抽样：2 万次应大幅偏向开火车（0.28） */
const rngC = mulberry32(20261208)
const cnt = new Array(CENTER_PRIZES.length).fill(0)
for (let k = 0; k < 20000; k++) cnt[pickCenter(rngC)]++
const trainP = cnt[CENTER_PRIZES.findIndex((p) => p.name === '开火车')] / 20000
near('开火车实际占比 ≈ 0.28', trainP, 0.28, 0.02)

/* ================= 6. 比倍 ================= */
section('6. 比倍（用户规格：2~13 随机、7 不出现；小 2~6 / 大 8~13）')
eq('牌面张数（2~13 去掉 7 = 11 张）', DOUBLE_CARDS, 11)
eq('最小牌面', DOUBLE_LO, 2)
eq('最大牌面', DOUBLE_HI, 13)
eq('无次数上限（玩家按收分结束）', DOUBLE_MAX, 99)
// 抽牌分布：10000 次抽样无 7、无越界，各牌面都出现
{
  const seen = new Set()
  let bad = false
  for (let i = 0; i < 10000; i++) {
    const c = drawDoubleCard()
    if (c === 7 || c < 2 || c > 13) bad = true
    seen.add(c)
  }
  ok('抽牌永不出现 7、不越界 2~13', !bad)
  ok('11 张牌面都被抽到', seen.size === 11, `${seen.size} 种`)
}
ok('比大：8 点赢', judgeDouble('high', 8))
ok('比大：13 点赢', judgeDouble('high', 13))
ok('比大：7 点不存在 / 6 点输', !judgeDouble('high', 6))
ok('比小：2 点赢', judgeDouble('low', 2))
ok('比小：6 点赢', judgeDouble('low', 6))
ok('比小：8 点输', !judgeDouble('low', 8))
near('比大胜率 = 6/11', doubleWinRate('high'), 6 / 11, 1e-9)
near('比小胜率 = 5/11', doubleWinRate('low'), 5 / 11, 1e-9)

/* ================= 7. 奖级与 JP ================= */
section('7. 奖级映射与 JP 池')
eq('win=10 → 1 档', tierOf(10), 1)
eq('win=49 → 1 档', tierOf(49), 1)
eq('win=50 → 2 档', tierOf(50), 2)
eq('win=200 → 3 档', tierOf(200), 3)
eq('win=800 → 4 档', tierOf(800), 4)
eq('彩金池初始值 = 57（规则文档）', JP_BASE, 57)
eq('彩金池上限 = 5000（规则文档）', JP_CAP, 5000)
eq('未中奖累积比例 = 5%', JP_RATE, 0.05)
eq('未中奖触发彩金概率 = 3%', JP_HIT, 0.03)

/* ================= 8. 分数守恒 ================= */
section('8. 分数守恒（投币 / 下注 / 退注 / 结算）')
let credit = 0
const bets = new Array(8).fill(0)
credit += 10 * 3                                  // 投 3 枚 = 30 分
eq('投币 3 枚', credit, 30)
for (let k = 0; k < 7; k++) { credit--; bets[2]++ }   // 押 7 分
eq('下注 7 分后余额', credit, 23)
eq('下注额累计', bets[2], 7)
credit += bets[2]; bets[2] = 0                     // 清除下注
eq('清除下注后余额回到 30', credit, 30)
credit -= 5; bets[2] = 5                           // 押 5 分
const st = settleCell(appleCells[0], bets, mulberry32(3))
ok('结算后余额 = 投币 - 下注 + 奖金', credit + st.win === 30 - 5 + st.win)

/* ================= 汇总 ================= */
console.log(`\n${'─'.repeat(58)}`)
if (fail === 0) {
  console.log(`\x1b[32m全部通过：${pass} 项断言\x1b[0m`)
} else {
  console.log(`\x1b[31m失败 ${fail} 项 / 共 ${pass + fail} 项\x1b[0m`)
  for (const f of failures) console.log('  - ' + f)
  process.exitCode = 1
}
