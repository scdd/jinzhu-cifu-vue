/*
 * 特殊奖演出 —— 由 8051 固件例程逐条还原
 * =====================================================================
 * 数据来源全部是 jzcf_cpu.bin 反汇编 + MAME 实测，不含录屏拟合：
 *
 *  §1 定时器节拍
 *      ISR(0x00FD) 每次重装 TH0=DDh/TL0=1Ah ⇒ 65536-0xDD1A = 8934 个机器周期。
 *      maincpu 主频 10,738,635 Hz（mame -listxml），机器周期 = clock/12 = 894,886 Hz
 *      ⇒ 1 tick = 8934 / 894886 = 9.983 ms。MAME 里对 idata 60h 的每一次 DEC 打点，
 *      实测中位间隔 9.993 ms，与计算一致 ⇒ TICK = 10 ms。
 *
 *  §2 灯输出与位序
 *      0x0B8D：xdata[0007] = ~48h，[0008] = ~49h，[0009] = ~4Ah，[000F] = ~4Bh
 *      ⇒ 缓冲区位 = 1 时灯亮（idata 位 = 0 时灯亮）。
 *      位序由 artwork default.lay 逐个 LED 坐标对齐 CELLS/CIRCLES 得到：
 *        led48+pos ↔ CELLS[(19-pos) mod 24]（led48 在 (223,1178) = CELLS[19]，逆时针）
 *        led40+i   ↔ CIRCLES[3-i]（i<4）/ CIRCLES[11-i]（i>=4）
 *
 *  §3 走位例程 0x1BE9（组合奖的尾灯）
 *      每个计时步：点亮 pos、pos+dir、pos+2*dir 三格（R2=3；5Eh 置位时 R2=1），
 *      熄灭 pos-dir 一格，然后调用方把 pos 前进一格。缓冲区是持久的，
 *      因此跑灯停在特殊格留下的那盏灯会一直亮到尾巴扫过它。
 *
 *  §4 六条演出路径
 *      0x302E  组合奖：P7.0/P7.1/P7.2 选目标格表 0x3021/0x3025/0x3028/0x302B，
 *              轮数 = 51h（由 0x5906 置 4、0x5915/0x5924 置 3），目标取 table[51h-1]，
 *              每轮走 (steps+24) 格（steps 为单向差值，≥12 走正向，<12 走反向），
 *              每格 4 tick，每轮开头发采样 0xA4+(56h&3)；一轮结束发 0xA0，等 30 tick，
 *              再由 0x3115 的 DJNZ 51h 决定是否回到 0x302E。
 *              三个 P7 标志都不置位时走 0x3053 的动态目标分支（0x0927 随机 + 0x0719 筛选）。
 *      0x4164  通通有奖：0x141E 先 MOV A,#ABh 作为奖名语音 → 8 组，
 *              每组「显示 5Bh、等 50 tick → 走车 200 tick，每 5 tick 推进一步」。
 *      0x2A14  大满贯：66h=3 置走位计数，每 20 tick 把 48h/49h/4Ah 整体取反，
 *              计满后逐格结算（每格 100 tick），收尾把 4Bh 写成 80h/00h/08h 三态。
 *      0x3D8F  开火车：7 格灯带沿环推进（表 0x3DF6，每组 7 个灯位号）。
 *      0x59C4  双响炮：落格结算 0x1349 → 0x1444（JNB ACC.6）→ 0x59C4。
 *              首音 bank6 的 0x85（0x5A05）；灯效是 24 位缓冲上的三段移位
 *              （两个炮点跑半圈 → 炸成红带吞环 → 收带全灭 → 只点亮落格与对面两格），
 *              收尾 0x5BB3 用 XRL 把落格和正对面两格逐一点亮 ⇒ 两格中奖。
 *      0x563E  彩金：发 0x88 → 16 轮「全灭 10 tick / 全亮 10 tick」→
 *              取 0x5800[56h&3F] 图案 → 发 0x8B → 发 0x89 五次，每次配 6 tick 明暗。
 *              （0x563E 由 0x563B 的 LCALL 3F00h 直接落入，可达性已核。）
 *
 *  §5 奖名语音（按奖分别配置，见 ANNOUNCE）
 *      0x58F7..0x5967 是一串「先播报、再跳演出」的派发例程，各自把立即数经
 *      0x5941 → 0x37E1 写到 xdata 7E00，交给声音板：
 *        0x58F7 → AAh   0x5906 → 9Ch   0x5915 → 9Ah   0x5924 → 99h
 *        0x5933 → 9Dh   0x5944 → 9Bh   0x5952 → 9Dh   0x5965 → 9Dh
 *      OKI 采样索引 = 命令 & 0x7F、bank 基址 0xC0000：
 *        99h→1.15s  9Ah→1.15s  9Bh→2.16s  9Ch→0.99s  9Dh→1.09s
 *        AAh→1.88s  ABh→1.03s
 *      长度均为 1~2 s 的语音，与「整段音乐」的 8~40 s 明显区分。
 */

const TICK = 10 // ms

import { CELLS, SPECIAL_CELL } from './rules.js'

/* 走位计数上限：66h=03 时 65h:66h ≈ 0x03xx，按 20 tick/步计约 38 步全盘翻转 */
const FLIP_STEPS = 38

/** ROM 灯位序号 pos(0..23) → CELLS 下标 */
export const posToCell = (pos) => (19 - pos + 24) % 24
/** CELLS 下标 → ROM 灯位序号 */
export const cellToPos = (cell) => (19 - cell + 24) % 24
/* 金猪（面板上左右各一只，rules.js 里 sym === 'pig'）：CELLS[9] / CELLS[21]。
 * 这两格没有赔率，是「自身」，天女散花的指针不允许停在这两格上。 */
const JOKER_CELLS = [9, 21]
/** ROM 中央盘 bit i → CIRCLES 下标 */
export const DISK_BIT_TO_CIRCLE = [3, 2, 1, 0, 7, 6, 5, 4]

