# -*- coding: utf-8 -*-
"""生成「全部 OKI 采样」对照页（public/_all_oki.html）。

8 个 bank 共 148 条，音频 8bit base64 内嵌（可离线 / 拷手机）。
bank 3 = 开机默认音库（真机录音 NCC 0.98+）；
bank 0/1/2 = 按键 P0.0 可切换的三套（xdata 0x0294 = (bank+1)%3）；
bank 4-7 = 此前漏扫的四套（0x4D67 的 %3 之外，可达性未知，最可能藏着双响炮）。
"""
import os, json, io, base64, wave

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OKI = os.path.join(ROOT, 'public', 'audio', 'oki')
ROWS = json.load(open(os.path.join(ROOT, '_all_oki.json'), encoding='utf-8'))
SR = 6779

NAMES = ['大三元', '小三元', '大四喜', '小四喜', '双响炮', '天女散花',
         '通通有奖', '开火车', '大满贯', '彩金', '大四喜', '恭喜你中彩金', '背景乐', '效果音', '其他']

# 真机听辨已确认的播报：(bank, cmd) → 名称
# 同一条 9C 在三个 bank 里是三句不同的话，必须带 bank 区分
KNOWN = {
    (3, 0x99): '大三元', (3, 0x9A): '小三元', (3, 0x9C): '小四喜',
    (3, 0x9D): '天女散花', (3, 0x9B): '开火车', (3, 0xAB): '通通有奖',
    (3, 0xAA): '大满贯',
    (0, 0x9C): '大四喜',
    (2, 0x9C): '恭喜你中彩金',
    (6, 0x85): '双响炮',
}


def wav8(path):
    """转 8bit 单声道 base64。>8s 的整段音乐抽半速率，体积减半、辨词无损。"""
    with wave.open(path, 'rb') as w:
        n = w.getnframes()
        raw = w.readframes(n)
    x = np.frombuffer(raw, dtype='<i2').astype(np.float64) / 32768.0
    sr = SR
    if len(x) / SR > 8.0:
        x = x[::2]
        sr = SR // 2
    u8 = np.clip(x * 127 + 128, 0, 255).astype('u1')
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as o:
        o.setnchannels(1)
        o.setsampwidth(1)
        o.setframerate(sr)
        o.writeframes(u8.tobytes())
    return 'data:audio/wav;base64,' + base64.b64encode(buf.getvalue()).decode()


