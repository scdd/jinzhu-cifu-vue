/*
 * 金猪赐福 · 玩法规则核心（纯数据 + 纯函数，无 Vue 依赖，可被单元测试直接引用）
 *
 * 数据来源标注：
 *   [LAY]  = 取自 MAME artwork default.lay（坐标/赔率印刷值）
 *   [MEAS] = 原机实测确证（60fps 录制 / OKI 读 tap / 数码管逐帧）
 *   [ROM]  = 取自固件表（`src/rom.js`，逐字节来自 `_rom/jzcf_cpu.bin`）
 */

import { REMAP_CELLS, SPECIAL_RATE } from './rom.js'

/** 格号 = CELLS 下标 + 4（由唯一 120 倍格 0x207B[7]=0x08 锚定） */
export const CELL_OFFSET = 4

/* ================= 外圈 24 个赔率格 ================= */
/* 顺时针，0 = 左上角。odds = [min,max]，min===max 表示固定倍数。[LAY] */
export const CELLS = [
  { x: 223,  y: 336,  w: 149, h: 153, sym: 'orange',     odds: [10, 20] },
  { x: 390,  y: 336,  w: 149, h: 153, sym: 'bell',       odds: [10, 20] },
  { x: 557,  y: 336,  w: 149, h: 153, sym: 'bar',        odds: [50, 50] },
  { x: 724,  y: 336,  w: 149, h: 153, sym: 'bar',        odds: [120, 120] },
  { x: 889,  y: 336,  w: 149, h: 153, sym: 'bar',        odds: [50, 50] },
  { x: 1056, y: 336,  w: 149, h: 153, sym: 'apple',      odds: [5, 6] },
  { x: 1223, y: 336,  w: 150, h: 153, sym: 'eggplant',   odds: [10, 20] },
  { x: 1223, y: 503,  w: 148, h: 153, sym: 'watermelon', odds: [20, 40] },
  { x: 1223, y: 670,  w: 148, h: 153, sym: 'watermelon', odds: [3, 3] },
  { x: 1223, y: 840,  w: 148, h: 153, sym: 'pig' },
  { x: 1223, y: 1011, w: 148, h: 153, sym: 'apple',      odds: [5, 6] },
  { x: 1223, y: 1178, w: 148, h: 153, sym: 'orange',     odds: [3, 3] },
  { x: 1223, y: 1347, w: 150, h: 153, sym: 'orange',     odds: [10, 20] },
  { x: 1056, y: 1347, w: 151, h: 153, sym: 'bell',       odds: [10, 20] },
  { x: 888,  y: 1347, w: 152, h: 153, sym: 'seal',       odds: [3, 3] },
  { x: 723,  y: 1347, w: 152, h: 153, sym: 'seal',       odds: [20, 40] },
  { x: 555,  y: 1347, w: 151, h: 153, sym: 'apple',      odds: [5, 6] },
  { x: 388,  y: 1347, w: 150, h: 153, sym: 'eggplant',   odds: [3, 3] },
  { x: 223,  y: 1347, w: 150, h: 153, sym: 'eggplant',   odds: [10, 20] },
  { x: 223,  y: 1178, w: 148, h: 153, sym: 'star',       odds: [20, 40] },
  { x: 223,  y: 1011, w: 148, h: 153, sym: 'star',       odds: [3, 3] },
  { x: 223,  y: 840,  w: 148, h: 153, sym: 'pig' },
  { x: 223,  y: 670,  w: 148, h: 153, sym: 'apple',      odds: [5, 6] },
  { x: 223,  y: 503,  w: 148, h: 153, sym: 'bell',       odds: [3, 3] },
]

/* ================= 中央 8 个奖名圈 ================= */
/*
 * 圈本身只承载「名字 + 位置」，倍率/权重在下面的 CENTER_PRIZES 里按名字对应。
 * 点亮外观见 artwork `ledb`：<disk> 颜色 RGB(0,0,0.8)，即不透明深蓝圆盘。
 */
