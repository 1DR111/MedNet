import type { SupabaseClient } from '@supabase/supabase-js';
import { FALLBACK_PLAN_DETAILS } from '@/lib/hmoCatalog';
import { computeFacilityOpenStatus } from '@/lib/hours';
import type { Facility, FacilityType, Hmo, HmoPlanDetail, PlanTier } from '@/types/database';

/* -------------------------------------------------------------------------- */
/*                                    Types                                   */
/* -------------------------------------------------------------------------- */

/** One row of the `facility_hmos` join as returned by {@link FACILITY_SELECT}. */
export interface FacilityHmoJoin {
  /** Foreign key to {@link Hmo.id}. */
  hmo_id: string;
  /** Plans accepted for this HMO; may contain `'All'` as a wildcard. */
  accepted_tiers: PlanTier[];
  /**
   * The embedded HMO with its contact details but not `plan_details`: that
   * catalog is loaded once through {@link getHmos} and looked up by `hmo_id`
   * instead of travelling with every facility row. `null` only if the
   * referenced row is missing.
   */
  hmos: Pick<Hmo, 'id' | 'name' | 'code' | 'logo_url' | 'description' | 'helpline' | 'website'> | null;
}

/** A facility with its accepted HMOs embedded. */
export interface FacilityWithHMO extends Facility {
  facility_hmos: FacilityHmoJoin[];
}

/* -------------------------------------------------------------------------- */
/*                               Facility types                               */
/* -------------------------------------------------------------------------- */

/** How one facility category is named and drawn, shared by chips, cards, pins and the legend. */
export interface FacilityTypeInfo {
  /** Singular label for a listing: "Hospital", "Eye Care". */
  label: string;
  /** Filter chip and legend label: "Hospitals", "Eye Care". */
  plural: string;
  /** Letter inside the map pin and the legend key. */
  initial: string;
  /** Solid pin colour (Tailwind 600 shades). */
  color: string;
  /** Other ways patients write this category; search matches them like the label. */
  terms: string[];
}

/**
 * Every facility category, in the order the filter chips and the map legend
 * list them. `Record<FacilityType, ...>` keeps the table exhaustive: a kind
 * added to {@link FacilityType} without a row here is a compile error.
 */
export const FACILITY_TYPE_INFO: Record<FacilityType, FacilityTypeInfo> = {
  // Colours are Tailwind 600 shades: emerald, teal, violet, amber, sky, indigo, rose.
  hospital: { label: 'Hospital', plural: 'Hospitals', initial: 'H', color: '#059669', terms: [] },
  clinic: { label: 'Clinic', plural: 'Clinics', initial: 'C', color: '#0d9488', terms: [] },
  pharmacy: { label: 'Pharmacy', plural: 'Pharmacies', initial: 'P', color: '#7c3aed', terms: ['Chemist'] },
  laboratory: {
    label: 'Laboratory',
    plural: 'Labs',
    initial: 'L',
    color: '#d97706',
    terms: ['Laboratories', 'Lab'],
  },
  dental: {
    label: 'Dental Clinic',
    plural: 'Dental',
    initial: 'D',
    color: '#0284c7',
    terms: ['Dentist', 'Dental Clinics'],
  },
  eye: {
    label: 'Eye Care',
    plural: 'Eye Care',
    initial: 'E',
    color: '#4f46e5',
    terms: ['Eye Clinic', 'Eye Clinics', 'Optician'],
  },
  specialist: {
    label: 'Specialist Centre',
    plural: 'Specialist',
    initial: 'S',
    color: '#e11d48',
    terms: ['Specialist Centres', 'Specialist Care'],
  },
};

/** The categories in display order. */
export const FACILITY_TYPES = Object.keys(FACILITY_TYPE_INFO) as FacilityType[];

/** True for a string the app knows as a facility category. */
export function isFacilityType(value: unknown): value is FacilityType {
  return typeof value === 'string' && (FACILITY_TYPES as readonly string[]).includes(value);
}

