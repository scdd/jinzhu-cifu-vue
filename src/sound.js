/*
 * 原版《金猪赐福》音频引擎（v3）
 * -----------------------------
 * 所有素材都来自原版机台，分两类：
 *
 *  1) OKI MSM6295 ADPCM 芯片 ROM（jzcf_oki.bin）—— 音乐与结果音
 *     按芯片采样表（每项 8 字节：start/stop 各 24 位）逐采样解码，
 *     采样率 = clock/132 = 6779.44 Hz，高半字节优先。
 *     归属关系由 MAME 运行时对 OKI ROM 空间的「读 tap」反向验证。
 *
 *  2) AY-3-8910A PSG —— 短促音效（投币 / 下注 / 比倍）
 *     由 CPU 实时合成，ROM 中不存在，只能取自 MAME 实录。
 *     依据：这些事件发生时 OKI 读 tap 完全静默（无任何 ROM 读取）。
 *
 * 原机真实流程（实测确认，勿按常识臆改）：
 *   按下开始
 *     → 跑灯曲 b1_s004（采样长 5.16s，机台实际约 4.5s 处掐断）
 *     → 前导音 b3_s033（约 1.5s，短采样反复触发）
 *     → 专属结果音效 0.5~2.3s   ← 停在哪格就播哪个，中奖/未中奖都播
 *     → 静默约 0.6s
 *     → 中奖曲（仅中奖时，单采样完整播放 19~25s）
 *
 * 中央奖（跑灯停在中奖格）实测多出两段，来自 MAME 实录（-wavwrite）：
 *   停灯瞬间连响两声提示音 —— stop_ding.wav
 *   → 演出期是声音板经 UART 发出的固定音频：三局 _show/s*.wav 带时移包络相关
 *     0.59–0.80，差别只来自各局停灯时刻。因此演出直接播放真机录音切片
 *     center_show.wav（31.70–40.20s），不再用 778Hz 方波合成冒充。
 *     playTick 仍保留，但只记录灯步节拍供自动化核对（logOnly），不发声。
 *
 * 其它已确证的原机行为：
 *   - 有分数待机时完全静音；仅 CREDIT = 0 的演示模式播演示曲，且不循环
 *   - 未下注按开始、分数不足按键：无声（原机没有错误提示音）
 *   - 未中奖：没有失败音（但仍有结果音效）
 *   - 8 个下注键音效完全相同
 */

/* 资源基址：跟随部署路径（本地根路径与 GitHub Pages 子路径 /jinzhu-cifu-vue/ 均适配）。
 * 不能写 '/audio/...' 绝对路径 —— Pages 子路径下会解析到域名根导致 404（无声问题）。 */
const AUDIO_BASE = (() => {
  let p = window.location.pathname
  if (!p.endsWith('/')) p += '/'
  return p
})()
const U = (rel) => AUDIO_BASE + rel

const URLS = {
  attract: U('audio/attract.wav'),   // 演示曲（CREDIT=0 才播，不循环）
  spin: U('audio/spin.wav'),         // 跑灯曲 A（b1_s004）
  spin2: U('audio/spin2.wav'),       // 跑灯曲 B（b1_s003）
  lead: U('audio/lead.wav'),         // 停灯前导音（b3_s033）
  winA: U('audio/win_a.wav'),        // 中奖曲 1（b1_s002 22.37s）
  winB: U('audio/win_b.wav'),        // 中奖曲 2（b2_s001 21.83s）
  winC: U('audio/win_c.wav'),        // 中奖曲 3（b0_s001 19.20s）
  winD: U('audio/win_d.wav'),        // 中奖曲 4（b0_s002 19.20s）
  winE: U('audio/win_e.wav'),        // 中奖曲 5（b4_s001 25.35s）
  coin: U('audio/coin.wav'),         // 投币（AY 实录）
  bet: U('audio/bet.wav'),           // 下注（AY 实录）
  double: U('audio/double.wav'),     // 比倍（AY 实录）
  stopDing: U('audio/stop_ding.wav'),   // 停灯「叮」（原机实录，0.28s）
  // 中央奖演出段的整段实录（原机 26.0–35.0s）。演出已改为逐灯步触发 playTick，
  // 这里保留仅供比对试听，不进预载列表（省 866KB）。
  centerCue: U('audio/center_cue.wav'),
  // 真机 MAME 录音 _show/s1.wav 的 31.70–40.20s：中央奖灯位演出全程。
  // 与逐灯步合成的 playTick 不同，这是声音板实际发出的音频（三局交叉相关 0.59–0.80，
  // 只有几帧停灯时刻差异），因此演出改播这段真机音频，playTick 仅保留节拍日志。
  centerShow: U('audio/center_show.wav'),
  // 8 个奖种各一段 MAME 自然奖局实录（停灯后 19.4s：演出 + 播报 + 中奖曲）
  prize0: U('audio/prize/p0.wav'),
  prize1: U('audio/prize/p1.wav'),
  prize2: U('audio/prize/p2.wav'),
  prize3: U('audio/prize/p3.wav'),
  prize4: U('audio/prize/p4.wav'),
  prize5: U('audio/prize/p5.wav'),
  prize6: U('audio/prize/p6.wav'),
  prize7: U('audio/prize/p7.wav'),
}

