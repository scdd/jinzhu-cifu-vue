#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""jzcf 固件静态分析：递归反汇编 + 自动解析 JMP @A+DPTR 分发表"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dis8051 as D

HERE = os.path.dirname(os.path.abspath(__file__))
ROM = open(os.path.join(HERE, '..', '_rom', 'jzcf_cpu.bin'), 'rb').read()
LIMIT = len(ROM)

BASE_ENTRIES = [0x0000, 0x0003, 0x000B, 0x0013, 0x001B, 0x0023, 0x002B,
                0x002C, 0x0074, 0x0084, 0x00B4, 0x00D1, 0x00FD]


def is_ajmp(a):
    return (ROM[a] & 0x1F) == 0x01 and ROM[a] != 0x01 or ROM[a] == 0x01


def ajmp_target(a):
    op = ROM[a]
    b1 = ROM[a + 1]
    return ((a + 2) & 0xF800) | ((op >> 5) << 8) | b1


def parse_table(base, maxitems=64):
    """解析 base 处的跳转表：AJMP(2B) / LJMP(3B) 混合"""
    tgts = []
    a = base
    for _ in range(maxitems):
        op = ROM[a]
        if (op & 0x1F) == 0x01:      # AJMP
            tgts.append(ajmp_target(a))
            a += 2
        elif op == 0x02:             # LJMP
            tgts.append(ROM[a + 1] << 8 | ROM[a + 2])
            a += 3
        else:
            break
    return tgts, a


def flow(entries):
    code = {}
    work = list(entries)
    while work:
        pc = work.pop()
        while 0 <= pc < LIMIT and pc not in code:
            ln, txt = D.decode(ROM, pc)
            code[pc] = (ln, txt)
            k = txt.split()[0]
            t = D.target(txt)
            if t is not None:
                if k in ('LJMP', 'LCALL', 'AJMP', 'ACALL'):
                    if t not in code:
                        work.append(t)
                elif k in ('SJMP', 'JZ', 'JNZ', 'JC', 'JNC'):
                    if t not in code:
                        work.append(t)
            if k in ('RET', 'RETI', 'SJMP', 'LJMP', 'AJMP'):
                break
            pc += ln
    return code


def find_switch_tables(code):
    """找 MOV DPTR,#imm 紧接 JMP @A+DPTR 的分发表"""
    tables = {}
    addrs = sorted(code)
    for i, a in enumerate(addrs):
        if not code[a][1].startswith('JMP     @A+DPTR'):
            continue
        # 向前回溯找 DPTR
        for p in reversed(addrs[:i]):
            t = code[p][1]
            if t.startswith('MOV     DPTR,#'):
                v = int(t.split('#')[1].rstrip('h'), 16)
                tables[v] = a
                break
            if t.startswith(('LCALL', 'LJMP', 'RET', 'RETI', 'AJMP', 'ACALL')):
                break
    return tables


def data_gaps(code):
    covered = set()
    for a, (ln, _) in code.items():
        for i in range(ln):
            covered.add(a + i)
    out, start = [], None
    for a in range(LIMIT):
        if a not in covered:
            if start is None:
                start = a
        elif start is not None:
            out.append((start, a)); start = None
    if start is not None:
        out.append((start, LIMIT))
    return out


def main():
    entries = list(BASE_ENTRIES)
    code = flow(entries)
    tables = {}
    for rnd in range(12):
        tabs = find_switch_tables(code)
        new = 0
        for base, site in tabs.items():
            if base in tables:
                continue
            tg, end = parse_table(base)
            if len(tg) < 2:
                continue
            tables[base] = (site, tg, end)
            for t in tg:
                if t not in code:
                    entries.append(t); new += 1
        if not new:
            break
        code = flow(entries)

    print(f';; 指令 {len(code)} 条 / 覆盖 {sum(v[0] for v in code.values())} 字节 / 共 {LIMIT}')
    print(f';; 分发表 {len(tables)} 个')
    for b, (site, tg, end) in sorted(tables.items()):
        print(f'   表 @{b:04X} (由 {site:04X} 使用, {len(tg)} 项, 结束 {end:04X}): '
              + ' '.join(f'{t:04X}' for t in tg))
    print()
    print(';; 未覆盖区间（数据候选）：')
    for s, e in data_gaps(code):
        if e - s >= 8:
            print(f'   {s:04X}-{e-1:04X}  {e-s} 字节')
    json.dump({'tables': {hex(k): [hex(v[0]), [hex(x) for x in v[1]], hex(v[2])]
                          for k, v in tables.items()}},
              open(os.path.join(HERE, '..', '_rom', 'tables.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