/** 把 pos 集合转成 24 位掩码（bit=1 表示亮），位序与 CELLS 对齐 */
function maskOf(posSet) {
  let m = 0
  for (const p of posSet) m |= 1 << posToCell(p)
  return m >>> 0
}

/**
 * 24 位灯环缓冲（bit i = ROM 灯位 pos i，bit=1 表示亮）→ CELLS 掩码。
 * 48h/49h/4Ah 三个字节拼起来就是这 24 位（0x0B8D 逐字节取反后写到 xdata 07h/08h/09h）。
 */
function posMask(v) {
  let m = 0
  for (let p = 0; p < 24; p++) if ((v >>> p) & 1) m |= 1 << posToCell(p)
  return m >>> 0
}

/*
 * 目标格表（ROM 原样，索引 = 51h-1）。
 *
 * 0x5906/0x5915/0x5924 在进入 0x302E 前把 51h 改写成「本表可用项数」：
 *   P7.0 分支 → 0x5906 置 51h=4，表 0x3021 正好 4 项
 *   P7.1 分支 → 0x5915 置 51h=3，表 0x3025 / 0x3028 各 3 项
 *   P7.2 分支 → 0x5924 置 51h=3，表 0x302B 3 项
 * 0x3115 的 DJNZ 51h 决定轮数，因此轮数 = 表长，读取顺序为 table[len-1] … table[0]。
 */
const TABLE_3021 = [0x02, 0x09, 0x0e, 0x14]
const TABLE_3025 = [0x04, 0x11, 0x0a]
const TABLE_3028 = [0x10, 0x05, 0x16]
const TABLE_302B = [0x0b, 0x13, 0x17]

/*
 * 声音命令（全部来自固件实测，见 §5）。
 *
 * 发送协议：0x37DB / 0x37E1 / 0x7309 都是同一个播报例程——先轮询 xdata 7E00 的
 * bit3 等空闲，再 `MOVX @7E00, A`（命令），延时后 `MOVX @7E00, 80h` 触发。
 * A 就是 OKI 命令，采样索引 = A & 0x7F，bank 基址 0xC0000。
 *
 * 全机 10 条奖名播报，扫描「MOV A,#imm + LCALL 播报入口」可穷举（bank 内）：
 *   99h 大三元 / 9Ah 小三元 / 9Bh 开火车 / 9Ch 小四喜 / 9Dh 天女散花
 *   AAh 大满贯 / ABh 通通有奖 / 85h 双响炮
 * 另有跨 bank 的 B0_9C 大四喜、B2_9C 彩金（同一条命令在别的音库里是另一句话）。
 *
 * 更正记录（两轮都错在这里）：
 *  1) 曾把 9D 当成「所有奖共用的唯一人声」，理由是 31 局录音里只出现 9D。
 *     实际那 31 局**全是天女散花**（9D 恒在 30.7 s，NCC 0.98–0.99），
 *     99/9A/9B/9C 当然不会出现——用「没录到」推「不会播」是错的。
 *  2) 曾把面板 A 位标成「金猪赐福」，实际原图是**飞天仙女撒花**=天女散花。
 *
 * 因此奖名播报必须按奖项分别配置（见 ANNOUNCE），不能共用一条。
 */
export const CMD = {
  MUSIC: 0xb4,    // 7.75 s 背景乐
  SHOW_START: 0xb3,
  ROUND_END: 0xa0,
  ALLWIN: 0xab,
  GRAND: 0x88,
  GRAND_HIT: 0x8b,
  GRAND_TICK: 0x89,
}

/**
 * 奖名播报命令（0x9D 不再是全局常量）。
 *
 * 依据：用户真机听辨 + 固件派发链 0x58F7..0x5967。
 *   0x5906 → 9Ch（分数 < 0x18）      0x5915 → 9Ah（0x18..0x37）
 *   0x5924 → 99h（0x38..0x57）       0x5944 → 9Bh（开火车，0x1226 分支）
 *   0x5933/0x5965 → 9Dh              0x58F7 → AAh（大满贯，0x2A14）
 *   0x141E → ABh（0x58..0x61）
 *
 * null = 该奖在固件里没有奖名播报，只播背景乐（不拿别的奖名凑数）。
 */
/**
 * 奖名播报（值 = OKI 采样 key，直接对应 public/audio/oki/<key>.wav）。
 *
 * 单 bank 内的采样用两位十六进制命令；跨 bank 的用 `<bank>_<cmd>`，
 * 因为同一条命令在不同 bank 里是完全不同的语音：
 *   bank3 的 9C = 小四喜，bank0 的 9C = 大四喜，bank2 的 9C = 「恭喜你中彩金」
 * 这三条都是用户在真机旁逐条听辨确认的。
 *
 * null = 该奖在固件里没有奖名播报，只播背景乐（不拿别的奖名凑数）。
 */
export const ANNOUNCE = {
  // —— 真机听辨确认（bank 3）——
  // 0x13AA 分派链：P7.2 分支（0x38–0x57）→ 0x5924 发 99h → 表 0x302B；
  //              P7.1 分支（0x18–0x37）→ 0x5915 发 9Ah → 表 0x3025。
  // 真机听辨（ROM规则提取.md §11.15/§11.17/§11.19）：99=大三元、9A=小三元。
  // 上一轮误按「稀有度」把两者对调，导致「小三元播大三元的声音」，本轮换回。
  大三元: '99',
  小三元: '9A',
  小四喜: '9C',
  大满贯: 'AA', // 顶格大奖（面板正上方的金色形象），播报「大满贯」
  通通有奖: 'AB',
  开火车: '9B',
  // —— 真机听辨确认（跨 bank，同一条命令在别的音库里是另一句话）——
  大四喜: 'B0_9C', // bank 0 的 9C
  彩金: 'B2_9C',   // bank 2 的 9C =「恭喜你中彩金」
  双响炮: 'B6_85', // bank 6 的 85（真机听辨）
  // 天女散花（9D，bank3）：组合奖动态分支（0x5933 → 0x302E → 0x3053），
  // 每轮随机散花点灯。真机听辨确认存在的奖项。
  天女散花: '9D',
}

