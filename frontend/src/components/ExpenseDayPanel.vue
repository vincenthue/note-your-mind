<template>
  <section class="dp" :aria-label="`Expenses on ${dayTitle(day)}`">
    <header class="dp-head">
      <h2 class="dp-title">{{ dayTitle(day) }}</h2>
      <span class="dp-total">RM {{ money(total) }}</span>
    </header>

    <form class="qa" @submit.prevent="add" novalidate>
      <div class="cats" role="radiogroup" aria-label="Category">
        <button v-for="c in CATEGORIES" :key="c.id" type="button" role="radio" class="cat"
          :class="{ on: category === c.id }" :aria-checked="category === c.id" @click="pick(c.id)">{{ c.label }}</button>
      </div>
      <div class="fields">
        <input ref="amountEl" v-model="amount" class="fld fld-amt" :class="{ err: !!error }" inputmode="decimal"
          autocomplete="off" placeholder="RM 0.00" aria-label="Amount in ringgit" :aria-invalid="!!error"
          :aria-describedby="hintId" @input="error = ''" />
        <input v-model="details" class="fld fld-det" maxlength="200" autocomplete="off"
          placeholder="Details (optional)" aria-label="Details" />
      </div>
      <p :id="hintId" class="hint" :class="{ err: !!error }" aria-live="polite">
        <template v-if="error">{{ error }}</template>
        <template v-else-if="preview">Press Enter to add · RM {{ money(preview) }} to {{ catLabel(category) }}</template>
      </p>
      <button type="submit" class="sr-only">Add expense</button>
    </form>

    <div v-if="entries.length" class="tt">
      <div class="tt-head" aria-hidden="true"><span>Time</span><span>Type</span><span>Details</span><span></span><span>RM</span></div>
      <ul class="tt-rows">
        <li v-for="e in entries" :key="e.id" class="tt-row" :class="{ 'tt-row--new': fresh.has(e.id), 'tt-row--edit': editing?.id === e.id }">
          <form v-if="editing?.id === e.id" class="edit" @submit.prevent="saveEdit" @keydown.esc.prevent="editing = null">
            <div class="cats" role="radiogroup" aria-label="Category">
              <button v-for="c in CATEGORIES" :key="c.id" type="button" role="radio" class="cat"
                :class="{ on: editing.category === c.id }" :aria-checked="editing.category === c.id"
                @click="editing.category = c.id">{{ c.label }}</button>
            </div>
            <div class="fields">
              <input ref="editAmountEl" v-model="editing.amount" class="fld fld-amt" :class="{ err: !!editing.error }"
                inputmode="decimal" autocomplete="off" aria-label="Amount in ringgit" @input="editing.error = ''" />
              <input v-model="editing.details" class="fld fld-det" maxlength="200" autocomplete="off"
                placeholder="Details (optional)" aria-label="Details" />
            </div>
            <p v-if="editing.error" class="hint err" role="alert">{{ editing.error }}</p>
            <div class="edit-acts">
              <button type="button" class="act" @click="editing = null">Cancel</button>
              <button type="submit" class="act act--pri" :disabled="editing.saving">Save</button>
            </div>
          </form>
          <template v-else>
            <span class="tt-tm">{{ entryTime(e.created_at) }}</span>
            <span class="pill" :class="`pill--${e.category}`">{{ e.category.toUpperCase() }}</span>
            <span class="tt-ds" :title="e.details">{{ e.details || '—' }}</span>
            <span class="tt-src">
              <svg v-if="e.source === 'telegram'" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                stroke-width="1.4" stroke-linecap="round" role="img" aria-label="Added from Telegram"><title>Added from Telegram</title>
                <rect x="2.5" y="5" width="11" height="8" rx="2.2"/><path d="M8 5V2.8M6 9h.01M10 9h.01"/><circle cx="8" cy="2.3" r=".6"/></svg>
            </span>
            <span class="tt-am">{{ money(e.amount_cents) }}</span>
            <button type="button" class="more" :aria-label="`Edit or delete ${e.details || e.category}`"
              aria-haspopup="menu" :aria-expanded="menu?.id === e.id" @click="openMenu(e, $event)">
              <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>
            </button>
          </template>
        </li>
      </ul>
    </div>

    <div v-else class="empty">
      <p class="empty-title">{{ monthEmpty ? 'No expenses yet' : 'Nothing recorded' }}</p>
      <p>Add one above. It shows up on the calendar right away.</p>
      <p v-if="telegram">Or send <code>food_12_mamak</code> to your Telegram bot.</p>
    </div>

    <Teleport to="body">
      <div v-if="menu" ref="menuEl" class="xmenu" role="menu" :style="{ top: menu.top + 'px', left: menu.left + 'px' }"
        @keydown.esc="menu = null">
        <button type="button" role="menuitem" class="xmenu-item" @click="startEdit(menu.entry)">Edit</button>
        <button type="button" role="menuitem" class="xmenu-item xmenu-item--del" @click="remove(menu.entry)">Delete</button>
      </div>
    </Teleport>
  </section>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { CATEGORIES, money, parseAmount, dayTitle, entryTime } from '../expenses'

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
})