/*
 * 图案 → 专属结果音效（b3_s043..b3_s051）
 *
 * 判定方法（两条独立证据交叉）：
 *  1) 只押第 1 门（BAR）连打 40 局，录音后用包络互相关锁定每局实际播放的采样；
 *     结果只出现 s044/s045/s046/s047/s048/s049，s050/s051 极罕见
 *     —— 与“BAR(50/120)、海狮(20-40) 出现概率最低”完全吻合。
 *  2) 把整段语音采样按语音性筛选后拼接，逐条转写：
 *        s043 通通有奖   s044 苹果   s045 橙子(听作“菊子”)
 *        s046 茄子(听作“迷蒙”)      s047 铃铛(听作“叮咚”)
 *        s048 西瓜(听作“蜜瓜”)      s049 星星(听作“双溪”)
 *        s050 海狮(听作“99”)        s051 BAR(听作“爸”)
 *  两路证据都指向同一顺序：s044..s051 = 图案 8 → 1（即下注键从右到左）。
 *
 * 原机行为：停在哪一格就播哪个名称，中奖与未中奖都播。
 */
export const RES_SYM = {
  apple: 'res_044',      // 图案 8
  orange: 'res_045',     // 图案 7
  eggplant: 'res_046',   // 图案 6
  bell: 'res_047',       // 图案 5
  watermelon: 'res_048', // 图案 4
  star: 'res_049',       // 图案 3
  seal: 'res_050',       // 图案 2
  bar: 'res_051',        // 图案 1
}
/*
 * 比倍语音（OKI b3 bank，与结果音效同一语音库）
 *
 * 判定依据：把 b3 bank 全部 0.3~1.1s 采样按序拼接成一条长音频转写，
 * 前 13 条依次读出「一 二 三 四 五 六 七 八 九 十 十一 十二 十三」，
 * 紧接其后两条读出「大」「小」，再往后一条为「拜拜」。
 * 其中 b3_s017 单独转写不稳，降速 0.72 倍后连读三次，第三次明确读出「小」。
 *
 *   s001..s013 = 点数 1~13（开牌后播报）
 *   s016 = 大      s017 = 小      s021 = 拜拜（收分离场）
 */
export const DOUBLE_VOICE = { high: 'res_016', low: 'res_017', bye: 'res_021' }
/** 点数 → 语音键（1~13） */
export function cardVoice(n) {
  const i = Math.max(1, Math.min(13, Math.round(n)))
  return 'res_' + String(i).padStart(3, '0')
}

export const RES_SYM_CONFIRMED = ['apple', 'orange', 'eggplant', 'bell', 'watermelon', 'star', 'seal', 'bar']
export const RES_SYM_NOTE =
  '8 个名称音效按「图案 8→1」对应 res_044→res_051（录音包络互相关 + 语音转写双重验证）。'

