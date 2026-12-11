<script setup>
import { computed } from 'vue'

const props = defineProps({
  ch: { type: String, default: '0' }, // 单个字符 0-9 或空格
})

// 七段定义（viewBox 60x100）
const SEG_SHAPES = {
  A: '12,4 48,4 42,12 18,12',
  B: '50,14 54,18 54,44 50,48 46,44 46,18',
  C: '50,52 54,56 54,82 50,86 46,82 46,56',
  D: '18,88 42,88 48,96 12,96',
  E: '10,52 14,56 14,82 10,86 6,82 6,56',
  F: '10,14 14,18 14,44 10,48 6,44 6,18',
  G: '18,46 42,46 46,50 42,54 18,54 14,50',
}
const DIGIT_SEGS = {
  '0': 'ABCDEF',
  '1': 'BC',
  '2': 'ABGED',
  '3': 'ABGCD',
  '4': 'FGBC',
  '5': 'AFGCD',
  '6': 'AFGEDC',
  '7': 'ABC',
  '8': 'ABCDEFG',
  '9': 'ABCDFG',
  '-': 'G',
}

const onSegs = computed(() => {
  const set = DIGIT_SEGS[props.ch]
  return set ? set.split('') : []
})
const isOn = (s) => onSegs.value.includes(s)
</script>

<template>
  <svg class="seven-seg" viewBox="0 0 60 100" preserveAspectRatio="none">
    <g v-for="(pts, key) in SEG_SHAPES" :key="key">
      <polygon :points="pts" :class="['seg', isOn(key) ? 'on' : 'off']" />
    </g>
  </svg>
</template>

<style scoped>
.seven-seg {
  display: block;
  width: 100%;
  height: 100%;
}
.seg.on {
  fill: #ff2222;
  filter: url(#none);
  filter: drop-shadow(0 0 4px rgba(255, 30, 30, 0.9));
}
/* MAME layout 的 led7seg 只绘制点亮段；熄灭段不能画成暗红，
   否则每一位都残留一个「8」的轮廓，把真正的数字淹没掉 */
.seg.off {
  fill: transparent;
}
</style>