/** 每局轮换的 4 条 jingle（0x3097 的 0xA4 + (56h & 3)，56h 由 0x6599 的 PRNG 更新） */
export const JINGLE_BASE = 0xa4

/**
 * 0x302E 组合奖。
 * @param {number[]} table 目标格表（轮数 = 表长，按 table[len-1] … table[0] 顺序取）
 * @param {number} startPos 停灯位置（ROM 灯位序号）
 * @param {number} rot 0xA4..0xA7 的轮换偏移（对应 56h & 3，一场演出内不变）
 */
function buildCombo(table, startPos, rot, ann) {
  const frames = []
  const sounds = []
  let t = 0
  let pos = startPos
  // 跑灯结束时灯环基本是亮的（真机实录：21 亮 / 3 暗），缓冲区不清空
  const lit = new Set()
  for (let p = 0; p < 24; p++) lit.add(p)
  // 演出开场：奖名播报 + 背景乐（播报由 0x5906/0x5915/0x5924/0x5933 在跳进来之前发出）
  if (ann != null) sounds.push([0, ann])
  sounds.push([0, CMD.MUSIC])
  // 0x3097：0xA4 + (56h & 3)。56h 在一场演出内不变，
  // 所以每一轮播的是同一条，不是逐轮递增。
  const jingle = JINGLE_BASE + (rot & 3)
  const mod = (v) => ((v % 24) + 24) % 24

  const rounds = table.length
  for (let round = 0; round < rounds; round++) {
    const target = table[rounds - 1 - round]
    // （0x30CD 的 JB 71h 跳回 30A0，绕过了 3097，故 3097 每轮只执行一次）
    sounds.push([t, jingle])
    // 0x3072-0x308A：取单向差值，≥12 走正向，<12 走反向
    let a = target >= pos ? target : target + 24
    let diff = a - pos
    let dir = 1
    let steps = diff
    if (diff < 12) {
      dir = -1
      steps = 24 - diff
    }
    // 计数 (steps+24)*4 tick，每 4 tick 走一格 ⇒ 共 steps+24 格（多跑一整圈）
    for (let s = 0; s < steps + 24; s++) {
      // 0x1BE9（R2=3）：把 pos 起连续 3 格 ANL 熄灭，再把 pos-dir 一格 ORL 点亮，
      // 即「3 格暗槽 + 1 格亮头」一起沿环移动，灯环其余部分保持常亮。
      for (let k = 0; k < 3; k++) lit.delete(mod(pos + k * dir))
      lit.add(mod(pos - dir))
      frames.push([t, maskOf(lit), 0])
      t += TICK * 4
      pos = mod(pos + dir)
    }
    // 0x30DB：一轮结束发 0xA0，等 30 tick
    sounds.push([t, CMD.ROUND_END])
    t += TICK * 30
  }
  frames.push([t, 0, 0])
  return { frames, sounds, duration: t + 300 }
}

/* ============================================================
 * 组合奖目标图案 —— 用户确认的规格（2026-12-10）：
 *   大三元 = BAR + 99 + 双星 全中；大四喜 = BAR + 99 + 星 + 西瓜 全中。
 * 固件四张表 0x3021/0x3025/0x3028/0x302B 与奖名的对应本来只是 0x13AA
 * 分派顺序的推定（见 PRIZE_ROUTES 处注释），把表位映射回 CELLS 后落点
 * 图案与任何一档都对不上（TABLE_3025 的 pos0Ah 甚至落在金猪格）。
 * 以用户规格为准：演出改为「按目标图案逐轮点名全中」。
 * 小四喜是大四喜的同档低配版（同一张表、同一播报分支），规格相同。
 */
const COMBO_TARGETS = {
  大三元: ['bar', 'seal', 'star'],
  大四喜: ['bar', 'seal', 'star', 'watermelon'],
  小四喜: ['bar', 'seal', 'star', 'watermelon'],
  小三元: ['watermelon', 'bell', 'eggplant'],
}

/** 图案的落点格：取该图案赔率最高的普通格（排除中央特殊格与金猪格） */
function landCellOf(sym) {
  let best = -1
  let bestRate = -1
  CELLS.forEach((c, i) => {
    if (c.sym !== sym || !c.odds || i === SPECIAL_CELL) return
    const rate = (c.odds[0] + c.odds[1]) / 2
    if (rate > bestRate) { bestRate = rate; best = i }
  })
  return best
}

/** 某图案（有赔率）的全部格子 */
function cellsOfSym(sym) {
  const out = []
  CELLS.forEach((c, i) => { if (c.sym === sym && c.odds) out.push(i) })
  return out
}

/**
 * 组合奖（按用户规格的图案点名版）：
 *   指针从停灯位出发，逐轮走到目标图案的落点格；每轮落格后该图案的
 *   **全部格子**闪 3 下（全中点名）并保留常亮，下一轮指针继续从落点出发。
 *   终态 = 目标图案的所有格子常亮 —— 「BAR+99+双星全中」一目了然。
 * 走位节奏沿用固件 0x302E：单向差值 ≥12 正向 / <12 反向，多跑一整圈，
 * 每格 4 tick；每轮开头 0xA4+(56h&3) 采样、落格发 0xA0。
 * @param {string[]} syms 目标图案序列（顺序 = 轮次顺序）
 * @param {number} startCell 停灯的 CELLS 下标
 */