const store = {
  get: (k, d) => { try { return localStorage.getItem(k) ?? d } catch { return d } },
  set: (k, v) => { try { localStorage.setItem(k, v) } catch { /* ignore */ } },
}

const hintId = `dp-hint-${Math.random().toString(36).slice(2, 8)}`
const catLabel = id => CATEGORIES.find(c => c.id === id)?.label || id
const total = computed(() => props.entries.reduce((s, e) => s + e.amount_cents, 0))

// ── Quick add ──
const saved = store.get('nym_exp_cat', 'food')
const category = ref(CATEGORIES.some(c => c.id === saved) ? saved : 'food')
const amount = ref('')
const details = ref('')
const error = ref('')
const amountEl = ref(null)
const preview = computed(() => parseAmount(amount.value))

function pick(id) { category.value = id; store.set('nym_exp_cat', id); amountEl.value?.focus() }

async function add() {
  const cents = parseAmount(amount.value)
  if (!cents) { error.value = amount.value.trim() ? 'Enter an amount like 12 or 8.50.' : 'Enter an amount above RM 0.'; amountEl.value?.focus(); return }
  const ok = await props.onAdd?.({ category: category.value, amount_cents: cents, details: details.value.trim() })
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
  const width = 140, height = 84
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
  editing.value = { id: e.id, category: e.category, amount: money(e.amount_cents).replace(/,/g, ''), details: e.details, error: '', saving: false }
  nextTick(() => { const el = Array.isArray(editAmountEl.value) ? editAmountEl.value[0] : editAmountEl.value; el?.focus(); el?.select() })
}
async function saveEdit() {
  const ed = editing.value
  const cents = parseAmount(ed.amount)
  if (!cents) { ed.error = 'Enter an amount above RM 0.'; return }
  ed.saving = true
  const ok = await props.onUpdate?.(ed.id, { category: ed.category, amount_cents: cents, details: ed.details.trim() })
  if (ok) editing.value = null
  else if (editing.value) editing.value.saving = false
}
function remove(e) { menu.value = null; props.onRemove?.(e) }
</script>

<style scoped>
.dp { display: flex; flex-direction: column; gap: 12px; min-height: 0; }
.dp-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.dp-title, .dp-total { margin: 0; font-family: var(--fx-display); font-weight: 500; font-size: 18px; letter-spacing: .05em; text-transform: uppercase; color: var(--fx-text); }
.dp-total { font-variant-numeric: tabular-nums; }

