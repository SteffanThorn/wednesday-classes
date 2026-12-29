// Server-only helpers for paid events: places left, confirming a Stripe
// payment, and the confirmation / admin emails.

import Stripe from 'stripe';
import { Resend } from 'resend';
import dbConnect from '@/lib/mongodb';
import EventRegistration from '@/lib/models/EventRegistration';
import { getEvent } from '@/lib/events';
import { escapeHtml } from '@/lib/html-escape';
import { getPublicBaseUrl } from '@/lib/email-branding';

export const HOLD_MINUTES = 30; // Stripe checkout lifetime; places are held this long

/** Places taken: paid bookings, places reserved by Yuki, and checkouts still in progress. */
export async function placesTaken(eventSlug) {
  await dbConnect();
  const holdStart = new Date(Date.now() - (HOLD_MINUTES + 1) * 60 * 1000);
  const rows = await EventRegistration.find({
    eventSlug,
    $or: [{ status: { $in: ['paid', 'reserved'] } }, { status: 'pending', createdAt: { $gte: holdStart } }],
  }).select('quantity').lean();
  return rows.reduce((sum, r) => sum + (r.quantity || 0), 0);
}

export async function placesLeft(event) {
  return Math.max(0, event.capacity - (await placesTaken(event.slug)));
}

const money = (n) => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const digits = (s) => String(s || '').replace(/\D/g, '');

/** True when a reservation's name appears in the booking's name or guest names. */
function nameMatches(reservedName, text) {
  const needle = String(reservedName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!needle) return false;
  const hay = String(text || '').toLowerCase();
  // Latin names must match whole words ("Ann" is not "Anna"); other scripts (e.g. Chinese) as written
  if (/^[a-z0-9 .'’-]+$/.test(needle)) {
    return new RegExp(`(^|[^a-z0-9])${escapeRegex(needle)}($|[^a-z0-9])`).test(hay);
  }
  return hay.includes(needle);
}

/**
 * Places Yuki reserved for the people in this booking: matched by email,
 * phone, or a name in the booker's name or guest names. Oldest first, and
 * never more places than the booking is for.
 */
export async function findMatchingReservations(eventSlug, { name, guestNames, email, phone, quantity }) {
  await dbConnect();
  const reserved = await EventRegistration.find({ eventSlug, status: 'reserved' }).sort({ createdAt: 1 }).lean();
  const people = `${name || ''}, ${guestNames || ''}`;
  const mail = String(email || '').trim().toLowerCase();
  const phoneDigits = digits(phone);
  const matched = [];
  let places = 0;
  for (const r of reserved) {
    const isMatch = (mail && r.email && r.email === mail)
      || (phoneDigits.length >= 6 && digits(r.phone) === phoneDigits)
      || nameMatches(r.name, people);
    if (!isMatch || places + r.quantity > quantity) continue;
    matched.push(r);
    places += r.quantity;
  }
  return { matched, places };
}

function sender() {
  const from = (process.env.EMAIL_FROM_PRODUCTION || '').trim() || (process.env.EMAIL_FROM_LOCAL || '').trim() || 'onboarding@resend.dev';
  return `Yuki · INNER LIGHT Yoga <${from}>`;
}

async function sendParticipantEmail(event, reg) {
  const first = reg.name.split(' ')[0];
  const people = reg.quantity === 1 ? '1 person' : `${reg.quantity} people`;
  const rows = [
    ['Event', `${event.title}: ${event.subtitle}`],
    ['When', `${event.dateLabel}, ${event.timeLabel}`],
    ['Where', event.location],
    ['Booked for', `${people}${reg.guestNames ? ` (with ${reg.guestNames})` : ''}`],
    ['Paid', `${money(reg.amount)} NZD`],
  ];
  // Practical details, only those set for the event
  const notes = [
    { label: 'Meeting point', text: event.meetingPoint },
    { label: 'What to bring', text: event.whatToBring },
    { label: 'If the weather turns', text: event.weatherPolicy },
  ].filter((n) => n.text);
  const html = `<div style="max-width:600px;margin:0 auto;padding:24px 20px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222;">
  <p style="margin:0 0 14px;">Kia ora ${escapeHtml(first)},</p>
  <p style="margin:0 0 14px;">Thank you for booking. Your place is confirmed and I can&rsquo;t wait to share this morning in the forest with you.</p>
  <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 14px;">
    ${rows.map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#666;vertical-align:top;white-space:nowrap;">${k}</td><td style="padding:4px 0;">${escapeHtml(v)}</td></tr>`).join('')}
  </table>
  ${notes.map((n) => `<p style="margin:0 0 14px;"><strong>${escapeHtml(n.label)}:</strong> ${escapeHtml(n.text)}</p>`).join('\n  ')}
  <p style="margin:0 0 14px;">If you have any questions, just reply to this email.</p>
  <p style="margin:24px 0 0;">Warmly,<br />Yuki<br />INNER LIGHT Yoga</p>
