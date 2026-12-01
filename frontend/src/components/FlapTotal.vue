<template>
  <div class="flap" :class="{ 'flap--sm': small, 'flap--earn': earn }" role="img" :aria-label="`RM ${money(cents)}`">
    <span v-for="(ch, i) in chars" :key="`${i}-${gen[i] || 0}`" class="flap-f"
      :class="[kind(ch), { 'flap-f--chg': changed.has(i), 'flap-f--anim': animating.has(i) }]"
      :style="{ '--i': i }" aria-hidden="true">{{ ch }}</span>
  </div>
</template>

<script setup>
// The month total as split-flap tiles. On mount every tile flips once; when the amount
// changes, only the tiles whose character changed flip again and stay amber for a moment.
import { ref, computed, watch, onUnmounted } from 'vue'
import { money } from '../expenses'

const props = defineProps({ cents: { type: Number, default: 0 }, small: Boolean, earn: Boolean })

const chars = computed(() => ('RM' + money(props.cents)).split(''))
const gen = ref({})
const changed = ref(new Set())
const animating = ref(new Set(chars.value.map((_, i) => i)))
let timer

const kind = ch => (ch === 'R' || ch === 'M' ? 'flap-f--unit' : ch === ',' || ch === '.' ? 'flap-f--sep' : '')

watch(chars, (next, prev) => {
  // Align from the right so "RM99.00" → "RM101.00" compares the right digits
  const diff = new Set()
  const offset = next.length - prev.length
  next.forEach((ch, i) => { if (prev[i - offset] !== ch && kind(ch) === '') diff.add(i) })
  if (!diff.size) return
  const g = { ...gen.value }
  diff.forEach(i => { g[i] = (g[i] || 0) + 1 })
  gen.value = g
  animating.value = diff
  changed.value = diff
  clearTimeout(timer)
  timer = setTimeout(() => { changed.value = new Set() }, 3200)
})
onUnmounted(() => clearTimeout(timer))
</script>

<style scoped>
.flap { display: flex; gap: 4px; perspective: 400px; }
.flap-f {
  width: 44px; height: 64px; display: grid; place-items: center; border-radius: 5px;
  background: linear-gradient(var(--fx-face2) 0 49%, var(--fx-hinge) 49% 51%, var(--fx-face) 51%);
  box-shadow: 0 2px 3px rgba(0, 0, 0, .5);
  font-family: var(--fx-display); font-weight: 600; font-size: 46px; line-height: 1; color: var(--fx-text);
  font-variant-numeric: tabular-nums; transition: color .6s ease;
}
.flap-f--unit { width: 34px; font-size: 26px; color: var(--fx-dim); }
.flap-f--sep { width: 18px; background: none; box-shadow: none; font-size: 40px; align-self: flex-end; height: auto; }
.flap--earn .flap-f:not(.flap-f--unit) { color: var(--fx-earn); }
.flap-f--chg, .flap--earn .flap-f--chg { color: var(--fx-amber); }
.flap--sm { gap: 3px; }
.flap--sm .flap-f { width: 26px; height: 40px; font-size: 28px; border-radius: 4px; }
.flap--sm .flap-f--unit { width: 22px; font-size: 16px; }
.flap--sm .flap-f--sep { width: 10px; font-size: 24px; height: auto; }
@media (prefers-reduced-motion: no-preference) {
  .flap-f--anim:not(.flap-f--sep) { animation: flap-in .5s cubic-bezier(.2, .8, .2, 1) both; animation-delay: calc(var(--i) * 60ms); }
}
@keyframes flap-in {
  0% { transform: rotateX(75deg); filter: brightness(.45); }
  100% { transform: none; filter: none; }
}
</style>
