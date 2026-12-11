# -*- coding: utf-8 -*-
"""真机录音指定区间频谱图（0-4kHz）。"""
import sys, wave, numpy as np
from PIL import Image, ImageDraw
p=sys.argv[1]; t0=float(sys.argv[2]); t1=float(sys.argv[3])
w=wave.open(p,'rb'); sr=w.getframerate(); w.setpos(int(t0*sr))
x=np.frombuffer(w.readframes(int((t1-t0)*sr)),dtype='<i2').astype(np.float64)/32768.0; w.close()
x=x-x.mean()
nfft=1024; hop=max(1,int(0.010*sr))     # 10ms
frames=[]; 
for a in range(0,len(x)-nfft,hop):
    frames.append(np.abs(np.fft.rfft(x[a:a+nfft]*np.hanning(nfft))))
S=np.array(frames).T
S=20*np.log10(S+1e-9)
S=np.clip((S-(S.max()-70))/70,0,1)
top=int(4000/(sr/2)*S.shape[0])
S=S[:top][::-1]
img=Image.fromarray((S*255).astype(np.uint8)).resize((1100,420),Image.BILINEAR).convert('RGB')
c=Image.new('RGB',(1100,452),(255,255,255)); c.paste(img,(0,32))
d=ImageDraw.Draw(c)
d.text((4,4),'%s  %.1f-%.1fs  (0-4kHz, 10ms/frame)'%(p.split('/')[-1].split('\\')[-1],t0,t1),fill=(0,0,0))
for k in range(int(t1-t0)+1):
    xx=int(k/(t1-t0)*1100)
    d.line([(xx,32),(xx,38)],fill=(255,0,0)); d.text((xx+2,20),str(int(t0+k)),fill=(200,0,0))
c.save('_specwav.png'); print('saved', c.size)
