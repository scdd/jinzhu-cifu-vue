# -*- coding: utf-8 -*-
"""对 OKI ROM 候选采样逐条双路识别：
1) grammar 模式：限定 10 个候选奖名（单字拆分）
2) 开放词表：看大致内容
用法: python tools/vosk_probe.py <采样名...>   例: b3_002 b3_003 ...
"""
import json
import sys
import wave

import numpy as np
from vosk import Model, KaldiRecognizer

SR_OKI = 6779
MODEL_DIR = r'C:\Users\Administrator\WorkBuddy\spaces\2026_12_07_19-09-54\vosk-model-small-cn-0.22'
NAMES = ['通通有奖', '双响炮', '大三元', '大四喜', '小三元', '金猪赐福',
         '彩金', '开火车', '天女散花', '欢迎光临']

def load16k(path):
    w = wave.open(path)
    sr = w.getframerate()
    sig = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').astype(np.float32) / 32768
    w.close()
    n16 = int(len(sig) * 16000 / sr)
    return np.interp(np.linspace(0, len(sig) - 1, n16), np.arange(len(sig)), sig)

def run(model, sig, grammar=None):
    w = wave.open('_voice_probe/_tmp_probe.wav', 'wb')
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
    w.writeframes((np.clip(sig, -1, 1) * 32767).astype('<i2').tobytes())
    w.close()
    if grammar:
        rec = KaldiRecognizer(model, 16000, json.dumps(grammar, ensure_ascii=False))
    else:
        rec = KaldiRecognizer(model, 16000)
    rec.SetWords(False)
    wf = wave.open('_voice_probe/_tmp_probe.wav')
    while True:
        d = wf.readframes(4000)
        if not d:
            break
        rec.AcceptWaveform(d)
    wf.close()
    return json.loads(rec.FinalResult()).get('text', '')

def main():
    model = Model(MODEL_DIR)
    gram = [' '.join(list(n)) for n in NAMES]
    results = {}
    for name in sys.argv[1:]:
        sig = load16k(f'_oki_scan/{name}.wav')
        # 音量归一
        p = np.max(np.abs(sig))
        if p > 0:
            sig = sig / p * 0.7
        g = run(model, sig, gram).replace(' ', '')
        o = run(model, sig)
        results[name] = {'grammar': g, 'open': o}
        print(f"{name}: grammar={g or '(空)'} | open={o or '(空)'}")
    with open('_voice_probe/vosk_probe.json', 'w', encoding='utf-8') as f:
        json.dump(results, f, ensure_ascii=False, indent=1)

if __name__ == '__main__':
    main()
