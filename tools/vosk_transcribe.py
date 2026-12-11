# -*- coding: utf-8 -*-
"""vosk 离线中文转写：用于识别 OKI ROM 采样的奖名内容。
用法:
  python tools/vosk_transcribe.py <wav|目录|@batch.json> [--model vosk-model-small-cn-0.22]
  python tools/vosk_transcribe.py --batches   # 转写全部 5 个拼接批次
拼接批次按 batches.json 的时间轴切分结果（间隔 1.1s 静音）。
"""
import argparse
import json
import os
import sys
import wave

from vosk import Model, KaldiRecognizer

RATE = 16000
GAP = 1.0  # 切分静音阈值(秒)

def transcribe(path, model):
    wf = wave.open(path, "rb")
    if wf.getnchannels() != 1 or wf.getsampwidth() != 2:
        raise SystemExit("需要 16bit 单声道 wav: " + path)
    rate = wf.getframerate()
    rec = KaldiRecognizer(model, rate)
    rec.SetWords(True)
    results = []
    while True:
        data = wf.readframes(8000)
        if len(data) == 0:
            break
        if rec.AcceptWaveform(data):
            j = json.loads(rec.Result())
            if j.get("text"):
                results.append(j)
    j = json.loads(rec.FinalResult())
    if j.get("text"):
        results.append(j)
    wf.close()
    return results

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("inputs", nargs="*")
    ap.add_argument("--model", default="vosk-model-small-cn-0.22")
    ap.add_argument("--batches", action="store_true")
    args = ap.parse_args()

    if not os.path.isdir(args.model):
        sys.exit("模型目录不存在: " + args.model)
    model = Model(args.model)

    out = {}
    if args.batches:
        with open("_voice_probe/batches.json", encoding="utf-8") as f:
            batches = json.load(f)
        # batches.json: {batch_file: [name, ...]} 按序拼接、间隔 1.1s 静音
        # 对拼接 wav 做能量切分，按顺序配对名字
        import numpy as np
        for bf, names in batches.items():
            p = os.path.join("_voice_probe", bf)
            if not os.path.exists(p):
                print("缺少", p)
                continue
            print("== 转写", bf, f"({len(names)} 条) ...")
            wf = wave.open(p, "rb")
            rate = wf.getframerate()
            raw = wf.readframes(wf.getnframes())
            wf.close()
            sig = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768
            # 10ms 帧能量 → 静音切分（间隔 >= 0.8s 视为分隔）
            fl = rate // 100
            nf = len(sig) // fl
            fr = sig[: nf * fl].reshape(nf, fl)
            rms = np.sqrt((fr ** 2).mean(axis=1))
            voiced = rms > 0.02
            segs = []
            i = 0
            while i < nf:
                if voiced[i]:
                    j = i
                    while j < nf and not (all(not voiced[k] for k in range(j, min(j + 80, nf)))):
                        j += 1
                    segs.append((i * 0.01, j * 0.01))
                    i = j
                else:
                    i += 1
            # 合并间隔 < 0.8s 的段
            merged = []
            for s, e in segs:
                if merged and s - merged[-1][1] < 0.8:
                    merged[-1] = (merged[-1][0], e)
                else:
                    merged.append((s, e))
            print(f"  能量切分出 {len(merged)} 段")
            if len(merged) != len(names):
                print("  !! 段数与名字数不一致，仅按可配对部分处理")
            # 逐段抽出音频转写
            for k, (s, e) in enumerate(merged):
                name = names[k] if k < len(names) else f"seg{k}"
                a, b = int(s * rate), int(e * rate)
                tmp = "_voice_probe/_tmp_seg.wav"
                w2 = wave.open(tmp, "wb")
                w2.setnchannels(1)
                w2.setsampwidth(2)
                w2.setframerate(rate)
                w2.writeframes((sig[a:b] * 32767).astype("<i2").tobytes())
                w2.close()
                res = transcribe(tmp, model)
                txt = " ".join(seg["text"] for seg in res).strip()
                out[name] = txt or "(未识别)"
                print(f"  {name} [{s:.1f}-{e:.1f}s]: {out[name]}")
    else:
        for p in args.inputs:
            print("== 转写", p, "...")
            res = transcribe(p, model)
            txts = [seg["text"] for seg in res]
            out[p] = txts
            print("  ", txts)

    with open("_voice_probe/asr_results.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("结果已写入 _voice_probe/asr_results.json")

if __name__ == "__main__":
    main()
