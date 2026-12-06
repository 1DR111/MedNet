'use client';

import { useEffect, useId, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  CircleCheck,
  DoorClosed,
  Loader2,
  PhoneCall,
  PhoneOff,
  ShieldCheck,
  ShieldX,
  TriangleAlert,
  X,
} from 'lucide-react';
import { ConfirmationError, isHmoReport, type FreshnessLine } from '@/lib/confirmations';
import { getPlansForHmo, groupPlansByCategory, shortHmoName } from '@/lib/facilities';
import type { ConfirmationKind, Hmo } from '@/types/database';

/**
 * One-tap community verification for a facility: the prompt after a call
 * ("Did the reception number work?") and the "Help keep this listing
 * accurate" section. Both hand the tap to `onSubmit`, which saves a real row
 * in `facility_confirmations`; nothing is marked as saved until it resolves.
 */

/** The HMO plan an HMO report is about. */
export interface ReportedPlan {
  hmoId: string;
  planTier: string | null;
}

/**
 * Saves one report; rejects with a readable message when it could not be
 * saved. HMO reports pass the plan the patient presented at the desk.
 */
export type SubmitConfirmation = (kind: ConfirmationKind, plan?: ReportedPlan) => Promise<void>;

const REPORT_BUTTON =
  'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed dark:focus-visible:ring-offset-slate-900';
const REPORT_BUTTON_IDLE =
  'border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-teal-700 dark:hover:bg-teal-950/40 dark:hover:text-teal-200';
const REPORT_BUTTON_DONE =
  'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200';
const SAVE_BUTTON =
  'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:hover:bg-emerald-500 dark:focus-visible:ring-offset-slate-900';
/** 16px text on phones so iOS does not zoom the page when a field takes focus. */
const PLAN_SELECT =
  'block w-full appearance-none rounded-md border border-slate-300 bg-white py-2 pl-3 pr-9 text-base text-slate-900 shadow-sm transition-colors focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-60 md:text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

/** How long "Saved, thank you" stays on screen. */
const SAVED_NOTICE_MS = 3_000;

/**
 * What to tell the patient when a report was not saved. A repeat of a report
 * the server already has from them today is not a fault, so it is worded and
 * shown as a note, not as an error.
 */
function describeFailure(error: unknown): { text: string; repeat: boolean } {
  if (error instanceof ConfirmationError) {
    return { text: error.message, repeat: error.reason === 'duplicate' };
  }
  return {
    text:
      error instanceof Error && error.message
        ? error.message
        : 'Could not save your report. Check your connection and try again.',
    repeat: false,
  };
}

/* -------------------------------------------------------------------------- */
/*                               Post-call prompt                             */
/* -------------------------------------------------------------------------- */

/**
 * Shown under the action buttons once the patient taps Call. Answering saves
 * a `phone_worked` or `phone_wrong` report, confirms briefly, then the prompt
 * goes away; the X dismisses it without saving anything.
 */
