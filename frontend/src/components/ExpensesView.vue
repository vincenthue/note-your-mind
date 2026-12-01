<template>
  <div class="exp" :class="{ 'exp--phone': isPhone, 'exp--earn': earned }">
    <div class="exp-nav">
      <div class="seg" role="group" aria-label="Show spending or earnings">
        <button type="button" class="seg-btn" :class="{ on: !earned }" :aria-pressed="!earned" @click="setMode('spent')">Spent</button>
        <button type="button" class="seg-btn seg-btn--earn" :class="{ on: earned }" :aria-pressed="earned" @click="setMode('earned')">Earned</button>
      </div>
      <div class="month">
        <button type="button" class="nbtn" aria-label="Previous month" @click="goMonth(-1)">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>
        </button>
        <h2 class="month-name" aria-live="polite">{{ monthName(month, isPhone) }}</h2>
        <button type="button" class="nbtn" aria-label="Next month" :disabled="month >= lastMonth" @click="goMonth(1)">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 3l5 5-5 5"/></svg>
        </button>
      </div>
      <button v-if="earned" type="button" class="owed-btn" @click="owedOpen = true">Owed list</button>
      <button v-if="!isPhone" type="button" class="today-btn" :class="{ 'today-btn--after': earned }"
        :disabled="month === todayMonth && selected === today" @click="goToday">Today</button>
    </div>

    <div v-if="loadError" class="exp-err" role="alert">
      <p>{{ loadError }}</p>
      <button type="button" class="today-btn" @click="load()">Try again</button>
    </div>

    <template v-else>
      <!-- Month earnings (Earned) -->
      <section v-if="earned" class="band" aria-label="Month earnings">
        <div class="band-row">
          <FlapTotal :key="`e-${month}`" :cents="earnTotal" :small="isPhone" earn />
          <div class="band-say">
            <b>{{ monthShort }} earned</b>
            <span v-if="loading && !incRows.length">Loading…</span>
            <span v-else-if="!earnTotal">No work recorded yet</span>
            <span v-else>{{ workDays }} work day{{ workDays === 1 ? '' : 's' }} · RM {{ money(Math.round(earnTotal / workDays)) }} a day</span>
          </div>
          <dl v-if="earnTotal" class="band-split">
            <dt class="c-earn">Paid</dt><dd>{{ money(paidTotal) }}</dd>
            <dt class="c-earn"><button type="button" class="owed-link" @click="owedOpen = true">Owed</button></dt><dd>{{ money(owedTotal) }}</dd>
          </dl>
        </div>
        <div class="bar" :class="{ 'bar--grow': earnTotal }" role="img"
          :aria-label="earnTotal ? `Paid ${earnPct.paid}%, owed ${earnPct.owed}%` : 'No earnings yet'">
          <template v-if="earnTotal">
            <span v-show="paidTotal" class="bg-earn" :style="{ flexGrow: paidTotal }"></span>
            <span v-show="owedTotal" class="bg-owed" :style="{ flexGrow: owedTotal }"></span>
          </template>
        </div>
        <ul v-if="earnTotal" class="legend">
          <li><i class="bg-earn"></i>Paid<b>{{ earnPct.paid }}%</b></li>
          <li><i class="bg-owed"></i>Owed<b>{{ earnPct.owed }}%</b></li>
          <li class="legend-net">Earned − spent<b :class="{ 'c-earn': earnTotal >= monthTotal }">{{ earnTotal >= monthTotal ? '' : '−' }}RM {{ money(Math.abs(earnTotal - monthTotal)) }}</b></li>
        </ul>
      </section>

      <!-- Month total (Spent) -->
      <section v-else class="band" aria-label="Month total">
        <div class="band-row">
          <FlapTotal :key="month" :cents="monthTotal" :small="isPhone" />
          <div class="band-say">
            <b>{{ monthShort }} spend</b>
            <span v-if="loading && !rows.length">Loading…</span>
            <span v-else-if="!monthTotal">Nothing recorded yet</span>
            <span v-else-if="isCurrentMonth">day {{ todayNum }} of {{ dim }} · RM {{ money(Math.round(monthTotal / todayNum)) }} a day</span>
            <span v-else>{{ dim }} days · RM {{ money(Math.round(monthTotal / dim)) }} a day</span>
          </div>
          <dl v-if="monthTotal" class="band-split">
            <template v-for="c in CATEGORIES" :key="c.id">
              <dt :class="`c-${c.id}`">{{ c.label }}</dt><dd>{{ money(catTotals[c.id]) }}</dd>
            </template>
          </dl>
        </div>
        <div class="bar" :class="{ 'bar--grow': monthTotal }" role="img"
          :aria-label="monthTotal ? CATEGORIES.map(c => `${c.label} ${pct(c.id)}%`).join(', ') : 'No spending yet'">
          <template v-if="monthTotal">
            <span v-for="c in CATEGORIES" v-show="catTotals[c.id]" :key="c.id" :class="`bg-${c.id}`" :style="{ flexGrow: catTotals[c.id] }"></span>
          </template>
        </div>
        <ul v-if="monthTotal" class="legend">
          <li v-for="c in CATEGORIES" :key="c.id"><i :class="`bg-${c.id}`"></i>{{ c.label }}<b>{{ pct(c.id) }}%</b></li>
          <li v-if="earnTotal" class="legend-net">Earned this month<b class="c-earn">RM {{ money(earnTotal) }}</b></li>
        </ul>
      </section>

      <div class="body">
        <!-- Calendar -->
        <div class="cal" role="grid" :aria-label="`${earned ? 'Earnings' : 'Spending'} in ${monthName(month)}`">
          <div class="cal-row" role="row">
            <span v-for="d in WEEKDAYS" :key="d" class="dow" role="columnheader" :aria-label="d">{{ isPhone ? d[0] : d }}</span>
          </div>
          <div v-for="(week, w) in weeks" :key="w" class="cal-row" role="row">
            <template v-for="(cell, i) in week" :key="i">
              <span v-if="!cell" class="cell cell--blank" role="gridcell"></span>
              <button v-else-if="earned" type="button" role="gridcell" class="cell"
                :class="[cell.work ? `cell--${cell.work}` : '', { 'cell--soon': cell.future, 'cell--today': cell.key === today,
                  'cell--sel': cell.key === selected && !(isPhone && !sheetOpen), 'cell--lamp': cell.incUnseen }]"
                :aria-selected="cell.key === selected" :aria-label="cellLabel(cell)"
                @click="openDay(cell.key)">
                <span class="cell-d">{{ cell.d }}</span>
                <span v-if="cell.earn" class="cell-amt"><small v-if="!isPhone">RM</small>{{ Math.round(cell.earn / 100) }}</span>
              </button>
              <button v-else type="button" role="gridcell" class="cell"
                :class="{ 'cell--fut': cell.future, 'cell--today': cell.key === today, 'cell--sel': cell.key === selected && !(isPhone && !sheetOpen),
                  'cell--hi': cell.total >= HEAVY_CENTS, 'cell--lamp': cell.unseen }"
                :disabled="cell.future" :aria-selected="cell.key === selected" :aria-label="cellLabel(cell)"
                @click="openDay(cell.key)">
                <span class="cell-d">{{ cell.d }}</span>
                <span v-if="cell.total" class="cell-amt"><small v-if="!isPhone">RM</small>{{ Math.round(cell.total / 100) }}</span>
                <span v-else-if="cell.past && !loading" class="cell-zero" aria-hidden="true">😎</span>
              </button>
            </template>
          </div>
        </div>

        <!-- Day panel: beside the calendar on wide screens -->
        <div v-if="!isPhone" class="panel">
          <IncomeDayPanel v-if="earned" :day="selected" :entries="dayJobs" :fresh="freshInc" :month-empty="!incRows.length && !loading"
            :telegram="telegram" autofocus :on-add="addIncome" :on-update="updateIncome" :on-remove="removeIncome" :on-mark-paid="markPaid" />
          <ExpenseDayPanel v-else :day="selected" :entries="dayEntries" :fresh="fresh" :month-empty="!rows.length && !loading"
            :telegram="telegram" autofocus :on-add="addExpense" :on-update="updateExpense" :on-remove="removeExpense" />
        </div>
      </div>

      <!-- Phone: + for today, and the day panel as a bottom sheet -->
      <template v-if="isPhone">
        <button v-show="!sheetOpen" type="button" class="fab" :class="{ 'fab--earn': earned }"
          :aria-label="earned ? 'Add a job for today' : 'Add an expense for today'" @click="goToday(true)">
          <svg width="22" height="22" viewBox="0 0 14 14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M7 2.5v9M2.5 7h9"/></svg>
        </button>
        <Teleport to="body">
          <Transition name="sheet">
            <div v-if="sheetOpen" class="sheet-wrap exp-vars" @keydown.esc="sheetOpen = false">
              <div class="sheet-dim" @click="sheetOpen = false"></div>
              <div class="sheet" role="dialog" aria-modal="true" :aria-label="`${earned ? 'Work' : 'Expenses'} on ${dayTitle(selected)}`"
                :style="{ transform: drag > 0 ? `translateY(${drag}px)` : null }">
                <button type="button" class="grab" aria-label="Close" @click="sheetOpen = false"
                  @touchstart.passive="dragStart" @touchmove.passive="dragMove" @touchend="dragEnd"></button>
                <IncomeDayPanel v-if="earned" :day="selected" :entries="dayJobs" :fresh="freshInc" :month-empty="!incRows.length && !loading"
                  :telegram="telegram" :autofocus="sheetFocus" :on-add="addIncome" :on-update="updateIncome" :on-remove="removeIncome" :on-mark-paid="markPaid" />
                <ExpenseDayPanel v-else :day="selected" :entries="dayEntries" :fresh="fresh" :month-empty="!rows.length && !loading"
                  :telegram="telegram" :autofocus="sheetFocus" :on-add="addExpense" :on-update="updateExpense" :on-remove="removeExpense" />
              </div>
            </div>
          </Transition>
        </Teleport>
      </template>
    </template>

    <OwedList v-if="owedOpen" :notify="notify" @close="owedOpen = false" @changed="load({ quiet: true })" />
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { api, errorMessage } from '../api'
import { CATEGORIES, HEAVY_CENTS, money, todayKL, shiftMonth, daysInMonth, firstWeekday, dayKey, monthName, dayTitle } from '../expenses'
import FlapTotal from './FlapTotal.vue'
import ExpenseDayPanel from './ExpenseDayPanel.vue'
import IncomeDayPanel from './IncomeDayPanel.vue'
import OwedList from './OwedList.vue'