/**
 * 特殊奖名称播报（真机 OKI ROM 采样，_oki_scan 解码 + vosk grammar 识别 + 云 ASR 双重验证）：
 *   通通有奖(b3_009「奖」) / 双响炮(b3_008「炮」) / 大三元(b3_002「大」+α组13局独占)
 *   大四喜(b3_004「四」+β组11局独占) / 小三元(b3_003「元」) / 开火车(b3_007「车」+f01独占)
 *   金猪赐福(b3_047「金猪」，vosk 4/5 稳定 + 云ASR「荆州」≈金猪)
 * 注意：PC 包语音库与真机 ROM 是两套不同录音（时长相近但波形无关），真机优先用 ROM 采样。
 * 天女散花/欢迎光临：ROM 候选 b3_017(响/花)/b3_046(临) 证据不足，暂保留 PC 包已确认内容的录音。
 * 彩金：ROM 里未找到名称语音（可能原机就不播），保持静默接中奖曲。
 */
export const RES_PRIZE = {
  通通有奖: 'res_rom_b3009',  // 真机 b3_009（0.56s，4音节）
  双响炮: 'res_rom_b3008',    // 真机 b3_008（0.50s）
  大三元: 'res_rom_b3002',    // 真机 b3_002（0.50s）
  大四喜: 'res_rom_b3004',    // 真机 b3_004（0.49s）
  小三元: 'res_rom_b3003',    // 真机 b3_003（0.47s）
  开火车: 'res_rom_b3007',    // 真机 b3_007（0.66s）
  金猪赐福: 'res_rom_b3047',  // 真机 b3_047（0.79s，4音节）
  天女散花: 'res_b3_029',     // PC 包（真机候选 b3_017 未定论）
  欢迎光临: 'res_b3_024',     // PC 包（真机候选 b3_046 未定论）
}

/**
 * 分级结果音（仅在普通局按奖级兜底时使用）。
 * 注意：这些不是奖名播报 —— res_055 实测是「小猫变身」之类的台词，
 * 中央奖如果拿它当「大奖档」会播错内容。
 */
export const RES_SPECIAL = {
  jackpot: 'res_052',
  big: 'res_055',
  mid: 'res_054',
}

let ctx = null
let master = null
const buffers = {}
const pending = {}
let loadingAll = null
let unlocked = false
let muted = false
let volume = 0.85
const current = {}

function urlOf(key) {
  if (key.startsWith('res_')) return U(`audio/res/${key}.wav`)
  // OKI 芯片采样：键名 oki_AB 对应固件发送的采样号 0xAB（bank 3）
  if (key.startsWith('oki_')) return U(`audio/oki/${key.slice(4)}.wav`)
  return URLS[key] || null
}

/* ---------------- 初始化 ---------------- */

export function initAudio() {
  if (ctx) return
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)()
  } catch {
    ctx = null
    return
  }
  master = ctx.createGain()
  master.gain.value = muted ? 0 : volume
  master.connect(ctx.destination)
}

function load(key) {
  if (buffers[key]) return Promise.resolve(buffers[key])
  if (pending[key]) return pending[key]
  const url = urlOf(key)
  if (!url) return Promise.resolve(null)
  pending[key] = fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(r.status + ' ' + url)
      return r.arrayBuffer()
    })
    .then((ab) => ctx.decodeAudioData(ab))
    .then((buf) => {
      buffers[key] = buf
      return buf
    })
    .catch((e) => {
      console.warn('[audio] 加载失败:', key, e)
      return null
    })
  return pending[key]
}

/** 10 条奖名播报采样，必须预载：
 *  否则第一次中特殊奖时播报会迟到甚至丢掉（1~2s 的语音，等不起懒加载）。
 *  其中 B0_9C（大四喜）、B2_9C（彩金）、B6_85（双响炮）来自另外三个 bank。 */
const ANNOUNCE_KEYS = ['99', '9A', '9B', '9C', '9D', 'AA', 'AB',
  'B0_9C', 'B2_9C', 'B6_85'].map((c) => 'oki_' + c)

/** 预载：核心音乐 + 8 个图案结果音 + 特殊奖名称 + 比倍语音 */
export function preload() {
  if (!loadingAll) {
    initAudio()
    const keys = Object.keys(URLS)
      // centerCue 是演出段的整段实录，只作比对用，演出已改走 playTick，不必预载
      .filter((k) => k !== 'centerCue')
      .concat(Object.values(RES_SYM))
      .concat(Object.values(RES_SPECIAL))
      .concat(Object.values(RES_PRIZE))
      .concat(Object.values(DOUBLE_VOICE))
      .concat(ANNOUNCE_KEYS)
      .concat(['oki_B4']) // 演出背景乐 7.75s，必须同步拿到句柄才能在演出结束停掉
      .concat(Array.from({ length: 13 }, (_, i) => cardVoice(i + 1)))
    loadingAll = Promise.all(keys.map(load))
  }
  return loadingAll
}
export const ready = () => preload()

