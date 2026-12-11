# -*- coding: utf-8 -*-
"""按灯位形态给每局定奖种，并输出演出起点/各阶段时刻。"""
import re, sys, glob, os
import numpy as np

def load(p):
    out = []
    for line in open(p, encoding='utf-8', errors='ignore'):
        m = re.match(r'LAMP ([\d.]+) ([0-9A-F]{8})', line.strip())
        if not m: continue
        t = float(m.group(1)); v = int(m.group(2), 16)
        b = [(v >> 0) & 0xFF, (v >> 8) & 0xFF, (v >> 16) & 0xFF, (v >> 24) & 0xFF]
        cells = sum(1 for i in range(24) if (b[i // 8] >> (i % 8)) & 1)
        disks = sum(1 for i in range(8) if (b[3] >> i) & 1)
        out.append((t, cells, disks))
    return out

def analyse(p):
    fr = load(p)
    # 去重连续相同
    ded = []
    for x in fr:
        if not ded or ded[-1][1:] != x[1:]: ded.append(x)
    # 旋转段：cells 单调递增/递减且每帧只变 1
    i = 0
    while i < len(ded) - 1 and abs(ded[i + 1][1] - ded[i][1]) <= 1: i += 1
    rest = ded[i:]
    # 找「全亮/全灭」交替段
    alt = [(t, c) for t, c, d in rest if c == 24 or c == 0]
    full = sum(1 for _, c in alt if c == 24)
    dark = sum(1 for _, c in alt if c == 0)
    # 找最大段：连续帧 cells 值只有两种且和为 24（互补）
    comp = 0
    for k in range(len(rest) - 1):
        if rest[k][1] + rest[k + 1][1] == 24 and rest[k][1] not in (0, 24): comp += 1
    return {
        'n': len(ded), 'spin_end': ded[i][0] if i < len(ded) else None,
        'full': full, 'dark': dark, 'comp': comp,
        'maxc': max(c for _, c, _ in ded), 'tail': rest[-1][0] if rest else None,
        'frames': ded,
    }

if __name__ == '__main__':
    for p in sorted(glob.glob('_fast/f*.txt')):
        a = analyse(p)
        print('%-4s spin_end=%6.2f end=%6.2f full=%3d dark=%3d comp=%3d max=%2d' % (
            os.path.basename(p)[:-4], a['spin_end'] or 0, a['tail'] or 0,
            a['full'], a['dark'], a['comp'], a['maxc']))
