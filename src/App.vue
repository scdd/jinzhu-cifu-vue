<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import SevenSeg from './components/SevenSeg.vue'
import {
  unlock, startAttract, stopAttract, stopAllMusic, setMuted, setVolume, loadPrefs, getVolume, sfx,
  startSpin, stopSpin, startLead, stopLead, playResult, stopResult, getKeyDuration,
  startWin, stopWin, getDuration, ready as audioLoaded,
  playStopDing, playTick, playOki, stopOkiBgm, isOkiBgmPlaying, playWelcome,
  DOUBLE_VOICE, cardVoice,
} from './sound.js'
import { buildPrizeShow, maskToCells, posToCell, ANNOUNCE } from './prizeShow.js'
import { SPECIAL_RATE } from './rom.js'
import bg0Url from './assets/bg0.png'
import bg1Url from './assets/bg1.png'
import bg2Url from './assets/bg2.png'
import {
  CELLS, CIRCLES, SYM_NAME, BET_SYMS, SYM_TO_BET, JP_BASE, JP_CAP, JP_RATE, JP_HIT,
  SPECIAL_CELL, CENTER_CHANCE, CENTER_PRIZES, pickCenter,
  cellIdxOfSym, comboWin, allBetWin, grandWin, cannonResult, cellRate, trainResult,
  randInt, pickCell, settleCell, rollOdds,
  tierOf, DOUBLE_MAX, judgeDouble, drawDoubleCard,
} from './rules.js'

/* ================= 调试开关（URL 参数，用来连看特殊奖演出） ================= */
/*
 * 默认规则（真机口径）：落点按权重抽签，特殊格权重已反解为 22% 落点概率
 * （rules.js SPECIAL_W），即约 22% 的局进中央奖，再按权重抽定奖项。
 *
 * 另可用 URL 参数临时指定奖项，刷新生效、关掉页面即恢复：
 *
 *   ?center=1              每次必进中央奖（奖项仍按原权重抽）
 *   ?center=0              强制关闭中央奖，只走普通中奖（回归测试用）
 *   ?prize=大满贯        必进中央奖并固定这一项（也可写序号 0–7）
 *   ?prize=开火车
 *   ?prize=cannon          也接受 kind 名
 *
 * 指定奖项或关闭时左上角显示黄色角标，避免忘记自己正开着调试。
 */
const DEBUG = (() => {
  if (typeof window === 'undefined') return { on: false, off: false, always: false, prize: -1, pig: false, label: '' }
  const q = new URLSearchParams(window.location.search)
  const p = (q.get('prize') || '').trim()
  let idx = -1
  if (p) {
    const n = Number(p)
    if (Number.isInteger(n) && n >= 0 && n < CENTER_PRIZES.length) idx = n
    else {
      idx = CENTER_PRIZES.findIndex((x) => x.name === p)
      if (idx < 0) idx = CENTER_PRIZES.findIndex((x) => x.kind === p)
    }
  }
  const cs = (q.get('center') || '').toLowerCase()
  const off = ['0', 'false', 'off', 'no'].includes(cs)
  const always = idx >= 0 || ['1', 'true', 'always', 'yes'].includes(cs)
  // ?pig=1：强制普通局停在 Joker 格（CELLS[9]），验证「天女散花」演出
  const pig = ['1', 'true', 'yes', 'on'].includes((q.get('pig') || '').toLowerCase())
  return {
    on: always || pig,
    off,
    always,
    prize: idx,
    pig,
    label: off
      ? '调试：特殊奖已关闭 · 只走普通中奖'
      : pig
        ? '调试：强制停 Joker 格 · 触发天女散花'
        : always
          ? `调试：特殊奖 100%${idx >= 0 ? ` · 固定「${CENTER_PRIZES[idx].name}」` : ' · 按权重'}`
          : '',
  }
})()

/**
 * 是否进中央奖（调试开关优先）。
 *
 * 规则文档：「每次跑灯有约 22% 概率触发中心奖」。
 * 真机机制（固件 0x14AE / 0x1527）：**由落格决定** —— 停在特殊格（格号 8 = CELLS[4]）
 * 才置 75h 进特殊流程，停在其他任何格都只做普通结算。
 *
 * 两者结合：特殊格落点权重已在 rules.js 里反解到正好 22%（见 SPECIAL_W），
 * 所以这里仍然只看「是否停在特殊格」，22% 的频率由权重保证。
 */
function rollCenter(target) {
  if (DEBUG.off) return false
  if (DEBUG.always || DEBUG.prize >= 0) return true
  return target === SPECIAL_CELL
}

/** 抽中央奖项（调试固定时直接返回该项） */
function rollPrize() {
  return DEBUG.prize >= 0 ? DEBUG.prize : pickCenter()
}

/* ================= 原版坐标数据（1600 x 1820 画布，取自 MAME 布局） ================= */
/* 24 格赔率表、8 个特殊奖圈等规则数据已抽到 rules.js，此处只保留纯视觉坐标。 */

// 三圈跑灯（各 8 盏，坐标为各灯座中心，直径 34）
// 由原机底图逐点检测得到：同心三圈，半径 241 / 205 / 168，8 个方位约每 45° 一个
// 顺时针排列：上、右上、右、右下、下、左下、左、左上
const RINGS = [
  [[797, 674], [967, 744], [1037, 918], [966, 1091], [797, 1163], [627, 1092], [556, 918], [626, 744]],
  [[797, 711], [941, 771], [1000, 918], [940, 1064], [797, 1124], [653, 1064], [593, 918], [653, 771]],
  [[797, 749], [914, 797], [964, 918], [914, 1037], [797, 1085], [679, 1037], [629, 918], [679, 797]],
]

// 底部 8 个下注按钮区域（点击热区）
const BET_BTNS = [127, 301, 475, 647, 820, 992, 1163, 1335].map((x) => ({
  x: x - 19, y: 1543, w: 168, h: 227,
}))

// 顶部/中央/底部数码管位置
const WIN_DIGIT_X = [190, 290, 390, 490, 590]
const CREDIT_DIGIT_X = [930, 1030, 1130, 1230, 1330]
const CENTER_DIGIT_X = [665, 735, 805, 875]
const BET_DIGIT_X = [127, 301, 475, 647, 820, 992, 1163, 1335]

/* ================= 游戏常量（规则部分见 rules.js） ================= */

/* ================= 状态 ================= */

/*
 * 初始状态（规则文档）：分数 200、彩金池 57。
 * localStorage 键加 _v2：老版本存过 500 / 8888，换键才能让新初始值生效。
 */
const STORE_K = 'jzcf_v2'
const credit = ref(Number(localStorage.getItem(STORE_K + '_credit') ?? 200))
const jp = ref(Number(localStorage.getItem(STORE_K + '_jp') ?? JP_BASE))
const bets = ref([0, 0, 0, 0, 0, 0, 0, 0])
const winDisp = ref(0)
const phase = ref('idle')          // idle | spinning | award
const litCells = ref([])           // 中奖闪烁的格子集合
/*
 * 原机灯只有两类（artwork 里 56 个 led 元素）：
 *   24 个外圈赔率格（led48-71，点亮 = 整格铺红色块）→ 跑马灯；
 *   8 个奖名大圈（led40-47，点亮 = 深蓝圆盘）；
 *   24 个小灯泡（led8-31，三圈各 8 盏，点亮 = 橙色圆点）→ 只会整圈快闪，不跑。
 */
const lampMode = ref('off')        // 小灯泡：off | idle | strobe
const cellLit = ref([])            // 外圈跑马灯：当前点亮的格子下标（红色块）
const cellHit = ref([])            // 双响炮命中格：跑第二炮时第一格要保持常亮，不能被跑灯覆盖
const litCircles = ref([])         // 内圈奖名圈：命中的那一圈（不透明深蓝圆盘）
const circleBig = ref(false)       // 内圈大奖脉冲（大满贯级）
const centerPrize = ref(null)      // 当前中央奖 {name, kind, mult}
/* 中央奖的灯效层（对应参考实现的 active/flash/sparkle/train/rainbow） */
const cellBurst = ref([])          // 组合奖点名闪灯
const cellSparkle = ref([])        // 单格爆闪
const cellRainbow = ref([])        // 全盘彩虹
const train = ref(null)            // {engine, cars:[...]} 开火车
/* 灯步周期（秒）：灯效 CSS 动画与投币式敲击共用同一个节拍，二者才不会脱拍 */
const lampPulse = ref(0.15)
const replayState = ref(null)      // 演出状态（ROM 路径 / 奖名 / 已执行帧数）
const centerDisp = ref('    ')
const toastMsg = ref('')
const showHelp = ref(false)
const showJackpot = ref(false)
const specialBanner = ref(null)    // {name, mult}
const muted = ref(false)
const volume = ref(0.8)
const spinTotal = ref(0)

watch([credit, jp], () => {
  localStorage.setItem(STORE_K + '_credit', String(credit.value))
  localStorage.setItem(STORE_K + '_jp', String(jp.value))
})

/* ================= 视口缩放 ================= */

const scale = ref(1)
function onResize() {
  scale.value = Math.min(window.innerWidth / 1600, window.innerHeight / 1820)
}
onMounted(() => {
  onResize()
  window.addEventListener('resize', onResize)
  window.addEventListener('keydown', onKey)
  idleLampLoop()
  idleDigitRoll()
  idleWatch()
  // 演出状态的只读调试出口，供 e2e 核对车头位置 / 奖名横幅 / 结算分（与 __jzcfAudio 同风格）
  window.__jzcfFx = () => ({
    phase: phase.value,
    win: winDisp.value,
    credit: credit.value,
    disp: centerDisp.value,
    banner: specialBanner.value,
    train: train.value ? { engine: train.value.engine, cars: train.value.cars.length } : null,
    burst: cellBurst.value.length,
    sparkle: cellSparkle.value.length,
    rainbow: cellRainbow.value.length,
    hit: cellHit.value.slice(),
    circles: litCircles.value.slice(),
    replay: replayState.value,
    bgm: isOkiBgmPlaying(),
    double: doubleState.value
      ? { amount: doubleState.value.amount, round: doubleState.value.round,
          waiting: doubleState.value.waiting, cards: doubleState.value.history.map((h) => h.card) }
      : null,
  })
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('visibilitychange', onVis)
  stopAllMusic()
})

/* ================= 音频引擎 ================= */

const audioReady = ref(false)

/*
 * 原机行为：只有 CREDIT = 0 的演示模式才播演示曲，且播完一遍就停（不循环）。
 * 有分数待机时完全静音。
 */
function syncAttract() {
  if (!audioReady.value) return
  if (credit.value <= 0 && phase.value === 'idle') startAttract()
  else stopAttract(0.1)
}