/** In-memory filter options understood by {@link filterFacilities}. */
export interface FacilityFilters {
  /**
   * Case-insensitive match against name, address, city, category label, and
   * every specialty and service. Everyday words also find their medical
   * names ("teeth" finds Dental, "bone" finds Orthopedics); see
   * `SEARCH_SYNONYMS`.
   */
  searchQuery?: string;
  /**
   * Restrict to one category; `'all'` or `undefined` means no restriction.
   * Hospitals and clinics with that department in house match too; see
   * {@link facilityMatchesCategory}.
   */
  facilityType?: FacilityType | 'all';
  /** Only facilities that list this HMO. `null` or `undefined` means any. */
  hmoId?: string | null;
  /**
   * Only facilities whose accepted tiers (for the chosen HMO, or any HMO when
   * `hmoId` is not set) contain this plan exactly, or the `'All'` wildcard.
   */
  planTier?: string | null;
  /**
   * Only facilities open at this moment in West Africa Time: open 24/7, or
   * inside their structured opening hours. Facilities whose hours are not
   * structured are left out, since they cannot be shown to be open.
   */
  onlyOpenNow?: boolean;
  /** Only facilities open around the clock. */
  only24Hours?: boolean;
  /** Only facilities with emergency services. */
  onlyEmergency?: boolean;
}

/* -------------------------------------------------------------------------- */
/*                                  Fetching                                  */
/* -------------------------------------------------------------------------- */

/** Every `hmos` column the app reads; HMO queries select this, ordered by name. */
export const HMO_SELECT = 'id, name, code, logo_url, description, helpline, website, plan_details';

/**
 * Column list used for every facility query, so types and query stay in sync.
 * The embedded HMO carries its contact details but not `plan_details`; see
 * {@link FacilityHmoJoin.hmos}.
 */
export const FACILITY_SELECT =
  '*, facility_hmos(hmo_id, accepted_tiers, hmos(id, name, code, logo_url, description, helpline, website))';

/**
 * Loads every HMO with its contact details and plan catalog, ordered by name.
 * Works with either Supabase client. Throws if the query fails so callers can
 * surface a single error path.
 */
export async function getHmos(supabase: SupabaseClient): Promise<Hmo[]> {
  const { data, error } = await supabase
    .from('hmos')
    .select(HMO_SELECT)
    .order('name', { ascending: true })
    .overrideTypes<Hmo[], { merge: false }>();

  if (error) {
    throw new Error(`Could not load HMOs: ${error.message}`);
  }

  return data ?? [];
}

/**
 * Loads every facility with its accepted HMOs, ordered by name.
 *
 * Works with either the browser or the server Supabase client.
 * Throws if the query fails so callers can surface a single error path.
 */
export async function fetchFacilitiesWithHMOs(supabase: SupabaseClient): Promise<FacilityWithHMO[]> {
  const { data, error } = await supabase
    .from('facilities')
    .select(FACILITY_SELECT)
    .order('name', { ascending: true })
    .overrideTypes<FacilityWithHMO[], { merge: false }>();

  if (error) {
    throw new Error(`Could not load facilities: ${error.message}`);
  }

  // A row whose `type` the app does not know (a typo, or a category added in
  // the database before the code) has no label, icon or pin colour, so it is
  // left out rather than breaking the whole dashboard. The server log names
  // it so the row can be fixed.
  const rows = data ?? [];
  const skipped = rows.filter((facility) => !isFacilityType(facility.type));
  if (skipped.length > 0) {
    console.warn(
      `Skipped ${skipped.length} facility row(s) with an unknown type: ${skipped
        .map((facility) => `${facility.name} (${String(facility.type)})`)
        .join(', ')}`,
    );
    return rows.filter((facility) => isFacilityType(facility.type));
  }
  return rows;
}

/* -------------------------------------------------------------------------- */
/*                                  Matching                                  */
/* -------------------------------------------------------------------------- */

