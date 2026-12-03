// Expenses: shared rules for the website API and the Telegram bot.

export const CATEGORIES = ['food', 'needs', 'wants']
export const MAX_CENTS = 99_999_999 // RM 999,999.99
export const TIME_ZONE = 'Asia/Kuala_Lumpur'

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^\d{4}-\d{2}$/

// Today's date (YYYY-MM-DD) in Malaysia time
export function todayKL(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export const isDay = s => typeof s === 'string' && DAY_RE.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'))
export const isMonth = s => typeof s === 'string' && MONTH_RE.test(s)

// "12", "8.5", "RM15.50" → cents; anything else → null
export function parseAmount(raw) {
  const m = String(raw ?? '').trim().match(/^(?:rm\s*)?(\d{1,6}(?:\.\d{1,2})?)$/i)
  if (!m) return null
  const cents = Math.round(parseFloat(m[1]) * 100)
  return cents > 0 && cents <= MAX_CENTS ? cents : null
}

export const formatRM = cents => 'RM' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// "20271128" → "2027-11-28" if it is a real date, else null
export function parseCompactDay(raw) {
  const m = String(raw ?? '').trim().match(/^(\d{4})(\d{2})(\d{2})$/)
  if (!m) return null
  const day = `${m[1]}-${m[2]}-${m[3]}`
  const d = new Date(day + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day ? day : null
}

// Telegram message format: [yyyymmdd_]category_amount_details
// The date is optional (default: the day Telegram received it); details are optional and may contain "_"
export function parseExpenseMessage(text, today = todayKL()) {
  let parts = String(text ?? '').trim().split('_')
  let day = today
  if (/^\s*\d{8}\s*$/.test(parts[0])) {
    day = parseCompactDay(parts[0])
    if (!day) return { error: `日期「${parts[0].trim()}」不对，请用 yyyymmdd，例如 20271128` }
    parts = parts.slice(1)
  }
  if (parts.length < 2 || !parts[0].trim() || !parts[1].trim())
    return { error: '格式不对，请用：种类_价钱_details，例如 food_12_mamak' }
  const [rawCategory, rawAmount, ...rest] = parts
  const category = rawCategory.trim().toLowerCase()
  if (!CATEGORIES.includes(category) && category !== 'work')
    return { error: `种类「${rawCategory.trim()}」不对，只能是 food / needs / wants，收入用 work` }
  const cents = parseAmount(rawAmount)
  if (cents === null)
    return { error: `价钱「${rawAmount.trim()}」看不懂，例如 12 或 8.50` }
  // Spending has already happened; work can be booked ahead (up to a year)
  if (day > today) {
    if (category !== 'work') return { error: `${day} 还没到，开销不能记未来的日子（做工可以）` }
    if (day > latestWorkDay(today)) return { error: `${day} 太远了，做工最多只能记一年后` }
  }
  const details = rest.join('_').trim().slice(0, 200)
  return { kind: category === 'work' ? 'work' : 'expense', day, category, cents, details }
}

// Quick format for the bot's buttons: "[yyyymmdd ]amount[ details]", e.g. "12 mamak", "20261202 105 vb".
// Returns null when the text isn't in this shape (so the normal format's error is shown instead).
export function parseQuickMessage(text, today = todayKL()) {
  const m = String(text ?? '').trim().match(/^(?:(\d{8})\s+)?(?:rm\s*)?(\d{1,6}(?:\.\d{1,2})?)(?:\s+([\s\S]+))?$/i)
  if (!m) return null
  let day = today
  if (m[1]) {
    day = parseCompactDay(m[1])
    if (!day) return { error: `日期「${m[1]}」不对，请用 yyyymmdd，例如 20271128` }
    if (day > latestWorkDay(today)) return { error: `${day} 太远了，做工最多只能记一年后` }
  }
  const cents = parseAmount(m[2])
  if (cents === null) return { error: `价钱「${m[2]}」看不懂，例如 12 或 8.50` }
  return { day, cents, details: (m[3] || '').trim().slice(0, 200), future: day > today }
}

// The furthest day a job can be booked for: one year from today
export function latestWorkDay(today = todayKL()) {
  const d = new Date(today + 'T00:00:00Z')
  d.setUTCFullYear(d.getUTCFullYear() + 1)
  return d.toISOString().slice(0, 10)
}

// "2026-11-26" → "20261126" (the first line of every bot reply)
export const compactDay = day => day.replaceAll('-', '')

export const INCOME_STATUSES = ['owed', 'paid']

// Website input for a job → clean row fields, or a message saying what is wrong
export function cleanIncome(body, { requireDay = true } = {}) {
  const cents = Number.isInteger(body?.amount_cents) ? body.amount_cents : parseAmount(body?.amount)
  if (!(cents > 0 && cents <= MAX_CENTS)) return 'Enter an amount above RM 0.'
  const status = String(body?.status ?? 'owed').toLowerCase()
  if (!INCOME_STATUSES.includes(status)) return 'Pick Owed or Paid.'
  const details = String(body?.details ?? '').trim().slice(0, 200)
  const out = { amount_cents: cents, details, status }
  if (requireDay) {
    if (!isDay(body?.day)) return 'Pick a day.'
    if (body.day > latestWorkDay()) return 'Jobs can be added up to a year ahead.'
    out.day = body.day
  }
  return out
}

// Website input → clean row fields, or a message saying what is wrong
export function cleanExpense(body, { requireDay = true } = {}) {
  const category = String(body?.category ?? '').toLowerCase()
  if (!CATEGORIES.includes(category)) return 'Pick Food, Needs or Wants.'
  const cents = Number.isInteger(body?.amount_cents) ? body.amount_cents : parseAmount(body?.amount)
  if (!(cents > 0 && cents <= MAX_CENTS)) return 'Enter an amount above RM 0.'
  const details = String(body?.details ?? '').trim().slice(0, 200)
  const out = { category, amount_cents: cents, details }
  if (requireDay) {
    if (!isDay(body?.day)) return 'Pick a day.'
    if (body.day > todayKL()) return 'You can’t record a day that hasn’t happened yet.'
    out.day = body.day
  }
  return out
}
