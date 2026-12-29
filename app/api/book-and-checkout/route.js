import { NextResponse, after } from 'next/server';
import { auth } from '@/auth';
import Stripe from 'stripe';
import dbConnect from '@/lib/mongodb';
import Booking from '@/lib/models/Booking';
import Coupon from '@/lib/models/Coupon';
import { sendAdminNewBookingNotification } from '@/lib/email';
import { inferDayFromClassName, getCapacityForSlot, getClassTimeForDay, isClassBreakDate } from '@/lib/class-schedule';
import { calculateClassBookingTotal } from '@/lib/pricing';

function getDayRange(classDateInput) {
  const d = new Date(classDateInput);
  const dayStart = new Date(d);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(d);
  dayEnd.setHours(23, 59, 59, 999);
  return { dayStart, dayEnd };
}

async function findDuplicateBooking({ userEmail, classDate, classTime }) {
  const { dayStart, dayEnd } = getDayRange(classDate);
  return Booking.findOne({
    userEmail: String(userEmail || '').toLowerCase().trim(),
    classDate: { $gte: dayStart, $lte: dayEnd },
    classTime,
    status: { $ne: 'cancelled' },
    paymentStatus: { $nin: ['failed', 'canceled', 'refunded'] },
  }).lean();
}

async function checkCapacity(className, classDate, classTime) {
  const slotDay = inferDayFromClassName(className);
  const capacity = slotDay ? getCapacityForSlot(slotDay) : null;
  if (capacity === null) return null; // unlimited
  const { dayStart, dayEnd } = getDayRange(classDate);
  const count = await Booking.countDocuments({
    classDate: { $gte: dayStart, $lte: dayEnd },
    classTime,
    status: { $ne: 'cancelled' },
    paymentStatus: { $nin: ['failed', 'canceled', 'refunded'] },
  });
  if (count >= capacity) return capacity; // returns limit as signal that it's full
  return null; // not full
}

// Check for Stripe key at module load time
const hasStripeKey = process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.startsWith('sk_');

let stripe = null;
if (hasStripeKey) {
  stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
}

/**
 * Book and Checkout Endpoint
 * 
 * Creates a booking and immediately initiates Stripe checkout.
 * This is used for the Wednesday Classes booking flow.
 * 
 * POST /api/book-and-checkout
 * Body: {
 *   className: string,
 *   classDate: string (ISO date) - for single date booking,
 *   selectedDates: string[] - for multi-date booking,
 *   classTime: string,
 *   location: string,
 *   amount: number,
 *   userName?: string,
 *   userEmail?: string (optional - uses session email if not provided)
 * }
 */
