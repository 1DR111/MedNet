import { Loader2 } from 'lucide-react';

/**
 * Shown while the discovery page loads its facilities, HMOs and reports on the
 * server. It mirrors the dashboard's layout (search box and chips at the top,
 * the sidebar on wider screens, zoom and account controls, the phone bottom
 * bar) so nothing jumps when the real page streams in. Only `/` is rendered on
 * demand; the other pages are static and never show this.
 */

/** One placeholder shape; the pulse stops for people who ask for less motion. */
const BLOCK = 'animate-pulse rounded-md bg-slate-200 motion-reduce:animate-none dark:bg-slate-800';
/** A floating white surface, like the dashboard's search box and buttons. */
const SURFACE = 'bg-white shadow-lg ring-1 ring-slate-900/5 dark:bg-slate-900 dark:ring-white/10';

/** Widths of the eight category and filter chips, so the strip reads like the real one. */
const CHIP_WIDTHS = ['w-24', 'w-20', 'w-28', 'w-16', 'w-20', 'w-24', 'w-24', 'w-28'];

export default function Loading() {
  return (
    <div
      className="relative h-screen w-screen overflow-hidden bg-slate-200 supports-[height:100dvh]:h-dvh dark:bg-slate-950"
      aria-busy="true"
    >
      <p role="status" className="sr-only">
        Loading facilities in Abuja
      </p>

      {/* Map area: a plain field where the tiles will be. */}
      <div className="absolute inset-0 bg-slate-100 dark:bg-slate-900" aria-hidden="true" />

      {/* Top: search box and chips. Wider screens: a 400px column with the sidebar beneath. */}
      <div
        className="absolute left-0 right-0 top-4 flex flex-col gap-2 px-4 md:bottom-4 md:left-4 md:right-auto md:px-0"
        aria-hidden="true"
      >
        <div className={`flex h-12 w-full items-center gap-3 rounded-lg px-3 md:w-[400px] ${SURFACE}`}>
          <span className={`${BLOCK} h-5 w-5 shrink-0`} />
          <span className={`${BLOCK} h-4 flex-1`} />
          <span className={`${BLOCK} h-8 w-8 shrink-0`} />
        </div>

        <div className="flex gap-2 overflow-hidden py-1.5 md:max-w-[calc(100vw-2rem)] md:flex-wrap">
          {CHIP_WIDTHS.map((width, index) => (
            <span key={index} className={`h-9 shrink-0 rounded-md ${width} ${SURFACE}`} />
          ))}
        </div>

        <div
          className={`hidden min-h-0 flex-1 flex-col overflow-hidden rounded-lg md:flex md:w-[400px] ${SURFACE}`}
        >
          <div className="space-y-2 px-4 pb-3 pt-4">
            <span className={`${BLOCK} block h-4 w-40`} />
            <span className={`${BLOCK} block h-3 w-28`} />
          </div>
          <ul className="space-y-1 px-2">
            {[0, 1, 2, 3, 4].map((row) => (
              <li key={row} className="flex items-start gap-3 rounded-md px-2 py-3">
                <span className={`${BLOCK} h-10 w-10 shrink-0`} />
                <span className="flex-1 space-y-2">
                  <span className={`${BLOCK} block h-4 w-3/4`} />
                  <span className={`${BLOCK} block h-3 w-1/2`} />
                  <span className="flex gap-1.5">
                    <span className={`${BLOCK} block h-5 w-20`} />
                    <span className={`${BLOCK} block h-5 w-24`} />
                  </span>
                </span>
                <span className={`${BLOCK} h-9 w-9 shrink-0`} />
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Centre of the map: the one place that says what is happening. */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center md:pl-[416px]">
        <span
          className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 ${SURFACE}`}
          aria-hidden="true"
        >
          <Loader2 className="h-4 w-4 animate-spin text-teal-600 dark:text-teal-400" aria-hidden="true" />
          Loading facilities
        </span>
      </div>

      {/* Top-right, wider screens: bookings, settings and account. */}
      <div className="absolute right-4 top-4 hidden items-center gap-2 md:flex" aria-hidden="true">
        <span className={`h-11 w-11 rounded-md xl:w-28 ${SURFACE}`} />
        <span className={`h-11 w-11 rounded-md ${SURFACE}`} />
        <span className={`h-11 w-36 rounded-md ${SURFACE}`} />
      </div>

      {/* Bottom-right: zoom buttons. Phones: above the bottom bar. */}
      <div
        className={`absolute bottom-20 right-4 flex h-[89px] w-11 flex-col items-center justify-around rounded-md md:bottom-8 ${SURFACE}`}
        aria-hidden="true"
      >
        <span className={`${BLOCK} h-4 w-4`} />
        <span className={`${BLOCK} h-4 w-4`} />
      </div>

      {/* Phones: the bottom navigation bar. */}
      <div
        className="absolute bottom-0 left-0 grid h-16 w-full grid-cols-5 border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 md:hidden"
        aria-hidden="true"
      >
        {[0, 1, 2, 3, 4].map((tab) => (
          <span key={tab} className="flex flex-col items-center justify-center gap-1.5">
            <span className={`${BLOCK} h-5 w-5`} />
            <span className={`${BLOCK} h-2.5 w-10`} />
          </span>
        ))}
      </div>
    </div>
  );
}
