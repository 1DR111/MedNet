'use client';

import { useState } from 'react';
import { CalendarCheck, Navigation, X } from 'lucide-react';
import { BookingStatusBadge, CopyCodeButton, PrototypeNotice } from '@/components/BookingModal';
import Modal from '@/components/Modal';
import { formatAppointmentDate, formatNaira, type DemoBooking } from '@/lib/bookings';

export interface MyBookingsModalProps {
  /** Saved booking passes, newest first. */
  bookings: DemoBooking[];
  onClose: () => void;
  onCancelBooking: (bookingId: string) => void;
  /** Opens in-app directions to the booked facility. */
  onOpenDirections: (booking: DemoBooking) => void;
}

const ROW_ACTION =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900';
const ROW_ACTION_NEUTRAL =
  'border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 focus-visible:ring-teal-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-teal-700 dark:hover:bg-teal-950/40 dark:hover:text-teal-200';
const ROW_ACTION_DANGER =
  'border-red-200 bg-white text-red-700 hover:bg-red-50 focus-visible:ring-red-500 dark:border-red-900 dark:bg-slate-900 dark:text-red-300 dark:hover:bg-red-950/40';
const ROW_ACTION_DANGER_SOLID =
  'border-red-600 bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-500 dark:border-red-600';

export default function MyBookingsModal({
  bookings,
  onClose,
  onCancelBooking,
  onOpenDirections,
}: MyBookingsModalProps) {
  /** The booking whose "Cancel" was pressed and awaits a second, confirming press. */
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const active = bookings.filter((booking) => booking.status !== 'cancelled').length;

  return (
    <Modal
      title="My Bookings"
      subtitle={
        bookings.length === 0
          ? 'Booking passes saved on this device'
          : `${active} active · ${bookings.length - active} cancelled`
      }
      onClose={onClose}
    >
      {bookings.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-2 py-6 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-md bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
            <CalendarCheck className="h-6 w-6" aria-hidden="true" />
          </span>
          <div>
            <p className="font-semibold text-slate-800 dark:text-slate-100">No bookings yet</p>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Open a facility on the map and choose a service under Book a Visit. Your booking
              pass will appear here.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <ul className="space-y-3">
            {bookings.map((booking) => {
              const cancelled = booking.status === 'cancelled';
              const confirming = confirmingId === booking.id;
              return (
                <li
                  key={booking.id}
                  className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p
                      className={`font-mono text-lg font-semibold tracking-wider ${
                        cancelled
                          ? 'text-slate-400 line-through dark:text-slate-500'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      <span className="sr-only">Booking code </span>
                      {booking.bookingCode}
                    </p>
                    <BookingStatusBadge status={booking.status} />
                  </div>

                  <p className="mt-1.5 text-sm font-medium text-slate-900 dark:text-slate-100">
                    {booking.facilityName}
                  </p>
                  <p className="text-sm text-slate-700 dark:text-slate-300">{booking.serviceName}</p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {formatAppointmentDate(booking.appointmentDate)} · {booking.timeSlot}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {formatNaira(booking.amountNgn)}
                    {' · '}
                    {booking.paymentMethod === 'HMO'
                      ? (booking.hmoLabel ?? 'HMO')
                      : `${booking.paymentMethod} (simulated)`}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenDirections(booking)}
                      className={`${ROW_ACTION} ${ROW_ACTION_NEUTRAL}`}
                    >
                      <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                      Directions
                      <span className="sr-only"> to {booking.facilityName}</span>
                    </button>
                    {!cancelled && <CopyCodeButton code={booking.bookingCode} />}
                    {!cancelled &&
                      (confirming ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              onCancelBooking(booking.id);
                              setConfirmingId(null);
                            }}
                            className={`${ROW_ACTION} ${ROW_ACTION_DANGER_SOLID}`}
                          >
                            Yes, cancel
                            <span className="sr-only"> booking {booking.bookingCode}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingId(null)}
                            className={`${ROW_ACTION} ${ROW_ACTION_NEUTRAL}`}
                          >
                            Keep
                            <span className="sr-only"> booking {booking.bookingCode}</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmingId(booking.id)}
                          className={`${ROW_ACTION} ${ROW_ACTION_DANGER}`}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          Cancel
                          <span className="sr-only"> booking {booking.bookingCode}</span>
                        </button>
                      ))}
                  </div>
                </li>
              );
            })}
          </ul>
          <PrototypeNotice>
            Prototype preview. These passes are saved on this device only. They have not been
            sent to any facility and no real payment was taken.
          </PrototypeNotice>
        </div>
      )}
    </Modal>
  );
}