/** Wildcard a facility can list instead of individual plan names. */
export const ALL_TIERS_WILDCARD = 'All';

/** Normalises user or database input for exact plan-name comparison. */
function normaliseTier(value: string | null | undefined): string {
  return (value ?? '').trim();
}

/** True when `acceptedTiers` covers `planTier` exactly, or lists the wildcard. */
export function tiersAcceptPlan(acceptedTiers: readonly string[], planTier: string): boolean {
  const wanted = normaliseTier(planTier);
  if (!wanted) return true;
  return acceptedTiers.some((tier) => {
    const accepted = normaliseTier(tier);
    return accepted === ALL_TIERS_WILDCARD || accepted === wanted;
  });
}

/**
 * Finds the `facility_hmos` row that satisfies the given HMO and/or plan.
 *
 * - Both set: the row must be for that HMO and accept that plan.
 * - Only `hmoId`: any row for that HMO.
 * - Only `planTier`: any row accepting that plan.
 * - Neither: `null` (there is nothing to match against).
 */
export function findHmoMatch(
  facility: Pick<FacilityWithHMO, 'facility_hmos'>,
  hmoId?: string | null,
  planTier?: string | null,
): FacilityHmoJoin | null {
  const wantedHmo = (hmoId ?? '').trim();
  const wantedTier = normaliseTier(planTier);
  if (!wantedHmo && !wantedTier) return null;

  return (
    facility.facility_hmos.find((row) => {
      if (wantedHmo && row.hmo_id !== wantedHmo) return false;
      if (wantedTier && !tiersAcceptPlan(row.accepted_tiers, wantedTier)) return false;
      return true;
    }) ?? null
  );
}

/* -------------------------------------------------------------------------- */
/*                                  Filtering                                 */
/* -------------------------------------------------------------------------- */

/** Keywords this short must match a whole word: "ent" is not in "dental". */
const WHOLE_WORD_LENGTH = 3;

const keywordPatterns = new Map<string, RegExp>();

/**
 * Matches `keyword` at the start of a word in lower-cased text, so
 * "ophthalmolog" finds "Ophthalmology (Eye Care)" while "ent" finds
 * "ENT (Ear, Nose & Throat)" but not "Dental" or "Outpatient".
 */
function keywordPattern(keyword: string): RegExp {
  let pattern = keywordPatterns.get(keyword);
  if (!pattern) {
    const escaped = keyword.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wholeWord = keyword.length <= WHOLE_WORD_LENGTH ? '(?![a-z0-9])' : '';
    pattern = new RegExp(`(^|[^a-z0-9])${escaped}${wholeWord}`);
    keywordPatterns.set(keyword, pattern);
  }
  return pattern;
}

/** True when `text` mentions any of `keywords`, case-insensitively. */
function mentions(text: string, keywords: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return keywords.some((keyword) => keywordPattern(keyword).test(lower));
}

/** What a facility treats and offers: its specialties, then its services. */
function capabilitiesOf(facility: Pick<Facility, 'specialties' | 'services'>): string[] {
  return [...(facility.specialties ?? []), ...(facility.services ?? [])];
}

/**
 * Words in a hospital's or clinic's specialties and services that show it
 * runs a department of another category in house. Categories without a row
 * (hospital, clinic, pharmacy) match by type only.
 */
const CATEGORY_KEYWORDS: Partial<Record<FacilityType, readonly string[]>> = {
  eye: ['eye', 'ophthalmolog', 'optometr', 'optical', 'vision'],
  dental: ['dental', 'dentist', 'orthodont', 'maxillofacial', 'oral'],
  specialist: [
    'ent',
    'ear, nose',
    'cardiology',
    'orthopedic',
    'orthopaedic',
    'neurology',
    'urology',
    'oncology',
    'fertility',
    'ivf',
    'endoscopy',
  ],
  laboratory: [
    'radiology',
    'mri',
    'ct scan',
    'diagnostics & imaging',
    'diagnostic imaging',
    'molecular',
  ],
};

