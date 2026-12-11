/*
 * 特殊奖演出时间轴单测 —— 只测 src/prizeShow.js（不启浏览器）
 *
 * 判据全部来自 8051 固件例程：
 *   0x302E 组合奖 / 0x4164 通通有奖 / 0x2A14 开火车 / 0x563E 彩金
 * 运行：node tests/prize-show.test.mjs
 */
import {
  buildPrizeShow, maskToCells, posToCell, cellToPos, PRIZE_ROUTES, DISK_BIT_TO_CIRCLE,
} from '../src/prizeShow.js'

let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name, extra) }
  else { fail++; console.log('  ✗', name, extra) }
}
const eq = (name, got, want) => ok(name, got === want, `得到 ${got}，期望 ${want}`)

console.log('\n1. 灯位位序（artwork default.lay 对齐 CELLS）')
eq('led48 位置 pos=0 → CELLS[19]', posToCell(0), 19)
eq('pos=15 → CELLS[4]（特殊格）', posToCell(15), 4)
eq('CELLS[4] → pos=15', cellToPos(4), 15)
eq('pos 与 cell 互逆', posToCell(cellToPos(7)), 7)
eq('中央盘 bit3 → CIRCLES[0]（大满贯图案）', DISK_BIT_TO_CIRCLE[3], 0)
eq('中央盘 bit0 → CIRCLES[3]（大四喜）', DISK_BIT_TO_CIRCLE[0], 3)
eq('中央盘 bit7 → CIRCLES[4]（通通有奖）', DISK_BIT_TO_CIRCLE[7], 4)

console.log('\n2. 九个奖名（含小四喜档）都有演出路径')
const NAMES = ['大三元', '小三元', '大四喜', '小四喜', '天女散花', '双响炮', '大满贯', '通通有奖', '开火车', '彩金']
const shows = {}
for (const n of NAMES) {
  const s = buildPrizeShow(n, 4)
  shows[n] = s
  ok(`${n} 有演出`, !!s, s ? `route=0x${s.route.toString(16)} 帧=${s.frames.length} 时长=${(s.duration / 1000).toFixed(2)}s` : '')
}

console.log('\n3. 组合奖：按目标图案逐轮点名全中（用户规格：大三元=BAR+99+双星，大四喜=BAR+99+星+西瓜）')
// 走位节奏沿用固件 0x302E（每轮 0xA4 系采样 + 0xA0），落点/点名改为图案驱动 —— 见 COMBO_TARGETS 注释
const ROUNDS = { 大四喜: 4, 小四喜: 4, 大三元: 3, 小三元: 3 }
const COMBOS = ['大四喜', '小四喜', '大三元', '小三元']
const SYMS_CELLS = {
  bar: [2, 3, 4], seal: [14, 15], star: [19, 20],
  watermelon: [7, 8], bell: [1, 13, 23], eggplant: [6, 17, 18],
}
const TARGET_SYMS = {
  大四喜: ['bar', 'seal', 'star', 'watermelon'],
  小四喜: ['bar', 'seal', 'star', 'watermelon'],
  大三元: ['bar', 'seal', 'star'],
  小三元: ['watermelon', 'bell', 'eggplant'],
}
for (const n of COMBOS) {
  const s = shows[n]
  const a4 = s.sounds.filter(([, c]) => c >= 0xa4 && c <= 0xa7)
  const a0 = s.sounds.filter(([, c]) => c === 0xa0)
  eq(`${n} 轮数（0xA4..0xA7 次数）`, a4.length, ROUNDS[n])
  eq(`${n} 0xA0 次数 = 轮数`, a0.length, ROUNDS[n])
  // 每轮至少走 24 格（走 steps+24 格，多跑一整圈）
  ok(`${n} 帧数 ≥ 24×轮数`, s.frames.length >= 24 * ROUNDS[n], `${s.frames.length} 帧`)
  // 首帧只有指针 1 亮（指针从停灯位出发，逐轮点名）
  const first = maskToCells(s.frames[0][1])
  eq(`${n} 首帧 = 指针 1 亮`, first.length, 1)
  // 终帧 = 目标图案全部格子常亮（「全中」）
  const wantAll = [...new Set(TARGET_SYMS[n].flatMap((y) => SYMS_CELLS[y]))].sort((x, y) => x - y).join(',')
  const lastLit = maskToCells(s.frames[s.frames.length - 1][1]).sort((x, y) => x - y).join(',')
  eq(`${n} 终帧 = 目标图案全中`, lastLit, wantAll)
  // 每轮都有「闪 3 下」点名帧（灭帧回到已中集合）
  const darks = s.frames.filter((f) => maskToCells(f[1]).length < wantAll.split(',').length).length
  ok(`${n} 含点名闪烁帧`, darks >= ROUNDS[n] * 3, `${darks} 帧`)
  // 轮数越多演出越长
  ok(`${n} 时长与轮数匹配`, s.duration >= ROUNDS[n] * 1000, `${(s.duration / 1000).toFixed(2)}s`)
}

