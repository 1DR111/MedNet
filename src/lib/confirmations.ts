/**
 * Community confirmations: one-tap reports from patients who called or
 * visited a facility ("the phone worked", "my HMO was accepted at the desk").
 * Rows live in `facility_confirmations`. Only real rows are ever shown; a
 * facility with no reports shows nothing.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ConfirmationKind, FacilityConfirmation, Hmo } from '@/types/database';

/* -------------------------------------------------------------------------- */
/*                                  Data layer                                */
/* -------------------------------------------------------------------------- */

const CONFIRMATION_SELECT = 'id, facility_id, user_id, kind, hmo_id, plan_tier, created_at';

/** Newest reports first; older ones than this never change what is shown. */
const MAX_CONFIRMATIONS = 2_000;

export const CONFIRMATION_KINDS: readonly ConfirmationKind[] = [
  'phone_worked',
  'phone_wrong',
  'hmo_accepted',
  'hmo_rejected',
  'closed_when_listed_open',
];

function isFacilityConfirmation(value: unknown): value is FacilityConfirmation {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string' &&
    typeof row.facility_id === 'string' &&
    typeof row.created_at === 'string' &&
    !Number.isNaN(Date.parse(row.created_at)) &&
    (CONFIRMATION_KINDS as readonly unknown[]).includes(row.kind)
  );
}

/**
 * Loads the reports, newest first. Works with either Supabase client. Never
 * throws: a missing table, an empty one or a network failure all come back as
 * an empty list, so the map loads without the freshness lines instead of failing.
 */
export async function fetchFacilityConfirmations(
  supabase: SupabaseClient,
): Promise<FacilityConfirmation[]> {
  try {
    const { data, error } = await supabase
      .from('facility_confirmations')
      .select(CONFIRMATION_SELECT)
      .order('created_at', { ascending: false })
      .limit(MAX_CONFIRMATIONS);

    if (error) {
      console.warn(`Could not load facility confirmations: ${error.message}`);
      return [];
    }
    return Array.isArray(data) ? (data as unknown[]).filter(isFacilityConfirmation) : [];
  } catch (error) {
    console.warn('Could not load facility confirmations:', error);
    return [];
  }
}

/** What a patient submits with one tap. */
export interface ConfirmationPayload {
  facility_id: string;
  /** The signed-in patient's id, or `null` for a guest. */
  user_id?: string | null;
  kind: ConfirmationKind;
  /** For HMO reports: the HMO and plan the patient presented, when known. */
  hmo_id?: string | null;
  plan_tier?: string | null;
}

const NOT_SAVED = 'Could not save your report. Check your connection and try again.';

/**
 * Why a report was not saved:
 * - `duplicate`: the server already has this report from this patient today;
 * - `rate_limited`: too many reports in the last hour;
 * - `needs_plan`: an HMO report was sent without naming the HMO;
 * - `failed`: anything else (network, permissions).
 */
export type ConfirmationFailure = 'duplicate' | 'rate_limited' | 'needs_plan' | 'failed';

/** Thrown by {@link submitFacilityConfirmation}; `message` is fit to show the patient. */
export class ConfirmationError extends Error {
  readonly reason: ConfirmationFailure;

  constructor(reason: ConfirmationFailure, message: string) {
    super(message);
    this.name = 'ConfirmationError';
    this.reason = reason;
  }
}

/** Whether a report of this kind names the HMO plan presented at the desk. */
export function isHmoReport(kind: ConfirmationKind): boolean {
  return kind === 'hmo_accepted' || kind === 'hmo_rejected';
}

/** The database refusals the app words itself (see the guards migration). */
function failureFor(code: string | undefined, status: number | undefined): ConfirmationError {
  if (code === '23505') {
    return new ConfirmationError('duplicate', 'You already sent this report today.');
  }
  if (code === 'PT429' || status === 429) {
    return new ConfirmationError('rate_limited', 'Too many reports for now. Try again in an hour.');
  }
  return new ConfirmationError('failed', NOT_SAVED);
}

/**
 * Saves one report and returns the stored row. An HMO report must name the
 * HMO. Throws a {@link ConfirmationError} with a message fit to show the
 * patient when the report is not saved; the technical reason goes to the
 * console.
 */
