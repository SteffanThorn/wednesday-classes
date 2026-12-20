import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import dbConnect from '@/lib/mongodb';
import User from '@/lib/models/User';
import ClassAttendance from '@/lib/models/ClassAttendance';
import Payment from '@/lib/models/Payment';

/**
 * GET /api/me/classes — the logged-in student's own classes:
 * remaining class credits, classes attended, and class packs bought.
 */
export async function GET() {
  const session = await auth();
  if (!session?.user?.email) {
    return NextResponse.json({ error: 'Please sign in' }, { status: 401 });
  }

  await dbConnect();
  const email = session.user.email.toLowerCase().trim();
  const user = await User.findOne({ email }).select('classCredits').lean();
  if (!user) return NextResponse.json({ error: 'Account not found' }, { status: 404 });

  const [attended, packs] = await Promise.all([
    ClassAttendance.find({ userEmail: email, status: 'attended' })
      .sort({ classDate: -1 })
      .limit(100)
      .select('className classDate classTime location usedCredit')
      .lean(),
    Payment.find({ userId: user._id, type: 'package', status: 'paid' })
      .sort({ paidAt: -1 })
      .select('classes paidAt year')
      .lean(),
  ]);

  return NextResponse.json({
    success: true,
    classCredits: Math.max(0, user.classCredits || 0),
    attended: attended.map((a) => ({
      id: a._id.toString(),
      className: a.className,
      classDate: a.classDate,
      classTime: a.classTime,
      location: a.location || '',
      usedCredit: Boolean(a.usedCredit),
    })),
    packs: packs.map((p) => ({
      id: p._id.toString(),
      classes: p.classes,
      paidAt: p.paidAt || null,
      year: p.year || null,
    })),
  });
}
