import mongoose from 'mongoose';

// One booking for an event in lib/events.js (no login needed).
// 'pending' while the person is on Stripe's payment page; it holds their places
// for 30 minutes, then the checkout expires.
// 'reserved': places Yuki holds for someone who hasn't paid yet (added in
// /admin/events). They count as taken until she marks them paid or cancels.
const EventRegistrationSchema = new mongoose.Schema(
  {
    eventSlug: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    // Email or phone, at least one. Without an email, the one given on Stripe's
    // payment page is saved here when the payment is confirmed.
    email: { type: String, trim: true, lowercase: true, default: '', maxlength: 200 },
    phone: { type: String, trim: true, default: '', maxlength: 40 },
    quantity: { type: Number, required: true, min: 1, max: 10 },
    // Names of friends / family coming too (free text)
    guestNames: { type: String, trim: true, default: '', maxlength: 300 },
    // NZD
    amount: { type: Number, required: true },
    status: { type: String, enum: ['pending', 'reserved', 'paid', 'expired', 'cancelled'], default: 'pending', index: true },
    // Paid to Yuki directly (cash / bank transfer), not on Stripe
    paidOffline: { type: Boolean, default: false },
    // Yuki's own note on a reservation, e.g. 'pays cash on the day'
    note: { type: String, trim: true, default: '', maxlength: 300 },
    stripeSessionId: { type: String, index: true },
    paidAt: { type: Date },
    // A reservation released because the person paid online
    cancelledAt: { type: Date },
  },
  { timestamps: true }
);

export default mongoose.models.EventRegistration || mongoose.model('EventRegistration', EventRegistrationSchema);
