<template>
  <div class="dn" role="dialog" aria-modal="true" :aria-label="noteId ? 'Edit day note' : 'New day note'">
    <header class="dn-top">
      <button class="dn-crumb" @click="requestClose">Day notes</button>
      <span class="dn-sep" aria-hidden="true">/</span>
      <span class="dn-crumb-title">{{ form.title.trim() || (noteId ? 'Untitled day' : 'New note') }}</span>
      <span class="dn-top-right">
        <span v-if="error" class="dn-error" role="alert">{{ error }}</span>
        <span v-else class="dn-unsaved" aria-live="polite">{{ statusText }}</span>
        <button v-if="noteId" class="dn-icon-btn" title="Delete note" aria-label="Delete note" :disabled="saving" @click="$emit('delete', note)">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2.5 4h11M6 4V2.8h4V4M4 4l.7 9.2h6.6L12 4"/></svg>
        </button>
        <template v-if="noteId">
          <button class="dn-btn dn-btn--primary" @click="requestClose">Done</button>
        </template>
        <template v-else>
          <button class="dn-btn" :disabled="saving" @click="requestClose">Cancel</button>
          <button class="dn-btn dn-btn--primary" :disabled="saving" @click="saveNow()">{{ saving ? 'Saving…' : 'Save note' }}</button>
        </template>
        <span v-if="isToday" class="dn-clock" :title="`Now ${nowT}`">{{ nowT }}</span>
      </span>
    </header>

    <div class="dn-body">
      <input
        ref="titleEl"
        v-model="form.title"
        class="dn-title"
        placeholder="Untitled day"
        maxlength="200"
        aria-label="Note title"
        @keydown.enter.prevent="!$event.isComposing && afterTitle()"
      />

      <div class="dn-meta">
        <label class="dn-chip dn-date">
          <span class="dn-date-text" aria-hidden="true">{{ form.day ? formatDay(form.day) : 'Pick a date' }}</span>
          <svg class="dn-date-ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5.5 1.8v2.4M10.5 1.8v2.4"/></svg>
          <input v-model="form.day" type="date" required class="dn-date-input" aria-label="Date" @click="$event.currentTarget.showPicker?.()" />
        </label>
        <span v-if="progress.total" class="dn-prog" :title="`${progress.done} of ${progress.total} entries done`">
          <span class="dn-prog-bar" aria-hidden="true"><i :style="{ width: (progress.done / progress.total) * 100 + '%' }"></i></span>
          {{ progress.done }} / {{ progress.total }} done
        </span>
        <div class="dn-tabs" role="tablist" aria-label="View">
          <button v-for="t in TABS" :key="t.id" role="tab" :aria-selected="view === t.id" class="dn-tab" :class="{ on: view === t.id }" @click="view = t.id">{{ t.label }}</button>
        </div>
      </div>

      <!-- ── Board ── -->
      <template v-if="view === 'table'">
        <div class="dn-table-wrap">
          <div class="dn-table" :style="{ '--cols': form.data.columns.length }">
            <div class="dn-row dn-head">
              <div class="dn-time">Time</div>
              <div class="dn-sess">Session · Hall</div>
              <div v-for="col in form.data.columns" :key="col.id" class="dn-colname">{{ col.name }}</div>
            </div>

            <div v-for="s in form.data.sessions" :key="s.id" class="dn-row"
              :class="{ 'dn-row--next': next?.id === s.id && isToday, 'dn-row--past': isPast(s) }">
              <div class="dn-time" role="button" tabindex="0" :title="`Edit ${s.name || 'session'}`" @click="editSession(s)" @keydown.enter="editSession(s)">{{ s.time }}</div>
              <div class="dn-sess" role="button" tabindex="0" title="Edit session" @click="editSession(s)" @keydown.enter="editSession(s)">
                <div class="dn-sess-name-row">
                  <span class="dn-sess-name" :class="{ empty: !s.name }">{{ s.name || 'Untitled session' }}</span>
                  <button class="dn-sess-more" aria-label="Session options" @click.stop="openSessionMenu(s, $event.currentTarget)">
                    <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>
                  </button>
                </div>
                <div class="dn-sess-meta">
                  <span v-if="statusOf(s)" class="dn-st" :class="`dn-st--${statusOf(s).cls}`">{{ statusOf(s).text }}</span>
                  <span v-if="s.format" class="dn-tag" :class="`dn-tag--${s.format}`">{{ FORMAT_LABEL[s.format] }}</span>
                  <span v-if="s.hall" class="dn-hall">{{ s.hall }}</span>
                </div>
              </div>
              <div
                v-for="col in form.data.columns"
                :key="col.id"
                class="dn-cell"
                :class="{ on: isActive(s.id, col.id) }"
                @mousedown="e => onCellDown(e, s.id, col.id)"
              >
                <template v-for="e in entriesIn(s, col.id)" :key="e.id">
                  <DayPill
                    v-if="active?.editId !== e.id"
                    :entry="e"
                    :overdue="overdue(e, col.id, s)"
                    @copy="copy(e.text)"
                    @done="copy(e.text); e.status = 'done'"
                    @toggle="toggle(e)"
                    @menu="el => openEntryMenu(s, col.id, e, el)"
                  />
                </template>
                <textarea
                  v-if="isActive(s.id, col.id)"
                  :ref="el => { if (el) cellInput = el }"
                  v-model="draft"
                  class="dn-cell-input"
                  rows="1"
                  maxlength="500"
                  :placeholder="active.editId ? 'Edit, then press Enter' : entriesIn(s, col.id).length ? 'Add another…' : 'Type, then press Enter'"
                  @mousedown.stop
                  @input="autoGrow"
                  @keydown.enter="onEnter"
                  @keydown.esc.stop.prevent="closeCell"
                  @blur="isActive(s.id, col.id) && commit(false)"
                />
                <span v-else-if="entriesIn(s, col.id).length" class="dn-cell-add"><svg class="dn-plus" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>Add entry</span>
              </div>
            </div>

            <button class="dn-add-session" @click="addSession"><svg class="dn-plus" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>Add session</button>
          </div>
        </div>
        <p class="dn-hint">
          Click a cell to type; Enter adds an entry, Shift+Enter starts a new line in the same entry. Click an entry to copy it, double-click to copy and mark it done, or click its ring.
          Write <b>@name</b> to highlight who does it. Setup turns red if not done when its session starts; tasks and venue items when the session ends.
        </p>
      </template>

      <!-- ── Now ── -->
      <template v-else-if="view === 'now'">
        <p v-if="!sessions.length" class="dn-empty">No sessions yet. Add them on the <button class="dn-link" @click="view = 'table'">Board</button>.</p>
        <template v-else>
          <p v-if="dayState !== 'today'" class="dn-banner">
            {{ dayState === 'future' ? `This note is for ${formatDay(form.day)}. Showing the first session.` : 'This day is over. Here is what was left open.' }}
          </p>
          <div class="nw">
            <section v-if="next" class="nw-next" :aria-label="`Next session, ${next.time}`">
              <div class="nw-head">
                <span class="nw-time">{{ next.time }}</span>
                <div class="nw-head-text">
                  <h2 class="nw-title">{{ next.name || 'Untitled session' }}</h2>
                  <div class="dn-sess-meta">
                    <span v-if="startsIn !== null" class="dn-st dn-st--boarding">{{ startsIn }}</span>
                    <span v-else class="dn-st dn-st--ontime">Next</span>
                    <span v-if="next.format" class="dn-tag" :class="`dn-tag--${next.format}`">{{ FORMAT_LABEL[next.format] }}</span>
                    <span v-if="next.hall" class="dn-hall">{{ next.hall }}</span>
                  </div>
                </div>
              </div>
              <div v-for="col in form.data.columns" :key="col.id" class="nw-group">
                <h3 class="nw-group-head">{{ col.name }}</h3>
                <DayPill v-for="e in entriesIn(next, col.id)" :key="e.id" :entry="e" mode="check" big
                  :overdue="overdue(e, col.id, next)" @toggle="toggle(e)" @copy="copy(e.text)" />
                <span v-if="!entriesIn(next, col.id).length" class="nw-none">Nothing for this session</span>
              </div>
            </section>

            <div class="nw-side">
              <section v-if="current" class="nw-card" :aria-label="`Running now, ${current.time}`">
                <div class="nw-head nw-head--small">
                  <span class="nw-time nw-time--small">{{ current.time }}</span>
                  <div class="nw-head-text">
                    <h2 class="nw-card-title">{{ current.name || 'Untitled session' }}</h2>
                    <div class="dn-sess-meta">
                      <span class="dn-st" :class="lateIn(current) ? 'dn-st--late' : 'dn-st--now'">{{ lateIn(current) ? `${lateIn(current)} late` : 'Now' }}</span>
                      <span class="nw-muted">{{ openIn(current).length }} open</span>
                    </div>
                  </div>
                </div>
                <DayPill v-for="x in openIn(current)" :key="x.e.id" :entry="x.e" mode="check" :label="colName(x.col)"
                  :overdue="overdue(x.e, x.col, current)" @toggle="toggle(x.e)" @copy="copy(x.e.text)" />
                <span v-if="!openIn(current).length" class="nw-none">All done</span>
              </section>

              <section v-if="dayState === 'past'" class="nw-card">
                <h2 class="nw-card-title">Left open</h2>
                <template v-for="s in sessions" :key="s.id">
                  <DayPill v-for="x in openIn(s)" :key="x.e.id" :entry="x.e" mode="check" :label="s.time"
                    overdue @toggle="toggle(x.e)" @copy="copy(x.e.text)" />
                </template>
                <span v-if="!sessions.some(s => openIn(s).length)" class="nw-none">Everything was done</span>
              </section>

              <section v-if="later.length" class="nw-card nw-later">
                <h2 class="nw-card-title">Later today</h2>
                <div v-for="s in later" :key="s.id" class="nw-later-row">
                  <span class="nw-later-time">{{ s.time }}</span>
                  <span class="nw-later-name">{{ s.name || 'Untitled session' }}</span>
                  <span v-if="openIn(s).length" class="nw-count">{{ openIn(s).length }} open</span>
                </div>
              </section>
            </div>
          </div>
          <p class="dn-hint">Click an item to mark it done (click again to undo). Press and hold to copy its text.</p>
        </template>
      </template>

      <!-- ── Venue ── -->
      <template v-else-if="view === 'venue'">
        <div class="vn">
          <section class="vn-list">
            <div class="vn-head">
              <b>Things to confirm with the venue</b>
              <span v-if="venueItems.length" class="vn-count" :class="{ all: venueDone === venueItems.length }">{{ venueDone }} of {{ venueItems.length }} confirmed</span>
              <label class="vn-contact">
                <span>Venue contact</span>
                <input v-model="form.data.venueContact" maxlength="80" placeholder="e.g. Banquet team" />
              </label>
            </div>
            <div v-for="g in venueGroups" :key="g.s.id" class="vn-row">
              <span class="vn-time" :class="{ dim: g.items.every(e => e.status === 'done') }">{{ g.s.time }}</span>
              <span class="vn-sess">{{ g.s.name }}</span>
              <div class="vn-items">
                <DayPill v-for="e in g.items" :key="e.id" :entry="e" mode="check" :overdue="overdue(e, 'venue', g.s)" @toggle="toggle(e)" @copy="copy(e.text)" />
              </div>
            </div>
            <p v-if="!venueItems.length" class="dn-empty">Nothing in the Venue column yet.</p>
          </section>
          <section class="vn-side">
            <button class="dn-btn dn-btn--primary" :disabled="!venueOpen.length" @click="copy(venueMessage, 'Copied — paste it to the venue')">Copy what’s not confirmed</button>
            <pre v-if="venueOpen.length" class="vn-msg">{{ venueMessage }}</pre>
            <p class="dn-hint">When the venue replies, tick each item; it turns green on the board too.</p>
          </section>
        </div>
      </template>

      <!-- ── Packing ── -->
      <template v-else>
        <div class="pk-bar">
          <b>Packing list</b>
          <span class="nw-muted">{{ packed }} of {{ packItems.length }} packed</span>
          <div class="pk-meter"><div :style="{ width: packItems.length ? (packed / packItems.length) * 100 + '%' : 0 }"></div></div>
          <label class="pk-toggle"><input v-model="hidePacked" type="checkbox" /> Hide packed</label>
          <button class="dn-btn" :disabled="packed === packItems.length" @click="copy(packMessage, 'Copied the packing list')">Copy list</button>
        </div>
        <div class="pk-grid">
          <section v-for="g in packGroups" :key="g.s.id" class="pk-card">
            <div class="pk-card-head"><span class="nw-muted">{{ g.s.time }}</span><b>{{ g.s.name || 'Untitled session' }}</b></div>
            <div v-for="e in g.items" :key="e.id" class="pk-item" :class="{ packed: e.packed }">
              <button class="pk-box" :aria-label="e.packed ? `Unpack ${e.text}` : `Packed ${e.text}`" @click="e.packed = !e.packed"><svg v-if="e.packed" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.6 6.3l2.2 2.2 4.6-4.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
              <span class="pk-text">{{ e.text }}</span>
              <button class="pk-hide" title="Not something to bring — hide from this list" @click="e.noPack = true">Hide</button>
            </div>
          </section>
        </div>
        <p v-if="!packItems.length && !hiddenPack.length" class="dn-empty">Nothing in the Default setup column yet.</p>
        <div v-if="hiddenPack.length" class="pk-hidden">
          <button class="dn-link" @click="showHidden = !showHidden">{{ showHidden ? 'Hide' : 'Show' }} {{ hiddenPack.length }} hidden</button>
          <span v-if="showHidden" class="pk-hidden-list">
            <button v-for="e in hiddenPack" :key="e.id" class="pk-restore" title="Put back on the list" @click="e.noPack = false">Put back: {{ e.text }}</button>
          </span>
        </div>
        <p class="dn-hint">Everything from Default setup, grouped by session. “Packed” is separate from Done: pack the night before, set up at the time.</p>
      </template>
    </div>

    <!-- Session dialog -->
    <div v-if="sessDlg.open" class="dn-scrim" @mousedown.self="sessDlg.open = false">
      <form class="dn-dialog" role="dialog" :aria-label="sessDlg.id ? 'Edit session' : 'Add session'" @submit.prevent="saveSession">
        <b class="dn-dialog-title">{{ sessDlg.id ? 'Edit session' : 'Add session' }}</b>
        <div class="dn-fields">
          <label class="dn-field dn-field--time"><span>Time</span><input v-model="sessDlg.time" type="time" required /></label>
          <label class="dn-field dn-field--grow"><span>Session</span><input ref="sessNameEl" v-model="sessDlg.name" maxlength="200" placeholder="e.g. Crew Breakfast" /></label>
        </div>
        <div class="dn-fields">
          <div class="dn-field dn-field--grow"><span>Format</span>
            <div class="dn-seg">
              <button v-for="f in FORMATS" :key="f" type="button" :class="[{ on: sessDlg.format === f }, f && `dn-seg--${f}`]" @click="sessDlg.format = f">{{ FORMAT_LABEL[f] || 'None' }}</button>
            </div>
          </div>
          <label class="dn-field dn-field--hall"><span>Hall (optional)</span><input v-model="sessDlg.hall" maxlength="60" placeholder="e.g. Hall L" /></label>
        </div>
        <p v-if="placement" class="dn-place">{{ placement }}</p>
        <div class="dn-dialog-actions">
          <button type="button" class="dn-btn" @click="sessDlg.open = false">Cancel</button>
          <button type="submit" class="dn-btn dn-btn--primary">{{ sessDlg.id ? 'Save' : 'Add session' }}</button>
        </div>
      </form>
    </div>

    <!-- Menus -->
    <div v-if="menu" class="dn-menu-scrim" @mousedown="menu = null">
      <div class="dn-menu" role="menu" :style="{ top: menu.y + 'px', left: menu.x + 'px' }" @mousedown.stop>
        <template v-if="menu.kind === 'entry'">
          <button role="menuitem" @click="toggle(menu.e); menu = null">{{ menu.e.status === 'done' ? 'Back to waiting' : 'Mark as done' }}</button>
          <button role="menuitem" @click="copy(menu.e.text); menu = null">Copy text</button>
          <button role="menuitem" @click="editEntry(menu)">Edit text</button>
          <button role="menuitem" class="danger" @click="removeEntry(menu.s, menu.col, menu.e); menu = null">Remove entry</button>
        </template>
        <template v-else>
          <button role="menuitem" @click="editSession(menu.s); menu = null">Edit time, name, format</button>
          <button role="menuitem" @click="duplicateSession(menu.s); menu = null">Duplicate session</button>
          <button role="menuitem" class="danger" @click="deleteSession(menu.s)">Delete session</button>
        </template>
      </div>
    </div>

    <div v-if="flash" class="dn-flash" role="status">{{ flash }}</div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import DayPill from './DayPill.vue'