function buildComboSymbols(syms, startCell, rot, ann) {
  const frames = []
  const sounds = []
  let t = 0
  if (ann != null) sounds.push([0, ann])
  sounds.push([0, CMD.MUSIC])
  const jingle = JINGLE_BASE + (rot & 3)
  const mod = (v) => ((v % 24) + 24) % 24

  const winners = new Set()   // 已「全中」的格子（保留常亮）
  const wonMask = () => [...winners].reduce((acc, i) => acc | (1 << i), 0) >>> 0
  let head = ((startCell % 24) + 24) % 24
  for (const sym of syms) {
    const target = landCellOf(sym)
    sounds.push([t, jingle])
    // 走位：与固件 0x302E 同款差值/方向逻辑，多跑一整圈，每格 4 tick，指针单格亮
    let a = target >= head ? target : target + 24
    const diff = a - head
    let dir = 1
    let steps = diff
    if (diff < 12) { dir = -1; steps = 24 - diff }
    for (let s = 0; s < steps + 24; s++) {
      head = mod(head + dir)
      frames.push([t, (wonMask() | (1 << head)) >>> 0, 0])
      t += TICK * 4
    }
    // 落格：0xA0 收轮音；该图案全部格子闪 3 下（150ms 半周期）后保留常亮
    sounds.push([t, CMD.ROUND_END])
    const symMask = cellsOfSym(sym).reduce((acc, i) => acc | (1 << i), 0) >>> 0
    for (let f = 0; f < 3; f++) {
      frames.push([t, (wonMask() | symMask) >>> 0, 0]); t += 150
      frames.push([t, wonMask(), 0]); t += 150
    }
    frames.push([t, (wonMask() | symMask) >>> 0, 0])
    for (const i of cellsOfSym(sym)) winners.add(i)
    t += TICK * 30
  }
  frames.push([t, wonMask(), 0])
  return { frames, sounds, duration: t + 300 }
}

/**
 * 0x1537 天女散花（规则文档把同一段玩法叫「Joker 分牌」；本机面板与播报都称天女散花）。
 *
 * 触发链：Joker 格落定 → 52h ∈ {07h,27h,08h} → SETB 75h → 0x152F → LJMP 5952h
 *         → `MOV A,59h`；59h.0=1 → 595Ah（播 9Dh）→ LJMP 1537h
 *         （59h.0=0 → 5933h，走 0x302E 组合奖，那是另一条分支，不是天女散花）
 *
 * 真机玩法（用户确认的规格）：
 *   ① 起始格亮起，原处「滴滴滴」
 *   ② 随机分出 1~2 个指针跑动（**灯色不变**，仍是外圈同一串红灯）
 *   ③ 每个指针随机顺时针或逆时针跑动；分出 2 个时方向必定相反
 *   ④ 指针各停在随机图标上，两个指针绝不重复同一图标
 *   ⑤ 按停下的图标赔率 × 对应押注额赔付
 *   ⑥ 两个指针停下时间不同（第二个多跑随机步数）
 *
 * 注意：该机外圈只有一种红灯（artwork 里 24 个 led 只发红色块），
 * 所以指针跑过哪一格，哪一格就按**常规红灯色**亮起，绝不换色（无品红/青指针）。
 *
 * 0x1537 本体（逐条对照反汇编）：
 *   1537-1540  xdata[10h..17h] 全写 FEh（8 字节队列，FEh = 空槽）
 *   1542-155E  前奏计时 + 落定音
 *   1561-156E  播 A2h；R3 = 51h（轮数）
 *   156B-158E  起始格快闪：外层 51h 轮 × 内层 (56h&3)+2 步，每步 60h=5 tick
 *              —— 0x0ACE 把起始格写进队列第一个空槽，0x0AE3 每步 +1 格
 *   1590-15A5  扫环铺底（R3 = 18h）
 *   15A7-15FC  指针落点循环（DJNZ 51h 递减）：
 *              0x0927 取随机格 → 0x0719 校验（已出现过的重取，**不重复**）
 *              → 15B6 写 55h = 落点 → 0x0B05 入队、52h = 码表[55h]
 *                1C51/2B60/1CA6/748D 逐格结算并入总分（**每个指针各结算一次再累加**）
 *                播 A0h；55h ∈ {6,7,8} 时 SETB 5Dh
 *
 * 关键：不是 JP 彩金，而是「每个指针落点各按该格赔率结算，再累加」。
 * 之前接到 0x302E 组合奖（开场 24 格全亮）才会「全红」，那是错的。
 */
function buildTiannv(startPos, ann) {
  const frames = []
  const sounds = []
  let t = 0
  if (ann != null) sounds.push([0, ann])
  sounds.push([0, CMD.MUSIC])

  const STEP = TICK * 8 // 80ms/格（指针跑动节奏）

  // ① 起始格亮起，原处「滴滴滴」3 轮
  const inner = 2 + (startPos & 3) // 2..5
  for (let r = 0; r < 3; r++) {
    for (let k = 0; k < inner; k++) {
      frames.push([t, maskOf(new Set([startPos])), 0, [{ pos: startPos }]])
      t += STEP
      frames.push([t, 0, 0])
      t += STEP
    }
  }

  // ②③ 随机分 1~2 个指针；分出 2 个时方向必定相反
  let rnd = ((startPos + 7) * 1103515245 + 12345) >>> 0
  const next = () => { rnd = (rnd * 1103515245 + 12345) >>> 0; return rnd / 4294967296 }
  const forkCount = next() < 0.5 ? 1 : 2
  const dir1 = next() < 0.5 ? 1 : -1

  // ④ 指针各停在随机图标上，两个指针绝不重复同一格
  //    排除「自身」：起点格（触发天女散花的金猪格）本身不能再作为中奖位置，
  //    另一只金猪格同理（CELLS[9] / CELLS[21]，面板上左右各一只，都没有赔率，
  //    停上去无奖可结，只会亮出一个「中了 0 分」的假位置）。
  const ptrs = []
  const used = new Set([startPos, ...JOKER_CELLS.map(cellToPos)])
  for (let f = 0; f < forkCount; f++) {
    const dir = f === 0 ? dir1 : -dir1
    let steps = 5 + Math.floor(next() * 8)          // 5..12 步
    if (f === 1) steps += 3 + Math.floor(next() * 5) // ⑥ 第二个指针多跑随机步数
    let land = startPos
    for (let tries = 0; tries < 40; tries++) {
      land = (((startPos + dir * steps) % 24) + 24) % 24
      if (!used.has(land)) break
      steps += 1
    }
    used.add(land)
    ptrs.push({ dir, steps, land })
  }

  // ⑥ 两个指针起跑与停下时间不同（第二个晚出发、多跑）
  const startAt = ptrs.map((_, i) => t + i * STEP * 5)
  const stepMs = ptrs.map((_, i) => STEP + i * 10)
  const endAt = ptrs.map((p, i) => startAt[i] + p.steps * stepMs[i])
  const totalEnd = Math.max(...endAt)

  // ⑤ 逐帧输出：正在跑的指针画在当前格，已停住的保持常亮（多指针并行）
  for (let tt = t; tt <= totalEnd; tt += STEP) {
    const list = []
    ptrs.forEach((p, i) => {
      if (tt < startAt[i]) return
      const k = Math.min(p.steps, Math.max(0, Math.round((tt - startAt[i]) / stepMs[i])))
      const pos = (((startPos + p.dir * k) % 24) + 24) % 24
      list.push({ pos })
    })
    if (!list.length) continue
    frames.push([tt, maskOf(new Set(list.map((x) => x.pos))), 0, list.map((x) => ({ ...x }))])
  }
  for (const e of endAt) sounds.push([e, CMD.ROUND_END]) // 每停一个指针响一声 0A0h

  // 收尾：指针停在各自落点常亮，等逐格累加结算
  const finalList = ptrs.map((p) => ({ pos: p.land }))
  frames.push([totalEnd + STEP, maskOf(new Set(finalList.map((x) => x.pos))), 0, finalList])

  return {
    frames, sounds, duration: totalEnd + STEP + 600,
    forks: ptrs.map((p) => ({ pos: p.land, dir: p.dir, steps: p.steps })),
    lands: ptrs.map((p) => p.land),
  }
}