export async function POST(request) {
  console.log('=== /api/book-and-checkout called ===');
  
  try {
    // Check for Stripe key
    console.log('Checking Stripe config - hasStripeKey:', hasStripeKey);
    
    if (!hasStripeKey || !stripe) {
      console.error('Stripe secret key not configured');
      return NextResponse.json(
        { error: 'Payment system not configured. Please set STRIPE_SECRET_KEY in environment variables.' },
        { status: 500 }
      );
    }

    // Check authentication - user must be logged in to book
    console.log('Getting session...');
    let session;
    try {
      session = await auth();
      console.log('Session obtained, user:', session?.user?.email);
    } catch (authError) {
      console.error('Auth error:', authError);
      return NextResponse.json(
        { error: 'Authentication error. Please sign in again.', requireAuth: true },
        { status: 401 }
      );
    }
    
    if (!session?.user?.email) {
      console.log('No session user email - requiring auth');
      return NextResponse.json(
        { error: 'Please sign in to book a class', requireAuth: true },
        { status: 401 }
      );
    }
    
    const body = await request.json();
    console.log('Request body received:', body);
    const {
      className,
      classDate,
      selectedDates,
      classTime,
      location,
      amount,
      notes,
      bookingType,
      couponCode
    } = body;

    // Validate required fields
    if (!className || !classTime || !location) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    // No classes during a break
    const requestedDates = (Array.isArray(selectedDates) && selectedDates.length > 0) ? selectedDates : [classDate];
    if (requestedDates.some((d) => d && isClassBreakDate(d))) {
      return NextResponse.json(
        { error: 'Classes are on a break on that date. Please choose another date.' },
        { status: 400 }
      );
    }

    // Price is always derived server-side from the canonical price table — never trust the client-supplied amount
    const numClasses = (selectedDates && Array.isArray(selectedDates) && selectedDates.length > 0)
      ? selectedDates.length
      : 1;
    const serverAmount = calculateClassBookingTotal(numClasses);

    // Validate coupon if provided
    let validatedAmount = serverAmount;
    let appliedCoupon = null;

    if (couponCode) {
      const couponResult = await validateAndApplyCoupon(couponCode, serverAmount, numClasses);
      if (couponResult.error) {
        return NextResponse.json({ error: couponResult.error }, { status: 400 });
      }
      validatedAmount = couponResult.finalAmount;
      appliedCoupon = couponResult.coupon;
    }

    // Handle multi-date booking
    if (selectedDates && Array.isArray(selectedDates) && selectedDates.length > 0) {
      return await handleMultiDateBooking({
        selectedDates,
        className,
        classTime,
        location,
        amount: validatedAmount,
        notes,
        session,
        stripe,
        couponCode: appliedCoupon?.code,
      });
    }

    // Handle single date booking (original logic)
    if (!classDate) {
      return NextResponse.json(
        { error: 'Missing class date' },
        { status: 400 }
      );
    }

    // Handle "interested" type - just save without payment
    if (bookingType === 'interested') {
      await dbConnect();
      
      const booking = new Booking({
        userId: session.user.id,
        userEmail: session.user.email,
        userName: session.user.name || 'Guest',
        className,
        classDate: new Date(classDate),
        classTime,
        location,
        amount: 0,
        notes: notes || '',
        status: 'interested',
        paymentStatus: 'none',
      });

      await booking.save();

      console.log(`Interested booking created: ${booking._id}`);

      after(sendAdminNewBookingNotification({
        kind: 'interested',
        bookingId: booking._id.toString(),
        userName: booking.userName,
        userEmail: booking.userEmail,
        className: booking.className,
        classDate: new Date(booking.classDate).toLocaleDateString('en-NZ', {
          weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
        }),
        classTime: booking.classTime,
        location: booking.location,
        notes: booking.notes,
      }).catch(err => console.error('Failed to send admin interest notification email:', err)));

      return NextResponse.json({
        success: true,
        bookingId: booking._id.toString(),
        message: 'Interest registered successfully',
        interested: true,
      });
    }

    // Handle "book" type - create booking and initiate payment
    await dbConnect();

    // Use user info from session
    const userEmailAddress = session.user.email;
    const userNameValue = session.user.name || 'Guest';
    const userId = session.user.id;

    const duplicateBooking = await findDuplicateBooking({
      userEmail: userEmailAddress,
      classDate,
      classTime,
    });

    if (duplicateBooking) {
      return NextResponse.json(
        {
          error: 'You already booked this class session. Duplicate booking is not allowed.',
          duplicate: {
            bookingId: duplicateBooking._id.toString(),
            classDate: duplicateBooking.classDate,
            classTime: duplicateBooking.classTime,
            status: duplicateBooking.status,
            paymentStatus: duplicateBooking.paymentStatus,
          },
        },
        { status: 409 }
      );
    }

    // Capacity check for Bella Vista classes
    const fullCapacity = await checkCapacity(className, classDate, classTime);
    if (fullCapacity !== null) {
      return NextResponse.json(
        { error: `This class is fully booked (max ${fullCapacity} students). Please choose a different date.` },
        { status: 409 }
      );
    }

    // Create the booking
    const booking = new Booking({
      userId: userId,
      userEmail: userEmailAddress,
      userName: userNameValue,
      className,
      classDate: new Date(classDate),
      classTime,
      location,
      amount: parseFloat(validatedAmount),
      notes: notes || '',
      status: 'pending',
      paymentStatus: 'pending',
    });

    await booking.save();

    console.log(`Booking created: ${booking._id}`);

    // Create Stripe PaymentIntent (for embedded Stripe Elements - no redirect)
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(parseFloat(validatedAmount) * 100),
      currency: 'nzd',
      automatic_payment_methods: {
        enabled: true,
      },
      metadata: {
        bookingId: booking._id.toString(),
        userEmail: userEmailAddress,
        userName: userNameValue,
        className,
        classDate,
        classTime,
        location,
      },
      description: `Yoga class booking: ${className} on ${new Date(classDate).toLocaleDateString()}`,
      receipt_email: userEmailAddress,
    });

    // Update booking with payment intent ID
    booking.paymentIntentId = paymentIntent.id;
    booking.paymentStatus = 'processing';
    await booking.save();

    console.log(`Payment intent created: ${paymentIntent.id} for booking: ${booking._id}`);

    // Return client secret for embedded Stripe Elements
    return NextResponse.json({
      success: true,
      bookingId: booking._id.toString(),
      clientSecret: paymentIntent.client_secret,
      amount: parseFloat(validatedAmount),
      message: 'Booking created. Proceed to embedded payment form.',
    });

  } catch (error) {
    console.error('Error in book-and-checkout:', error);
    
    // Handle specific Stripe errors
    if (error.type === 'StripeCardError') {
      return NextResponse.json(
        { error: `Card error: ${error.message}` },
        { status: 400 }
      );
    }
    
    if (error.type === 'StripeInvalidRequestError') {
      console.error('Invalid Stripe request:', error);
      return NextResponse.json(
        { error: 'Invalid payment configuration. Please check your Stripe keys.' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { error: `Failed to create booking: ${error.message}` },
      { status: 500 }
    );
  }
}

/**
 * Handle multi-date booking - creates multiple bookings and initiates single Stripe checkout
 */
async function handleMultiDateBooking({ selectedDates, className, classTime, location, amount, notes, session, stripe, couponCode }) {
  console.log('=== Handling multi-date booking ===');
  console.log('Selected dates:', selectedDates);
  console.log('Total amount:', amount);
  console.log('Coupon code:', couponCode);
  
  try {
    await dbConnect();
    
    const userEmailAddress = session.user.email;
    const userNameValue = session.user.name || 'Guest';
    const userId = session.user.id;
    
    // Create bookings for each selected date
    const bookings = [];
    const pricePerClass = amount / selectedDates.length;
    
    for (const date of selectedDates) {
      const duplicateBooking = await findDuplicateBooking({
        userEmail: userEmailAddress,
        classDate: date,
        classTime,
      });

      if (duplicateBooking) {
        return NextResponse.json(
          {
            error: 'You already booked one of the selected class sessions. Duplicate booking is not allowed.',
            duplicate: {
              bookingId: duplicateBooking._id.toString(),
              classDate: duplicateBooking.classDate,
              classTime: duplicateBooking.classTime,
              status: duplicateBooking.status,
              paymentStatus: duplicateBooking.paymentStatus,
            },
          },
          { status: 409 }
        );
      }

      // Capacity check for Bella Vista classes
      const fullCap = await checkCapacity(className, date, classTime);
      if (fullCap !== null) {
        return NextResponse.json(
          { error: `The class on ${new Date(date).toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long' })} is fully booked (max ${fullCap} students). Please deselect that date.` },
          { status: 409 }
        );
      }

      const booking = new Booking({
        userId: userId,
        userEmail: userEmailAddress,
        userName: userNameValue,
        className,
        classDate: new Date(date),
        classTime,
        location,
        amount: pricePerClass,
        notes: notes || '',
        status: 'pending',
        paymentStatus: 'pending',
      });
      
      await booking.save();
      bookings.push(booking);
      console.log(`Booking created for ${date}: ${booking._id}`);
    }
    
    // Create a single Stripe PaymentIntent for all bookings (embedded - no redirect)
    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(amount * 100),
      currency: 'nzd',
      automatic_payment_methods: {
        enabled: true,
      },
      metadata: {
        bookingIds: bookings.map(b => b._id.toString()).join(','),
        userEmail: userEmailAddress,
        userName: userNameValue,
        className,
        selectedDates: selectedDates.join(','),
        classTime,
      },
      description: `${className} - ${selectedDates.length} classes`,
      receipt_email: userEmailAddress,
    });

    // Update all bookings with payment intent ID
    for (const booking of bookings) {
      booking.paymentIntentId = paymentIntent.id;
      booking.paymentStatus = 'processing';
      await booking.save();
    }

    console.log(`Payment intent created: ${paymentIntent.id} for ${bookings.length} multi-date bookings`);

    // Return client secret for embedded Stripe Elements
    return NextResponse.json({
      success: true,
      bookingIds: bookings.map(b => b._id.toString()),
      clientSecret: paymentIntent.client_secret,
      amount: amount,
      message: `${bookings.length} bookings created. Proceed to embedded payment form.`,
    });
    
  } catch (error) {
    console.error('Error in handleMultiDateBooking:', error);
    return NextResponse.json(
      { error: `Failed to create multi-date booking: ${error.message}` },
      { status: 500 }
    );
  }
}