</div>`;
  const text = [
    `Kia ora ${first},`, '', 'Thank you for booking. Your place is confirmed.', '',
    ...rows.map(([k, v]) => `${k}: ${v}`), '',
    ...notes.map((n) => `${n.label}: ${n.text}`), '',
    'If you have any questions, just reply to this email.', '', 'Warmly,', 'Yuki', 'INNER LIGHT Yoga',
  ].join('\n');

  const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: sender(),
    to: [reg.email],
    replyTo: process.env.COMPANY_EMAIL || 'innerlightyuki@gmail.com',
    subject: `You're booked: ${event.title} (${event.dateLabel})`,
    html,
    text,
  });
  if (error) throw new Error(error.message || 'Resend error');
}

async function sendAdminEmail(event, reg, left, released = []) {
  const to = process.env.ADMIN_EMAIL || process.env.COMPANY_EMAIL || 'innerlightyuki@gmail.com';
  const rows = [
    ['姓名 / Name', reg.name],
    ['人数 / People', `${reg.quantity} 人${reg.guestNames ? `（同行：${reg.guestNames}）` : ''}`],
    ['金额 / Paid', `${money(reg.amount)} NZD`],
    ['邮箱 / Email', reg.email || '-'],
    ['电话 / Phone', reg.phone || '-'],
    ...(released.length > 0
      ? [['已自动取消的预留 / Reservations released', released.map((r) => `${r.name}（${r.quantity} 人）`).join('、')]]
      : []),
    ['剩余名额 / Places left', `${left} / ${event.capacity}`],
  ];
  const adminUrl = `${getPublicBaseUrl()}/admin/events`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222;max-width:560px;">
  <p style="margin:0 0 12px;">${escapeHtml(event.title)}（${escapeHtml(event.dateLabel)}）有新的付款报名：</p>
  <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;">
    ${rows.map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#666;white-space:nowrap;vertical-align:top;">${k}</td><td style="padding:6px 0;">${escapeHtml(v)}</td></tr>`).join('')}
  </table>
  <p style="margin:16px 0 0;"><a href="${adminUrl}" style="color:#1a56db;">打开后台查看报名名单</a></p>
</div>`;
  const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: sender(),
    to: [to],
    subject: `${event.zhName}🌿报名付款：${reg.name}`,
    html,
    text: rows.map(([k, v]) => `${k}: ${v}`).join('\n') + `\n\n${adminUrl}`,
  });
  if (error) throw new Error(error.message || 'Resend error');
}

/**
 * Mark a checkout as paid once Stripe says so. Safe to call from both the
 * success page and the webhook: only the first call flips the status and
 * sends the emails. Returns the registration (or null if not one of ours).
 */
export async function confirmEventCheckout(sessionOrId) {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const session = typeof sessionOrId === 'string'
    ? await stripe.checkout.sessions.retrieve(sessionOrId)
    : sessionOrId;
  if (session?.metadata?.purchaseType !== 'event') return null;

  await dbConnect();
  const regId = session.metadata.registrationId;
  if (session.payment_status !== 'paid') {
    return EventRegistration.findById(regId).lean();
  }

  // Booked with only a phone: keep the email they gave on Stripe's payment
  // page, so the confirmation can still be emailed to them
  const stripeEmail = String(session.customer_details?.email || '').trim().toLowerCase();
  const existing = await EventRegistration.findById(regId).select('email').lean();
  const fill = !existing?.email && stripeEmail ? { email: stripeEmail } : {};

  const reg = await EventRegistration.findOneAndUpdate(
    { _id: regId, status: { $ne: 'paid' } },
    { $set: { status: 'paid', paidAt: new Date(), stripeSessionId: session.id, ...fill } },
    { new: true }
  ).lean();

  if (!reg) return EventRegistration.findById(regId).lean(); // already confirmed earlier

  // They've paid, so the places Yuki reserved for them aren't needed any more
  let released = [];
  try {
    const { matched } = await findMatchingReservations(reg.eventSlug, reg);
    if (matched.length > 0) {
      await EventRegistration.updateMany(
        { _id: { $in: matched.map((r) => r._id) }, status: 'reserved' },
        { $set: { status: 'cancelled', cancelledAt: new Date(), note: `Paid online by ${reg.name}` } }
      );
      released = matched;
    }
  } catch (err) {
    console.error('Releasing reservations failed:', err);
  }

  const event = getEvent(reg.eventSlug);
  if (event) {
    const left = await placesLeft(event);
    await Promise.allSettled([
      reg.email
        ? sendParticipantEmail(event, reg).catch((err) => console.error('Event confirmation email failed:', err))
        : Promise.resolve(),
      sendAdminEmail(event, reg, left, released).catch((err) => console.error('Event admin email failed:', err)),
    ]);
  }
  return reg;
}