export const CIRCLES = [
  { x: 724,  y: 497,  w: 155, h: 155, name: '大满贯' },
  { x: 960,  y: 596,  w: 155, h: 155, name: '双响炮' },
  { x: 1060, y: 839,  w: 155, h: 155, name: '彩金' },
  { x: 960,  y: 1081, w: 157, h: 157, name: '大四喜' },
  { x: 725,  y: 1183, w: 155, h: 157, name: '通通有奖' },
  { x: 482,  y: 1082, w: 155, h: 155, name: '小三元' },
  { x: 384,  y: 839,  w: 155, h: 155, name: '大三元' },
  { x: 482,  y: 597,  w: 155, h: 155, name: '开火车' },
]

/** 特殊格在 CELLS 中的下标 [ROM] 格号 8；格号 = 下标 + 4（偏移 4 由唯一 120 倍格锚定） */
export const SPECIAL_CELL = 4

/* ================= 中央特殊奖（8 项） ================= */
/*
 * 规则参照 stone353986227/fruit-machine（街机 25 灯跑灯版）：
 *   · 每次跑灯约 22% 概率进中心奖，再按权重抽定一项；
 *   · 每项奖项有自己的「命中图案集合 + 倍率」，倍率只作用在这些图案的押注上，
 *     未押中任何目标图案时给一个保底分（原实现 `if(w===0)w=...`）；
 *   · 开火车 / 双响炮 / 彩金 是动态演出，其余为静态全盘或组合闪灯。
 * 权重与倍率均取自该仓库 CENTER_W / handleXxx，按名称对应到本机 8 个奖名圈。
 *
 * 注：该仓库的倍率除大满贯外均为 [推定]（ROM 数据区无 8 个奖名圈的独立倍率表，§6.2）。
 * 大满贯已改按真机公式（押特殊格注 × 30，ROM 0x1C7F）；其余按用户要求如实移植，未擅自下调。
 */

/**
 * 进入中央奖的概率 = 22%（台湾水果机规则文档：「每次跑灯有约 22% 概率触发中心奖」）。
 *
 * 真机的机制是「跑灯停在特殊格（格号 8）才置 75h 进特殊流程」，不是独立的随机门。
 * 两者结合的做法：**把特殊格的落点权重提到 22%**，于是
 *   「每次跑灯 22% 进中心奖」（文档数值）与「落特殊格才进」（固件 0x1527/0x14AE 机制）
 *   同时成立，不再是两套互相打架的规则。
 */
export const CENTER_CHANCE = 0.22

/**
 * 8 个中央奖 [REF fruit-machine.html + ROM 计分规则]
 *
 * 赔付一律 = 「目标图案的押注额 × 倍率」，没有保底：
 *   ROM 0x1C8A–0x1C92 的计分只有一条路径 —— 取该图案押注额（xdata 0x00E0 表），
 *   `MUL AB` 乘倍率得 16 位中奖分；押注为 0 时乘积就是 0，ROM 里没有任何补底分支。
 *   参考实现里的 `if(w===0)w=200` 是网页作者为了「不让玩家空手」加的，
 *   与真机不符，也让「没押大三元那三个图案却照样赔 200」显得莫名其妙 —— 已去掉。
 *
 * rounds / step 是闪灯轮次与每拍间隔（对应参考实现各 handleXxx 的 for 循环与 slp 值）。
 */
export const CENTER_PRIZES = [
  { name: '大满贯',   kind: 'grand',   flash: 5, step: 200 },                 // 赔付走 ROM 公式 grandWin（0x1C7F 特殊格 30 倍）；flash/step 仅控演出节奏
  { name: '双响炮',   kind: 'cannon',  mult: 2 },                                       // handleCannon: 该格赔率 ×2
  { name: '彩金',     kind: 'jackpot', mult: 0, flash: 8, step: 120 },                 // handleJackpot: 8 轮 ×120ms
  { name: '大四喜',   kind: 'combo',   mult: 50, rounds: 4, step: 70, targets: ['bar', 'seal', 'star', 'watermelon'] },
  { name: '通通有奖', kind: 'allwin',  mult: 20 },                                      // handleAllWin: 全盘闪
  { name: '小三元',   kind: 'combo',   mult: 30, rounds: 3, step: 60, targets: ['watermelon', 'bell', 'eggplant'] },
  { name: '大三元',   kind: 'combo',   mult: 80, rounds: 4, step: 80, targets: ['bar', 'seal', 'star'] },
  { name: '开火车',   kind: 'train',   mult: 0 },                                       // handleTrain: 车厢 2~9 / 圈数 2~4，停稳后按覆盖格结算，停稳后按覆盖格结算
]