console.log('\n3b. 奖名播报：每个奖各自一条 OKI 采样（0x58F7..0x5967 派发链）')
{
  // 10 条奖名播报，全部经真机听辨确认。
  // 注意：同一条命令在不同 bank 里是不同语音——bank3 的 9C 是小四喜，
  // bank0 的 9C 是大四喜，bank2 的 9C 是「恭喜你中彩金」，bank6 的 85 是双响炮。
  const WANT = {
    大三元: '99', 小三元: '9A', 小四喜: '9C',
    大满贯: 'AA', 通通有奖: 'AB', 开火车: '9B',
    大四喜: 'B0_9C', 彩金: 'B2_9C', 双响炮: 'B6_85',
    天女散花: '9D',
  }
  for (const [n, cmd] of Object.entries(WANT)) {
    const s0 = shows[n].sounds[0]
    eq(`${n} 首音 ${cmd}`, s0[1], cmd)
    eq(`${n} 播报在 0ms`, s0[0], 0)
    eq(`${n} show.announce 与首音一致`, shows[n].announce, cmd)
  }
  // 10 条播报两两不同，杜绝「所有奖播同一句」
  const cmds = Object.values(WANT)
  eq('10 条播报 key 互不重复', new Set(cmds).size, cmds.length)
  // 背景乐 0xB4（7.75s）必须同时起来
  for (const n of NAMES) {
    ok(`${n} 带 0xB4 背景乐`, shows[n].sounds.some(([, c]) => c === 0xb4))
  }
  // 0xA4..0xA7 是一场演出内固定的同一条，不是逐轮递增
  for (const n of COMBOS) {
    const j = shows[n].sounds.filter(([, c]) => c >= 0xa4 && c <= 0xa7)
    ok(`${n} 每轮 jingle 相同`, new Set(j.map((x) => x[1])).size === 1,
      j.map((x) => '0x' + x[1].toString(16).toUpperCase()).join(' '))
  }
  const rots = new Set(COMBOS
    .map((n) => shows[n].sounds.find(([, c]) => c >= 0xa4 && c <= 0xa7)[1]))
  eq('组合奖的 jingle 按 56h&3 轮换', rots.size, 3)
}

console.log('\n3b2. 天女散花 0x1537：原处滴滴 + 1~2 个指针跑动（灯色不变），绝不铺满全盘')
{
  const s = shows['天女散花']
  eq('路径 = 0x1537（不是 0x302E 组合奖）', s.route, 0x1537)
  eq('首音 9D', s.sounds[0][1], '9D')
  eq('首音在 0ms', s.sounds[0][0], 0)

  // 指针数 1~2；两个时方向必定相反，落点互不重复且不回到起点
  const forks = s.forks || []
  ok('分出 1~2 个指针', forks.length >= 1 && forks.length <= 2, `${forks.length} 个`)
  if (forks.length === 2) {
    ok('两个指针方向相反', forks[0].dir === -forks[1].dir, `dir ${forks[0].dir} / ${forks[1].dir}`)
  }
  const landSet = new Set(forks.map((f) => f.pos))
  eq('落点互不重复', landSet.size, forks.length)
  const startPos = (s.frames.find((f) => f[3] && f[3].length) || [0, 0, 0, []])[3][0]?.pos
  ok('落点不在起点（不回到 Joker）', forks.every((f) => f.pos !== startPos), `起点 ${startPos}`)

  // 灯效：任何帧最多 2 格亮，绝不全红
  const maxLit = Math.max(...s.frames.map((f) => maskToCells(f[1]).length))
  ok('任何帧最多 2 格亮（不全红）', maxLit <= 2 && maxLit >= 1, `峰值 ${maxLit} 格`)

  // 必须有「原地滴滴滴」：起始格多次亮起
  const startOn = s.frames.filter((f) => maskToCells(f[1]).includes(4)).length
  ok('起始格原地滴滴滴（多次亮起）', startOn >= 4, `${startOn} 帧亮起始格`)

  // 指针不带彩色标识：跑灯全程只有外圈那一串红灯，颜色不变
  const colors = new Set()
  for (const f of s.frames) for (const p of f[3] || []) colors.add(p.color)
  eq('指针不带彩色标识（灯色不变）', colors.size, 1)
  eq('指针颜色为空', [...colors][0], undefined)
  ok('指针数据只含格位', [...s.frames].every((f) => (f[3] || []).every((p) => Object.keys(p).join() === 'pos')))

  // 收尾：指针停在各自落点常亮
  const lastLit = maskToCells(s.frames[s.frames.length - 1][1])
  eq('收尾常亮 = 指针落点数', lastLit.length, forks.length)

  // 中奖位置要排除「自身」：本机天女散花由金猪格触发，落点绝不能再是金猪格
  // （CELLS[9] / CELLS[21]，面板左右各一只，没有赔率，停上去无奖可结）
  const JOKER_POS = [cellToPos(9), cellToPos(21)]
  ok('（起始=特殊格）落点不落在金猪格', forks.every((f) => !JOKER_POS.includes(f.pos)),
    forks.map((f) => `pos${f.pos}`).join(' '))
  for (const sc of [9, 21]) {
    const t = buildPrizeShow('天女散花', sc)
    const sp = cellToPos(sc)
    ok(`起始=CELLS[${sc}]：落点排除自身`, t.lands.every((p) => p !== sp), `lands ${t.lands.join(',')}`)
    ok(`起始=CELLS[${sc}]：落点排除两只金猪`, t.lands.every((p) => !JOKER_POS.includes(p)),
      `lands ${t.lands.join(',')}`)
    const endCells = maskToCells(t.frames[t.frames.length - 1][1])
    ok(`起始=CELLS[${sc}]：收尾亮的格里没有自身`, endCells.every((c) => c !== sc),
      `收尾 ${endCells.join(',')}`)
  }
}

