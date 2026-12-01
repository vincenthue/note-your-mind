// Expenses: shared helpers for the Expenses page

export const CATEGORIES = [
  { id: 'food', label: 'Food' },
  { id: 'needs', label: 'Needs' },
  { id: 'wants', label: 'Wants' },
]

// Days at or above this total are marked as heavy on the calendar
export const HEAVY_CENTS = 10000

export const TIME_ZONE = 'Asia/Kuala_Lumpur'

// Today (YYYY-MM-DD) in Malaysia time, used until the server says otherwise
export function todayKL(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

// 1234.5 ringgit in cents → "1,234.50"
export const money = cents => (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// "12", "8.5", "RM 15.50" → cents; anything else → null
export function parseAmount(raw) {
  const m = String(raw ?? '').trim().match(/^(?:rm\s*)?(\d{1,6}(?:\.\d{1,2})?)$/i)
  if (!m) return null
  const cents = Math.round(parseFloat(m[1]) * 100)
  return cents > 0 ? cents : null
}

export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

// Monday-first column (0-6) of the month's first day
export function firstWeekday(month) {
  const [y, m] = month.split('-').map(Number)
  return (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7
}

export const dayKey = (month, d) => `${month}-${String(d).padStart(2, '0')}`

export function monthName(month, short = false) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: short ? 'short' : 'long', year: 'numeric', timeZone: 'UTC' })
}

export function dayTitle(day) {
  return new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}

// SQLite CURRENT_TIMESTAMP is UTC without a zone → "19:05" in Malaysia time
export function entryTime(createdAt) {
  if (!createdAt) return ''
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(createdAt) ? createdAt : createdAt.replace(' ', 'T') + 'Z')
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TIME_ZONE })
}

// "2026-11-23" → "23 Nov"
export function shortDay(day) {
  return new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

// Whole days from one YYYY-MM-DD to another
export const daysBetween = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 864e5)

// Owed jobs older than this many days are flagged in the owed list
export const OWED_OLD_DAYS = 7
