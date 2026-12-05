'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowLeft,
  CalendarCheck,
  Check,
  Copy,
  CreditCard,
  Info,
  Landmark,
  Loader2,
  MessageCircle,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';
import Modal from '@/components/Modal';
import {
  PAYMENT_METHODS,
  PLATFORM_FEE_RATE,
  createDemoBooking,
  firstBookableDate,
  formatAppointmentDate,
  formatNaira,
  isIsoDate,
  openSlotsOn,
  platformFeeFor,
  timeSlotLabel,
  toIsoDate,
  whatsappShareUrl,
  TIME_SLOTS,
  type DemoBooking,
  type DemoBookingStatus,
  type FacilityServiceOption,
  type PaymentMethod,
  type TimeSlot,
} from '@/lib/bookings';
import type { FacilityWithHMO } from '@/lib/facilities';

/* -------------------------------------------------------------------------- */
/*                               Shared styling                               */
/* -------------------------------------------------------------------------- */

export const MODAL_PRIMARY =
  'inline-flex w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-md shadow-emerald-600/25 transition-colors hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:hover:bg-emerald-500 dark:focus-visible:ring-offset-slate-900';

export const MODAL_SECONDARY =
  'inline-flex w-full items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-teal-700 dark:hover:bg-teal-950/40 dark:hover:text-teal-200 dark:focus-visible:ring-offset-slate-900';

/** 16px text on phones so iOS does not zoom the page when a field takes focus. */
const INPUT =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 transition-colors focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 sm:text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:[color-scheme:dark]';

const INPUT_INVALID = 'border-red-500 dark:border-red-500';

const LABEL = 'mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300';

/** One choice in a set of radio cards (pay with, time slot, payment method). */
const CHOICE_BASE =
  'cursor-pointer rounded-md border transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50';
/** A full-width row: icon, then label. */
const CHOICE = `${CHOICE_BASE} flex items-center gap-2 px-3 py-2.5 text-sm`;
/** A compact tile: icon above label. */
const CHOICE_TILE = `${CHOICE_BASE} flex flex-col items-center justify-center gap-1 px-2 py-2.5 text-center text-xs`;
const CHOICE_ON =
  'border-emerald-600 bg-emerald-50 font-semibold text-emerald-900 dark:border-emerald-500 dark:bg-emerald-500/10 dark:text-emerald-100';
const CHOICE_OFF =
  'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800';

const NOTICE =
  'flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300';

/* -------------------------------------------------------------------------- */
/*                     Pieces shared with the bookings list                   */
/* -------------------------------------------------------------------------- */

const STATUS_META: Record<DemoBookingStatus, { label: string; className: string }> = {
  paid: {
    label: 'Paid',
    className:
      'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/30',
  },
  hmo_covered: {
    label: 'HMO Covered',
    className:
      'bg-teal-50 text-teal-700 ring-teal-600/20 dark:bg-teal-500/10 dark:text-teal-300 dark:ring-teal-400/30',
  },
  cancelled: {
    label: 'Cancelled',
    className:
      'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-500/30',
  },
};

