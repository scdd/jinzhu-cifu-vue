import sys, re
p = sys.argv[1]
start = float(sys.argv[2]) if len(sys.argv) > 2 else 0.0
end = float(sys.argv[3]) if len(sys.argv) > 3 else 1e9
buf = {7: 0x00, 8: 0x00, 9: 0x00, 0xF: 0x00}
prev_t = None
prev_key = None
out = []
snd = []
for line in open(p, encoding='utf-8', errors='ignore'):
    s = line.strip()
    if s.startswith(('START', 'INJECT', 'DONE')):
        out.append(('EV', 0, s)); continue
    m = re.match(r'LW\s+([\d.]+)\s+([0-9A-F]{2})\s+([0-9A-F]{2})', s)
    if not m:
        m2 = re.match(r'SND\s+([\d.]+)\s+([0-9A-F]{2})\s+(\d)(\d)(\d)', s)
        if m2:
            t = float(m2.group(1))
            if start <= t <= end and (not snd or snd[-1][0] != t or snd[-1][1] != m2.group(2)):
                snd.append((t, m2.group(2), m2.group(3) + m2.group(4) + m2.group(5)))
        continue
    t = float(m.group(1)); a = int(m.group(2), 16); v = int(m.group(3), 16)
    if t < start or t > end: continue
    buf[a] = v
    if a == 0x0F:
        cells = ''.join('O' if ((buf[7], buf[8], buf[9])[i // 8] >> (i % 8)) & 1 else '.' for i in range(24))
        disks = ''.join('O' if (buf[0xF] >> i) & 1 else '.' for i in range(8))
        key = (cells, disks)
        out.append(('L', t, f'|{cells}| |{disks}|'))
for t, v, pre in snd:
    print(f'## SND {t:9.4f} {v} pre={pre}')
for kind, t, s in out:
    if kind == 'EV':
        print('##', s); prev_t = None
    else:
        d = '' if prev_t is None else f'{(t-prev_t)*1000:6.1f}'
        print(f'{t:9.4f} {d:>7} {s}')
        prev_t = t