export function unlock() {
  unlocked = true
  initAudio()
  if (ctx && ctx.state === 'suspended') ctx.resume()
  preload()
}
export const isUnlocked = () => unlocked

/* ---------------- 音量 ---------------- */

export function setVolume(v) {
  volume = Math.max(0, Math.min(1, Number(v) || 0))
  if (master) master.gain.value = muted ? 0 : volume
  try { localStorage.setItem('jzcf_vol', String(volume)) } catch { /* noop */ }
}
export function setMuted(m) {
  muted = !!m
  if (master) master.gain.value = muted ? 0 : volume
  try { localStorage.setItem('jzcf_muted', muted ? '1' : '0') } catch { /* noop */ }
}
export function loadPrefs() {
  try {
    const v = localStorage.getItem('jzcf_vol')
    if (v !== null) volume = Number(v) || 0.85
    muted = localStorage.getItem('jzcf_muted') === '1'
  } catch { /* noop */ }
}
export const getVolume = () => volume

/* ---------------- 播放内核 ---------------- */

function playBuffer(buf, name, { loop = false, gain = 1, fadeIn = 0.006 } = {}) {
  if (!ctx || !buf) return null
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.loop = loop
  const g = ctx.createGain()
  const t = ctx.currentTime
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + fadeIn)
  src.connect(g).connect(master)
  src.start(0)
  const handle = {
    name,
    src,
    g,
    stopped: false,
    duration: buf.duration,
    stop(fade = 0.08) {
      if (handle.stopped) return
      handle.stopped = true
      try {
        const now = ctx.currentTime
        g.gain.cancelScheduledValues(now)
        g.gain.setValueAtTime(g.gain.value, now)
        g.gain.linearRampToValueAtTime(0, now + fade)
        src.stop(now + fade + 0.02)
      } catch { /* noop */ }
    },
  }
  return handle
}

/** 播放（自动按需加载） */
const recentPlays = []
/** 灯步敲击记录（独立于采样播放，供测试核对节奏） */
const tickLog = []
/** 双响炮炮声记录（每记一响一条，用于核对「一炮两响」） */
const cannonLog = []
function playKey(key, opts = {}) {
  if (!ctx) return null
  recentPlays.push({ key, t: Math.round(performance.now()) })
  if (recentPlays.length > 40) recentPlays.shift()
  const buf = buffers[key]
  if (buf) return playBuffer(buf, key, opts)
  load(key).then((b) => {
    if (!b || opts.cancelIfStopped) return
    if (opts.onlyIfStillCurrent && current[opts.slot] !== opts.token) return
    playBuffer(b, key, opts)
  })
  return null
}

function stopSlot(slot, fade) {
  const h = current[slot]
  if (h) {
    h.stop(fade)
    current[slot] = null
  }
}

function stopAllExcept(keep) {
  for (const slot of Object.keys(current)) {
    if (slot !== keep) stopSlot(slot, 0.05)
  }
}

/* ---------------- 音乐 / 流程音 ---------------- */

/** 演示曲：仅 CREDIT = 0 时播放，一遍即止，不循环 */
export function startAttract() {
  if (current.attract) return
  stopAllExcept('attract')
  current.attract = playKey('attract', { gain: 1, fadeIn: 0.02 })
}
export function stopAttract(fade = 0.1) { stopSlot('attract', fade) }
export const isAttractPlaying = () => !!current.attract

/**
 * 跑灯曲。原机有两首（b1_s004 / b1_s003），实测出现比例约 3:1。
 * 第二首更常用于「第二次开跑」，此处按概率选曲。
 */
export function startSpin(useSecond = false) {
  stopAllExcept('spin')
  stopSlot('spin', 0)
  current.spin = playKey(useSecond ? 'spin2' : 'spin', { gain: 1, fadeIn: 0.004 })
}
/** 原机在 4.5s 附近掐断跑灯曲（采样本身 5.16s） */
export function stopSpin(fade = 0.05) { stopSlot('spin', fade) }