export async function submitFacilityConfirmation(
  supabase: SupabaseClient,
  payload: ConfirmationPayload,
): Promise<FacilityConfirmation> {
  const aboutHmo = isHmoReport(payload.kind);
  if (aboutHmo && !payload.hmo_id?.trim()) {
    throw new ConfirmationError('needs_plan', 'Choose the HMO plan you presented first.');
  }
  let result;
  try {
    result = await supabase
      .from('facility_confirmations')
      .insert({
        facility_id: payload.facility_id,
        user_id: payload.user_id ?? null,
        kind: payload.kind,
        // Only HMO reports carry an HMO; a plan never travels without one.
        hmo_id: aboutHmo ? (payload.hmo_id?.trim() || null) : null,
        plan_tier: aboutHmo && payload.hmo_id?.trim() ? (payload.plan_tier?.trim() || null) : null,
      })
      .select(CONFIRMATION_SELECT)
      .single();
  } catch (error) {
    console.warn('Could not save facility confirmation:', error);
    throw new ConfirmationError('failed', NOT_SAVED);
  }

  if (result.error) {
    const failure = failureFor(result.error.code, result.status);
    // A repeat or a rate limit is the guard working, not a fault worth a warning.
    if (failure.reason === 'failed') {
      console.warn(`Could not save facility confirmation: ${result.error.message}`);
    }
    throw failure;
  }
  if (!isFacilityConfirmation(result.data)) {
    console.warn('Could not save facility confirmation: unexpected reply', result.data);
    throw new ConfirmationError('failed', NOT_SAVED);
  }
  return result.data;
}

/* -------------------------------------------------------------------------- */
/*                                   Summary                                  */
/* -------------------------------------------------------------------------- */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** How long a "number wrong" or "HMO rejected" report keeps counting. */
const RECENT_WINDOW_MS = 30 * DAY_MS;
/** How long a "closed during listed hours" report raises a caution. */
const CLOSED_REPORT_WINDOW_MS = DAY_MS;

/** An HMO report, with the insurer's name looked up. */
export interface HmoReport {
  /** The HMO's name, or "An HMO plan" when the patient reported without one set. */
  hmoName: string;
  planTier: string | null;
  createdAt: string;
}

/** Everything patients have reported about one facility. */
export interface FacilityConfirmationSummary {
  /** Most recent "phone worked" report. */
  lastPhoneConfirmedAt: string | null;
  /** "Number wrong" reports in the last 30 days. */
  recentPhoneWrongCount: number;
  /** Most recent "number wrong" report in the last 30 days. */
  lastPhoneWrongAt: string | null;
  /** Most recent "HMO accepted" report. */
  lastHmoAccepted: HmoReport | null;
  /** Most recent "HMO rejected" report in the last 30 days. */
  recentHmoRejected: HmoReport | null;
  /** "Closed during listed hours" reports in the last 24 hours. */
  recentClosedReports24h: number;
}

/** Label for an HMO report made without an HMO attached. */
const UNNAMED_HMO = 'An HMO plan';

/**
 * Groups reports by facility. A facility appears in the result only when it
 * has at least one report, so "no entry" always means "nothing to show".
 */
export function summarizeConfirmationsByFacility(
  confirmations: readonly FacilityConfirmation[],
  hmos: readonly Pick<Hmo, 'id' | 'name'>[],
  now: Date = new Date(),
): Map<string, FacilityConfirmationSummary> {
  const hmoNames = new Map(hmos.map((hmo) => [hmo.id, hmo.name]));
  const nowMs = now.getTime();
  const summaries = new Map<string, FacilityConfirmationSummary>();

  const toReport = (row: FacilityConfirmation): HmoReport => {
    const name = row.hmo_id ? hmoNames.get(row.hmo_id) : undefined;
    return {
      hmoName: name ?? UNNAMED_HMO,
      // A plan name only makes sense beside the HMO it belongs to.
      planTier: name ? (row.plan_tier?.trim() || null) : null,
      createdAt: row.created_at,
    };
  };
  const isLater = (candidate: string, current: string | null | undefined) =>
    !current || Date.parse(candidate) > Date.parse(current);

  for (const row of confirmations) {
    const createdMs = Date.parse(row.created_at);
    if (Number.isNaN(createdMs)) continue;
    const age = nowMs - createdMs;

    let summary = summaries.get(row.facility_id);
    if (!summary) {
      summary = {
        lastPhoneConfirmedAt: null,
        recentPhoneWrongCount: 0,
        lastPhoneWrongAt: null,
        lastHmoAccepted: null,
        recentHmoRejected: null,
        recentClosedReports24h: 0,
      };
      summaries.set(row.facility_id, summary);
    }

    switch (row.kind) {
      case 'phone_worked':
        if (isLater(row.created_at, summary.lastPhoneConfirmedAt)) {
          summary.lastPhoneConfirmedAt = row.created_at;
        }
        break;
      case 'phone_wrong':
        if (age <= RECENT_WINDOW_MS) {
          summary.recentPhoneWrongCount += 1;
          if (isLater(row.created_at, summary.lastPhoneWrongAt)) summary.lastPhoneWrongAt = row.created_at;
        }
        break;
      case 'hmo_accepted':
        if (isLater(row.created_at, summary.lastHmoAccepted?.createdAt)) {
          summary.lastHmoAccepted = toReport(row);
        }
        break;
      case 'hmo_rejected':
        if (age <= RECENT_WINDOW_MS && isLater(row.created_at, summary.recentHmoRejected?.createdAt)) {
          summary.recentHmoRejected = toReport(row);
        }
        break;
      case 'closed_when_listed_open':
        if (age <= CLOSED_REPORT_WINDOW_MS) summary.recentClosedReports24h += 1;
        break;
    }
  }

  return summaries;
}

