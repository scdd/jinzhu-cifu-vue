#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""8051 (MCS-51) 反汇编器 —— 用于 STC15F2K32S2 固件静态分析。

解码规则：
  op & 0xF8 >= 0x08 的组：低 3 位为 Rn 编号，按基址查表（INC Rn / MOV A,Rn ...）
  其余为特殊指令，逐条查表。
"""
import sys

SFR = {
    0x80: 'P0', 0x81: 'SP', 0x82: 'DPL', 0x83: 'DPH', 0x84: 'DP0L', 0x85: 'DP0H',
    0x86: 'DP1L', 0x87: 'DP1H', 0x88: 'TCON', 0x89: 'TMOD', 0x8A: 'TL0', 0x8B: 'TL1',
    0x8C: 'TH0', 0x8D: 'TH1', 0x8E: 'AUXR', 0x8F: 'INT_CLKO', 0x90: 'P1', 0x91: 'P1M1',
    0x92: 'P1M0', 0x93: 'P0M1', 0x94: 'P0M0', 0x95: 'P2M1', 0x96: 'P2M0', 0x97: 'P3M1',
    0x98: 'SCON', 0x99: 'SBUF', 0x9A: 'P3M0', 0x9B: 'P4M1', 0x9C: 'P4M0', 0x9D: 'P5M1',
    0x9E: 'P5M0', 0x9F: 'P6M1', 0xA0: 'P2', 0xA1: 'P6M0', 0xA2: 'P7M1', 0xA3: 'P7M0',
    0xA4: 'P7', 0xA5: 'P6', 0xA6: 'IE2', 0xA7: 'CLK_DIV', 0xA8: 'IE', 0xA9: 'P4',
    0xAA: 'WKTCL', 0xAB: 'WKTCH', 0xAC: 'S2CON', 0xAD: 'S2BUF', 0xAE: 'P5', 0xAF: 'IE2X',
    0xB0: 'P3', 0xB1: 'P3M1', 0xB2: 'P3M0', 0xB3: 'P0M1', 0xB4: 'P0M0', 0xB5: 'P1M1',
    0xB6: 'P1M0', 0xB7: 'IP2', 0xB8: 'IP', 0xB9: 'SADDR', 0xBA: 'SADEN', 0xBB: 'IP2H',
    0xBC: 'ADC_CONTR', 0xBD: 'ADC_RES', 0xBE: 'ADC_RESL', 0xBF: 'P2M1',
    0xC0: 'P4M1', 0xC1: 'P4M0', 0xC2: 'P5M1', 0xC3: 'P5M0', 0xC4: 'P6M1',
    0xC5: 'P6M0', 0xC6: 'P7M1', 0xC7: 'P7M0', 0xC8: 'T2CON', 0xC9: 'T2H', 0xCA: 'T2L',
    0xCB: 'T2CCON', 0xCC: 'T2CCAP', 0xD0: 'PSW', 0xD1: 'T3T4CON', 0xD2: 'T3H',
    0xD3: 'T3L', 0xD4: 'T4H', 0xD5: 'T4L', 0xD6: 'T4T3M', 0xD7: 'P0M1',
    0xD8: 'T2CCON2', 0xD9: 'P7M1', 0xDA: 'P6M1', 0xDB: 'P5M1', 0xDC: 'P4M1',
    0xDD: 'P3M1', 0xDE: 'P2M1', 0xDF: 'P1M1', 0xE0: 'ACC', 0xE1: 'P0M0',
    0xE2: 'P1M0', 0xE3: 'P2M0', 0xE4: 'P3M0', 0xE5: 'P4M0', 0xE6: 'P5M0',
    0xE7: 'P6M0', 0xE8: 'P7M0', 0xE9: 'CLK_DIV', 0xEA: 'P0M1', 0xEB: 'P1M1',
    0xF0: 'B', 0xF1: 'P2M1', 0xF2: 'P3M1', 0xF3: 'P4M1', 0xF4: 'P5M1',
    0xF5: 'P6M1', 0xF6: 'P7M1', 0xF7: 'P0M0', 0xF8: 'P1M0', 0xF9: 'P2M0',
    0xFA: 'P3M0', 0xFB: 'P4M0', 0xFC: 'P5M0', 0xFD: 'P6M0', 0xFE: 'P7M0',
    0xFF: 'ISP_DATA',
}

_BITS = [
    (0x00, ['P0.0','P0.1','P0.2','P0.3','P0.4','P0.5','P0.6','P0.7']),
    (0x08, ['IT0','IE0','IT1','IE1','TR0','TF0','TR1','TF1']),
    (0x10, ['P3.0','P3.1','P3.2','P3.3','P3.4','P3.5','P3.6','P3.7']),
    (0x18, ['P1.0','P1.1','P1.2','P1.3','P1.4','P1.5','P1.6','P1.7']),
    (0x20, ['P2.0','P2.1','P2.2','P2.3','P2.4','P2.5','P2.6','P2.7']),
    (0x28, ['P4.0','P4.1','P4.2','P4.3','P4.4','P4.5','P4.6','P4.7']),
    (0x30, ['P5.0','P5.1','P5.2','P5.3','P5.4','P5.5','P5.6','P5.7']),
    (0x38, ['P6.0','P6.1','P6.2','P6.3','P6.4','P6.5','P6.6','P6.7']),
    (0x40, ['P7.0','P7.1','P7.2','P7.3','P7.4','P7.5','P7.6','P7.7']),
    (0x48, ['P0.0','P0.1','P0.2','P0.3','P0.4','P0.5','P0.6','P0.7']),
    (0x88, ['IT0','IE0','IT1','IE1','TR0','TF0','TR1','TF1']),
    (0x90, ['RI','TI','RB8','TB8','REN','SM2','SM1','SM0']),
    (0xA8, ['ES2','-','-','-','-','-','-','-']),
    (0xB8, ['PS','PT1','PX1','PT0','PX0','-','-','-']),
    (0xC8, ['CP_RL2','C_T2','TR2','EXEN2','TCLK','RCLK','EXF2','TF2']),
    (0xD0, ['P','F1','OV','RS0','RS1','F0','AC','CY']),
]
BIT_NAMES = {}
for base, names in _BITS:
    for i, n in enumerate(names):
        if n != '-':
            BIT_NAMES.setdefault(base + i, n)


def direct(b):
    return SFR.get(b, f'{b:02X}h') if b >= 0x80 else f'{b:02X}h'


def bitname(b):
    return BIT_NAMES.get(b, f'{b:02X}h')


def jrel(d, base):
    return (base + (d if d < 0x80 else d - 256)) & 0xFFFF


# ---- Rn 族（op & 0xF8） ----
RN_FAMILY = {
    0x08: 'INC     R{n}',
    0x18: 'DEC     R{n}',
    0x28: 'ADD     A,R{n}',
    0x38: 'ADDC    A,R{n}',
    0x48: 'ORL     A,R{n}',
    0x58: 'ANL     A,R{n}',
    0x68: 'XRL     A,R{n}',
    0x78: 'MOV     R{n},#{i1:02X}h',
    0x88: 'MOV     {d1},R{n}',
    0x98: 'SUBB    A,R{n}',
    0xA8: 'MOV     R{n},{d1}',
    0xB8: 'CJNE    R{n},#{i1:02X}h,{t3}',
    0xC8: 'XCH     A,R{n}',
    0xD8: 'DJNZ    R{n},{t2}',
    0xE8: 'MOV     A,R{n}',
    0xF8: 'MOV     R{n},A',
}
RN_LEN = {0x78: 2, 0x88: 2, 0xA8: 2, 0xB8: 3, 0xD8: 2}

# ---- 特殊指令（op & 0xF8 == 0x00） ----
# (格式, 长度)
SPECIAL = {
    0x00: ('NOP', 1), 0x01: ('AJMP    {a11}', 2), 0x02: ('LJMP    {a16}', 3),
    0x03: ('RR      A', 1), 0x04: ('INC     A', 1), 0x05: ('INC     {d1}', 2),
    0x06: ('INC     @R0', 1), 0x07: ('INC     @R1', 1),
    0x10: ('JBC     {bit1},{t3}', 3), 0x11: ('ACALL   {a11}', 2), 0x12: ('LCALL   {a16}', 3),
    0x13: ('RRC     A', 1), 0x14: ('DEC     A', 1), 0x15: ('DEC     {d1}', 2),
    0x16: ('DEC     @R0', 1), 0x17: ('DEC     @R1', 1),
    0x20: ('JB      {bit1},{t3}', 3), 0x21: ('AJMP    {a11}', 2), 0x22: ('RET', 1),
    0x23: ('RL      A', 1), 0x24: ('ADD     A,#{i1:02X}h', 2), 0x25: ('ADD     A,{d1}', 2),
    0x26: ('ADD     A,@R0', 1), 0x27: ('ADD     A,@R1', 1),
    0x30: ('JNB     {bit1},{t3}', 3), 0x31: ('ACALL   {a11}', 2), 0x32: ('RETI', 1),
    0x33: ('RLC     A', 1), 0x34: ('ADDC    A,#{i1:02X}h', 2), 0x35: ('ADDC    A,{d1}', 2),
    0x36: ('ADDC    A,@R0', 1), 0x37: ('ADDC    A,@R1', 1),
    0x40: ('JC      {t2}', 2), 0x41: ('AJMP    {a11}', 2), 0x42: ('ORL     {d1},A', 2),
    0x43: ('ORL     {d1},#{b2:02X}h', 3), 0x44: ('ORL     A,#{i1:02X}h', 2),
    0x45: ('ORL     A,{d1}', 2), 0x46: ('ORL     A,@R0', 1), 0x47: ('ORL     A,@R1', 1),
    0x50: ('JNC     {t2}', 2), 0x51: ('ACALL   {a11}', 2), 0x52: ('ANL     {d1},A', 2),
    0x53: ('ANL     {d1},#{b2:02X}h', 3), 0x54: ('ANL     A,#{i1:02X}h', 2),
    0x55: ('ANL     A,{d1}', 2), 0x56: ('ANL     A,@R0', 1), 0x57: ('ANL     A,@R1', 1),
    0x60: ('JZ      {t2}', 2), 0x61: ('AJMP    {a11}', 2), 0x62: ('XRL     {d1},A', 2),
    0x63: ('XRL     {d1},#{b2:02X}h', 3), 0x64: ('XRL     A,#{i1:02X}h', 2),
    0x65: ('XRL     A,{d1}', 2), 0x66: ('XRL     A,@R0', 1), 0x67: ('XRL     A,@R1', 1),
    0x70: ('JNZ     {t2}', 2), 0x71: ('ACALL   {a11}', 2), 0x72: ('ORL     C,{bit1}', 2),
    0x73: ('JMP     @A+DPTR', 1), 0x74: ('MOV     A,#{i1:02X}h', 2),
    0x75: ('MOV     {d1},#{b2:02X}h', 3), 0x76: ('MOV     @R0,#{i1:02X}h', 2),
    0x77: ('MOV     @R1,#{i1:02X}h', 2),
    0x80: ('SJMP    {t2}', 2), 0x81: ('AJMP    {a11}', 2), 0x82: ('ANL     C,{bit1}', 2),
    0x83: ('MOVC    A,@A+PC', 1), 0x84: ('DIV     AB', 1), 0x85: ('MOV     {d2},{d1}', 3),
    0x86: ('MOV     {d1},@R0', 2), 0x87: ('MOV     {d1},@R1', 2),
    0x90: ('MOV     DPTR,#{a16}', 3), 0x91: ('ACALL   {a11}', 2),
    0x92: ('MOV     {bit1},C', 2), 0x93: ('MOVC    A,@A+DPTR', 1),
    0x94: ('SUBB    A,#{i1:02X}h', 2), 0x95: ('SUBB    A,{d1}', 2),
    0x96: ('SUBB    A,@R0', 1), 0x97: ('SUBB    A,@R1', 1),
    0xA0: ('ORL     C,/{bit1}', 2), 0xA1: ('AJMP    {a11}', 2), 0xA2: ('ANL     C,/{bit1}', 2),
    0xA3: ('INC     DPTR', 1), 0xA4: ('MUL     AB', 1), 0xA5: ('DB      0A5h', 1),
    0xA6: ('MOV     @R0,{d1}', 2), 0xA7: ('MOV     @R1,{d1}', 2),
    0xB0: ('ANL     C,/{bit1}', 2), 0xB1: ('ACALL   {a11}', 2), 0xB2: ('CPL     {bit1}', 2),
    0xB3: ('CPL     C', 1), 0xB4: ('CJNE    A,#{i1:02X}h,{t3}', 3),
    0xB5: ('CJNE    A,{d1},{t3}', 3), 0xB6: ('CJNE    @R0,#{i1:02X}h,{t3}', 3),
    0xB7: ('CJNE    @R1,#{i1:02X}h,{t3}', 3),
    0xC0: ('PUSH    {d1}', 2), 0xC1: ('AJMP    {a11}', 2), 0xC2: ('CLR     {bit1}', 2),
    0xC3: ('CLR     C', 1), 0xC4: ('SWAP    A', 1), 0xC5: ('XCH     A,{d1}', 2),
    0xC6: ('XCH     A,@R0', 1), 0xC7: ('XCH     A,@R1', 1),
    0xD0: ('POP     {d1}', 2), 0xD1: ('ACALL   {a11}', 2), 0xD2: ('SETB    {bit1}', 2),
    0xD3: ('SETB    C', 1), 0xD4: ('DA      A', 1), 0xD5: ('DJNZ    {d1},{t3}', 3),
    0xD6: ('XCHD    A,@R0', 1), 0xD7: ('XCHD    A,@R1', 1),
    0xE0: ('MOVX    A,@DPTR', 1), 0xE1: ('AJMP    {a11}', 2), 0xE2: ('MOVX    A,@R0', 1),
    0xE3: ('MOVX    A,@R1', 1), 0xE4: ('CLR     A', 1), 0xE5: ('MOV     A,{d1}', 2),
    0xE6: ('MOV     A,@R0', 1), 0xE7: ('MOV     A,@R1', 1),
    0xF0: ('MOVX    @DPTR,A', 1), 0xF1: ('ACALL   {a11}', 2), 0xF2: ('MOVX    @R0,A', 1),
    0xF3: ('MOVX    @R1,A', 1), 0xF4: ('CPL     A', 1), 0xF5: ('MOV     {d1},A', 2),
    0xF6: ('MOV     @R0,A', 1), 0xF7: ('MOV     @R1,A', 1),
}


def decode(rom, pc):
    op = rom[pc]
    b1 = rom[(pc + 1) & 0xFFFF]
    b2 = rom[(pc + 2) & 0xFFFF]
    base = op & 0xF8
    if base in RN_FAMILY:
        n = op & 0x07
        ln = RN_LEN.get(base, 1)
        txt = RN_FAMILY[base].format(
            n=n, i1=b1, d1=direct(b1), t3=f'{jrel(b2, pc + 3):04X}h',
            t2=f'{jrel(b1, pc + 2):04X}h')
        return ln, txt
    fmt, ln = SPECIAL[op]
    txt = fmt.format(
        bit1=bitname(b1), i1=b1, b2=b2, d1=direct(b1), d2=direct(b2),
        a16=f'{b1:02X}{b2:02X}h',
        a11=f'{((pc + 2) & 0xF800) | ((op >> 5) << 8) | b1:04X}h',
        t2=f'{jrel(b1, pc + 2):04X}h', t3=f'{jrel(b2, pc + 3):04X}h')
    return ln, txt


def target(txt):
    m = txt.split()
    if not m:
        return None
    k = m[0]
    if k in ('LJMP', 'LCALL', 'AJMP', 'ACALL', 'SJMP', 'JZ', 'JNZ', 'JC', 'JNC'):
        try:
            return int(m[-1].rstrip('h'), 16)
        except Exception:
            return None
    return None


def disasm_linear(rom, start, end):
    pc, out = start, []
    while pc < end:
        ln, txt = decode(rom, pc)
        out.append((pc, ln, txt, rom[pc:pc + ln]))
        pc += ln
    return out


def flow(rom, start=0, limit=0x8000):
    """递归下降：标记可达代码"""
    code = {}
    work = [start]
    while work:
        pc = work.pop()
        while 0 <= pc < limit and pc not in code:
            ln, txt = decode(rom, pc)
            code[pc] = (ln, txt)
            k = txt.split()[0]
            t = target(txt)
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


def render(rom, addrs):
    lines = []
    for a in sorted(addrs):
        ln, txt = addrs[a]
        raw = ' '.join(f'{b:02X}' for b in rom[a:a + ln])
        lines.append(f'{a:04X}  {raw:<11} {txt}')
    return lines


if __name__ == '__main__':
    rom = open(sys.argv[1], 'rb').read()
    if len(sys.argv) > 2 and sys.argv[2] == 'flow':
        code = flow(rom)
        print('\n'.join(render(rom, code)))
        print(f'\n; 可达代码 {len(code)} 条, 覆盖 '
              f'{sum(v[0] for v in code.values())} / {len(rom)} 字节', file=sys.stderr)
    else:
        s = int(sys.argv[2], 16) if len(sys.argv) > 2 else 0
        e = int(sys.argv[3], 16) if len(sys.argv) > 3 else min(len(rom), 0x100)
        for pc, ln, txt, raw in disasm_linear(rom, s, e):
            print(f'{pc:04X}  {" ".join(f"{b:02X}" for b in raw):<11} {txt}')
