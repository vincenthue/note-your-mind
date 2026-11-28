import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { Resend } from 'resend';
import * as db from './db.js';
import { CATEGORIES, todayKL, isDay, isMonth, formatRM, parseExpenseMessage, cleanExpense } from './expenses.js';

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

const app  = express();

app.use(cors({
  origin: [
    'https://noteyourmind.com',
    'https://www.noteyourmind.com',
    'https://note-your-mind-vincenthue1.vercel.app',
    'http://localhost:5173',
    'http://localhost:5174',
  ],
}));

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'note-your-mind-api', database: db.configured }));

// Make sure tables exist before the first query (once per server / serverless instance)
app.use(async (req, res, next) => {
  try { await db.ready(); next(); } catch (e) {
    if (e.notConfigured)
      return res.status(503).json({ success: false, message: 'The database is not set up yet. Please try again later.' });
    next(e);
  }
});
app.use(express.json({ limit: '2mb' }));

// ── Email ─────────────────────────────────────────
async function sendOTPEmail(toEmail, code) {
  if (!resend) {
    console.log(`📨 [dev] RESEND_API_KEY not set — OTP for ${toEmail}: ${code}`);
    return;
  }
  await resend.emails.send({
    from: 'Note Your Mind <noreply@noteyourmind.com>',
    to: toEmail,
    subject: 'Your Note Your Mind verification code',
    html: `
      <div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:32px;background:#0E0F12;border-radius:12px;color:#E6E7EA;">
        <h2 style="color:#E6E7EA;margin:0 0 8px;font-weight:600;">Note Your Mind</h2>
        <p style="color:#9A9CA5;margin:0 0 24px;">Your verification code is:</p>
        <div style="background:#16171C;border:1px solid #2A2C33;border-radius:10px;padding:24px;text-align:center;margin-bottom:24px;">
          <span style="font-size:34px;font-weight:700;letter-spacing:10px;color:#8B93FF;">${code}</span>
        </div>
        <p style="color:#6B6E78;font-size:13px;margin:0;">This code expires in 10 minutes. Do not share it with anyone.</p>
      </div>`,
  });
}

// ── Password hashing (scrypt, with legacy HMAC fallback) ──
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
function legacyHash(password) {
  return crypto.createHmac('sha256', 'mynotes_salt_2026').update(password).digest('hex');
}
function safeEqual(a, b) {
  const ba = Buffer.from(a), bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
function verifyPassword(password, stored) {
  if (stored.startsWith('scrypt$')) {
    const [, salt, hash] = stored.split('$');
    return safeEqual(crypto.scryptSync(password, salt, 64).toString('hex'), hash);
  }
  return safeEqual(legacyHash(password), stored);
}
function generateOTP() {
  return String(crypto.randomInt(100000, 1000000));
}

// ── Sessions ──────────────────────────────────────
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000; // 30 days
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    [sha256(token), userId, Date.now() + SESSION_TTL]);
  return token;
}

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ success: false, message: 'Please sign in.' });
    const session = await db.get('SELECT * FROM sessions WHERE token_hash = ?', [sha256(token)]);
    if (!session || session.expires_at < Date.now())
      return res.status(401).json({ success: false, message: 'Session expired. Please sign in again.' });
    req.userId = session.user_id;
    req.tokenHash = session.token_hash;
    next();
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
}

const wrap = fn => (req, res) => fn(req, res).catch(e => {
  console.error(e);
  res.status(500).json({ success: false, message: 'Server error.' });
});

const STATUSES = ['todo', 'doing', 'done'];


// ── Availability checks ───────────────────────────
app.post('/api/auth/check/username', wrap(async (req, res) => {
  const { username } = req.body;
  if (!username) return res.status(400).json({ success: false, message: 'Username required.' });
  const exists = await db.get('SELECT id FROM users WHERE username = ?', [username]);
  if (exists) return res.status(409).json({ success: false, message: 'Username already taken.' });
  res.json({ success: true });
}));

