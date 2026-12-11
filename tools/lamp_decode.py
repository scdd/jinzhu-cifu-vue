import sys, re
p = sys.argv[1]
prev = None
prev_t = None
rows = []
for line in open(p, encoding='utf-8', errors='ignore'):
    m = re.match(r'LAMP\s+([\d.]+)\s+([0-9A-Fa-f]{8})', line.strip())
    if not m: 
        if line.startswith(('START','SETSCORE','INJECT','IO')):
            print('##', line.strip())
        continue
    t = float(m.group(1)); v = int(m.group(2), 16)
    b7 = (v >> 24) & 0xFF; b8 = (v >> 16) & 0xFF; b9 = (v >> 8) & 0xFF; bf = v & 0xFF
    cells = [i for i in range(24) if not ((b7, b8, b9)[i // 8] >> (i % 8)) & 1]
    disks = [i for i in range(8) if not (bf >> i) & 1]
    rows.append((t, cells, disks))
print('frames', len(rows))
for t, cells, disks in rows:
    d = '' if prev_t is None else f'{(t-prev_t)*1000:7.1f}ms'
    print(f'{t:8.4f} {d:>9}  cells={cells}  disks={disks}')
    prev_t = t
