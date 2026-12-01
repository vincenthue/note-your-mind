<template>
  <section class="dp" :aria-label="`Work on ${dayTitle(day)}`">
    <header class="dp-head">
      <h2 class="dp-title">{{ dayTitle(day) }}</h2>
      <span class="dp-total">+RM {{ money(total) }}</span>
    </header>

    <form class="qa" @submit.prevent="add" novalidate>
      <div class="sts" role="radiogroup" aria-label="Paid yet?">
        <button v-for="s in STATUSES" :key="s.id" type="button" role="radio" class="st-btn"
          :class="{ on: status === s.id }" :aria-checked="status === s.id" @click="pick(s.id)">{{ s.label }}</button>
      </div>
      <div class="fields">
        <input ref="amountEl" v-model="amount" class="fld fld-amt" :class="{ err: !!error }" inputmode="decimal"
          autocomplete="off" placeholder="RM 0.00" aria-label="Amount earned in ringgit" :aria-invalid="!!error"
          :aria-describedby="hintId" @input="error = ''" />
        <input v-model="details" class="fld fld-det" maxlength="200" autocomplete="off"
          placeholder="Job (optional)" aria-label="Job" />
      </div>
      <p :id="hintId" class="hint" :class="{ err: !!error }" aria-live="polite">
        <template v-if="error">{{ error }}</template>
        <template v-else-if="preview">Press Enter to add · RM {{ money(preview) }} earned, {{ status === 'paid' ? 'already paid' : 'not paid yet' }}</template>
      </p>
      <button type="submit" class="sr-only">Add job</button>
    </form>

    <div v-if="entries.length" class="tt">
      <div class="tt-head" aria-hidden="true"><span>Job</span><span>RM</span><span>Status</span><span></span><span></span></div>
      <ul class="tt-rows">
        <li v-for="e in entries" :key="e.id" class="tt-row" :class="{ 'tt-row--new': fresh.has(e.id), 'tt-row--edit': editing?.id === e.id }">
          <form v-if="editing?.id === e.id" class="edit" @submit.prevent="saveEdit" @keydown.esc.prevent="editing = null">
            <div class="sts" role="radiogroup" aria-label="Paid yet?">
              <button v-for="s in STATUSES" :key="s.id" type="button" role="radio" class="st-btn"
                :class="{ on: editing.status === s.id }" :aria-checked="editing.status === s.id"
                @click="editing.status = s.id">{{ s.label }}</button>
            </div>
            <div class="fields">
              <input ref="editAmountEl" v-model="editing.amount" class="fld fld-amt" :class="{ err: !!editing.error }"
                inputmode="decimal" autocomplete="off" aria-label="Amount earned in ringgit" @input="editing.error = ''" />
              <input v-model="editing.details" class="fld fld-det" maxlength="200" autocomplete="off"
                placeholder="Job (optional)" aria-label="Job" />
            </div>
            <p v-if="editing.error" class="hint err" role="alert">{{ editing.error }}</p>
            <div class="edit-acts">
              <button type="button" class="act" @click="editing = null">Cancel</button>
              <button type="submit" class="act act--pri" :disabled="editing.saving">Save</button>
            </div>
          </form>
          <template v-else>
            <span class="tt-ds" :title="e.details">
              <svg v-if="e.source === 'telegram'" class="tt-bot" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                stroke-width="1.4" stroke-linecap="round" role="img" aria-label="Added from Telegram"><title>Added from Telegram</title>
                <rect x="2.5" y="5" width="11" height="8" rx="2.2"/><path d="M8 5V2.8M6 9h.01M10 9h.01"/><circle cx="8" cy="2.3" r=".6"/></svg>
              {{ e.details || '—' }}
            </span>
            <span class="tt-am">{{ money(e.amount_cents) }}</span>
            <span class="st" :class="`st--${e.status}`">{{ e.status.toUpperCase() }}</span>
            <button v-if="e.status === 'owed'" type="button" class="mk" @click="onMarkPaid?.(e)">Mark paid</button>
            <span v-else class="pdate">paid {{ e.paid_day ? shortDay(e.paid_day) : '' }}</span>
            <button type="button" class="more" :aria-label="`Edit or delete ${e.details || 'this job'}`"
              aria-haspopup="menu" :aria-expanded="menu?.id === e.id" @click="openMenu(e, $event)">
              <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>
            </button>
          </template>
        </li>
      </ul>
    </div>

    <div v-else class="empty">
      <p class="empty-title">{{ monthEmpty ? 'No work yet' : 'No work this day' }}</p>
      <p>Add a job above. Pick Paid if you got the money already.</p>
      <p v-if="telegram">Or send <code>work_80_tuition</code> to your Telegram bot.</p>
    </div>

    <Teleport to="body">
      <div v-if="menu" ref="menuEl" class="xmenu" role="menu" :style="{ top: menu.top + 'px', left: menu.left + 'px' }"
        @keydown.esc="menu = null">
        <button type="button" role="menuitem" class="xmenu-item" @click="startEdit(menu.entry)">Edit</button>
        <button v-if="menu.entry.status === 'paid'" type="button" role="menuitem" class="xmenu-item" @click="markOwed(menu.entry)">Mark not paid</button>
        <button type="button" role="menuitem" class="xmenu-item xmenu-item--del" @click="remove(menu.entry)">Delete</button>
      </div>
    </Teleport>
  </section>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { money, parseAmount, dayTitle, shortDay } from '../expenses'

