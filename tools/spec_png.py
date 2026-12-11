# -*- coding: utf-8 -*-
"""把 OKI 采样渲染成频谱图 PNG（供人眼判断人声/音乐）。"""
import sys, os, numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from oki_match import load_samples, SR_OKI

def spec(pcm, w=560, h=200, nfft=512):
    hop = max(1, (len(pcm)-nfft)//w) if len(pcm) > nfft else 1
    win = np.hanning(nfft)
    S = []
    for i in range(w):
        a = i*hop
        seg = pcm[a:a+nfft]
        if len(seg) < nfft: seg = np.pad(seg, (0, nfft-len(seg)))
        S.append(np.abs(np.fft.rfft(seg*win)))
    S = np.array(S).T  # freq x time
    S = 20*np.log10(S+1e-6)
    S = np.clip((S - (S.max()-70))/70, 0, 1)
    # 只画 0..4000Hz
    top = int(4000/(SR_OKI/2)*S.shape[0])
    S = S[:top][::-1]
    img = Image.fromarray((S*255).astype(np.uint8)).resize((w, h), Image.BILINEAR)
    return img.convert('RGB')

def main():
    idxs = [int(x, 16) for x in sys.argv[1:]]
    s = load_samples()
    imgs = []
    for i in idxs:
        if i not in s: continue
        pcm = s[i]
        img = spec(pcm)
        canvas = Image.new('RGB', (img.width, img.height+18), (255,255,255))
        canvas.paste(img, (0, 18))
        d = ImageDraw.Draw(canvas)
        d.text((4,4), '%02X  %.2fs' % (i, len(pcm)/SR_OKI), fill=(0,0,0))
        imgs.append(canvas)
    W = max(i.width for i in imgs); H = sum(i.height+6 for i in imgs)
    out = Image.new('RGB', (W, H), (255,255,255))
    y = 0
    for i in imgs:
        out.paste(i, (0, y)); y += i.height+6
    out.save('_spec.png')
    print('saved _spec.png', out.size)

if __name__ == '__main__':
    main()
