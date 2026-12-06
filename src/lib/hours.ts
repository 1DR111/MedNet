/**
 * Live "open now" status from a facility's structured opening hours.
 *
 * Opening hours are stored in West Africa Time, so the current weekday and
 * time are always read in `Africa/Lagos`, whatever timezone the browser or
 * the server is in. Everything here is pure: the clock is a parameter.
 */

import type { Facility, OpeningHoursMap, WeekdayKey } from '@/types/database';

/** The days in calendar order, Monday first. */
export const WEEKDAY_KEYS: readonly WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const WEEKDAY_LABELS: Record<WeekdayKey, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

const MINUTES_PER_DAY = 24 * 60;

/** What a patient needs to know about a facility's hours right now. */
export interface FacilityOpenStatus {
  /** `true` open, `false` closed, `null` when there are no structured hours to tell. */
  isOpen: boolean | null;
  /** "Open 24/7", "Open now", "Closed", or the free-text hours as a fallback. */
  statusLabel: string;
  /** "Closes 9:00 PM", "Opens 8:00 AM Mon", "Call to confirm hours". */
  detailLabel: string;
  /** Patients reported it closed in the last day although it is listed as open. */
  hasClosedCaution: boolean;
  /** `structured`: computed from real hours. `fallback`: free text only. */
  confidence: 'structured' | 'fallback';
}

/* -------------------------------------------------------------------------- */
/*                          West Africa Time, right now                       */
/* -------------------------------------------------------------------------- */

const WAT_FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Lagos',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** The weekday and minutes since midnight in West Africa Time at `now`. */
export function watClock(now: Date): { weekday: WeekdayKey; minutes: number } {
  let weekday: WeekdayKey = 'mon';
  let hour = 0;
  let minute = 0;
  for (const part of WAT_FORMAT.formatToParts(now)) {
    if (part.type === 'weekday') {
      const key = part.value.slice(0, 3).toLowerCase() as WeekdayKey;
      if (WEEKDAY_KEYS.includes(key)) weekday = key;
    } else if (part.type === 'hour') {
      hour = Number(part.value) % 24;
    } else if (part.type === 'minute') {
      minute = Number(part.value);
    }
  }
  return { weekday, minutes: hour * 60 + minute };
}

/* -------------------------------------------------------------------------- */
/*                                Parsing hours                               */
/* -------------------------------------------------------------------------- */

/** `"08:30"` as minutes since midnight; `null` when it is not a time. `"24:00"` is midnight. */
function parseTime(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return null;
  return hours * 60 + minutes;
}

