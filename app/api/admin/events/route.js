import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import dbConnect from '@/lib/mongodb';
import EventRegistration from '@/lib/models/EventRegistration';
import { EVENTS } from '@/lib/events';
import { placesLeft } from '@/lib/event-payments';

/** GET /api/admin/events — admin only: every event with its paid bookings. */
export async function GET() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  await dbConnect();
  const events = [];
  for (const event of Object.values(EVENTS)) {
    const paid = await EventRegistration.find({ eventSlug: event.slug, status: 'paid' }).sort({ paidAt: -1 }).lean();
    events.push({
      slug: event.slug,
      title: event.title,
      subtitle: event.subtitle,
      dateLabel: event.dateLabel,
      capacity: event.capacity,
      placesLeft: await placesLeft(event),
      people: paid.reduce((sum, r) => sum + r.quantity, 0),
      revenue: paid.reduce((sum, r) => sum + r.amount, 0),
      bookings: paid.map((r) => ({
        id: r._id.toString(),
        name: r.name,
        email: r.email,
        phone: r.phone || '',
        quantity: r.quantity,
        guestNames: r.guestNames || '',
        amount: r.amount,
        paidAt: r.paidAt,
      })),
    });
  }
  return NextResponse.json({ success: true, events });
}