import {
  FORMATS, blankDayNote, normalizeData, sortSessions, entriesIn, uid, isOverdue,
  localISODate, nowHHMM, toMin, formatDay,
} from '../daynote'
import { confirmDialog, confirmState, settleConfirm } from '../confirm'
import { errorMessage } from '../api'

const props = defineProps({
  note: { type: Object, default: null },
  onSave: { type: Function, required: true },
})
const emit = defineEmits(['close', 'delete'])

const TABS = [{ id: 'table', label: 'Board' }, { id: 'now', label: 'Now' }, { id: 'venue', label: 'Venue' }, { id: 'packing', label: 'Packing' }]
const FORMAT_LABEL = { '': '', combined: 'Combined', split: 'Split' }

const start = props.note
  ? { title: props.note.title, day: props.note.day, data: normalizeData(props.note.data) }
  : blankDayNote()
const form = reactive(start)
const noteId = computed(() => props.note?.id ?? null)
const sessions = computed(() => form.data.sessions)
const colName = id => form.data.columns.find(c => c.id === id)?.name || id

// ── Clock ──
const now = ref(new Date())
const clock = setInterval(() => (now.value = new Date()), 20000)
const nowT = computed(() => nowHHMM(now.value))
const today = computed(() => localISODate(now.value))
const isToday = computed(() => form.day === today.value)
const dayState = computed(() => (form.day === today.value ? 'today' : form.day > today.value ? 'future' : 'past'))
const overdue = (e, col, s) => isOverdue(e, col, s, sessions.value, form.day, now.value)