/* ================= 待机（规则文档：20s 无操作播 BGM、25s 无押注进待机） ================= */

const standby = ref(false)
let lastActive = Date.now()
const IDLE_MUSIC_MS = 20000
const IDLE_STANDBY_MS = 25000

/** 任意操作都算「活跃」：重置计时并退出待机 */
function markActive() {
  lastActive = Date.now()
  if (standby.value) {
    standby.value = false
    stopAttract(0.25)
  }
}

/*
 * 未押注时的中央数码管：原机 0x727F 例程（Timer1 里每 1.3ms 走一次）
 *   7290 MOVX A,@DPTR(0x2F8) ; A = 计数
 *   7297 DIV AB  / #09       ; B = A % 9
 *   729A INC A               ; 1..9
 *   72A1 SWAP A / ORL A,B    ; 同一个数字塞进高低两个半字节
 *   72A4 MOVX @0x56 ; INC DPTR ; MOVX @0x57
 * 也就是 0x56、0x57 都写成 d|d<<4，四位显示同一个数字 ⇒ 1111 → 2222 → … → 9999 → 1111。
 * 间隔寄存器 0x2F4 置 0x32 = 50 次 Timer0 中断（10ms/次）= 500ms/位。
 * MAME 实测（_roll_probe.lua，按帧号）：进游戏稳态后 0056 严格每 30 帧（60fps）变一位
 * = 500ms，与 0x2F4=0x32 完全吻合；开机吸引段短暂的 ~8 帧/位是未初始化状态，不作数。
 * 押注或开局时 0x10EB 的 CLR P0.2 把这段轮播关掉，显示改为本局押分总额。
 */
const IDLE_ROLL_MS = 500
const IDLE_ROLL_HOLD_MS = 2500   // 结算完先让分数停留一会儿，再回到轮播
let lastRoundEnd = Date.now() - IDLE_ROLL_HOLD_MS

async function idleDigitRoll() {
  let d = 1
  let mode = ''
  for (;;) {
    const idle = phase.value === 'idle' && !doubleState.value
    if (!idle) { mode = ''; await sleep(150); continue }
    if (totalBet.value > 0) {
      // 已押注：数码管显示本局押分总额（与开局瞬间一致），轮播停下
      if (mode !== 'bet') { mode = 'bet'; d = 1; centerDisp.value = padNum(totalBet.value, 4) }
      await sleep(120)
      continue
    }
    if (Date.now() - lastRoundEnd < IDLE_ROLL_HOLD_MS) { mode = 'hold'; await sleep(80); continue }
    mode = 'roll'
    centerDisp.value = String(d).repeat(4)
    d = (d % 9) + 1
    await sleep(IDLE_ROLL_MS)
  }
}

/** 每秒检查一次待机计时 */
function idleWatch() {
  window.setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) return
    if (phase.value !== 'idle') { lastActive = Date.now(); standby.value = false; return }
    const dt = Date.now() - lastActive
    if (dt >= IDLE_MUSIC_MS && audioReady.value) startAttract()
    if (dt >= IDLE_STANDBY_MS) standby.value = true
  }, 1000)
}

/*
 * 待机/演示时的灯圈：原机待机状态下三圈灯整体一亮一灭（呼吸），
 * 只在「25 秒无押注进入待机」后才亮，平时全灭。
 */
async function idleLampLoop() {
  for (;;) {
    if (phase.value !== 'idle' || !standby.value) {
      if (lampMode.value === 'idle') lampMode.value = 'off'
      await sleep(200)
      continue
    }
    lampMode.value = 'idle'
    await sleep(700)
    if (phase.value !== 'idle' || !standby.value) continue
    lampMode.value = 'off'
    await sleep(700)
  }
}

function enterGame() {
  if (audioReady.value) return
  unlock()
  loadPrefs()
  muted.value = localStorage.getItem('jzcf_muted') === '1'
  volume.value = getVolume()
  setMuted(muted.value)
  setVolume(volume.value)
  audioReady.value = true
  playWelcome()                       // 首次进入欢迎语（每页一次，解锁后即播）
  audioLoaded().then(syncAttract)
}
function toggleMute() {
  muted.value = !muted.value
  setMuted(muted.value)
}
function changeVolume(e) {
  volume.value = Number(e.target.value)
  setVolume(volume.value)
  if (muted.value) { muted.value = false; setMuted(false) }
}

/* ================= 工具 ================= */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function padNum(n, len) {
  const s = String(Math.max(0, Math.floor(n)))
  return s.length >= len ? s.slice(-len) : s.padStart(len, ' ')
}
function digitsOf(str) {
  return str.padEnd(5).slice(0, 5).split('')
}
function toast(msg, ms = 1600) {
  toastMsg.value = msg
  clearTimeout(toastMsg._t)
  toastMsg._t = setTimeout(() => (toastMsg.value = ''), ms)
}
function tween(obj, key, from, to, ms) {
  return new Promise((resolve) => {
    const t0 = performance.now()
    function step(t) {
      const p = Math.min(1, (t - t0) / ms)
      const e = 1 - Math.pow(1 - p, 2)
      obj[key] = Math.round(from + (to - from) * e)
      if (p < 1) requestAnimationFrame(step)
      else resolve()
    }
    requestAnimationFrame(step)
  })
}
/* ================= 下注 ================= */
let holdTimer = null
let holdLoop = null
function addBet(i) {
  if (phase.value !== 'idle') return
  markActive()
  // 原机分数不足时按键无声，仅作界面提示
  if (credit.value <= 0) { toast('积分不足，请先投币'); return }
  if (bets.value[i] >= 99) return
  credit.value--
  bets.value[i]++
  sfx('bet')
}
function subBet(i) {
  if (phase.value !== 'idle') return
  if (bets.value[i] <= 0) return
  bets.value[i]--
  credit.value++
  sfx('betDown')
}
function startHold(i) {
  stopHold()
  holdTimer = setTimeout(() => {
    holdLoop = setInterval(() => addBet(i), 90)
  }, 350)
}
function stopHold() {
  clearTimeout(holdTimer)
  clearInterval(holdLoop)
}
function clearBets() {
  if (phase.value !== 'idle') return
  bets.value.forEach((b, i) => { credit.value += b; bets.value[i] = 0 })
  sfx('betDown')
}

/** 上一局的押注（R 键续押用） */
const lastBets = ref(null)

/**
 * 最大押注（M 键 / 「最大」按钮，规则文档）：
 * 把剩余分数全押满，单注上限 99。按轮次均摊，避免只把第 1 门押满。
 */
function maxBets() {
  if (phase.value !== 'idle') return
  if (credit.value <= 0) { toast('积分不足，请先投币'); return }
  let guard = 2000
  while (credit.value > 0 && guard-- > 0) {
    let any = false
    for (let i = 0; i < 8 && credit.value > 0; i++) {
      if (bets.value[i] >= 99) continue
      credit.value--
      bets.value[i]++
      any = true
    }
    if (!any) break
  }
  sfx('bet')
}

/** 续押（R 键）：复制上一局押注，分数不够时有几分押几分 */
function replayBets() {
  if (phase.value !== 'idle') return
  if (!lastBets.value) { toast('还没有上一局押注可续'); return }
  // 先退还本局已下的分
  bets.value.forEach((b, i) => { credit.value += b; bets.value[i] = 0 })
  for (let i = 0; i < 8; i++) {
    const want = lastBets.value[i] || 0
    for (let k = 0; k < want; k++) {
      if (credit.value <= 0) { sfx('bet'); return }
      credit.value--
      bets.value[i]++
    }
  }
  sfx('bet')
}

/** 退币：所有分数以递减动画归零（规则文档），退完需重新投币 */
async function cashOut() {
  if (phase.value !== 'idle') return
  bets.value.forEach((b, i) => { credit.value += b; bets.value[i] = 0 })
  if (credit.value <= 0) { toast('没有可退的分数'); return }
  sfx('coin')
  await tween(credit, 'value', credit.value, 0, 1200)
  credit.value = 0
  toast('退币完成，请投币继续', 2000)
}

/* ================= 开奖流程 ================= */

const totalBet = computed(() => bets.value.reduce((a, b) => a + b, 0))

/* ---- 外圈跑马灯（原机 60fps 逐帧标定） ---- */

// 真机 MAME 探针（_show/s1.txt）逐帧灯位实测：
//   18.083s 格0 单灯 → 18.250s 格0/1 → 18.567s 格0/1/2 → 每步加速
//   20.117s 起进入 60fps 巡航（约 16.7ms/格），而不是录屏估的 28ms。
const RUN_START = 0
const RUN_TAIL = 3         // 灯串长度：3 个格子同时红
const RUN_RAMP = [167, 317, 300, 250, 233, 200, 167, 150, 100, 83, 50, 17]

/** 点亮 head 起往后的 n 格（顺时针推进，尾巴在身后） */
function setRunCells(head, n) {
  const arr = []
  for (let k = 0; k < Math.max(1, n); k++) arr.push((((head - k) % 24) + 24) % 24)
  cellLit.value = arr
}

let strobeTimer = 0
/** 中央 24 个小灯泡：跑灯期整圈快闪（原机约 1 帧亮 / 2 帧灭，~15-20Hz） */
function startStrobe() {
  clearInterval(strobeTimer)
  let on = false
  lampMode.value = 'off'
  strobeTimer = window.setInterval(() => {
    on = !on
    lampMode.value = on ? 'strobe' : 'off'
  }, 33)
}
function stopStrobe() {
  clearInterval(strobeTimer)
  strobeTimer = 0
  lampMode.value = 'off'
}

/**
 * 跑灯（外圈 24 格上的 3 格红色灯串）。
 * 时序取自 MAME 真机逐帧灯位日志，不再是录屏估读：
 *   0.000s 格0 单灯 → 0.167s 两格 → 0.317s 三格
 *   0.317s→1.367s 灯串从格2 加速跑到格12，步距 317ms→17ms
 *   随后 60fps 巡航约 2.7s（16.7ms/格，一圈约 0.4s）
 *   最后收成 1 格减速停在结果格，停住后常亮不闪
 */