.qa { display: flex; flex-direction: column; gap: 7px; }
.cats { display: flex; gap: 5px; flex-wrap: wrap; }
.cat {
  height: 28px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--fx-line2); background: transparent;
  color: var(--fx-text); font-size: 12px; font-weight: 600;
}
.cat:hover { border-color: var(--fx-dim); }
.cat.on { background: var(--fx-text); border-color: var(--fx-text); color: var(--fx-board); }
.cat:focus-visible, .act:focus-visible, .more:focus-visible, .xmenu-item:focus-visible { outline: 2px solid var(--fx-amber); outline-offset: 2px; }
.fields { display: flex; gap: 6px; }
.fld {
  height: 34px; min-width: 0; padding: 0 10px; border-radius: 7px; border: 1px solid var(--fx-line2);
  background: var(--fx-face); color: var(--fx-text); font-size: 13px; caret-color: var(--fx-amber);
}
.fld::placeholder { color: var(--fx-dim); }
.fld:focus { outline: 0; border-color: var(--fx-amber); box-shadow: 0 0 0 3px rgba(255, 178, 26, .2); }
.fld.err { border-color: var(--fx-error); }
.fld-amt { width: 92px; flex: none; font-variant-numeric: tabular-nums; }
.fld-det { flex: 1; }
.hint { margin: 0; min-height: 17px; font-size: 11.5px; color: var(--fx-dim); }
.hint.err { color: var(--fx-error); }

.tt { display: flex; flex-direction: column; min-height: 0; }
.tt-head, .tt-row { display: grid; grid-template-columns: 38px 60px minmax(0, 1fr) 16px auto 24px; gap: 8px; align-items: center; }
.tt-head { padding: 0 4px 5px; border-bottom: 1px solid var(--fx-line); font-size: 10px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--fx-dim); }
.tt-head span:nth-child(5) { text-align: right; }
.tt-rows { list-style: none; margin: 0; padding: 0; overflow-y: auto; min-height: 0; }
.tt-row { position: relative; min-height: 42px; padding: 6px 4px; border-bottom: 1px solid var(--fx-line); border-radius: 6px; }
.tt-row:hover { background: var(--fx-hover); }
.tt-row--new::before {
  content: ""; position: absolute; left: -9px; top: 50%; width: 7px; height: 7px; margin-top: -3.5px; border-radius: 50%;
  background: var(--fx-amber); box-shadow: 0 0 0 3px rgba(255, 178, 26, .25);
}
.tt-row--new .tt-ds { color: var(--fx-amber); }
.tt-row--edit { display: block; background: var(--fx-hover); }
.tt-tm { font-size: 11.5px; color: var(--fx-dim); font-variant-numeric: tabular-nums; }
.pill { justify-self: start; padding: 2px 9px; border-radius: 999px; font-family: var(--fx-display); font-size: 11.5px; font-weight: 500; letter-spacing: .05em; line-height: 1.4; color: #111214; }
.pill--food { background: var(--fx-food); }
.pill--needs { background: var(--fx-needs); }
.pill--wants { background: var(--fx-wants); }
.tt-ds { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--fx-text); }
.tt-src { display: grid; place-items: center; color: var(--fx-dim); }
.tt-am { font-family: var(--fx-display); font-size: 17px; font-weight: 500; text-align: right; font-variant-numeric: tabular-nums; color: var(--fx-text); }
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
.act--pri { background: var(--fx-amber); border-color: var(--fx-amber); color: var(--fx-board); }
.act--pri:hover { background: #FFC24D; }
.act:disabled { opacity: .6; }

.empty { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 5px; padding: 22px 10px; color: var(--fx-dim); font-size: 12.5px; }
.empty p { margin: 0; }
.empty-title { color: var(--fx-text); font-family: var(--fx-display); font-size: 16px; letter-spacing: .04em; text-transform: uppercase; }
.empty code { background: var(--fx-face); color: var(--fx-text); border-radius: 4px; padding: 1px 6px; font-size: 12px; }

.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>

<style>
/* Row menu lives on <body>, outside the page's scoped styles */
.xmenu {
  position: fixed; z-index: 400; width: 140px; padding: 4px; display: flex; flex-direction: column;
  background: #26292E; border: 1px solid #4A4E55; border-radius: 8px; box-shadow: 0 12px 28px rgba(0, 0, 0, .45);
}
.xmenu-item { height: 34px; padding: 0 10px; border: 0; border-radius: 5px; background: none; color: #F1F1EE; font-size: 13px; text-align: left; }
.xmenu-item:hover, .xmenu-item:focus-visible { background: #33363C; outline: 0; }
.xmenu-item--del { color: #FF8A80; }
</style>