const view = ref(props.note && isToday.value ? 'now' : 'table')

// ── Saving: new notes save with the button; saved notes save themselves after each change ──
const saving = ref(false)
const error = ref('')
let savedJSON = JSON.stringify(form)
const isDirty = ref(false)
let timer = null
let pending = null

watch(form, () => {
  isDirty.value = JSON.stringify(form) !== savedJSON
  if (noteId.value && isDirty.value) {
    clearTimeout(timer)
    timer = setTimeout(() => saveNow(true), 800)
  }
}, { deep: true })

const statusText = computed(() => {
  if (saving.value) return 'Saving…'
  if (!noteId.value) return isDirty.value ? 'Unsaved changes' : ''
  return isDirty.value ? 'Unsaved changes' : 'Saved'
})

async function saveNow(quiet = false) {
  clearTimeout(timer)
  if (saving.value) { pending = quiet; return }
  if (!quiet) commit(false) // autosave must not close the cell you are typing in
  error.value = ''
  if (!form.day) { error.value = 'Pick a date.'; return false }
  const snapshot = JSON.stringify(form)
  saving.value = true
  try {
    await props.onSave({ title: form.title.trim(), day: form.day, data: form.data }, { quiet })
    savedJSON = snapshot
    isDirty.value = JSON.stringify(form) !== savedJSON
    return true
  } catch (err) {
    error.value = errorMessage(err, 'Could not save.')
    return false
  } finally {
    saving.value = false
    if (pending !== null) { const q = pending; pending = null; if (isDirty.value) saveNow(q) }
  }
}

async function requestClose() {
  if (confirmState.open) return
  commit(false)
  while (saving.value) await new Promise(r => setTimeout(r, 100))
  if (noteId.value && isDirty.value) {
    if (await saveNow(true)) return emit('close')
  }
  if (isDirty.value) {
    const ok = await confirmDialog({ title: 'Discard changes?', message: 'This note has changes that haven’t been saved.', confirmText: 'Discard', danger: true })
    if (!ok) return
  }
  emit('close')
}

