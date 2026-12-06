'use client';

import { useEffect } from 'react';
import { AlertCircle, Map as MapIcon, RotateCcw } from 'lucide-react';
import BrandMark from '@/components/BrandMark';
import { SUPPORT_EMAIL } from '@/lib/site';

/**
 * Shown when a page fails to render, most often because the facility list
 * could not be loaded from the database. "Try Again" calls `retry()`, which
 * fetches the page's data again on the server and re-renders it (`reset()`
 * only re-renders, so a failed fetch would fail the same way). "Back to the
 * map" is a full page load of `/`, which starts from a clean state even when
 * the map itself is what failed.
 */
export default function ErrorScreen({
  error,
  retry,
}: {
  /** What was thrown; errors from the server arrive with only a `digest`. */
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  // Server errors carry a digest that matches the server log; nothing else
  // about the error is shown, so no technical detail reaches the patient.
  const digest =
    error instanceof Error && 'digest' in error && typeof error.digest === 'string'
      ? error.digest
      : null;

  return (
    <main className="flex min-h-screen flex-1 items-center justify-center bg-slate-50 px-4 py-12 supports-[height:100dvh]:min-h-dvh dark:bg-slate-950">
      <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-lg ring-1 ring-slate-900/5 dark:bg-slate-900 dark:ring-white/10">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
          <BrandMark className="h-7 w-7 shrink-0" />
          MedNet
        </div>

        <div className="mt-6 flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              This page did not load
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              MedNet could not load this page. This is usually a brief connection problem. Check
              your internet connection, then try again.
            </p>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              Your account, saved HMO plan and bookings are not affected.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => retry()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 dark:hover:bg-emerald-500 dark:focus-visible:ring-offset-slate-900"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Try Again
          </button>
          {/* A full page load on purpose. When `/` itself failed, a <Link> to `/` keeps
              the same path, so the error boundary would stay up; a fresh load clears it. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-slate-100 dark:focus-visible:ring-offset-slate-900"
          >
            <MapIcon className="h-4 w-4" aria-hidden="true" />
            Back to the map
          </a>
        </div>

        {digest && (
          <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
            If this keeps happening, email{' '}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="rounded-sm font-medium text-teal-700 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 dark:text-teal-300"
            >
              {SUPPORT_EMAIL}
            </a>{' '}
            and quote this reference:{' '}
            <span className="font-mono text-slate-700 dark:text-slate-300">{digest}</span>
          </p>
        )}
      </div>
    </main>
  );
}