console.log('\n3c. 双响炮 0x59C4：两炮点跑半圈 → 红带吞环 → 收带全灭 → 只点亮两格')
{
  const s = shows['双响炮']
  eq('路径 = 0x59C4', s.route, 0x59c4)
  eq('首音 B6_85（bank6 的 0x85，真机听辨）', s.sounds[0][1], 'B6_85')
  eq('首音在 0ms', s.sounds[0][0], 0)
  eq('两格中奖 = 落格 CELLS[4] 与正对面 CELLS[16]', s.hit.join(','), '4,16')

  // 灯缓冲 bit=0 = 亮（0x0B8D CPL 输出 + 0x1BE9 ANL 点亮/ORL 熄灭 + 采集 c02 三灯拖尾），
  // buildCannon 渲染取补集：开场只有 pos1/pos13 两格亮（posToCell(1)=18、posToCell(13)=6）
  const counts = s.frames.map((f) => maskToCells(f[1]).length)
  eq('开场只有 2 格亮（两个炮点）', counts[0], 2)
  const lit0 = maskToCells(s.frames[0][1])
  eq('开场亮的两格 = CELLS[6] / CELLS[18]（pos13 / pos1）', lit0.join(','), '6,18')
  eq('段1 的 12 步恒为 2 亮（两炮点绕环跑）',
    counts.slice(0, 13).every((c) => c === 2), true)
  eq('段2 最高炸到 22 亮（红带几乎吞掉整环，仍差 2 格，绝不是 24 全红）',
    Math.max(...counts), 22)
  ok('亮灯数先升后降（炮点→炸开→收带）',
    counts[14] > counts[0] && counts[counts.length - 2] < 22,
    `${counts[0]} → ${Math.max(...counts)} → ${counts[counts.length - 2]}`)
  // 收尾：0x5B7F 全灭定格 160ms → XRL 点亮落格（播 0x84）→ 100ms → XRL 点亮对面（再播 0x84）
  const lastLit = maskToCells(s.frames[s.frames.length - 1][1])
  eq('终帧恰好落格 + 对面两格亮，其余全灭（不是全红）', lastLit.join(','), '4,16')
  eq('全灭帧存在（红带收干净后先灭再点亮两格）', counts.includes(0), true)
  ok('时长 ≈ 1.5s', s.duration > 1200 && s.duration < 1800, `${(s.duration / 1000).toFixed(2)}s`)
  // 段1 每步炮点只挪一格（覆盖式移位，不是扩张）
  eq('段1 第 1 步仍 2 亮', counts[1], 2)
  eq('段2 第 1 步开始扩张', counts[14], 4)
}

console.log('\n4. 通通有奖 0x4164：首音 0xAB')
{
  const s = shows['通通有奖']
  eq('首个采样命令', s.sounds[0][1], 'AB')
  eq('首个采样在 0ms', s.sounds[0][0], 0)
  eq('只发 0xAB + 0xB4 两条（走车段只切 AY 曲目）', s.sounds.length, 2)
  ok('时长 ≥ 18s（8 组 × 50+200 tick）', s.duration >= 18000, `${(s.duration / 1000).toFixed(1)}s`)
}