/** `510` reads as `8:30 AM`; `1260` as `9:00 PM`. */
export function formatClockTime(minutesSinceMidnight: number): string {
  const total = ((minutesSinceMidnight % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

/**
 * One day's opening as minutes since that day's midnight. `end` is greater
 * than `start` and runs past 1440 when the facility closes after midnight.
 */
interface DaySlot {
  start: number;
  end: number;
}

/** The day's slot, or `null` when the day is closed, missing or unreadable. */
function slotFor(hours: OpeningHoursMap, day: WeekdayKey): DaySlot | null {
  const entry = hours[day];
  if (!entry || typeof entry !== 'object') return null;
  const start = parseTime(entry.open);
  const close = parseTime(entry.close);
  if (start === null || close === null) return null;
  // A close at or before the opening time is on the next day (20:00 to 06:00).
  return { start, end: close > start ? close : close + MINUTES_PER_DAY };
}

/** True when the map has at least one day with readable hours. */
function hasStructuredHours(hours: OpeningHoursMap | null | undefined): hours is OpeningHoursMap {
  if (!hours || typeof hours !== 'object') return false;
  return WEEKDAY_KEYS.some((day) => slotFor(hours, day) !== null);
}

function dayAt(start: WeekdayKey, offset: number): WeekdayKey {
  const index = (WEEKDAY_KEYS.indexOf(start) + offset + 7 * 2) % 7;
  return WEEKDAY_KEYS[index]!;
}

/* -------------------------------------------------------------------------- */
/*                                 Open status                                */
/* -------------------------------------------------------------------------- */

/**
 * Whether a facility is open at `now`, in West Africa Time.
 *
 * - Open 24/7: always open.
 * - Structured `opening_hours`: open when the current time falls in today's
 *   slot (or in yesterday's, for a facility that closes after midnight);
 *   otherwise closed, with the next opening found up to seven days ahead.
 * - Neither: unknown, and the free-text hours are shown with a prompt to call.
 *
 * `recentClosedReportCount` is how many patients reported the facility closed
 * during listed hours in the last day; it only raises a caution while the
 * listing says open (or cannot tell).
 */
export function computeFacilityOpenStatus(
  facility: Pick<Facility, 'is_open_24_7' | 'opening_hours' | 'operating_hours'>,
  recentClosedReportCount = 0,
  now: Date = new Date(),
): FacilityOpenStatus {
  const hasReports = recentClosedReportCount > 0;

  if (facility.is_open_24_7) {
    return {
      isOpen: true,
      statusLabel: 'Open 24/7',
      detailLabel: 'Open 24 hours daily',
      hasClosedCaution: hasReports,
      confidence: 'structured',
    };
  }

  const hours = facility.opening_hours;
  if (!hasStructuredHours(hours)) {
    return {
      isOpen: null,
      statusLabel: facility.operating_hours?.trim() || 'Hours unconfirmed',
      detailLabel: 'Call to confirm hours',
      hasClosedCaution: hasReports,
      confidence: 'fallback',
    };
  }

  const { weekday, minutes } = watClock(now);

  // Still inside yesterday's slot, for a facility that closes after midnight.
  const yesterday = slotFor(hours, dayAt(weekday, -1));
  const today = slotFor(hours, weekday);
  const openUntil =
    yesterday && yesterday.end > MINUTES_PER_DAY && minutes < yesterday.end - MINUTES_PER_DAY
      ? yesterday.end - MINUTES_PER_DAY
      : today && minutes >= today.start && minutes < today.end
        ? today.end
        : null;

  if (openUntil !== null) {
    return {
      isOpen: true,
      statusLabel: 'Open now',
      detailLabel: `Closes ${formatClockTime(openUntil)}`,
      hasClosedCaution: hasReports,
      confidence: 'structured',
    };
  }

  // Closed: the next opening, later today or on one of the next seven days.
  let detailLabel = 'Call to confirm hours';
  if (today && minutes < today.start) {
    detailLabel = `Opens ${formatClockTime(today.start)}`;
  } else {
    for (let offset = 1; offset <= 7; offset++) {
      const day = dayAt(weekday, offset);
      const slot = slotFor(hours, day);
      if (slot) {
        detailLabel = `Opens ${formatClockTime(slot.start)} ${WEEKDAY_LABELS[day]}`;
        break;
      }
    }
  }

  return {
    isOpen: false,
    statusLabel: 'Closed',
    detailLabel,
    hasClosedCaution: false,
    confidence: 'structured',
  };
}

/* -------------------------------------------------------------------------- */
/*                               Weekly schedule                              */
/* -------------------------------------------------------------------------- */

/** One line of the weekly schedule: a run of days that keep the same hours. */
export interface ScheduleRow {
  /** "Mon to Sat", "Sun", or "Every day". */
  days: string;
  /** "8:00 AM to 9:00 PM", or "Closed". */
  hours: string;
  /** Whether today (in West Africa Time) falls in this row. */
  includesToday: boolean;
}

/**
 * The week as a few readable rows, joining neighbouring days with the same
 * hours: "Mon to Sat · 8:00 AM to 9:00 PM", "Sun · Closed". Empty when the
 * facility has no structured hours.
 */
export function describeWeeklySchedule(
  hours: OpeningHoursMap | null | undefined,
  now: Date = new Date(),
): ScheduleRow[] {
  if (!hasStructuredHours(hours)) return [];
  const today = watClock(now).weekday;

  const rows: { first: WeekdayKey; last: WeekdayKey; hours: string; includesToday: boolean }[] = [];
  for (const day of WEEKDAY_KEYS) {
    const slot = slotFor(hours, day);
    const text = slot
      ? `${formatClockTime(slot.start)} to ${formatClockTime(slot.end)}`
      : 'Closed';
    const previous = rows[rows.length - 1];
    if (previous && previous.hours === text) {
      previous.last = day;
      previous.includesToday ||= day === today;
    } else {
      rows.push({ first: day, last: day, hours: text, includesToday: day === today });
    }
  }

  return rows.map((row) => ({
    days:
      row.first === 'mon' && row.last === 'sun'
        ? 'Every day'
        : row.first === row.last
          ? WEEKDAY_LABELS[row.first]
          : `${WEEKDAY_LABELS[row.first]} to ${WEEKDAY_LABELS[row.last]}`,
    hours: row.hours,
    includesToday: row.includesToday,
  }));
}

/**
 * The status as one badge-sized string: "Open 24/7", "Open now · Closes
 * 10:00 PM" or "Closed · Opens 8:00 AM". `null` when the hours are not
 * structured, since there is no live status to state.
 */
export function formatOpenStatus(status: FacilityOpenStatus): string | null {
  if (status.isOpen === null) return null;
  if (status.statusLabel === 'Open 24/7') return status.statusLabel;
  return `${status.statusLabel} · ${status.detailLabel}`;
}
