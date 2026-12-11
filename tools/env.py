import wave, sys, numpy as np
p = sys.argv[1]; t0=float(sys.argv[2]); t1=float(sys.argv[3])
hop=float(sys.argv[4]) if len(sys.argv)>4 else 0.10
w=wave.open(p,'rb'); sr=w.getframerate()
n=w.getnframes(); w.setpos(int(t0*sr)); x=np.frombuffer(w.readframes(int((t1-t0)*sr)),dtype='<i2').astype(np.float32)/32768.0; w.close()
h=int(hop*sr)
for i in range(0, len(x)-h, h):
    seg=x[i:i+h]
    rms=float(np.sqrt((seg**2).mean()))
    zc=float((np.abs(np.diff(np.sign(seg)))>0).mean())
    bar='#'*int(min(60, rms*300))
    print('%7.2f %6.4f %5.3f %s'%(t0+i/sr, rms, zc, bar))