/** `Paid` in emerald, `HMO Covered` in teal, `Cancelled` in slate. */
export function BookingStatusBadge({ status }: { status: DemoBookingStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${meta.className}`}
    >
      {status === 'paid' && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
      {status === 'hmo_covered' && <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
      {meta.label}
    </span>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers and non-secure origins: fall back to a hidden field.
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    field.remove();
    return copied;
  }
}

/** Copies a booking code; confirms with "Copied" for two seconds. */
export function CopyCodeButton({ code, className = '' }: { code: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    const copied = await copyText(code);
    setState(copied ? 'copied' : 'failed');
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 2_000);
  }

  return (
    <button
      type="button"
      onClick={copy}
      className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-teal-700 dark:hover:bg-teal-950/40 dark:hover:text-teal-200 ${className}`}
    >
      {state === 'copied' ? (
        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      <span aria-live="polite">
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy'}
      </span>
      <span className="sr-only"> booking code {code}</span>
    </button>
  );
}

/** Says plainly that a pass is a prototype: nothing was charged and nothing was sent. */
export function PrototypeNotice({ children }: { children: ReactNode }) {
  return (
    <p className={NOTICE}>
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/* -------------------------------------------------------------------------- */
/*                                Booking modal                               */
/* -------------------------------------------------------------------------- */

export interface BookingModalProps {
  facility: FacilityWithHMO;
  service: FacilityServiceOption;
  /**
   * The patient's plan, e.g. "AVON · Life Plus", when this facility accepts it
   * and it covers this service; `null` when the visit is out of pocket only.
   */
  hmoLabel: string | null;
  /** Pre-filled from the patient's profile when signed in. */
  defaultName?: string | null;
  defaultPhone?: string | null;
  onClose: () => void;
  /** Leaves the pass for the "My Bookings" list. */
  onViewBookings: () => void;
}

type Step = 'details' | 'checkout' | 'pass';
type PayWith = 'hmo' | 'self';

/** How long the simulated payment shows its processing state. */
const PROCESSING_MS = 600;

const METHOD_META: Record<PaymentMethod, { icon: typeof CreditCard; note: string }> = {
  Card: {
    icon: CreditCard,
    note: 'In the live product you enter your debit card here. This preview skips card entry.',
  },
  'Bank Transfer': {
    icon: Landmark,
    note: 'In the live product a one-time account number appears here for your transfer.',
  },
  USSD: {
    icon: Smartphone,
    note: 'In the live product you dial a short code from your bank to approve the payment.',
  },
};

function phoneDigits(value: string): number {
  return value.replace(/\D/g, '').length;
}

function isValidPhone(value: string): boolean {
  const trimmed = value.trim();
  const digits = phoneDigits(trimmed);
  return /^\+?[\d\s()-]+$/.test(trimmed) && digits >= 10 && digits <= 15;
}

export default function BookingModal({
  facility,
  service,
  hmoLabel,
  defaultName,
  defaultPhone,
  onClose,
  onViewBookings,
}: BookingModalProps) {
  const formId = useId();
  // The clock is read once, when the dialog opens.
  const [now] = useState(() => new Date());
  const today = toIsoDate(now);

  const [step, setStep] = useState<Step>('details');
  const [payWith, setPayWith] = useState<PayWith>(hmoLabel ? 'hmo' : 'self');
  const [date, setDate] = useState(() => firstBookableDate(now));
  const [slotId, setSlotId] = useState<TimeSlot['id'] | null>(null);
  const [name, setName] = useState(defaultName?.trim() ?? '');
  const [phone, setPhone] = useState(defaultPhone?.trim() ?? '');
  const [showErrors, setShowErrors] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>('Card');
  const [processing, setProcessing] = useState(false);
  const [booking, setBooking] = useState<DemoBooking | null>(null);
  const processingTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (processingTimer.current !== null) window.clearTimeout(processingTimer.current);
    },
    [],
  );

  const usingHmo = hmoLabel !== null && payWith === 'hmo';
  const price = formatNaira(service.priceNgn);

  // Slots that have already ended today cannot be picked; the choice falls
  // back to the first one still open on the chosen date.
  const openSlots = openSlotsOn(date, now);
  const slot = openSlots.find((item) => item.id === slotId) ?? openSlots[0] ?? null;

  const errors = {
    date: !isIsoDate(date)
      ? 'Choose a date for the visit.'
      : date < today
        ? 'Choose today or a later date.'
        : null,
    slot: !slot && isIsoDate(date) && date >= today ? 'No time slots are left today. Choose a later date.' : null,
    name: name.trim().length < 2 ? "Enter the patient's full name." : null,
    phone: !isValidPhone(phone) ? 'Enter a phone number with 10 to 15 digits.' : null,
  };
  const hasErrors = Object.values(errors).some(Boolean);

  function submitDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (hasErrors || !slot) {
      setShowErrors(true);
      return;
    }
    if (usingHmo && hmoLabel) {
      setBooking(
        createDemoBooking({
          facility,
          service,
          appointmentDate: date,
          timeSlot: slot,
          patientName: name,
          patientPhone: phone,
          payment: { kind: 'hmo', hmoLabel },
        }),
      );
      setStep('pass');
      return;
    }
    setStep('checkout');
  }

  function confirmPayment() {
    if (processing || !slot) return;
    setProcessing(true);
    processingTimer.current = window.setTimeout(() => {
      processingTimer.current = null;
      setBooking(
        createDemoBooking({
          facility,
          service,
          appointmentDate: date,
          timeSlot: slot,
          patientName: name,
          patientPhone: phone,
          payment: { kind: 'paid', method },
        }),
      );
      setProcessing(false);
      setStep('pass');
    }, PROCESSING_MS);
  }

  /* --------------------------------- Step 3 -------------------------------- */

  if (step === 'pass' && booking) {
    return (
      <Modal
        title="MedNet Booking Pass"
        subtitle="Quote this code at the front desk"
        onClose={onClose}
        viewKey="pass"
        footer={
          <div className="grid gap-2">
            <a
              href={whatsappShareUrl(booking)}
              target="_blank"
              rel="noopener noreferrer"
              className={MODAL_PRIMARY}
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              Send Code via WhatsApp
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            <button type="button" onClick={onViewBookings} className={MODAL_SECONDARY}>
              <CalendarCheck className="h-4 w-4" aria-hidden="true" />
              View My Bookings
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <BookingPass booking={booking} />
          <PrototypeNotice>
            Prototype preview. This pass is saved on this device only. It has not been sent to
            the facility{booking.status === 'paid' ? ' and no real payment was taken' : ''}.
          </PrototypeNotice>
        </div>
      </Modal>
    );
  }

  /* --------------------------------- Step 2 -------------------------------- */

  if (step === 'checkout' && slot) {
    const MethodIcon = METHOD_META[method].icon;
    return (
      <Modal
        title="Checkout"
        subtitle={facility.name}
        onClose={onClose}
        dismissible={!processing}
        viewKey="checkout"
        footer={
          <div className="grid gap-2">
            <button type="button" onClick={confirmPayment} disabled={processing} className={MODAL_PRIMARY}>
              {processing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Processing…
                </>
              ) : (
                <>Confirm &amp; Pay {price}</>
              )}
            </button>
            <button
              type="button"
              onClick={() => setStep('details')}
              disabled={processing}
              className={MODAL_SECONDARY}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to visit details
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <section aria-label="Order summary" className="rounded-lg border border-slate-200 dark:border-slate-700">
            <dl className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
              <div className="flex items-start justify-between gap-3 px-3 py-2.5">
                <dt className="min-w-0">
                  <span className="block font-medium text-slate-900 dark:text-slate-100">{service.name}</span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {formatAppointmentDate(date)} · {timeSlotLabel(slot)}
                  </span>
                </dt>
                <dd className="shrink-0 font-medium tabular-nums">{price}</dd>
              </div>
              <div className="flex items-start justify-between gap-3 px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                <dt>
                  MedNet partner fee ({Math.round(PLATFORM_FEE_RATE * 100)}%), paid by the facility
                  from this amount
                </dt>
                <dd className="shrink-0 tabular-nums">{formatNaira(platformFeeFor(service.priceNgn))}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-3">
                <dt className="font-semibold text-slate-900 dark:text-slate-100">Total due now</dt>
                <dd className="text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {price}
                </dd>
              </div>
            </dl>
          </section>

          <fieldset disabled={processing}>
            <legend className={LABEL}>Payment method</legend>
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_METHODS.map((option) => {
                const Icon = METHOD_META[option].icon;
                const selected = option === method;
                return (
                  <label
                    key={option}
                    className={`${CHOICE_TILE} ${selected ? CHOICE_ON : CHOICE_OFF}`}
                  >
                    <input
                      type="radio"
                      name={`${formId}-method`}
                      value={option}
                      checked={selected}
                      onChange={() => setMethod(option)}
                      className="sr-only"
                    />
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {option}
                  </label>
                );
              })}
            </div>
            <p className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <MethodIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
              {METHOD_META[method].note}
            </p>
          </fieldset>

          <PrototypeNotice>Prototype preview. No real payment is processed.</PrototypeNotice>
        </div>
      </Modal>
    );
  }

  /* --------------------------------- Step 1 -------------------------------- */

  const dateError = showErrors ? errors.date : null;
  const slotError = showErrors || openSlots.length === 0 ? errors.slot : null;
  const nameError = showErrors ? errors.name : null;
  const phoneError = showErrors ? errors.phone : null;

  return (
    <Modal
      title="Book a Visit"
      subtitle={facility.name}
      onClose={onClose}
      viewKey="details"
      footer={
        <button type="submit" form={formId} className={MODAL_PRIMARY}>
          {usingHmo ? `Reserve HMO Visit (${formatNaira(0)})` : `Continue to Checkout (${price})`}
        </button>
      }
    >
      <form id={formId} onSubmit={submitDetails} noValidate className="space-y-4">
        <section
          aria-label="Selected service"
          className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-700"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{service.name}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {facility.name} · {service.durationLabel}
            </p>
          </div>
          <p className="shrink-0 text-right">
            <span className="block text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {usingHmo ? formatNaira(0) : price}
            </span>
            {usingHmo && (
              <span className="block text-xs text-teal-700 dark:text-teal-300">HMO Covered</span>
            )}
          </p>
        </section>

        {hmoLabel && (
          <fieldset>
            <legend className={LABEL}>How you pay</legend>
            <div className="grid gap-2">
              <label className={`${CHOICE} ${payWith === 'hmo' ? CHOICE_ON : CHOICE_OFF}`}>
                <input
                  type="radio"
                  name={`${formId}-pay`}
                  value="hmo"
                  checked={payWith === 'hmo'}
                  onChange={() => setPayWith('hmo')}
                  className="sr-only"
                />
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block">Use My HMO ({formatNaira(0)} due now)</span>
                  <span className="block truncate text-xs font-normal text-slate-500 dark:text-slate-400">
                    {hmoLabel}
                  </span>
                </span>
              </label>
              <label className={`${CHOICE} ${payWith === 'self' ? CHOICE_ON : CHOICE_OFF}`}>
                <input
                  type="radio"
                  name={`${formId}-pay`}
                  value="self"
                  checked={payWith === 'self'}
                  onChange={() => setPayWith('self')}
                  className="sr-only"
                />
                <Wallet className="h-4 w-4 shrink-0" aria-hidden="true" />
                Pay Out-of-Pocket ({price})
              </label>
            </div>
          </fieldset>
        )}

        <div>
          <label htmlFor={`${formId}-date`} className={LABEL}>
            Appointment date
          </label>
          <input
            id={`${formId}-date`}
            type="date"
            value={date}
            min={today}
            onChange={(event) => setDate(event.target.value)}
            aria-invalid={dateError ? true : undefined}
            aria-describedby={dateError ? `${formId}-date-error` : undefined}
            className={`${INPUT} ${dateError ? INPUT_INVALID : ''}`}
          />
          {dateError && <FieldError id={`${formId}-date-error`}>{dateError}</FieldError>}
        </div>

        <fieldset aria-describedby={slotError ? `${formId}-slot-error` : undefined}>
          <legend className={LABEL}>Time slot</legend>
          <div className="grid gap-2">
            {TIME_SLOTS.map((option) => {
              const open = openSlots.some((item) => item.id === option.id);
              const selected = slot?.id === option.id;
              return (
                <label key={option.id} className={`${CHOICE} ${selected ? CHOICE_ON : CHOICE_OFF}`}>
                  <input
                    type="radio"
                    name={`${formId}-slot`}
                    value={option.id}
                    checked={selected}
                    disabled={!open}
                    onChange={() => setSlotId(option.id)}
                    className="sr-only"
                  />
                  <span className="flex-1">{timeSlotLabel(option)}</span>
                  {!open && date === today && (
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400">Ended today</span>
                  )}
                </label>
              );
            })}
          </div>
          {slotError && <FieldError id={`${formId}-slot-error`}>{slotError}</FieldError>}
        </fieldset>

        <div>
          <label htmlFor={`${formId}-name`} className={LABEL}>
            Patient name
          </label>
          <input
            id={`${formId}-name`}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="name"
            maxLength={80}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${formId}-name-error` : undefined}
            className={`${INPUT} ${nameError ? INPUT_INVALID : ''}`}
          />
          {nameError && <FieldError id={`${formId}-name-error`}>{nameError}</FieldError>}
        </div>

        <div>
          <label htmlFor={`${formId}-phone`} className={LABEL}>
            Phone number
          </label>
          <input
            id={`${formId}-phone`}
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            autoComplete="tel"
            maxLength={20}
            placeholder="0800 000 0000"
            aria-invalid={phoneError ? true : undefined}
            aria-describedby={phoneError ? `${formId}-phone-error` : undefined}
            className={`${INPUT} ${phoneError ? INPUT_INVALID : ''}`}
          />
          {phoneError && <FieldError id={`${formId}-phone-error`}>{phoneError}</FieldError>}
        </div>

        <PrototypeNotice>
          Prototype preview. Sample prices, not yet confirmed by the facility. Your details stay
          on this device.
        </PrototypeNotice>
      </form>
    </Modal>
  );
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">
      {children}
    </p>
  );
}

/* -------------------------------------------------------------------------- */
/*                                Booking pass                                */
/* -------------------------------------------------------------------------- */

/** The receipt card: the code up top, then where, what, when and how much. */
export function BookingPass({ booking }: { booking: DemoBooking }) {
  const covered = booking.status === 'hmo_covered' || (booking.amountNgn === 0 && Boolean(booking.hmoLabel));
  return (
    <section
      aria-label={`Booking pass ${booking.bookingCode}`}
      className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
    >
      <div className="flex items-center justify-between gap-3 bg-slate-50 px-3 py-3 dark:bg-slate-800/60">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Booking Code
          </p>
          <p className="font-mono text-2xl font-semibold tracking-wider text-slate-900 dark:text-slate-100">
            {booking.bookingCode}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <BookingStatusBadge status={booking.status} />
          <CopyCodeButton code={booking.bookingCode} />
        </div>
      </div>
      <dl className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
        <PassRow label="Facility">
          <span className="block font-medium text-slate-900 dark:text-slate-100">{booking.facilityName}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">{booking.facilityAddress}</span>
        </PassRow>
        <PassRow label="Service">{booking.serviceName}</PassRow>
        <PassRow label="When">
          <span className="block">{formatAppointmentDate(booking.appointmentDate)}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">{booking.timeSlot}</span>
        </PassRow>
        <PassRow label="Patient">
          <span className="block">{booking.patientName}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">{booking.patientPhone}</span>
        </PassRow>
        <PassRow label="Amount">
          <span className="block font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatNaira(booking.amountNgn)}
          </span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            {covered
              ? `Covered by ${booking.hmoLabel ?? 'your HMO'}`
              : `Paid by ${booking.paymentMethod} (simulated)`}
          </span>
          {booking.platformFeeNgn > 0 && (
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              Includes {formatNaira(booking.platformFeeNgn)} MedNet partner fee, paid by the facility
            </span>
          )}
        </PassRow>
      </dl>
    </section>
  );
}

function PassRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 px-3 py-2.5">
      <dt className="w-16 shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="min-w-0 flex-1 text-slate-700 dark:text-slate-200">{children}</dd>
    </div>
  );
}