/* -------------------------------------------------------------------------- */
/*                                 Presentation                               */
/* -------------------------------------------------------------------------- */

/**
 * `just now`, `15m ago`, `3h ago`, `2d ago`, `1w ago`, then months and years.
 * A timestamp slightly in the future (clock drift) reads as `just now`; an
 * unreadable one as an empty string.
 */
export function formatRelativeTime(isoDate: string, now: Date = new Date()): string {
  const then = Date.parse(isoDate);
  if (Number.isNaN(then)) return '';
  const elapsed = now.getTime() - then;
  if (elapsed < 60_000) return 'just now';
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(elapsed / HOUR_MS);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(elapsed / DAY_MS);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

/** "Leadway Health Pro Max", or just the HMO when no plan was attached. */
function hmoReportName(report: HmoReport): string {
  return report.planTier ? `${report.hmoName} ${report.planTier}` : report.hmoName;
}

/** One line of what patients reported, with whether it is good news or a warning. */
export interface FreshnessLine {
  kind: 'phone' | 'hmo' | 'closed';
  tone: 'positive' | 'caution';
  text: string;
  /** When the report behind the line was made; `null` for a count. */
  at: string | null;
}

/**
 * Every line the reports support, most recent first. A later contrary report
 * replaces an earlier one about the same thing: a phone that worked last week
 * and was reported wrong yesterday reads as wrong.
 */
export function describeConfirmations(
  summary: FacilityConfirmationSummary | null | undefined,
  now: Date = new Date(),
): FreshnessLine[] {
  if (!summary) return [];
  const lines: FreshnessLine[] = [];
  const later = (a: string | null | undefined, b: string | null | undefined) =>
    Boolean(a) && (!b || Date.parse(a as string) > Date.parse(b));

  const wrongCount = summary.recentPhoneWrongCount;
  if (summary.lastPhoneWrongAt && later(summary.lastPhoneWrongAt, summary.lastPhoneConfirmedAt)) {
    lines.push({
      kind: 'phone',
      tone: 'caution',
      text: `Phone reported wrong ${formatRelativeTime(summary.lastPhoneWrongAt, now)}${
        wrongCount > 1 ? ` (${wrongCount} reports in 30 days)` : ''
      }`,
      at: summary.lastPhoneWrongAt,
    });
  } else if (summary.lastPhoneConfirmedAt) {
    lines.push({
      kind: 'phone',
      tone: 'positive',
      text: `Phone confirmed ${formatRelativeTime(summary.lastPhoneConfirmedAt, now)}`,
      at: summary.lastPhoneConfirmedAt,
    });
  }

  const accepted = summary.lastHmoAccepted;
  const rejected = summary.recentHmoRejected;
  if (rejected && later(rejected.createdAt, accepted?.createdAt)) {
    lines.push({
      kind: 'hmo',
      tone: 'caution',
      text: `${hmoReportName(rejected)} rejected at desk ${formatRelativeTime(rejected.createdAt, now)}`,
      at: rejected.createdAt,
    });
  } else if (accepted) {
    lines.push({
      kind: 'hmo',
      tone: 'positive',
      text: `${hmoReportName(accepted)} accepted at desk ${formatRelativeTime(accepted.createdAt, now)}`,
      at: accepted.createdAt,
    });
  }

  lines.sort((a, b) => Date.parse(b.at ?? '') - Date.parse(a.at ?? ''));

  if (summary.recentClosedReports24h > 0) {
    const count = summary.recentClosedReports24h;
    lines.push({
      kind: 'closed',
      tone: 'caution',
      text: `${count} ${count === 1 ? 'report' : 'reports'} of closed during listed hours in the last 24 hours`,
      at: null,
    });
  }
  return lines;
}

/**
 * The single line a card shows: the most recent phone or HMO report. `null`
 * when the facility has none, so a card never shows placeholder text.
 */
export function freshnessLine(
  summary: FacilityConfirmationSummary | null | undefined,
  now: Date = new Date(),
): FreshnessLine | null {
  return describeConfirmations(summary, now).find((line) => line.kind !== 'closed') ?? null;
}