/** 停灯前导音：短采样反复触发约 1.5s */export function startLead(seconds = 1.5) {
  stopSlot('spin', 0.05)
  stopSlot('lead', 0)
  current.lead = playKey('lead', { loop: true, gain: 1, fadeIn: 0.004 })
  const h = current.lead
  window.setTimeout(() => {
    if (current.lead === h) stopSlot('lead', 0.06)
  }, Math.max(200, seconds * 1000))
}
export function stopLead(fade = 0.06) { stopSlot('lead', fade) }

/**
 * 停灯「叮」：跑灯停住瞬间原机发出的一声短响（实录 31.02–31.30s，0.28s）。
 * 所有落点（含中央奖）都响这一声。
 */
export function playStopDing() {
  playKey('stopDing', { gain: 1, fadeIn: 0.002 })
}

/**
 * 灯步敲击：中央奖演出从「整段音乐」改为「逐灯步触发」。
 *
 * 原机这段「哒哒」声不是采样，是 AY-3-8910A 实时合成的门控方波：
 * 实录 32.3–33.6s（单格快闪段）谱峰 778Hz + 2356Hz（3 次谐波），
 * 包络 31Hz 拍频断续、衰减 30–40ms、带少量噪声（平坦度 0.08–0.30）。
 * 所以同原理合成：方波主音 + 6ms 噪声咔哒，decay 32ms。
 *
 * @param {number} rate  音高倍数（1 = 原机 778Hz）；演出里按灯步进度插值，形成上行/下沉
 * @param {number} gain  响度（多下连打时注意累加，0.3~0.7 合适）
 * @param {number} decay 衰减时间（秒）
 */
export function playTick({ rate = 1, gain = 0.45, decay = 0.032, freq = 778, logOnly = false } = {}) {
  tickLog.push({ rate: +rate.toFixed(3), t: Math.round(performance.now()) })
  if (tickLog.length > 600) tickLog.shift()
  if (logOnly) return
  if (!ctx || !master) return
  const t0 = ctx.currentTime
  const f = freq * rate

  const o = ctx.createOscillator()
  o.type = 'square'
  o.frequency.setValueAtTime(f, t0)

  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(Math.max(0.002, gain), t0 + 0.0015)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay)

  // 高音时方波的上方谐波会很刺，按音高跟着收低通
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.setValueAtTime(Math.min(10000, Math.max(2400, f * 7)), t0)

  o.connect(g).connect(lp).connect(master)
  o.start(t0)
  o.stop(t0 + decay + 0.02)

  // 机械咔哒：6ms 高频噪声，让「哒」有击打感而不是纯电子音
  const ns = ctx.createBufferSource()
  ns.buffer = getClickNoise()
  const ng = ctx.createGain()
  ng.gain.value = gain * 0.5
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 3200
  bp.Q.value = 0.8
  ns.connect(bp).connect(ng).connect(master)
  ns.start(t0)

}

/** 咔哒噪声共用一份 buffer（6ms，指数衰减） */
let clickNoise = null
function getClickNoise() {
  if (clickNoise) return clickNoise
  const n = Math.ceil(ctx.sampleRate * 0.006)
  clickNoise = ctx.createBuffer(1, n, ctx.sampleRate)
  const d = clickNoise.getChannelData(0)
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3
  return clickNoise
}

/** 最近的灯步敲击（供自动化测试核对节奏） */
export const getTicks = () => tickLog.slice()
export const clearTicks = () => { tickLog.length = 0 }

/* ---------------- 低频冲击合成助手（炮声 / 火车轮轨声共用） ---------------- */

/** 爆破噪声：短促白噪 + 低通，做出「噗 / 咔嚓」的冲击头 */
function hitBurst(at, dur, gain, cutoff = 1100) {
  if (!ctx || !master) return
  const t0 = ctx.currentTime
  const n = Math.ceil(ctx.sampleRate * dur)
  const buf = ctx.createBuffer(1, n, ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 1.8
  const src = ctx.createBufferSource()
  src.buffer = buf
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = cutoff
  const g = ctx.createGain()
  g.gain.value = gain
  src.connect(lp).connect(g).connect(master)
  src.start(t0 + at)
}

/** 低频冲击音：f0→f1 指数下滑（f1 = 0 表示不下滑），8ms 攻击、指数收尾 */
function hitTone(at, f0, f1, dur, gain, type = 'sine') {
  if (!ctx || !master) return
  const t0 = ctx.currentTime
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(f0, t0 + at)
  if (f1 > 0 && Math.abs(f1 - f0) > 1) {
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + at + dur)
  }
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t0 + at)
  g.gain.exponentialRampToValueAtTime(Math.max(0.004, gain), t0 + at + 0.008)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur)
  o.connect(g).connect(master)
  o.start(t0 + at)
  o.stop(t0 + at + dur + 0.02)
}