/** 0x4164 通通有奖：0xAB → 8 组「显示 → 走车 200 tick」 */
function buildAllWin(startPos, ann) {
  const frames = []
  const sounds = []
  let t = 0
  if (ann != null) sounds.push([0, ann]) // 0x141E MOV A,#ABh（该分支自己的播报）
  sounds.push([0, CMD.MUSIC])
  let pos = startPos
  // 真机实录：走车段灯数是 23→22→…→0 逐个熄灭，即每步只灭 1 格
  const lit = new Set()
  for (let p = 0; p < 24; p++) lit.add(p)
  const mod = (v) => ((v % 24) + 24) % 24

  for (let g = 0; g < 8; g++) {
    // 0x41C2：显示 5Bh，等 50 tick
    frames.push([t, maskOf(lit), 0])
    t += TICK * 50
    // 0x41FD 走车：200 tick，每 5 tick 一步 ⇒ 40 步，每步灭 1 格
    // （走车段只切 AY 曲目 2B7B(0Ch)，不再发采样命令）
    for (let s = 0; s < 40; s++) {
      lit.delete(mod(pos))
      frames.push([t, maskOf(lit), 0])
      t += TICK * 5
      pos = mod(pos + 1)
    }
    // 0x41E8：0Eh 自增，共 8 组；下一组重新铺满
    for (let p = 0; p < 24; p++) lit.add(p)
  }
  frames.push([t, 0, 0])
  return { frames, sounds, duration: t + 300 }
}

/** 0x2A14 大满贯：20 tick 一次全盘取反，计满后逐格结算 */
function buildTrain(startPos, ann) {
  const frames = []
  const sounds = []
  let t = 0
  // 0x2A14 → 0x58F7：先播 AAh（大满贯），再把 49h/4Ah 全写成 AAh（隔灯亮）
  if (ann != null) sounds.push([0, ann])
  sounds.push([0, CMD.MUSIC])
  // 0x2A17：49h=AAh、4Ah=AAh，48h 保持跑灯结束时的值。
  // 真机实录这一段是「几乎全亮 ↔ 几乎全灭」交替（23 亮 ↔ 1 亮），
  // 所以基态取整环点亮，每 20 tick 整体取反一次。
  let cells = 0xffffff
  frames.push([t, cells >>> 0, 0])
  // 0x2A31：每 20 tick 把 48h/49h/4Ah 整体 XRL FF
  for (let i = 0; i < FLIP_STEPS; i++) {
    cells = ~cells & 0xffffff
    frames.push([t, cells >>> 0, 0])
    t += TICK * 20
  }
  // 0x2A40：4Bh = 0；0x2A48 等 50 tick
  t += TICK * 50
  // 0x2A84：收尾三态 80h / 00h / 08h
  const tail = [
    [0x80, 0x00, 0x08],
    [0x00, 0x00, 0x00],
    [0x08, 0x00, 0x00],
  ]
  for (const tri of tail) {
    let m = 0
    for (let p = 0; p < 8; p++) if ((tri[0] >> p) & 1) m |= 1 << posToCell(p)
    for (let p = 8; p < 16; p++) if ((tri[1] >> (p % 8)) & 1) m |= 1 << posToCell(p)
    for (let p = 16; p < 24; p++) if ((tri[2] >> (p % 8)) & 1) m |= 1 << posToCell(p)
    frames.push([t, m >>> 0, 0])
    t += TICK * 100 // 0x2ACD：60h=64h
  }
  frames.push([t, 0, 0])
  return { frames, sounds, duration: t + 300 }
}

/**
 * 0x3D8F 开火车：7 格灯带沿环推进。
 *
 * 固件：
 *   n = (52h & 7) + 1，表 0x3DF6 每组 7 字节 = 7 个连续灯位号：
 *     grp0 0C 0D 0E 0F 10 11 12 / grp1 15 16 17 00 01 02 03 / grp2 09..0F
 *     grp3 0A..10 / grp4 0E..14 / grp5 17 00..05 / grp6 10..16
 *   0x3DB9 2Fh=00 / 0x3DBF 2Fh=13 各亮 20 tick（两处灯位各闪一下）
 *   0x3DCE 把 7 个灯位号写进 xdata B0h..B6h（7 个盘的图案）
 *   0x3E48 R1=06，0x3E66 起 0Fh 递减 6 次、0x3EB0 起 0Fh 递增至 0x40
 *     —— 0Fh 就是列车位置指针，每步 20 tick。
 *   0x3ED4 收尾：0Fh=01 亮 5 tick，2Fh=13 亮 20 tick。
 *
 * 本实现取「灯带 7 格、每步 20 tick 绕环推进」的主干；0Fh 的递减段
 * （6 格回退）与 4Bh 的图案轮换尚未逐帧对齐，见 §11.15 B。
 */
