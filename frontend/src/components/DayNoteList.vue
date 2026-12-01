<template>
  <div class="dl">
    <article v-for="n in cards" :key="n.id" class="dl-card" tabindex="0" role="button"
      :aria-label="`Open ${n.note.title}`"
      @click="$emit('open', n.note)" @keydown.enter="$emit('open', n.note)">
      <div class="dl-head">
        <span class="dl-title">{{ n.note.title }}</span>
        <span class="dl-date">{{ formatDay(n.note.day) }}<template v-if="n.sessions.length"> · {{ n.sessions[0].time }} – {{ n.sessions[n.sessions.length - 1].time }}</template></span>
      </div>
      <div v-if="n.sessions.length" class="dl-rows">
        <div v-for="s in n.sessions.slice(0, 3)" :key="s.id" class="dl-row">
          <span class="dl-time">{{ s.time }}</span>
          <span class="dl-sess">{{ s.name || 'Untitled session' }}</span>
        </div>
        <span v-if="n.sessions.length > 3" class="dl-more">+ {{ n.sessions.length - 3 }} more</span>
      </div>
      <p v-else class="dl-empty">No sessions yet</p>
      <div class="dl-foot">
        <span v-if="n.total" class="dl-meter" aria-hidden="true"><i :style="{ width: (n.done / n.total) * 100 + '%' }"></i></span>
        <span class="dl-count">{{ n.sessions.length }} session{{ n.sessions.length === 1 ? '' : 's' }}<template v-if="n.total"> · {{ n.done === n.total ? 'all done' : `${n.done} / ${n.total} done` }}</template></span>
        <span class="dl-when">{{ relativeDate(n.note.updated_at) }}</span>
      </div>
    </article>
    <button class="dl-new" @click="$emit('create')">
      <svg width="22" height="22" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>
      New note
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { allEntries, sessionsOf, formatDay } from '../daynote'
import { relativeDate } from '../utils'

const props = defineProps({ notes: { type: Array, required: true } })
defineEmits(['open', 'create'])

const cards = computed(() => props.notes.map(note => {
  const entries = allEntries(note.data)
  return { id: note.id, note, sessions: sessionsOf(note.data), total: entries.length, done: entries.filter(e => e.status === 'done').length }
}))
</script>

<style scoped>
/* Each saved day is a small departures board in the shared split-flap world */
.dl {
  --dn-board: #111214; --dn-face: #1E2024; --dn-face2: #26292E; --dn-line: #33363C; --dn-line2: #4A4E55;
  --dn-text: #F1F1EE; --dn-dim: #A2A5AB; --dn-amber: #FFB21A; --dn-green: #5ED68D;
  --dn-display: 'Oswald', 'Arial Narrow', sans-serif;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 14px; align-content: start;
  color: var(--dn-text); color-scheme: dark;
}
.dl-card {
  display: flex; flex-direction: column; gap: 14px; padding: 16px 16px 14px; cursor: pointer;
  background: var(--dn-face); border: 1px solid var(--dn-line); border-radius: 8px;
  transition: border-color .15s ease-out, background-color .15s ease-out;
}
.dl-card:hover { border-color: var(--dn-amber); background: var(--dn-face2); }
.dl-card:focus-visible { outline: 2px solid var(--dn-amber); outline-offset: 2px; }
.dl-head { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dl-title {
  font: 600 19px/1.15 var(--dn-display); letter-spacing: .03em; text-transform: uppercase;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dl-date { color: var(--dn-dim); font-size: 12.5px; font-variant-numeric: tabular-nums; }
.dl-rows { display: flex; flex-direction: column; border-top: 1px solid var(--dn-line); }
.dl-row { display: flex; align-items: center; gap: 12px; min-height: 30px; border-bottom: 1px solid var(--dn-face2); min-width: 0; }
.dl-time { width: 44px; flex: none; font: 600 16px var(--dn-display); color: var(--dn-amber); font-variant-numeric: tabular-nums; }
.dl-sess { flex: 1; min-width: 0; font: 500 13.5px var(--dn-display); letter-spacing: .05em; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-more { color: var(--dn-dim); font-size: 12px; padding: 6px 0 0 56px; }
.dl-empty { margin: 0; color: var(--dn-dim); font-size: 12.5px; }
.dl-foot { display: flex; align-items: center; gap: 10px; margin-top: auto; color: var(--dn-dim); font-size: 12px; }
.dl-meter { width: 64px; height: 5px; flex: none; border-radius: 3px; background: var(--dn-face2); overflow: hidden; }
.dl-meter i { display: block; height: 100%; background: var(--dn-green); }
.dl-count { flex: 1; min-width: 0; }
.dl-when { flex: none; }
.dl-new {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 190px;
  background: transparent; border: 1px dashed var(--dn-line2); border-radius: 8px;
  color: var(--dn-amber); font: 500 15px var(--dn-display); letter-spacing: .1em; text-transform: uppercase;
  transition: background-color .15s ease-out, border-color .15s ease-out;
}
.dl-new:hover { background: rgba(255, 178, 26, .07); border-color: var(--dn-amber); }
.dl-new:focus-visible { outline: 2px solid var(--dn-amber); outline-offset: 2px; }
</style>