app.post('/api/auth/check/email', wrap(async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ success: false, message: 'Email required.' });
  const exists = await db.get('SELECT id FROM users WHERE email = ?', [email]);
  if (exists) return res.status(409).json({ success: false, message: 'Email already registered.' });
  res.json({ success: true });
}));

// ── Auth ──────────────────────────────────────────
app.post('/api/auth/signup/email', wrap(async (req, res) => {
  const { email, username, password, confirmPassword } = req.body;
  if (!email || !username || !password || !confirmPassword)
    return res.status(400).json({ success: false, message: 'All fields are required.' });
  if (password !== confirmPassword)
    return res.status(400).json({ success: false, message: 'Passwords do not match.' });
  if (password.length < 6)
    return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return res.status(400).json({ success: false, message: 'Invalid email address.' });
  if (await db.get('SELECT id FROM users WHERE username = ?', [username]))
    return res.status(409).json({ success: false, message: 'Username already taken.' });
  if (await db.get('SELECT id FROM users WHERE email = ?', [email]))
    return res.status(409).json({ success: false, message: 'Email already registered.' });
  const r = await db.run('INSERT INTO users (username, password, email) VALUES (?, ?, ?)',
    [username, hashPassword(password), email]);
  const user = await db.get('SELECT id, username, email FROM users WHERE id = ?', [r.lastInsertRowid]);
  const token = await createSession(user.id);
  res.status(201).json({ success: true, data: { ...user, token } });
}));

app.post('/api/auth/signin', wrap(async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ success: false, message: 'Username and password are required.' });
  const user = await db.get('SELECT * FROM users WHERE username = ? OR email = ?', [username, username]);
  if (!user || !verifyPassword(password, user.password))
    return res.status(401).json({ success: false, message: 'Invalid username or password.' });
  if (!user.password.startsWith('scrypt$'))
    await db.run('UPDATE users SET password = ? WHERE id = ?', [hashPassword(password), user.id]);
  const token = await createSession(user.id);
  res.json({ success: true, data: { id: user.id, username: user.username, email: user.email, token } });
}));

app.get('/api/auth/me', requireAuth, wrap(async (req, res) => {
  const user = await db.get('SELECT id, username, email FROM users WHERE id = ?', [req.userId]);
  if (!user) return res.status(401).json({ success: false, message: 'Account not found.' });
  res.json({ success: true, data: user });
}));

app.post('/api/auth/signout', requireAuth, wrap(async (req, res) => {
  await db.run('DELETE FROM sessions WHERE token_hash = ?', [req.tokenHash]);
  res.json({ success: true });
}));

app.post('/api/auth/forgot-password/send', wrap(async (req, res) => {
  const { target } = req.body;
  if (!target) return res.status(400).json({ success: false, message: 'Email is required.' });
  const user = await db.get('SELECT id FROM users WHERE email = ?', [target]);
  if (!user) return res.status(404).json({ success: false, message: 'No account found with this email.' });
  const code    = generateOTP();
  const expires = Date.now() + 10 * 60 * 1000;
  await db.run('UPDATE otps SET used = 1 WHERE target = ?', [target]);
  await db.run('INSERT INTO otps (target, code, expires_at) VALUES (?, ?, ?)', [target, code, expires]);
  try {
    await sendOTPEmail(target, code);
  } catch (err) {
    console.error('Email error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to send email.' });
  }
  res.json({ success: true, message: 'Verification code sent to your email.' });
}));

