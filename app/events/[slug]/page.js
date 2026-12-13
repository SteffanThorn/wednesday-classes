import { notFound } from 'next/navigation';
import { getEvent, isBookingOpen } from '@/lib/events';
import { confirmEventCheckout, placesLeft } from '@/lib/event-payments';
import EventRegistrationForm from '@/components/EventRegistrationForm';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const event = getEvent(slug);
  if (!event) return {};
  return {
    title: `${event.title} · Inner Light`,
    description: `${event.subtitle}. ${event.dateLabel}, ${event.location}.`,
    openGraph: {
      title: `${event.title}: ${event.subtitle}`,
      description: `${event.dateLabel} · ${event.location}`,
      images: [event.poster],
    },
  };
}

const FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Jost:wght@400;500&display=swap';

export default async function EventPage({ params, searchParams }) {
  const { slug } = await params;
  const query = await searchParams;
  const event = getEvent(slug);
  if (!event) notFound();

  // Back from Stripe: confirm the payment here as well as in the webhook
  let booking = null;
  if (query?.paid) {
    try {
      const reg = await confirmEventCheckout(String(query.paid));
      if (reg && reg.eventSlug === event.slug) {
        booking = {
          name: reg.name,
          quantity: reg.quantity,
          amount: reg.amount,
          email: reg.email,
          paid: reg.status === 'paid',
        };
      }
    } catch (err) {
      console.error('Event payment confirmation failed:', err);
    }
  }

  const open = isBookingOpen(event);
  const left = open ? await placesLeft(event) : 0;

  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link rel="stylesheet" href={FONTS_URL} precedence="default" />
      <EventRegistrationForm
        event={{
          slug: event.slug,
          title: event.title,
          subtitle: event.subtitle,
          dateLabel: event.dateLabel,
          timeLabel: event.timeLabel,
          location: event.location,
          level: event.level,
          meetingPoint: event.meetingPoint || '',
          whatToBring: event.whatToBring || '',
          weatherPolicy: event.weatherPolicy || '',
          poster: event.poster,
          capacity: event.capacity,
          maxPerBooking: event.maxPerBooking,
          singlePrice: event.singlePrice,
          groupPrice: event.groupPrice,
        }}
        placesLeft={left}
        open={open}
        booking={booking}
        cancelled={Boolean(query?.cancelled)}
      />
    </>
  );
}