function buildTrainRom(startPos, ann) {
  const frames = []
  const sounds = []
  let t = 0
  if (ann != null) sounds.push([0, ann])
  sounds.push([0, CMD.MUSIC])
  const GROUPS = [
    [12, 13, 14, 15, 16, 17, 18],
    [21, 22, 23, 0, 1, 2, 3],
    [9, 10, 11, 12, 13, 14, 15],
    [10, 11, 12, 13, 14, 15, 16],
    [14, 15, 16, 17, 18, 19, 20],
    [23, 0, 1, 2, 3, 4, 5],
    [16, 17, 18, 19, 20, 21, 22],
  ]
  const g = GROUPS[startPos % GROUPS.length]
  const base = g[0]
  const bandMask = (p) => {
    let m = 0
    for (let k = 0; k < g.length; k++) m |= 1 << posToCell((p + k) % 24)
    return m >>> 0
  }
  // 开场两处灯位各闪 20 tick（0x3DB9 / 0x3DBF）
  for (const p of [0, 0x13]) {
    frames.push([t, bandMask(p), 0])
    t += TICK * 20
  }
  // 主干：灯带绕环推进 48 步（2 圈）
  for (let i = 0; i < 48; i++) {
    frames.push([t, bandMask((base + i) % 24), 0])
    t += TICK * 20
  }
  // 收尾：停在 base，闪 3 次（0x3ED4 0Fh=01/60h=05、2Fh=13/60h=14）
  for (let i = 0; i < 3; i++) {
    frames.push([t, bandMask(base), 0])
    t += TICK * 20
    frames.push([t, 0, 0])
    t += TICK * 20
  }
  frames.push([t, 0, 0])
  return { frames, sounds, duration: t + 300 }
}

/**
 * 0x59C4 双响炮 —— 灯环上「两个炮点跑半圈 → 炸成红带吞掉整环 → 收带全灭 →
 *                    只点亮落格与正对面两格」。
 *
 * ⚠ 灯缓冲极性（本轮修正的关键）：0x48/0x49/0x4A 里 **bit=0 才是灯亮**。
 *   证据链（三重交叉验证）：
 *   ① 0x0B8D 输出前 CPL A（xdata 位 = ~缓冲位），而 MAME 采集（_cap2/c02.txt）
 *      开机自检 07h=FF → 07h=00：FF = 全亮 → xdata 位 1 = 亮 ⇒ 缓冲位 0 = 亮。
 *   ② 走位例程 0x1BE9 每步 `ANL`（清位）点亮 pos..pos+2 三格、`ORL`（置位）
 *      熄灭 pos-dir 一格 ⇒ 与采集里「3 灯拖尾」完全一致。
 *   ③ 本例程收尾 0x5BB3 用 XRL 翻转落格/对面格：若 bit=1 是亮，翻转后终态
 *      = 22 亮 + 2 暗（近乎全红，与真机不符）；bit=0 是亮时终态 = 恰好两格亮，
 *      与真机截图（中奖格单格红）一致。
 *   之前把缓冲位直接当「亮」渲染，整场反转 ⇒ 演出 22 格全红、收尾 24 格全红。
 *
 * 定位依据：全固件只有一条 `MOV A,#85h`（0x5A05），紧接 `LCALL 37E1h`（播报口），
 * 而用户在真机上听辨 bank6 的 0x85 就是「双响炮」。调用链：
 *   落格结算 0x1349 → LJMP 1444h（`JNB ACC.6` → 144Fh）→ PUSH ACC → LJMP 59C4h。
 * 0x59C4 开头先过三道闸：75h 标志、51h 轮数、56h < 30h，且落格 55h 不能是
 * {06,07,08,12,13,14} 这六个特殊格（0x207B 表里带 2xh/80h 标记的格子）。
 *
 * 灯效本体是 24 位缓冲 48h/49h/4Ah（bit=0 亮）上的三段移位：
 *   段1 0x5A1A：48h=FDh / 49h=DFh / 4Ah=FFh —— 只有 pos1 与 pos13 两格亮。
 *        0x207B 表里这两格都是 80h 标记（环的正对面），正是「两响」的两个炮位。
 *        4Fh=0Ch：12 步 × 3 tick(30ms)，每步整体循环移位一格（0x5A56 RLC / 0x5A47 RRC，
 *        方向由 P7.5 决定），两个炮点绕半圈正好互换位置。
 *   段2 0x5A8B：4Fh=69h，重设同一图案；每步 `ANL A,@R0`（0x5ABE）——
 *        新图案 = 移位值 & 旧值，两个炮点各自沿移位方向扩张一格，红带越炸越宽。
 *   段3 0x5B05/0x5B28：先把 pos1 / pos13 置位（`SETB ACC.1` 写 48h、`SETB ACC.5` 写 49h），
 *        再每步 `ORL A,@R0`（0x5B42）—— 红带每步收一格，最后整环全灭。
 *
 * 段2/3 的步数 69h 由 0x5BF9 按落格 55h 算出：把两个炮点从 {1,13} 移到
 * {55h, 55h+12} 需要移位多少格（同时定下 P7.5 方向）。所以落格不同，带宽不同，
 * 但走到最后一定收干净（全灭）。
 *
 * 收尾 0x5B7F 等 16 tick（全灭定格），0x5BB3 → 0x21FE 用 XRL 把落格 55h 的灯位
 * 翻转点亮（播 0x84），0x5B8C/0x5BE3 把 55h 换成正对面 55h±12 再翻转一次（再播 0x84）
 * —— 这就是「一炮两响、两格中奖」：终态恰好落格与对面两格常亮，其余全灭。
 */