// ── Copy ──
const flash = ref('')
let flashTimer
function showFlash(msg) {
  flash.value = msg
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => (flash.value = ''), 2000)
}
async function copy(text, msg) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text })
    document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove()
  }
  showFlash(msg || `Copied “${text.length > 40 ? text.slice(0, 40) + '…' : text}”`)
}
const toggle = e => { e.status = e.status === 'done' ? 'waiting' : 'done' }

// ── Typing into a cell ──
const active = ref(null) // { sid, col, editId? }
const draft = ref('')
let cellInput = null
const isActive = (sid, col) => active.value?.sid === sid && active.value?.col === col
const findSession = sid => sessions.value.find(s => s.id === sid)

async function openCell(sid, col, editEntryObj = null) {
  if (!editEntryObj && isActive(sid, col) && !active.value.editId) return cellInput?.focus()
  commit(false)
  active.value = { sid, col, editId: editEntryObj?.id }
  draft.value = editEntryObj?.text || ''
  await nextTick()
  autoGrow()
  cellInput?.focus()
}
function onCellDown(e, sid, col) {
  if (e.button !== 0) return
  e.preventDefault()
  openCell(sid, col)
}
function closeCell() {
  draft.value = ''
  active.value = null
}
function commit(keepOpen) {
  const a = active.value
  if (!a) return
  const s = findSession(a.sid)
  const text = draft.value.trim()
  if (s) {
    const list = (s.cells[a.col] ||= [])
    if (a.editId) {
      const e = list.find(x => x.id === a.editId)
      if (e && text) e.text = text
      else if (e) list.splice(list.indexOf(e), 1)
    } else if (text) {
      list.push({ id: uid(), text, status: 'waiting' })
    }
    if (!list.length) delete s.cells[a.col]
  }
  draft.value = ''
  if (keepOpen && s) active.value = { sid: a.sid, col: a.col }
  else active.value = null
}
// Enter adds the entry; Shift+Enter starts a new line inside the same entry.
function onEnter(e) {
  if (e.isComposing || e.shiftKey) return // still choosing characters in an IME, or a line break
  e.preventDefault()
  commit(true)
  nextTick(autoGrow)
}
function autoGrow() {
  const el = cellInput
  if (!el) return
  el.style.height = 'auto'
  el.style.height = el.scrollHeight + 'px'
}
function removeEntry(s, col, e) {
  const list = s.cells[col]
  list.splice(list.indexOf(e), 1)
  if (!list.length) delete s.cells[col]
}
function editEntry(m) {
  menu.value = null
  openCell(m.s.id, m.col, m.e)
}

// ── Menus ──
const menu = ref(null)
function placeMenu(el) {
  const r = el.getBoundingClientRect()
  return { x: Math.min(r.left, window.innerWidth - 230), y: Math.min(r.bottom + 4, window.innerHeight - 180) }
}
function openEntryMenu(s, col, e, el) { commit(false); menu.value = { kind: 'entry', s, col, e, ...placeMenu(el) } }
function openSessionMenu(s, el) { commit(false); menu.value = { kind: 'session', s, ...placeMenu(el) } }

// ── Sessions ──
const sessDlg = reactive({ open: false, id: null, time: '', name: '', format: '', hall: '' })
const sessNameEl = ref(null)

async function openSessionDialog(values) {
  commit(false)
  Object.assign(sessDlg, { open: true, ...values })
  await nextTick()
  sessNameEl.value?.focus()
}
function addSession() {
  const last = sessions.value[sessions.value.length - 1]
  const t = last ? Math.min(toMin(last.time) + 30, 23 * 60 + 30) : 8 * 60
  const time = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
  openSessionDialog({ id: null, time, name: '', format: '', hall: '' })
}
function editSession(s) {
  openSessionDialog({ id: s.id, time: s.time, name: s.name, format: s.format, hall: s.hall })
}
const placement = computed(() => {
  if (!sessDlg.time) return ''
  const others = sessions.value.filter(s => s.id !== sessDlg.id)
  const before = [...others].reverse().find(s => s.time <= sessDlg.time)
  const after = others.find(s => s.time > sessDlg.time)
  const label = s => `${s.time} ${s.name || 'Untitled session'}`
  if (before && after) return `Goes between ${label(before)} and ${label(after)}.`
  if (before) return `Goes after ${label(before)}.`
  if (after) return `Goes before ${label(after)}.`
  return ''
})
function saveSession() {
  if (!/^\d{2}:\d{2}$/.test(sessDlg.time)) return
  const values = { time: sessDlg.time, name: sessDlg.name.trim(), format: sessDlg.format, hall: sessDlg.hall.trim() }
  if (sessDlg.id) Object.assign(findSession(sessDlg.id), values)
  else form.data.sessions.push({ id: uid(), ...values, cells: {} })
  sortSessions(form.data.sessions)
  sessDlg.open = false
}
function duplicateSession(s) {
  const copyS = JSON.parse(JSON.stringify(s))
  copyS.id = uid()
  for (const list of Object.values(copyS.cells)) for (const e of list) { e.id = uid(); e.status = 'waiting'; delete e.packed }
  form.data.sessions.splice(form.data.sessions.indexOf(s) + 1, 0, copyS)
}
async function deleteSession(s) {
  menu.value = null
  const n = Object.values(s.cells).reduce((m, l) => m + l.length, 0)
  if (n) {
    const ok = await confirmDialog({
      title: 'Delete this session?',
      message: `“${s.name || s.time}” and its ${n} entr${n === 1 ? 'y' : 'ies'} will be removed.`,
      confirmText: 'Delete', danger: true,
    })
    if (!ok) return
  }
  if (active.value?.sid === s.id) closeCell()
  form.data.sessions.splice(form.data.sessions.indexOf(s), 1)
}

function afterTitle() {
  if (sessions.value.length) openCell(sessions.value[0].id, form.data.columns[0].id)
  else addSession()
}

// ── Now ──
const current = computed(() => {
  if (!isToday.value) return null
  return [...sessions.value].reverse().find(s => s.time <= nowT.value) || null
})
const next = computed(() => {
  if (dayState.value === 'past') return null
  if (dayState.value === 'future') return sessions.value[0] || null
  return sessions.value.find(s => s.time > nowT.value) || null
})
const startsIn = computed(() => {
  if (!next.value || !isToday.value) return null
  const m = toMin(next.value.time) - toMin(nowT.value)
  return m < 60 ? `Boarding ${m}m` : `Boarding ${Math.floor(m / 60)}h ${m % 60}m`
})
const later = computed(() => {
  if (dayState.value === 'past' || !next.value) return []
  return sessions.value.slice(sessions.value.indexOf(next.value) + 1)
})
const openIn = s => {
  const out = []
  for (const col of form.data.columns) for (const e of entriesIn(s, col.id)) if (e.status !== 'done') out.push({ e, col: col.id })
  return out
}
const lateIn = s => openIn(s).filter(x => overdue(x.e, x.col, s)).length
const countIn = s => form.data.columns.reduce((n, c) => n + entriesIn(s, c.id).length, 0)

