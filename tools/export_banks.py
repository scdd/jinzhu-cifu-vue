# -*- coding: utf-8 -*-
"""导出 OKI ROM 全部 8 个 bank 的采样，生成 _all_oki.json（含 bank 字段）。

jzcf_oki.bin = 2 MB = 8 × 256 KB，每个 bank 各有一份 128 voice 表。
bank 3 (0xC0000) 是开机默认音库（真机录音 NCC 0.98+）；
其余 7 个 bank 由 0x4D50 的按键处理切换（xdata 0x0294 = (bank+1) % 3，
只覆盖 0/1/2；bank 4-7 在 0x4D67 的 %3 之外，是否可达未知）。
"""
import os, sys, json, wave
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from oki_match import decode, be24, SR_OKI

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROM = os.path.join(ROOT, '_rom', 'jzcf_oki.bin')
OUT = os.path.join(ROOT, 'public', 'audio', 'oki')
JSON = os.path.join(ROOT, '_all_oki.json')
BANKS = [(3, 0xC0000), (0, 0x00000), (1, 0x40000), (2, 0x80000),
         (4, 0x100000), (5, 0x140000), (6, 0x180000), (7, 0x1C0000)]


def trim(sig, margin=0.03):
    peak = np.max(np.abs(sig))
    if peak <= 0:
        return sig
    idx = np.where(np.abs(sig) > peak * 0.02)[0]
    if len(idx) == 0:
        return sig
    m = int(margin * SR_OKI)
    return sig[max(0, idx[0] - m): min(len(sig), idx[-1] + m)]


def envelope(sig, win_ms=20):
    hop = max(1, int(SR_OKI * win_ms / 1000.0))
    n = len(sig) // hop
    if n == 0:
        return np.zeros(1)
    e = np.array([np.sqrt(np.mean(sig[i * hop:(i + 1) * hop] ** 2)) for i in range(n)])
    e = e / (e.max() or 1.0)
    return np.convolve(e, np.ones(3) / 3, mode='same')


def segments(sm, th=0.30, min_len=3):
    out, on, st = [], False, 0
    for i, v in enumerate(sm):
        if v > th and not on:
            on, st = True, i
        elif v <= th and on:
            on = False
            if i - st >= min_len:
                out.append((st, i))
    if on and len(sm) - st >= min_len:
        out.append((st, len(sm)))
    return out


def classify(dur, nseg):
    if dur > 3.0:
        return 'music'
    if 0.45 <= dur <= 2.8 and 2 <= nseg <= 7:
        return 'voice?'
    return 'fx'


def main():
    rom = open(ROM, 'rb').read()
    os.makedirs(OUT, exist_ok=True)
    rows = []
    for bank, base in BANKS:
        for idx in range(128):
            o = base + idx * 8
            a = be24(rom, o) & 0x3FFFF
            b = be24(rom, o + 3) & 0x3FFFF
            if b <= a:
                continue
            sig = trim(decode(rom[base + a:base + b]))
            dur = len(sig) / SR_OKI
            if dur < 0.12:
                continue
            sm = envelope(sig)
            segs = segments(sm)
            kind = classify(dur, len(segs))
            peak = np.max(np.abs(sig)) or 1.0
            pcm = np.clip(sig / peak * 0.82 * 32767, -32768, 32767).astype('<i2')
            # 统一用「命令字节」（idx | 0x80）命名，与固件 MOV A,#imm 的口径一致，
            # 也与 ANNOUNCE 里的 'B0_9C' / 'B6_85' 对得上（此前用槽位号导致 404）
            name = ('%02X.wav' % (idx | 0x80)) if bank == 3 \
                else ('B%d_%02X.wav' % (bank, idx | 0x80))
            with wave.open(os.path.join(OUT, name), 'wb') as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(int(round(SR_OKI)))
                w.writeframes(pcm.tobytes())
            rows.append({
                'bank': bank, 'cmd': idx | 0x80, 'idx': idx, 'file': name,
                'dur': round(dur, 3), 'segs': len(segs), 'kind': kind,
            })
    rows.sort(key=lambda r: (r['bank'] != 3, r['bank'], r['cmd']))
    json.dump(rows, open(JSON, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    from collections import Counter
    for bank, _ in BANKS:
        sub = [r for r in rows if r['bank'] == bank]
        print('bank %d: %2d 条  %5.1fs  %s' %
              (bank, len(sub), sum(r['dur'] for r in sub),
               dict(Counter(r['kind'] for r in sub))))
    print('合计 %d 条  %.1fs' % (len(rows), sum(r['dur'] for r in rows)))


if __name__ == '__main__':
    main()