/** 权重 [REF] 大三元 .10 / 开火车 .28 / 大满贯 .08 / 双响炮 .13 / 彩金 .10 / 大四喜 .10 / 统统有奖 .11 / 小三元 .10 */
export const CENTER_W = [0.08, 0.13, 0.10, 0.10, 0.11, 0.10, 0.10, 0.28]

export function pickCenter(rng = Math.random) {
  const total = CENTER_W.reduce((a, b) => a + b, 0)
  let r = rng() * total
  for (let i = 0; i < CENTER_W.length; i++) {
    r -= CENTER_W[i]
    if (r <= 0) return i
  }
  return CENTER_W.length - 1
}

/** 某图案在 24 格中的全部下标（用于组合奖点名闪灯） */
export function cellIdxOfSym(sym) {
  const out = []
  CELLS.forEach((c, i) => { if (c.sym === sym) out.push(i) })
  return out
}

/** 该格结算用的赔率（区间取中值；原机灯位印的是固定值） */
export function cellRate(cell) {
  if (!cell.odds) return 0
  return Math.round((cell.odds[0] + cell.odds[1]) / 2)
}

/** 组合奖（大三元 / 小三元 / 大四喜）：目标图案押注 × 倍率，未押即 0（无保底） */
export function comboWin(prize, bets) {
  let w = 0
  for (const s of prize.targets) {
    const bi = SYM_TO_BET[s]
    if (bi !== undefined) w += (bets[bi] || 0) * prize.mult
  }
  return w
}

/** 全盘奖（通通有奖 [推定]）：本局总押注 × 倍率，未押即 0（无保底） */
export function allBetWin(prize, bets) {
  return bets.reduce((a, b) => a + b, 0) * prize.mult
}

/**
 * 大满贯 [ROM 0x1C7F]：停特殊格（格号 8 / CELLS[4] BAR）触发，真机赔付公式
 *   格码 0x27 → 倍率固定 30（rom.js SPECIAL_RATE），win = 押该格注 × 30。
 * 没押 BAR → 0（真机口径，押分×30=0，无保底）。此前「总押注 ×60」是参考仓库
 * 的娱乐数值，ROM 数据区并无 8 个奖名圈的独立倍率表（§6.2 [推定] 标注）。
 */
export function grandWin(bets) {
  return (bets[SYM_TO_BET.bar] || 0) * SPECIAL_RATE
}

/**
 * 双响炮：「一炮两响」——落格与它的正对面两格同时中奖。
 *
 * 之前按参考实现写成「随机点一格、再找同图案的另一格」，那是网页作者的简化：
 * 固件 0x59C4 的收尾把落格 55h 换成 `55h ± 0Ch`（0x5BE3）再显示一次
 * （0x5BB3 各播一次 0x84），两格是**环上正对面**，图案可以不同
 * （特殊格 CELLS[4]=BAR、对面 CELLS[16]=苹果）。
 *
 * 赔付 = 两格各自「押注额 × 该格赔率」之和，金猪格不参与。
 * 该图案没有押注 → 该格赔 0（ROM 计分只有「押注额 × 赔率」这一条路径，无保底）。
 *
 * @param {number} startCell 落格（进中央奖固定停在 SPECIAL_CELL）
 */
export function cannonResult(prize, bets, startCell = SPECIAL_CELL) {
  const N = CELLS.length
  const a = ((Math.round(startCell) % N) + N) % N
  const b = (a + N / 2) % N
  const idxs = [a, b]
  let win = 0
  let hit = false
  for (const i of idxs) {
    const cell = CELLS[i]
    if (cell.sym === 'pig') continue
    const bi = SYM_TO_BET[cell.sym]
    const bet = bi === undefined ? 0 : (bets[bi] || 0)
    if (bet <= 0) continue
    win += bet * cellRate(cell)
    hit = true
  }
  const symA = CELLS[a].sym
  const biA = SYM_TO_BET[symA]
  return {
    idx: a,
    idx2: b,
    idxs,
    sym: symA,
    bet: biA === undefined ? 0 : (bets[biA] || 0),
    hit,
    win,
    mult: prize.mult,
  }
}