async function runCellChase(stopIdx, hooks = {}) {
  let head = RUN_START
  setRunCells(head, 1)
  // 起步加速段：间隔逐字取自真机灯位日志，格 0 → 格 12
  for (let k = 0; k < RUN_RAMP.length; k++) {
    head += 1
    setRunCells(head, Math.min(RUN_TAIL, k + 2))
    if (k === 2 && hooks.onIntroEnd) hooks.onIntroEnd()
    await sleep(RUN_RAMP[k])
  }

  // 60fps 巡航段：真机 16.7ms/格，但每 4 格夹一个 33ms（2 帧）顿挫，
  // 是 60fps 定时器取整造成的机械感，不是匀速
  const tFast = performance.now()
  let cruise = 0
  while (performance.now() - tFast < 2700) {
    head += 1
    setRunCells(head, RUN_TAIL)
    cruise += 1
    await sleep(cruise % 4 === 0 ? 33 : 17)
  }
  if (hooks.onFastEnd) hooks.onFastEnd()

  /*
   * 减速段（真机逐帧实测 _show/s1.txt，停格12）：
   *   灯串 3 格 → 2 格 → 1 格瞬间收尾，然后单格一格一格爬；
   *   步距不是平滑曲线，而是「17ms 快爬 4 格 + 33ms 慢一步」的机械顿挫，
   *   后半段从 50ms 起指数刹停到 ~283ms。
   *   实测间隔序列：17,17,17,17,33,17,17,17,17,33,17,17,17,17,33,50,67,117,133,183,200,217,267,283
   */
  let steps = (((stopIdx - head) % 24) + 24) % 24
  // 最小步距 26：保证指数刹停段（k≥15）永远有 ≥10 步的距离跑完整条减速曲线。
  // 旧值 14 时，停点距离落在 14~16 步的局没有刹停段，直接以 17/33ms 爬行速度
  // 急停 —— 观感上「最后停得有点突然」（用户实测反馈）。
  if (steps < 26) steps += 24
  // 灯串从 3 格直接收成 1 格（3 步内），保持原来的头位继续推进
  setRunCells(head, 1)
  for (let k = 0; k < steps; k++) {
    head += 1
    setRunCells(head, 1)
    let gap
    if (k < 15) {
      // 机械顿挫段：每 4 步快爬，第 5 步慢一拍（模拟齿轮）
      gap = (k % 5 === 4) ? 33 : 17
    } else {
      // 指数刹停段：50ms → 283ms，越走越慢；末步再拖 10% 让落格更柔
      const p = (k - 15) / Math.max(1, steps - 16)
      gap = 50 + 233 * p * p
      if (k === steps - 1) gap = Math.round(gap * 1.1)
    }
    await sleep(gap)
  }
}

async function start() {
  if (phase.value !== 'idle') return
  if (!audioReady.value) enterGame()
  // 原机未下注按开始：完全无声
  if (totalBet.value <= 0) { toast('请先在下注区下注！'); return }
  markActive()
  lastBets.value = [...bets.value]   // R 键续押用
  phase.value = 'spinning'
  try {
    await runRound()
  } catch (err) {
    // fail-safe：演出链任何一环抛异常都不能把机器冻在半路（灯停格/数码管冻结），
    // 强制清场回待机，让玩家能继续下一局
    console.error('[round] 演出链异常，强制清场', err)
    toast('演出异常，本局已复位')
    endSpin()
  }
}

async function runRound() {
  winDisp.value = 0
  litCells.value = []
  litCircles.value = []
  specialBanner.value = null
  resetCenterFx()
  centerPrize.value = null
  spinTotal.value = totalBet.value
  // 彩金池只在「未中奖」时累积（规则文档），不在开局注入 —— 见 resolveCell 的未中奖分支

  const target = DEBUG.pig ? 9 : pickCell()
  // 中央奖：真机由落格决定 —— 停在特殊格（格号 8）才进，其余格走普通结算。
  // ?center=1 / ?prize=N 可强制进入；?center=0 强制关掉；?pig=1 强制停金猪格走天女散花。
  const willCenter = DEBUG.pig ? false : rollCenter(target)
  const prize = willCenter ? CENTER_PRIZES[rollPrize()] : null

  /*
   * 外圈跑马灯：24 个赔率格上一段 3 格的红色灯串，顺时针跑，
   * 加速 → 高速 → 收成 1 格减速 → 停在结果格并常亮。
   * 中央 24 个小灯泡这段只是整圈快闪，不参与跑灯。
   */
  // 中央奖停在特殊格（格号 8），普通局停在抽中的格
  const stopCell = willCenter ? SPECIAL_CELL : target

  startSpin()
  // 原机实测：跑灯期间中央四位数码管一直显示「本局押分总额」，不是滚动随机数
  centerDisp.value = padNum(spinTotal.value, 4)
  cellLit.value = []
  cellHit.value = []
  lampMode.value = 'off'
  await runCellChase(stopCell, {
    onIntroEnd: startStrobe,
    onFastEnd: () => {
      // 高速段结束、开始减速时：跑灯曲收掉，换成前导音（原机短采样反复触发，持续到停灯）
      stopSpin(0.03)
      startLead(2.4)
    },
  })
  stopLead(0.05)
  stopStrobe()
  // 天女散花局（停在左右中部的 Joker 格、且不进中央奖）：0x1537 开头没有「全盘确认闪」，
  // 直接进入「原处滴滴滴 + 随机分指针跑动」。若铺全盘 23 格就会变成错误的全红，所以只做短停顿。
  const isJoker = !willCenter && CELLS[target].sym === 'pig'
  let preRes = null   // 普通局预结算结果（传给 confirmStop / resolveCell，避免二次掷倍率）
  if (isJoker) {
    cellLit.value = [stopCell]
    await sleep(600)
  } else {
    // 普通局先预结算：中奖倍数 <10 的局，真机不做「全盘确认闪」，直接报名称出结果。
    preRes = settleCell(target, bets.value)
    const skipFlash = preRes.type === 'win' && preRes.mult < 10
    // 停灯确认闪：真机停灯后，结果格先常亮停顿约 1.4s，
    // 然后「结果格单亮 ↔ 除结果格外全盘 23 格亮」交替闪约 5s（周期 ~240ms），
    // 之后才进入中央奖演出或普通结算（_show/s1..s3.txt 逐帧一致）。
    // 例外：中奖倍数 <10 → 跳过交替闪，常亮停顿后直接进结算。
    await confirmStop(stopCell, skipFlash)
  }
  // 停灯瞬间：原机在中央奖停灯时先连响两声提示音（实录 31.02–31.58s）；
  // 普通局停灯没有这一声，所以只在中奖进中央时才响
  if (willCenter) playStopDing()

  if (willCenter) {
    await playCenter(prize)
  } else {
    await resolveCell(target, preRes)
  }
}

/**
 * 停灯确认闪（真机逐帧实测，普通局与中央奖局通用）：
 *   停住后结果格常亮停顿 ~1.4s → 单格亮 ↔ 全盘亮交替闪（周期 ~240ms，约 5s）。
 * 全盘亮 = 除结果格外其余 23 格全部点亮，结果格保持灭，形成「反白」对比。
 * skipFlash（中奖倍数 <10）：真机常亮停顿后直接报名称出结果，不做交替闪。
 */
async function confirmStop(stopCell, skipFlash = false) {
  const rest = ALL_CELLS.filter((i) => i !== stopCell)
  cellLit.value = [stopCell]
  await sleep(1400)
  if (skipFlash) return
  // 约 20 次交替（5s / 0.24s），奇偶周期 233/250ms 取近似 240ms
  for (let i = 0; i < 20; i++) {
    cellLit.value = (i % 2 === 0) ? rest : [stopCell]
    await sleep(240)
  }
  cellLit.value = [stopCell]
}

/* ================= 中央特殊奖演出（规则 / 灯效参照 fruit-machine） ================= */

/** 清空中央奖的灯效层 */
function resetCenterFx() {
  cellBurst.value = []
  cellSparkle.value = []
  cellRainbow.value = []
  cellHit.value = []
  train.value = null
  circleBig.value = false
}

const ALL_CELLS = CELLS.map((_, i) => i)
const EVEN_CELLS = ALL_CELLS.filter((i) => i % 2 === 0)
const ODD_CELLS = ALL_CELLS.filter((i) => i % 2 === 1)


/**
 * 灯效 CSS 动画周期（秒），只影响 cellBurst / cellSparkle 的闪烁节奏，
 * 不再参与发声：特殊奖的声音已全部改由 ROM 采样命令驱动（见 prizeShow.js）。
 */
const TICK_RHYTHM = {
  // 大三元 / 小三元 / 大四喜：逐格点名，一步步上行，越来越急
  combo: { pulse: 0.085, from: 1.00, to: 1.90, gain: 0.40 },
  // 通通有奖：全盘同闪，稳、密、齐（不上行，强调「一起」）
  allwin: { pulse: 0.125, from: 1.05, to: 1.05, gain: 0.50 },
  // 大满贯：低沉庄重的大钟点，慢而重
  grand: { pulse: 0.210, from: 0.62, to: 0.62, gain: 0.58 },
  // 双响炮：炮声（一炮两响，间隔 80ms），不再用灯步敲击冒充
  cannon: { pulse: 0.180, from: 0.68, to: 0.68, gain: 0.70 },
  // 开火车：轮轨声走 sound.js 的 playTrainStep（低频哐当），不再用这套灯步敲击；
  // pulse 仍给到 lampPulse，让整列车跑动期间的灯效 CSS 周期跟着走
  train: { pulse: 0.120, from: 0.86, to: 1.26, gain: 0.38 },
  // 彩金：急密的高音连打
  jackpot: { pulse: 0.070, from: 1.35, to: 1.35, gain: 0.42 },
}


/**
 * 特殊奖演出 = 按 8051 固件例程生成时间轴后逐帧执行（见 src/prizeShow.js）。
 *
 * 每条时间轴都对应 ROM 里的具体地址：
 *   0x302E 组合奖 / 0x4164 通通有奖 / 0x2A14 大满贯 / 0x3D8F 开火车 / 0x563E 彩金
 * 灯位掩码的位序由 artwork default.lay 的 LED 坐标对齐 CELLS 得到，
 * 声音是 ROM 每一步实际发出的采样命令（0xA4..0xA7 / 0xA0 / 0xAB / 0xB6..0xB8 /
 * 0x88 / 0x8B / 0x89），播的是 OKI MSM6295 采样本体。
 */
/* 10 条奖名播报命令（99/9A/9B/9C/9D/AA/AB + 跨 bank 的 B0_9C/B2_9C/B6_85）：
 *  播报必须压过 7.75s 背景乐 */
const ANNOUNCE_SET = new Set(Object.values(ANNOUNCE).filter((v) => v != null))