/**
 * Validate and apply coupon
 * Returns the validated amount after applying coupon discount
 */
async function validateAndApplyCoupon(code, originalAmount, numClasses) {
  console.log('=== Validating coupon:', code);
  
  try {
    await dbConnect();
    
    // Find the coupon
    const coupon = await Coupon.findOne({ code: code.toUpperCase().trim() });
    
    if (!coupon) {
      return { error: 'Invalid coupon code' };
    }
    
    // Check if coupon is active
    if (!coupon.active) {
      return { error: 'This coupon is no longer active' };
    }
    
    // Check if coupon has expired
    const now = new Date();
    if (coupon.validUntil && now > new Date(coupon.validUntil)) {
      return { error: 'This coupon has expired' };
    }
    
    // Check if coupon is not yet valid
    if (coupon.validFrom && now < new Date(coupon.validFrom)) {
      return { error: 'This coupon is not yet valid' };
    }
    
    // Check max uses
    if (coupon.maxUses !== null && coupon.currentUses >= coupon.maxUses) {
      return { error: 'This coupon has reached its maximum number of uses' };
    }
    
    // Check minimum classes requirement
    if (coupon.minClasses && numClasses < coupon.minClasses) {
      return { error: `This coupon requires at least ${coupon.minClasses} class(es)` };
    }
    
    // Calculate discount
    let discount = 0;
    if (coupon.discountType === 'percentage') {
      discount = originalAmount * (coupon.discountValue / 100);
    } else {
      discount = coupon.discountValue;
    }
    
    // Ensure discount doesn't exceed original amount
    const finalAmount = Math.max(0, originalAmount - discount);
    
    // Increment coupon usage
    coupon.currentUses += 1;
    await coupon.save();
    
    console.log(`Coupon applied: ${code}, discount: $${discount.toFixed(2)}, final: $${finalAmount.toFixed(2)}`);
    
    return {
      coupon: {
        code: coupon.code,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
      },
      finalAmount,
    };
    
  } catch (error) {
    console.error('Error validating coupon:', error);
    return { error: 'Failed to validate coupon' };
  }
}

