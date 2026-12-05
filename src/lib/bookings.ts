/**
 * Prototype "Book a Visit" flow: a sample walk-in service catalog and demo
 * bookings kept in `localStorage` under `mednet_demo_bookings`.
 *
 * Nothing here talks to a payment provider, an API route or the database. A
 * booking exists only on the device that made it, for guests and signed-in
 * patients alike. Same storage pattern as `recents.ts`: `useSyncExternalStore`
 * with an in-memory fallback when storage is blocked.
 */

import { useSyncExternalStore } from 'react';
import { describeCoverage, type FacilityWithHMO } from '@/lib/facilities';
import type { FacilityType } from '@/types/database';

/* -------------------------------------------------------------------------- */
/*                                    Types                                   */
/* -------------------------------------------------------------------------- */

/** One walk-in service a patient can book at a facility. */
export interface FacilityServiceOption {
  id: string;
  name: string;
  /** Out-of-pocket price in Naira. */
  priceNgn: number;
  /** How long the visit usually takes, e.g. "About 30 min". */
  durationLabel: string;
  /** Whether an accepted HMO plan can cover this service. */
  hmoEligible: boolean;
}

export type DemoBookingStatus = 'paid' | 'hmo_covered' | 'cancelled';

/** A booking pass saved on this device. */
export interface DemoBooking {
  id: string;
  /** Short code the patient quotes at the front desk, e.g. `MN-4821`. */
  bookingCode: string;
  facilityId: string;
  facilityName: string;
  facilityAddress: string;
  facilityPhone: string;
  serviceName: string;
  /** Local calendar date, `YYYY-MM-DD`. */
  appointmentDate: string;
  /** Slot as shown to the patient, e.g. `Morning · 8:00 AM - 12:00 PM`. */
  timeSlot: string;
  /** What the patient paid; 0 for an HMO-covered visit. */
  amountNgn: number;
  /** MedNet's partner fee on a paid booking; 0 for an HMO-covered visit. */
  platformFeeNgn: number;
  status: DemoBookingStatus;
  /** `Card`, `Bank Transfer`, `USSD` or `HMO`. */
  paymentMethod: string;
  /** "AVON · Life Plus" for an HMO-covered visit. */
  hmoLabel?: string;
  patientName: string;
  patientPhone: string;
  /** ISO 8601 timestamp. */
  createdAt: string;
}

/* -------------------------------------------------------------------------- */
/*                               Service catalog                              */
/* -------------------------------------------------------------------------- */

type ServiceSeed = Omit<FacilityServiceOption, 'id'>;

/**
 * Sample walk-in services per facility category. These are prototype prices,
 * not prices a facility has confirmed; the UI says so wherever they show.
 */
