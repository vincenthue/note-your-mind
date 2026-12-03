import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { Resend } from 'resend';
import * as db from './db.js';
import { CATEGORIES, todayKL, isDay, isMonth, formatRM, parseExpenseMessage, cleanExpense, cleanIncome, compactDay, parseQuickMessage } from './expenses.js';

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
// Telegram calls this for every message and every button tap. Two checks: the secret token set with
// setWebhook, and the owner's chat id. Everything finishes before the 200, because a serverless
// function may be frozen as soon as it responds.
async function tg(method, body) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return await r.json().catch(() => null);
  } catch (e) { console.error(`Telegram ${method} failed:`, e.message); return null; }
}
const keyboard = buttons => ({ reply_markup: { inline_keyboard: buttons || [] } });
const sendTelegram = (chatId, text, buttons) =>
  tg('sendMessage', { chat_id: chatId, text, disable_notification: true, ...(buttons ? keyboard(buttons) : {}) });
const editTelegram = (chatId, messageId, text, buttons) =>
  tg('editMessageText', { chat_id: chatId, message_id: messageId, text, ...keyboard(buttons) });
const btn = (text, data) => ({ text, callback_data: data });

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
const named = d => d || '未命名';

const HELP_TEXT = '最快：直接打金额和 details\n例如：12 mamak\n然后按 Food / Needs / Wants / Work\n\n也可以一次打完：\nfood_12_mamak\nwork_80_tuition（还没给钱）\n种类：food / needs / wants / work\n\n记别的日子：前面加日期\n20261128 12 mamak\n20261128_food_12_mamak\n做工可以记未来（最多一年）\n\n/paid 还没给钱的工，按一下就标记给了\n/today 今天\n/month 本月\n/undo 删掉最后一笔';

// Store one row from the bot; a resent update (same update id) is not stored twice.
// Each returns the reply: its text and the buttons under it.
async function insertOnce(sql, params, table, updateId) {
  const r = await db.run(sql, params);
  if (r.changes) return Number(r.lastInsertRowid);
  const row = updateId === null ? null : await db.get(`SELECT id FROM ${table} WHERE tg_update_id = ?`, [updateId]);
  return row?.id ?? null;
}

async function recordExpense(ownerId, { day, cents, category, details, raw, updateId }, today) {
  const id = await insertOnce(
    `INSERT OR IGNORE INTO expenses (user_id, day, amount_cents, category, details, source, raw_text, tg_update_id, seen)
     VALUES (?, ?, ?, ?, ?, 'telegram', ?, ?, 0)`,
    [ownerId, day, cents, category, details, raw, updateId], 'expenses', updateId);
  const month = day.slice(0, 7);
  const { grand } = await telegramSummary(ownerId, month);
  const monthLine = month === today.slice(0, 7) ? '本月共' : `${month} 共`;
  return {
    text: `${compactDay(day)}\n已记录：${category} · ${named(details)} · ${formatRM(cents)}\n${monthLine} ${formatRM(grand)}`,
    buttons: id ? [[btn('Undo', `u:e:${id}`)]] : [],
  };
}

async function recordWork(ownerId, { day, cents, details, paid, raw, updateId }, today) {
  const id = await insertOnce(
    `INSERT OR IGNORE INTO income (user_id, day, amount_cents, details, status, paid_day, source, raw_text, tg_update_id, seen)
     VALUES (?, ?, ?, ?, ?, ?, 'telegram', ?, ?, 0)`,
    [ownerId, day, cents, details, paid ? 'paid' : 'owed', paid ? today : null, raw, updateId], 'income', updateId);
  const buttons = !id ? [] : paid ? [[btn('Undo', `u:i:${id}`)]] : [[btn('已经给了', `p:${id}`), btn('Undo', `u:i:${id}`)]];
  return {
    text: `${compactDay(day)}\n已记录收入：${named(details)} · ${formatRM(cents)}（${paid ? '已给' : '还没给'}）\n还没给的共 ${formatRM(await owedTotal(ownerId))}`,
    buttons,
  };
}