def wave_html(path, npts=48):
    with wave.open(path, 'rb') as w:
        n = w.getnframes()
        raw = w.readframes(n)
    s = np.frombuffer(raw, dtype='<i2').astype(np.float64) / 32768.0
    hop = max(1, n // npts)
    vals = []
    for i in range(npts):
        seg = s[i * hop:(i + 1) * hop]
        vals.append(0.0 if len(seg) == 0 else float(np.sqrt(np.mean(seg ** 2))))
    mx = max(vals) or 1.0
    bars = ''.join('<i style="height:%.0f%%"></i>' % max(6, v / mx * 100) for v in vals)
    return '<div class="wave">%s</div>' % bars


def card(r):
    p = os.path.join(OKI, r['file'])
    preset = KNOWN.get((r['bank'], r['cmd']), '')
    key = '%d:%02X' % (r['bank'], r['cmd'])
    return (
        '<div class="card%(done)s" data-k="%(key)s">'
        '<div class="head"><b>%(c)02X</b><span class="dur">%(d).2fs</span>'
        '<button class="play" data-k="%(key)s">▶</button>'
        '<input class="tag" list="names" placeholder="填奖项名…" data-k="%(key)s"%(pv)s></div>'
        '%(w)s</div>' % {
            'key': key, 'c': r['cmd'], 'd': r['dur'],
            'w': wave_html(p),
            'done': ' preset' if preset else '',
            'pv': (' value="%s"' % preset) if preset else '',
        }
    )


def main():
    audio = {}
    sec = {}

    def bucket(name):
        sec.setdefault(name, [])
        return sec[name]

    for r in ROWS:
        audio['%d:%02X' % (r['bank'], r['cmd'])] = wav8(os.path.join(OKI, r['file']))
        if (r['bank'], r['cmd']) in KNOWN:
            bucket('已确认的奖名播报').append(r)
        elif r['bank'] == 3:
            if r['kind'] == 'voice?':
                bucket('bank 3 其余人声候选').append(r)
            elif r['kind'] == 'music':
                bucket('bank 3 整段音乐').append(r)
            else:
                bucket('bank 3 效果音').append(r)
        else:
            bucket('bank %d' % r['bank']).append(r)

    body = []
    body.append('<h2 class="bank">已确认的奖名播报<em>%d 条</em></h2>'
                '<div class="grid">%s</div>'
                % (len(sec.get('已确认的奖名播报', [])),
                   ''.join(card(r) for r in sec.get('已确认的奖名播报', []))))

    body.append('<h2 class="bank">开机默认音库 · bank 3（0xC0000，真机录音已证实）'
                '<em>%d 条</em></h2>'
                % sum(len(sec.get(k, [])) for k in
                      ('bank 3 其余人声候选', 'bank 3 整段音乐', 'bank 3 效果音')))
    for k in ('bank 3 其余人声候选', 'bank 3 整段音乐', 'bank 3 效果音'):
        if not sec.get(k):
            continue
        body.append('<h3>%s <em>%d</em></h3><div class="grid">%s</div>'
                    % (k.replace('bank 3 ', ''), len(sec[k]),
                       ''.join(card(r) for r in sec[k])))

    body.append('<h2 class="bank">按键 P0.0 可切换的三套音库（bank 0 / 1 / 2）'
                '<em>%d 条</em></h2>'
                % sum(len(sec.get('bank %d' % b, [])) for b in (0, 1, 2)))
    for b in (0, 1, 2):
        k = 'bank %d' % b
        if not sec.get(k):
            continue
        body.append('<h3>bank %d <em>%d</em></h3><div class="grid">%s</div>'
                    % (b, len(sec[k]), ''.join(card(r) for r in sec[k])))

    body.append('<h2 class="bank">此前漏扫的四套音库（bank 4–7，%d 条）'
                '<em>双响炮若存在只可能在这</em></h2>'
                % sum(len(sec.get('bank %d' % b, [])) for b in (4, 5, 6, 7)))
    for b in (4, 5, 6, 7):
        k = 'bank %d' % b
        if not sec.get(k):
            continue
        body.append('<h3>bank %d <em>%d</em></h3><div class="grid">%s</div>'
                    % (b, len(sec[k]), ''.join(card(r) for r in sec[k])))

    html = '''<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>金猪赐福 · 全部采样对照</title>
<style>
:root{--bg:#12100e;--fg:#f3ece2;--dim:#9a8f80;--line:#3a322a;--hot:#d8321f;--ok:#2f9e63}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
header{position:sticky;top:0;z-index:9;background:rgba(18,16,14,.97);border-bottom:1px solid var(--line);padding:10px 14px}
h1{margin:0 0 6px;font-size:16px;letter-spacing:.5px}
h1 small{color:var(--dim);font-weight:400;font-size:12px;margin-left:8px}
h2.bank{font-size:13px;margin:20px 14px 6px;padding:7px 10px;background:#1e1915;border-left:3px solid var(--hot);border-radius:4px;letter-spacing:.4px}
h2.bank em{font-style:normal;color:var(--hot);margin-left:8px}
h3{font-size:12px;color:var(--dim);font-weight:600;margin:12px 14px 6px}
h3 em{font-style:normal;color:var(--hot);margin-left:5px}
.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.btn{background:#241f1a;border:1px solid var(--line);color:var(--fg);border-radius:7px;padding:6px 11px;font-size:12px;cursor:pointer}
.btn.on{background:var(--hot);border-color:var(--hot);color:#fff}
.btn:active{transform:scale(.97)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:8px;padding:0 14px 6px}
.card{background:#1a1613;border:1px solid var(--line);border-radius:9px;padding:8px 10px}
.card.done,.card.preset{border-color:var(--ok)}
.head{display:flex;align-items:center;gap:8px}
.head b{font:600 15px/1 ui-monospace,monospace;color:var(--hot);min-width:30px}
.dur{color:var(--dim);font:12px ui-monospace,monospace;min-width:46px}
.play{width:30px;height:30px;border-radius:50%;border:1px solid var(--line);background:#241f1a;color:var(--fg);cursor:pointer;font-size:12px}
.play:active{background:var(--hot)}
.tag{flex:1;min-width:0;background:#100e0c;border:1px solid var(--line);border-radius:6px;color:var(--fg);padding:6px 8px;font-size:13px}
.tag:focus{outline:1px solid var(--hot)}
.wave{display:flex;align-items:flex-end;gap:1px;height:26px;margin-top:6px}
.wave i{flex:1;background:linear-gradient(180deg,#e0563c,#7a2a1c);border-radius:1px;min-height:2px}
footer{padding:14px;border-top:1px solid var(--line);margin-top:10px}
textarea{width:100%;height:150px;background:#100e0c;color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:8px;font:12px ui-monospace,monospace}
.hint{color:var(--dim);font-size:12px;margin:6px 0 10px}
</style></head><body>
<header>
<h1>全部 OKI 采样对照 <small id="prog">0 / @@TOTAL@@ 已标注</small></h1>
<div class="bar">
  <button class="btn" id="auto">▶ 连续播放</button>
  <button class="btn" id="stop">■ 停</button>
  <button class="btn" id="exp">导出标注</button>
  <button class="btn" id="clr">清空</button>
</div>
<div class="hint">点 ▶ 试听；听到某个奖名就填进右侧框。「连续播放」从头往下走，适合整体过一遍。</div>
</header>
<datalist id="names">@@OPTS@@</datalist>
@@BODY@@
<footer>
<textarea id="out" readonly placeholder="点「导出标注」后这里出现 JSON，复制发给我即可"></textarea>
</footer>
<script>
var A=@@AUDIO@@;
var KEY='jzcf_all_oki_tags';
var tags=JSON.parse(localStorage.getItem(KEY)||'{}');
var cards=[].slice.call(document.querySelectorAll('.card'));
var auto=false,idx=-1,cur=null;

function paint(){
  var n=0;
  cards.forEach(function(c){
    var k=c.dataset.k, inp=c.querySelector('.tag');
    if(c.classList.contains('preset')){ n++; return; }
    var t=tags[k];
    if(t){ inp.value=t; c.classList.add('done'); n++; }
    else { inp.value=''; c.classList.remove('done'); }
  });
  document.getElementById('prog').textContent=n+' / '+cards.length+' 已标注';
}
function play(k,cb){
  if(cur){cur.pause();cur=null;}
  var a=new Audio(A[k]); cur=a;
  a.onended=function(){ if(cb)cb(); };
  a.play(); return a;
}
document.querySelectorAll('.play').forEach(function(b){
  b.onclick=function(){ auto=false; syncAuto(); play(b.dataset.k); };
});
document.querySelectorAll('.tag').forEach(function(inp){
  inp.oninput=function(){
    var k=inp.dataset.k, v=inp.value.trim();
    if(v) tags[k]=v; else delete tags[k];
    localStorage.setItem(KEY,JSON.stringify(tags)); paint();
  };
});
function syncAuto(){ document.getElementById('auto').classList.toggle('on',auto); }
document.getElementById('auto').onclick=function(){
  auto=!auto; syncAuto();
  if(auto){ idx=-1; next(); }
};
document.getElementById('stop').onclick=function(){ auto=false; syncAuto(); if(cur)cur.pause(); };
function next(){
  if(!auto) return;
  idx++;
  if(idx>=cards.length){ auto=false; syncAuto(); return; }
  var c=cards[idx];
  c.scrollIntoView({block:'center',behavior:'smooth'});
  play(c.dataset.k,function(){ setTimeout(next,350); });
}
document.getElementById('exp').onclick=function(){
  var o={};
  cards.forEach(function(c){ var v=tags[c.dataset.k]; if(v)o[c.dataset.k]=v; });
  document.getElementById('out').value=JSON.stringify(o,null,1);
  document.getElementById('out').select();
};
document.getElementById('clr').onclick=function(){
  if(!confirm('清空全部标注？'))return;
  tags={}; localStorage.setItem(KEY,'{}'); paint();
};
paint();
</script></body></html>'''

    html = (html.replace('@@TOTAL@@', str(len(ROWS)))
                .replace('@@OPTS@@', ''.join('<option value="%s">' % n for n in NAMES))
                .replace('@@BODY@@', '\n'.join(body))
                .replace('@@AUDIO@@', json.dumps(audio, ensure_ascii=False)))
    out = os.path.join(ROOT, 'public', '_all_oki.html')
    io.open(out, 'w', encoding='utf-8').write(html)
    print('写出 %s  %.1f MB  采样 %d 条' % (out, len(html) / 1048576, len(ROWS)))


if __name__ == '__main__':
    main()
