# -*- coding: utf-8 -*-
"""按 bank 头部的采样表，把 OKI ROM 里全部采样解出来。

表结构（每个 bank 的前 1024 字节，位于 bank 起始处）：
    每项 8 字节 = start(3B 大端) + stop(3B 大端) + 2B 保留(00 00)
    start/stop 都是 bank 内字节偏移；bank 大小 0x40000；数据从 0x400 起。
    → 128 项 / bank，共 8 bank。

用法：
    python tools/oki_dump.py            # 导出全部非空项
    python tools/oki_dump.py 3          # 只导 bank 3
产物：_oki_scan/b{bank}_{idx:03d}.wav（6779.44Hz 单声道 16bit）
"""
import sys, os, struct
import numpy as np

SR = 6779.44
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROM = os.path.join(BASE, '_rom', 'jzcf_oki.bin')
OUT = os.path.join(BASE, '_oki_scan')
BANK = 0x40000
ITEMS = 128

STEP = np.array([
    16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66,
    73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253,
    279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876,
    963, 1060, 1166, 1282, 1411, 1552
], dtype=np.int64)
IDX_SHIFT = np.array([-1, -1, -1, -1, 2, 4, 6, 8], dtype=np.int64)


def decode(buf):
    """MSM6295 ADPCM（MAME okim6295 算法）：
    diff = ((nib & 7) * step) >> 3（线性加权，非 IMA 二进制位加权！）
    nib&8 取负；步进索引按 nib&7 查 IDX_SHIFT。
    每字节高低两 nibble，高半字节先。"""
    out = np.zeros(len(buf) * 2, dtype=np.int16)
    sample = 0
    step_idx = 0
    step = int(STEP[0])
    k = 0
    for byte in buf:
        for shift in (4, 0):
            nib = (byte >> shift) & 0x0F
            diff = ((nib & 7) * step) >> 3
            if nib & 8:
                sample -= diff
            else:
                sample += diff
            if sample > 2047: sample = 2047
            elif sample < -2048: sample = -2048
            step_idx += IDX_SHIFT[nib & 7]
            if step_idx < 0: step_idx = 0
            elif step_idx > 48: step_idx = 48
            step = int(STEP[step_idx])
            out[k] = sample
            k += 1
    return out


def write_wav(path, x):
    y = np.clip(x.astype(np.float32) / 2048.0, -1, 1)
    a = int(0.004 * SR)
    if a > 0 and len(y) > 2 * a:
        y[:a] *= np.linspace(0, 1, a)
        y[-a:] *= np.linspace(1, 0, a)
    data = (y * 32767).astype('<i2').tobytes()
    with open(path, 'wb') as f:
        f.write(b'RIFF'); f.write(struct.pack('<I', 36 + len(data))); f.write(b'WAVE')
        f.write(b'fmt '); f.write(struct.pack('<IHHIIHH', 16, 1, 1, int(SR), int(SR) * 2, 2, 16))
        f.write(b'data'); f.write(struct.pack('<I', len(data))); f.write(data)


def be24(b, o):
    return (b[o] << 16) | (b[o + 1] << 8) | b[o + 2]


def main():
    banks = [int(sys.argv[1])] if len(sys.argv) > 1 else range(8)
    os.makedirs(OUT, exist_ok=True)
    d = open(ROM, 'rb').read()
    rows = []
    for bank in banks:
        base = bank * BANK
        for idx in range(ITEMS):
            p = base + idx * 8
            a = be24(d, p)
            b = be24(d, p + 3)
            if b <= a or a < 0x400:
                continue
            raw = d[base + a:base + b]
            if len(raw) < 64:
                continue
            pcm = decode(raw)
            dur = len(pcm) / SR
            name = f'b{bank}_{idx:03d}.wav'
            write_wav(os.path.join(OUT, name), pcm)
            rows.append((bank, idx, a, b, dur, int(np.abs(pcm).max())))
    print(f'导出 {len(rows)} 项')
    for bank, idx, a, b, dur, peak in rows:
        print(f'  b{bank}_{idx:03d}  {a:6d}..{b:6d}  {b-a:6d}B  {dur:5.2f}s  peak={peak}')


if __name__ == '__main__':
    main()