// A session's status, read like a departure: late, done, boarding (next), now, on time
function statusOf(s) {
  const late = lateIn(s)
  if (late) return { cls: 'late', text: `${late} late` }
  const total = countIn(s)
  if (total && !openIn(s).length) return { cls: 'done', text: 'Done' }
  if (!isToday.value) return null
  if (next.value?.id === s.id) {
    const m = toMin(s.time) - toMin(nowT.value)
    return { cls: 'boarding', text: m < 60 ? `Boarding ${m}m` : 'Next' }
  }
  if (current.value?.id === s.id) return { cls: 'now', text: 'Now' }
  if (s.time > nowT.value) return { cls: 'ontime', text: 'On time' }
  return null
}
// Sessions that have run their course today, with nothing late, fade back
const isPast = s => isToday.value && current.value && s.time < current.value.time && !lateIn(s)

const progress = computed(() => {
  let total = 0, done = 0
  for (const s of sessions.value) for (const c of form.data.columns) for (const e of entriesIn(s, c.id)) { total++; if (e.status === 'done') done++ }
  return { total, done }
})

// ── Venue ──
const venueItems = computed(() => sessions.value.flatMap(s => entriesIn(s, 'venue').map(e => ({ e, s }))))
const venueGroups = computed(() => sessions.value.map(s => ({ s, items: entriesIn(s, 'venue') })).filter(g => g.items.length))
const venueDone = computed(() => venueItems.value.filter(x => x.e.status === 'done').length)
const venueOpen = computed(() => venueItems.value.filter(x => x.e.status !== 'done'))
const venueMessage = computed(() => {
  const who = form.data.venueContact.trim()
  const lines = venueOpen.value.map(x => `${x.s.time} ${x.e.text}`)
  const title = form.title.trim() || 'our event'
  return `Hi${who ? ' ' + who : ''}, for ${title} (${formatDay(form.day)}), could you help confirm:\n\n${lines.join('\n')}\n\nThank you!`
})

// ── Packing ──
const hidePacked = ref(false)
const showHidden = ref(false)
const packItems = computed(() => sessions.value.flatMap(s => entriesIn(s, 'setup').filter(e => !e.noPack)))
const hiddenPack = computed(() => sessions.value.flatMap(s => entriesIn(s, 'setup').filter(e => e.noPack)))
const packed = computed(() => packItems.value.filter(e => e.packed).length)
const packGroups = computed(() => sessions.value
  .map(s => ({ s, items: entriesIn(s, 'setup').filter(e => !e.noPack && !(hidePacked.value && e.packed)) }))
  .filter(g => g.items.length))
const packMessage = computed(() => {
  const lines = []
  for (const s of sessions.value) {
    const items = entriesIn(s, 'setup').filter(e => !e.noPack && !e.packed)
    if (items.length) lines.push(`${s.time} ${s.name || ''}`.trim(), ...items.map(e => `☐ ${e.text}`), '')
  }
  return `Packing list — ${form.title.trim() || 'Untitled day'} (${formatDay(form.day)})\n\n${lines.join('\n').trim()}`
})

// ── Keys ──
function onKey(e) {
  if (confirmState.open) return
  if (e.key === 'Escape') {
    if (menu.value) menu.value = null
    else if (sessDlg.open) sessDlg.open = false
    else requestClose()
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow(!!noteId.value) }
}

const titleEl = ref(null)
onMounted(() => {
  window.addEventListener('keydown', onKey)
  if (!props.note) titleEl.value?.focus()
})
onUnmounted(() => {
  if (confirmState.open) settleConfirm(false)
  window.removeEventListener('keydown', onKey)
  clearInterval(clock)
  clearTimeout(timer)
})
</script>

<style scoped>
/* Day notes share the Expenses split-flap world: a matte board, amber for time and what is next */
.dn {
  --dn-board: #111214; --dn-frame: #2B2E33; --dn-face: #1E2024; --dn-face2: #26292E; --dn-hover: #2F3237;
  --dn-line: #33363C; --dn-line2: #4A4E55; --dn-text: #F1F1EE; --dn-dim: #A2A5AB; --dn-ink: #111214;
  --dn-amber: #FFB21A; --dn-green: #5ED68D; --dn-late: #FF5A4F; --dn-late-text: #FFB3AD; --dn-error: #FF8A80;
  --dn-display: 'Oswald', 'Arial Narrow', sans-serif;
  position: fixed; inset: 0; z-index: 100;
  display: flex; flex-direction: column;
  background: var(--dn-board); color: var(--dn-text); color-scheme: dark;
  font-family: Inter, system-ui, sans-serif;
}
.dn ::selection { background: rgba(255, 178, 26, .35); color: var(--dn-text); }
.dn :focus-visible { outline: 2px solid var(--dn-amber); outline-offset: 2px; }
.dn * { scrollbar-color: var(--dn-line2) transparent; }