app.post('/api/auth/forgot-password/verify', wrap(async (req, res) => {
  const { target, code, newPassword, confirmPassword } = req.body;
  if (!target || !code || !newPassword || !confirmPassword)
    return res.status(400).json({ success: false, message: 'All fields are required.' });
  if (newPassword !== confirmPassword)
    return res.status(400).json({ success: false, message: 'Passwords do not match.' });
  if (newPassword.length < 6)
    return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
  const otp = await db.get('SELECT * FROM otps WHERE target = ? AND used = 0 ORDER BY id DESC LIMIT 1', [target]);
  if (!otp || Date.now() > otp.expires_at)
    return res.status(400).json({ success: false, message: 'Code expired or not found. Request a new one.' });
  if (otp.code !== String(code).trim()) {
    const attempts = otp.attempts + 1;
    await db.run('UPDATE otps SET attempts = ?, used = ? WHERE id = ?', [attempts, attempts >= 5 ? 1 : 0, otp.id]);
    return res.status(400).json({ success: false, message: attempts >= 5 ? 'Too many attempts. Request a new code.' : 'Incorrect code.' });
  }
  const user = await db.get('SELECT id FROM users WHERE email = ?', [target]);
  await db.run('UPDATE users SET password = ? WHERE email = ?', [hashPassword(newPassword), target]);
  await db.run('UPDATE otps SET used = 1 WHERE id = ?', [otp.id]);
  if (user) await db.run('DELETE FROM sessions WHERE user_id = ?', [user.id]);
  res.json({ success: true, message: 'Password reset successfully.' });
}));

// ── Notes (all scoped to the signed-in user) ─────
app.use('/api/notes', requireAuth);

const getOwnNote = (id, userId) =>
  db.get('SELECT * FROM notes WHERE id = ? AND user_id = ?', [id, userId]);

app.get('/api/notes', wrap(async (req, res) => {
  const { q, tag } = req.query;
  let sql = 'SELECT * FROM notes WHERE deleted_at IS NULL AND user_id = ?';
  const params = [req.userId];
  if (q)   { sql += ' AND (title LIKE ? OR content LIKE ?)'; params.push(`%${q}%`, `%${q}%`); }
  if (tag) { sql += " AND (',' || tags || ',' LIKE ?)"; params.push(`%,${tag},%`); }
  sql += ' ORDER BY updated_at DESC';
  res.json({ success: true, data: await db.all(sql, params) });
}));

app.get('/api/notes/trash', wrap(async (req, res) => {
  res.json({ success: true, data: await db.all(
    'SELECT * FROM notes WHERE deleted_at IS NOT NULL AND user_id = ? ORDER BY deleted_at DESC', [req.userId]) });
}));

app.get('/api/notes/tags', wrap(async (req, res) => {
  const rows = await db.all("SELECT tags FROM notes WHERE deleted_at IS NULL AND user_id = ? AND tags != ''", [req.userId]);
  const tagSet = new Set();
  rows.forEach(r => r.tags.split(',').map(t => t.trim()).filter(Boolean).forEach(t => tagSet.add(t)));
  res.json({ success: true, data: [...tagSet].sort() });
}));

app.get('/api/notes/:id', wrap(async (req, res) => {
  const note = await getOwnNote(req.params.id, req.userId);
  if (!note) return res.status(404).json({ success: false, message: 'Note not found' });
  res.json({ success: true, data: note });
}));

app.post('/api/notes', wrap(async (req, res) => {
  const { title, content, tags } = req.body;
  const status = STATUSES.includes(req.body.status) ? req.body.status : 'todo';
  if (!title || !String(title).trim()) return res.status(400).json({ success: false, message: 'Title is required' });
  const top = await db.get(
    'SELECT MIN(position) p FROM notes WHERE user_id = ? AND status = ? AND deleted_at IS NULL', [req.userId, status]);
  const position = typeof req.body.position === 'number' ? req.body.position : (top?.p ?? 1) - 1;
  const r = await db.run(
    'INSERT INTO notes (user_id, title, content, tags, status, position) VALUES (?, ?, ?, ?, ?, ?)',
    [req.userId, String(title).trim(), content || '', tags || '', status, position]);
  res.status(201).json({ success: true, data: await getOwnNote(r.lastInsertRowid, req.userId) });
}));

