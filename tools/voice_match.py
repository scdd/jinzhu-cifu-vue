# -*- coding: utf-8 -*-
"""
voice_match.py : 把 _fast/fXX.wav（真机整局实录）与 _oki_scan/*.wav（OKI ROM 全部解码采样）
做带通包络互相关，报告每局最匹配的采样与出现时刻。

用法：python tools/voice_match.py f01 f02 ...   （缺省扫描全部 _fast/f*.wav）
输出：每局 TOP 命中（>阈值）按时刻排序 + 未命中任何采样的静默段概要
"""
import os, re, sys, wave, json
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OKI_DIR = os.path.join(ROOT, '_oki_scan')
FAST_DIR = os.path.join(ROOT, '_fast')

TARGET_SR = 6779.44          # OKI 播放率（MAME okim6295 默认）
LOW, HIGH = 250.0, 3400.0    # 语音频带
ENV_HZ = 200                 # 包络降采样率
SMOOTH_S = 0.015             # 包络平滑窗

def read_wav(path):
    with wave.open(path, 'rb') as w:
        sr = w.getframerate(); n = w.getnframes(); ch = w.getnchannels(); sw = w.getsampwidth()
        raw = w.readframes(n)
    if sw == 2:
        x = np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768.0
    else:
        x = np.frombuffer(raw, dtype=np.uint8).astype(np.float32)
        x = (x - 128) / 128.0
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    return sr, x

def resample(x, sr_from, sr_to):
    if abs(sr_from - sr_to) < 1:
        return x
    dur = len(x) / sr_from
    n = int(dur * sr_to)
    t = np.arange(n) * (sr_from / sr_to)
    i0 = np.clip(t.astype(np.int64), 0, len(x) - 2)
    f = t - i0
    return x[i0] * (1 - f) + x[i0 + 1] * f

def bandpass(x, sr):
    X = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(len(x), 1.0 / sr)
    mask = (freqs >= LOW) & (freqs <= HIGH)
    # 过渡带（避免振铃）：简单线性滚降 80Hz
    roll = np.ones_like(freqs)
    lo = freqs < LOW + 80
    roll[lo] = np.clip((freqs[lo] - LOW + 80) / 160, 0, 1)
    hi = freqs > HIGH - 200
    roll[hi] = np.clip((HIGH + 200 - freqs[hi]) / 400, 0, 1)
    Xf = X * mask * roll
    y = np.fft.irfft(Xf, len(x))
    return y.astype(np.float32)

def envelope(x, sr):
    a = np.abs(x)
    k = max(1, int(SMOOTH_S * sr))
    c = np.convolve(a, np.ones(k, dtype=np.float32) / k, mode='same')
    # 降采样到 ENV_HZ
    step = sr / ENV_HZ
    n = int(len(c) / step)
    idx = (np.arange(n) * step).astype(np.int64)
    e = c[idx]
    e = e - e.mean()
    sd = e.std()
    return e / sd if sd > 1e-9 else e

def xcorr_peak(env_a, env_b):
    """a 在 b 中滑动匹配，返回 (归一化相关, 起始秒)。
    cc = irfft(conj(A)·B)：cc[m] = sum a[n]·b[n+m]，即 a 起点 = m（已实测校验）。"""
    n = len(env_a) + len(env_b)
    nfft = 1 << int(np.ceil(np.log2(n)))
    fa = np.fft.rfft(env_a, nfft)
    fb = np.fft.rfft(env_b, nfft)
    cc = np.fft.irfft(np.conj(fa) * fb, nfft)
    seg = cc[: len(env_b)]
    if len(seg) == 0:
        return 0.0, 0.0
    k = int(np.argmax(seg))  # 只认正相关（负相关是「响尾+静音」假象）
    win = env_b[k: k + len(env_a)]
    L = min(len(win), len(env_a))
    if L < len(env_a) // 2:
        return 0.0, k / ENV_HZ
    denom = np.linalg.norm(env_a[:L]) * np.linalg.norm(win[:L])
    val = float(np.dot(env_a[:L], win[:L]) / denom) if denom > 1e-9 else 0.0
    return val, k / ENV_HZ

def load_run_log(run):
    """从 _fast/fXX.txt 拿 START/INJECT/IDX55 时间"""
    out = {'start': None, 'inject': None, 'idx55_8': None}
    p = os.path.join(FAST_DIR, run + '.txt')
    if not os.path.exists(p):
        return out
    for line in open(p, encoding='utf-8', errors='ignore'):
        m = re.match(r'START abs=([\d.]+)', line)
        if m: out['start'] = float(m.group(1)); continue
        m = re.match(r'INJECT abs=([\d.]+)', line)
        if m: out['inject'] = float(m.group(1)); continue
        m = re.match(r'IDX55\s+-?\d+ ->\s+8 abs=([\d.]+)', line)
        if m and out['idx55_8'] is None: out['idx55_8'] = float(m.group(1)); continue
    return out

def main():
    runs = sys.argv[1:] if len(sys.argv) > 1 else sorted(
        f[:-4] for f in os.listdir(FAST_DIR) if f.endswith('.wav') and f[0] == 'f')
    # 载入全部采样包络
    samples = {}
    for f in sorted(os.listdir(OKI_DIR)):
        if not f.endswith('.wav'):
            continue
        name = f[:-4]
        sr, x = read_wav(os.path.join(OKI_DIR, f))
        x = resample(x, sr, TARGET_SR)
        x = bandpass(x, TARGET_SR)
        samples[name] = (len(x) / TARGET_SR, envelope(x, TARGET_SR))
    print(f'采样 {len(samples)} 条 / 局 {len(runs)} 局', file=sys.stderr)

    results = {}
    for run in runs:
        p = os.path.join(FAST_DIR, run + '.wav')
        if not os.path.exists(p):
            continue
        sr, x = read_wav(p)
        x = resample(x, sr, TARGET_SR)
        x = bandpass(x, TARGET_SR)
        env = envelope(x, TARGET_SR)
        log = load_run_log(run)
        hits = []
        for name, (dur, se) in samples.items():
            if dur < 0.30 or dur > 3.5:
                continue                     # 奖名语音长度范围
            val, pos = xcorr_peak(se, env)
            if val >= 0.50:
                hits.append((val, name, dur, pos))
        hits.sort(reverse=True)
        # 同名去重：保留每条采样的最高分
        results[run] = {'log': log, 'hits': hits}
        stop = log.get('idx55_8')
        print(f'\n== {run}  stop@{stop}s  dur={len(env)/ENV_HZ:.1f}s')
        for val, name, dur, pos in hits[:14]:
            after = '' if stop is None else ('停灯后' if pos >= stop - 0.2 else '停灯前')
            print(f'   {val:.2f}  {name}  ({dur:.2f}s) @ {pos:.1f}s {after}')
    json.dump({r: {'log': v['log'], 'hits': [(round(a,3), n, round(d,2), round(p,2)) for a,n,d,p in v['hits']]}
               for r, v in results.items()},
              open(os.path.join(ROOT, '_voice_probe', 'matches.json'), 'w'), indent=1)

if __name__ == '__main__':
    main()