const SERVICE_CATALOG: Record<FacilityType, readonly ServiceSeed[]> = {
  hospital: [
    { name: 'General Consultation', priceNgn: 5_000, durationLabel: 'About 30 min', hmoEligible: true },
    { name: 'Malaria & Typhoid Panel', priceNgn: 6_000, durationLabel: 'About 20 min', hmoEligible: true },
    { name: 'Basic Health Checkup', priceNgn: 15_000, durationLabel: 'About 1 hour', hmoEligible: false },
  ],
  clinic: [
    {
      name: 'General Outpatient Consultation',
      priceNgn: 4_000,
      durationLabel: 'About 30 min',
      hmoEligible: true,
    },
    { name: 'Follow-Up / Antenatal Visit', priceNgn: 6_000, durationLabel: 'About 30 min', hmoEligible: true },
    { name: 'BP & Blood Sugar Check', priceNgn: 2_500, durationLabel: 'About 15 min', hmoEligible: false },
  ],
  laboratory: [
    { name: 'Malaria & Typhoid Test', priceNgn: 6_000, durationLabel: 'About 20 min', hmoEligible: true },
    {
      name: 'Full Blood Count & Urinalysis',
      priceNgn: 8_500,
      durationLabel: 'About 20 min',
      hmoEligible: true,
    },
    {
      name: 'Student / Medical Fitness Panel',
      priceNgn: 12_000,
      durationLabel: 'About 45 min',
      hmoEligible: false,
    },
  ],
  eye: [
    { name: 'Comprehensive Eye Exam', priceNgn: 8_000, durationLabel: 'About 45 min', hmoEligible: true },
    { name: 'Vision & Prescription Check', priceNgn: 5_000, durationLabel: 'About 30 min', hmoEligible: true },
  ],
  dental: [
    { name: 'Dental Consultation & Checkup', priceNgn: 6_000, durationLabel: 'About 30 min', hmoEligible: true },
    { name: 'Scaling & Polishing', priceNgn: 18_000, durationLabel: 'About 45 min', hmoEligible: false },
  ],
  specialist: [
    { name: 'Specialist Consultation', priceNgn: 12_000, durationLabel: 'About 45 min', hmoEligible: true },
    { name: 'Diagnostic Review', priceNgn: 8_000, durationLabel: 'About 30 min', hmoEligible: true },
  ],
  pharmacy: [
    { name: 'BP & Blood Sugar Check', priceNgn: 1_500, durationLabel: 'About 15 min', hmoEligible: false },
    { name: 'Pharmacist Medication Review', priceNgn: 2_000, durationLabel: 'About 20 min', hmoEligible: false },
  ],
};

/** The two or three walk-in services offered for a facility of this kind. */
export function getServicesForFacility(
  facility: Pick<FacilityWithHMO, 'id' | 'type'>,
): FacilityServiceOption[] {
  return (SERVICE_CATALOG[facility.type] ?? []).map((service, index) => ({
    ...service,
    id: `${facility.type}-${index + 1}`,
  }));
}

/** The plan a booking can be charged to: the active HMO filter or the saved plan. */
export interface BookingCoverage {
  hmoId: string;
  planTier: string | null;
}

/**
 * Whether the patient's plan pays for this service here: the facility must
 * accept that HMO and tier, and the service must be HMO-eligible.
 */
export function isServiceHmoCovered(
  facility: Pick<FacilityWithHMO, 'facility_hmos'>,
  service: Pick<FacilityServiceOption, 'hmoEligible'>,
  coverage: BookingCoverage | null | undefined,
): boolean {
  if (!coverage?.hmoId || !service.hmoEligible) return false;
  return describeCoverage(facility, coverage.hmoId, coverage.planTier).kind === 'covered';
}

/* -------------------------------------------------------------------------- */
/*                              Money and codes                               */
/* -------------------------------------------------------------------------- */

/** MedNet's partner fee: 10% of a paid booking, taken from the facility's payout. */
export const PLATFORM_FEE_RATE = 0.1;

/** The partner fee on an amount, in whole Naira. */
export function platformFeeFor(amountNgn: number): number {
  return Math.round(amountNgn * PLATFORM_FEE_RATE);
}

const NAIRA_FORMAT = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 0 });

/** `5000` reads as `₦5,000`. */
export function formatNaira(amount: number): string {
  return `₦${NAIRA_FORMAT.format(Math.round(amount))}`;
}

/**
 * A booking code such as `MN-4821`: four digits, never starting with zero.
 * Codes already in `taken` are avoided so two passes on a device never share one.
 */
export function generateBookingCode(taken: readonly string[] = []): string {
  let code = '';
  for (let attempt = 0; attempt < 50; attempt++) {
    code = `MN-${1000 + Math.floor(Math.random() * 9000)}`;
    if (!taken.includes(code)) break;
  }
  return code;
}

