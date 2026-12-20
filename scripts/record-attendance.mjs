// Backfill class check-ins that weren't marked in admin at the time.
// Same rules as the admin check-in button (app/api/admin/attendance POST):
//   - a member with class credits uses 1 credit per class
//   - with no credits left it becomes a $15 single class (paid or yet to pay)
//   - a member already checked in for that day and time is skipped
//
// Input: a JSON file, a list like
//   [{ "email": "jane@example.com", "date": "2026-12-03" },
//    { "email": "jane@example.com", "date": "2026-12-10", "time": "9:15 AM", "className": "..." }]
// "name" can be given instead of "email" if it matches exactly one member.
// time / className / location default from the weekday (Mon, Wed, Thu, Fri classes).
//
// Preview:  TZ=UTC node --env-file=.env.local scripts/record-attendance.mjs list.json
// Write:    TZ=UTC node --env-file=.env.local scripts/record-attendance.mjs list.json --apply [--no-credit=paid]
//   --no-credit=unpaid (default) or paid: how to record classes when a member has no credits left

import { readFileSync } from 'node:fs';
import mongoose from 'mongoose';

const ADMIN_EMAIL = 'innerlightyuki@gmail.com';
const SINGLE_CLASS_PRICE = 15;
const APPLY = process.argv.includes('--apply');
const NO_CREDIT = (process.argv.find((a) => a.startsWith('--no-credit=')) || '--no-credit=unpaid').split('=')[1];
const file = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!file || !['paid', 'unpaid'].includes(NO_CREDIT)) {
  console.error('Usage: scripts/record-attendance.mjs <list.json> [--apply] [--no-credit=paid|unpaid]');
  process.exit(1);
}

// Regular classes by weekday (0 = Sunday)
const WEEKDAY_CLASS = {
  1: { time: '2:00 PM', className: 'Monday Class - Metlifecare 2:00PM', location: 'Metlifecare Palmerston North Village' },
  3: { time: '9:15 AM', className: 'Functional Integrative Yoga - Wednesday 9:15AM', location: 'Village Valley Centre, Ashhurst' },
  4: { time: '5:30 PM', className: 'Functional Integrative Yoga - Thursday 5:30PM', location: 'Village Valley Centre, Ashhurst' },
  5: { time: '6:00 PM', className: 'Functional Integrative Yoga - Friday 6:00PM', location: 'Bella Vista Motel, Palmerston North' },
};

// Same as the website: the class day at midnight UTC
const dayStart = (key) => new Date(`${key}T00:00:00.000Z`);
const dayEnd = (key) => new Date(`${key}T23:59:59.999Z`);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const rows = JSON.parse(readFileSync(file, 'utf8'));
await mongoose.connect(process.env.MONGODB_URI);
const db = mongoose.connection.db;
const users = db.collection('users');
const attendance = db.collection('classattendances');
const payments = db.collection('payments');

const admin = await users.findOne({ email: ADMIN_EMAIL, role: 'admin' }, { projection: { _id: 1, email: 1 } });
if (!admin) throw new Error(`Admin account ${ADMIN_EMAIL} not found`);

// Resolve each row, then handle each member's classes oldest first
const problems = [];
const resolved = [];
for (const [i, row] of rows.entries()) {
  const label = `#${i + 1} ${row.email || row.name} ${row.date}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(row.date || ''))) { problems.push(`${label}: date must look like 2026-12-03`); continue; }
  let user = null;
  if (row.email) {
    user = await users.findOne({ email: String(row.email).toLowerCase().trim() });
  } else if (row.name) {
    const found = await users.find({ name: new RegExp(`^${escapeRe(String(row.name).trim())}$`, 'i'), role: { $ne: 'admin' } }).toArray();
    if (found.length > 1) { problems.push(`${label}: ${found.length} members are called "${row.name}", please give the email`); continue; }
    user = found[0] || null;
  }
  if (!user) { problems.push(`${label}: no member account found`); continue; }
  const defaults = WEEKDAY_CLASS[dayStart(row.date).getUTCDay()] || {};
  const time = row.time || defaults.time;
  const className = row.className || defaults.className;
  if (!time || !className) { problems.push(`${label}: no regular class on that weekday, please give time and className`); continue; }
  resolved.push({ user, date: row.date, time, className, location: row.location || defaults.location || '' });
}

const byUser = new Map();
for (const r of resolved) {
  const key = r.user._id.toString();
  if (!byUser.has(key)) byUser.set(key, []);
  byUser.get(key).push(r);
}

const summary = [];
for (const list of byUser.values()) {
  list.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const user = await users.findOne({ _id: list[0].user._id });
  let credits = Math.max(0, user.classCredits || 0);
  const startCredits = credits;
  const lines = [];
  const seen = new Set();

  for (const r of list) {
    const dupKey = `${r.date}|${r.time}`;
    const existing = seen.has(dupKey) || await attendance.findOne({
      userEmail: user.email, classDate: { $gte: dayStart(r.date), $lte: dayEnd(r.date) }, classTime: r.time,
    });
    seen.add(dupKey);
    if (existing) { lines.push(`  SKIP ${r.date} ${r.time}  already checked in`); continue; }

    const usedCredit = credits > 0;
    if (usedCredit) credits -= 1;
    lines.push(`  ${usedCredit ? 'USE 1' : `SINGLE $${SINGLE_CLASS_PRICE} (${NO_CREDIT === 'paid' ? 'paid' : 'yet to pay'})`}  ${r.date} ${r.time}  ${r.className}${usedCredit ? `  → ${credits} left` : ''}`);

    if (!APPLY) continue;
    const now = new Date();
    if (usedCredit) {
      await users.updateOne({ _id: user._id }, {
        $inc: { classCredits: -1 },
        $push: { classCreditHistory: { _id: new mongoose.Types.ObjectId(), change: -1, type: 'used', description: `Class attended: ${r.className} (${r.date} ${r.time}) [recorded later by admin]`, createdAt: now } },
      });
    }
    const paymentStatus = usedCredit ? undefined : NO_CREDIT;
    const { insertedId } = await attendance.insertOne({
      userId: user._id, userEmail: user.email, userName: user.name,
      className: r.className, classDate: dayStart(r.date), classTime: r.time, location: r.location,
      status: 'attended', usedCredit,
      ...(paymentStatus ? { paymentStatus } : {}),
      ...(paymentStatus === 'paid' ? { paidAt: dayStart(r.date) } : {}),
      markedByAdminId: admin._id, markedByAdminEmail: admin.email,
      createdAt: now, __v: 0,
    });
    if (!usedCredit) {
      await payments.insertOne({
        userId: user._id, userEmail: user.email, userName: user.name,
        type: 'single', classes: 1, amount: SINGLE_CLASS_PRICE, status: paymentStatus,
        ...(paymentStatus === 'paid' ? { paidAt: dayStart(r.date) } : {}),
        year: dayStart(r.date).getUTCFullYear(), method: '', source: 'check-in',
        attendanceId: insertedId, note: `${r.className} (${r.date} ${r.time})`,
        createdByEmail: admin.email, createdAt: now, updatedAt: now, __v: 0,
      });
    }
  }
  summary.push(`${user.name} <${user.email}>: ${startCredits} → ${credits} classes left\n${lines.join('\n')}`);
}

console.log(summary.join('\n\n') || 'Nothing to record.');
if (problems.length) console.log(`\nNeeds your help (${problems.length}):\n  ${problems.join('\n  ')}`);
console.log(APPLY ? '\nSaved.' : '\nPreview only, nothing saved. Add --apply to save.');
await mongoose.disconnect();
