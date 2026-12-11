# -*- coding: utf-8 -*-
"""扫描 OKI MSM6295 ROM：解码 -> 按静音切分 -> 导出候选语音片段。

用法：python tools/oki_scan.py <bank起> <bank止>   例如 6 7 只扫 b6 bank
产物：_oki_scan/<bank>_<序号>.wav（6779Hz 单声道 16bit）+ 终端清单
"""
import sys, os, struct
import numpy as np

SR = 6779.44
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROM = os.path.join(BASE, '_rom', 'jzcf_oki.bin')
OUT = os.path.join(BASE, '_oki_scan')

STEP = np.array([
    16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66,
    73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253,
    279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876,
    963, 1060, 1166, 1282, 1411, 1552
], dtype=np.int64)
IDX_SHIFT = np.array([-1, -1, -1, -1, 2, 4, 6, 8], dtype=np.int64)


def decode(data):
    """MSM6295 ADPCM：每字节高低两个 nibble（高半字节先）。"""
    n = len(data)
    out = np.zeros(n * 2, dtype=np.int16)
    sample = 0
    step = 0
    k = 0
    for byte in data:
        for shift in (4, 0):
            nib = (byte >> shift) & 0x0F
            delta = STEP[step] >> 3
            if nib & 1: sample += delta
            if nib & 2: sample += delta >> 1
            if nib & 4: sample += delta >> 2
            sample += delta >> 3
            if nib & 8: sample = -sample
            step += IDX_SHIFT[nib & 7]
            if step < 0: step = 0
            elif step > 48: step = 48
            out[k] = max(-2048, min(2047, sample))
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


def main():
    b0 = int(sys.argv[1]) if len(sys.argv) > 1 else 0
    b1 = int(sys.argv[2]) if len(sys.argv) > 2 else 8
    os.makedirs(OUT, exist_ok=True)
    d = open(ROM, 'rb').read()
    for bank in range(b0, b1):
        raw = d[bank * 0x40000:(bank + 1) * 0x40000]
        # 去掉尾部填充（长串 0xFF / 0x00）
        end = len(raw)
        while end > 0 and raw[end - 1] in (0x00, 0xFF):
            end -= 1
        raw = raw[:min(len(raw), end + 4096)]
        pcm = decode(raw)
        # 20ms 包络
        win = int(0.02 * SR)
        m = len(pcm) // win
        env = np.abs(pcm[:m * win].reshape(m, win)).mean(axis=1)
        thr = max(8, env.max() * 0.06)
        voiced = env > thr
        # 找连续有声段，允许 120ms 内的静音间隙
        gap = int(0.12 / 0.02)
        segs = []
        i = 0
        while i < m:
            if not voiced[i]:
                i += 1
                continue
            j = i
            quiet = 0
            while j < m and quiet <= gap:
                quiet = 0 if voiced[j] else quiet + 1
                j += 1
            segs.append((i * win, (j - quiet) * win))
            i = j
        print(f'--- bank {bank}  数据 {len(raw)}B  {len(raw)/2/SR:.1f}s  片段 {len(segs)}')
        idx = 0
        for s, e in segs:
            dur = (e - s) / SR
            if dur < 0.28 or dur > 2.6:
                continue
            idx += 1
            name = f'b{bank}_{idx:03d}.wav'
            write_wav(os.path.join(OUT, name), pcm[s:e])
            peak = int(np.abs(pcm[s:e]).max())
            print(f'  {name}  {dur:5.2f}s  off=0x{bank*0x40000+s*2//2:06x}  peak={peak}')


if __name__ == '__main__':
    main()