console.log('\n5. 彩金 0x563E：0x88 → 16 轮明暗 → 0x8B → 0x89×5')
{
  const s = shows['彩金']
  eq('首音为 B2_9C「恭喜你中彩金」', s.sounds[0][1], 'B2_9C')
  eq('第二音为 0xB4 背景乐', s.sounds[1][1], 0xb4)
  ok('含 0x88 开场', s.sounds.some(([, c]) => c === 0x88))
  const a8b = s.sounds.filter(([, c]) => c === 0x8b).length
  const a89 = s.sounds.filter(([, c]) => c === 0x89).length
  eq('0x8B 次数', a8b, 1)
  eq('0x89 次数', a89, 5)
  const full = s.frames.filter((f) => maskToCells(f[1]).length === 24).length
  eq('全亮帧数（16 轮）', full, 16)
  const dark = s.frames.filter((f) => maskToCells(f[1]).length === 0).length
  ok('全灭帧数 ≥ 16', dark >= 16, `${dark} 帧`)
}

console.log('\n6. 开火车 0x3D8F：7 格灯带推进')
{
  const s = shows['开火车']
  eq('只发 0x9B 播报 + 0xB4 背景乐', s.sounds.length, 2)
  eq('开火车播报 = 9B（真机听辨确认）', s.sounds[0][1], '9B')
  eq('走 0x3D8F 独立例程', PRIZE_ROUTES['开火车'].path, 0x3d8f)
  // 主干每一帧都必须是「7 格连续亮」的灯带
  const lens = s.frames.map((f) => maskToCells(f[1]).length)
  const band = lens.filter((n) => n === 7).length
  ok('绝大多数帧为 7 格灯带', band >= 40, `${band} / ${lens.length}`)
  // 灯带确实在走：相邻帧的灯位集合必须发生位移
  let moved = 0
  for (let i = 1; i < s.frames.length; i++) {
    if (s.frames[i][1] !== s.frames[i - 1][1]) moved++
  }
  ok('灯带逐帧位移', moved >= 40, `${moved} 次变化`)
  ok('收尾全灭', s.frames[s.frames.length - 1][1] === 0)
  ok('时长 ≥ 8s', s.duration >= 8000, `${(s.duration / 1000).toFixed(1)}s`)
}

console.log('\n6b. 大满贯 0x2A14：全盘取反 + 收尾三态')
{
  const s = shows['大满贯']
  eq('大满贯播报 = AA（真机听辨确认）', s.sounds[0][1], 'AA')
  eq('走 0x2A14', PRIZE_ROUTES['大满贯'].path, 0x2a14)
  let flip = 0
  for (let i = 1; i < s.frames.length; i++) {
    if (((s.frames[i][1] ^ s.frames[i - 1][1]) >>> 0) === 0xffffff) flip++
  }
  ok('相邻帧互为全盘取反', flip >= 30, `${flip} 次翻转`)
  ok('收尾全灭', s.frames[s.frames.length - 1][1] === 0)
  ok('时长 ≥ 8s', s.duration >= 8000, `${(s.duration / 1000).toFixed(1)}s`)
}

console.log('\n7. 各奖项的演出互不相同')
const sig = (n) => JSON.stringify(shows[n].frames.map((f) => f[1]))
const uniq = new Set(NAMES.map(sig))
// 大四喜与小四喜是同一档 4 轮组合奖（9C 在 bank0/bank3 的两个播报名），时间轴相同，
// 所以 10 个奖名只有 9 条互不相同的时间轴。
ok('时间轴互不相同（大四喜/小四喜同轴）', uniq.size === NAMES.length - 1, `${uniq.size}/${NAMES.length} 种`)
const routes = new Set(NAMES.map((n) => PRIZE_ROUTES[n].path))
// 0x302E 组合奖 / 0x1537 天女散花 / 0x59C4 双响炮 / 0x2A14 大满贯 /
// 0x4164 通通有奖 / 0x3D8F 开火车 / 0x563E 彩金 = 7 条独立 ROM 路径
ok('覆盖 7 条 ROM 路径', routes.size === 7, [...routes].map((r) => '0x' + r.toString(16)).join(' '))

console.log('\n8. 时间轴单调递增、掩码在 24 位内')
for (const n of NAMES) {
  const s = shows[n]
  let mono = true
  for (let i = 1; i < s.frames.length; i++) if (s.frames[i][0] < s.frames[i - 1][0]) mono = false
  ok(`${n} 帧时间单调`, mono)
  ok(`${n} 掩码合法`, s.frames.every((f) => (f[1] >>> 0) === f[1] && f[1] >= 0 && f[1] < 0x1000000))
  ok(`${n} 采样时间在时长内`, s.sounds.every(([t]) => t <= s.duration))
}

console.log('\n──────────────────────────────────────────────────────────')
console.log(`全部通过：${pass} 项断言` + (fail ? `，失败 ${fail} 项` : ''))
process.exit(fail ? 1 : 0)
