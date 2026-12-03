import mongoose from 'mongoose';

// One paid booking for an event in lib/events.js (no login needed).
// 'pending' while the person is on Stripe's payment page; it holds their places
// for 30 minutes, then the checkout expires.
const EventRegistrationSchema = new mongoose.Schema(
  {
    eventSlug: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 200 },
    phone: { type: String, trim: true, default: '', maxlength: 40 },
    quantity: { type: Number, required: true, min: 1, max: 10 },
    // Names of friends / family coming too (free text)
    guestNames: { type: String, trim: true, default: '', maxlength: 300 },
    // NZD
    amount: { type: Number, required: true },
    status: { type: String, enum: ['pending', 'paid', 'expired'], default: 'pending', index: true },
    stripeSessionId: { type: String, index: true },
    paidAt: { type: Date },
  },
  { timestamps: true }
);

export default mongoose.models.EventRegistration || mongoose.model('EventRegistration', EventRegistrationSchema);
