import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { Resend } from 'resend';
import * as db from './db.js';
import { CATEGORIES, todayKL, isDay, isMonth, formatRM, parseExpenseMessage, cleanExpense, cleanIncome, compactDay } from './expenses.js';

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
    // In production there is no one reading the log, so don't pretend the code was sent
    if (process.env.VERCEL) throw new Error('RESEND_API_KEY is not set');
    console.log(`📨 [dev] RESEND_API_KEY not set — OTP for ${toEmail}: ${code}`);
    return;
  }
  // Resend returns { error } instead of throwing (bad key, unverified domain, limits…)
  const { error } = await resend.emails.send({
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
  if (error) throw new Error(`Resend ${error.name || 'error'}: ${error.message}`);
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

// ── Income from work ──────────────────────────────
app.use('/api/income', requireAuth);

const INCOME_COLS = 'id, day, amount_cents, details, status, paid_day, source, seen, created_at';
const getOwnIncome = (id, userId) =>
  db.get(`SELECT ${INCOME_COLS} FROM income WHERE id = ? AND user_id = ? AND deleted_at IS NULL`, [id, userId]);

app.get('/api/income', wrap(async (req, res) => {
  const month = String(req.query.month || todayKL().slice(0, 7));
  if (!isMonth(month)) return res.status(400).json({ success: false, message: 'Pick a month.' });
  const rows = await db.all(
    `SELECT ${INCOME_COLS} FROM income WHERE user_id = ? AND deleted_at IS NULL AND day LIKE ? ORDER BY day, created_at DESC, id DESC`,
    [req.userId, `${month}-%`]);
  res.json({ success: true, data: rows, today: todayKL() });
}));

// Every job still waiting for money, from any month, oldest first
app.get('/api/income/owed', wrap(async (req, res) => {
  const rows = await db.all(
    `SELECT ${INCOME_COLS} FROM income WHERE user_id = ? AND deleted_at IS NULL AND status = 'owed' ORDER BY day, id`, [req.userId]);
  res.json({ success: true, data: rows, today: todayKL() });
}));

app.post('/api/income', wrap(async (req, res) => {
  const clean = cleanIncome(req.body);
  if (typeof clean === 'string') return res.status(400).json({ success: false, message: clean });
  const r = await db.run(
    'INSERT INTO income (user_id, day, amount_cents, details, status, paid_day, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [req.userId, clean.day, clean.amount_cents, clean.details, clean.status, clean.status === 'paid' ? todayKL() : null, 'web']);
  res.status(201).json({ success: true, data: await getOwnIncome(r.lastInsertRowid, req.userId) });
}));

app.post('/api/income/seen', wrap(async (req, res) => {
  if (!isDay(req.body?.day)) return res.status(400).json({ success: false, message: 'Pick a day.' });
  await db.run('UPDATE income SET seen = 1 WHERE user_id = ? AND day = ? AND seen = 0', [req.userId, req.body.day]);
  res.json({ success: true });
}));

app.put('/api/income/:id', wrap(async (req, res) => {
  const clean = cleanIncome(req.body, { requireDay: false });
  if (typeof clean === 'string') return res.status(400).json({ success: false, message: clean });
  // Becoming paid records today as the paid day; going back to owed clears it
  const r = await db.run(
    `UPDATE income SET amount_cents = ?, details = ?, status = ?,
       paid_day = CASE WHEN ? = 'paid' THEN COALESCE(paid_day, ?) ELSE NULL END, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    [clean.amount_cents, clean.details, clean.status, clean.status, todayKL(), req.params.id, req.userId]);
  if (r.changes === 0) return res.status(404).json({ success: false, message: 'Job not found' });
  res.json({ success: true, data: await getOwnIncome(req.params.id, req.userId) });
}));

app.delete('/api/income/:id', wrap(async (req, res) => {
  const r = await db.run('UPDATE income SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [req.params.id, req.userId]);
  if (r.changes === 0) return res.status(404).json({ success: false, message: 'Job not found' });
  res.json({ success: true });
}));

app.put('/api/income/:id/restore', wrap(async (req, res) => {
  const r = await db.run('UPDATE income SET deleted_at = NULL WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL',
    [req.params.id, req.userId]);
  if (r.changes === 0) return res.status(404).json({ success: false, message: 'Job not found' });
  res.json({ success: true, data: await getOwnIncome(req.params.id, req.userId) });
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

const owedJobs = ownerId => db.all(
  "SELECT id, day, amount_cents, details FROM income WHERE user_id = ? AND deleted_at IS NULL AND status = 'owed' ORDER BY day, id", [ownerId]);
const owedTotal = async ownerId => Number((await db.get(
  "SELECT COALESCE(SUM(amount_cents), 0) AS t FROM income WHERE user_id = ? AND deleted_at IS NULL AND status = 'owed'", [ownerId])).t);
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDay = day => `${Number(day.slice(8))} ${MONTHS_SHORT[Number(day.slice(5, 7)) - 1]}`;

const HELP_TEXT = '记开销：种类_价钱_details\n例如：food_12_mamak\n种类：food / needs / wants\n\n记做工：work_价钱_工作\n例如：work_80_tuition（记成还没给钱）\n\n记别的日子：前面加 yyyymmdd_\n例如：20271128_food_12_mamak\n做工可以记未来（最多一年）：20261205_work_105_vb\n\n/today 今天\n/month 本月\n/owed 还没给钱的工\n/paid 标记最后记的那份工给了\n/paid 2 标记 /owed 清单第 2 个给了\n/undo 删掉最后一笔';

async function handleTelegram(ownerId, chatId, text, today, updateId) {
  const command = text.startsWith('/') ? text.split(/[\s@]/)[0].toLowerCase() : null;
  const arg = command ? text.slice(command.length).replace(/^@\S+/, '').trim() : '';

  if (command === '/start' || command === '/help') return sendTelegram(chatId, HELP_TEXT);

  if (command === '/today' || command === '/month') {
    const isToday = command === '/today';
    const { grand, lines } = await telegramSummary(ownerId, isToday ? today : today.slice(0, 7));
    const out = [grand ? `${isToday ? '今天' : '本月'}共 ${formatRM(grand)}\n${lines.join('\n')}` : `${isToday ? '今天' : '本月'}还没有开销记录`];
    if (!isToday) {
      const e = await db.get(
        `SELECT COALESCE(SUM(amount_cents), 0) AS earned, COALESCE(SUM(CASE WHEN status = 'owed' THEN amount_cents END), 0) AS owed
           FROM income WHERE user_id = ? AND deleted_at IS NULL AND day LIKE ?`, [ownerId, `${today.slice(0, 7)}-%`]);
      if (Number(e.earned)) out.push(`\n本月赚了 ${formatRM(Number(e.earned))}\n还没给 ${formatRM(Number(e.owed))}`);
    }
    return sendTelegram(chatId, out.join('\n'));
  }

  if (command === '/owed') {
    const jobs = await owedJobs(ownerId);
    if (!jobs.length) return sendTelegram(chatId, '没有还没给钱的工');
    const lines = jobs.map((j, i) => `${i + 1}. ${shortDay(j.day)} · ${j.details || '未命名'} · ${formatRM(j.amount_cents)}`);
    const sum = jobs.reduce((s, j) => s + j.amount_cents, 0);
    return sendTelegram(chatId, `还没给的：\n${lines.join('\n')}\n共 ${formatRM(sum)}`);
  }

  if (command === '/paid') {
    let job;
    if (arg) {
      const n = Number(arg);
      const jobs = await owedJobs(ownerId);
      if (!Number.isInteger(n) || n < 1 || n > jobs.length)
        return sendTelegram(chatId, jobs.length ? `没有第 ${arg} 个，先发 /owed 看清单` : '没有还没给钱的工');
      job = jobs[n - 1];
    } else {
      // No number: the job recorded last
      job = await db.get(
        `SELECT id, day, amount_cents, details, status FROM income
          WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1`, [ownerId]);
      if (!job) return sendTelegram(chatId, '还没有记过做工');
      if (job.status === 'paid')
        return sendTelegram(chatId, `${compactDay(job.day)}\n最后记的那份工已经是给了的：${job.details || '未命名'} · ${formatRM(job.amount_cents)}`);
    }
    await db.run("UPDATE income SET status = 'paid', paid_day = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [today, job.id]);
    return sendTelegram(chatId, `${compactDay(job.day)}\n已标记给了：${job.details || '未命名'} · ${formatRM(job.amount_cents)}\n还没给的共 ${formatRM(await owedTotal(ownerId))}`);
  }

  if (command === '/undo') {
    // The newest bot entry, spending or work (update ids only go up, across both tables)
    const last = await db.get(
      `SELECT 'expenses' AS tbl, id, category AS what, details, amount_cents, tg_update_id FROM expenses
         WHERE user_id = ? AND source = 'telegram' AND deleted_at IS NULL
       UNION ALL
       SELECT 'income', id, 'work', details, amount_cents, tg_update_id FROM income
         WHERE user_id = ? AND source = 'telegram' AND deleted_at IS NULL
       ORDER BY tg_update_id DESC LIMIT 1`, [ownerId, ownerId]);
    if (!last) return sendTelegram(chatId, '没有可以删除的记录');
    await db.run(`UPDATE ${last.tbl === 'income' ? 'income' : 'expenses'} SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?`, [last.id]);
    return sendTelegram(chatId, `已删除：${last.what} · ${last.details || '未命名'} · ${formatRM(last.amount_cents)}`);
  }

  if (command) return sendTelegram(chatId, `看不懂这个指令。\n\n${HELP_TEXT}`);

  const parsed = parseExpenseMessage(text, today);
  if (parsed.error) return sendTelegram(chatId, parsed.error);

  if (parsed.kind === 'work') {
    await db.run(
      `INSERT OR IGNORE INTO income (user_id, day, amount_cents, details, status, source, raw_text, tg_update_id, seen)
       VALUES (?, ?, ?, ?, 'owed', 'telegram', ?, ?, 0)`,
      [ownerId, parsed.day, parsed.cents, parsed.details, text.slice(0, 300), updateId]);
    return sendTelegram(chatId, `${compactDay(parsed.day)}\n已记录收入：${parsed.details || '未命名'} · ${formatRM(parsed.cents)}（还没给）\n还没给的共 ${formatRM(await owedTotal(ownerId))}`);
  }

  await db.run(
    `INSERT OR IGNORE INTO expenses (user_id, day, amount_cents, category, details, source, raw_text, tg_update_id, seen)
     VALUES (?, ?, ?, ?, ?, 'telegram', ?, ?, 0)`,
    [ownerId, parsed.day, parsed.cents, parsed.category, parsed.details, text.slice(0, 300), updateId]);
  const month = parsed.day.slice(0, 7);
  const { grand } = await telegramSummary(ownerId, month);
  const monthLine = month === today.slice(0, 7) ? '本月共' : `${month} 共`;
  return sendTelegram(chatId, `${compactDay(parsed.day)}\n已记录：${parsed.category} · ${parsed.details || '未命名'} · ${formatRM(parsed.cents)}\n${monthLine} ${formatRM(grand)}`);
}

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

  // Telegram resends an update it thinks failed. Each update is handled once, commands included
  // (a resent "/paid 2" must not mark a second job). If handling fails, the mark is removed so the retry runs.
  const updateId = Number.isInteger(update.update_id) ? update.update_id : null;
  if (updateId !== null) {
    const r = await db.run('INSERT OR IGNORE INTO tg_updates (update_id) VALUES (?)', [updateId]);
    if (!r.changes) return res.sendStatus(200);
  }
  try {
    const today = todayKL(new Date(msg.date ? msg.date * 1000 : Date.now()));
    await handleTelegram(ownerId, msg.chat.id, msg.text.trim(), today, updateId);
  } catch (err) {
    if (updateId !== null) await db.run('DELETE FROM tg_updates WHERE update_id = ?', [updateId]).catch(() => {});
    throw err;
  }
  res.sendStatus(200);
}));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ success: false, message: 'Server error.' });
});

export default app;