/* Top bar */
.dn-top {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  min-height: 56px; padding: 8px 24px; border-bottom: 1px solid var(--dn-line);
}
.dn-crumb { border: 0; background: none; padding: 0; color: var(--dn-dim); font-size: 14px; }
.dn-crumb:hover { color: var(--dn-text); }
.dn-sep { color: var(--dn-line2); }
.dn-crumb-title { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 40vw; }
.dn-top-right { margin-left: auto; display: flex; align-items: center; gap: 8px; }
.dn-unsaved { color: var(--dn-dim); font-size: 12.5px; margin-right: 4px; }
.dn-error { color: var(--dn-error); font-size: 13px; margin-right: 4px; }
.dn-clock {
  margin-left: 10px; padding-left: 14px; border-left: 1px solid var(--dn-line);
  font: 600 24px/1 var(--dn-display); letter-spacing: .04em; color: var(--dn-amber); font-variant-numeric: tabular-nums;
}
.dn-btn {
  height: 34px; padding: 0 14px; border: 1px solid var(--dn-line); border-radius: 6px;
  background: transparent; color: var(--dn-text); font: 600 13px Inter, system-ui, sans-serif;
  transition: background-color .12s ease-out, border-color .12s ease-out;
}
.dn-btn:hover:not(:disabled) { background: var(--dn-face2); border-color: var(--dn-line2); }
.dn-btn--primary { background: var(--dn-amber); border-color: var(--dn-amber); color: var(--dn-ink); }
.dn-btn--primary:hover:not(:disabled) { background: #FFC24D; border-color: #FFC24D; }
.dn-btn:disabled { opacity: .5; cursor: not-allowed; }
.dn-icon-btn {
  width: 34px; height: 34px; display: grid; place-items: center; border: 1px solid transparent; border-radius: 6px;
  background: transparent; color: var(--dn-dim);
}
.dn-icon-btn:hover:not(:disabled) { background: var(--dn-face2); color: var(--dn-error); }

/* Title row */
.dn-body { flex: 1; min-height: 0; overflow: auto; padding: 20px 24px 32px; }
.dn-title {
  width: 100%; border: 0; outline: 0; background: transparent; padding: 0; color: var(--dn-text);
  font: 600 32px/1.15 var(--dn-display); letter-spacing: .02em; text-transform: uppercase;
}
.dn-title::placeholder { color: var(--dn-line2); }
.dn-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin: 12px 0 18px; }
.dn-chip {
  display: inline-flex; align-items: center; height: 32px; padding: 0 6px;
  background: var(--dn-face); border: 1px solid var(--dn-line); border-radius: 6px;
}
.dn-chip:focus-within { border-color: var(--dn-amber); }
.dn-date { position: relative; gap: 8px; padding: 0 10px; cursor: pointer; }
.dn-date-text { font: 500 14px var(--dn-display); letter-spacing: .08em; text-transform: uppercase; color: var(--dn-text); }
.dn-date-ico { width: 14px; height: 14px; fill: none; stroke: var(--dn-amber); stroke-width: 1.5; stroke-linecap: round; }
.dn-date-input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; border: 0; padding: 0; color-scheme: dark; }
.dn-chip-input {
  height: 30px; border: 0; outline: 0; background: transparent; padding: 0 4px;
  font-size: 13px; color: var(--dn-text); color-scheme: dark;
}
.dn-prog { display: inline-flex; align-items: center; gap: 9px; color: var(--dn-dim); font: 500 13px var(--dn-display); letter-spacing: .06em; text-transform: uppercase; font-variant-numeric: tabular-nums; }
.dn-prog-bar { width: 120px; height: 6px; border-radius: 3px; background: var(--dn-face2); overflow: hidden; }
.dn-prog-bar i { display: block; height: 100%; background: var(--dn-green); transition: width .3s cubic-bezier(.2, .8, .2, 1); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

.dn-tabs { margin-left: auto; display: flex; gap: 2px; padding: 3px; background: var(--dn-face); border: 1px solid var(--dn-line); border-radius: 8px; }
.dn-tab {
  height: 30px; padding: 0 14px; border: 0; border-radius: 5px; background: transparent; color: var(--dn-dim);
  font: 500 14px var(--dn-display); letter-spacing: .08em; text-transform: uppercase;
}
.dn-tab:hover { color: var(--dn-text); }
.dn-tab.on { background: var(--dn-hover); color: var(--dn-amber); }

/* Board */
.dn-table-wrap { overflow-x: auto; border: 1px solid var(--dn-line); border-radius: 8px; background: var(--dn-board); }
.dn-table { min-width: calc(80px + 290px + var(--cols) * 180px); }
.dn-row {
  display: grid; grid-template-columns: 80px 290px repeat(var(--cols), minmax(180px, 1fr));
  border-top: 1px solid var(--dn-line);
  transition: opacity .2s ease-out, background-color .2s ease-out;
}
.dn-row:first-child { border-top: 0; }
.dn-row > * { border-left: 1px solid var(--dn-face2); }
.dn-row > :first-child { border-left: 0; }
.dn-head { background: var(--dn-face); }
.dn-head > * {
  display: flex; align-items: center; height: 40px; padding: 0 12px;
  font: 500 12px var(--dn-display); letter-spacing: .16em; text-transform: uppercase; color: var(--dn-amber);
}
.dn-colname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dn-time {
  padding: 10px 12px; cursor: pointer;
  font: 600 26px/1 var(--dn-display); letter-spacing: .02em; color: var(--dn-amber); font-variant-numeric: tabular-nums;
}
.dn-head .dn-time { cursor: default; font: 500 12px var(--dn-display); letter-spacing: .16em; }
.dn-head .dn-sess { flex-direction: row; cursor: default; }
.dn-sess { display: flex; flex-direction: column; gap: 6px; padding: 10px 8px 10px 12px; cursor: pointer; min-width: 0; position: relative; }
.dn-row:not(.dn-head) .dn-time:hover, .dn-row:not(.dn-head) .dn-sess:hover { background: var(--dn-face); }
.dn-sess-name-row { display: flex; align-items: flex-start; gap: 4px; }
.dn-sess-name {
  flex: 1; min-width: 0; overflow-wrap: break-word; hyphens: auto;
  font: 600 17px/1.15 var(--dn-display); letter-spacing: .03em; text-transform: uppercase;
}
.dn-sess-name.empty { color: var(--dn-dim); font-weight: 500; }
.dn-sess-more {
  position: absolute; top: 6px; right: 6px; width: 26px; height: 22px; border: 0; border-radius: 4px; padding: 0;
  background: transparent; color: var(--dn-dim); opacity: 0; display: grid; place-items: center;
}
.dn-sess-more svg { width: 14px; height: 14px; fill: currentColor; }
.dn-sess:hover .dn-sess-more, .dn-sess-more:focus-visible { opacity: 1; }
.dn-sess:hover .dn-sess-more, .dn-sess-more:focus-visible { background: var(--dn-face2); box-shadow: -6px 0 8px var(--dn-face); }
.dn-sess-more:hover { background: var(--dn-hover); color: var(--dn-text); }
.dn-sess-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.dn-hall { color: var(--dn-dim); font: 500 12px var(--dn-display); letter-spacing: .08em; text-transform: uppercase; }

/* Status, read like a flight */
.dn-st {
  display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: 3px; border: 1px solid transparent;
  font: 600 12px var(--dn-display); letter-spacing: .1em; text-transform: uppercase; white-space: nowrap;
}
.dn-st--late { background: var(--dn-late); color: var(--dn-ink); }
.dn-st--boarding { background: var(--dn-amber); color: var(--dn-ink); }
.dn-st--now { border-color: var(--dn-amber); color: var(--dn-amber); }
.dn-st--ontime { border-color: rgba(94, 214, 141, .45); color: var(--dn-green); }
.dn-st--done { border-color: var(--dn-line); color: var(--dn-dim); }
.dn-tag { display: inline-flex; align-items: center; height: 20px; padding: 0 6px; border-radius: 3px; font: 600 11px var(--dn-display); letter-spacing: .1em; text-transform: uppercase; }
.dn-tag { border: 1px solid var(--dn-line2); color: var(--dn-text); }
.dn-tag--combined { color: var(--dn-dim); }

.dn-row--past > * { opacity: .6; }
.dn-row--past:hover > * { opacity: 1; }
.dn-row--next { background: rgba(255, 178, 26, .06); border-top-color: rgba(255, 178, 26, .5); }
.dn-row--next + .dn-row, .dn-row--next + .dn-add-session { border-top-color: rgba(255, 178, 26, .5); }

.dn-cell {
  min-height: 46px; padding: 8px 10px; cursor: text;
  display: flex; flex-direction: column; gap: 5px;
}
.dn-cell:hover { background: rgba(255, 255, 255, .025); }
.dn-cell.on { box-shadow: inset 0 0 0 2px var(--dn-amber); background: transparent; }
.dn-cell-input {
  display: block; width: 100%; min-height: 28px; box-sizing: border-box; border: 0; outline: 0; background: transparent;
  padding: 5px 4px; resize: none; overflow: hidden; font: 13px/1.35 Inter, system-ui, sans-serif; color: var(--dn-text); caret-color: var(--dn-amber);
}
.dn-cell-input::placeholder { color: var(--dn-dim); }
.dn-plus { width: 12px; height: 12px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }
.dn-cell-add { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--dn-dim); padding: 1px 4px; }
.dn-cell:hover .dn-cell-add { color: var(--dn-amber); }
.dn-add-session {
  display: flex; align-items: center; gap: 8px; width: 100%; height: 44px; padding: 0 14px;
  border: 0; border-top: 1px solid var(--dn-line); background: transparent; color: var(--dn-amber);
  font: 500 14px var(--dn-display); letter-spacing: .1em; text-transform: uppercase;
}
.dn-add-session:hover { background: rgba(255, 178, 26, .08); }