const props = defineProps({
  day: { type: String, required: true },
  entries: { type: Array, default: () => [] },
  fresh: { type: Set, default: () => new Set() },
  monthEmpty: Boolean,
  telegram: Boolean,
  autofocus: Boolean,
  onAdd: Function,
  onUpdate: Function,
  onRemove: Function,
  onMarkPaid: Function,
})

const STATUSES = [{ id: 'owed', label: 'Owed' }, { id: 'paid', label: 'Paid' }]
const store = {
  get: (k, d) => { try { return localStorage.getItem(k) ?? d } catch { return d } },
  set: (k, v) => { try { localStorage.setItem(k, v) } catch { /* ignore */ } },
}

const hintId = `ip-hint-${Math.random().toString(36).slice(2, 8)}`
const total = computed(() => props.entries.reduce((s, e) => s + e.amount_cents, 0))

// ── Quick add ──
const saved = store.get('nym_inc_status', 'owed')
const status = ref(saved === 'paid' ? 'paid' : 'owed')
const amount = ref('')
const details = ref('')
const error = ref('')
const amountEl = ref(null)
const preview = computed(() => parseAmount(amount.value))

function pick(id) { status.value = id; store.set('nym_inc_status', id); amountEl.value?.focus() }

async function add() {
  const cents = parseAmount(amount.value)
  if (!cents) { error.value = amount.value.trim() ? 'Enter an amount like 80 or 120.50.' : 'Enter an amount above RM 0.'; amountEl.value?.focus(); return }
  const ok = await props.onAdd?.({ status: status.value, amount_cents: cents, details: details.value.trim() })
  if (ok) { amount.value = ''; details.value = ''; amountEl.value?.focus() }
}

watch(() => props.day, () => { error.value = ''; editing.value = null; if (props.autofocus) nextTick(() => amountEl.value?.focus({ preventScroll: true })) })
onMounted(() => { if (props.autofocus) amountEl.value?.focus({ preventScroll: true }) })

// ── Row menu (rendered on <body> so the scrolling list never clips it) ──
const menu = ref(null)
const menuEl = ref(null)
function openMenu(entry, ev) {
  if (menu.value?.id === entry.id) { menu.value = null; return }
  const r = ev.currentTarget.getBoundingClientRect()
  const width = 160, height = entry.status === 'paid' ? 122 : 84
  const left = Math.min(window.innerWidth - width - 8, r.right - width)
  const top = r.bottom + 4 + height > window.innerHeight ? r.top - height - 4 : r.bottom + 4
  menu.value = { id: entry.id, entry, top, left }
  nextTick(() => menuEl.value?.querySelector('button')?.focus())
}
function closeMenu(e) { if (menu.value && !menuEl.value?.contains(e.target) && !e.target.closest?.('.more')) menu.value = null }
function dropMenu() { menu.value = null }
onMounted(() => { document.addEventListener('mousedown', closeMenu); window.addEventListener('scroll', dropMenu, true); window.addEventListener('resize', dropMenu) })
onUnmounted(() => { document.removeEventListener('mousedown', closeMenu); window.removeEventListener('scroll', dropMenu, true); window.removeEventListener('resize', dropMenu) })

// ── Edit / delete ──
const editing = ref(null)
const editAmountEl = ref(null)
function startEdit(e) {
  menu.value = null
  editing.value = { id: e.id, status: e.status, amount: money(e.amount_cents).replace(/,/g, ''), details: e.details, error: '', saving: false }
  nextTick(() => { const el = Array.isArray(editAmountEl.value) ? editAmountEl.value[0] : editAmountEl.value; el?.focus(); el?.select() })
}
async function saveEdit() {
  const ed = editing.value
  const cents = parseAmount(ed.amount)
  if (!cents) { ed.error = 'Enter an amount above RM 0.'; return }
  ed.saving = true
  const ok = await props.onUpdate?.(ed.id, { status: ed.status, amount_cents: cents, details: ed.details.trim() })
  if (ok) editing.value = null
  else if (editing.value) editing.value.saving = false
}
function markOwed(e) { menu.value = null; props.onUpdate?.(e.id, { status: 'owed', amount_cents: e.amount_cents, details: e.details }) }
function remove(e) { menu.value = null; props.onRemove?.(e) }
</script>

<style scoped>
.dp { display: flex; flex-direction: column; gap: 12px; min-height: 0; }
.dp-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.dp-title, .dp-total { margin: 0; font-family: var(--fx-display); font-weight: 500; font-size: 18px; letter-spacing: .05em; text-transform: uppercase; color: var(--fx-text); }
.dp-total { color: var(--fx-earn); font-variant-numeric: tabular-nums; }