app.put('/api/notes/:id', wrap(async (req, res) => {
  const note = await getOwnNote(req.params.id, req.userId);
  if (!note || note.deleted_at) return res.status(404).json({ success: false, message: 'Note not found' });
  const title   = req.body.title !== undefined ? String(req.body.title).trim() : note.title;
  if (!title) return res.status(400).json({ success: false, message: 'Title is required' });
  const content = req.body.content !== undefined ? req.body.content : note.content;
  const tags    = req.body.tags    !== undefined ? req.body.tags    : note.tags;
  const status  = STATUSES.includes(req.body.status) ? req.body.status : note.status;
  await db.run(
    'UPDATE notes SET title=?, content=?, tags=?, status=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?',
    [title, content, tags, status, note.id, req.userId]);
  res.json({ success: true, data: await getOwnNote(note.id, req.userId) });
}));

// Move a card on the board (status + order). Doesn't bump updated_at.
app.patch('/api/notes/:id/move', wrap(async (req, res) => {
  const { status, position } = req.body;
  if (!STATUSES.includes(status) || typeof position !== 'number')
    return res.status(400).json({ success: false, message: 'Invalid status or position' });
  const r = await db.run('UPDATE notes SET status=?, position=? WHERE id=? AND user_id=? AND deleted_at IS NULL',
    [status, position, req.params.id, req.userId]);
  if (r.changes === 0) return res.status(404).json({ success: false, message: 'Note not found' });
  res.json({ success: true, data: await getOwnNote(req.params.id, req.userId) });
}));

app.delete('/api/notes/:id', wrap(async (req, res) => {
  const r = await db.run('UPDATE notes SET deleted_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND deleted_at IS NULL',
    [req.params.id, req.userId]);
  if (r.changes === 0) return res.status(404).json({ success: false, message: 'Note not found' });
  res.json({ success: true, message: 'Note moved to trash' });
}));

app.put('/api/notes/:id/restore', wrap(async (req, res) => {
  const r = await db.run('UPDATE notes SET deleted_at=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?',
    [req.params.id, req.userId]);
  if (r.changes === 0) return res.status(404).json({ success: false, message: 'Note not found' });
  res.json({ success: true, data: await getOwnNote(req.params.id, req.userId) });
}));