.dn-hint { margin: 14px 0 0; max-width: 110ch; color: var(--dn-dim); font-size: 12.5px; line-height: 1.6; }
.dn-hint b { color: var(--dn-text); }
.dn-empty { color: var(--dn-dim); font-size: 13.5px; }
.dn-link { border: 0; background: none; padding: 0; color: var(--dn-amber); font: inherit; text-decoration: underline; text-underline-offset: 3px; }
.dn-banner { margin: 0 0 16px; padding: 10px 14px; border-radius: 6px; background: var(--dn-face); border: 1px solid var(--dn-line); color: var(--dn-text); font-size: 13px; }

/* Now */
.nw { display: flex; gap: 16px; align-items: flex-start; }
.nw-next {
  flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 16px; padding: 20px 22px;
  background: rgba(255, 178, 26, .05); border: 1px solid rgba(255, 178, 26, .55); border-radius: 8px;
}
.nw-side { width: 380px; flex: none; display: flex; flex-direction: column; gap: 14px; }
.nw-card { display: flex; flex-direction: column; gap: 7px; padding: 16px; background: var(--dn-face); border: 1px solid var(--dn-line); border-radius: 8px; }
.nw-head { display: flex; align-items: flex-start; gap: 16px; }
.nw-head--small { gap: 12px; margin-bottom: 4px; }
.nw-head-text { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.nw-time { font: 600 52px/.9 var(--dn-display); color: var(--dn-amber); letter-spacing: .01em; font-variant-numeric: tabular-nums; }
.nw-time--small { font-size: 28px; }
.nw-title { margin: 0; font: 600 26px/1.1 var(--dn-display); letter-spacing: .02em; text-transform: uppercase; overflow-wrap: anywhere; }
.nw-card-title { margin: 0; font: 600 17px/1.15 var(--dn-display); letter-spacing: .04em; text-transform: uppercase; }
.nw-group { display: flex; flex-direction: column; gap: 7px; }
.nw-group-head { margin: 4px 0 0; font: 500 12.5px var(--dn-display); letter-spacing: .16em; text-transform: uppercase; color: var(--dn-amber); }
.nw-none, .nw-muted { color: var(--dn-dim); font-size: 13px; }
.nw-later-row { display: flex; align-items: center; gap: 12px; min-height: 38px; border-top: 1px solid var(--dn-line); font-size: 13px; }
.nw-later-time { width: 48px; flex: none; font: 600 17px var(--dn-display); color: var(--dn-amber); font-variant-numeric: tabular-nums; }
.nw-later-name { flex: 1; min-width: 0; font: 500 14px var(--dn-display); letter-spacing: .04em; text-transform: uppercase; }
.nw-count { flex: none; height: 20px; display: inline-flex; align-items: center; padding: 0 7px; border-radius: 3px; border: 1px solid rgba(255, 178, 26, .45); color: var(--dn-amber); font: 600 11.5px var(--dn-display); letter-spacing: .08em; text-transform: uppercase; }

/* Venue */
.vn { display: flex; gap: 16px; align-items: flex-start; }
.vn-list { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 14px 18px; background: var(--dn-face); border: 1px solid var(--dn-line); border-radius: 8px; }
.vn-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding-bottom: 12px; }
.vn-head b { font: 600 18px var(--dn-display); letter-spacing: .04em; text-transform: uppercase; }
.vn-count { height: 22px; display: inline-flex; align-items: center; padding: 0 8px; border-radius: 3px; border: 1px solid rgba(255, 178, 26, .45); color: var(--dn-amber); font: 600 12px var(--dn-display); letter-spacing: .08em; text-transform: uppercase; }
.vn-count.all { border-color: rgba(94, 214, 141, .45); color: var(--dn-green); }
.vn-contact { margin-left: auto; display: flex; align-items: center; gap: 8px; color: var(--dn-dim); font-size: 12px; }
.vn-contact input { height: 32px; width: 180px; padding: 0 10px; border: 1px solid var(--dn-line); border-radius: 6px; background: var(--dn-board); color: var(--dn-text); font-size: 13px; outline: 0; }
.vn-contact input:focus { border-color: var(--dn-amber); }
.vn-items { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 8px 0; }
.vn-row { display: flex; align-items: flex-start; gap: 12px; min-height: 46px; border-top: 1px solid var(--dn-line); font-size: 13px; }
.vn-row .pill { flex: 0 1 auto; }
.vn-time { width: 48px; flex: none; padding-top: 11px; font: 600 18px var(--dn-display); color: var(--dn-amber); font-variant-numeric: tabular-nums; }
.vn-time.dim { color: var(--dn-dim); }
.vn-sess { width: 200px; flex: none; padding-top: 14px; color: var(--dn-dim); font: 500 13px var(--dn-display); letter-spacing: .06em; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vn-side { width: 330px; flex: none; display: flex; flex-direction: column; gap: 10px; }
.vn-msg {
  margin: 0; padding: 14px; border-radius: 8px; background: var(--dn-face); border: 1px solid var(--dn-line); color: var(--dn-text);
  font: 13px/1.6 Inter, system-ui, sans-serif; white-space: pre-wrap; overflow-wrap: anywhere;
}

/* Packing */
.pk-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; padding: 12px 16px; margin-bottom: 14px; background: var(--dn-face); border: 1px solid var(--dn-line); border-radius: 8px; }
.pk-bar b { font: 600 18px var(--dn-display); letter-spacing: .04em; text-transform: uppercase; }
.pk-meter { flex: 1; min-width: 80px; max-width: 320px; height: 6px; border-radius: 3px; background: var(--dn-face2); overflow: hidden; }
.pk-meter div { height: 100%; background: var(--dn-green); transition: width .3s cubic-bezier(.2, .8, .2, 1); }
.pk-toggle { margin-left: auto; display: inline-flex; align-items: center; gap: 7px; font-size: 13px; color: var(--dn-dim); accent-color: var(--dn-amber); }
.pk-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; align-items: start; }
.pk-card { display: flex; flex-direction: column; padding: 12px 14px; background: var(--dn-face); border: 1px solid var(--dn-line); border-radius: 8px; }
.pk-card-head { display: flex; align-items: baseline; gap: 10px; padding-bottom: 8px; }
.pk-card-head .nw-muted { font: 600 17px var(--dn-display); color: var(--dn-amber); }
.pk-card-head b { font: 600 14px var(--dn-display); letter-spacing: .05em; text-transform: uppercase; }
.pk-item { display: flex; align-items: center; gap: 10px; min-height: 38px; border-top: 1px solid var(--dn-line); font-size: 13px; }
.pk-box { flex: none; width: 20px; height: 20px; padding: 0; border: 2px solid var(--dn-amber); border-radius: 4px; background: transparent; color: var(--dn-ink); display: grid; place-items: center; }
.pk-box svg { width: 12px; height: 12px; }
.pk-item.packed .pk-box { background: var(--dn-green); border-color: var(--dn-green); }
.pk-item.packed .pk-text { color: var(--dn-dim); text-decoration: line-through; }
.pk-text { flex: 1; min-width: 0; overflow-wrap: anywhere; white-space: pre-line; }
.pk-hide { flex: none; border: 0; background: none; padding: 3px 7px; border-radius: 4px; color: var(--dn-dim); font-size: 12px; opacity: 0; }
.pk-item:hover .pk-hide, .pk-hide:focus-visible { opacity: 1; }
.pk-hide:hover { background: var(--dn-hover); color: var(--dn-text); }
.pk-hidden { margin-top: 14px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; }
.pk-hidden-list { display: contents; }
.pk-restore { border: 1px dashed var(--dn-line2); background: none; border-radius: 4px; padding: 4px 10px; color: var(--dn-dim); font-size: 12px; }
.pk-restore:hover { color: var(--dn-text); border-color: var(--dn-dim); }

