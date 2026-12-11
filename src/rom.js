/*
 * 固件常量表（逐字节取自 `_rom/jzcf_cpu.bin`，地址见每项注释）
 *
 * 这里只放「ROM 里就是这样写的」数据，不带任何二次加工：
 * 每一项都写明取数地址与对应例程，改动前请先回看反汇编。
 */

/* ================= 24 格码表 @ 0x207B（副本 @ 0x296C） ================= */
/*
 * 一格一项，低 5 位 = 图案/赔率组 ID；bit7 置位表示「倍率可变（乘 53h+2）」。
 * 例程：0x1C49   MOV DPTR,#207Bh / MOV A,55h / MOVC A,@A+DPTR / MOV 52h,A
 */
export const CELL_CODE = [
  0x25, 0x80, 0x00, 0x23, 0x01, 0x03, 0x07, 0x08,
  0x27, 0x00, 0x02, 0x04, 0x24, 0x80, 0x00, 0x21,
  0x01, 0x03, 0x26, 0x06, 0x00, 0x22, 0x02, 0x05,
]

/* 特殊奖格（格号 8）：0x1C53 `CJNE A,#27h` → 倍率固定 30 */
export const SPECIAL_CELL_NO = 8
export const SPECIAL_RATE = 30

/* ================= 基础赔率表 @ 0x2069 ================= */
/*
 * 原样保存 ROM 字节：bit7 是「可变倍率」标记，取值要 `& 0x7F`。
 * 例程：0x1C6C MOV DPTR,#2069h / MOVC A,@A+DPTR / JNB ACC.7 → 固定，否则 ×(53h+2)
 *
 * 注意：24 格码表里真正置了 bit7 的只有 `0x80`（格 1 / 13，Joker 格），
 * 0x21–0x26 这些只是 bit5，`& 0x1F` 之后就是普通固定倍率 —— 这一点与面板印的
 * 「10-20 / 20-40 区间」对不上，属已知未解项（见 ROM规则提取.md §11.32）。
 */
export const BASE_RATE = [0x06, 0x85, 0x85, 0x85, 0x8a, 0x8a, 0x8a, 0x3c, 0x78]

/* ================= 倍率档位表 @ 0x28C3（32 项） ================= */
/*
 * 例程 0x28E3：档位 = 表[0x59 & 0x1F]；格号 1/7/13 强制 0（0x28F8–0x2913）。
 * 32 项里只有 3 项非零：下标 8/20 → 1，下标 14 → 2。
 */
export const GEAR_TABLE = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 2, 0,
  0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
]
export const GEAR_FORCED_ZERO = [1, 7, 13]

/* ================= 落点权重表 @ 0x090E（24 格 + 第 25 槽） ================= */
/*
 * 例程 0x0933/0x0982：先把 25 项求和成 16 位，再用随机数逐项减，减到借位的那格就是落点。
 *   0xFF → 取 RAM[0x54]（动态权重，金猪格 1/13 用）
 *   0xFE → 取 RAM[0x4C]（动态权重，第 25 槽）
 * 格 6/7/8 的权重就是 0 —— 60 倍、120 倍、特殊格都不会从这张表里落下来。
 */
export const WEIGHT_TABLE = [
  63, 0xFF, 22, 63, 17, 17, 0, 0,
  0, 22, 17, 16, 63, 0xFF, 22, 63,
  17, 17, 63, 16, 22, 63, 17, 16,
  0xFE,
]
export const WEIGHT_SLOT_JOKER = 0xFF   // → RAM[0x54]
export const WEIGHT_SLOT_TAIL = 0xFE    // → RAM[0x4C]（第 25 槽）

/* 0x0A22 的 6 格重排表（0x58 >= 0x40 时用，`MOVC 0x0A22 + 0x59%6`） */
export const REMAP_CELLS = [0x00, 0x03, 0x0C, 0x0F, 0x12, 0x15]

/* ================= 比倍 ================= */
/* 0x59B1 `MOV B,#0Dh / DIV AB` → 牌面 = 0x59 % 13，即 0–12 共 13 张 */
export const DECK_SIZE = 13

/* ================= 投币 ================= */
/* 实测（MAME 注入投币，读数码管缓冲 0x50）：1 枚 = 5 分（05 → 15 → 35） */
export const CREDIT_PER_COIN = 5

/* ================= 定时器 ================= */
/* Timer1 重载 0xFAEC → 1300 机器周期；中断里每 3 相刷一次显示、走一次演出 */
export const TICK_MS = 10

/* ================= 由 ROM 数据推导 ================= */

/** 某格「图案/赔率组 ID」（0–8，8 是特殊格专属 0x27） */
export function groupOf(cellNo) {
  return CELL_CODE[cellNo] & 0x1f
}

/** 该格是否为可变倍率（码表 bit7） */
export function isVariable(cellNo) {
  return (CELL_CODE[cellNo] & 0x80) !== 0
}

/** 倍率 = 基础 × (档位+2)【可变】 / 基础【固定】；特殊格固定 30。0x1C51 */
export function rateOf(cellNo, gear = 0) {
  if (CELL_CODE[cellNo] === 0x27) return SPECIAL_RATE
  const code = CELL_CODE[cellNo]
  const base = BASE_RATE[code & 0x1f] & 0x7f
  return code & 0x80 ? base * (gear + 2) : base
}

/** 该格允许的最大倍率（面板区间上端） */
export function maxRateOf(cellNo) {
  return rateOf(cellNo, 2)
}