export function PostCallPrompt({
  onSubmit,
  onDismiss,
}: {
  onSubmit: SubmitConfirmation;
  onDismiss: () => void;
}) {
  const [pending, setPending] = useState<ConfirmationKind | null>(null);
  /** The closing note: "Saved, thank you", or that the answer was already sent today. */
  const [closing, setClosing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  async function answer(kind: ConfirmationKind) {
    if (pending) return;
    setPending(kind);
    setError(null);
    try {
      await onSubmit(kind);
      setClosing('Saved, thank you');
      timer.current = window.setTimeout(onDismiss, SAVED_NOTICE_MS);
    } catch (caught) {
      const failure = describeFailure(caught);
      if (failure.repeat) {
        setClosing(failure.text);
        timer.current = window.setTimeout(onDismiss, SAVED_NOTICE_MS);
      } else {
        setError(failure.text);
      }
    } finally {
      setPending(null);
    }
  }

  if (closing) {
    return (
      <p
        role="status"
        className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200"
      >
        <CircleCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
        {closing}
      </p>
    );
  }

  return (
    <section
      aria-label="Did the reception number work?"
      className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800/60"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
          Did the reception number work?
        </p>
        <button
          type="button"
          onClick={onDismiss}
          className="-mr-1.5 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only">Dismiss this question</span>
        </button>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => answer('phone_worked')}
          disabled={pending !== null}
          className={`${REPORT_BUTTON} ${REPORT_BUTTON_IDLE}`}
        >
          {pending === 'phone_worked' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          Phone worked
        </button>
        <button
          type="button"
          onClick={() => answer('phone_wrong')}
          disabled={pending !== null}
          className={`${REPORT_BUTTON} ${REPORT_BUTTON_IDLE}`}
        >
          {pending === 'phone_wrong' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          Number wrong
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*                              Desk verification                             */
/* -------------------------------------------------------------------------- */

const DESK_REPORTS: readonly { kind: ConfirmationKind; label: string; icon: typeof PhoneCall }[] = [
  { kind: 'phone_worked', label: 'Phone worked', icon: PhoneCall },
  { kind: 'hmo_accepted', label: 'HMO accepted', icon: ShieldCheck },
  { kind: 'hmo_rejected', label: 'HMO rejected', icon: ShieldX },
  { kind: 'closed_when_listed_open', label: 'Closed during listed hours', icon: DoorClosed },
];

/** The plan being chosen for an HMO report; empty strings until picked. */
interface PlanChoice {
  kind: ConfirmationKind;
  hmoId: string;
  planTier: string;
}

/**
 * "Help keep this listing accurate": what patients have reported so far (only
 * when there are real reports), then four one-tap buttons. An HMO report
 * always names a plan: the patient's own when one is set, otherwise the
 * buttons open a short picker first. A button the patient has already used in
 * this visit shows as done.
 */
export function DeskVerification({
  hmos,
  coverage,
  submitted,
  lines,
  onSubmit,
}: {
  /** Every HMO with its plan catalog, for the plan picker. */
  hmos: readonly Hmo[];
  /** The patient's active or saved plan; HMO reports are filed under it when it is complete. */
  coverage: { hmoId: string; planTier: string | null } | null;
  /** The reports this patient has already made for this facility in this visit. */
  submitted: ReadonlySet<ConfirmationKind>;
  /** What patients have reported, most recent first; empty when nothing has been. */
  lines: readonly FreshnessLine[];
  onSubmit: SubmitConfirmation;
}) {
  const [pending, setPending] = useState<ConfirmationKind | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'saved' | 'note' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<PlanChoice | null>(null);
  const timer = useRef<number | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const buttons = useRef<Partial<Record<ConfirmationKind, HTMLButtonElement | null>>>({});
  const pickerId = useId();

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  // One tap is enough only when the patient's plan is known in full: an HMO on
  // the list, and a plan tier wherever that HMO has tiers.
  const ownHmo = coverage ? (hmos.find((hmo) => hmo.id === coverage.hmoId) ?? null) : null;
  const ownTier = coverage?.planTier?.trim() || null;
  const ownPlan: ReportedPlan | null =
    ownHmo && (ownTier || getPlansForHmo(ownHmo).length === 0)
      ? { hmoId: ownHmo.id, planTier: ownTier }
      : null;
  const ownPlanLabel =
    ownPlan && ownHmo ? [shortHmoName(ownHmo.name), ownTier].filter(Boolean).join(' · ') : null;

  function flash(text: string, tone: 'saved' | 'note') {
    setNotice({ text, tone });
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(null), SAVED_NOTICE_MS);
  }

  /** Sends one report. `fromPicker` moves focus to the outcome, since the picker closes. */
  async function send(kind: ConfirmationKind, plan?: ReportedPlan, fromPicker = false) {
    if (pending || submitted.has(kind)) return;
    setPending(kind);
    setError(null);
    setNotice(null);
    try {
      await onSubmit(kind, plan);
      setChoice(null);
      flash('Saved, thank you', 'saved');
      if (fromPicker) statusRef.current?.focus();
    } catch (caught) {
      const failure = describeFailure(caught);
      if (failure.repeat) {
        setChoice(null);
        flash(failure.text, 'note');
        if (fromPicker) statusRef.current?.focus();
      } else {
        setError(failure.text);
      }
    } finally {
      setPending(null);
    }
  }

  function report(kind: ConfirmationKind) {
    if (pending || submitted.has(kind)) return;
    if (!isHmoReport(kind)) {
      void send(kind);
      return;
    }
    if (ownPlan) {
      void send(kind, ownPlan);
      return;
    }
    // No complete plan on file: ask which one was presented, keeping anything
    // already chosen when switching between accepted and rejected.
    setError(null);
    setChoice((current) => ({
      kind,
      hmoId: current?.hmoId ?? ownHmo?.id ?? '',
      planTier: current?.planTier ?? '',
    }));
  }

  function cancelChoice() {
    const opener = choice ? buttons.current[choice.kind] : null;
    setChoice(null);
    setError(null);
    opener?.focus();
  }

  return (
    <section aria-labelledby="desk-verification-title">
      <h3
        id="desk-verification-title"
        className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400"
      >
        Help keep this listing accurate
      </h3>

      {lines.length > 0 && (
        <ul aria-label="Reported by patients" className="mb-2 space-y-1">
          {lines.map((line) => {
            const positive = line.tone === 'positive';
            const Icon = positive ? CircleCheck : TriangleAlert;
            return (
              <li
                key={`${line.kind}:${line.text}`}
                className={`flex items-start gap-1.5 text-xs ${
                  positive ? 'text-slate-700 dark:text-slate-300' : 'text-amber-700 dark:text-amber-300'
                }`}
              >
                <Icon
                  className={`mt-px h-3.5 w-3.5 shrink-0 ${
                    positive
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                  aria-hidden="true"
                />
                {line.text}
              </li>
            );
          })}
        </ul>
      )}

      <p className="mb-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        Called or visited? One tap tells other patients what you found.{' '}
        {ownPlanLabel
          ? `HMO reports are filed under ${ownPlanLabel}.`
          : 'An HMO report asks which plan you presented.'}
      </p>

      <div className="grid grid-cols-2 gap-2">
        {DESK_REPORTS.map(({ kind, label, icon: Icon }) => {
          const done = submitted.has(kind);
          const opensPicker = isHmoReport(kind) && !ownPlan && !done;
          return (
            <button
              key={kind}
              ref={(node) => {
                buttons.current[kind] = node;
              }}
              type="button"
              onClick={() => report(kind)}
              disabled={done || pending !== null}
              aria-expanded={opensPicker ? choice?.kind === kind : undefined}
              aria-controls={opensPicker && choice?.kind === kind ? pickerId : undefined}
              className={`${REPORT_BUTTON} ${done ? REPORT_BUTTON_DONE : REPORT_BUTTON_IDLE}`}
            >
              {pending === kind ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
              ) : done ? (
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {label}
                {done && <span className="sr-only"> (reported)</span>}
              </span>
            </button>
          );
        })}
      </div>

      {choice && (
        <PlanPicker
          // A fresh picker per question, so focus lands in it each time it opens.
          key={choice.kind}
          id={pickerId}
          hmos={hmos}
          choice={choice}
          saving={pending === choice.kind}
          onChange={(next) => setChoice({ ...choice, ...next })}
          onSave={(plan) => send(choice.kind, plan, true)}
          onCancel={cancelChoice}
        />
      )}

      {/* Always in the tree, so screen readers announce the text when it appears. */}
      <p
        ref={statusRef}
        role="status"
        tabIndex={-1}
        className={`mt-2 min-h-4 text-xs font-medium focus:outline-none ${
          notice?.tone === 'note'
            ? 'text-slate-600 dark:text-slate-300'
            : 'text-emerald-700 dark:text-emerald-300'
        }`}
      >
        {notice?.text ?? ''}
      </p>
      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}

/**
 * "Which plan was accepted?": the HMO, then its plan tier. Shown when an HMO
 * report is tapped and the patient has no complete plan on file, so every HMO
 * report names the plan it is about.
 */
function PlanPicker({
  id,
  hmos,
  choice,
  saving,
  onChange,
  onSave,
  onCancel,
}: {
  id: string;
  hmos: readonly Hmo[];
  choice: PlanChoice;
  saving: boolean;
  onChange: (next: { hmoId: string; planTier: string }) => void;
  onSave: (plan: ReportedPlan) => void;
  onCancel: () => void;
}) {
  const hmoRef = useRef<HTMLSelectElement>(null);
  const planRef = useRef<HTMLSelectElement>(null);
  // Start on the first thing still to choose.
  const [startOnPlan] = useState(choice.hmoId !== '');

  useEffect(() => {
    (startOnPlan ? planRef : hmoRef).current?.focus();
  }, [startOnPlan]);

  const hmo = hmos.find((entry) => entry.id === choice.hmoId) ?? null;
  const plans = getPlansForHmo(hmo);
  const groups = groupPlansByCategory(plans);
  const needsTier = plans.length > 0;

  return (
    <form
      id={id}
      aria-labelledby={`${id}-title`}
      onSubmit={(event) => {
        event.preventDefault();
        if (!hmo || (needsTier && !choice.planTier) || saving) return;
        onSave({ hmoId: hmo.id, planTier: needsTier ? choice.planTier : null });
      }}
      className="mt-2 space-y-2.5 rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60"
    >
      <p id={`${id}-title`} className="text-sm font-medium text-slate-800 dark:text-slate-100">
        {choice.kind === 'hmo_accepted' ? 'Which plan was accepted?' : 'Which plan was rejected?'}
      </p>

      <div>
        <label
          htmlFor={`${id}-hmo`}
          className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400"
        >
          HMO
        </label>
        <div className="relative">
          <select
            ref={hmoRef}
            id={`${id}-hmo`}
            required
            value={choice.hmoId}
            onChange={(event) => onChange({ hmoId: event.target.value, planTier: '' })}
            className={PLAN_SELECT}
          >
            <option value="">Choose an HMO</option>
            {hmos.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute inset-y-0 right-3 my-auto h-4 w-4 text-slate-400 dark:text-slate-500"
            aria-hidden="true"
          />
        </div>
      </div>

      {(needsTier || !hmo) && (
        <div>
          <label
            htmlFor={`${id}-plan`}
            className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400"
          >
            Plan
          </label>
          <div className="relative">
            <select
              ref={planRef}
              id={`${id}-plan`}
              required
              disabled={!hmo}
              value={choice.planTier}
              onChange={(event) => onChange({ hmoId: choice.hmoId, planTier: event.target.value })}
              className={PLAN_SELECT}
            >
              <option value="">{hmo ? 'Choose a plan' : 'Choose an HMO first'}</option>
              {groups.length > 1
                ? groups.map((group) => (
                    <optgroup key={group.category} label={group.category}>
                      {group.plans.map((plan) => (
                        <option key={plan.name} value={plan.name}>
                          {plan.name}
                        </option>
                      ))}
                    </optgroup>
                  ))
                : plans.map((plan) => (
                    <option key={plan.name} value={plan.name}>
                      {plan.name}
                    </option>
                  ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute inset-y-0 right-3 my-auto h-4 w-4 text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button type="submit" disabled={saving} className={SAVE_BUTTON}>
          {saving && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />}
          Save report
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className={`${REPORT_BUTTON} ${REPORT_BUTTON_IDLE}`}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
