#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 MAME 实录（_capture/aN.wav + aN.txt）转成网页可直接回放的真机片段。

输出：
  public/audio/prize/<密钥>.wav   停灯后整段真机音频
  src/data/prizeReplay.json      逐帧灯位（真机 word 原样换算）

灯位映射（由 MAME 截图 _chase/jzcf/0000.png 与日志逐帧核对）：
  word bit0..23 -> CELLS[(20+i) % 24]；bit24..31 -> led40..led47（奖名圈）
"""
import json, os, re, wave
import numpy as np
from scipy.signal import butter, sosfiltfilt, fftconvolve

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAP = os.path.join(BASE, '_capture')
OUT_WAV = os.path.join(BASE, 'public', 'audio', 'prize')
OUT_JSON = os.path.join(BASE, 'src', 'data', 'prizeReplay.json')
VOICE = {
    '大三元': 'res_rom_b3002.wav',
    '小三元': 'res_rom_b3003.wav',
    '大四喜': 'res_rom_b3004.wav',
    '开火车': 'res_rom_b3007.wav',
    '双响炮': 'res_rom_b3008.wav',
    '通通有奖': 'res_rom_b3009.wav',
    '金猪赐福': 'res_rom_b3047.wav',
}

def read_wav(path):
    """兼容 MAME 被超时终止时 data 长度仍为 0 的 WAV 头。"""
    blob = open(path, 'rb').read()
    try:
        with wave.open(path, 'rb') as w:
            sr = w.getframerate(); ch = w.getnchannels(); sw = w.getsampwidth()
            raw = w.readframes(w.getnframes())
    except Exception:
        # RIFF 头固定 44 字节：fmt PCM 16bit mono @ 48000（MAME -wavwrite）
        sr = int.from_bytes(blob[24:28], 'little'); ch = int.from_bytes(blob[22:24], 'little')
        sw = int.from_bytes(blob[34:36], 'little') // 8
        raw = blob[44:]
    if sw == 2:
        x = np.frombuffer(raw[:len(raw) // sw * sw], dtype='<i2').astype(np.float32) / 32768.0
    else:
        x = np.frombuffer(raw, dtype=np.uint8).astype(np.float32) / 128.0 - 1.0
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    return sr, x

def write_wav(path, x, sr=44100):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    pcm = np.clip(x, -1, 1)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes((pcm * 32767).astype('<i2').tobytes())

def bandpass(x, sr, lo=250.0, hi=3400.0):
    sos = butter(3, [lo / (sr / 2), hi / (sr / 2)], btype='band', output='sos')
    return sosfiltfilt(sos, x).astype(np.float32)

def resample(x, src, dst):
    if src == dst: return x
    n = int(round(len(x) * dst / src))
    idx = np.linspace(0, len(x) - 1, n, endpoint=False)
    i0 = idx.astype(np.int64); f = idx - i0
    i1 = np.minimum(i0 + 1, len(x) - 1)
    return (x[i0] * (1 - f) + x[i1] * f).astype(np.float32)

def norm(x):
    n = np.linalg.norm(x)
    return x / n if n > 1e-9 else x

def ncc(seg, tmpl):
    """局部归一化的滑动相关系数（避免长音频里短语音被整体能量淹没）。"""
    m = len(tmpl)
    if m > len(seg): return np.array([0.0])
    num = fftconvolve(seg, tmpl[::-1], mode='valid')
    sq = np.concatenate(([0.0], np.cumsum(seg.astype(np.float64) ** 2)))
    energy = sq[m:] - sq[:-m]
    energy = np.maximum(energy, 1e-9)
    return num / np.sqrt(energy * float(np.dot(tmpl, tmpl)) + 1e-9)

def parse_log(path):
    lines = open(path, encoding='utf-8', errors='replace').read().splitlines()
    cfg = lines[0]
    start = next(float(l.split('=')[1]) for l in lines if l.startswith('START'))
    frames = []
    for l in lines:
        m = re.match(r'LAMP ([\d.]+) ([0-9A-F]{8})', l)
        if not m: continue
        t = float(m.group(1)); w = int(m.group(2), 16)
        a = (~w) & 0xffffffff
        outer = [(20 + i) % 24 for i in range(24) if a >> i & 1]
        inner = [i for i in range(8) if a >> (24 + i) & 1]
        frames.append((t, outer, inner))
    return cfg, start, frames

def find_stop(start, frames):
    """停特殊格：外圈只剩 bit8（对应 CELLS[4]）并稳定到下一次追逐"""
    for t, outer, inner in frames:
        if t - start >= 11.5 and outer == [4]:
            # 后面 0.25s 内仍保持只有该格
            later = [f for f in frames if t <= f[0] <= t + 0.25]
            if later and all(f[1] == [4] for f in later):
                return t
    return start + 12.4

def identify(audio, sr, stop):
    """在停灯后 3~11s 内找奖名语音，返回 (奖名, 相关系数, 时刻)"""
    seg = audio[int((stop + 2.0) * sr):int((stop + 12.0) * sr)]
    sg = bandpass(resample(seg, sr, 16000), 16000)
    best = []
    for name, fn in VOICE.items():
        vsr, v = read_wav(os.path.join(BASE, 'public', 'audio', 'res', fn))
        v = bandpass(resample(v, vsr, 16000), 16000)
        if len(v) > len(sg): continue
        c = ncc(sg, v)
        k = int(np.argmax(np.abs(c)))
        best.append((float(c[k]), name, stop + 2.0 + k / 16000.0))
    best.sort(reverse=True)
    return best

def main():
    os.makedirs(OUT_WAV, exist_ok=True)
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    out = {}
    for i in range(8):
        stem = f'a{i}'
        log = os.path.join(CAP, stem + '.txt')
        wavp = os.path.join(CAP, stem + '.wav')
        if not (os.path.exists(log) and os.path.exists(wavp)):
            print('SKIP', stem); continue
        cfg, start, frames = parse_log(log)
        stop = find_stop(start, frames)
        sr, audio = read_wav(wavp)
        dur = len(audio) / sr
        if stop + 14 > dur:
            print('WARN short', stem, dur, 'needed', stop + 14)
        t0 = max(0, stop - 0.35); t1 = min(dur, stop + 14.0)
        seg = audio[int(t0 * sr):int(t1 * sr)]
        # 峰值归一，避免不同采集增益差异
        peak = np.max(np.abs(seg)) or 1.0
        seg = seg * (0.89 / peak)
        hits = identify(audio, sr, stop)
        name, corr, at = hits[0][1], hits[0][0], hits[0][2]
        key = f'rom{i}'
        write_wav(os.path.join(OUT_WAV, key + '.wav'), resample(seg, sr, 44100), 44100)
        rel_frames = []
        for t, outer, inner in frames:
            if t < t0 or t > t1: continue
            # 时间对齐到音频片段起点
            rel_frames.append([round(t - t0, 4), outer, inner])
        out[key] = {
            'name': name, 'match': round(corr, 3), 'at': round(at - t0, 3),
            'alternatives': [{'name': n, 'corr': round(c, 3)} for c, n, _ in hits],
            'cfg': cfg, 'stop': round(stop, 3), 'duration': round(t1 - t0, 3),
            'frames': rel_frames,
        }
        print(f'{stem}: {name} corr={corr:.3f} at={at - t0:.2f}s '
              f'frames={len(rel_frames)} dur={t1 - t0:.2f}s')
    with open(OUT_JSON, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print('WROTE', OUT_JSON)

if __name__ == '__main__':
    main()