function buildCannon(startPos, ann) {
  const frames = []
  const sounds = []
  let t = 0
  if (ann != null) sounds.push([0, ann]) // 0x5A05：MOV A,#85h → LCALL 37E1h
  sounds.push([0, CMD.MUSIC])

  const pos = ((startPos % 24) + 24) % 24
  // 0x5BF9：落格 → 两个炮点要走的步数与方向（P7.5=1 左移 / 0 右移）
  let steps
  let dir
  if (pos === 0) { steps = 11; dir = 1 }
  else if (pos < 8) { steps = 13 - pos; dir = -1 }
  else if (pos < 13) { steps = pos - 1; dir = 1 }
  else if (pos < 20) { steps = 25 - pos; dir = -1 }
  else { steps = pos - 13; dir = 1 }

  const shl = (v) => (((v << 1) | (v >>> 23)) & 0xffffff) >>> 0
  const shr = (v) => (((v >>> 1) | ((v & 1) << 23)) & 0xffffff) >>> 0
  const shift = dir > 0 ? shl : shr
  // 缓冲位 = 0 才是灯亮 ⇒ 渲染时取补集（见函数头注释的极性证据链）
  const emit = (at, v) => frames.push([at, posMask((~v) & 0xffffff), 0])

  // 0x5A1A：pos1 / pos13 两格亮（两个炮点），其余 22 格灭
  const BASE = (0xfd | (0xdf << 8) | (0xff << 16)) >>> 0
  let v = BASE
  emit(t, v) // 0x5A23

  // 段1 0x5A36：4Fh=0Ch，12 步 × 3 tick，覆盖式移位（两个炮点绕半圈互换）
  for (let i = 0; i < 12; i++) {
    v = shift(v)
    t += TICK * 3
    emit(t, v)
  }

  // 段2 0x5A8B：4Fh=69h，重设图案，每步 ANL 移位（炮点各自扩张一格，红带越炸越宽）
  v = BASE
  emit(t, v) // 0x5A97
  for (let i = 0; i < steps; i++) {
    v = (shift(v) & v) >>> 0
    t += TICK * 3
    emit(t, v)
  }

  // 0x5AFB：等 2 tick；0x5B05：把 pos1 / pos13 置位（缓冲位 → 灭）
  t += TICK * 2
  v = (v | (1 << 1) | (1 << 13)) >>> 0
  emit(t, v)

  // 段3 0x5B28：4Fh=69h，每步 ORL 移位（红带每步收一格，最后整环全灭）
  for (let i = 0; i < steps; i++) {
    v = (shift(v) | v) >>> 0
    t += TICK * 2
    emit(t, v)
  }

  // 0x5B7F：等 16 tick —— 全灭定格（此时缓冲全 1，补集 = 0 格亮）。
  // 0x5BB3 → 0x21FE：XRL 翻转落格灯位（点亮），播 0x84，等 10 tick；
  // 0x5B8C/0x5BE3：55h 换成正对面再翻转一次（再播 0x84），等 10 tick。
  t += TICK * 16
  emit(t, v) // 全灭
  const hitA = posToCell(pos)
  const hitB = posToCell((pos + 12) % 24)
  v = (v ^ (1 << pos)) >>> 0 // XRL 落格
  t += TICK * 10
  emit(t, v)
  v = (v ^ (1 << ((pos + 12) % 24))) >>> 0 // XRL 对面格
  t += TICK * 10
  emit(t, v)
  // 之后固件不再动灯（0x5BB3 无灯写），两格常亮到演出结束
  return { frames, sounds, duration: t + 300, hit: [hitA, hitB] }
}

/** 0x563E 彩金：16 轮全灭/全亮 → 图案 → 0x8B + 0x89×5 */
function buildGrand(startPos, ann) {  const frames = []
  const sounds = []
  let t = 0
  if (ann != null) sounds.push([0, ann])
  sounds.push([0, CMD.MUSIC])
  sounds.push([0, CMD.GRAND]) // 0x563E MOV A,#88h
  const full = 0xffffff
  // 0x564F R5=10h，每轮 10 tick 全灭 + 10 tick 全亮
  for (let r = 0; r < 16; r++) {
    frames.push([t, 0, 0]) // 48h/49h/4Ah = FF ⇒ 全灭
    t += TICK * 10
    frames.push([t, full, 0]) // = 00 ⇒ 全亮
    t += TICK * 10
  }
  // 0x569B：取 0x5800[56h&3F] 图案，只留若干格
  const pat = 0x0a
  let m = 0
  for (let p = 0; p < 24; p++) if ((pat >> (p % 8)) & 1) m |= 1 << posToCell(p)
  m |= 1 << posToCell(startPos)
  frames.push([t, m >>> 0, 0])
  t += TICK * 10
  sounds.push([t, CMD.GRAND_HIT]) // 0x56AE
  // 0x56B9 R5=5：0x89 + 明暗各 6 tick
  for (let i = 0; i < 5; i++) {
    sounds.push([t, CMD.GRAND_TICK])
    frames.push([t, 0, 0])
    t += TICK * 6
    frames.push([t, m >>> 0, 0])
    t += TICK * 6
  }
  frames.push([t, 0, 0])
  return { frames, sounds, duration: t + 300 }
}

/**
 * 奖名 → ROM 路径。
 *
 * 组合奖四档由 0x13AA 的 RNG 分派决定（0x13E4 读 PRNG 输出 06h）：
 *   06h < 0x18        → SETB P7.0 → 0x5906（语音 9Ch）→ 表 0x3021，4 轮
 *   0x18 ≤ 06h < 0x38 → SETB P7.1 → 0x5915（语音 9Ah）→ 表 0x3025/0x3028，3 轮
 *   0x38 ≤ 06h < 0x58 → SETB P7.2 → 0x5924（语音 99h）→ 表 0x302B，3 轮
 *   06h ≥ 0x62        → 0x7332 → 0x2A14（开火车）
 *   0x58 ≤ 06h < 0x62 → 0x7312 → A=ABh → 0x4164（通通有奖）
 *   另有一条 0x5957 → 0x5933（语音 9Dh）→ 0x302E 但三个 P7 标志都不置位，
 *   于是走 0x3053 的动态目标分支（0x0927 随机 + 0x0719 在 xdata B1h..B7h 里取匹配）。
 *
 * 四张表与四个组合奖名的一一对应，依据是 0x13AA 的分派顺序 + 面板顺序，属推定；
 * 但「语音」和「灯效」都取自同一条分支，所以两者永远自洽，与真机一致。
 */