async function playPrizeShow(prize, startCell = SPECIAL_CELL) {
  const show = buildPrizeShow(prize.name, startCell)
  if (!show) {
    console.warn('[prize] ROM 没有该奖项的演出路径', prize.name)
    await sleep(420)
    return
  }
  replayState.value = {
    route: show.route, name: prize.name, applied: 0, frames: show.frames.length,
  }
  const started = performance.now()
  let fi = 0
  let si = 0
  let lastCmd = -1
  let lastCmdAt = -1e9
  await new Promise((resolve) => {
    const timer = window.setInterval(() => {
      const el = performance.now() - started
      while (si < show.sounds.length && show.sounds[si][0] <= el) {
        const [st, cmd] = show.sounds[si]
        // 同一采样 60ms 内不重复触发，模拟声音板单声部重触发
        if (cmd !== lastCmd || st - lastCmdAt > 60) {
          // 奖名播报压过背景乐，否则 7.75s 的 B4 会把它盖住
          const gain = ANNOUNCE_SET.has(cmd) ? 1.0 : cmd === 0xb4 ? 0.32 : 0.85
          playOki(cmd, { gain })
          lastCmd = cmd
          lastCmdAt = st
        }
        si++
      }
      let dirty = false
      while (fi < show.frames.length && show.frames[fi][0] <= el) {
        const fr = show.frames[fi]
        cellLit.value = maskToCells(fr[1])
        fi++
        dirty = true
      }
      if (dirty) {
        replayState.value = {
          route: show.route, name: prize.name, applied: fi, frames: show.frames.length,
        }
      }
      if (el >= show.duration) {
        clearInterval(timer)
        // 演出到点即停背景乐（0xB4 长 7.75s，短演出如小三元 3~4s，
        // 不停会压在中奖曲甚至下一局上 —— 真机在进结算前背景乐已收尾）
        stopOkiBgm(0.6)
        // 双响炮：固件收尾把落格换成正对面再显示一次 ⇒ 两格同时常亮
        if (show.hit) cellHit.value = show.hit.slice()
        resolve()
      }
    }, 8)
  })
  // 演出结束停在落定格（天女散花停在两个指针的落点，其它奖停在特殊格）
  const last = show.frames.length ? maskToCells(show.frames[show.frames.length - 1][1]) : []
  cellLit.value = last.length ? last : [startCell]
  return show
}

/** 中央奖总演出。赔付按 rules.js，灯位/声音按固件例程。 */
async function playCenter(prize) {
  resetCenterFx()
  cellLit.value = [SPECIAL_CELL]
  cellHit.value = []
  centerPrize.value = prize
  const ci = CIRCLES.findIndex((c) => c.name === prize.name)
  litCircles.value = ci >= 0 ? [ci] : []
  centerDisp.value = padNum(spinTotal.value, 4)
  const rhythm = TICK_RHYTHM[prize.kind] || TICK_RHYTHM.combo
  lampPulse.value = rhythm.pulse

  // 双响炮：真机由普通落格触发（0x59C4 三道闸排除特殊格 {06,07,08,12,13,14}），
  // 网页中央奖固定停在特殊格，这里随机抽一个有赔率的普通格当炮位，
  // 赔付（cannonResult）与灯效（buildCannon）共用同一落格 —— 一炮两响落点不再固定
  let showStart = SPECIAL_CELL
  if (prize.kind === 'cannon') {
    const pool = CELLS.map((c, i) => i).filter((i) => CELLS[i].odds && i !== SPECIAL_CELL && CELLS[i].sym !== 'pig')
    showStart = pool[Math.floor(Math.random() * pool.length)]
  }

  // 赔付仍按 ROM 规则计算，与演出时间轴相互独立
  let win = 0
  if (prize.kind === 'combo') win = comboWin(prize, bets.value)
  else if (prize.kind === 'grand') win = grandWin(bets.value)   // [ROM 0x1C7F] 押特殊格注 × 30
  else if (prize.kind === 'allwin') win = allBetWin(prize, bets.value)
  else if (prize.kind === 'cannon') win = cannonResult(prize, bets.value, showStart).win
  else if (prize.kind === 'train') {
    const head = randInt(0, CELLS.length - 1)
    const cars = 2 + randInt(0, 7)
    win = trainResult(bets.value, head, cars).win
  } else if (prize.kind === 'jackpot') {
    // 规则文档：彩金 = 清空彩金池，全数赔付（池空则本局无奖，不补假分）
    win = Math.max(0, jp.value)
    jp.value = 0
  }

  await playPrizeShow(prize, showStart)

  centerDisp.value = padNum(win, 4)
  // 大满贯横幅显 ROM 固定倍率 30；其余奖项用各自 [推定] 倍率；win=0 不挂倍率
  const shownMult = win > 0
    ? (prize.mult > 0 ? prize.mult : (prize.kind === 'grand' ? SPECIAL_RATE : null))
    : null
  specialBanner.value = { name: prize.name, mult: shownMult }

  // 演出时间轴里已按 ROM 的采样命令播了该奖的音效，这里不再叠加 RES_PRIZE，
  // 否则同一句奖名会响两遍。中奖曲 startWin 仍照原机时序接在后面。
  if (win > 0) {
    await award(win, shownMult ? `【${prize.name}】${shownMult} 倍！` : `【${prize.name}】`, true)
  } else {
    toast(`【${prize.name}】对应的图案没有押注，本局无奖`, 2200)
    await award(0, `【${prize.name}】`, true)
  }
}

/**
 * 播放「落点专属结果音效」并走完原机时序：
 *   结果音效 → 静默约 0.6s（之后才可能接中奖曲）
 * 原机停在哪格就播哪个音效，中奖与未中奖都一样。
 */
async function playResultFor(sym, grade = null, prizeName = null) {
  const key = playResult(sym, grade, prizeName)
  const dur = getKeyDuration(key, 1.0)
  await sleep(Math.max(400, dur * 1000))
  stopResult(0.05)
  await sleep(600)
}

async function resolveCell(cellIdx, preRes = null) {
  const cell = CELLS[cellIdx]
  // preRes：playRound 停灯前预结算的结果（保证与「是否跳过全盘确认闪」同一把倍率）
  const res = preRes || settleCell(cellIdx, bets.value)
  if (res.type === 'joker') { await doJackpot(cellIdx); return }
  if (res.type === 'win') {
    // 固件 0x1C51/0x1FE0：停格瞬间中央数码管显示的是「倍数」（获奖分 = 单位押分 × 该值），
    // 获奖分本身只走 WIN 行（award 里的 winDisp）与余额灯，不上中央数字格。
    // MAME 实测（tests/mame/windisp2.txt）：code 0x02（赔率 5）停格即显示 10 并冻结到比倍邀请。
    centerDisp.value = padNum(res.mult, 4)
    // 结果音效期间停留在结果格上的红灯保持常亮（固件 0x21F6/21FE：只点亮落格）
    await playResultFor(cell.sym)
    // 固件小奖演出（MAME 全押注采集 0x02/0x05 中奖局逐帧证实）：
    //   全灭 → 落格慢闪 2 下（约 150ms 半周期）→ 常亮定格，之后才报倍数出分。
    // 这里手动开关 cellLit 控制节奏，不用 .flash 的 CSS 无限闪（那是比倍邀请的 1↔2 交替）。
    cellLit.value = []
    await sleep(150)
    for (let i = 0; i < 2; i++) {
      cellLit.value = [cellIdx]   // 原机只闪「当前落点这一格」，不会带亮同图案其它格
      await sleep(150)
      cellLit.value = []
      await sleep(150)
    }
    cellLit.value = [cellIdx]
    await award(res.win, `${SYM_NAME[cell.sym]} ${res.mult} 倍！`)
  } else {
    // 未中奖：原机结果格红灯继续常亮（不闪），之后没有中奖曲
    await playResultFor(cell.sym)
    centerDisp.value = padNum(0, 4)
    // 规则文档：未中奖时，押注额 ×5% 累积入彩金池（上限 5000）
    const add = Math.max(1, Math.round(totalBet.value * JP_RATE))
    jp.value = Math.min(JP_CAP, jp.value + add)
    toast('未中奖，再接再厉！')
    await sleep(900)
    // 规则文档：每次未中时有 3% 概率随机触发彩金，触发即清空彩金池全数赔付
    if (jp.value > 0 && Math.random() < JP_HIT) {
      await hitJackpotPool()
    }
    await sleep(1000)
    endSpin()
  }
}

/* ================= 比倍（比大 / 比小） ================= */

const doubleState = ref(null)   // { amount, round, history:[], waiting }
const doubleResult = ref(null)  // { win, card, choice }

/*
 * 比倍输入统一走 chooseDouble()：面板按钮与键盘 H / L / S 共用同一条通路。
 * 20s 内不选自动按「收分」处理，避免玩家离开后流程卡死（推定，原机无倒计时证据）。
 */
const DOUBLE_TIMEOUT = 12000
let doubleResolve = null
let doubleTimer = 0

function askDouble() {
  return new Promise((resolve) => {
    doubleResolve = resolve
    clearTimeout(doubleTimer)
    doubleTimer = window.setTimeout(() => chooseDouble('take'), DOUBLE_TIMEOUT)
  })
}

function chooseDouble(choice) {
  if (!doubleResolve) return
  clearTimeout(doubleTimer)
  const r = doubleResolve
  doubleResolve = null
  r(choice)
}

async function doubleUp(amount) {
  let cur = amount
  const history = []
  doubleResult.value = null
  // 比倍面板占满中央，特殊奖横幅先撤掉，避免压在面板后面
  specialBanner.value = null
  // 原机比倍金额显示在顶部 WIN 数码管上，跟着翻倍一起跳
  winDisp.value = cur
  for (let round = 1; round <= DOUBLE_MAX; round++) {
    doubleState.value = { amount: cur, round, history: [...history], waiting: true }
    const choice = await askDouble()
    if (choice === 'take') {
      // 收分：原机播「拜拜」语音
      sfx(DOUBLE_VOICE.bye)
      await sleep(getKeyDuration(DOUBLE_VOICE.bye, 0.9) * 1000)
      break
    }
    // 按键即播语音：比大 → 「大」，比小 → 「小」（OKI b3_s016 / s017）
    sfx(choice === 'high' ? DOUBLE_VOICE.high : DOUBLE_VOICE.low)
    doubleState.value = { amount: cur, round, history: [...history], waiting: false }
    // 开牌：2~13 随机、7 不出现（11 张牌面），点数即牌面值
    const card = drawDoubleCard()
    await sleep(700)
    sfx(cardVoice(card))
    await sleep(Math.max(420, getKeyDuration(cardVoice(card), 0.5) * 1000))
    const win = judgeDouble(choice, card)
    history.push({ choice, card, win })
    doubleState.value = { amount: cur, round, history: [...history], waiting: false }
    doubleResult.value = { win, card, choice }
    if (win) {
      cur *= 2
      winDisp.value = cur
      doubleState.value = { amount: cur, round, history: [...history], waiting: false }
      await sleep(900)
      doubleResult.value = null
    } else {
      cur = 0
      winDisp.value = 0
      doubleState.value = { amount: 0, round, history: [...history], waiting: false }
      await sleep(900)
      break
    }
  }
  doubleState.value = null
  doubleResult.value = null
  return cur
}