function createBookingId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `booking-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  }
}

/* -------------------------------------------------------------------------- */
/*                              Dates and slots                               */
/* -------------------------------------------------------------------------- */

export interface TimeSlot {
  id: 'morning' | 'afternoon' | 'evening';
  label: string;
  hours: string;
  /** Hour (24h, local) the slot ends; it cannot be booked for today after that. */
  endHour: number;
}

export const TIME_SLOTS: readonly TimeSlot[] = [
  { id: 'morning', label: 'Morning', hours: '8:00 AM - 12:00 PM', endHour: 12 },
  { id: 'afternoon', label: 'Afternoon', hours: '12:00 PM - 4:00 PM', endHour: 16 },
  { id: 'evening', label: 'Evening', hours: '4:00 PM - 7:00 PM', endHour: 19 },
];

/** `Morning · 8:00 AM - 12:00 PM`. */
export function timeSlotLabel(slot: TimeSlot): string {
  return `${slot.label} · ${slot.hours}`;
}

/** A date as the local calendar day `YYYY-MM-DD` (not UTC, which can be yesterday). */
export function toIsoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function parseIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return toIsoDate(date) === value ? date : null;
}

/** True for a real calendar day written as `YYYY-MM-DD`. */
export function isIsoDate(value: string): boolean {
  return parseIsoDate(value) !== null;
}

/** The slots still bookable on `isoDate`: all of them on a later day, the unfinished ones today. */
export function openSlotsOn(isoDate: string, now: Date): TimeSlot[] {
  const today = toIsoDate(now);
  if (!isIsoDate(isoDate) || isoDate < today) return [];
  if (isoDate > today) return [...TIME_SLOTS];
  return TIME_SLOTS.filter((slot) => now.getHours() < slot.endHour);
}

/** Today while a slot is still open, otherwise tomorrow. */
export function firstBookableDate(now: Date): string {
  if (openSlotsOn(toIsoDate(now), now).length > 0) return toIsoDate(now);
  return toIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
}

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** `2026-12-05` reads as `Sat, 5 Dec 2026`. */
export function formatAppointmentDate(isoDate: string): string {
  const date = parseIsoDate(isoDate);
  return date ? DATE_FORMAT.format(date) : isoDate;
}

/* -------------------------------------------------------------------------- */
/*                                   Storage                                  */
/* -------------------------------------------------------------------------- */

export const DEMO_BOOKINGS_KEY = 'mednet_demo_bookings';
/** Newest first; older passes fall off. */
const MAX_BOOKINGS = 50;

const STATUSES: readonly DemoBookingStatus[] = ['paid', 'hmo_covered', 'cancelled'];

function isDemoBooking(value: unknown): value is DemoBooking {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  const text = (key: string) => typeof candidate[key] === 'string';
  const amount = (key: string) => typeof candidate[key] === 'number' && Number.isFinite(candidate[key]);
  return (
    ['id', 'bookingCode', 'facilityId', 'facilityName', 'facilityAddress', 'facilityPhone'].every(text) &&
    ['serviceName', 'appointmentDate', 'timeSlot', 'paymentMethod', 'patientName'].every(text) &&
    ['patientPhone', 'createdAt'].every(text) &&
    amount('amountNgn') &&
    amount('platformFeeNgn') &&
    (STATUSES as readonly unknown[]).includes(candidate.status) &&
    (candidate.hmoLabel === undefined || typeof candidate.hmoLabel === 'string')
  );
}

let memory: string | null = null;
const listeners = new Set<() => void>();

function readRaw(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DEMO_BOOKINGS_KEY);
    if (raw !== null) return raw;
  } catch {
    // Storage unavailable; use the in-memory copy.
  }
  return memory;
}

function writeBookings(bookings: readonly DemoBooking[]): void {
  const raw = bookings.length > 0 ? JSON.stringify(bookings.slice(0, MAX_BOOKINGS)) : null;
  memory = raw;
  try {
    if (raw === null) window.localStorage.removeItem(DEMO_BOOKINGS_KEY);
    else window.localStorage.setItem(DEMO_BOOKINGS_KEY, raw);
  } catch {
    // Keep the in-memory copy only.
  }
  listeners.forEach((listener) => listener());
}

const EMPTY: DemoBooking[] = [];
/** `useSyncExternalStore` needs a stable value per unchanged raw string. */
let snapshot: { raw: string | null; bookings: DemoBooking[] } = { raw: null, bookings: EMPTY };

/** Every booking pass saved on this device, newest first. Empty on the server. */
export function loadDemoBookings(): DemoBooking[] {
  const raw = readRaw();
  if (snapshot.raw === raw) return snapshot.bookings;
  let bookings: DemoBooking[] = EMPTY;
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) bookings = parsed.filter(isDemoBooking);
    } catch {
      bookings = EMPTY;
    }
  }
  snapshot = { raw, bookings };
  return bookings;
}

/** Adds a booking pass at the top of the list, replacing one with the same id. */
export function saveDemoBooking(booking: DemoBooking): void {
  writeBookings([booking, ...loadDemoBookings().filter((item) => item.id !== booking.id)]);
}

/** Marks a booking as cancelled; the pass stays in the list. */
export function cancelDemoBooking(bookingId: string): void {
  writeBookings(
    loadDemoBookings().map((item) =>
      item.id === bookingId ? { ...item, status: 'cancelled' as const } : item,
    ),
  );
}

/** Removes every booking pass from this device, e.g. when the patient signs out. */
export function clearDemoBookings(): void {
  writeBookings([]);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Other tabs write through the `storage` event.
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

function getServerSnapshot(): DemoBooking[] {
  return EMPTY;
}

/** The saved booking passes, newest first. Empty during server render. */
export function useDemoBookings(): DemoBooking[] {
  return useSyncExternalStore(subscribe, loadDemoBookings, getServerSnapshot);
}

/* -------------------------------------------------------------------------- */
/*                               Making a booking                             */
/* -------------------------------------------------------------------------- */

export const PAYMENT_METHODS = ['Card', 'Bank Transfer', 'USSD'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface NewBookingInput {
  facility: Pick<FacilityWithHMO, 'id' | 'name' | 'address' | 'city' | 'phone'>;
  service: FacilityServiceOption;
  appointmentDate: string;
  timeSlot: TimeSlot;
  patientName: string;
  patientPhone: string;
  /** Charged to the patient's HMO, or paid out of pocket by the chosen method. */
  payment: { kind: 'hmo'; hmoLabel: string } | { kind: 'paid'; method: PaymentMethod };
}

/** Builds a booking pass, saves it on this device and returns it. */
export function createDemoBooking(input: NewBookingInput): DemoBooking {
  const { facility, service, payment } = input;
  const covered = payment.kind === 'hmo';
  const amountNgn = covered ? 0 : service.priceNgn;
  const booking: DemoBooking = {
    id: createBookingId(),
    bookingCode: generateBookingCode(loadDemoBookings().map((item) => item.bookingCode)),
    facilityId: facility.id,
    facilityName: facility.name,
    facilityAddress: [facility.address, facility.city].filter(Boolean).join(', '),
    facilityPhone: facility.phone ?? '',
    serviceName: service.name,
    appointmentDate: input.appointmentDate,
    timeSlot: timeSlotLabel(input.timeSlot),
    amountNgn,
    platformFeeNgn: platformFeeFor(amountNgn),
    status: covered ? 'hmo_covered' : 'paid',
    paymentMethod: covered ? 'HMO' : payment.method,
    ...(covered ? { hmoLabel: payment.hmoLabel } : {}),
    patientName: input.patientName.trim(),
    patientPhone: input.patientPhone.trim(),
    createdAt: new Date().toISOString(),
  };
  saveDemoBooking(booking);
  return booking;
}

/**
 * A `wa.me` link with the booking code, service and slot pre-filled. No
 * recipient is set, so WhatsApp asks the patient who to send it to, and the
 * message leaves out their name and phone number.
 */
export function whatsappShareUrl(
  booking: Pick<DemoBooking, 'bookingCode' | 'serviceName' | 'facilityName' | 'appointmentDate' | 'timeSlot'>,
): string {
  const message = [
    `MedNet booking code: ${booking.bookingCode}`,
    `${booking.serviceName} at ${booking.facilityName}`,
    `${formatAppointmentDate(booking.appointmentDate)}, ${booking.timeSlot}`,
  ].join('\n');
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