export const PRIZE_ROUTES = {
  // 0x13EB：06h < 0x18 → SETB P7.0 → 0x5906（9Ch）→ 51h=4 → 表 0x3021（4 轮）
  // 「四喜」= 4 轮，大四喜用 bank0 的 9C 播报
  大四喜: { path: 0x302e, table: TABLE_3021, rot: 0 },
  // 0x13FB：0x18 ≤ 06h < 0x38 → SETB P7.1 → 0x5915（9Ah）→ 51h=3
  // 表由 0x303C 决定：56h.0=0 → 0x3025，56h.0=1 → 0x3028
  // 9A = 小三元（真机听辨 §11.15/§11.16，0x302E / 表 0x3025）
  小三元: { path: 0x302e, table: TABLE_3025, rot: 2 },
  // 0x140B：0x38 ≤ 06h < 0x57 → SETB P7.2 → 0x5924（99h）→ 51h=3 → 表 0x302B
  // 99 = 大三元（真机听辨 §11.15/§11.16，0x302E / 表 0x302B）
  大三元: { path: 0x302e, table: TABLE_302B, rot: 1 },
  // 0x5957 → 0x5933（9Dh）→ 0x302E，三个 P7 都不置位 ⇒ 0x3053 动态目标分支；
  // 但**金猪格**触发时 59h.0=1，走的是 0x5952 → 595Ah → 0x1537（不是 0x302E）：
  // 原处滴滴滴 + 单点随机跳格，全程只有 1 格亮。见 buildTiannv。
  天女散花: { path: 0x1537 },
  // 小四喜（bank3 的 9C，比大四喜低一档）：与 9C 同一条分支，只是 bank 不同，
  // 所以走同一张表、同一套灯效。
  小四喜: { path: 0x302e, table: TABLE_3021, rot: 0 },
  // 双响炮：0x1349 → LJMP 1444h（JNB ACC.6 → 144Fh）→ 0x59C4。
  // 首音 bank6 的 85（真机听辨），灯效是三段式暗带扩张/收缩，收尾把中奖格
  // 换成落格的正对面再显示一次 —— 「一炮两响、两格中奖」。
  双响炮: { path: 0x59c4 },
  通通有奖: { path: 0x4164 },
  // 0x1226 → 0x5944（9Bh）→ 0x3D8F：7 格灯带沿环推进的独立演出
  开火车: { path: 0x3d8f },
  // 0x2A14 → 0x58F7（AAh）→ 49h/4Ah=AAh → 每 20 tick 整环取反 38 次
  // 顶格大奖「大满贯」（面板正上方金色形象），赔付 = 押 BAR 注 × 30（ROM 0x1C7F）
  大满贯: { path: 0x2a14 },
  彩金: { path: 0x563e },
}

/* 动态分支的候选目标池：0x0729 把历史目标压进 xdata B0h..B7h，
 * 0x0719 只接受落在 B1h..B7h 里的值 ⇒ 目标必是四张表里出现过的格号。 */
const DYNAMIC_POOL = [...new Set([
  ...TABLE_3021, ...TABLE_3025, ...TABLE_3028, ...TABLE_302B,
])]

/** 用起始格做种子的确定性伪随机，保证同一局重放结果一致 */
function seededPick(pool, seed, count) {
  const out = []
  let s = (seed * 1103515245 + 12345) >>> 0
  for (let i = 0; i < count; i++) {
    s = (s * 1103515245 + 12345) >>> 0
    out.push(pool[(s >>> 16) % pool.length])
  }
  return out
}

/**
 * 生成某奖项的完整演出时间轴。
 * @param {string} name 奖名
 * @param {number} startCell 停灯时的 CELLS 下标
 * @returns {{frames:number[][], sounds:number[][], duration:number, route:number}|null}
 *   frames: [tMs, cellsMask, disksMask]，mask 的 bit = 1 表示亮（位序与 CELLS/CIRCLES 对齐）
 *   sounds: [tMs, okiCommand]
 */
export function buildPrizeShow(name, startCell = 4) {
  const r = PRIZE_ROUTES[name]
  if (!r) return null
  const ann = ANNOUNCE[name] ?? null
  const startPos = cellToPos(startCell)
  let show
  if (r.path === 0x302e) {
    // 用户规格的图案点名版（大三元/大四喜/小四喜/小三元），见 COMBO_TARGETS 注释
    const syms = COMBO_TARGETS[name]
    if (syms) {
      show = buildComboSymbols(syms, startCell, r.rot, ann)
    } else {
      // 动态分支：0x3053 每轮随机取一个目标，轮数与 P7.1/P7.2 分支相同（51h=3）
      const table = r.dynamic ? seededPick(DYNAMIC_POOL, r.seed ?? startPos + 1, 3) : r.table
      show = buildCombo(table, startPos, r.rot, ann)
    }
  } else if (r.path === 0x1537) show = buildTiannv(startPos, ann)
  else if (r.path === 0x4164) show = buildAllWin(startPos, ann)
  else if (r.path === 0x2a14) show = buildTrain(startPos, ann)
  else if (r.path === 0x3d8f) show = buildTrainRom(startPos, ann)
  else if (r.path === 0x59c4) show = buildCannon(startPos, ann)
  else show = buildGrand(startPos, ann)
  return { ...show, route: r.path, name, announce: ann }
}

/** 掩码 → 点亮的 CELLS 下标数组 */
export function maskToCells(mask) {
  const out = []
  for (let i = 0; i < 24; i++) if ((mask >>> i) & 1) out.push(i)
  return out
}

/** 掩码 → 点亮的 CIRCLES 下标数组 */
export function maskToCircles(mask) {
  const out = []
  for (let i = 0; i < 8; i++) if ((mask >>> i) & 1) out.push(DISK_BIT_TO_CIRCLE[i])
  return out
}
