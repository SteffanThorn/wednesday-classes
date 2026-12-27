'use client';

import { useState } from 'react';
import { CalendarDays, Check, Clock, Leaf, Loader2, MapPin, Users } from 'lucide-react';
import Header from '@/components/Header';
import FloatingParticles from '@/components/FloatingParticle';

const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim());
// A phone number needs at least 6 digits; spaces, +, - and brackets are fine
const isPhone = (v) => String(v).replace(/\D/g, '').length >= 6;
// $29.90, $25, $50 (cents only when there are some)
const money = (n) => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;

// Same look as the rest of the site: dark background, glowing cyan accents, translucent cards
const card = 'rounded-3xl border border-glow-cyan/20 bg-card/60 backdrop-blur-sm';
const inputClass = 'w-full rounded-xl px-4 py-3 text-base bg-background/60 border border-glow-cyan/20 text-foreground '
  + 'placeholder:text-muted-foreground/50 focus:outline-none focus:border-glow-cyan/60';
const roundButton = 'w-11 h-11 rounded-full border border-glow-cyan/40 text-glow-cyan text-2xl leading-none '
  + 'hover:bg-glow-cyan/10 disabled:opacity-30 transition-colors';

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
  const total = Math.round(each * quantity * 100) / 100;
  const full = placesLeft <= 0;

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setError('Please enter your name.');
    if (!email.trim() && !phone.trim()) return setError('Please enter an email or a phone number (at least one).');
    if (email.trim() && !isEmail(email)) return setError('Please check your email address.');
    if (phone.trim() && !isPhone(phone)) return setError('Please check your phone number.');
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

  const details = [
    [CalendarDays, event.dateLabel],
    [Clock, event.timeLabel],
    [MapPin, event.location],
    [Leaf, event.level],
    [Users, `${money(event.singlePrice)} per person · Come with a friend: ${money(event.groupPrice)} each`],
  ];
  const notes = [
    ['Meeting point', event.meetingPoint],
    ['What to bring', event.whatToBring],
    ['If the weather turns', event.weatherPolicy],
  ].filter(([, text]) => text);

  return (
    <div className="min-h-screen relative overflow-hidden">
      <FloatingParticles />
      <div className="relative z-10">
        <Header />

        <section className="px-4 sm:px-6 pt-6 pb-16">
          <div className="mx-auto w-full max-w-3xl">
            <header className="text-center animate-fade-in-up">
              <p className="text-xs sm:text-sm tracking-[0.3em] text-glow-cyan/70 uppercase">Inner Light · Special Event</p>
              <h1 className="mt-3 font-display text-4xl md:text-6xl font-light text-glow-subtle">{event.title}</h1>
              <p className="mt-2 font-display text-xl md:text-2xl italic text-muted-foreground">{event.subtitle}</p>
            </header>

            <div className="mt-10 grid md:grid-cols-5 gap-6 items-start">
              {/* The poster, framed like the site's other images */}
              <div className={`md:col-span-2 p-2 ${card} box-glow`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={event.poster}
                  alt={`${event.title}: ${event.subtitle}. ${event.dateLabel}, ${event.timeLabel}, ${event.location}.`}
                  className="w-full rounded-2xl"
                />
              </div>

              <div className="md:col-span-3 space-y-4">
                <div className={`${card} p-6 space-y-3`}>
                  {details.map(([Icon, text]) => (
                    <p key={text} className="flex gap-3 text-foreground">
                      <Icon className="w-5 h-5 flex-shrink-0 text-glow-cyan" aria-hidden="true" />
                      <span>{text}</span>
                    </p>
                  ))}
                </div>

                {notes.length > 0 && (
                  <div className={`${card} p-6 space-y-2 text-[15px] text-muted-foreground`}>
                    {notes.map(([label, text]) => (
                      <p key={label}><strong className="text-glow-cyan font-medium">{label}:</strong> {text}</p>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {booking ? (
              <div className={`mt-8 ${card} px-6 py-8 text-center`}>
                {booking.paid ? (
                  <>
                    <Check className="mx-auto w-10 h-10 text-glow-cyan" aria-hidden="true" />
                    <h2 className="mt-3 font-display text-3xl text-glow-subtle">You&rsquo;re booked, {booking.name.split(' ')[0]}!</h2>
                    <p className="mt-3 text-muted-foreground">
                      {booking.quantity === 1 ? '1 place' : `${booking.quantity} places`} · {money(booking.amount)} NZD paid.
                      {booking.email ? (
                        <> A confirmation has been sent to <strong className="text-foreground">{booking.email}</strong>.</>
                      ) : null}
                    </p>
                    <p className="mt-2 text-muted-foreground">See you in the forest 🌿</p>
                  </>
                ) : (
                  <>
                    <Loader2 className="mx-auto w-8 h-8 animate-spin text-glow-cyan" aria-hidden="true" />
                    <p className="mt-3 text-muted-foreground">
                      We&rsquo;re waiting for the payment to be confirmed. Please refresh this page in a minute.
                      If you were charged and still see this, email innerlightyuki@gmail.com.
                    </p>
                  </>
                )}
              </div>
            ) : !open ? (
              <p className={`mt-8 ${card} px-6 py-6 text-center text-muted-foreground`}>Bookings for this event have closed.</p>
            ) : full ? (
              <p className={`mt-8 ${card} px-6 py-6 text-center text-muted-foreground`}>
                Sorry, this event is full. To join a waiting list, email innerlightyuki@gmail.com.
              </p>
            ) : (
              <form onSubmit={submit} noValidate className={`mt-8 ${card} px-6 py-7 space-y-5`}>
                <div className="flex items-baseline justify-between gap-3 flex-wrap">
                  <h2 className="font-display text-3xl text-glow-subtle">Book your place</h2>
                  <p className={`text-sm font-medium ${placesLeft <= 3 ? 'text-amber-300' : 'text-muted-foreground'}`}>
                    {placesLeft} of {event.capacity} places left
                  </p>
                </div>

                <div>
                  <p className="font-medium text-foreground">How many people?</p>
                  <p className="text-sm text-muted-foreground">Coming with friends or family? Book for them too and pay {money(event.groupPrice)} each.</p>
                  <div className="mt-3 flex items-center gap-5">
                    <button type="button" onClick={() => setQuantity((n) => Math.max(1, n - 1))} disabled={quantity <= 1}
                      aria-label="One fewer person" className={roundButton}>&minus;</button>
                    <span className="min-w-[5rem] text-center" aria-live="polite">
                      <span className="block font-display text-3xl text-foreground">{quantity}</span>
                      <span className="block text-sm text-muted-foreground">{quantity === 1 ? 'person' : 'people'}</span>
                    </span>
                    <button type="button" onClick={() => setQuantity((n) => Math.min(maxNow, n + 1))} disabled={quantity >= maxNow}
                      aria-label="One more person" className={roundButton}>+</button>
                  </div>
                </div>

                <label className="block">
                  <span className="block text-sm mb-1.5 text-muted-foreground">Your name</span>
                  <input value={name} onChange={(e) => { setName(e.target.value); setError(''); }} maxLength={80}
                    autoComplete="name" placeholder="e.g. Sarah Jones" className={inputClass} />
                </label>
                <label className="block">
                  <span className="block text-sm mb-1.5 text-muted-foreground">Email</span>
                  <input type="email" inputMode="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(''); }}
                    maxLength={200} autoComplete="email" placeholder="e.g. sarah@example.com" className={inputClass} />
                </label>
                <label className="block">
                  <span className="block text-sm mb-1.5 text-muted-foreground">Phone</span>
                  <input type="tel" inputMode="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setError(''); }} maxLength={40}
                    autoComplete="tel" placeholder="e.g. 021 123 4567" className={inputClass} />
                </label>
                <p className="-mt-2 text-xs text-muted-foreground">
                  Please give an email or a phone number (at least one). Your booking confirmation is emailed to you:
                  to the email above, or to the one you enter on the payment page.
                </p>
                {quantity > 1 && (
                  <label className="block">
                    <span className="block text-sm mb-1.5 text-muted-foreground">Who is coming with you? (optional)</span>
                    <input value={guestNames} onChange={(e) => setGuestNames(e.target.value)} maxLength={300}
                      placeholder="e.g. Tom and Lily" className={inputClass} />
                  </label>
                )}

                <div className="rounded-xl px-4 py-3 flex items-center justify-between bg-glow-cyan/10 border border-glow-cyan/20">
                  <span className="text-muted-foreground">{quantity} × {money(each)}</span>
                  <span className="font-display text-2xl text-glow-cyan">{money(total)} NZD</span>
                </div>

                {error && <p className="text-sm text-center text-red-400" role="alert">{error}</p>}

                <button type="submit" disabled={sending}
                  className="w-full rounded-xl text-base font-medium flex items-center justify-center gap-2 disabled:opacity-60
                    bg-glow-cyan/20 border border-glow-cyan/40 text-glow-cyan hover:bg-glow-cyan/30 hover:box-glow transition-all"
                  style={{ minHeight: 52, padding: '14px 16px' }}>
                  {sending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  {sending ? 'Opening secure payment…' : `Pay ${money(total)} and book`}
                </button>
                <p className="text-xs text-center text-muted-foreground">
                  You&rsquo;ll pay by card on Stripe&rsquo;s secure page. Questions? Email innerlightyuki@gmail.com
                </p>
              </form>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