.qa { display: flex; flex-direction: column; gap: 7px; }
.sts { display: flex; gap: 5px; }
.st-btn {
  height: 28px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--fx-line2); background: transparent;
  color: var(--fx-text); font-size: 12px; font-weight: 600;
}
.st-btn:hover { border-color: var(--fx-dim); }
.st-btn.on { background: var(--fx-earn); border-color: var(--fx-earn); color: var(--fx-earn-ink); }
.st-btn:focus-visible, .act:focus-visible, .more:focus-visible, .mk:focus-visible { outline: 2px solid var(--fx-amber); outline-offset: 2px; }
.fields { display: flex; gap: 6px; }
.fld {
  height: 34px; min-width: 0; padding: 0 10px; border-radius: 7px; border: 1px solid var(--fx-line2);
  background: var(--fx-face); color: var(--fx-text); font-size: 13px; caret-color: var(--fx-earn);
}
.fld::placeholder { color: var(--fx-dim); }
.fld:focus { outline: 0; border-color: var(--fx-earn); box-shadow: 0 0 0 3px rgba(94, 214, 141, .2); }
.fld.err { border-color: var(--fx-error); }
.fld-amt { width: 92px; flex: none; font-variant-numeric: tabular-nums; }
.fld-det { flex: 1; }
.hint { margin: 0; min-height: 17px; font-size: 11.5px; color: var(--fx-dim); }
.hint.err { color: var(--fx-error); }

.tt { display: flex; flex-direction: column; min-height: 0; }
.tt-head, .tt-row { display: grid; grid-template-columns: minmax(0, 1fr) auto 50px 72px 24px; gap: 8px; align-items: center; }
.tt-head { padding: 0 4px 5px; border-bottom: 1px solid var(--fx-line); font-size: 10px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--fx-dim); }
.tt-head span:nth-child(2) { text-align: right; }
.tt-rows { list-style: none; margin: 0; padding: 0; overflow-y: auto; min-height: 0; }
.tt-row { position: relative; min-height: 42px; padding: 6px 4px; border-bottom: 1px solid var(--fx-line); border-radius: 6px; }
.tt-row:hover { background: var(--fx-hover); }
.tt-row--new::before {
  content: ""; position: absolute; left: -9px; top: 50%; width: 7px; height: 7px; margin-top: -3.5px; border-radius: 50%;
  background: var(--fx-amber); box-shadow: 0 0 0 3px rgba(255, 178, 26, .25);
}
.tt-row--new .tt-ds { color: var(--fx-amber); }
.tt-row--edit { display: block; background: var(--fx-hover); }
.tt-ds { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--fx-text); }
.tt-bot { vertical-align: -2px; margin-right: 3px; color: var(--fx-dim); }
.tt-am { font-family: var(--fx-display); font-size: 17px; font-weight: 500; text-align: right; font-variant-numeric: tabular-nums; color: var(--fx-text); }
.st { justify-self: start; padding: 2px 8px; border-radius: 999px; font-family: var(--fx-display); font-size: 11px; font-weight: 500; letter-spacing: .06em; line-height: 1.4; }
.st--paid { background: var(--fx-earn); color: var(--fx-earn-ink); }
.st--owed { color: var(--fx-earn); box-shadow: inset 0 0 0 1px var(--fx-earn); background: repeating-linear-gradient(135deg, rgba(94, 214, 141, .16) 0 3px, transparent 3px 6px); }
.mk { justify-self: end; height: 24px; padding: 0 7px; border-radius: 6px; border: 1px solid var(--fx-earn); background: none; color: var(--fx-earn); font-size: 11px; font-weight: 600; white-space: nowrap; }
.mk:hover { background: var(--fx-earn); color: var(--fx-earn-ink); }
.pdate { justify-self: end; font-size: 11px; color: var(--fx-dim); white-space: nowrap; }
.more {
  width: 24px; height: 24px; display: grid; place-items: center; border-radius: 6px; border: 1px solid transparent;
  background: none; color: var(--fx-dim); opacity: 0;
}
.tt-row:hover .more, .more:focus-visible, .more[aria-expanded="true"] { opacity: 1; border-color: var(--fx-line2); color: var(--fx-text); }
@media (hover: none) { .more { opacity: 1; } }

.edit { display: flex; flex-direction: column; gap: 7px; }
.edit-acts { display: flex; justify-content: flex-end; gap: 6px; }
.act { height: 30px; padding: 0 12px; border-radius: 7px; border: 1px solid var(--fx-line2); background: none; color: var(--fx-text); font-size: 12.5px; font-weight: 600; }
.act:hover { background: var(--fx-face); }
.act--pri { background: var(--fx-earn); border-color: var(--fx-earn); color: var(--fx-earn-ink); }
.act--pri:hover { filter: brightness(1.08); background: var(--fx-earn); }
.act:disabled { opacity: .6; }

.empty { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 5px; padding: 22px 10px; color: var(--fx-dim); font-size: 12.5px; }
.empty p { margin: 0; }
.empty-title { color: var(--fx-text); font-family: var(--fx-display); font-size: 16px; letter-spacing: .04em; text-transform: uppercase; }
.empty code { background: var(--fx-face); color: var(--fx-text); border-radius: 4px; padding: 1px 6px; font-size: 12px; }

.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