app.delete('/api/notes/:id/permanent', wrap(async (req, res) => {
  const r = await db.run('DELETE FROM notes WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
  if (r.changes === 0) return res.status(404).json({ success: false, message: 'Note not found' });
  res.json({ success: true, message: 'Note permanently deleted' });
}));

// ── Day notes (one-day timetable) ─────────────────
app.use('/api/daynotes', requireAuth);

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_RE  = /^\d{4}-\d{2}-\d{2}$/;
const ENTRY_STATUSES = ['waiting', 'done'];
const SESSION_FORMATS = ['', 'combined', 'split'];

// Accepts the client's note and returns a clean copy, or a string describing what is wrong.
function cleanDayNote(body) {
  const title = String(body?.title ?? '').trim().slice(0, 200) || 'Untitled day';
  const day = String(body?.day ?? '');
  if (!DAY_RE.test(day)) return 'Pick a date.';
  const d = body?.data;
  if (!d || typeof d !== 'object') return 'Invalid note.';
  if (!Array.isArray(d.columns) || !d.columns.length || d.columns.length > 20) return 'A note needs 1 to 20 columns.';
  const columns = d.columns.map(c => ({ id: String(c?.id ?? '').slice(0, 40), name: String(c?.name ?? '').trim().slice(0, 60) }));
  if (columns.some(c => !c.id || !c.name)) return 'Every column needs a name.';
  const colIds = new Set(columns.map(c => c.id));
  if (!Array.isArray(d.sessions) || d.sessions.length > 100) return 'A note can have up to 100 sessions.';
  let count = 0;
  const sessions = [];
  for (const s of d.sessions) {
    const id = String(s?.id ?? '').slice(0, 40);
    if (!id || !TIME_RE.test(s?.time)) return 'Every session needs a time.';
    const cells = {};
    for (const [colId, list] of Object.entries(s.cells || {})) {
      if (!colIds.has(colId) || !Array.isArray(list)) continue;
      const entries = list
        .map(e => ({
          id: String(e?.id ?? '').slice(0, 40),
          text: String(e?.text ?? '').trim().slice(0, 500),
          status: ENTRY_STATUSES.includes(e?.status) ? e.status : 'waiting',
          ...(e?.packed === true && { packed: true }),
          ...(e?.noPack === true && { noPack: true }),
        }))
        .filter(e => e.id && e.text);
      if (!entries.length) continue;
      count += entries.length;
      cells[colId] = entries;
    }
    sessions.push({
      id,
      time: s.time,
      name: String(s.name ?? '').trim().slice(0, 200),
      format: SESSION_FORMATS.includes(s.format) ? s.format : '',
      hall: String(s.hall ?? '').trim().slice(0, 60),
      cells,
    });
  }
  if (count > 2000) return 'Too many entries in one note.';
  sessions.sort((a, b) => a.time.localeCompare(b.time));
  const venueContact = String(d.venueContact ?? '').trim().slice(0, 80);
  return { title, day, data: JSON.stringify({ columns, sessions, venueContact }) };
}

const toDayNote = row => row && { ...row, data: JSON.parse(row.data) };
const getOwnDayNote = async (id, userId) =>
  toDayNote(await db.get('SELECT * FROM day_notes WHERE id = ? AND user_id = ?', [id, userId]));

app.get('/api/daynotes', wrap(async (req, res) => {
  const rows = await db.all('SELECT * FROM day_notes WHERE user_id = ? ORDER BY day DESC, updated_at DESC', [req.userId]);
  res.json({ success: true, data: rows.map(toDayNote) });
}));

app.get('/api/daynotes/:id', wrap(async (req, res) => {
  const note = await getOwnDayNote(req.params.id, req.userId);
  if (!note) return res.status(404).json({ success: false, message: 'Note not found' });
  res.json({ success: true, data: note });
}));

app.post('/api/daynotes', wrap(async (req, res) => {
  const clean = cleanDayNote(req.body);
  if (typeof clean === 'string') return res.status(400).json({ success: false, message: clean });
  const r = await db.run('INSERT INTO day_notes (user_id, title, day, data) VALUES (?, ?, ?, ?)',
    [req.userId, clean.title, clean.day, clean.data]);
  res.status(201).json({ success: true, data: await getOwnDayNote(r.lastInsertRowid, req.userId) });
}));

app.put('/api/daynotes/:id', wrap(async (req, res) => {
  const clean = cleanDayNote(req.body);
  if (typeof clean === 'string') return res.status(400).json({ success: false, message: clean });
  const r = await db.run(
    'UPDATE day_notes SET title=?, day=?, data=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?',
    [clean.title, clean.day, clean.data, req.params.id, req.userId]);
  if (r.changes === 0) return res.status(404).json({ success: false, message: 'Note not found' });
  res.json({ success: true, data: await getOwnDayNote(req.params.id, req.userId) });
}));

app.delete('/api/daynotes/:id', wrap(async (req, res) => {
  const r = await db.run('DELETE FROM day_notes WHERE id = ? AND user_id = ?', [req.params.id, req.userId]);
  if (r.changes === 0) return res.status(404).json({ success: false, message: 'Note not found' });
  res.json({ success: true });
}));

// ── Expenses ──────────────────────────────────────
app.use('/api/expenses', requireAuth);

const EXPENSE_COLS = 'id, day, amount_cents, category, details, source, seen, created_at';
const getOwnExpense = (id, userId) =>
  db.get(`SELECT ${EXPENSE_COLS} FROM expenses WHERE id = ? AND user_id = ? AND deleted_at IS NULL`, [id, userId]);
const telegramOwnerId = () => Number(process.env.TELEGRAM_OWNER_USER_ID) || null;

app.get('/api/expenses', wrap(async (req, res) => {
  const month = String(req.query.month || todayKL().slice(0, 7));
  if (!isMonth(month)) return res.status(400).json({ success: false, message: 'Pick a month.' });
  const rows = await db.all(
    `SELECT ${EXPENSE_COLS} FROM expenses WHERE user_id = ? AND deleted_at IS NULL AND day LIKE ? ORDER BY day, created_at DESC, id DESC`,
    [req.userId, `${month}-%`]);
  res.json({ success: true, data: rows, today: todayKL(), telegram: telegramOwnerId() === req.userId });
}));

app.post('/api/expenses', wrap(async (req, res) => {
  const clean = cleanExpense(req.body);
  if (typeof clean === 'string') return res.status(400).json({ success: false, message: clean });
  const r = await db.run(
    'INSERT INTO expenses (user_id, day, amount_cents, category, details, source) VALUES (?, ?, ?, ?, ?, ?)',
    [req.userId, clean.day, clean.amount_cents, clean.category, clean.details, 'web']);
  res.status(201).json({ success: true, data: await getOwnExpense(r.lastInsertRowid, req.userId) });
}));

app.post('/api/expenses/seen', wrap(async (req, res) => {
  if (!isDay(req.body?.day)) return res.status(400).json({ success: false, message: 'Pick a day.' });
  await db.run('UPDATE expenses SET seen = 1 WHERE user_id = ? AND day = ? AND seen = 0', [req.userId, req.body.day]);
  res.json({ success: true });
}));

app.put('/api/expenses/:id', wrap(async (req, res) => {
  const clean = cleanExpense(req.body, { requireDay: false });
  if (typeof clean === 'string') return res.status(400).json({ success: false, message: clean });
  const r = await db.run(
    'UPDATE expenses SET category = ?, amount_cents = ?, details = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [clean.category, clean.amount_cents, clean.details, req.params.id, req.userId]);
  if (r.changes === 0) return res.status(404).json({ success: false, message: 'Expense not found' });
  res.json({ success: true, data: await getOwnExpense(req.params.id, req.userId) });
}));

app.delete('/api/expenses/:id', wrap(async (req, res) => {
  const r = await db.run('UPDATE expenses SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [req.params.id, req.userId]);
  if (r.changes === 0) return res.status(404).json({ success: false, message: 'Expense not found' });
  res.json({ success: true });
}));

app.put('/api/expenses/:id/restore', wrap(async (req, res) => {
  const r = await db.run('UPDATE expenses SET deleted_at = NULL WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL',
    [req.params.id, req.userId]);
  if (r.changes === 0) return res.status(404).json({ success: false, message: 'Expense not found' });
  res.json({ success: true, data: await getOwnExpense(req.params.id, req.userId) });
}));

// ── Telegram bot (owner only) ─────────────────────
// Telegram calls this for every message sent to the bot. Two checks: the secret token set with
// setWebhook, and the owner's chat id. Everything finishes before the 200, because a serverless
// function may be frozen as soon as it responds.
async function sendTelegram(chatId, text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_notification: true }),
    });
  } catch (e) { console.error('Telegram sendMessage failed:', e.message); }
}

