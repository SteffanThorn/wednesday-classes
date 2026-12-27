import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { auth } from '@/auth';
import dbConnect from '@/lib/mongodb';
import EventRegistration from '@/lib/models/EventRegistration';
import { getEvent, totalPrice } from '@/lib/events';

async function requireAdmin() {
  const session = await auth();
  return session?.user?.role === 'admin';
}

/**
 * PATCH /api/admin/events/:id — admin only: a reservation was paid to Yuki
 * directly (cash / bank transfer). Body: { action: 'markPaid', amount? }
 */
export async function PATCH(request, { params }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const body = await request.json().catch(() => ({}));
  if (body?.action !== 'markPaid') return NextResponse.json({ error: 'Unknown action' }, { status: 400 });

  await dbConnect();
  const reg = await EventRegistration.findOne({ _id: id, status: 'reserved' });
  if (!reg) return NextResponse.json({ error: '找不到这条预留 / Reservation not found' }, { status: 404 });

  const event = getEvent(reg.eventSlug);
  const custom = Number(body?.amount);
  reg.amount = Number.isFinite(custom) && custom >= 0
    ? Math.round(custom * 100) / 100
    : (event ? totalPrice(event, reg.quantity) : reg.amount);
  reg.status = 'paid';
  reg.paidOffline = true;
  reg.paidAt = new Date();
  await reg.save();
  return NextResponse.json({ success: true });
}

/** DELETE /api/admin/events/:id — admin only: cancel a reservation, so its places go back. */
export async function DELETE(_request, { params }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  await dbConnect();
  // Only reservations: paid bookings are never deleted from here
  const result = await EventRegistration.deleteOne({ _id: id, status: 'reserved' });
  if (result.deletedCount === 0) return NextResponse.json({ error: '找不到这条预留 / Reservation not found' }, { status: 404 });
  return NextResponse.json({ success: true });
}