// The unpaid list: one button per job; tapping it marks that job paid
async function owedList(ownerId, note = '') {
  const jobs = await owedJobs(ownerId);
  const head = note ? `${note}\n\n` : '';
  if (!jobs.length) return { text: `${head}没有还没给钱的工`, buttons: [] };
  const shown = jobs.slice(0, 40);
  const sum = jobs.reduce((s, j) => s + j.amount_cents, 0);
  return {
    text: `${head}还没给的共 ${formatRM(sum)}（${jobs.length} 份工）\n按一份工，就标记成已经给了：${jobs.length > shown.length ? `\n（只列出最早的 ${shown.length} 份）` : ''}`,
    buttons: shown.map(j => [btn(`${shortDay(j.day)} · ${named(j.details)} · ${formatRM(j.amount_cents)}`, `l:${j.id}`)]),
  };
}

const markPaid = (ownerId, id, today) => db.run(
  "UPDATE income SET status = 'paid', paid_day = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ? AND status = 'owed' AND deleted_at IS NULL",
  [today, id, ownerId]);
const getJob = (ownerId, id) => db.get('SELECT id, day, amount_cents, details, status FROM income WHERE id = ? AND user_id = ?', [id, ownerId]);

async function handleMessage(ownerId, chatId, text, today, updateId) {
  const command = text.startsWith('/') ? text.split(/[\s@]/)[0].toLowerCase() : null;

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

  // /owed is kept as another name for /paid
  if (command === '/paid' || command === '/owed') {
    const { text: t, buttons } = await owedList(ownerId);
    return sendTelegram(chatId, t, buttons);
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
    return sendTelegram(chatId, `已删除：${last.what} · ${named(last.details)} · ${formatRM(last.amount_cents)}`);
  }

  if (command) return sendTelegram(chatId, `看不懂这个指令。\n\n${HELP_TEXT}`);

  // "12 mamak": ask which kind with buttons
  const quick = parseQuickMessage(text, today);
  if (quick?.error) return sendTelegram(chatId, quick.error);
  if (quick) {
    const r = await db.run('INSERT INTO tg_pending (user_id, day, amount_cents, details, raw_text) VALUES (?, ?, ?, ?, ?)',
      [ownerId, quick.day, quick.cents, quick.details, text.slice(0, 300)]);
    const pid = Number(r.lastInsertRowid);
    const work = [btn('Work · 还没给', `k:${pid}:owed`), btn('Work · 已给', `k:${pid}:paid`)];
    const buttons = quick.future
      ? [work, [btn('取消', `x:${pid}`)]]
      : [[btn('Food', `k:${pid}:food`), btn('Needs', `k:${pid}:needs`), btn('Wants', `k:${pid}:wants`)], work, [btn('取消', `x:${pid}`)]];
    const ask = quick.future ? '是什么？（未来的日子只能记做工）' : '是什么？';
    return sendTelegram(chatId, `${compactDay(quick.day)}\n${formatRM(quick.cents)} · ${named(quick.details)}\n${ask}`, buttons);
  }

  const parsed = parseExpenseMessage(text, today);
  if (parsed.error) return sendTelegram(chatId, parsed.error);
  const raw = text.slice(0, 300);
  const reply = parsed.kind === 'work'
    ? await recordWork(ownerId, { day: parsed.day, cents: parsed.cents, details: parsed.details, paid: false, raw, updateId }, today)
    : await recordExpense(ownerId, { day: parsed.day, cents: parsed.cents, category: parsed.category, details: parsed.details, raw, updateId }, today);
  return sendTelegram(chatId, reply.text, reply.buttons);
}

