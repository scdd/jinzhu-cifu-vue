// tests/rom.test.mjs : 固件常量表与 ROM 字节逐项对照（数据来源可复核）
import fs from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CELL_CODE, BASE_RATE, GEAR_TABLE, WEIGHT_TABLE, REMAP_CELLS,
  SPECIAL_RATE, DECK_SIZE, CREDIT_PER_COIN, TICK_MS,
  groupOf, isVariable, rateOf, maxRateOf,
} from '../src/rom.js'

let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name, extra) }
  else { fail++; console.log('  ✗', name, extra) }
}

const rom = fs.readFileSync(new URL('../_rom/jzcf_cpu.bin', import.meta.url))
const bytesAt = (addr, n) => Array.from(rom.subarray(addr, addr + n))

console.log('\n0. 24 格码表 @ 0x207B')
ok('24 项', CELL_CODE.length === 24)
ok('与 ROM 字节完全一致', JSON.stringify(CELL_CODE) === JSON.stringify(bytesAt(0x207b, 24)),
  bytesAt(0x207b, 24).map((b) => b.toString(16)).join(' '))

console.log('\n1. 基础赔率表 @ 0x2069')
ok('前 9 项与 ROM 一致', JSON.stringify(BASE_RATE) === JSON.stringify(bytesAt(0x2069, 9)),
  bytesAt(0x2069, 9).map((b) => b.toString(16)).join(' '))
ok('特殊格倍率 30（0x1C53 CJNE #27h → MOV B,#1Eh）', SPECIAL_RATE === 30)

console.log('\n2. 倍率档位表 @ 0x28C3')
ok('32 项与 ROM 一致', JSON.stringify(GEAR_TABLE) === JSON.stringify(bytesAt(0x28c3, 32)))
ok('非零档位只有 3 个（下标 8/20=1，14=2）',
  GEAR_TABLE.filter((g) => g !== 0).length === 3 &&
  GEAR_TABLE[8] === 1 && GEAR_TABLE[20] === 1 && GEAR_TABLE[14] === 2)

console.log('\n3. 落点权重表 @ 0x090E')
ok('25 项（24 格 + 第 25 槽）与 ROM 一致', JSON.stringify(WEIGHT_TABLE) === JSON.stringify(bytesAt(0x090e, 25)))
ok('格 6/7/8 权重为 0（60/120/特殊格不从该表落）',
  WEIGHT_TABLE[6] === 0 && WEIGHT_TABLE[7] === 0 && WEIGHT_TABLE[8] === 0)
ok('金猪格 1/13 = 0xFF 动态槽', WEIGHT_TABLE[1] === 0xff && WEIGHT_TABLE[13] === 0xff)
ok('第 25 槽 = 0xFE 动态槽', WEIGHT_TABLE[24] === 0xfe)
ok('0x0A22 六格重排表', JSON.stringify(REMAP_CELLS) === JSON.stringify(bytesAt(0x0a22, 6)),
  REMAP_CELLS.join(','))

console.log('\n4. 由码表推出的倍率（0x1C51）')
ok('格 7 = 120 倍（码 0x08，固定）', rateOf(7) === 120)
ok('格 6 = 60 倍（码 0x07，固定）', rateOf(6) === 60)
ok('格 8 = 特殊 30 倍（码 0x27）', rateOf(8) === 30)
ok('格 4（码 0x01，5 倍固定）', rateOf(4) === 5)
ok('格 12（码 0x24，10 倍固定）', rateOf(12) === 10)
ok('格 1（码 0x80，6 倍可变）档位 0/1/2 → 12/18/24',
  rateOf(1, 0) === 12 && rateOf(1, 1) === 18 && rateOf(1, 2) === 24,
  `${rateOf(1, 0)}/${rateOf(1, 1)}/${rateOf(1, 2)}`)
ok('码表 bit7 = 可变倍率（只有 Joker 格 0x80 置位）',
  isVariable(1) && isVariable(13) && CELL_CODE.filter((c) => c & 0x80).length === 2)
ok('图案组 = 码 & 0x1F', groupOf(7) === 8 && groupOf(6) === 7 && groupOf(8) === 7)

console.log('\n5. 其它固件常量')
ok('比倍 13 张（0x59B1 MOV B,#0Dh）', DECK_SIZE === 13)
ok('投币 1 枚 = 5 分（MAME 实测 05→15→35）', CREDIT_PER_COIN === 5)
ok('灯步节拍 10ms（Timer1 重载 0xFAEC）', TICK_MS === 10)

await new Promise((r) => setTimeout(r, 0))
console.log(`\n${fail === 0 ? '全部通过' : '有失败'}：${pass} 项断言`)
process.exit(fail ? 1 : 0)