async function award(win, title, skipWinMusic = false) {
  phase.value = 'award'
  if (win > 0) {
    // 中央奖实录已含中奖曲，不再叠加；普通局才按奖级另选曲
    if (!skipWinMusic) startWin(tierOf(win))
    // 原机实测：WIN 数码管是「一次性跳到」中奖分，没有滚动计数动画
    winDisp.value = win
    await sleep(900)

    // 比倍：让玩家选择比大 / 比小 / 收分
    const finalWin = await doubleUp(win)

    if (finalWin > 0) {
      const c0 = credit.value
      const w0 = winDisp.value
      await Promise.all([
        tween(credit, 'value', c0, Math.min(99999, c0 + finalWin), 1100),
        tween(winDisp, 'value', w0, 0, 1100),
      ])
      toast(`${title}  中得 ${finalWin} 分！`, 2000)
    } else {
      await tween(winDisp, 'value', winDisp.value, 0, 700)
      toast('比倍失败，本局未得分', 1800)
    }
    stopWin(0.35)
  }
  await sleep(400)
  endSpin()
}

/**
 * 彩金池命中（规则文档：每次未中奖有 3% 概率随机触发）。
 * 中彩金 = 清空彩金池、全数赔付，播巨奖曲 + 金币雨。
 */
async function hitJackpotPool() {
  const amount = jp.value
  if (amount <= 0) return
  jp.value = 0
  showJackpot.value = true
  startWin(4)
  winDisp.value = 0
  await tween(winDisp, 'value', 0, amount, 1600)
  await sleep(900)
  credit.value = Math.min(99999, credit.value + amount)
  await sleep(1500)
  stopWin(0.4)
  showJackpot.value = false
  winDisp.value = 0
  toast(`💰 彩金！赢得 ${amount} 分！`, 2500)
}

async function doJackpot(cellIdx = SPECIAL_CELL) {
  // 天女散花（金猪格落定触发的专属演出，规则文档里同段叫「Joker 分牌」，
  // 本机面板/播报都叫天女散花，所以界面文字一律用「天女散花」）：
  // ① 起始格亮起 → ② 随机分 1~2 个指针跑动（灯色不变，仍是同一串红灯）→ ③ 方向相反
  // ④ 落点不重复、不回起点 → ⑤ 各按该格赔率 × 押注赔付 → ⑥ 第二个指针晚停
  // 固件对应 0x1537（金猪格 → 0x5952 → 59h.0=1 → 播 9Dh → 0x1537）
  centerPrize.value = { name: '天女散花', kind: 'combo' }
  const show = await playPrizeShow(centerPrize.value, cellIdx)

  // 逐格累加：lands 是灯位 pos 序列（0..23），换成 CELLS 下标再结算
  // 自身（金猪格，含起点与另一只金猪）没有赔率，一律不计为中奖位置
  const lands = show?.lands || []
  let total = 0
  const hits = []
  for (const pos of lands) {
    const ci = posToCell(pos)
    const cell = CELLS[ci]
    if (ci === cellIdx || cell.sym === 'pig' || !cell.odds) continue
    const bi = SYM_TO_BET[cell.sym]
    const bet = bets.value[bi] || 0
    if (bet <= 0) continue                     // 该图案没押，这格不贡献
    const mult = rollOdds(cell)
    total += bet * mult
    hits.push(`${SYM_NAME[cell.sym]}${mult}倍`)
  }

  centerDisp.value = padNum(total, 4)
  specialBanner.value = { name: '天女散花', mult: null }
  await sleep(500)

  if (total > 0) {
    await award(total, `【天女散花】${hits.length} 个落点：${hits.join(' + ')}`, true)
  } else {
    toast('天女散花：指针停的图案都没押注，本局无奖', 2200)
    await award(0, '【天女散花】', true)
  }
}

function endSpin() {
  lastRoundEnd = Date.now()
  bets.value = bets.value.map(() => 0)
  lampMode.value = 'off'
  cellLit.value = []
  cellHit.value = []
  litCells.value = []
  litCircles.value = []
  resetCenterFx()
  centerPrize.value = null
  stopStrobe()
  specialBanner.value = null
  phase.value = 'idle'
  stopSpin()
  stopWin(0.15)
  stopResult(0.1)
  // 兜底：任何路径清场都不许残留演出背景乐（0xB4）
  stopOkiBgm(0.25)
  // 灯步敲击是一次性振荡器（30ms 自结束），无需停；这里只把节拍复位给下一局
  lampPulse.value = 0.15
  // 回到待机：仅在 CREDIT = 0 时播演示曲（原机有分时静音）
  syncAttract()
}

/* ================= 键盘 ================= */

function onKey(e) {
  markActive()
  // 比倍期间：H / L / S 与空格交给比倍输入，其余按键忽略
  if (doubleState.value) {
    const k = e.key.toLowerCase()
    if (k === 'h') { e.preventDefault(); chooseDouble('high') }
    else if (k === 'l') { e.preventDefault(); chooseDouble('low') }
    else if (k === 's' || e.code === 'Space') { e.preventDefault(); chooseDouble('take') }
    return
  }
  const k = e.key.toLowerCase()
  if (e.code === 'Space') {
    e.preventDefault()
    start()
  } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    // 规则文档：Enter 投币，每次 +10 分
    e.preventDefault()
    insertCoin(1)
  } else if (e.key >= '1' && e.key <= '8') {
    addBet(Number(e.key) - 1)
  } else if (k === 'm') {
    maxBets()
  } else if (k === 'r') {
    replayBets()
  } else if (k === 'x' || k === 'c') {
    // X = 取消押注；C 为旧键位，保留
    clearBets()
  } else if (k === 'h') {
    showHelp.value = !showHelp.value
  }
}

/** 投币：原机 1 枚 = 10 分，伴随 AY 合成的投币音 */
function insertCoin(n = 1) {
  if (!audioReady.value) enterGame()
  markActive()
  credit.value = Math.min(99999, credit.value + 10 * n)
  sfx('coin')
  stopAttract(0.05)
}

/* ================= 模板辅助 ================= */

const px = (v) => `${v}px`
const cellStyle = (c) => ({ left: px(c.x), top: px(c.y), width: px(c.w), height: px(c.h) })
const dotStyle = (d) => ({ left: px(d[0] - 17), top: px(d[1] - 17), width: px(34), height: px(34) })
const allDots = RINGS.flat()

/*
 * 中央 24 个小灯泡只有两种状态：亮 / 灭。
 * 待机时整圈慢闪（5Hz）；跑灯期整圈快闪（~15Hz）；其余时候全灭。
 */
function dotClass() {
  return lampMode.value === 'idle' || lampMode.value === 'strobe' ? 'on' : ''
}

const winDigits = computed(() => digitsOf(padNum(winDisp.value, 5)))
const creditDigits = computed(() => digitsOf(padNum(credit.value, 5)))
const centerDigits = computed(() => centerDisp.value.padEnd(4, ' ').slice(0, 4).split(''))
const jackpotCoins = Array.from({ length: 18 }, (_, i) => ({
  left: (i * 37 + 13) % 96,
  delay: (i % 6) * 0.18,
  emoji: ['💰', '🧧', '🪙', '🐷'][i % 4],
}))

function onFirstClick() {
  if (!audioReady.value) enterGame()
}

// 演示模式：?demo=1 自动下注并开局（便于测试/截图）
function onVis() {
  if (!audioReady.value) return
  if (document.hidden) stopAllMusic()
  else syncAttract()
}
onMounted(() => {
  loadPrefs()
  volume.value = getVolume()
  document.addEventListener('visibilitychange', onVis)
  if (location.search.includes('demo')) {
    setTimeout(() => {
      enterGame()
      credit.value += 200
      ;[0, 2, 5, 7].forEach((i) => { for (let k = 0; k < 10; k++) addBet(i) })
      start()
    }, 600)
  }
})
</script>

