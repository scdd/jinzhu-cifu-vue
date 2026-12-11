# -*- coding: utf-8 -*-
"""生成「奖名播报对照」页：7 条 OKI 播报 + 时长 + 试听 + 真机核对勾选。
音频以 base64 内嵌，页面可离线/手机使用。
用法: python tools/gen_announce_check.py
"""
import base64, math, os, struct, wave

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.join(HERE, '..', 'public', 'audio', 'oki')
OUT = os.path.join(HERE, '..', 'public', '_announce.html')

SR = 6779

# cmd, 奖项, 时长(由 wav 读), 置信度, 依据
ROWS = [
    ('99', '大三元', 'confirmed', '你已真机确认 + 固件 0x5924'),
    ('9A', '小三元', 'confirmed', '你已真机确认 + 固件 0x5915'),
    ('9B', '大四喜', 'guess', '采样库顺序 99/9A/9B/9C 推定，待你确认'),
    ('9C', '小四喜', 'confirmed', '你已真机确认 + 固件 0x5906'),
    ('9D', '天女散花', 'confirmed', '你已真机确认 + 固件 0x5933/0x5965'),
    ('AA', '开火车', 'guess', '固件 0x2A14 → 0x58F7 推定，待你确认'),
    ('AB', '通通有奖', 'confirmed', '你已真机确认 + 固件 0x141E'),
]


def b64(cmd):
    with open(os.path.join(BASE, cmd + '.wav'), 'rb') as f:
        return base64.b64encode(f.read()).decode('ascii')


def info(cmd):
    w = wave.open(os.path.join(BASE, cmd + '.wav'))
    n, sr = w.getnframes(), w.getframerate()
    s = [x / 32768.0 for x in struct.unpack('<%dh' % n, w.readframes(n))]
    hop = int(sr * 0.02)
    env = [math.sqrt(sum(x * x for x in s[i:i + hop]) / hop) for i in range(0, len(s) - hop, hop)]
    mx = max(env) or 1
    return round(n / sr, 3), [round(v / mx, 3) for v in env][:120]


BG = {'confirmed': ('#067647', '#dcfae6', '已确认'),
      'guess': ('#b54708', '#fef0c7', '待确认')}

cards = []
for cmd, name, lvl, why in ROWS:
    dur, _ = info(cmd)
    fg, bg, tag = BG[lvl]
    cards.append(f"""
<div class="row" data-cmd="{cmd}">
  <button class="play" data-id="a{cmd}">▶</button>
  <div class="mid">
    <div class="nm">{name} <span class="cmd">0x{cmd}</span></div>
    <div class="why">{why}</div>
  </div>
  <div class="dur">{dur:.2f}s</div>
  <span class="tag" style="color:{fg};background:{bg}">{tag}</span>
  <audio id="a{cmd}" preload="auto" src="data:audio/wav;base64,{b64(cmd)}"></audio>
</div>""")

HTML = """<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>奖名播报对照</title>
<style>
*{box-sizing:border-box}
body{margin:0;padding:18px 14px 40px;background:#f7f8fa;color:#101828;
 font:15px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;max-width:620px;margin:0 auto}
h1{font-size:19px;margin:0 0 4px}
.sub{color:#667085;font-size:13px;margin-bottom:16px}
.card{background:#fff;border:1px solid #e4e7ec;border-radius:12px;padding:6px 12px;margin-bottom:14px}
h2{font-size:13px;color:#344054;font-weight:600;margin:16px 0 8px}
button{font:inherit;border:1px solid #d0d5dd;background:#fff;color:#101828;
 border-radius:8px;cursor:pointer}
button:active{transform:scale(.97)}
.row{display:grid;grid-template-columns:40px 1fr auto;gap:2px 10px;
 align-items:center;padding:10px 0;border-bottom:1px solid #f2f4f7}
.row:last-child{border:0}
.play{width:40px;height:40px;border-radius:50%;padding:0;font-size:12px;
 grid-row:1/3;background:#101828;color:#fff;border-color:#101828}
.nm{font-size:15px;font-weight:600}
.cmd{font-family:ui-monospace,Menlo,monospace;font-size:12px;color:#667085;font-weight:400}
.why{grid-column:2/4;color:#667085;font-size:12px;line-height:1.45}
.dur{color:#475467;font-size:13px;font-variant-numeric:tabular-nums;text-align:right}
.tag{grid-column:2/4;justify-self:start;font-size:11px;padding:1px 7px;border-radius:4px}
.note{background:#fffaeb;border:1px solid #fedf89;color:#93370d;
 border-radius:8px;padding:10px 12px;font-size:13px;margin-top:12px}
ol{padding-left:20px;margin:4px 0 0}
li{margin-bottom:6px;font-size:13.5px;color:#344054}
.gap{background:#fff;border:1px dashed #d0d5dd;border-radius:10px;
 padding:10px 12px;font-size:13px;color:#475467;margin-top:8px}
</style></head><body>

<h1>奖名播报对照</h1>
<div class="sub">全机 7 条 OKI 播报 · 采样索引 = 命令 &amp; 0x7F · bank 0xC0000</div>

<div class="card">__CARDS__
</div>

<div class="note">
<b>还缺两条：</b>面板上的<b>彩金</b>和<b>双响炮</b>在固件里找不到奖名采样
（0x563E 只发 0x88/0x8B/0x89 三个效果音）。如果真机上它们其实有播报，
说明我漏了命令，请告诉我它念的是什么。
</div>

<h2>真机核对（1 分钟）</h2>
<ol>
  <li>打一局<b>大四喜</b>，听开头那句是不是 0x9B。</li>
  <li>打一局<b>开火车</b>，听开头那句是不是 0xAA。</li>
  <li>顺便打<b>彩金 / 双响炮</b>，听有没有人声、念的是什么。</li>
</ol>

<script>
document.querySelectorAll('.play').forEach(function(b){
  b.onclick = function(){
    document.querySelectorAll('audio').forEach(function(a){ a.pause(); a.currentTime = 0; });
    var a = document.getElementById(b.dataset.id);
    a.play();
    b.textContent = '■';
    a.onended = function(){ b.textContent = '▶'; };
  };
});
</script>
</body></html>"""

with open(OUT, 'w', encoding='utf-8') as f:
    f.write(HTML.replace('__CARDS__', ''.join(cards)))
print('written', os.path.abspath(OUT))