// A tap on one of the bot's buttons. Returns the short note Telegram shows at the top of the chat.
async function handleButton(ownerId, chatId, messageId, data, today, updateId) {
  const [kind, a, b] = String(data || '').split(':');

  if (kind === 'k' || kind === 'x') { // pick a kind for "12 mamak", or cancel it
    const pid = Number(a);
    const p = await db.get('SELECT * FROM tg_pending WHERE id = ? AND user_id = ?', [pid, ownerId]);
    if (!p) return '找不到这一笔';
    const choice = kind === 'x' ? 'cancel' : b;
    if (!['food', 'needs', 'wants', 'owed', 'paid', 'cancel'].includes(choice)) return '看不懂这个按钮';
    if (CATEGORIES.includes(choice) && p.day > today) return '开销不能记未来的日子';
    // Only the first tap counts (two quick taps, or a tap on an old message)
    const claim = await db.run('UPDATE tg_pending SET done = 1 WHERE id = ? AND done = 0', [pid]);
    if (!claim.changes) return '这一笔已经处理过了';
    if (choice === 'cancel') {
      await editTelegram(chatId, messageId, `${compactDay(p.day)}\n已取消：${formatRM(p.amount_cents)} · ${named(p.details)}`);
      return '已取消';
    }
    const base = { day: p.day, cents: p.amount_cents, details: p.details, raw: p.raw_text, updateId };
    const reply = CATEGORIES.includes(choice)
      ? await recordExpense(ownerId, { ...base, category: choice }, today)
      : await recordWork(ownerId, { ...base, paid: choice === 'paid' }, today);
    await editTelegram(chatId, messageId, reply.text, reply.buttons);
    return '已记录';
  }

  if (kind === 'u') { // Undo under a record
    const table = a === 'i' ? 'income' : 'expenses';
    const row = await db.get(
      `SELECT id, amount_cents, details, ${table === 'income' ? "'work'" : 'category'} AS what FROM ${table} WHERE id = ? AND user_id = ?`,
      [Number(b), ownerId]);
    if (!row) return '找不到这一笔';
    const r = await db.run(`UPDATE ${table} SET deleted_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ? AND deleted_at IS NULL`, [row.id, ownerId]);
    if (!r.changes) return '已经删除了';
    await editTelegram(chatId, messageId, `已删除：${row.what} · ${named(row.details)} · ${formatRM(row.amount_cents)}`);
    return '已删除';
  }

  if (kind === 'p' || kind === 'l') { // mark a job paid: under its record (p) or in the /paid list (l)
    const job = await getJob(ownerId, Number(a));
    if (!job) return '找不到这份工';
    const r = await markPaid(ownerId, job.id, today);
    const done = `已标记给了：${shortDay(job.day)} · ${named(job.details)} · ${formatRM(job.amount_cents)}`;
    if (kind === 'l') {
      const list = await owedList(ownerId, r.changes ? done : '');
      await editTelegram(chatId, messageId, list.text, list.buttons);
    } else if (r.changes) {
      await editTelegram(chatId, messageId,
        `${compactDay(job.day)}\n${done.replace(`${shortDay(job.day)} · `, '')}\n还没给的共 ${formatRM(await owedTotal(ownerId))}`);
    }
    return r.changes ? '已标记给了' : '这份工已经是给了的';
  }

  return '看不懂这个按钮';
}

app.post('/api/telegram/webhook', wrap(async (req, res) => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const ownerId = telegramOwnerId();
  if (!secret || !ownerId || !process.env.TELEGRAM_ALLOWED_CHAT_ID)
    return res.status(503).json({ success: false, message: 'Telegram bot is not set up.' });
  if (!safeEqual(String(req.get('X-Telegram-Bot-Api-Secret-Token') || ''), secret)) return res.sendStatus(401);

  const update = req.body || {};
  const allowed = String(process.env.TELEGRAM_ALLOWED_CHAT_ID);
  const msg = update.message;
  const cq = update.callback_query;
  // Only text messages and button taps from the owner's chat; anything else gets a 200 (or Telegram retries)
  const fromOwner = msg?.text ? String(msg.chat?.id) === allowed
    : cq ? String(cq.message?.chat?.id) === allowed && String(cq.from?.id) === allowed : false;
  if (!fromOwner) {
    if (cq?.id) await tg('answerCallbackQuery', { callback_query_id: cq.id });
    return res.sendStatus(200);
  }

  // Telegram resends an update it thinks failed. Each update is handled once, taps included
  // (a resent tap must not record twice). If handling fails, the mark is removed so the retry runs.
  const updateId = Number.isInteger(update.update_id) ? update.update_id : null;
  if (updateId !== null) {
    const r = await db.run('INSERT OR IGNORE INTO tg_updates (update_id) VALUES (?)', [updateId]);
    if (!r.changes) return res.sendStatus(200);
  }
  try {
    if (cq) {
      let note = '';
      try {
        note = await handleButton(ownerId, cq.message.chat.id, cq.message.message_id, cq.data, todayKL(), updateId);
      } finally {
        await tg('answerCallbackQuery', { callback_query_id: cq.id, ...(note ? { text: note } : {}) }); // stops the button's spinner
      }
    } else {
      const today = todayKL(new Date(msg.date ? msg.date * 1000 : Date.now()));
      await handleMessage(ownerId, msg.chat.id, msg.text.trim(), today, updateId);
    }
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