<template>
  <div class="viewport" @pointerdown="onFirstClick">
    <!-- 调试角标：带 ?center=1 / ?prize= 时提醒当前不是正常概率 -->
    <div v-if="DEBUG.label" class="debug-badge">{{ DEBUG.label }}</div>
    <!-- --lamp-pulse：灯步节拍，灯效动画与敲击共用（见 TICK_RHYTHM） -->
    <div class="stage" :style="{ transform: `scale(${scale})`, '--lamp-pulse': lampPulse + 's' }">
      <!-- 底图 -->
      <img class="layer layer0" :src="bg0Url" alt="" />
      <!--
        灯位层：MAME default.lay 中 led/ledx/ledy/ledb 元素定义在 background1/2 之前，
        真机是「灯在美术下面、透过镂空显示」。因此这里的灯必须夹在 bg0 与 bg1/bg2 之间，
        绝不能盖在图案/赔率数字/奖名文字之上。
      -->
      <!-- 外圈 24 格跑马灯（红灯串）/ 中奖格红白闪 -->
      <div
        v-for="(c, i) in CELLS"
        :key="'c' + i"
        class="cell-hl"
        :class="{
          run: cellLit.includes(i) || cellHit.includes(i),
          flash: litCells.includes(i),
        }"
        :style="cellStyle(c)"
      />
      <img class="layer layer1" :src="bg1Url" alt="" />
      <img class="layer layer2" :src="bg2Url" alt="" />

      <!-- 中央奖灯效层（盖在棋盘之上，做法对应参考实现的 active / flash / sparkle / train） -->
      <div
        v-for="(c, i) in CELLS"
        :key="'x' + i"
        class="lamp-fx"
        :class="{
          burst: cellBurst.includes(i),
          sparkle: cellSparkle.includes(i),
          rainbow: cellRainbow.includes(i),
          engine: train && train.engine === i,
          car: train && train.cars.includes(i),
        }"
        :style="cellStyle(c)"
      />

      <!-- 三圈跑灯 -->
      <div
        v-for="(d, i) in allDots"
        :key="'d' + i"
        class="dot"
        :class="dotClass(i)"
        :style="dotStyle(d)"
      />

      <!-- 8 个奖名圈：命中 = artwork ledb 的深蓝圆盘 + 放大脉冲。
           奖名文字由 background2 油墨自己印着，这里不再叠加文字（原机没有） -->
      <div
        v-for="(c, i) in CIRCLES"
        :key="'g' + i"
        class="circle-hl"
        :class="{ on: litCircles.includes(i), big: litCircles.includes(i) && circleBig }"
        :style="cellStyle(c)"
      />

      <!-- WIN 数码管 -->
      <div class="led-row" style="left: 190px; top: 155px; width: 490px; height: 135px">
        <SevenSeg v-for="(d, i) in winDigits" :key="'w' + i" :ch="d" style="flex: 1" />
      </div>
      <!-- CREDIT 数码管 -->
      <div class="led-row" style="left: 930px; top: 155px; width: 490px; height: 135px">
        <SevenSeg v-for="(d, i) in creditDigits" :key="'r' + i" :ch="d" style="flex: 1" />
      </div>
      <!-- 中央数码管 -->
      <div class="led-row" style="left: 665px; top: 870px; width: 270px; height: 90px">
        <SevenSeg v-for="(d, i) in centerDigits" :key="'m' + i" :ch="d" style="flex: 1" />
      </div>
      <!-- 底部 8 组下注数码管 -->
      <div
        v-for="(bx, i) in BET_DIGIT_X"
        :key="'b' + i"
        class="led-row"
        :style="{ left: bx + 'px', top: '1662px', width: '130px', height: '90px' }"
      >
        <SevenSeg :ch="padNum(bets[i], 2)[0]" style="flex: 1" />
        <SevenSeg :ch="padNum(bets[i], 2)[1]" style="flex: 1" />
      </div>

      <!-- JP 彩金池 -->
      <div class="jp-badge">
        <span class="jp-value">{{ jp }}</span>
      </div>

      <!-- 下注按钮热区 -->
      <div
        v-for="(b, i) in BET_BTNS"
        :key="'bt' + i"
        class="bet-zone"
        :class="{ active: bets[i] > 0 }"
        :style="cellStyle(b)"
        @pointerdown.prevent="addBet(i); startHold(i)"
        @pointerup="stopHold"
        @pointerleave="stopHold"
        @contextmenu.prevent="subBet(i)"
      >
        <div class="bet-tag" v-if="bets[i] > 0">{{ bets[i] }}</div>
      </div>

      <!-- 提示条 -->
      <transition name="fade">
        <div v-if="toastMsg" class="toast">{{ toastMsg }}</div>
      </transition>

      <!-- 特殊奖横幅 -->
      <transition name="fade">
        <div v-if="specialBanner" class="special-banner">
          <div class="sb-name">{{ specialBanner.name }}</div>
          <div v-if="specialBanner.mult" class="sb-mult">× {{ specialBanner.mult }}</div>
        </div>
      </transition>

      <!-- 彩金池命中（未中奖时 3% 概率触发，清空彩金池全数赔付） -->
      <div v-if="showJackpot" class="jackpot-overlay">
        <div class="coins">
          <span
            v-for="(c, i) in jackpotCoins"
            :key="i"
            class="coin"
            :style="{ left: c.left + '%', animationDelay: c.delay + 's' }"
          >{{ c.emoji }}</span>
        </div>
        <div class="jk-card">
          <div class="jk-title">💰 JACKPOT 彩金 💰</div>
          <div class="jk-amount">{{ winDisp }}</div>
          <div class="jk-sub">恭喜恭喜！财源滚滚来！</div>
        </div>
      </div>

      <!-- 玩法说明 -->
      <div v-if="showHelp" class="help-overlay" @click.self="showHelp = false">
        <div class="help-card">
          <div class="help-title">🍎 台湾水果机 · 玩法说明</div>
          <div class="help-body">
            <p><b>流程：</b>投币 → 押注 → 按空格启动 → 跑灯 → 停在哪个图案上，就按该图案的押注额 × 该格赔率赔付。</p>
            <p><b>投币：</b>按 <b>Enter</b> 或「投币」按钮，每次 +10 分。初始 <b>200 分</b>、彩金池 <b>57 分</b>。</p>
            <p><b>押注：</b>按 <b>1~8</b> 或点击底部 8 个图案，每点一次 +1 分（长按连加，右键退 1）。单注上限 99 分。<br />
              <span class="dim">[1] BAR　[2] 99　[3] 双星　[4] 西瓜　[5] 铃铛　[6] 芒果　[7] 橙子　[8] 苹果</span></p>
            <p><b>天女散花：</b>跑灯停在左右两侧的 <b>Joker</b> 格时触发。该格先原地滴滴亮起，再随机分出 <b>1~2 个指针</b>跑动（灯色不变，仍是同一串红灯）；两个指针方向必定相反、落点互不重复，第二个指针晚停；每个落点各按「该图案押注 × 该格赔率」赔付并累加。</p>
            <p><b>中心奖：</b>每次跑灯约 <b>22%</b> 概率进中心奖（落在特殊格），按权重抽一项，倍率只作用在它指定的图案押注上：</p>
            <p class="dim">
              开火车 28%（车头带 2~9 节车厢，压住的灯位按各自倍率赔） ·
              双响炮 13%（正对面两格同时中） ·
              通通有奖 11%（全部押注 ×20） ·
              大三元 10%（BAR/99/双星 ×80） ·
              大四喜 10%（BAR/99/双星/西瓜 ×50） ·
              小三元 10%（西瓜/铃铛/芒果 ×30） ·
              彩金 10%（清空彩金池） ·
              大满贯 8%（押 BAR 注 × 30，真机公式）
            </p>
            <p><b>比倍：</b>中奖后自动开牌。系统随机开出 <b>2~13</b> 的点数（<b>7 不出现</b>）：<b>比小</b>=2~6 点、<b>比大</b>=8~13 点。猜中奖金 ×2；固件不设连比次数上限，随时「收分」离场。键盘 H / L / S。</p>
            <p><b>彩金池：</b>未中奖时，押注额 ×5% 进池（上限 5000）；每次未中另有 3% 概率直接中彩金，中则清空池子全数赔付。</p>
            <p><b>快捷键：</b>Enter 投币 · 1~8 押注 · 空格 开始 · M 最大押注 · R 续押上局 · X 取消押注 · H 本说明</p>
            <p><b>待机：</b>20 秒无操作播放背景音乐，25 秒无押注进入待机（灯位呼吸闪）；任意操作退出。</p>
            <p class="dim">本游戏为娱乐复刻版，仅供怀旧与娱乐，不涉及任何真实货币。</p>
          </div>
          <button class="btn gold" @click="showHelp = false">知道了</button>
        </div>
      </div>

      <!-- 比倍面板 -->
      <div v-if="doubleState" class="double-overlay">
        <div class="db-card">
          <div class="db-title">比 倍</div>
          <div class="db-amount">{{ doubleState.amount }}</div>
          <div class="db-round">第 {{ doubleState.round }} 次</div>
          <div class="db-hist" v-if="doubleState.history.length">
            <span
              v-for="(h, i) in doubleState.history"
              :key="i"
              class="db-chip"
              :class="{ w: h.win, l: !h.win }"
            >{{ h.choice === 'high' ? '大' : '小' }} {{ h.card }}</span>
          </div>
          <div v-if="doubleResult" class="db-result" :class="{ w: doubleResult.win }">
            {{ doubleResult.card }} 点 · {{ doubleResult.win ? '猜中！×2' : '猜错' }}
          </div>
          <div class="db-keys" v-if="doubleState.waiting">
            <button class="db-btn high" @click="chooseDouble('high')">
              <b>比 大</b><i>8 ~ 13 点</i><em>H</em>
            </button>
            <button class="db-btn low" @click="chooseDouble('low')">
              <b>比 小</b><i>2 ~ 6 点</i><em>L</em>
            </button>
            <button class="db-btn take" @click="chooseDouble('take')">
              <b>收 分</b><i>落袋为安</i><em>S</em>
            </button>
          </div>
          <div class="db-wait" v-else-if="!doubleResult">开 牌 中…</div>
        </div>
      </div>

      <!-- 控制栏（棋盘底部留白区） -->
      <div class="control-bar">
        <button class="btn" @click="insertCoin(1)">🪙 投币 +10 (Enter)</button>
        <button class="btn start" :disabled="phase !== 'idle'" @click="start">🎮 开始 (空格)</button>
        <button class="btn" :disabled="phase !== 'idle'" @click="maxBets">📈 最大 (M)</button>
        <button class="btn" :disabled="phase !== 'idle'" @click="replayBets">🔁 续押 (R)</button>
        <button class="btn" :disabled="phase !== 'idle'" @click="clearBets">🧹 取消 (X)</button>
        <button class="btn" :disabled="phase !== 'idle'" @click="cashOut">💵 退币</button>
        <div class="vol-box">
          <button class="btn small" @click="toggleMute">{{ muted ? '🔇' : '🔊' }}</button>
          <input
            class="vol"
            type="range"
            min="0"
            max="1"
            step="0.01"
            :value="volume"
            @input="changeVolume"
          />
        </div>
        <button class="btn" @click="showHelp = !showHelp">❓ 玩法</button>
      </div>

      <!-- 音频解锁层（浏览器要求用户交互后才能播放声音） -->
      <div v-if="!audioReady" class="audio-gate" @click="enterGame">
        <div class="gate-card">
          <div class="gate-pig">🐷</div>
          <div class="gate-title">金 猪 赐 福</div>
          <div class="gate-sub">点击进入 · 开启音乐与音效</div>
          <div class="gate-btn">▶ 进 入 游 戏</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.viewport {
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: #1a0505;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  padding-bottom: 46px;
}

/* 调试角标（仅带 ?center=1 / ?prize= 时出现） */
.debug-badge {
  position: absolute;
  left: 10px;
  top: 10px;
  z-index: 99;
  padding: 4px 10px;
  border-radius: 4px;
  background: rgba(255, 198, 0, 0.94);
  color: #3a2500;
  font: 600 13px/1.4 system-ui, -apple-system, sans-serif;
  letter-spacing: 0.3px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
  pointer-events: none;
}
.stage {
  width: 1600px;
  height: 1820px;
  position: relative;
  flex: none;
  user-select: none;
}
.layer {
  position: absolute;
  left: 0;
  top: 0;
  width: 1600px;
  height: 1820px;
  pointer-events: none;
}
/* 与 MAME default.lay 的元素顺序一致：bg0 → 灯 → bg1 → bg2 → 数码管/UI */
.layer0 { z-index: 1; }
.layer1 { z-index: 3; }
.layer2 { z-index: 4; }