/** Scanner keywords: a hospital is only said to have CT or MRI when it lists one. */
const SCANNER_KEYWORDS = ['mri', 'ct scan'] as const;

/**
 * Whether a facility belongs under a category chip. A facility of that type
 * always does. A hospital or clinic also does when its specialties or
 * services show the department in house, so "Eye Care" lists the eye clinics
 * and the multi-specialty hospitals with an ophthalmology unit.
 */
export function facilityMatchesCategory(
  facility: Pick<FacilityWithHMO, 'type' | 'specialties' | 'services'>,
  category: FacilityType,
): boolean {
  if (facility.type === category) return true;
  if (facility.type !== 'hospital' && facility.type !== 'clinic') return false;
  const keywords = CATEGORY_KEYWORDS[category];
  if (!keywords) return false;
  return capabilitiesOf(facility).some((item) => mentions(item, keywords));
}

/**
 * The badge for a hospital or clinic listed under another category because
 * of an in-house department, e.g. "In-house Eye Care Dept". `null` when the
 * facility is of that category itself, or does not match it.
 */
export function inHouseDepartmentLabel(
  facility: Pick<FacilityWithHMO, 'type' | 'specialties' | 'services'>,
  category: FacilityType | 'all' | null | undefined,
): string | null {
  if (!category || category === 'all' || facility.type === category) return null;
  if (!facilityMatchesCategory(facility, category)) return null;
  switch (category) {
    case 'eye':
      return 'In-house Eye Care Dept';
    case 'dental':
      return 'In-house Dental Dept';
    case 'specialist':
      return facility.type === 'hospital' ? 'Multi-Specialty Hospital' : 'In-house Specialist Care';
    case 'laboratory':
      return capabilitiesOf(facility).some((item) => mentions(item, SCANNER_KEYWORDS))
        ? 'In-house CT / MRI & Lab'
        : 'In-house Diagnostics & Imaging';
    default:
      return null;
  }
}

/**
 * Everyday words mapped to the medical names facilities list. A query
 * containing one of `terms` as a word also matches any specialty or service
 * that mentions one of `needles`.
 */
const SEARCH_SYNONYMS: readonly { terms: readonly string[]; needles: readonly string[] }[] = [
  {
    terms: ['eye', 'eyes', 'optical', 'glasses', 'vision'],
    needles: ['eye', 'ophthalmolog', 'optometr', 'optical'],
  },
  {
    terms: ['dentist', 'dentists', 'teeth', 'tooth'],
    needles: ['dental', 'dentist', 'orthodont'],
  },
  { terms: ['ent', 'ear', 'ears', 'nose', 'throat'], needles: ['ent', 'ear, nose'] },
  { terms: ['bone', 'bones', 'fracture', 'fractures'], needles: ['orthopedic', 'orthopaedic'] },
  {
    terms: ['child', 'children', 'kid', 'kids', 'baby', 'babies'],
    needles: ['pediatric', 'paediatric'],
  },
];

/** A parsed search query. */
interface SearchMatcher {
  /** Whether a name, address, label, specialty or service matches the query itself. */
  matchesText: (text: string) => boolean;
  /** Whether a specialty or service matches a synonym of the query. */
  matchesSynonym: (text: string) => boolean;
}

/**
 * Parses a search query; `null` when it is empty. Queries of up to three
 * letters match at the start of a word, so "ent" finds ENT departments
 * rather than every "Dental" and "Outpatient"; longer ones match anywhere.
 */
