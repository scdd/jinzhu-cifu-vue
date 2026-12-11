# -*- coding: utf-8 -*-
"""交叉引用工具：在 ROM 里查找
  1) 直接访问某个 idata 地址（形如 51h / 4Ch）的指令
  2) 调用/跳转到某个地址的指令（LCALL/LJMP/ACALL/AJMP 目标）
用法:
  python tools/xref.py idata 51          # 访问 idata 0x51 的指令
  python tools/xref.py call 2B7B         # 调用 0x2B7B 的位置
  python tools/xref.py call 2B7B --ctx 20
"""
import sys, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dis8051 import decode

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROM = os.path.join(BASE, '_rom', 'jzcf_cpu.bin')
rom = open(ROM, 'rb').read()

mode = sys.argv[1]
arg = sys.argv[2]
ctx = 0
if '--ctx' in sys.argv:
    ctx = int(sys.argv[sys.argv.index('--ctx') + 1])

insns = []
pc = 0
while pc < len(rom) - 2:
    ln, txt = decode(rom, pc)
    insns.append((pc, txt))
    pc += ln

hits = []
if mode == 'idata':
    pat = re.compile(r'\b' + re.escape(arg.lower()) + r'h\b')
    for i, (pc, txt) in enumerate(insns):
        # 匹配裸地址（不是作为指令的一部分，如 "MOV A,51h" 是命中；"MOVX @DPTR" 里的 DPTR 不算）
        if pat.search(txt.lower()):
            # 排除把该地址当立即数出现在 DPTR 里的情况
            if re.search(r'#' + re.escape(arg.lower()) + r'h', txt.lower()):
                continue
            hits.append(i)
elif mode == 'call':
    tgt = int(arg, 16)
    for i, (pc, txt) in enumerate(insns):
        m = re.match(r'(LCALL|LJMP|ACALL|AJMP)\s+([0-9A-F]{4})h', txt)
        if m and int(m.group(2), 16) == tgt:
            hits.append(i)
else:
    sys.exit('mode 必须是 idata / call')

for i in hits:
    pc, txt = insns[i]
    print(f'{pc:04X}  {txt}')
    for j in range(max(0, i - ctx), min(len(insns), i + ctx + 1)):
        if j == i:
            continue
        print(f'      | {insns[j][0]:04X}  {insns[j][1]}')
print(f'-- 共 {len(hits)} 处', file=sys.stderr)