/** 近 3 秒的低频冲击次数（供测试核对「跑动期间确实在响」） */
function countHits() {
  const t = performance.now()
  let n = 0
  for (let i = hitLog.length - 1; i >= 0; i--) {
    if (t - hitLog[i] > 3000) break
    n++
  }
  return n
}
const hitLog = []

/**
 * 双响炮的「炮声」：一炮两响，0ms 与 80ms 各一记低沉爆响。
 *
 * 参数取自参考实现 SFX.cannon()：
 *   noise(.12,.2) + tone(50Hz, sawtooth, .3)
 *   80ms 后 tone(80Hz, square, .15) + tone(40Hz, sawtooth, .2)
 *
 * 之前用 playTick 当成「灯步敲击」来敲，音高在 500Hz 一带，听起来是电子敲击，
 * 和炮声完全不是一回事 —— 炮声的能量全在 30~80Hz，靠频率快速下滑做出「轰」的冲击。
 */
export function playCannon() {
  if (!ctx || !master) return
  // 记录两响的排期时刻（一炮两响：0ms 与 80ms），供自动化核对该间隔
  const now = Math.round(performance.now())
  cannonLog.push(now, now + 80)
  if (cannonLog.length > 40) cannonLog.splice(0, cannonLog.length - 40)

  // 第一响：50Hz 锯齿下潜到 32Hz + 噪声冲击
  hitBurst(0, 0.12, 0.30)
  hitTone(0, 55, 32, 0.32, 0.55, 'sawtooth')
  // 第二响：80ms 后，80Hz 方波 + 40Hz 锯齿，比第一响短促一点
  hitBurst(0.08, 0.08, 0.16)
  hitTone(0.08, 80, 46, 0.16, 0.34, 'square')
  hitTone(0.08, 44, 26, 0.24, 0.28, 'sawtooth')
}

/* ---------------- 开火车音效 ---------------- */

/** 轮轨声记录（供测试核对「一重一轻交替」，以及确认没有退化成 778Hz 灯步敲击） */
const trainLog = []

/**
 * 火车跑动时的轮轨声 —— 参考实现 SFX.trainStep(n) 的原参数：
 *
 *   偶数步（重）：100~130Hz 方波 80ms + 200Hz 锯齿 60ms + 60Hz 正弦 100ms
 *   奇数步（轻）：140~160Hz 方波 50ms + 70Hz 正弦 80ms
 *
 * 两声一重一轻交替，就是「哐——当」。能量全在 60~200Hz，
 * 和中央奖其它项的 778Hz 灯步敲击完全不是一个音色。
 */
export function playTrainStep(n = 0) {
  if (!ctx || !master) return
  const even = n % 2 === 0
  trainLog.push({ n, even, t: Math.round(performance.now()) })
  if (trainLog.length > 400) trainLog.shift()
  hitLog.push(performance.now())
  if (hitLog.length > 200) hitLog.shift()

  if (even) {
    hitTone(0, 100 + Math.random() * 30, 0, 0.08, 0.26, 'square')
    hitTone(0, 200, 0, 0.06, 0.15, 'sawtooth')
    hitTone(0, 60, 0, 0.10, 0.13, 'sine')
  } else {
    hitTone(0, 140 + Math.random() * 20, 0, 0.05, 0.16, 'square')
    hitTone(0, 70, 0, 0.08, 0.09, 'sine')
  }
}

/**
 * 挂车厢的重击 —— 参考实现 SFX.heavyHit()：
 *   55Hz 锯齿 280ms + 35Hz 方波 350ms + 60ms 噪声，
 *   40ms 后补 120Hz 正弦、80ms 后补 200Hz 方波，做出「铁块砸上轨道」的闷响。
 */
