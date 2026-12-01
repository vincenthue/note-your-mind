<template>
  <div
    class="pill"
    :class="[`pill--${state}`, { 'pill--big': big, 'pill--check': mode === 'check' }]"
    :title="mode === 'table' ? 'Click to copy · double-click to copy and mark done' : 'Click to mark done · hold to copy'"
    @mousedown.stop
    @click="onClick"
    @dblclick="mode === 'table' && $emit('done')"
    @pointerdown="startHold"
    @pointerup="endHold"
    @pointerleave="endHold"
    @pointercancel="endHold"
    @contextmenu="onContext"
  >
    <button class="pill-ring" :aria-label="entry.status === 'done' ? 'Mark as waiting' : 'Mark as done'" @click.stop="$emit('toggle')">
      <svg v-if="state === 'done'" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.6 6.3l2.2 2.2 4.6-4.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <svg v-else-if="state === 'overdue'" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.8v3.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="6" cy="9" r="1" fill="currentColor"/></svg>
    </button>
    <span class="pill-text">
      <template v-for="(p, i) in textParts(entry.text)" :key="i"><b v-if="p.name" class="pill-name">{{ p.text }}</b><template v-else>{{ p.text }}</template></template>
    </span>
    <span v-if="label" class="pill-label">{{ label }}</span>
    <button v-if="mode === 'table'" class="pill-more" aria-label="Entry options" @click.stop="$emit('menu', $event.currentTarget)">
      <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { textParts } from '../daynote'

const props = defineProps({
  entry: { type: Object, required: true },
  overdue: { type: Boolean, default: false },
  mode: { type: String, default: 'table' }, // 'table': click copies · 'check': click toggles done
  big: { type: Boolean, default: false },
  label: { type: String, default: '' },
})
const emit = defineEmits(['copy', 'done', 'toggle', 'menu'])

const state = computed(() => (props.entry.status === 'done' ? 'done' : props.overdue ? 'overdue' : 'waiting'))

// Press and hold copies the text (handy on a phone)
let timer = null
let held = false
function startHold(e) {
  if (e.button !== 0 || props.mode !== 'check') return
  held = false
  timer = setTimeout(() => { held = true; emit('copy') }, 500)
}
function endHold() { clearTimeout(timer) }
function onContext(e) { if (props.mode === 'check') e.preventDefault() }
function onClick() {
  if (held) { held = false; return }
  emit(props.mode === 'table' ? 'copy' : 'toggle')
}
</script>

<style scoped>
/* An entry is a dark tile on the board; its ring says waiting (amber), done (green) or late (red) */
.pill {
  display: flex; align-items: center; gap: 8px; min-height: 28px; padding: 4px 4px 4px 7px;
  border: 1px solid var(--dn-line); border-radius: 6px; background: var(--dn-face); color: var(--dn-text);
  font: 500 13px/1.35 Inter, system-ui, sans-serif; cursor: pointer; user-select: none; -webkit-touch-callout: none;
  transition: background-color .12s ease-out, border-color .12s ease-out;
}
.pill:hover { background: var(--dn-face2); border-color: var(--dn-line2); }
.pill--big { min-height: 40px; padding: 7px 10px 7px 9px; font-size: 14.5px; gap: 10px; }
.pill--done { color: var(--dn-dim); background: var(--dn-board); }
.pill--done .pill-text { text-decoration: line-through; text-decoration-color: rgba(162, 165, 171, .55); }
.pill--overdue { background: rgba(255, 90, 79, .12); border-color: rgba(255, 90, 79, .45); color: var(--dn-late-text); }

.pill-ring {
  flex: none; width: 16px; height: 16px; padding: 0; border-radius: 50%;
  border: 2px solid var(--dn-amber); background: transparent; color: var(--dn-ink);
  display: grid; place-items: center;
}
.pill-ring svg { width: 10px; height: 10px; }
.pill--big .pill-ring { width: 20px; height: 20px; }
.pill--big .pill-ring svg { width: 12px; height: 12px; }
.pill-ring:hover { background: rgba(255, 178, 26, .18); }
.pill--done .pill-ring { background: var(--dn-green); border-color: var(--dn-green); }
.pill--overdue .pill-ring { background: var(--dn-late); border-color: var(--dn-late); }

.pill-text { flex: 1; min-width: 0; overflow-wrap: anywhere; white-space: pre-line; }
.pill-name {
  font-weight: 700; font-size: .92em; padding: 0 6px; margin: 0 1px; border-radius: 999px;
  background: var(--dn-hover); color: var(--dn-amber); text-decoration: none; display: inline-block;
}
.pill--done .pill-name { color: var(--dn-dim); }
.pill-label { flex: none; font: 500 11px var(--dn-display); letter-spacing: .08em; text-transform: uppercase; color: var(--dn-dim); padding-right: 4px; }
.pill-more {
  flex: none; width: 24px; height: 22px; border: 0; border-radius: 4px; padding: 0;
  background: transparent; color: var(--dn-dim); opacity: 0; display: grid; place-items: center;
}
.pill-more svg { width: 14px; height: 14px; fill: currentColor; }
.pill:hover .pill-more, .pill-more:focus-visible { opacity: 1; }
.pill-more:hover { background: var(--dn-hover); color: var(--dn-text); }
.pill-ring:focus-visible, .pill-more:focus-visible { outline: 2px solid var(--dn-amber); outline-offset: 2px; }
@media (hover: none) { .pill-more { opacity: .8; } }
</style>
