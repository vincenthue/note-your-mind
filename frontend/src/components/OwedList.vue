<template>
  <Teleport to="body">
    <div class="owed-wrap exp-vars" @keydown.esc="emit('close')">
      <div class="owed-dim" @click="emit('close')"></div>
      <section ref="boxEl" class="owed" role="dialog" aria-modal="true" aria-labelledby="owed-title" tabindex="-1">
        <header class="owed-head">
          <h2 id="owed-title" class="owed-title">Still owed</h2>
          <span class="owed-total">RM {{ money(total) }}</span>
          <button type="button" class="owed-x" aria-label="Close" @click="emit('close')">
            <svg width="14" height="14" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>
          </button>
        </header>

        <p v-if="error" class="owed-msg owed-msg--err" role="alert">{{ error }}</p>
        <p v-else-if="loading && !rows.length" class="owed-msg">Loading…</p>
        <div v-else-if="!rows.length" class="owed-empty">
          <p class="owed-empty-t">Nothing owed</p>
          <p>Every job you recorded has been paid.</p>
        </div>
        <ul v-else class="owed-rows">
          <li v-for="j in rows" :key="j.id" class="owed-row" :class="{ 'owed-row--old': ago(j.day) > OWED_OLD_DAYS, 'owed-row--done': done.has(j.id) }">
            <span class="owed-d">{{ shortDay(j.day) }}<span class="owed-ago">{{ agoLabel(j.day) }}</span></span>
            <span class="owed-job" :title="j.details">{{ j.details || '—' }}</span>
            <span class="owed-am">{{ money(j.amount_cents) }}</span>
            <span v-if="done.has(j.id)" class="owed-paid">paid today</span>
            <button v-else type="button" class="mk" @click="markPaid(j)">Mark paid</button>
          </li>
        </ul>
      </section>
    </div>
  </Teleport>
</template>

<script setup>
// Every job still waiting for money, from any month, oldest first. Opened from the Owed figure.
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { api, errorMessage } from '../api'
import { money, shortDay, daysBetween, todayKL, OWED_OLD_DAYS } from '../expenses'

const props = defineProps({ notify: { type: Function, required: true } })
const emit = defineEmits(['close', 'changed'])

const rows = ref([])
const today = ref(todayKL())
const loading = ref(true)
const error = ref('')
const done = ref(new Set()) // marked paid just now: shown briefly, then removed
const boxEl = ref(null)
const timers = []

const total = computed(() => rows.value.filter(j => !done.value.has(j.id)).reduce((s, j) => s + j.amount_cents, 0))
const ago = day => daysBetween(day, today.value)
const agoLabel = day => {
  const n = ago(day)
  if (n < 0) return n === -1 ? 'tomorrow' : `in ${-n} days` // booked ahead
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`
}

async function load() {
  loading.value = true; error.value = ''
  try {
    const { data } = await api.get('/api/income/owed')
    rows.value = data.data
    if (data.today) today.value = data.today
  } catch (err) { error.value = errorMessage(err, 'Couldn’t load what you are owed.') }
  finally { loading.value = false }
}

async function setStatus(j, status) {
  await api.put(`/api/income/${j.id}`, { status, amount_cents: j.amount_cents, details: j.details })
  emit('changed')
}

async function markPaid(j) {
  done.value = new Set([...done.value, j.id])
  try {
    await setStatus(j, 'paid')
    props.notify(`Marked paid · RM ${money(j.amount_cents)}`, 'ok', { label: 'Undo', run: () => undo(j) })
    timers.push(setTimeout(() => { rows.value = rows.value.filter(r => r.id !== j.id) }, 2500))
  } catch (err) {
    done.value = new Set([...done.value].filter(id => id !== j.id))
    props.notify(errorMessage(err, 'Couldn’t mark that as paid.'), 'err')
  }
}

async function undo(j) {
  try {
    await setStatus(j, 'owed')
    done.value = new Set([...done.value].filter(id => id !== j.id))
    await load()
  } catch (err) { props.notify(errorMessage(err, 'Couldn’t undo that.'), 'err') }
}

onMounted(() => { load(); nextTick(() => boxEl.value?.focus()) })
onUnmounted(() => timers.forEach(clearTimeout))
</script>

<style>
/* Lives on <body> */
.owed-wrap { position: fixed; inset: 0; z-index: 210; display: grid; place-items: center; padding: 16px; }
.owed-dim { position: absolute; inset: 0; background: rgba(0, 0, 0, .55); }
.owed {
  position: relative; width: min(480px, 100%); max-height: min(620px, 86dvh); display: flex; flex-direction: column; gap: 10px;
  padding: 16px; border-radius: 12px; background: var(--fx-frame); color: var(--fx-text); box-shadow: 0 18px 50px rgba(0, 0, 0, .55);
}
.owed:focus { outline: none; }
.owed-head { display: flex; align-items: baseline; gap: 12px; }
.owed-title { margin: 0; font-family: var(--fx-display); font-weight: 500; font-size: 17px; letter-spacing: .06em; text-transform: uppercase; }
.owed-total { margin-left: auto; font-family: var(--fx-display); font-weight: 500; font-size: 28px; color: var(--fx-earn); font-variant-numeric: tabular-nums; }
.owed-x { align-self: center; width: 30px; height: 30px; display: grid; place-items: center; border-radius: 7px; border: 1px solid var(--fx-line2); background: none; color: var(--fx-text); }
.owed-x:hover { background: var(--fx-face2); }
.owed-x:focus-visible, .owed .mk:focus-visible { outline: 2px solid var(--fx-amber); outline-offset: 2px; }
.owed-msg { margin: 0; padding: 18px 0; color: var(--fx-dim); font-size: 13px; }
.owed-msg--err { color: var(--fx-error); }
.owed-empty { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 22px 0; color: var(--fx-dim); font-size: 12.5px; text-align: center; }
.owed-empty p { margin: 0; }
.owed-empty-t { color: var(--fx-text); font-family: var(--fx-display); font-size: 16px; letter-spacing: .04em; text-transform: uppercase; }
.owed-rows { list-style: none; margin: 0; padding: 0; overflow-y: auto; min-height: 0; }
.owed-row {
  display: grid; grid-template-columns: 78px minmax(0, 1fr) auto 82px; gap: 10px; align-items: center;
  padding: 9px 2px; border-bottom: 1px solid var(--fx-line); transition: opacity .6s ease;
}
.owed-row--done { opacity: .4; }
.owed-d { font-weight: 600; font-size: 13px; font-variant-numeric: tabular-nums; }
.owed-ago { display: block; font-weight: 400; font-size: 11px; color: var(--fx-dim); }
.owed-row--old .owed-ago { color: var(--fx-amber); }
.owed-job { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.owed-am { font-family: var(--fx-display); font-size: 17px; font-weight: 500; text-align: right; font-variant-numeric: tabular-nums; }
.owed .mk { justify-self: end; height: 26px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--fx-earn); background: none; color: var(--fx-earn); font-size: 11.5px; font-weight: 600; white-space: nowrap; }
.owed .mk:hover { background: var(--fx-earn); color: var(--fx-earn-ink); }
.owed-paid { justify-self: end; font-size: 11px; color: var(--fx-dim); white-space: nowrap; }
@media (max-width: 860px) {
  .owed-wrap { place-items: end stretch; padding: 0; }
  .owed { width: 100%; max-height: 82dvh; border-radius: 18px 18px 0 0; padding-bottom: calc(18px + env(safe-area-inset-bottom, 0px)); }
  .owed-row { grid-template-columns: 64px minmax(0, 1fr) auto 78px; gap: 8px; }
}
</style>