const props = defineProps({ notify: { type: Function, required: true } })

// Spent / Earned: the whole page shows one side, remembered between visits
const MODE_KEY = 'nym_money_mode'
const mode = ref((() => { try { return localStorage.getItem(MODE_KEY) === 'earned' ? 'earned' : 'spent' } catch { return 'spent' } })())
const earned = computed(() => mode.value === 'earned')
function setMode(m) {
  if (mode.value === m) return
  mode.value = m
  try { localStorage.setItem(MODE_KEY, m) } catch { /* ignore */ }
}
const owedOpen = ref(false)

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const today = ref(todayKL())
const todayMonth = computed(() => today.value.slice(0, 7))
const month = ref(todayMonth.value)
const selected = ref(today.value)
const rows = ref([])
const loading = ref(true)
const loadError = ref('')
const telegram = ref(false)
const fresh = ref(new Set()) // Telegram entries to light up until their day is opened
const incRows = ref([])
const freshInc = ref(new Set())

// ── Phone layout ──
const mq = window.matchMedia('(max-width: 860px)')
const isPhone = ref(mq.matches)
const onMq = e => { isPhone.value = e.matches }
const sheetOpen = ref(false)
const sheetFocus = ref(false)

// ── Derived ──
const dim = computed(() => daysInMonth(month.value))
// Earned can look ahead a year (jobs booked in advance); Spent stops at this month
const lastMonth = computed(() => (earned.value ? shiftMonth(todayMonth.value, 12) : todayMonth.value))
const isCurrentMonth = computed(() => month.value === todayMonth.value)
const todayNum = computed(() => Number(today.value.slice(8)))
const monthShort = computed(() => monthName(month.value).split(' ')[0])
const monthTotal = computed(() => rows.value.reduce((s, e) => s + e.amount_cents, 0))
const catTotals = computed(() => {
  const t = { food: 0, needs: 0, wants: 0 }
  for (const e of rows.value) t[e.category] = (t[e.category] || 0) + e.amount_cents
  return t
})
// Percentages that always add up to 100
const pcts = computed(() => {
  const total = monthTotal.value
  if (!total) return {}
  const raw = CATEGORIES.map(c => ({ id: c.id, v: catTotals.value[c.id] * 100 / total }))
  const out = Object.fromEntries(raw.map(r => [r.id, Math.floor(r.v)]))
  let left = 100 - Object.values(out).reduce((a, b) => a + b, 0)
  for (const r of [...raw].sort((a, b) => (b.v % 1) - (a.v % 1))) { if (left <= 0) break; if (r.v > 0) { out[r.id]++; left-- } }
  return out
})
const pct = id => pcts.value[id] || 0

