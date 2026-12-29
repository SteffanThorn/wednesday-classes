// Maps each booking slot key to its weekday index (0=Sun … 6=Sat)
const SLOT_DAY_INDEX = {
  'wednesday-morning': 3,
  'thursday-evening': 4,
  'friday-morning': 5,
  'friday-afternoon': 5,
  'friday-evening': 5,
  'saturday-morning': 6,
  'saturday-afternoon': 6,
};

const DAY_TIME = {
  'wednesday-morning': '9:15 AM',
  'thursday-evening': '5:30 PM',
  'friday-morning': '10:30 AM',
  'friday-afternoon': '1:30 PM',
  'friday-evening': '6:00 PM',
  'saturday-morning': '10:30 AM',
  'saturday-afternoon': '1:30 PM',
};

const DAY_CUTOFF_HOUR = {
  'wednesday-morning': 9,
  'thursday-evening': 17,
  'friday-morning': 10,
  'friday-afternoon': 13,
  'friday-evening': 18,
  'saturday-morning': 10,
  'saturday-afternoon': 13,
};

const DAY_CLASS_NAME = {
  'wednesday-morning': 'Functional Integrative Yoga - Wednesday 9:15AM',
  'thursday-evening': 'Functional Integrative Yoga - Thursday 5:30PM',
  'friday-morning': 'Beginner Yoga - Friday 10:30AM',
  'friday-afternoon': 'Pilates Mat / Pilates Sculpt - Friday 1:30PM',
  'friday-evening': 'Functional Integrative Yoga - Friday 6:00PM',
  'saturday-morning': 'Beginner Yoga - Saturday 10:30AM',
  'saturday-afternoon': 'Pilates Mat / Pilates Sculpt - Saturday 1:30PM',
};

// Breaks with no classes (dates inclusive, NZ calendar dates). No class on
// these dates can be booked, and the booking calendar skips them.
// Add a new entry for each break.
export const CLASS_BREAKS = [
  {
    from: '2026-12-24',
    to: '2027-01-19',
    resumeLabelEn: 'Wednesday 20 January',
    resumeLabelZh: '1月20日（周三）',
  },
];

/** True if classes are on a break on this date ('YYYY-MM-DD' or anything Date can read). */
export function isClassBreakDate(dateInput) {
  const iso = typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)
    ? dateInput
    : normalizeToIsoDate(dateInput);
  if (!iso) return false;
  return CLASS_BREAKS.some((b) => iso >= b.from && iso <= b.to);
}

/** The break that's on now or coming up, to tell students about (null if none). */
export function getUpcomingClassBreak(now = new Date()) {
  const today = formatLocalIsoDate(now);
  return CLASS_BREAKS.find((b) => today <= b.to) || null;
}

// Max students per session — null means unlimited
export const SLOT_CAPACITY = {
  'thursday-evening': 8,
  'friday-morning': 8,
  'friday-afternoon': 6,
  'friday-evening': 8,
  'saturday-morning': 8,
  'saturday-afternoon': 6,
};

export function getCapacityForSlot(day) {
  return SLOT_CAPACITY[day] ?? null;
}

function normalizeToIsoDate(input) {
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().split('T')[0];
}

// Formats a Date using its LOCAL calendar components (not toISOString, which converts to
// UTC and can shift the date by a day). getAvailableDatesByDay runs in the visitor's
// browser, so "local" here is the student's own timezone (e.g. NZ) - the calendar day
// they actually see and pick. Converting through UTC first was silently rolling early
// morning NZ bookings back to the previous UTC day, which then failed the server's
// (UTC-based) isAllowedClassDate check for every payment method.
function formatLocalIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}


export function getClassNameForDay(day) {
  return DAY_CLASS_NAME[day] || 'Functional Integrative Yoga';
}

export function getClassTimeForDay(day) {
  return DAY_TIME[day] || '9:15 AM';
}

export function inferDayFromClassName(className = '') {
  const lower = className.toLowerCase();
  if (lower.includes('wednesday') && lower.includes('9:15')) return 'wednesday-morning';
  if (lower.includes('thursday') && lower.includes('5:30')) return 'thursday-evening';
  if (lower.includes('friday') && (lower.includes('10:30') || lower.includes('1030'))) return 'friday-morning';
  if (lower.includes('friday') && (lower.includes('1:30') || lower.includes('13:30') || lower.includes('130'))) return 'friday-afternoon';
  if (lower.includes('friday') && (lower.includes('6:00') || lower.includes('6pm') || lower.includes('18:00') || lower.includes('600'))) return 'friday-evening';
  if (lower.includes('saturday') && (lower.includes('10:30') || lower.includes('1030'))) return 'saturday-morning';
  if (lower.includes('saturday') && (lower.includes('1:30') || lower.includes('13:30') || lower.includes('130'))) return 'saturday-afternoon';
  // Fallback for old/generic class names
  if (lower.includes('wednesday')) return 'wednesday-morning';
  if (lower.includes('thursday')) return 'thursday-evening';
  if (lower.includes('friday')) return 'friday-morning';
  if (lower.includes('saturday')) return 'saturday-morning';
  return null;
}

export function isAllowedClassDate(day, dateInput) {
  const isoDate = normalizeToIsoDate(dateInput);
  if (!isoDate) return false;

  const dayIndex = SLOT_DAY_INDEX[day];
  if (dayIndex === undefined) return false;

  if (isClassBreakDate(isoDate)) return false;

  const d = new Date(isoDate);
  return d.getDay() === dayIndex;
}

export function getAvailableDatesByDay(day, weeksAhead = 12) {
  const dayIndex = SLOT_DAY_INDEX[day];
  if (dayIndex === undefined) return [];

  const dates = [];
  const today = new Date();
  const currentDay = today.getDay();
  const cutoffHour = DAY_CUTOFF_HOUR[day] ?? 0;

  let daysUntilTarget = (dayIndex - currentDay + 7) % 7;
  if (currentDay === dayIndex && today.getHours() >= cutoffHour) {
    daysUntilTarget = 7;
  }

  const startDate = new Date(today);
  startDate.setDate(today.getDate() + daysUntilTarget);

  // Skip weeks that fall in a break, still offering `weeksAhead` dates
  for (let i = 0; dates.length < weeksAhead && i < weeksAhead + 26; i++) {
    const date = new Date(startDate);
    date.setDate(startDate.getDate() + i * 7);
    const iso = formatLocalIsoDate(date);
    if (isClassBreakDate(iso)) continue;
    dates.push({
      date: iso,
      displayDate: date.toLocaleDateString('en-NZ', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }),
      fullDate: date.toLocaleDateString('en-NZ', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    });
  }

  return dates;
}
