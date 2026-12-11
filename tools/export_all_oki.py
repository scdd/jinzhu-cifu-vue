# -*- coding: utf-8 -*-
"""导出 OKI ROM 里全部有效采样（0x00-0x7F 共 128 槽），并给出声学特征分类。
输出 public/audio/oki/XX.wav + _all_oki.json（时长/音节数/类别）。
"""
import os, sys, json, wave
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from oki_match import load_samples, SR_OKI

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'audio', 'oki')
JSON = os.path.join(ROOT, '_all_oki.json')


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
    m = e.max() or 1.0
    e = e / m
    # 3 点平滑
    sm = np.convolve(e, np.ones(3) / 3, mode='same')
    return sm


def segments(sm, th=0.35, min_len=3):
    segs = []
    on = False
    st = 0
    for i, v in enumerate(sm):
        if v > th and not on:
            on = True
            st = i
        elif v <= th and on:
            on = False
            if i - st >= min_len:
                segs.append((st, i))
    if on and len(sm) - st >= min_len:
        segs.append((st, len(sm)))
    return segs


def classify(dur, nseg):
    """人声：0.5-2.6s 且能量段 2-6 个；音乐：>3s 且段数多；其余为效果音。"""
    if dur > 3.0:
        return 'music'
    if 0.45 <= dur <= 2.8 and 2 <= nseg <= 7:
        return 'voice?'
    return 'fx'


def main():
    samples = load_samples()
    os.makedirs(OUT, exist_ok=True)
    rows = []
    for idx in sorted(samples):
        sig = trim(samples[idx])
        dur = len(sig) / SR_OKI
        if dur < 0.12:
            continue
        sm = envelope(sig)
        segs = segments(sm)
        kind = classify(dur, len(segs))
        peak = np.max(np.abs(sig)) or 1.0
        pcm = np.clip(sig / peak * 0.85 * 32767, -32768, 32767).astype('<i2')
        name = '%02X.wav' % (idx | 0x80)
        with wave.open(os.path.join(OUT, name), 'wb') as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(int(round(SR_OKI)))
            w.writeframes(pcm.tobytes())
        rows.append({
            'cmd': idx | 0x80, 'idx': idx, 'file': name,
            'dur': round(dur, 3), 'segs': len(segs), 'kind': kind,
            'onsets': [round(s * 0.02, 2) for s, _ in segs],
        })
    rows.sort(key=lambda r: (r['kind'] != 'voice?', r['dur']))
    json.dump(rows, open(JSON, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for r in rows:
        print('%02X  %5.2fs segs=%2d  %-6s %s' %
              (r['cmd'], r['dur'], r['segs'], r['kind'],
               ' '.join('%.2f' % t for t in r['onsets'])))
    print('\n合计 %d 条' % len(rows))
    from collections import Counter
    print(Counter(r['kind'] for r in rows))


if __name__ == '__main__':
    main()