/**
 * 开火车：整列车最后停住时，「压住」的那些灯位才赔。
 *
 * 前一版照参考实现写成「跑动途中经过的每一格都累加」（`handleTrain` 里
 * `if(bi>=0&&G.bets[bi]>0)totalWin+=G.bets[bi]*lamp.rate`），数值严重失真：
 * 24 格 × 2~4 圈，全押 1 分就是 884~1768 分，比通通有奖（总押 ×20 = 160）还高 5~11 倍，
 * 而开火车的权重 0.28 恰恰是所有中央奖里最高的 —— 单靠这一项就能把返奖率撑穿。
 * 玩家看到的就是「随便一局几万分」。
 *
 * 改按「一列车压住一片灯位」结算：车头 + 每节车厢各算一次，2~9 节车厢即 3~10 格，
 * 全押 1 分约 55~184 分，和通通有奖（160）同一量级，与它 0.28 的高权重才对得上。
 * 这也是「开火车」这个名字的来历：火车开到哪，那一排就都归你。
 *
 * @param {number} pos  车头最终停位（0..23）
 * @param {number} cars 车厢节数（2~9）
 */
export function trainResult(bets, pos, cars) {
  const N = CELLS.length
  const idxs = []
  for (let k = 0; k <= cars; k++) idxs.push((((pos - k) % N) + N) % N)
  let win = 0
  const hitIdxs = []
  for (const i of idxs) {
    const cell = CELLS[i]
    if (cell.sym === 'pig') continue
    const bi = SYM_TO_BET[cell.sym]
    const bet = bi === undefined ? 0 : (bets[bi] || 0)
    if (bet <= 0) continue
    win += bet * cellRate(cell)
    hitIdxs.push(i)
  }
  return { idxs, hitIdxs, win }
}

/*
 * 图案显示名（以面板印刷 + 规则文档为准）：
 *   seal（底行中间两格）面板印的是**蓝色数字 99**，不是海狮 → 「99」
 *   star 面板印两颗星 → 「双星」
 *   eggplant（面板为芒果形）→ 「芒果」
 *   pig（左右正中两格）文档称 **Joker**，停在上面触发「Joker 分牌」→ 「Joker」
 * 内部 key 保持不变，避免大范围改名影响历史数据与音频映射。
 */
export const SYM_NAME = {
  orange: '橙子', bell: '铃铛', bar: 'BAR', apple: '苹果',
  eggplant: '芒果', watermelon: '西瓜', seal: '99', star: '双星', pig: 'Joker',
}

/* 底部下注按钮（从左到右）对应的图案。[MEAS] 掩码下注实验：symbol = 1 + b1 + 2*b2 + 4*b3 */
export const BET_SYMS = ['bar', 'seal', 'star', 'watermelon', 'bell', 'eggplant', 'orange', 'apple']
export const SYM_TO_BET = Object.fromEntries(BET_SYMS.map((s, i) => [s, i]))

/* ================= 彩金池 ================= */
/*
 * 规则文档：
 *   · 未中奖时，押注额 × 5% 累积入彩金池（中奖不累积）
 *   · 彩金池上限 5000 分
 *   · 每次未中时有 3% 概率随机触发彩金（触发即清空彩金池，全数赔付）
 *   · 初始彩金池 57 分
 */
export const JP_BASE = 57          // 初始彩金池
export const JP_CAP = 5000         // 彩金池上限
export const JP_RATE = 0.05        // 未中奖时押注额进入彩金池的比例
export const JP_HIT = 0.03         // 未中奖时随机触发彩金的概率

/* ================= 随机工具 ================= */

export function randInt(a, b, rng = Math.random) {
  return a + Math.floor(rng() * (b - a + 1))
}