/* ---- 格子高亮 ---- */
/*
 * 层次按 default.lay 的光路来（实测三层 PNG 的 alpha）：
 *   background0.png 在格子里是 230,230,230 的白色面板（灯就压在这上面）；
 *   background1.png 在 24 个格子里 alpha = 0（镂空），框线与外框才是不透明；
 *   background2.png 只有水果、赔率数字、金框这些「油墨」，中间是透明的。
 * ⇒ led 元素（red .8 / alpha .8 的 rect）必须夹在 bg0 与 bg1/bg2 之间：
 *   白光底被点成红色，油墨在上层照旧显示，所以亮灯时水果与赔率数字**一点不被遮**。
 *   之前把灯压在美术之上（z-index 5）并用半透明红，才会把图案和文字糊掉。
 * 取色直接照 layout：rgba(204,0,0,.8) 压在 230 白底上 = (209,46,46)，与真机截屏一致。
 */
.cell-hl {
  position: absolute;
  background: rgba(204, 0, 0, 0.8);
  opacity: 0;
  pointer-events: none;
  z-index: 2;                /* bg0(1) 之上、bg1(3)/bg2(4) 之下 */
}
.cell-hl.run {
  /* 点亮 = 整格铺红（layout: led state 0 → red .8 / alpha .8） */
  opacity: 1;
}
.cell-hl.flash {
  opacity: 1;
  /* 原机实测：中奖格红底/白底交替，约 0.4s 一档（周期 0.8s），灯环本身静止不闪 */
  animation: blink 0.8s steps(2) infinite;
}
@keyframes blink {
  50% { opacity: 0.12; }
}

/* ---- 中央奖灯效层（对应参考实现的 active / flash / sparkle / train / rainbow） ---- */
.lamp-fx {
  position: absolute;
  border-radius: 14px;
  border: 3px solid transparent;
  opacity: 0;
  pointer-events: none;
  /* 灯效必须瞬时切换：加过渡会让闪烁一直停在淡入淡出的中间态，看起来像没亮 */
  transition: none;
  /* 这一类是「灯效贴花」（描边/爆闪/彩虹），不是灯本身，必须盖在美术之上才看得见 */
  z-index: 5;
}
/* 组合奖点名：金/红交替爆闪（对应参考实现的 flash 十二拍）
   周期跟 --lamp-pulse 走：steps(2) 每半周期换一次色，正好等于「一步」 */