function createSearchMatcher(rawQuery: string | null | undefined): SearchMatcher | null {
  const query = (rawQuery ?? '').trim().toLowerCase();
  if (!query) return null;

  const wordStart =
    query.length <= WHOLE_WORD_LENGTH
      ? new RegExp(`(^|[^a-z0-9])${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
      : null;
  const words = query.split(/[^a-z0-9]+/).filter(Boolean);
  const needles = SEARCH_SYNONYMS.filter((group) =>
    group.terms.some((term) => words.includes(term)),
  ).flatMap((group) => group.needles);

  return {
    matchesText: (text) => {
      const lower = text.toLowerCase();
      return wordStart ? wordStart.test(lower) : lower.includes(query);
    },
    matchesSynonym: (text) => needles.length > 0 && mentions(text, needles),
  };
}

/**
 * A facility's specialties with the ones that explain why it is listed first:
 * those matching the active category's department keywords or the search
 * query. `matched` is how many of the leading items matched.
 */
export function orderSpecialties(
  specialties: readonly string[] | null | undefined,
  options: { category?: FacilityType | 'all' | null; searchQuery?: string | null } = {},
): { items: string[]; matched: number } {
  const items = (specialties ?? []).map((item) => item.trim()).filter(Boolean);
  const keywords =
    options.category && options.category !== 'all' ? (CATEGORY_KEYWORDS[options.category] ?? []) : [];
  const search = createSearchMatcher(options.searchQuery);
  if (keywords.length === 0 && !search) return { items, matched: 0 };

  const isMatch = (item: string) =>
    mentions(item, keywords) ||
    (search !== null && (search.matchesText(item) || search.matchesSynonym(item)));
  const matching = items.filter(isMatch);
  return { items: [...matching, ...items.filter((item) => !isMatch(item))], matched: matching.length };
}

/**
 * Filters facilities in memory. Pure: never mutates its inputs and returns a
 * new array. Every filter is optional; unset filters are ignored.
 *
 * Under a category with in-house matches (Eye Care, Dental, Specialist,
 * Labs) the dedicated facilities of that type come first, then the hospitals
 * and clinics with the department; each group keeps its incoming order.
 *
 * `now` is the moment `onlyOpenNow` is judged at; pass the screen's clock so
 * the list and the "Open now" badges agree.
 */
export function filterFacilities(
  facilities: readonly FacilityWithHMO[],
  filters: FacilityFilters,
  now: Date = new Date(),
): FacilityWithHMO[] {
  const search = createSearchMatcher(filters.searchQuery);
  const type = filters.facilityType && filters.facilityType !== 'all' ? filters.facilityType : null;
  const hmoId = (filters.hmoId ?? '').trim() || null;
  const planTier = normaliseTier(filters.planTier) || null;
  const onlyOpenNow = filters.onlyOpenNow === true;
  const only24Hours = filters.only24Hours === true;
  const onlyEmergency = filters.onlyEmergency === true;

  const matched = facilities.filter((facility) => {
    if (type && !facilityMatchesCategory(facility, type)) return false;
    if (onlyOpenNow && computeFacilityOpenStatus(facility, 0, now).isOpen !== true) return false;
    if (only24Hours && !facility.is_open_24_7) return false;
    if (onlyEmergency && !facility.has_emergency_services) return false;

    if (search) {
      // "Galadimawa", "Dental", "Eye" or "Ultrasound" should find a facility
      // by where it is, what kind it is, what it treats and what it offers,
      // not only by what it is called.
      const info = FACILITY_TYPE_INFO[facility.type];
      const capabilities = capabilitiesOf(facility);
      const haystack = [
        facility.name,
        facility.address,
        facility.city,
        info.label,
        info.plural,
        ...info.terms,
        ...capabilities,
      ];
      if (!haystack.some(search.matchesText) && !capabilities.some(search.matchesSynonym)) {
        return false;
      }
    }

    if ((hmoId || planTier) && !findHmoMatch(facility, hmoId, planTier)) return false;

    return true;
  });

  if (!type || !CATEGORY_KEYWORDS[type]) return matched;
  return [
    ...matched.filter((facility) => facility.type === type),
    ...matched.filter((facility) => facility.type !== type),
  ];
}

/* -------------------------------------------------------------------------- */
/*                                  HMO plans                                 */
/* -------------------------------------------------------------------------- */

/** True for a `plan_details` entry with every field the UI reads. */
export function isHmoPlanDetail(value: unknown): value is HmoPlanDetail {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.name === 'string' &&
    candidate.name.trim() !== '' &&
    typeof candidate.category === 'string' &&
    typeof candidate.summary === 'string' &&
    typeof candidate.restrictions === 'string' &&
    Array.isArray(candidate.benefits) &&
    candidate.benefits.every((benefit) => typeof benefit === 'string')
  );
}

/**
 * The plans an HMO offers: its `plan_details` when the row has any, else the
 * built-in catalog for its code (see `hmoCatalog.ts`). Malformed entries in
 * the column are skipped rather than crashing a picker.
 */
export function getPlansForHmo(hmo: Hmo | undefined | null): HmoPlanDetail[] {
  if (!hmo) return [];
  const stored = Array.isArray(hmo.plan_details) ? hmo.plan_details.filter(isHmoPlanDetail) : [];
  if (stored.length > 0) return stored;
  return [...(FALLBACK_PLAN_DETAILS[hmo.code.trim().toUpperCase()] ?? [])];
}

/** Plans grouped by `category` in first-seen order, for `<optgroup>` pickers. */
export function groupPlansByCategory(
  plans: readonly HmoPlanDetail[],
): { category: string; plans: HmoPlanDetail[] }[] {
  const groups: { category: string; plans: HmoPlanDetail[] }[] = [];
  for (const plan of plans) {
    const category = plan.category.trim() || 'Plans';
    const group = groups.find((entry) => entry.category === category);
    if (group) group.plans.push(plan);
    else groups.push({ category, plans: [plan] });
  }
  return groups;
}

/** The plan called `name` (trimmed, case-insensitive), if the HMO publishes one. */
export function findPlan(
  plans: readonly HmoPlanDetail[],
  name: string | null | undefined,
): HmoPlanDetail | null {
  const wanted = normaliseTier(name).toLowerCase();
  if (!wanted) return null;
  return plans.find((plan) => plan.name.trim().toLowerCase() === wanted) ?? null;
}

/**
 * "Leadway Health" reads as "Leadway" and "AVON HMO" as "AVON" where space is
 * short, such as the My HMO chip. A bracketed suffix is dropped, and "Police
 * HMO" keeps its last word because "Police" alone would not name an insurer.
 */
export function shortHmoName(name: string): string {
  const trimmed = name.replace(/\s*\(.*\)\s*$/, '').trim();
  const stripped = trimmed.replace(/\s+(Health|HMO)$/i, '').trim();
  if (!stripped || /^police$/i.test(stripped)) return trimmed;
  return stripped;
}

/** How a facility relates to one patient's HMO and plan. */
export type CoverageStatus =
  | { kind: 'covered'; row: FacilityHmoJoin }
  | { kind: 'other-tiers'; row: FacilityHmoJoin; acceptedTiers: string[] }
  | { kind: 'not-in-network' };

/**
 * Whether `facility` takes the patient's HMO and, when one is known, their
 * exact plan: covered, accepted only on other tiers, or not in the network.
 */
export function describeCoverage(
  facility: Pick<FacilityWithHMO, 'facility_hmos'>,
  hmoId: string,
  planTier: string | null | undefined,
): CoverageStatus {
  const wantedHmo = hmoId.trim();
  const row = facility.facility_hmos.find((entry) => entry.hmo_id === wantedHmo);
  if (!row) return { kind: 'not-in-network' };
  const wanted = normaliseTier(planTier);
  if (!wanted || tiersAcceptPlan(row.accepted_tiers, wanted)) return { kind: 'covered', row };
  return {
    kind: 'other-tiers',
    row,
    acceptedTiers: row.accepted_tiers.map((tier) => tier.trim()).filter(Boolean),
  };
}