export function playHeavyHit() {
  if (!ctx || !master) return
  hitLog.push(performance.now())
  if (hitLog.length > 200) hitLog.shift()
  hitBurst(0, 0.06, 0.18, 600)
  hitTone(0, 55, 0, 0.28, 0.34, 'sawtooth')
  hitTone(0, 35, 0, 0.35, 0.24, 'square')
  hitTone(0.04, 120, 0, 0.06, 0.20, 'sine')
  hitTone(0.08, 200, 0, 0.04, 0.14, 'square')
}

/** 火车音效记录（供自动化测试） */
export const getTrainSteps = () => trainLog.slice()
export const clearTrainSteps = () => { trainLog.length = 0 }
export const getTrainHits = () => countHits()

/** 炮声记录（供自动化测试核对「两响」间隔） */
export const getCannons = () => cannonLog.slice()
export const clearCannons = () => { cannonLog.length = 0 }

/**
 * 中央奖演出段的整段实录（原机 26.02–35.05s，9.03s）——**仅备查/比对，演出不再调用**。
 *
 * 实测 12 局：这段是同一段约 24 秒的整曲，各局差别只是停灯时刻不同带来的整体平移
 * （包络互相关 0.64–0.79，平移 −0.4~−0.8s），并不存在「8 个奖项各一段音乐」。
 * 但它终归是整段固定播放，和网页自己的灯步对不上，所以演出改为按灯步触发 playTick。
 * 想切回整段播放就调这个，同时在 App.vue 的 playCenter 里移除 lampPulse 那两行。
 */
export function playCenterCue(loop = false) {
  stopSlot('cue', 0.02)
  current.cue = playKey('centerCue', { loop, gain: 0.95, fadeIn: 0.008 })
  return current.cue
}
export function stopCenterCue(fade = 0.35) { stopSlot('cue', fade) }
export const isCenterCuePlaying = () => !!current.cue

/**
 * 播放固件实际发送的 OKI 采样号。
 * cmd 为 0x00–0x7F 的采样号（首字节 & 0x7F），对应 public/audio/oki/<HEX>.wav。
 * 采样本体直接从 jzcf_oki.bin bank 3 的采样表解出，未做任何再合成。
 */
export function playOki(cmd, { gain = 0.9 } = {}) {
  // cmd 可以是数字命令（bank 3 内），也可以是 'B0_9C' 这种跨 bank 的 key
  const key = typeof cmd === 'string'
    ? 'oki_' + cmd.toUpperCase()
    : 'oki_' + cmd.toString(16).toUpperCase().padStart(2, '0')
  // 背景乐 0xB4 循环播放：采样只有 7.75s，而演出（小三元 22s、大四喜更长）
  // 远不止这么久 —— 不循环的话后半场就静音了（用户反馈「不够连贯、不够长」）。
  // 循环由 playPrizeShow 演出结束时 stopOkiBgm 收掉。
  const h = playKey(key, { gain, fadeIn: 0.003, loop: key === 'oki_B4' })
  if (h) {
    okiLog.push({ cmd, t: Math.round(performance.now()) })
    if (okiLog.length > 200) okiLog.shift()
    // 演出背景乐（0xB4，7.75s）单独跟踪句柄：playPrizeShow 演出结束时主动停，
    // 否则短演出（小三元 3~4s 等）结束后 BGM 会压在中奖曲甚至下一局上。
    if (key === 'oki_B4') {
      okiBgm = h
      h.src.onended = () => { if (okiBgm === h) okiBgm = null }
    }
  }
  return h
}

/** 演出背景乐（OKI 0xB4）句柄与开关 */
let okiBgm = null
/** 停掉演出背景乐（演出结束 / 清场兜底时调用） */
export function stopOkiBgm(fade = 0.5) {
  if (okiBgm) {
    okiBgm.stop(fade)
    okiBgm = null
  }
}
/** 背景乐是否仍在播（供探针核对「演出结束即停」） */
export const isOkiBgmPlaying = () => !!(okiBgm && !okiBgm.stopped)
const okiLog = []
export const getOkiLog = () => okiLog.slice()
export const clearOkiLog = () => { okiLog.length = 0 }