const byDay = computed(() => {
  const m = {}
  for (const e of rows.value) (m[e.day] ||= []).push(e)
  return m
})

// ── Earnings ──
const earnTotal = computed(() => incRows.value.reduce((s, j) => s + j.amount_cents, 0))
const paidTotal = computed(() => incRows.value.filter(j => j.status === 'paid').reduce((s, j) => s + j.amount_cents, 0))
const owedTotal = computed(() => earnTotal.value - paidTotal.value)
const incByDay = computed(() => {
  const m = {}
  for (const j of incRows.value) (m[j.day] ||= []).push(j)
  return m
})
const workDays = computed(() => Object.keys(incByDay.value).length)
const earnPct = computed(() => {
  const paid = earnTotal.value ? Math.round(paidTotal.value * 100 / earnTotal.value) : 0
  return { paid, owed: earnTotal.value ? 100 - paid : 0 }
})
const dayJobs = computed(() =>
  [...(incByDay.value[selected.value] || [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || b.id - a.id))
const weeks = computed(() => {
  const cells = Array(firstWeekday(month.value)).fill(null)
  for (let d = 1; d <= dim.value; d++) {
    const key = dayKey(month.value, d)
    const list = byDay.value[key] || []
    const jobs = incByDay.value[key] || []
    const owed = jobs.some(j => j.status === 'owed'), paid = jobs.some(j => j.status === 'paid')
    cells.push({
      d, key, future: key > today.value, past: key < today.value,
      total: list.reduce((s, e) => s + e.amount_cents, 0),
      unseen: list.some(e => fresh.value.has(e.id)),
      earn: jobs.reduce((s, j) => s + j.amount_cents, 0),
      work: owed && paid ? 'mix' : owed ? 'owed' : paid ? 'paid' : null,
      incUnseen: jobs.some(j => freshInc.value.has(j.id)),
    })
  }
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
})
const dayEntries = computed(() =>
  [...(byDay.value[selected.value] || [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || b.id - a.id))

function cellLabel(c) {
  const base = dayTitle(c.key)
  if (earned.value) {
    if (!c.earn) return `${base}, no work${c.future ? ' booked' : ''}`
    const state = c.work === 'paid' ? 'paid' : c.work === 'owed' ? 'not paid yet' : 'partly paid'
    if (c.future) return `${base}, booked RM ${money(c.earn)}${c.incUnseen ? ', new from Telegram' : ''}`
    return `${base}, earned RM ${money(c.earn)}, ${state}${c.incUnseen ? ', new from Telegram' : ''}`
  }
  if (c.future) return `${base}, not yet`
  return `${base}, ${c.total ? `RM ${money(c.total)}` : 'no spending'}${c.unseen ? ', new from Telegram' : ''}`
}

// ── Loading ──
let loadSeq = 0
async function load({ quiet = false } = {}) {
  const seq = ++loadSeq
  const m = month.value
  if (!quiet) { loading.value = true; loadError.value = '' }
  try {
    const [{ data }, { data: inc }] = await Promise.all([
      api.get('/api/expenses', { params: { month: m } }),
      api.get('/api/income', { params: { month: m } }),
    ])
    if (seq !== loadSeq) return
    const known = new Set(rows.value.map(e => e.id))
    const knownInc = new Set(incRows.value.map(j => j.id))
    const arrived = quiet ? data.data.filter(e => !known.has(e.id) && e.source === 'telegram').length : 0
    const arrivedInc = quiet ? inc.data.filter(j => !knownInc.has(j.id) && j.source === 'telegram').length : 0
    rows.value = data.data
    incRows.value = inc.data
    telegram.value = !!data.telegram
    if (data.today && data.today !== today.value) today.value = data.today
    // Unseen Telegram entries light up until their day is opened
    const f = new Set(fresh.value)
    for (const e of data.data) if (e.seen === 0) f.add(e.id)
    fresh.value = f
    const fi = new Set(freshInc.value)
    for (const j of inc.data) if (j.seen === 0) fi.add(j.id)
    freshInc.value = fi
    const parts = []
    if (arrived) parts.push(`${arrived} new expense${arrived > 1 ? 's' : ''}`)
    if (arrivedInc) parts.push(`${arrivedInc} new job${arrivedInc > 1 ? 's' : ''}`)
    if (parts.length) props.notify(`${parts.join(' and ')} from Telegram`)
    markSeenSoon()
  } catch (err) {
    if (seq !== loadSeq) return
    if (!quiet) loadError.value = errorMessage(err, 'Couldn’t load your expenses.')
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

// Coming back from Telegram (tab or window focus) reloads quietly
let lastRefresh = 0
function refresh() {
  if (document.visibilityState !== 'visible' || Date.now() - lastRefresh < 3000) return
  lastRefresh = Date.now()
  today.value = todayKL()
  load({ quiet: true })
}

// Opening a day turns its lamps off (after a moment, so you can see which one is new)
let seenTimer
function markSeenSoon() {
  clearTimeout(seenTimer)
  const day = selected.value
  if (isPhone.value && !sheetOpen.value) return
  // Only the side on screen: a lamp on the other side stays until you look at it there
  const isEarn = earned.value
  const list = isEarn ? incRows : rows
  const unseen = ((isEarn ? incByDay : byDay).value[day] || []).filter(e => e.seen === 0)
  if (!unseen.length) return
  seenTimer = setTimeout(async () => {
    try {
      await api.post(isEarn ? '/api/income/seen' : '/api/expenses/seen', { day })
      list.value = list.value.map(e => (e.day === day && e.seen === 0 ? { ...e, seen: 1 } : e))
    } catch { /* try again next time the day is opened */ }
  }, 1500)
}
function dimFresh(day) {
  const ids = new Set((byDay.value[day] || []).filter(e => e.seen === 1).map(e => e.id))
  if (ids.size) fresh.value = new Set([...fresh.value].filter(id => !ids.has(id)))
  const incIds = new Set((incByDay.value[day] || []).filter(j => j.seen === 1).map(j => j.id))
  if (incIds.size) freshInc.value = new Set([...freshInc.value].filter(id => !incIds.has(id)))
}

// ── Navigation ──
function goMonth(delta) {
  const next = shiftMonth(month.value, delta)
  if (next > lastMonth.value) return
  month.value = next
}
function goToday(openSheet = false) {
  month.value = todayMonth.value
  selected.value = today.value
  if (openSheet === true) { sheetFocus.value = true; sheetOpen.value = true }
}
function openDay(key) {
  if (key > today.value && !earned.value) return
  selected.value = key
  if (isPhone.value) { sheetFocus.value = false; sheetOpen.value = true }
}

watch(mode, m => {
  // Spending can't be in the future: coming back to Spent from a future day or month goes to today
  if (m === 'spent' && month.value > todayMonth.value) { goToday(); return }
  if (m === 'spent' && selected.value > today.value) selected.value = today.value
  dimFresh(selected.value); markSeenSoon()
})
watch(month, m => {
  rows.value = []
  fresh.value = new Set()
  incRows.value = []
  freshInc.value = new Set()
  if (!selected.value.startsWith(m)) selected.value = m === todayMonth.value ? today.value : dayKey(m, 1)
  load()
})
watch(selected, (day, prev) => { if (prev) dimFresh(prev); markSeenSoon() })
watch(sheetOpen, open => { if (open) markSeenSoon(); else { dimFresh(selected.value); drag.value = 0 } })

// ── Bottom sheet drag-to-close ──
const drag = ref(0)
let dragY = null
const dragStart = e => { dragY = e.touches[0].clientY }
const dragMove = e => { if (dragY !== null) drag.value = Math.max(0, e.touches[0].clientY - dragY) }
const dragEnd = () => { if (drag.value > 90) sheetOpen.value = false; drag.value = 0; dragY = null }

// ── Changes ──
function upsert(row) {
  const i = rows.value.findIndex(e => e.id === row.id)
  if (i === -1) rows.value = [...rows.value, row]
  else rows.value = rows.value.map(e => (e.id === row.id ? row : e))
}

async function addExpense(payload) {
  try {
    const { data } = await api.post('/api/expenses', { ...payload, day: selected.value })
    if (data.data.day.startsWith(month.value)) upsert(data.data)
    return true
  } catch (err) { props.notify(errorMessage(err, 'Couldn’t add that expense.'), 'err'); return false }
}

async function updateExpense(id, patch) {
  try {
    const { data } = await api.put(`/api/expenses/${id}`, patch)
    upsert(data.data)
    return true
  } catch (err) { props.notify(errorMessage(err, 'Couldn’t save that change.'), 'err'); return false }
}

async function removeExpense(entry) {
  rows.value = rows.value.filter(e => e.id !== entry.id)
  try {
    await api.delete(`/api/expenses/${entry.id}`)
    props.notify(`Deleted · RM ${money(entry.amount_cents)}`, 'ok', { label: 'Undo', run: () => restoreExpense(entry) })
  } catch (err) {
    upsert(entry)
    props.notify(errorMessage(err, 'Couldn’t delete that expense.'), 'err')
  }
}

async function restoreExpense(entry) {
  try {
    const { data } = await api.put(`/api/expenses/${entry.id}/restore`)
    if (data.data.day.startsWith(month.value)) upsert(data.data)
  } catch (err) { props.notify(errorMessage(err, 'Couldn’t restore that expense.'), 'err') }
}

// ── Earnings changes ──
function upsertInc(row) {
  const i = incRows.value.findIndex(j => j.id === row.id)
  if (i === -1) incRows.value = [...incRows.value, row]
  else incRows.value = incRows.value.map(j => (j.id === row.id ? row : j))
}

async function addIncome(payload) {
  try {
    const { data } = await api.post('/api/income', { ...payload, day: selected.value })
    if (data.data.day.startsWith(month.value)) upsertInc(data.data)
    return true
  } catch (err) { props.notify(errorMessage(err, 'Couldn’t add that job.'), 'err'); return false }
}

async function updateIncome(id, patch) {
  try {
    const { data } = await api.put(`/api/income/${id}`, patch)
    upsertInc(data.data)
    return true
  } catch (err) { props.notify(errorMessage(err, 'Couldn’t save that change.'), 'err'); return false }
}

async function markPaid(job) {
  const ok = await updateIncome(job.id, { status: 'paid', amount_cents: job.amount_cents, details: job.details })
  if (ok) props.notify(`Marked paid · RM ${money(job.amount_cents)}`, 'ok',
    { label: 'Undo', run: () => updateIncome(job.id, { status: 'owed', amount_cents: job.amount_cents, details: job.details }) })
}

async function removeIncome(job) {
  incRows.value = incRows.value.filter(j => j.id !== job.id)
  try {
    await api.delete(`/api/income/${job.id}`)
    props.notify(`Deleted · RM ${money(job.amount_cents)}`, 'ok', { label: 'Undo', run: () => restoreIncome(job) })
  } catch (err) {
    upsertInc(job)
    props.notify(errorMessage(err, 'Couldn’t delete that job.'), 'err')
  }
}

async function restoreIncome(job) {
  try {
    const { data } = await api.put(`/api/income/${job.id}/restore`)
    if (data.data.day.startsWith(month.value)) upsertInc(data.data)
  } catch (err) { props.notify(errorMessage(err, 'Couldn’t restore that job.'), 'err') }
}

onMounted(() => {
  load()
  mq.addEventListener('change', onMq)
  window.addEventListener('focus', refresh)
  document.addEventListener('visibilitychange', refresh)
})
onUnmounted(() => {
  clearTimeout(seenTimer)
  mq.removeEventListener('change', onMq)
  window.removeEventListener('focus', refresh)
  document.removeEventListener('visibilitychange', refresh)
})
</script>

<style>
/* The split-flap world's tokens: one committed dark look in both site themes */
.exp, .exp-vars {
  --fx-board: #111214; --fx-frame: #2B2E33; --fx-face: #1E2024; --fx-face2: #26292E; --fx-hinge: #0B0C0D;
  --fx-hover: #2F3237; --fx-line: #33363C; --fx-line2: #4A4E55;
  --fx-text: #F1F1EE; --fx-dim: #A2A5AB; --fx-amber: #FFB21A; --fx-error: #FF8A80;
  --fx-food: #FFB21A; --fx-needs: #6CC6EE; --fx-wants: #FF5A36;
  /* Money in: green. A paid day is a green flap, lighter on top, darker below */
  --fx-earn: #5ED68D; --fx-earn-hi: #93EBB5; --fx-earn-lo: #43B872; --fx-earn-hinge: #1F5C38; --fx-earn-ink: #0E1A12;
  --fx-display: 'Oswald', 'Arial Narrow', sans-serif;
  color-scheme: dark;
}
</style>

<style scoped>
.exp {
  min-height: 100%; display: flex; flex-direction: column; gap: 14px;
  padding: 16px 24px 28px; background: var(--fx-board); color: var(--fx-text);
}
.exp ::selection { background: rgba(255, 178, 26, .3); }

.exp-nav { display: flex; align-items: center; gap: 12px; }
.month { display: flex; align-items: center; gap: 8px; }
.month-name { margin: 0; min-width: 150px; text-align: center; font-family: var(--fx-display); font-weight: 500; font-size: 18px; letter-spacing: .06em; text-transform: uppercase; }
.nbtn {
  width: 32px; height: 32px; display: grid; place-items: center; border-radius: 7px;
  border: 1px solid var(--fx-line2); background: transparent; color: var(--fx-text);
}
.nbtn:hover:not(:disabled), .today-btn:hover:not(:disabled) { background: var(--fx-face2); }
.nbtn:disabled { opacity: .35; cursor: default; }
.today-btn {
  margin-left: auto; height: 32px; padding: 0 14px; border-radius: 7px; border: 1px solid var(--fx-text);
  background: transparent; color: var(--fx-text); font-size: 13px; font-weight: 600;
}
.today-btn:disabled { opacity: .4; cursor: default; }
.today-btn--after { margin-left: 0; }

/* Spent / Earned switch */
.seg { display: inline-flex; gap: 2px; padding: 2px; border-radius: 8px; border: 1px solid var(--fx-line2); }
.seg-btn { height: 26px; padding: 0 13px; border: 0; border-radius: 6px; background: none; color: var(--fx-dim); font-size: 12.5px; font-weight: 600; }
.seg-btn:hover:not(.on) { color: var(--fx-text); }
.seg-btn.on { background: var(--fx-text); color: var(--fx-board); }
.seg-btn--earn.on { background: var(--fx-earn); color: var(--fx-earn-ink); }
.owed-btn {
  margin-left: auto; height: 32px; padding: 0 12px; border-radius: 7px; border: 1px solid var(--fx-earn);
  background: transparent; color: var(--fx-earn); font-size: 13px; font-weight: 600;
}
.owed-btn:hover { background: rgba(94, 214, 141, .12); }
.seg-btn:focus-visible, .owed-btn:focus-visible, .owed-link:focus-visible { outline: 2px solid var(--fx-amber); outline-offset: 2px; }
.nbtn:focus-visible, .today-btn:focus-visible, .cell:focus-visible, .fab:focus-visible, .grab:focus-visible { outline: 2px solid var(--fx-amber); outline-offset: 2px; }

.exp-err { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 24px; border-radius: 10px; background: var(--fx-frame); }
.exp-err p { margin: 0; }
.exp-err .today-btn { margin-left: 0; }

/* Month total band */
.band {
  display: flex; flex-direction: column; gap: 12px; padding: 14px 16px; border-radius: 10px; background: var(--fx-frame);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .08), 0 8px 20px rgba(0, 0, 0, .4);
}
.band-row { display: flex; align-items: center; gap: 22px; flex-wrap: wrap; }
.band-say { display: flex; flex-direction: column; gap: 3px; color: var(--fx-dim); font-size: 12.5px; }
.band-say b { color: var(--fx-text); font-family: var(--fx-display); font-weight: 500; font-size: 16px; letter-spacing: .05em; text-transform: uppercase; }
.band-split { margin: 0 0 0 auto; display: grid; grid-template-columns: auto auto; gap: 3px 18px; font-family: var(--fx-display); font-size: 15px; letter-spacing: .04em; text-transform: uppercase; }
.band-split dt { font-weight: 500; }
.band-split dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
.c-food { color: var(--fx-food); } .c-needs { color: var(--fx-needs); } .c-wants { color: var(--fx-wants); }
.bg-food { background: var(--fx-food); } .bg-needs { background: var(--fx-needs); } .bg-wants { background: var(--fx-wants); }
.c-earn { color: var(--fx-earn); }
.bg-earn { background: var(--fx-earn); }
.bg-owed { background: repeating-linear-gradient(135deg, var(--fx-earn) 0 3px, transparent 3px 7px); box-shadow: inset 0 0 0 1px var(--fx-earn); }
.owed-link {
  padding: 0; border: 0; background: none; color: inherit; font: inherit; letter-spacing: inherit; text-transform: inherit;
  text-decoration: underline dotted; text-underline-offset: 3px; cursor: pointer;
}
.legend-net { margin-left: auto; }
.bar { display: flex; gap: 3px; height: 10px; border-radius: 5px; overflow: hidden; background: var(--fx-hinge); }
.bar span { display: block; flex-basis: 0; min-width: 4px; }
@media (prefers-reduced-motion: no-preference) {
  .bar--grow span { animation: bar-grow .7s cubic-bezier(.2, .8, .2, 1) .45s both; transform-origin: left; }
}
@keyframes bar-grow { from { transform: scaleX(0); } to { transform: none; } }
.legend { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 18px; color: var(--fx-dim); font-size: 12.5px; }
.legend li { display: inline-flex; align-items: center; }
.legend i { width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
.legend b { color: var(--fx-text); margin-left: 5px; font-weight: 600; font-variant-numeric: tabular-nums; }

/* Calendar + panel */
.body { display: grid; grid-template-columns: minmax(0, 1fr) clamp(320px, 30vw, 420px); gap: 18px; align-items: start; }
.cal { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.cal-row { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
.dow { padding: 0 4px 2px; font-size: 10.5px; font-weight: 600; letter-spacing: .07em; text-transform: uppercase; color: var(--fx-dim); }
.cell {
  position: relative; min-height: 70px; padding: 6px 8px; display: flex; flex-direction: column; justify-content: space-between; align-items: stretch;
  border: 0; border-radius: 5px; color: var(--fx-text); text-align: left;
  background: linear-gradient(var(--fx-face2) 0 49.5%, var(--fx-hinge) 49.5% 50.5%, var(--fx-face) 50.5%);
  transition: box-shadow .15s ease, filter .15s ease;
}
.cell:not(:disabled):hover { filter: brightness(1.18); }
.cell--blank { background: none; }
.cell--fut { opacity: .38; cursor: default; }
.cell-d { font-size: 11.5px; color: var(--fx-dim); font-variant-numeric: tabular-nums; }
.cell--today .cell-d { color: var(--fx-amber); font-weight: 600; }
.cell-amt { text-align: right; font-family: var(--fx-display); font-weight: 500; font-size: 22px; line-height: 1; font-variant-numeric: tabular-nums; }
.cell-amt small { font-size: 15px; }
.cell--hi .cell-amt { color: var(--fx-amber); }
.cell-zero { text-align: right; font-size: 20px; line-height: 1; }
/* Earned: a paid day is a green flap; owed has only a green edge; a day with both is split corner to corner */
.cell--paid, .cell--mix { background: linear-gradient(var(--fx-earn-hi) 0 49.5%, var(--fx-earn-hinge) 49.5% 50.5%, var(--fx-earn-lo) 50.5%); }
.cell--paid .cell-d, .cell--paid .cell-amt, .cell--mix .cell-d { color: var(--fx-earn-ink); }
.cell--owed { box-shadow: inset 0 0 0 1.5px var(--fx-earn); }
.cell--owed .cell-amt, .cell--mix .cell-amt { color: var(--fx-earn); }
.cell--mix {
  background: linear-gradient(135deg, transparent 0 50%, var(--fx-face) 50%),
    linear-gradient(var(--fx-earn-hi) 0 49.5%, var(--fx-earn-hinge) 49.5% 50.5%, var(--fx-earn-lo) 50.5%);
  box-shadow: inset 0 0 0 1.5px var(--fx-earn);
}
.cell--today.cell--paid .cell-d, .cell--today.cell--mix .cell-d { color: var(--fx-earn-ink); text-decoration: underline; text-underline-offset: 2px; }
.cell--soon:not(.cell--owed):not(.cell--paid):not(.cell--mix) { opacity: .6; }
.cell--sel { box-shadow: 0 0 0 2px var(--fx-amber); }
.cell--sel.cell--owed, .cell--sel.cell--mix { box-shadow: inset 0 0 0 1.5px var(--fx-earn), 0 0 0 2px var(--fx-amber); }
.cell--lamp::after {
  content: ""; position: absolute; right: 7px; top: 7px; width: 6px; height: 6px; border-radius: 50%;
  background: var(--fx-amber); box-shadow: 0 0 0 3px rgba(255, 178, 26, .25);
}
.panel {
  position: sticky; top: 0; display: flex; flex-direction: column; max-height: calc(100dvh - 120px); min-height: 0;
  padding: 14px; border-radius: 10px; background: var(--fx-frame);
}
.panel :deep(.dp) { flex: 1; }

/* Phone */
.exp--phone { padding: 12px 12px 96px; gap: 12px; }
.exp--phone .month-name { min-width: 0; font-size: 16px; }
.exp--phone .band { padding: 10px; gap: 9px; }
.exp--phone .band-row { gap: 8px 14px; }
.exp--phone .band-split { margin-left: 0; font-size: 13px; }
.exp--phone .legend { font-size: 11.5px; gap: 4px 12px; }
.exp--phone .body { grid-template-columns: minmax(0, 1fr); }
.exp--phone .cal, .exp--phone .cal-row { gap: 3px; }
.exp--phone .cell { min-height: 46px; padding: 4px 5px; }
.exp--phone .cell-amt { font-size: 15px; }
.exp--phone .cell-zero { font-size: 14px; }
.fab {
  position: fixed; right: max(18px, env(safe-area-inset-right, 0px)); bottom: calc(20px + env(safe-area-inset-bottom, 0px)); z-index: 30;
  width: 56px; height: 56px; border-radius: 50%; border: 0; display: grid; place-items: center;
  background: var(--fx-amber); color: var(--fx-board); box-shadow: 0 10px 24px rgba(0, 0, 0, .5);
}
.fab--earn { background: var(--fx-earn); color: var(--fx-earn-ink); }
.exp--phone .exp-nav { flex-wrap: wrap; gap: 8px 10px; }
.exp--phone .seg { order: 2; }
.exp--phone .owed-btn { order: 3; height: 30px; }
</style>

<style>
/* Bottom sheet lives on <body> */
.sheet-wrap { position: fixed; inset: 0; z-index: 200; display: flex; flex-direction: column; justify-content: flex-end; }
.sheet-dim { position: absolute; inset: 0; background: rgba(0, 0, 0, .55); }
.sheet {
  position: relative; display: flex; flex-direction: column; gap: 8px; max-height: 82dvh; min-height: 0;
  padding: 6px 14px calc(18px + env(safe-area-inset-bottom, 0px)); border-radius: 18px 18px 0 0;
  background: var(--fx-frame); color: var(--fx-text); box-shadow: 0 -10px 30px rgba(0, 0, 0, .5);
  transition: transform .2s cubic-bezier(.2, .8, .2, 1);
}
.sheet .dp { min-height: 0; flex: 1; display: flex; }
.grab { align-self: center; width: 64px; height: 22px; border: 0; background: none; display: grid; place-items: center; touch-action: none; }
.grab::before { content: ""; width: 38px; height: 4px; border-radius: 2px; background: var(--fx-line2); }
.sheet-enter-active, .sheet-leave-active { transition: opacity .2s ease; }
.sheet-enter-active .sheet, .sheet-leave-active .sheet { transition: transform .24s cubic-bezier(.2, .8, .2, 1); }
.sheet-enter-from, .sheet-leave-to { opacity: 0; }
.sheet-enter-from .sheet, .sheet-leave-to .sheet { transform: translateY(100%); }
</style>