.lamp-fx.burst {
  opacity: 1;
  border-width: 4px;
  animation: lampBurst calc(var(--lamp-pulse, 0.15s) * 2) steps(2) infinite;
}
@keyframes lampBurst {
  0% {
    border-color: #ffd83d;
    background: radial-gradient(circle, rgba(255, 214, 90, 0.66) 0%, rgba(255, 130, 10, 0.42) 70%, rgba(220, 80, 0, 0.24) 100%);
    box-shadow: 0 0 34px rgba(255, 205, 60, 0.95), inset 0 0 28px rgba(255, 228, 150, 0.5);
  }
  100% {
    border-color: #ff2a00;
    background: radial-gradient(circle, rgba(255, 96, 40, 0.66) 0%, rgba(200, 20, 0, 0.45) 70%, rgba(140, 0, 0, 0.26) 100%);
    box-shadow: 0 0 40px rgba(255, 40, 0, 0.95), inset 0 0 28px rgba(255, 130, 90, 0.55);
  }
}
/* 单格爆闪（参考实现 sparkleBurst） */
.lamp-fx.sparkle {
  opacity: 1;
  animation: lampSparkle 0.5s ease-out 1;
}
@keyframes lampSparkle {
  0% { box-shadow: 0 0 0 rgba(255, 221, 68, 0); border-color: rgba(255, 221, 68, 0); }
  20% { box-shadow: 0 0 40px rgba(255, 221, 68, 0.7); border-color: #ffdd44; }
  40% { box-shadow: 0 0 80px rgba(255, 221, 68, 0.4); }
  60% { box-shadow: 0 0 40px rgba(255, 221, 68, 0.6); }
  80% { box-shadow: 0 0 20px rgba(255, 221, 68, 0.3); }
  100% { box-shadow: 0 0 0 rgba(255, 221, 68, 0); border-color: rgba(255, 221, 68, 0); }
}
/* 全盘彩虹（大满贯级）：常显，由边框动画自身循环变色
   六档颜色，一轮 = 6 个灯步，每换一色正好敲一下（大满贯的低沉钟点） */
.lamp-fx.rainbow {
  opacity: 1;
  border-width: 4px;
  animation: rainbowBorder calc(var(--lamp-pulse, 0.117s) * 6) linear infinite;
}
@keyframes rainbowBorder {
  0%   { border-color: #ff0044; box-shadow: 0 0 22px rgba(255, 0, 68, 0.55), inset 0 0 18px rgba(255, 0, 68, 0.25); }
  17%  { border-color: #ff8800; box-shadow: 0 0 22px rgba(255, 136, 0, 0.55), inset 0 0 18px rgba(255, 136, 0, 0.25); }
  33%  { border-color: #ffdd00; box-shadow: 0 0 22px rgba(255, 221, 0, 0.55), inset 0 0 18px rgba(255, 221, 0, 0.25); }
  50%  { border-color: #44ff88; box-shadow: 0 0 22px rgba(68, 255, 136, 0.55), inset 0 0 18px rgba(68, 255, 136, 0.25); }
  67%  { border-color: #00ddff; box-shadow: 0 0 22px rgba(0, 221, 255, 0.55), inset 0 0 18px rgba(0, 221, 255, 0.25); }
  83%  { border-color: #8800ff; box-shadow: 0 0 22px rgba(136, 0, 255, 0.55), inset 0 0 18px rgba(136, 0, 255, 0.25); }
  100% { border-color: #ff0044; box-shadow: 0 0 22px rgba(255, 0, 68, 0.55), inset 0 0 18px rgba(255, 0, 68, 0.25); }
}
/* 开火车：车头（最亮，带呼吸）/ 车厢 */
.lamp-fx.engine {
  opacity: 1;
  border-width: 6px;
  border-color: #ff4400;
  background: radial-gradient(circle, rgba(255, 130, 30, 0.9) 0%, rgba(170, 30, 0, 0.82) 62%, rgba(110, 14, 0, 0.7) 100%);
  box-shadow: 0 0 36px rgba(255, 68, 0, 1), inset 0 0 34px rgba(255, 140, 40, 0.7);
  transform: scale(1.05);
  animation: enginePulse 0.36s ease-in-out infinite alternate;
}
@keyframes enginePulse {
  0% { filter: brightness(1); box-shadow: 0 0 26px rgba(255, 68, 0, 0.85), inset 0 0 24px rgba(255, 110, 30, 0.55); }
  100% { filter: brightness(1.5); box-shadow: 0 0 52px rgba(255, 130, 30, 1), inset 0 0 40px rgba(255, 190, 90, 0.85); }
}
.lamp-fx.car {
  opacity: 1;
  border-width: 4px;
  border-color: #ffa040;
  background: radial-gradient(circle, rgba(255, 160, 60, 0.62) 0%, rgba(160, 60, 0, 0.55) 72%, rgba(110, 40, 0, 0.42) 100%);
  box-shadow: 0 0 20px rgba(255, 136, 51, 0.75), inset 0 0 20px rgba(255, 170, 90, 0.4);
}

/* ---- 跑灯 ---- */
.dot {
  position: absolute;
  border-radius: 50%;
  z-index: 2;
  /* 熄灭态：原机实拍为近黑（RGB 约 10,6,0） */
  background: radial-gradient(circle, #1a0803 0%, #0a0400 70%, #2a0a05 100%);
  box-shadow: inset 0 0 8px #000;
  pointer-events: none;
}
.dot.on {
  /* 点亮态：原机实拍中心为近白的暖色（约 254,185,180），外圈转红 */
  background: radial-gradient(circle, #fff3ec 0%, #ffbcae 22%, #ff4a22 55%, #b00000 100%);
  box-shadow:
    0 0 34px 12px rgba(255, 80, 30, 0.85),
    0 0 12px 3px rgba(255, 210, 170, 0.9);
}

/* ---- 奖名圈 ---- */
.circle-hl {
  position: absolute;
  border-radius: 50%;
  z-index: 2;
  /* 原机 artwork ledb：<disk> 颜色 RGB(0,0,0.8) → 不透明深蓝圆盘，位于奖名文字下层 */
  background: #0000cc;
  box-shadow: 0 0 26px 6px rgba(30, 80, 255, 0.55), inset 0 0 24px rgba(120, 170, 255, 0.45);
  opacity: 0;
  pointer-events: none;
  transform-origin: 50% 50%;
}
/* 命中：圆盘亮起并放大顶两下（参考实现 centerHit） */
.circle-hl.on {
  opacity: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  animation: centerHit 0.34s ease-in-out 3;
}
@keyframes centerHit {
  0%, 100% { transform: scale(1); filter: brightness(1); }
  50% { transform: scale(1.12); filter: brightness(1.55); box-shadow: 0 0 50px rgba(120, 170, 255, 0.9), inset 0 0 34px rgba(160, 200, 255, 0.6); }
}
/* 大奖（大满贯位）：蓝盘转红紫，大幅脉冲（参考实现 centerBigBang） */
.circle-hl.big {
  opacity: 1;
  animation: centerBigBang 0.22s ease-in-out 12;
}
@keyframes centerBigBang {
  0%, 100% {
    transform: scale(1.08);
    background: #0000cc;
    box-shadow: 0 0 34px rgba(255, 0, 68, 0.65), inset 0 0 26px rgba(255, 90, 140, 0.4);
  }
  50% {
    transform: scale(1.22);
    background: #8a0050;
    box-shadow: 0 0 62px rgba(255, 0, 68, 0.9), 0 0 110px rgba(255, 0, 68, 0.35);
  }
}

/* ---- 数码管 ---- */
.led-row {
  position: absolute;
  display: flex;
  gap: 10px;
  pointer-events: none;
  /* 数码管在 MAME layout 里定义在背景图之后，必须盖在 artwork 之上 */
  z-index: 5;
}

/* ---- JP 徽标 ---- */
.jp-badge {
  position: absolute;
  /* 压在面板「JP」金圆内部的下半部，数字直接落在圆里 */
  left: 712px;
  top: 246px;
  width: 176px;
  height: 46px;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 4;
  pointer-events: none;
}
.jp-value {
  font: bold 30px/1 'Courier New', monospace;
  color: #8e1400;
  text-shadow: 0 1px 0 rgba(255, 244, 210, 0.75), 0 0 6px rgba(255, 190, 90, 0.45);
}

/* ---- 下注热区 ---- */
.bet-zone {
  position: absolute;
  cursor: pointer;
  border-radius: 12px;
  transition: box-shadow 0.15s;
}
.bet-zone:hover {
  box-shadow: 0 0 0 4px rgba(255, 220, 120, 0.65), 0 0 24px rgba(255, 180, 60, 0.5);
}
.bet-zone.active {
  /* 规则文档：押注后对应图标灯位边框变为金色 */
  box-shadow: 0 0 0 4px rgba(255, 214, 96, 0.95), 0 0 28px rgba(255, 196, 60, 0.75);
}
.bet-tag {
  position: absolute;
  right: 6px;
  top: 4px;
  background: #d3271f;
  color: #fff;
  font: bold 24px/1.4 sans-serif;
  padding: 0 10px;
  border-radius: 14px;
  box-shadow: 0 0 10px rgba(255, 60, 0, 0.8);
  pointer-events: none;
}

/* ---- 提示 ---- */
.toast {
  position: absolute;
  left: 50%;
  top: 330px;
  transform: translateX(-50%);
  background: rgba(40, 6, 6, 0.9);
  border: 2px solid #ffcf5e;
  color: #ffe9b0;
  font: bold 30px/1.4 sans-serif;
  padding: 12px 34px;
  border-radius: 40px;
  white-space: nowrap;
  z-index: 30;
}
.fade-enter-active, .fade-leave-active { transition: opacity 0.25s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

/* ---- 特殊奖横幅 ---- */
/* 原机没有文字横幅，这是网页版的可读性补足；放在中央数码管上方的空档，不压住 4 位数码管 */
.special-banner {
  position: absolute;
  left: 50%;
  top: 39.5%;
  transform: translate(-50%, -50%);
  text-align: center;
  z-index: 25;
  pointer-events: none;
}
.sb-name {
  font: bold 64px/1.1 'STKaiti', 'KaiTi', serif;
  color: #ffd83d;
  text-shadow: 0 0 24px rgba(255, 130, 0, 0.95), 4px 4px 0 #7a1400;
}
.sb-mult {
  font: bold 46px/1.2 'Courier New', monospace;
  color: #ff5b3a;
  text-shadow: 0 0 16px rgba(255, 60, 0, 0.95), 3px 3px 0 #5a0a00;
}

/* ---- 彩金池命中（全屏卡片；与天女散花无关，天女散花走逐格累加） ---- */
.jackpot-overlay {
  position: absolute;
  inset: 0;
  background: rgba(60, 0, 0, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 40;
}
.jk-card {
  background: linear-gradient(180deg, #7a1408, #4a0a04);
  border: 6px solid #ffcf5e;
  border-radius: 30px;
  padding: 50px 90px;
  text-align: center;
  box-shadow: 0 0 80px rgba(255, 150, 0, 0.7);
}
.jk-title {
  font: bold 76px/1.2 'STKaiti', 'KaiTi', serif;
  color: #ffe27a;
  text-shadow: 0 0 20px rgba(255, 170, 0, 0.9);
}
.jk-amount {
  font: bold 110px/1.3 'Courier New', monospace;
  color: #ff4433;
  text-shadow: 0 0 24px rgba(255, 40, 0, 0.9);
}
.jk-sub {
  font: 34px/1.4 'STKaiti', 'KaiTi', serif;
  color: #ffd9a0;
}
.coins {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
.coin {
  position: absolute;
  top: -70px;
  font-size: 52px;
  animation: fall 1.9s linear infinite;
}
@keyframes fall {
  to { transform: translateY(1900px) rotate(360deg); }
}

/* ---- 帮助 ---- */
.help-overlay {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.6);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 50;
}
.help-card {
  width: 980px;
  max-height: 1500px;
  overflow: auto;
  background: linear-gradient(180deg, #5c1006, #3a0904);
  border: 5px solid #ffcf5e;
  border-radius: 26px;
  padding: 44px 60px;
  color: #ffe9c8;
}
.help-title {
  font: bold 52px/1.3 'STKaiti', 'KaiTi', serif;
  color: #ffd83d;
  text-align: center;
  margin-bottom: 26px;
}
.help-body p {
  font: 28px/1.7 sans-serif;
  margin: 14px 0;
}
.help-body b { color: #ffbc4a; }
.help-body .dim {
  font-size: 22px;
  color: #c99;
  margin-top: 26px;
}

/* ---- 比倍面板 ---- */
.double-overlay {
  position: absolute;
  inset: 0;
  background: rgba(30, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 45;
  pointer-events: auto;   /* 面板本身要能接按钮点击；比倍期间棋盘不可操作 */
  cursor: default;
}
.db-card {
  background: linear-gradient(180deg, #6a1206, #3a0904);
  border: 5px solid #ffcf5e;
  border-radius: 26px;
  padding: 36px 70px;
  text-align: center;
  box-shadow: 0 0 60px rgba(255, 150, 0, 0.6);
  min-width: 620px;
}
.db-title {
  font: bold 60px/1.2 'STKaiti', 'KaiTi', serif;
  color: #ffd83d;
  letter-spacing: 10px;
}
.db-amount {
  font: bold 96px/1.2 'Courier New', monospace;
  color: #ff4433;
  text-shadow: 0 0 20px rgba(255, 40, 0, 0.9);
}
.db-round {
  font: 28px/1.6 sans-serif;
  color: #ffd2a8;
}
.db-hist {
  margin-top: 14px;
  display: flex;
  gap: 10px;
  justify-content: center;
  flex-wrap: wrap;
}
.db-chip {
  font: bold 26px/1.4 sans-serif;
  padding: 4px 16px;
  border-radius: 20px;
  color: #fff;
}
.db-chip.w { background: #c0392b; }
.db-chip.l { background: #555; }
.db-result {
  margin-top: 16px;
  font: bold 44px/1.3 sans-serif;
  color: #999;
}
.db-result.w { color: #ffd83d; text-shadow: 0 0 16px rgba(255, 170, 0, 0.9); }
.db-keys {
  margin-top: 24px;
  display: flex;
  gap: 20px;
  justify-content: center;
}
.db-btn {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 168px;
  padding: 14px 20px 16px;
  border-radius: 16px;
  border: 3px solid #ffcf5e;
  background: linear-gradient(180deg, #8a1b08, #4a0b03);
  color: #ffe9b0;
  cursor: pointer;
  transition: transform 0.08s, box-shadow 0.15s, filter 0.15s;
  box-shadow: 0 5px 0 rgba(0, 0, 0, 0.45);
}
.db-btn b {
  font: bold 40px/1.15 'STKaiti', 'KaiTi', serif;
  letter-spacing: 3px;
  color: #ffd83d;
}
.db-btn i {
  font: normal 22px/1.3 sans-serif;
  font-style: normal;
  color: #ffc9a0;
}
.db-btn em {
  position: absolute;
  top: 6px;
  right: 10px;
  font: bold 18px/1 monospace;
  font-style: normal;
  color: rgba(255, 235, 190, 0.55);
}
.db-btn:hover { filter: brightness(1.18); }
.db-btn:active { transform: translateY(4px); box-shadow: 0 1px 0 rgba(0, 0, 0, 0.45); }
.db-btn.high { border-color: #ff7a4d; }
.db-btn.low { border-color: #6fd0ff; }
.db-btn.low b { color: #b7ecff; }
.db-btn.take { border-color: #ffd83d; background: linear-gradient(180deg, #a8720a, #5c3c02); }
.db-wait {
  margin-top: 24px;
  height: 96px;
  display: flex;
  align-items: center;
  justify-content: center;
  font: bold 34px/1.2 sans-serif;
  color: #ffd2a8;
  letter-spacing: 6px;
  animation: waitPulse 0.9s ease-in-out infinite;
}
@keyframes waitPulse {
  50% { opacity: 0.35; }
}

/* ---- 控制栏（位于棋盘底部留白区，随棋盘缩放） ---- */
.control-bar {
  position: absolute;
  left: 50%;
  top: 1758px;
  transform: translateX(-50%);
  display: flex;
  gap: 14px;
  z-index: 60;
}
.btn {
  background: linear-gradient(180deg, #3c3c46, #17171d);
  color: #eee;
  border: 2px solid #6a6a76;
  border-radius: 12px;
  font: bold 26px/1.2 sans-serif;
  padding: 10px 22px;
  cursor: pointer;
  transition: filter 0.15s;
  white-space: nowrap;
}
.btn:hover { filter: brightness(1.35); }
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.btn.start {
  background: linear-gradient(180deg, #e0301c, #8c1408);
  border-color: #ff8a5e;
  font-size: 30px;
  padding: 10px 34px;
}
.btn.gold { background: linear-gradient(180deg, #c88a10, #7a5205); border-color: #ffdf80; }
.btn.small { padding: 10px 14px; }
.vol-box {
  display: flex;
  align-items: center;
  gap: 8px;
  background: rgba(0, 0, 0, 0.35);
  border: 2px solid #6a6a76;
  border-radius: 12px;
  padding: 0 12px 0 0;
}
.vol {
  width: 150px;
  accent-color: #ff9a3c;
  cursor: pointer;
}

/* ---- 音频解锁层 ---- */
.audio-gate {
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 50% 45%, rgba(120, 10, 0, 0.92), rgba(20, 2, 0, 0.97));
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 80;
  cursor: pointer;
}
.gate-card {
  text-align: center;
  animation: gateIn 0.5s ease-out;
}
@keyframes gateIn {
  from { opacity: 0; transform: scale(0.94); }
  to { opacity: 1; transform: scale(1); }
}
.gate-pig {
  font-size: 150px;
  line-height: 1;
  filter: drop-shadow(0 0 40px rgba(255, 170, 40, 0.85));
  animation: pigFloat 2.2s ease-in-out infinite;
}
@keyframes pigFloat {
  50% { transform: translateY(-16px); }
}
.gate-title {
  font: bold 92px/1.3 'STKaiti', 'KaiTi', serif;
  color: #ffd83d;
  letter-spacing: 14px;
  text-shadow: 0 0 34px rgba(255, 140, 0, 0.9), 4px 4px 0 #8e1400;
  margin-top: 10px;
}
.gate-sub {
  font: 34px/1.6 sans-serif;
  color: #ffd2a8;
  margin-top: 12px;
}
.gate-btn {
  display: inline-block;
  margin-top: 46px;
  background: linear-gradient(180deg, #ffc44d, #e07a10);
  color: #5a1a00;
  font: bold 42px/1.2 sans-serif;
  padding: 20px 70px;
  border-radius: 60px;
  border: 4px solid #ffe9a8;
  box-shadow: 0 0 40px rgba(255, 160, 0, 0.8);
  animation: btnPulse 1.4s ease-in-out infinite;
}
@keyframes btnPulse {
  50% { box-shadow: 0 0 70px rgba(255, 190, 60, 0.95); transform: scale(1.03); }
}
</style>