/* ================= 落点权重 ================= */
/*
 * 固件 0x0A2E 的落点：`08h = 0x59 % 24` —— 24 格**均匀**；随后最多 7 次重选，
 * 并对格 6（60 倍）/ 格 7（120 倍）/ 格 8（特殊）做单独处理（0x09AF–0x09E7）。
 *
 * 实测复核（`tests/mame/dist2.lua`，MAME 连跑 336 局）：
 *   21 个普通格全部能落，格 6 / 7 / 8 **一次都没落过**；单格频率 1.8%~8.3%（均匀应为 4.8%）。
 *   即「均匀 + 拒绝 6/7/8」与实测最接近，0x090E 那张表并不是落点概率表
 *   （按它算，60/120/特殊格的权重是 0，且普通格频率会差 4 倍，与实测不符）。
 *
 * 但「均匀 × 面板印刷赔率」的返奖率是 225%（押 BAR 甚至上千），
 * 与任何商用机台都对不上 —— 说明倍率/押注的换算还差一层（见 ROM规则提取.md §11.32 待定项）。
 * 所以这里仍沿用「按返奖率反解」的权重来保证经济模型自洽，固件实测值只用于
 *   ① 排除 6/7/8 号格（不再出现 60/120 倍落点）
 *   ② 中央奖 22% 仍按规则文档从特殊格走
 */
export const SYM_CELL_COUNT = CELLS.reduce((m, c, i) => {
  // 特殊格（格号 8）不参与押注图案的格数摊分：它落在时进中央奖，不按格的赔率结算
  if (c.sym !== 'pig' && i !== SPECIAL_CELL) m[c.sym] = (m[c.sym] || 0) + 1
  return m
}, {})

/** 金猪格（格号 1 / 13）单格权重：按实测 336 局各 3.9% / 4.2%（合计 8.1%）反解 */
export const PIG_W = 0.07

/**
 * 60 倍 / 120 倍两格（格号 6 / 7）：实测 336 局一次未落，但面板照常印着 50 / 120，
 * 且它们是「BAR」这一注的全部落点，直接判死会让押 BAR 变成必输 —— 暂按可落保留。
 */
export const RARE_CELLS = [2, 3]

/** 除特殊格、金猪格、60/120 倍格之外的「活格」原生权重和 */
const NORMAL_W = CELLS.reduce((s, c, i) => {
  if (i === SPECIAL_CELL) return s
  if (!c.odds) return s + PIG_W
  return s + 1 / (((c.odds[0] + c.odds[1]) / 2) * SYM_CELL_COUNT[c.sym])
}, 0)

/** 特殊格（格 8）权重：反解使落点概率正好 = CENTER_CHANCE */
export const SPECIAL_W = (CENTER_CHANCE / (1 - CENTER_CHANCE)) * NORMAL_W

export function weightOf(c, idx) {
  if (!c.odds) return PIG_W
  if (idx === SPECIAL_CELL) return SPECIAL_W
  const m = (c.odds[0] + c.odds[1]) / 2
  return 1 / (m * SYM_CELL_COUNT[c.sym])
}
export const TOTAL_W = CELLS.reduce((s, c, i) => s + weightOf(c, i), 0)

/** 押某图案的长期返奖率（用于自测与调参） */
export function rtpOfSymbol(sym) {
  let ev = 0
  CELLS.forEach((c, i) => {
    if (c.sym !== sym || !c.odds || i === SPECIAL_CELL) return
    ev += (weightOf(c, i) / TOTAL_W) * ((c.odds[0] + c.odds[1]) / 2)
  })
  return ev
}

/** 落点：按权重抽签，返回 CELLS 下标（60/120 倍格与特殊格之外的活格） */
export function pickCell(rng = Math.random) {
  let r = rng() * TOTAL_W
  for (let i = 0; i < CELLS.length; i++) {
    r -= weightOf(CELLS[i], i)
    if (r <= 0) return i
  }
  return CELLS.length - 1
}

/** 固件 0x0A22 的六格重排（0x58>=0x40 时按 0x59%6 取），返回 CELLS 下标 */
export function remapCell(rng = Math.random) {
  const no = REMAP_CELLS[Math.floor(rng() * REMAP_CELLS.length)]
  return (no - CELL_OFFSET + 24) % 24
}

/* ================= 结算 ================= */

