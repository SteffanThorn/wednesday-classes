import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import dbConnect from '@/lib/mongodb';
import EventRegistration from '@/lib/models/EventRegistration';
import { EVENTS, getEvent, totalPrice } from '@/lib/events';
import { placesLeft } from '@/lib/event-payments';

async function requireAdmin() {
  const session = await auth();
  return session?.user?.role === 'admin';
}

const toRow = (r) => ({
  id: r._id.toString(),
  name: r.name,
  email: r.email || '',
  phone: r.phone || '',
  quantity: r.quantity,
  guestNames: r.guestNames || '',
  amount: r.amount,
  paidAt: r.paidAt,
  paidOffline: !!r.paidOffline,
  note: r.note || '',
  createdAt: r.createdAt,
});

/** GET /api/admin/events — admin only: every event with its paid bookings and reservations. */
export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  await dbConnect();
  const events = [];
  for (const event of Object.values(EVENTS)) {
    const paid = await EventRegistration.find({ eventSlug: event.slug, status: 'paid' }).sort({ paidAt: -1 }).lean();
    const reserved = await EventRegistration.find({ eventSlug: event.slug, status: 'reserved' }).sort({ createdAt: 1 }).lean();
    events.push({
      slug: event.slug,
      title: event.title,
      subtitle: event.subtitle,
      dateLabel: event.dateLabel,
      capacity: event.capacity,
      maxPerBooking: event.maxPerBooking,
      placesLeft: await placesLeft(event),
      people: paid.reduce((sum, r) => sum + r.quantity, 0),
      reservedPeople: reserved.reduce((sum, r) => sum + r.quantity, 0),
      revenue: paid.reduce((sum, r) => sum + r.amount, 0),
      bookings: paid.map(toRow),
      reservations: reserved.map(toRow),
    });
  }
  return NextResponse.json({ success: true, events });
}

/**
 * POST /api/admin/events — admin only: reserve places for someone who hasn't paid yet.
 * Body: { slug, name, quantity, email?, phone?, note? }
 */
export async function POST(request) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const event = getEvent(String(body?.slug || ''));
  if (!event) return NextResponse.json({ error: '找不到这个活动 / Event not found' }, { status: 404 });

  const name = String(body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const email = String(body?.email || '').trim().toLowerCase().slice(0, 200);
  const phone = String(body?.phone || '').trim().slice(0, 40);
  const note = String(body?.note || '').trim().slice(0, 300);
  const quantity = Math.floor(Number(body?.quantity));

  if (!name) return NextResponse.json({ error: '请填写姓名 / Please enter a name' }, { status: 400 });
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 10) {
    return NextResponse.json({ error: '人数需要是 1 到 10 / Places must be 1 to 10' }, { status: 400 });
  }

  await dbConnect();
  const left = await placesLeft(event);
  if (quantity > left) {
    return NextResponse.json({ error: `名额不够：只剩 ${left} 个 / Only ${left} place(s) left` }, { status: 409 });
  }

  const reg = await EventRegistration.create({
    eventSlug: event.slug, name, email, phone, quantity, note,
    amount: totalPrice(event, quantity), status: 'reserved',
  });
  return NextResponse.json({ success: true, id: reg._id.toString() });
}
