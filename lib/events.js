// Paid one-off events (not regular classes). Add a new entry here for each event.

export const EVENTS = {
  'awaken-your-senses': {
    slug: 'awaken-your-senses',
    title: 'Awaken Your Senses',
    subtitle: 'Forest Yoga & Mindfulness',
    // Shown on Stripe's payment page and in emails
    shortName: 'Awaken Your Senses – Forest Yoga (Sat 16 Jan 2027)',
    zhName: '森林瑜伽',
    dateLabel: 'Saturday 16 January 2027',
    zhDateLabel: '2027年1月16日（周六）',
    timeLabel: '9:30 – 11:00 am · 90 minutes',
    zhTimeLabel: '上午 9:30 – 11:00 · 90 分钟',
    location: 'McCrae’s Bush, Ashhurst',
    level: 'All welcome. No yoga experience needed.',
    meetingPoint: 'We’ll meet at McCrae’s Bush, Ashhurst.',
    whatToBring: 'Please bring your yoga mat. No mat? Just let us know before the day.',
    weatherPolicy: 'If the weather isn’t suitable, we’ll move to the next Saturday (23 January 2027), or you can choose a full refund.',
    // New file name when the poster changes, so nobody sees a cached old one
    poster: '/events/awaken-your-senses-2027-v2.jpg',
    // Registration closes once this many places are paid for (or held at checkout)
    capacity: 10,
    // Most places one person can pay for at once
    maxPerBooking: 4,
    // NZD per person: $29.90, or $25 each for 2 or more
    singlePrice: 29.9,
    groupPrice: 25,
    // Last moment payment is accepted (NZ time, 9:30am on the day)
    closesAt: '2027-01-15T20:30:00Z',
  },
};

export function getEvent(slug) {
  return EVENTS[slug] || null;
}

/** True while bookings are still accepted. */
export function isBookingOpen(event) {
  return Date.now() < new Date(event.closesAt).getTime();
}

/** Price per person for a booking of `quantity` people. */
export function pricePerPerson(event, quantity) {
  return quantity >= 2 ? event.groupPrice : event.singlePrice;
}

export function totalPrice(event, quantity) {
  // Rounded to cents so prices like 29.9 don't pick up floating-point dust
  return Math.round(pricePerPerson(event, quantity) * quantity * 100) / 100;
}
