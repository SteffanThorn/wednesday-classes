import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import dbConnect from '@/lib/mongodb';
import EventRegistration from '@/lib/models/EventRegistration';
import { getEvent, isBookingOpen, pricePerPerson, totalPrice } from '@/lib/events';
import { HOLD_MINUTES, findMatchingReservations, placesLeft, placesTaken } from '@/lib/event-payments';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';

const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const isPhone = (v) => v.replace(/\D/g, '').length >= 6;

/** GET /api/events/:slug/checkout — places left (public). */
export async function GET(_request, { params }) {
  const { slug } = await params;
  const event = getEvent(slug);
  if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 });
  const open = isBookingOpen(event);
  return NextResponse.json({ placesLeft: open ? await placesLeft(event) : 0, capacity: event.capacity, open });
}

/**
 * POST /api/events/:slug/checkout — public, no login.
 * Body: { name, email?, phone?, quantity, guestNames? }: email or phone, at least one.
 * Without an email here, Stripe's payment page asks for one and the
 * confirmation is sent there (see confirmEventCheckout).
 * Holds the places and returns a Stripe Checkout URL to pay on.
 */
export async function POST(request, { params }) {
  const { slug } = await params;
  const event = getEvent(slug);
  if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 });

  const limit = checkRateLimit(`event-checkout:${getClientIp(request)}`, { limit: 10, windowMs: 10 * 60 * 1000 });
  if (!limit.allowed) {
    return NextResponse.json({ error: 'Too many attempts from this device. Please try again in a few minutes.' }, { status: 429 });
  }
  if (!isBookingOpen(event)) {
    return NextResponse.json({ error: 'Bookings for this event have closed.' }, { status: 400 });
  }

  let reg;
  try {
    const body = await request.json();
    const name = String(body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const email = String(body?.email || '').trim().toLowerCase().slice(0, 200);
    const phone = String(body?.phone || '').trim().slice(0, 40);
    const guestNames = String(body?.guestNames || '').trim().slice(0, 300);
    const quantity = Math.floor(Number(body?.quantity));

    if (!name) return NextResponse.json({ error: 'Please enter your name.' }, { status: 400 });
    if (!email && !phone) return NextResponse.json({ error: 'Please enter an email or a phone number (at least one).' }, { status: 400 });
    if (email && !isEmail(email)) return NextResponse.json({ error: 'Please check your email address.' }, { status: 400 });
    if (phone && !isPhone(phone)) return NextResponse.json({ error: 'Please check your phone number.' }, { status: 400 });
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > event.maxPerBooking) {
      return NextResponse.json({ error: `You can book 1 to ${event.maxPerBooking} places at a time.` }, { status: 400 });
    }

    await dbConnect();
    // Places Yuki reserved for these people are theirs to use; they're
    // released once the payment goes through (see confirmEventCheckout)
    const { places: ownReserved } = await findMatchingReservations(event.slug, { name, guestNames, email, phone, quantity });
    const left = (await placesLeft(event)) + ownReserved;
    if (quantity > left) {
      return NextResponse.json(
        { error: left === 0 ? 'Sorry, this event is now full.' : `Sorry, only ${left} place${left === 1 ? '' : 's'} left.`, placesLeft: left },
        { status: 409 }
      );
    }

    // Hold the places, then check again in case someone else booked at the same moment
    reg = await EventRegistration.create({
      eventSlug: event.slug, name, email, phone, quantity, guestNames,
      amount: totalPrice(event, quantity), status: 'pending',
    });
    if ((await placesTaken(event.slug)) - ownReserved > event.capacity) {
      await EventRegistration.deleteOne({ _id: reg._id });
      return NextResponse.json({ error: 'Sorry, those places were just taken. Please try fewer or check again soon.' }, { status: 409 });
    }

    const origin = new URL(request.url).origin;
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const checkout = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      // Left out when they gave only a phone: Stripe then asks for an email itself
      ...(email ? { customer_email: email } : {}),
      line_items: [{
        quantity,
        price_data: {
          currency: 'nzd',
          unit_amount: Math.round(pricePerPerson(event, quantity) * 100), // cents
          product_data: {
            name: event.shortName,
            description: `${event.dateLabel}, ${event.timeLabel} · ${event.location}`,
          },
        },
      }],
      metadata: { purchaseType: 'event', eventSlug: event.slug, registrationId: reg._id.toString() },
      payment_intent_data: { metadata: { purchaseType: 'event', eventSlug: event.slug, registrationId: reg._id.toString() } },
      success_url: `${origin}/events/${event.slug}?paid={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/events/${event.slug}?cancelled=1`,
      expires_at: Math.floor(Date.now() / 1000) + HOLD_MINUTES * 60,
    });

    await EventRegistration.updateOne({ _id: reg._id }, { $set: { stripeSessionId: checkout.id } });
    return NextResponse.json({ url: checkout.url });
  } catch (err) {
    console.error('POST /api/events/[slug]/checkout error:', err);
    // Release the held places if Stripe didn't create the checkout
    if (reg?._id) await EventRegistration.deleteOne({ _id: reg._id, status: 'pending', stripeSessionId: { $exists: false } }).catch(() => {});
    return NextResponse.json({ error: 'Could not start the payment. Please try again.' }, { status: 500 });
  }
}