async function telegramSummary(ownerId, day) {
  const month = day.slice(0, 7);
  const rows = await db.all(
    `SELECT category, SUM(amount_cents) AS total FROM expenses
      WHERE user_id = ? AND deleted_at IS NULL AND ${day.length === 10 ? 'day = ?' : 'day LIKE ?'}
      GROUP BY category`,
    [ownerId, day.length === 10 ? day : `${month}-%`]);
  const byCat = Object.fromEntries(rows.map(r => [r.category, Number(r.total)]));
  const grand = rows.reduce((s, r) => s + Number(r.total), 0);
  return { grand, lines: CATEGORIES.filter(c => byCat[c]).map(c => `${c}: ${formatRM(byCat[c])}`) };
}

const HELP_TEXT = '格式：种类_价钱_details\n例如：food_12_mamak\n种类：food / needs / wants\n\n记别的日子：前面加 yyyymmdd_\n例如：20271128_food_12_mamak\n\n/today 今天\n/month 本月\n/undo 删掉最后一笔';

app.post('/api/telegram/webhook', wrap(async (req, res) => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const ownerId = telegramOwnerId();
  if (!secret || !ownerId || !process.env.TELEGRAM_ALLOWED_CHAT_ID)
    return res.status(503).json({ success: false, message: 'Telegram bot is not set up.' });
  if (!safeEqual(String(req.get('X-Telegram-Bot-Api-Secret-Token') || ''), secret)) return res.sendStatus(401);

  const update = req.body || {};
  const msg = update.message;
  // Ignore anything that is not a text message from the owner's chat (still 200, or Telegram retries)
  if (!msg?.text || String(msg.chat?.id) !== String(process.env.TELEGRAM_ALLOWED_CHAT_ID)) return res.sendStatus(200);

  const chatId = msg.chat.id;
  const text = msg.text.trim();
  const command = text.startsWith('/') ? text.split(/[\s@]/)[0].toLowerCase() : null;
  const today = todayKL(new Date(msg.date ? msg.date * 1000 : Date.now()));

  if (command === '/start' || command === '/help') {
    await sendTelegram(chatId, HELP_TEXT);
  } else if (command === '/today' || command === '/month') {
    const isToday = command === '/today';
    const { grand, lines } = await telegramSummary(ownerId, isToday ? today : today.slice(0, 7));
    await sendTelegram(chatId, grand
      ? `${isToday ? '今天' : '本月'}共 ${formatRM(grand)}\n${lines.join('\n')}`
      : `${isToday ? '今天' : '本月'}还没有开销记录`);
  } else if (command === '/undo') {
    const last = await db.get(
      `SELECT id, category, details, amount_cents FROM expenses
        WHERE user_id = ? AND source = 'telegram' AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1`, [ownerId]);
    if (!last) {
      await sendTelegram(chatId, '没有可以删除的记录');
    } else {
      await db.run('UPDATE expenses SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [last.id]);
      await sendTelegram(chatId, `已删除：${last.category} · ${last.details || '未命名'} · ${formatRM(last.amount_cents)}`);
    }
  } else if (command) {
    await sendTelegram(chatId, `看不懂这个指令。\n\n${HELP_TEXT}`);
  } else {
    const parsed = parseExpenseMessage(text, today);
    if (parsed.error) {
      await sendTelegram(chatId, parsed.error);
    } else {
      // A resent update (same update_id) is ignored, so one message is never stored twice
      const r = await db.run(
        `INSERT OR IGNORE INTO expenses (user_id, day, amount_cents, category, details, source, raw_text, tg_update_id, seen)
         VALUES (?, ?, ?, ?, ?, 'telegram', ?, ?, 0)`,
        [ownerId, parsed.day, parsed.cents, parsed.category, parsed.details, text.slice(0, 300), update.update_id ?? null]);
      if (r.changes) {
        const month = parsed.day.slice(0, 7);
        const { grand } = await telegramSummary(ownerId, month);
        const onDay = parsed.day === today ? '' : `（${parsed.day}）`;
        const monthLine = month === today.slice(0, 7) ? '本月共' : `${month} 共`;
        await sendTelegram(chatId, `已记录${onDay}：${parsed.category} · ${parsed.details || '未命名'} · ${formatRM(parsed.cents)}\n${monthLine} ${formatRM(grand)}`);
      }
    }
  }
  res.sendStatus(200);
}));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ success: false, message: 'Server error.' });
});

export default app;