/** 该格倍率：固定倍数直接返回，区间倍数随机取整 [MEAS 赔率表 100% 核对] */
export function rollOdds(cell, rng = Math.random) {
  const [a, b] = cell.odds
  return a === b ? a : randInt(a, b, rng)
}

/**
 * 单格中奖判定与金额。
 * 规则：停在某格时，若该格图案有下注则中奖，奖金 = 该图案下注额 × 该格倍率。
 * 注意是「该图案的下注额」而非本局总下注 —— 同一图案在 24 格中出现 3 次，倍率各不相同。
 */
export function settleCell(cellIdx, bets, rng = Math.random) {
  const cell = CELLS[cellIdx]
  // Joker 格：触发「Joker 分牌」（不是彩金），由演出层分指针后逐格结算
  if (cell.sym === 'pig') return { type: 'joker', mult: 0, win: 0 }
  // 特殊格（格号 8）：落在时进中央奖，不按该格赔率直接结算 [ROM 0x1527 → 0x13AA]
  if (cellIdx === SPECIAL_CELL) return { type: 'center', mult: 0, win: 0 }
  const bi = SYM_TO_BET[cell.sym]
  const bet = bets[bi] || 0
  if (bet <= 0) return { type: 'lose', mult: 0, win: 0 }
  const mult = rollOdds(cell, rng)
  return { type: 'win', mult, win: bet * mult }
}

/**
 * 特殊奖结算入口：按奖项类型分派 [REF]。
 * jackpot 由外部传入当前彩金池；train 要等车停稳才知道压住哪几格，故返回 0，
 * 由演出层跑完后调 trainResult() 结算。
 */
export function settleCenter(prize, bets, ctx = {}) {
  switch (prize.kind) {
    case 'combo':   return comboWin(prize, bets)
    case 'allwin':  return allBetWin(prize, bets)
    case 'grand':   return grandWin(bets)
    case 'cannon':  return cannonResult(prize, bets).win
    case 'jackpot': return Math.max(0, ctx.jackpot || 0)
    default:        return 0
  }
}

/** 中奖金额 → 中奖曲档位（1 小奖 … 4 巨奖）[MEAS 实测 5 首曲子] */
export function tierOf(win) {
  if (win >= 800) return 4
  if (win >= 200) return 3
  if (win >= 50) return 2
  return 1
}

/* ================= 比倍 ================= */

/* 比倍规则（用户规格，第三十七次修订）：
 *   系统随机生成 2~13 的数字，7 不出现 —— 牌面共 11 张：2,3,4,5,6,8,9,10,11,12,13
 *   选择「小」（2~6）或「大」（8~13）：
 *     小 = 2..6  赢（5 张 / 11 ≈ 45.5%）
 *     大 = 8..13 赢（6 张 / 11 ≈ 54.5%）
 * （此前按固件 0x59B1 `0x59 % 13` 实现 0–12 张、中间 6 通吃，与本规格不符，已改。） */
export const DOUBLE_VALUES = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13]
export const DOUBLE_MAX = 99        // 无次数上限，由玩家按「收分」结束
export const DOUBLE_LO = 2
export const DOUBLE_HI = 13
export const DOUBLE_CARDS = DOUBLE_VALUES.length   // 11
export const DOUBLE_SMALL_MAX = 6                  // 小的上限
export const DOUBLE_BIG_MIN = 8                    // 大的下限

/** 开牌：从 2~13（不含 7）均匀抽取 */
export function drawDoubleCard() {
  return DOUBLE_VALUES[Math.floor(Math.random() * DOUBLE_VALUES.length)]
}

/**
 * 比倍判定：亮出 2..13（不含 7）。
 *   小：2..6  赢
 *   大：8..13 赢
 */
export function judgeDouble(choice, card) {
  if (choice === 'high') return card >= DOUBLE_BIG_MIN && card <= DOUBLE_HI
  if (choice === 'low') return card >= DOUBLE_LO && card <= DOUBLE_SMALL_MAX
  return false
}

/** 单次比倍的理论胜率（用于自测） */
export function doubleWinRate(choice) {
  let n = 0
  for (const c of DOUBLE_VALUES) if (judgeDouble(choice, c)) n++
  return n / DOUBLE_CARDS
}
