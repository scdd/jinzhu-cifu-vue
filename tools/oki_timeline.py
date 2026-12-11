# -*- coding: utf-8 -*-
"""把一局真机录音翻译成「哪条采样在什么时候响」的时间轴（同一模板可多次命中）。"""
import os, sys, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from oki_match import load_samples, read_wav, resample, bandpass, SR_OKI, SR_MIX

def all_peaks(tpl, sig, thr=0.80, min_gap=0.4):
    n = len(tpl) + len(sig)
    nfft = 1 << int(np.ceil(np.log2(n)))
    ft = np.fft.rfft(tpl, nfft); fs = np.fft.rfft(sig, nfft)
    cc = np.fft.irfft(np.conj(ft)*fs, nfft)[:len(sig)]
    sq = sig**2
    cs = np.concatenate(([0.0], np.cumsum(sq)))
    L = len(tpl)
    e = cs[L:len(sig)+1] - cs[:len(sig)-L+1]
    e = np.sqrt(np.maximum(e, 1e-12))
    cc = cc[:len(e)]
    v = cc/e
    gap = int(min_gap*SR_MIX)
    out = []
    i = 0
    while i < len(v):
        if v[i] < thr:
            i += 1; continue
        j = min(len(v), i+gap)
        k = i + int(np.argmax(v[i:j]))
        out.append((float(v[k]), k/SR_MIX))
        i = k + gap
    return out

def main():
    run = sys.argv[1]; thr = float(sys.argv[2]) if len(sys.argv) > 2 else 0.80
    samples = load_samples()
    tpls = {}
    for idx, pcm in samples.items():
        d = len(pcm)/SR_OKI
        if d < 0.35 or d > 4.0: continue
        y = bandpass(resample(pcm, SR_OKI, SR_MIX), SR_MIX)
        y = y - y.mean(); n = np.linalg.norm(y)
        if n > 1e-9: tpls[idx] = y/n
    sr, x = read_wav(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), '_fast', run+'.wav'))
    x = bandpass(resample(x, sr, SR_MIX), SR_MIX); x = x - x.mean()
    hits = []
    for idx, y in tpls.items():
        for v, t in all_peaks(y, x, thr):
            hits.append((t, v, idx, len(y)/SR_MIX))
    hits.sort()
    for t, v, idx, d in hits:
        print('%7.2f  %02X  %.2f  %.3f' % (t, idx, d, v))

if __name__ == '__main__':
    main()