/* Dialog + menu */
.dn-scrim { position: fixed; inset: 0; z-index: 110; background: rgba(5, 6, 8, 0.7); display: grid; place-items: start center; padding: 90px 16px 16px; }
.dn-dialog { width: 480px; max-width: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 16px; padding: 22px; background: var(--dn-face); border: 1px solid var(--dn-line2); border-radius: 10px; box-shadow: 0 24px 60px rgba(0, 0, 0, .55); }
.dn-dialog-title { font: 600 19px var(--dn-display); letter-spacing: .04em; text-transform: uppercase; }
.dn-fields { display: flex; gap: 12px; flex-wrap: wrap; }
.dn-field { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--dn-dim); }
.dn-field--time { width: 130px; }
.dn-field--grow { flex: 1; min-width: 180px; }
.dn-field--hall { width: 150px; }
.dn-field input { height: 40px; box-sizing: border-box; padding: 0 12px; border: 1px solid var(--dn-line2); border-radius: 6px; background: var(--dn-board); color: var(--dn-text); font-size: 14px; outline: 0; color-scheme: dark; caret-color: var(--dn-amber); }
.dn-field--time input { font: 600 20px var(--dn-display); color: var(--dn-amber); }
.dn-field input:focus { border-color: var(--dn-amber); }
.dn-seg { display: flex; gap: 2px; padding: 3px; border: 1px solid var(--dn-line2); border-radius: 6px; background: var(--dn-board); }
.dn-seg button { flex: 1; height: 32px; border: 0; border-radius: 4px; background: transparent; color: var(--dn-dim); font: 500 13px var(--dn-display); letter-spacing: .08em; text-transform: uppercase; }
.dn-seg button.on { background: var(--dn-hover); color: var(--dn-text); }
.dn-place { margin: 0; padding: 10px 12px; border-radius: 6px; background: var(--dn-board); color: var(--dn-dim); font-size: 13px; }
.dn-dialog-actions { display: flex; justify-content: flex-end; gap: 8px; }
.dn-menu-scrim { position: fixed; inset: 0; z-index: 120; }
.dn-menu { position: fixed; width: 220px; display: flex; flex-direction: column; padding: 4px; background: var(--dn-face); border: 1px solid var(--dn-line2); border-radius: 8px; box-shadow: 0 18px 40px rgba(0, 0, 0, .55); }
.dn-menu button { height: 34px; padding: 0 10px; border: 0; border-radius: 5px; background: transparent; color: var(--dn-text); text-align: left; font-size: 13px; }
.dn-menu button:hover { background: var(--dn-hover); }
.dn-menu .danger { color: var(--dn-error); }
.dn-flash {
  position: fixed; left: 50%; top: 66px; transform: translateX(-50%); z-index: 130;
  padding: 9px 14px; border-radius: 6px; background: var(--dn-face2); border: 1px solid var(--dn-line2); color: var(--dn-text);
  box-shadow: 0 12px 30px rgba(0, 0, 0, .5); font-size: 13px; white-space: nowrap; max-width: calc(100vw - 32px); overflow: hidden; text-overflow: ellipsis;
}

@media (max-width: 900px) {
  .nw, .vn { flex-direction: column; align-items: stretch; }
  .nw-side, .vn-side { width: auto; }
}
@media (max-width: 640px) {
  .dn-top { padding: 8px 16px; }
  .dn-body { padding: 16px 16px 88px; }
  .dn-title { font-size: 24px; }
  .dn-crumb-title, .dn-sep { display: none; }
  .dn-clock { font-size: 20px; margin-left: 4px; padding-left: 10px; }
  .dn-tabs {
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 105; margin: 0; padding: 6px 8px calc(6px + env(safe-area-inset-bottom));
    border: 0; border-top: 1px solid var(--dn-line); border-radius: 0; background: var(--dn-board);
  }
  .dn-tab { flex: 1; height: 44px; font-size: 14px; }
  .dn-tab.on { background: var(--dn-face); }
  .dn-row { grid-template-columns: 64px 170px repeat(var(--cols), minmax(180px, 1fr)); }
  .dn-table { min-width: calc(64px + 170px + var(--cols) * 180px); }
  .dn-time { font-size: 21px; padding: 10px 8px; }
  .dn-sess-name { font-size: 15px; }
  .nw-next { padding: 16px; }
  .nw-time { font-size: 40px; }
  .nw-time--small { font-size: 26px; }
  .nw-title { font-size: 21px; }
  .vn-sess { display: none; }
  .vn-contact { margin-left: 0; }
}
@media (hover: none) {
  .dn-sess-more, .pk-hide { opacity: 1; }
  .dn-sess-name-row { padding-right: 30px; }
}
@media (prefers-reduced-motion: reduce) {
  .dn *, .dn *::before { transition: none !important; }
}
</style>
