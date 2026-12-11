#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从 MAME 自然奖局实录（_fast）生成网页可回放的「真机实例」。

每局包含：停灯后的整段音频（含演出、奖名播报、中奖曲）与逐帧灯位。
不做任何合成、插值或臆造，只按真机时间轴原样回放。
"""
import json, os, re, wave
import numpy as np
from build_prize_replay import read_wav, resample, write_wav

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAST = os.path.join(BASE, '_fast')
OUT_WAV = os.path.join(BASE, 'public', 'audio', 'prize')
OUT_JSON = os.path.join(BASE, 'src', 'data', 'prizeReplay.json')

# 每个奖种对应一局真实 MAME 实录。分类依据为实录里停灯后持续点亮的格数：
# 3 格=三元 / 4 格=四喜 / 12 格=通通有奖 / 23 格全盘=金猪赐福 / 其余为对应演出变体。
RUNS = {
    '大三元':   'f20',
    '小三元':   'f26',
    '大四喜':   'f14',
    '通通有奖': 'f01',
    '金猪赐福': 'f10',
    '双响炮':   'f07',
    '开火车':   'f16',
    '彩金':     'f0',
}

def parse(name):
    lines = open(os.path.join(FAST, name + '.txt'), encoding='utf-8', errors='replace').read().splitlines()
    start = next(float(l.split('=')[1]) for l in lines if l.startswith('START'))
    frames = []
    for l in lines:
        m = re.match(r'LAMP ([\d.]+) ([0-9A-F]+) n55=(\d+)', l)
        if not m: continue
        t = float(m.group(1)); w = int(m.group(2), 16); a = (~w) & 0xffffffff
        outer = [(20 + i) % 24 for i in range(24) if a >> i & 1]
        inner = [i for i in range(8) if a >> (24 + i) & 1]
        frames.append([t, outer, inner])
    return start, frames

def find_stop(start, frames):
    for t, outer, inner in frames:
        if t - start >= 11.5 and outer == [4]:
            later = [f for f in frames if t <= f[0] <= t + 0.25]
            if later and all(f[1] == [4] for f in later):
                return t
    return start + 12.4

def main():
    os.makedirs(OUT_WAV, exist_ok=True)
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    out = {}
    used = {}
    for prize, run in RUNS.items():
        if run in used:
            print('WARN same run', run, used[run], prize)
        used[run] = prize
        start, frames = parse(run)
        stop = find_stop(start, frames)
        sr, audio = read_wav(os.path.join(FAST, run + '.wav'))
        dur = len(audio) / sr
        t0 = stop + 0.6
        t1 = min(dur - 0.1, stop + 20.0)
        seg = audio[int(t0 * sr):int(t1 * sr)]
        peak = float(np.max(np.abs(seg))) or 1.0
        seg = seg * (0.89 / peak)
        key = 'p' + str(len(out))
        write_wav(os.path.join(OUT_WAV, key + '.wav'), resample(seg, sr, 44100), 44100)
        rel = []
        for t, outer, inner in frames:
            if t < t0 or t > t1: continue
            rel.append([round(t - t0, 4), outer, inner])
        out[prize] = {
            'key': key, 'run': run, 'source': f'_fast/{run}.txt + {run}.wav',
            'stop': round(stop, 4), 'duration': round(t1 - t0, 3), 'frames': rel,
        }
        print(f'{prize:6s} <- {run:4s} stop={stop - start:5.2f}s '
              f'dur={t1 - t0:5.2f}s frames={len(rel)}')
    with open(OUT_JSON, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print('WROTE', OUT_JSON)

if __name__ == '__main__':
    main()
