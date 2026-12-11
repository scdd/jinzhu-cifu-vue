import sys, re
p = sys.argv[1]
prev_t = None
for line in open(p, encoding='utf-8', errors='ignore'):
    s = line.strip()
    m = re.match(r'LAMP\s+([\d.]+)\s+([0-9A-Fa-f]{8})', s)
    if not m:
        if s.startswith(('START','SETSCORE','INJECT','IO','TAP','DONE')):
            print('##', s)
        continue
    t = float(m.group(1)); v = int(m.group(2), 16)
    b4b = (v >> 24) & 0xFF   # 4B : 8 disks
    b4a = (v >> 16) & 0xFF   # 4A : cells 16-23
    b49 = (v >> 8) & 0xFF    # 49 : cells 8-15
    b48 = v & 0xFF           # 48 : cells 0-7
    cells = ''.join('.' if ((b48, b49, b4a)[i // 8] >> (i % 8)) & 1 else '#' for i in range(24))
    disks = ''.join('.' if (b4b >> i) & 1 else 'O' for i in range(8))
    d = '' if prev_t is None else f'{(t-prev_t)*1000:6.0f}'
    print(f'{t:8.3f} {d:>6} |{cells}| |{disks}|')
    prev_t = t