/**
 * 专属结果音效：停在哪格就播哪个，中奖与未中奖都播。
 * @param {string|null} sym  图案键（'bar'|'seal'|...）；null/未知时用通用兜底
 * @param {string} grade     'jackpot'|'big'|'mid' 之类的特殊奖级别（优先于 sym）
 */
export function playResult(sym, grade = null, prizeName = null) {
  stopSlot('lead', 0.03)
  let key = null
  if (prizeName && RES_PRIZE[prizeName]) key = RES_PRIZE[prizeName]
  else if (grade && RES_SPECIAL[grade]) key = RES_SPECIAL[grade]
  else if (sym && RES_SYM[sym]) key = RES_SYM[sym]
  else key = 'res_044'
  stopSlot('result', 0.02)
  current.result = playKey(key, { gain: 1, fadeIn: 0.003 })
  return key
}
export function stopResult(fade = 0.05) { stopSlot('result', fade) }
/** 结果音效时长（未加载完返回 0） */
export function getResultDuration() {
  const h = current.result
  return h ? h.duration : 0
}

/**
 * 中奖曲。原机有多首（实测同一图案在不同局会播不同曲），
 * 与中奖金额档位相关；此处按档位选曲。
 * @param {number} tier 1=小奖 2=中奖 3=大奖 4=巨奖
 */
export function startWin(tier = 2) {
  stopAllExcept('win')
  stopOkiBgm(0.3) // 中奖曲起时压掉可能残留的演出背景乐
  stopSlot('win', 0.05)
  const key = tier >= 4 ? 'winE' : tier === 3 ? 'winB' : tier === 1 ? 'winC' : 'winA'
  current.win = playKey(key, { gain: 1, fadeIn: 0.004 })
  return key
}
export function stopWin(fade = 0.25) { stopSlot('win', fade) }
export const getWinDuration = () => (current.win ? current.win.duration : 0)

export function stopAllMusic() {
  for (const slot of ['attract', 'spin', 'lead', 'result', 'win', 'cue', 'centerShow']) stopSlot(slot, 0.08)
}

/* ---------------- 单次音效（AY 芯片） ---------------- */

const SFX_MAP = {
  coin: 'coin',
  bet: 'bet',
  betDown: 'bet',
  double: 'double',
  // 以下在原机中不存在（实测静音），保留键名兼容旧调用点
  err: null,
  lose: null,
  tick: null,
  stop: null,
  spinStart: null,
  trigger: null,
  collect: null,
  payout: null,
  win: null,
  bigwin: null,
  jackpot: null,
}

export function sfx(name) {
  const key = name in SFX_MAP ? SFX_MAP[name] : name
  if (!key || !(URLS[key] || key.startsWith('res_'))) return
  playKey(key, { gain: 1, fadeIn: 0.002 })
}

/* ---------------- 其它 ---------------- */

export const getDuration = (name) => {
  const slot = current[name]
  if (slot) return slot.duration
  const buf = buffers[name]
  return buf ? buf.duration : 0
}

/** 按素材键取时长（如 'res_049'），未加载返回 1s 兜底 */
export const getKeyDuration = (key, fallback = 1.0) => {
  const buf = buffers[key]
  return buf ? buf.duration : fallback
}

if (typeof window !== 'undefined') {
  initAudio()
  window.__jzcfAudio = () => ({
    state: ctx ? ctx.state : 'none',
    loaded: Object.keys(buffers).sort(),
    playing: Object.keys(current).filter((k) => current[k]),
    durations: Object.fromEntries(
      Object.entries(buffers).map(([k, b]) => [k, +b.duration.toFixed(2)])
    ),
    resSym: RES_SYM,
    doubleVoice: DOUBLE_VOICE,
    recent: () => recentPlays.slice(),
    clearRecent: () => { recentPlays.length = 0 },
    ticks: () => tickLog.slice(),
    clearTicks: () => { tickLog.length = 0 },
    cannons: () => cannonLog.slice(),
    clearCannons: () => { cannonLog.length = 0 },
    trainSteps: () => trainLog.slice(),
    clearTrainSteps: () => { trainLog.length = 0 },
    trainHits: () => countHits(),
    // 合成音效（炮声 / 轮轨声）不经过采样播放，只能从 master 上挂分析器实测；
    // 供 tests/e2e-train-audio.mjs 抓频谱用，正常游戏不碰
    nodes: () => ({ ctx, master }),
  })
}
