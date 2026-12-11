import glob, re, hashlib, sys
def timeline(p, t0=18.0, t1=34.0):
    buf={7:0,8:0,9:0,0xF:0}; out=[]
    for line in open(p):
        m=re.match(r'LW ([\d.]+) ([0-9A-F]{2}) ([0-9A-F]{2})',line)
        if not m: continue
        t=float(m.group(1)); a=int(m.group(2),16); v=int(m.group(3),16)
        if t<t0 or t>t1: continue
        buf[a]=v
        if a==0x0F:
            out.append((round((t-t0)*1000), buf[7], buf[8], buf[9], buf[0xF]))
    # 去重连续相同
    ded=[]
    for x in out:
        if not ded or ded[-1][1:]!=x[1:]: ded.append(x)
    return ded
sigs={}
for p in sorted(glob.glob('_cap2/c*.txt')):
    tl=timeline(p)
    key=hashlib.md5(str([x[1:] for x in tl]).encode()).hexdigest()[:8]
    sigs.setdefault(key,[]).append((p.split('\\')[-1], len(tl), tl[-1][0] if tl else 0))
for k,v in sorted(sigs.items(), key=lambda kv:-len(kv[1])):
    print(k, 'count=',len(v), [f'{a}({b}f,{c}ms)' for a,b,c in v][:6])
