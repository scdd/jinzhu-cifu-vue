# -*- coding: utf-8 -*-
"""按命令字节导出 OKI 采样为 wav（6779Hz / 16bit / mono），供网页试听。
用法: python tools/export_cmd_wavs.py 9B AA
"""
import os, sys, wave
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from oki_match import load_samples, SR_OKI

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   'public', 'audio', 'oki')


def trim(sig, margin=0.03):
    peak = np.max(np.abs(sig))
    if peak <= 0:
        return sig
    idx = np.where(np.abs(sig) > peak * 0.02)[0]
    if len(idx) == 0:
        return sig
    m = int(margin * SR_OKI)
    return sig[max(0, idx[0] - m): min(len(sig), idx[-1] + m)]


def main(cmds):
    samples = load_samples()
    for c in cmds:
        v = int(c, 16)
        idx = v & 0x7F
        if idx not in samples:
            print('!! cmd %02X (idx %d) 无采样' % (v, idx))
            continue
        sig = trim(samples[idx])
        peak = np.max(np.abs(sig)) or 1.0
        pcm = np.clip(sig / peak * 0.85 * 32767, -32768, 32767).astype('<i2')
        path = os.path.join(OUT, '%02X.wav' % v)
        with wave.open(path, 'wb') as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(int(round(SR_OKI)))
            w.writeframes(pcm.tobytes())
        print('%02X.wav  %.3f s  %d samples' % (v, len(sig) / SR_OKI, len(sig)))


if __name__ == '__main__':
    main(sys.argv[1:] or ['99', '9A', '9B', '9C', '9D', 'AA', 'AB'])
