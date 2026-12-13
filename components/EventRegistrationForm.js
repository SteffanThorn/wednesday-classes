'use client';

import { useState } from 'react';
import { CalendarDays, Check, Clock, Leaf, Loader2, MapPin, Users } from 'lucide-react';

// Forest colours from the event poster
const C = {
  bg: '#f3f5ec',
  forest: '#244a2f',
  forestSoft: 'rgba(36,74,47,0.08)',
  gold: '#c9a54a',
  ink: '#2b2b2b',
  muted: '#5c6b5f',
  card: '#ffffff',
};
const serif = { fontFamily: '"Cormorant Garamond", Georgia, serif' };
const sans = { fontFamily: 'Jost, Arial, sans-serif' };

const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim());
const money = (n) => `$${n}`;

export default function EventRegistrationForm({ event, placesLeft, open, booking, cancelled }) {
  const maxNow = Math.max(1, Math.min(event.maxPerBooking, placesLeft));
  const [quantity, setQuantity] = useState(1);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [guestNames, setGuestNames] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(cancelled ? 'Payment was cancelled, so you haven’t been charged. You can try again below.' : '');

  const each = quantity >= 2 ? event.groupPrice : event.singlePrice;
  const total = each * quantity;
  const full = placesLeft <= 0;

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setError('Please enter your name.');
    if (!isEmail(email)) return setError('Please enter a valid email address.');
    setSending(true);
    setError('');
    try {
      const res = await fetch(`/api/events/${event.slug}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, quantity, guestNames: quantity > 1 ? guestNames : '' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error || 'Could not start the payment. Please try again.');
      window.location.href = data.url; // Stripe's secure payment page
    } catch (err) {
      setError(err.message);
      setSending(false);
    }
  };

  const input = 'w-full rounded-xl px-4 py-3 text-base outline-none border focus:ring-2';
  const inputStyle = { background: C.card, color: C.ink, borderColor: 'rgba(36,74,47,0.25)', '--tw-ring-color': C.gold };

  return (
    <main style={{ background: C.bg, minHeight: '100vh', color: C.ink, ...sans }} className="px-4 py-10 sm:py-14">
      <div className="mx-auto w-full max-w-[680px]">
        <header className="text-center">
          <p className="text-xs sm:text-sm font-medium" style={{ color: C.forest, letterSpacing: '0.3em' }}>
            INNER LIGHT · MANAWATU YOGA COMMUNITY
          </p>
          <h1 className="mt-3 leading-tight" style={{ ...serif, fontWeight: 600, color: C.forest, fontSize: 'clamp(2.4rem, 9vw, 4rem)' }}>
            {event.title}
          </h1>
          <p className="mt-1 text-2xl sm:text-3xl italic" style={{ ...serif, color: C.forest }}>{event.subtitle}</p>
        </header>

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={event.poster}
          alt={`${event.title}: ${event.subtitle}. ${event.dateLabel}, ${event.timeLabel}, ${event.location}.`}
          className="mt-8 w-full rounded-2xl shadow-sm"
        />

        <section className="mt-8 rounded-2xl px-6 py-6 grid sm:grid-cols-2 gap-4" style={{ background: C.forest, color: '#f3f5ec' }}>
          <p className="flex gap-3"><CalendarDays className="w-5 h-5 flex-shrink-0" style={{ color: C.gold }} />{event.dateLabel}</p>
          <p className="flex gap-3"><Clock className="w-5 h-5 flex-shrink-0" style={{ color: C.gold }} />{event.timeLabel}</p>
          <p className="flex gap-3"><MapPin className="w-5 h-5 flex-shrink-0" style={{ color: C.gold }} />{event.location}</p>
          <p className="flex gap-3"><Leaf className="w-5 h-5 flex-shrink-0" style={{ color: C.gold }} />{event.level}</p>
          <p className="sm:col-span-2 flex gap-3"><Users className="w-5 h-5 flex-shrink-0" style={{ color: C.gold }} />
            {money(event.singlePrice)} per person · Come with a friend: {money(event.groupPrice)} each
          </p>
        </section>

        {(event.meetingPoint || event.whatToBring || event.weatherPolicy) && (
          <section className="mt-4 rounded-2xl px-6 py-5 space-y-2 text-[15px]" style={{ background: C.card }}>
            {[
              ['Meeting point', event.meetingPoint],
              ['What to bring', event.whatToBring],
              ['If the weather turns', event.weatherPolicy],
            ].filter(([, text]) => text).map(([label, text]) => (
              <p key={label}><strong style={{ color: C.forest }}>{label}:</strong> {text}</p>
            ))}
          </section>
        )}

        {booking ? (
          <section className="mt-8 rounded-2xl border px-6 py-8 text-center" style={{ borderColor: C.forest, background: C.card }}>
            {booking.paid ? (
              <>
                <Check className="mx-auto w-10 h-10" style={{ color: C.forest }} aria-hidden="true" />
                <h2 className="mt-3 text-3xl" style={{ ...serif, fontWeight: 600, color: C.forest }}>
                  You&rsquo;re booked, {booking.name.split(' ')[0]}!
                </h2>
                <p className="mt-3" style={{ color: C.muted }}>
                  {booking.quantity === 1 ? '1 place' : `${booking.quantity} places`} · {money(booking.amount)} NZD paid.
                  A confirmation has been sent to <strong>{booking.email}</strong>.
                </p>
                <p className="mt-2" style={{ color: C.muted }}>See you in the forest 🌿</p>
              </>
            ) : (
              <>
                <Loader2 className="mx-auto w-8 h-8 animate-spin" style={{ color: C.forest }} aria-hidden="true" />
                <p className="mt-3" style={{ color: C.muted }}>
                  We&rsquo;re waiting for the payment to be confirmed. Please refresh this page in a minute.
                  If you were charged and still see this, email innerlightyuki@gmail.com.
                </p>
              </>
            )}
          </section>
        ) : !open ? (
          <p className="mt-8 rounded-2xl px-6 py-6 text-center" style={{ background: C.card, color: C.muted }}>
            Bookings for this event have closed.
          </p>
        ) : full ? (
          <p className="mt-8 rounded-2xl px-6 py-6 text-center" style={{ background: C.card, color: C.muted }}>
            Sorry, this event is full. To join a waiting list, email innerlightyuki@gmail.com.
          </p>
        ) : (
          <form onSubmit={submit} noValidate className="mt-8 rounded-2xl px-6 py-7 space-y-5" style={{ background: C.card }}>
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <h2 className="text-3xl" style={{ ...serif, fontWeight: 600, color: C.forest }}>Book your place</h2>
              <p className="text-sm font-medium" style={{ color: placesLeft <= 3 ? '#b45309' : C.muted }}>
                {placesLeft} of {event.capacity} places left
              </p>
            </div>

            <div>
              <p className="font-medium">How many people?</p>
              <p className="text-sm" style={{ color: C.muted }}>Coming with friends or family? Book for them too and pay {money(event.groupPrice)} each.</p>
              <div className="mt-3 flex items-center gap-5">
                <button type="button" onClick={() => setQuantity((n) => Math.max(1, n - 1))} disabled={quantity <= 1}
                  aria-label="One fewer person" className="w-11 h-11 rounded-full border text-2xl leading-none disabled:opacity-40"
                  style={{ borderColor: C.forest, color: C.forest }}>&minus;</button>
                <span className="min-w-[5rem] text-center" aria-live="polite">
                  <span className="block text-3xl" style={{ ...serif, fontWeight: 600 }}>{quantity}</span>
                  <span className="block text-sm" style={{ color: C.muted }}>{quantity === 1 ? 'person' : 'people'}</span>
                </span>
                <button type="button" onClick={() => setQuantity((n) => Math.min(maxNow, n + 1))} disabled={quantity >= maxNow}
                  aria-label="One more person" className="w-11 h-11 rounded-full border text-2xl leading-none disabled:opacity-40"
                  style={{ borderColor: C.forest, color: C.forest }}>+</button>
              </div>
            </div>

            <label className="block">
              <span className="block text-sm mb-1.5" style={{ color: C.muted }}>Your name</span>
              <input value={name} onChange={(e) => { setName(e.target.value); setError(''); }} maxLength={80}
                autoComplete="name" placeholder="e.g. Sarah Jones" className={input} style={inputStyle} />
            </label>
            <label className="block">
              <span className="block text-sm mb-1.5" style={{ color: C.muted }}>Email (for your confirmation)</span>
              <input type="email" inputMode="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(''); }}
                maxLength={200} autoComplete="email" placeholder="e.g. sarah@example.com" className={input} style={inputStyle} />
            </label>
            <label className="block">
              <span className="block text-sm mb-1.5" style={{ color: C.muted }}>Phone (optional, in case plans change on the day)</span>
              <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40}
                autoComplete="tel" placeholder="e.g. 021 123 4567" className={input} style={inputStyle} />
            </label>
            {quantity > 1 && (
              <label className="block">
                <span className="block text-sm mb-1.5" style={{ color: C.muted }}>Who is coming with you? (optional)</span>
                <input value={guestNames} onChange={(e) => setGuestNames(e.target.value)} maxLength={300}
                  placeholder="e.g. Tom and Lily" className={input} style={inputStyle} />
              </label>
            )}

            <div className="rounded-xl px-4 py-3 flex items-center justify-between" style={{ background: C.forestSoft }}>
              <span>{quantity} × {money(each)}</span>
              <span className="text-2xl" style={{ ...serif, fontWeight: 600, color: C.forest }}>{money(total)} NZD</span>
            </div>

            {error && <p className="text-sm text-center" style={{ color: '#b91c1c' }} role="alert">{error}</p>}

            <button type="submit" disabled={sending}
              className="w-full rounded-xl text-base font-medium flex items-center justify-center gap-2 disabled:opacity-60"
              style={{ background: C.forest, color: '#fff', minHeight: 52, padding: '14px 16px' }}>
              {sending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              {sending ? 'Opening secure payment…' : `Pay ${money(total)} and book`}
            </button>
            <p className="text-xs text-center" style={{ color: C.muted }}>
              You&rsquo;ll pay by card on Stripe&rsquo;s secure page. Questions? Email innerlightyuki@gmail.com
            </p>
          </form>
        )}
      </div>
    </main>
  );
}
