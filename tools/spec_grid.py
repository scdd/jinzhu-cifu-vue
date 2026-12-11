# -*- coding: utf-8 -*-
import sys, os, numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from oki_match import load_samples, SR_OKI

def spec(pcm, w=440, h=150, nfft=512):
    if len(pcm) < nfft: pcm = np.pad(pcm, (0, nfft-len(pcm)))
    hop = max(1, (len(pcm)-nfft)//w)
    win = np.hanning(nfft)
    S = []
    for i in range(w):
        seg = pcm[i*hop:i*hop+nfft]
        if len(seg) < nfft: seg = np.pad(seg, (0, nfft-len(seg)))
        S.append(np.abs(np.fft.rfft(seg*win)))
    S = np.array(S).T
    S = 20*np.log10(S+1e-9)
    S = np.clip((S-(S.max()-65))/65, 0, 1)
    top = max(1, int(4000/(SR_OKI/2)*S.shape[0]))
    S = S[:top][::-1]
    return Image.fromarray((S*255).astype(np.uint8)).resize((w, h), Image.BILINEAR).convert('RGB')

def main():
    idxs = [int(x,16) for x in sys.argv[1:]]
    s = load_samples()
    cells = []
    for i in idxs:
        if i not in s:
            print('missing', hex(i)); continue
        pcm = s[i]
        img = spec(pcm)
        c = Image.new('RGB', (img.width, img.height+16), (255,255,255))
        c.paste(img, (0,16))
        ImageDraw.Draw(c).text((4,3), '%02X  %.2fs'%(i, len(pcm)/SR_OKI), fill=(0,0,0))
        cells.append(c)
    cols = 2
    rows = (len(cells)+1)//2
    W = 440*cols; H = (150+16)*rows
    out = Image.new('RGB', (W, H), (255,255,255))
    for k, c in enumerate(cells):
        out.paste(c, ((k%cols)*440, (k//cols)*(150+16)))
    out.save('_grid.png'); print('saved', out.size, 'n=', len(cells))

if __name__ == '__main__':
    main()
