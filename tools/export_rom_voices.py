# -*- coding: utf-8 -*-
"""把 OKI ROM 采样导出为网页可用语音 public/audio/res/res_rom_*.wav。
- 去首尾静音（阈值 1% 峰值，留 40ms 余量）
- 峰值归一化到 -1.5 dBFS
- 保持 6779Hz 单声道 16bit（与 res_b3_* 系列一致）
用法: python tools/export_rom_voices.py mapping.json
mapping.json: { "金猪赐福": "b3_004", ... }
"""
import json
import sys
import wave

import numpy as np

SR = 6779
OUT_DIR = "public/audio/res"

def load_wav(path):
    w = wave.open(path, "rb")
    assert w.getframerate() == SR and w.getnchannels() == 1
    sig = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768
    w.close()
    return sig

def trim(sig, margin=0.04):
    peak = np.max(np.abs(sig))
    if peak <= 0:
        return sig
    mask = np.abs(sig) > peak * 0.01
    idx = np.where(mask)[0]
    if len(idx) == 0:
        return sig
    a = max(0, idx[0] - int(margin * SR))
    b = min(len(sig), idx[-1] + int(margin * SR))
    return sig[a:b]

def main():
    with open(sys.argv[1], encoding="utf-8") as f:
        mapping = json.load(f)
    for name, src in mapping.items():
        sig = trim(load_wav(f"_oki_scan/{src}.wav"))
        peak = np.max(np.abs(sig))
        if peak > 0:
            target = 10 ** (-1.5 / 20)  # -1.5 dBFS
            sig = sig * (target / peak)
            sig = np.clip(sig, -1, 1)
        key = "res_rom_" + src.replace("_", "")
        out = f"{OUT_DIR}/{key}.wav"
        w = wave.open(out, "wb")
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((sig * 32767).astype("<i2").tobytes())
        w.close()
        print(f"{name} <- {src}.wav -> {out} ({len(sig)/SR:.2f}s)")

if __name__ == "__main__":
    main()
