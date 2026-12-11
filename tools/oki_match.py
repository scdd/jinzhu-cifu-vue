# -*- coding: utf-8 -*-
"""OKI 采样与真机录音做「波形级」互相关，判定某采样是否真的被播放、在何时。
与 voice_match.py 的区别：不做包络，直接对带通后的波形做归一化互相关（NCC），
假阳性显著更少。
用法: python tools/oki_match.py f01 [f02 ...]
"""
import os, sys, wave, numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROM = os.path.join(ROOT, '_rom', 'jzcf_oki.bin')
BASE = 0xC0000
SR_OKI = 6779.44
SR_MIX = 12000.0          # 统一重采样率（保留语音频带，降计算量）
LOW, HIGH = 200.0, 3600.0

STEP = np.array([16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,
                 157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,
                 963,1060,1166,1282,1411,1552], dtype=np.int64)
IDX = np.array([-1,-1,-1,-1,2,4,6,8], dtype=np.int64)

def decode(buf):
    out = np.zeros(len(buf)*2, dtype=np.float64); s = 0; si = 0
    for k, byte in enumerate(buf):
        for j, sh in enumerate((4, 0)):
            nib = (byte >> sh) & 0x0F
            diff = ((nib & 7) * int(STEP[si])) >> 3
            s = s - diff if nib & 8 else s + diff
            s = max(-2048, min(2047, s))
            si += IDX[nib & 7]; si = max(0, min(48, si))
            out[k*2+j] = s
    return out

def be24(b, o):
    return (b[o] << 16) | (b[o+1] << 8) | b[o+2]

def load_samples():
    rom = open(ROM, 'rb').read()
    out = {}
    for idx in range(128):
        o = BASE + idx*8
        a = be24(rom, o) & 0x3FFFF
        b = be24(rom, o+3) & 0x3FFFF
        if b <= a or b > 0x40000:
            continue
        pcm = decode(rom[BASE+a:BASE+b])
        out[idx] = pcm
    return out

def read_wav(path):
    with wave.open(path, 'rb') as w:
        sr = w.getframerate(); raw = w.readframes(w.getnframes())
    x = np.frombuffer(raw, dtype='<i2').astype(np.float64)/32768.0
    return sr, x

def resample(x, a, b):
    n = int(len(x)*b/a)
    t = np.arange(n)*(a/b)
    i0 = np.clip(t.astype(np.int64), 0, len(x)-2)
    f = t - i0
    return x[i0]*(1-f) + x[i0+1]*f

def bandpass(x, sr):
    X = np.fft.rfft(x); fr = np.fft.rfftfreq(len(x), 1.0/sr)
    m = (fr >= LOW) & (fr <= HIGH)
    X = X*m
    return np.fft.irfft(X, len(x))

def ncc_scan(tpl, sig):
    """tpl 在 sig 中滑动，返回 (最大 NCC, 位置样本数)"""
    n = len(tpl) + len(sig)
    nfft = 1 << int(np.ceil(np.log2(n)))
    ft = np.fft.rfft(tpl, nfft); fs = np.fft.rfft(sig, nfft)
    cc = np.fft.irfft(np.conj(ft)*fs, nfft)[:len(sig)]
    # 局部能量归一化
    sq = sig**2
    cs = np.concatenate(([0.0], np.cumsum(sq)))
    L = len(tpl)
    e = cs[L:len(sig)+1] - cs[:len(sig)-L+1]
    e = np.sqrt(np.maximum(e, 1e-12))
    if len(e) < len(cc):
        cc = cc[:len(e)]
    v = cc/e
    k = int(np.argmax(v))
    return float(v[k]), k

def main():
    runs = sys.argv[1:] or sorted(f[:-4] for f in os.listdir(os.path.join(ROOT,'_fast')) if f.endswith('.wav'))
    out = {}
    samples = load_samples()
    print('采样条目 %d' % len(samples), file=sys.stderr)
    tpls = {}
    for idx, pcm in samples.items():
        if len(pcm)/SR_OKI < 0.35 or len(pcm)/SR_OKI > 4.0:
            continue
        y = resample(pcm, SR_OKI, SR_MIX)
        y = bandpass(y, SR_MIX)
        y = y - y.mean()
        nrm = np.linalg.norm(y)
        if nrm < 1e-9: continue
        tpls[idx] = y/nrm
    for run in runs:
        p = os.path.join(ROOT, '_fast', run+'.wav')
        sr, x = read_wav(p)
        x = resample(x, sr, SR_MIX)
        x = bandpass(x, SR_MIX)
        x = x - x.mean()
        res = []
        for idx, y in tpls.items():
            v, k = ncc_scan(y, x)
            res.append((v, idx, len(y)/SR_MIX, k/SR_MIX))
        res.sort(reverse=True)
        out[run] = [(round(v,3), idx, round(dur,2), round(t,2)) for v, idx, dur, t in res[:20]]
        print('\n== %s' % run)
        for v, idx, dur, t in res[:8]:
            print('   %.3f  idx=%02X  %.2fs  @ %6.2fs' % (v, idx, dur, t))
    import json
    json.dump(out, open(os.path.join(ROOT,'_oki_match.json'),'w'), indent=1)

if __name__ == '__main__':
    main()
