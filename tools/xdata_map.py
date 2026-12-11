# -*- coding: utf-8 -*-
"""扫描 ROM 里所有 MOVX 写操作，统计写入的 xdata 地址分布。
用途：定位显示缓冲（数码管/灯盘/滚动字）与硬件端口。
用法: python tools/xdata_map.py [rom路径]
"""
import sys, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dis8051 import decode

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROM = sys.argv[1] if len(sys.argv) > 1 else os.path.join(BASE, '_rom', 'jzcf_cpu.bin')

rom = open(ROM, 'rb').read()

# 线性反汇编 + 简单数据流：跟踪 DPTR / R0 / R1
writes = []          # (pc, addr, kind)
dptr = None          # 当前 DPTR 常量
r0 = r1 = None       # 追踪寄存器里的地址常量（简化：只处理 MOV R0,#imm / MOV R1,#imm）

pc = 0
while pc < len(rom):
    if pc + 2 >= len(rom):
        break
    ln, txt = decode(rom, pc)
    m = re.match(r'MOV\s+DPTR,#([0-9A-F]{4})h', txt)
    if m:
        dptr = int(m.group(1), 16)
    elif txt.startswith('MOV     R0,#'):
        r0 = int(txt.split('#')[1].rstrip('h'), 16)
    elif txt.startswith('MOV     R1,#'):
        r1 = int(txt.split('#')[1].rstrip('h'), 16)
    elif txt.startswith('MOVX    @DPTR,A'):
        writes.append((pc, dptr, 'DPTR'))
    elif txt.startswith('MOVX    @R0,A'):
        writes.append((pc, r0, 'R0'))
    elif txt.startswith('MOVX    @R1,A'):
        writes.append((pc, r1, 'R1'))
    if txt.startswith('MOV     DPTR,') and not m:
        dptr = None
    pc += ln

from collections import Counter
cnt = Counter(a for _, a, _ in writes if a is not None)
print('== xdata 写入地址分布（按次数） ==')
for a, c in sorted(cnt.items(), key=lambda x: -x[1]):
    print(f'  0x{a:04X}  {c} 次')
print()
print('== 0x0050-0x0070 区间的写入点 ==')
for pc, a, kind in writes:
    if a is not None and 0x50 <= a <= 0x70:
        print(f'  {pc:04X}  -> 0x{a:04X}  ({kind})')
