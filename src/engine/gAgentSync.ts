import {
  CabinClass,
  CurrencyType,
  FareTier,
  GAgentRowStatus,
  MarketStats,
  OfferSummary,
  Route,
  StopFilter,
  TrackingMode,
  TripType,
  WindowDateCandidate,
  WindowDateEntry,
} from '../types';
import { MarketObservation } from '../services/marketVault';
import { AIRPORT_DICTIONARY } from '../config';
import { SEED_ROUTE_ID, generateAeroFluxTrajectory } from './aeroflux';
import { normalizeFareTier } from './bagPricing';

// ============================================================================
// FARETASMIC! v6 G-AGENT CSV PARSER, DIFF ENGINE & ARCHIVE RECONCILER
// Strictly aligned with 52-col POOHTRAX + 53-col Scrooge Grotto CSV contract
// ============================================================================

export interface ParsedGAgentRow {
  rowNumber: number;
  poohtraxId: string;
  tripName: string;
  trackingMode?: TrackingMode;
  primaryKey: string; // poohtraxId || routeId
  timestamp: string;
  timestampNominal: string;
  driftMinutes: number;
  routeId: string;
  routeTag: string;
  tripType: TripType;
  origin: string;
  destination: string;
  returnOrigin?: string;
  returnDestination?: string;
  travelWindow: string;
  departureDate: string;
  returnDate: string;
  daysOut: number;
  dayOfWeek: string;
  pax: number;
  cabin: CabinClass;
  rank: number;
  airline: string;
  operatingAirlineCode: string;
  operatingAirline: string;
  flightNumber: string;
  aircraft: string;
  stops: number;
  layoverAirports: string;
  durationMin: number;
  departTime: string;
  arriveTime: string;
  returnAirline: string;
  returnFlightNumber: string;
  returnStops: number;
  returnDurationMin: number;
  returnDepartTime: string;
  returnArriveTime: string;
  basePrice: number;
  currency: CurrencyType;
  rawCurrency: string;
  fareClass: string;
  fareTier: FareTier;
  carryOnIncluded: boolean;
  freeBagsCount: number;
  bagFee: number;
  fxToUsd: number;
  effectiveUsdWith1Bag: number;
  typicalLowUsd?: number;
  typicalHighUsd?: number;
  priceLevel: string;
  bestValueDate: string;
  googleFlightInsight: string;
  bookingUrl: string;
  status: GAgentRowStatus;
  rawStatus: string;
  notes: string;
  archivedAt?: string;
  compositeKey: string;
  comparableBaseUsd: number;
}

export interface GAgentRowWarning {
  rowNumber: number;
  routeId: string;
  departureDate: string;
  flightLabel: string;
  status: string;
  reason: string;
}

export interface GAgentParseResult {
  headers: string[];
  totalRows: number;
  dedupedRows: number;
  healedShiftRows: number;
  hasArchivedAtColumn: boolean;
  statusCounts: Record<GAgentRowStatus, number>;
  warnings: GAgentRowWarning[];
  bookableRows: ParsedGAgentRow[];
  allValidRows: ParsedGAgentRow[];
  latestTimestamp: string | null;
}

export interface DiscoveredNewPooh {
  primaryKey: string;
  poohtraxId: string;
  agentRouteId: string;
  trackingMode?: TrackingMode;
  sheetTripName: string;
  isDefaultTripName: boolean;
  suggestedTag: string;
  origin: string;
  dest: string;
  tripType: TripType;
  cabin: CabinClass;
  currency: CurrencyType;
  depDate: string;
  retDate: string;
  travelWindow: string;
  pax: number;
  stopFilter: StopFilter;
  airlines: string[];
  latestLowestFare: number;
  runCount: number;
  latestPullAt: string;
  latestObservation: MarketObservation;
}

export interface AutoLinkPooh {
  existingRoute: Route;
  primaryKey: string;
  poohtraxId: string;
  agentRouteId: string;
  trackingMode?: TrackingMode;
  sheetTripName: string;
  isDefaultTripName: boolean;
  travelWindow: string;
  runCount: number;
  latestPullAt: string;
}

export interface SheetTripNameUpdate {
  existingRoute: Route;
  primaryKey: string;
  poohtraxId: string;
  oldName: string;
  newSheetName: string;
  wasUnnamed: boolean;
}

export interface RetiredPoohCandidate {
  existingRoute: Route;
  primaryKey: string;
  poohtraxId?: string;
  agentRouteId: string;
  lastAgentPullAt?: string;
}

export interface GAgentSyncPlan {
  parseResult: GAgentParseResult;
  /** Daily grouped observations that do NOT exist yet in Scrooge Grotto */
  newObservations: MarketObservation[];
  /** Daily grouped observations that exist in Scrooge Grotto as g_agent and changed in CSV */
  updatedObservations: MarketObservation[];
  /** Existing observations already up to date */
  unchangedCount: number;
  /** Tracks in POOHTRAX CSV not yet tracked in FARETASMIC! */
  newRoutes: DiscoveredNewPooh[];
  /** Existing manual/API Poohs that match an active G-Agent track and will auto-link */
  autoLinkRoutes: AutoLinkPooh[];
  /** Already-linked Poohs whose trip_name changed to a new custom name on the G-Agent sheet */
  tripNameUpdates: SheetTripNameUpdate[];
  /** Existing already-linked G-Agent Poohs refreshed by this sync */
  linkedActiveRouteIds: string[];
  /** Existing G-Agent Poohs absent from active POOHTRAX CSV (optional retire prompt) */
  retiredRoutes: RetiredPoohCandidate[];
  /** Manual/API Poohs still waiting for G-Agent to log them in POOHTRAX */
  pendingAgentRoutes: Route[];
  /** Latest grouped observation keyed by primaryKey (poohtraxId || agentRouteId) */
  latestObservationByAgentRoute: Record<string, MarketObservation>;
  /** All grouped observations from this CSV (sorted chronologically) */
  allGroupedObservations: MarketObservation[];
}

export interface ArchiveReconcilePlan {
  parseResult: GAgentParseResult;
  missingObservations: MarketObservation[];
  editedObservations: Array<{
    existing: MarketObservation;
    incoming: MarketObservation;
    diffSummary: string;
  }>;
  unchangedCount: number;
  archivedAgentRouteIds: string[];
  activePoohsFoundInArchive: Route[];
}

// ============================================================================
// RFC-4180 CSV PARSER + SELF-HEALING COLUMN ALIGNMENT
// ============================================================================
export function parseRfc4180Csv(csvText: string): string[][] {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        if (cleaned[i + 1] === '\n') i++;
        row.push(field);
        if (row.some((c) => c.trim().length > 0)) rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        if (row.some((c) => c.trim().length > 0)) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  row.push(field);
  if (row.some((c) => c.trim().length > 0)) rows.push(row);

  return rows;
}

function normalizeAirlineCode(airlineRaw: string, flightNumberRaw: string): string {
  const fnMatch = String(flightNumberRaw || '').trim().toUpperCase().match(/^([A-Z0-9]{2})\s*-?\s*\d/);
  if (fnMatch) return fnMatch[1];

  const cleaned = String(airlineRaw || '').trim();
  if (/^[A-Za-z0-9]{2}$/.test(cleaned)) return cleaned.toUpperCase();

  const lower = cleaned.toLowerCase();
  const map: Record<string, string> = {
    'united': 'UA',
    'air canada': 'AC',
    'delta': 'DL',
    'american': 'AA',
    'alaska': 'AS',
    'jetblue': 'B6',
    'southwest': 'WN',
    'westjet': 'WS',
    'porter': 'PD',
    'flair': 'F8',
    'air france': 'AF',
    'british airways': 'BA',
    'lufthansa': 'LH',
    'ana': 'NH',
    'all nippon': 'NH',
    'japan airlines': 'JL',
    'cathay': 'CX',
    'singapore': 'SQ',
    'korean': 'KE',
    'eva': 'BR',
    'china airlines': 'CI',
    'asiana': 'OZ',
  };
  for (const [k, v] of Object.entries(map)) {
    if (lower.includes(k)) return v;
  }
  return cleaned.slice(0, 2).toUpperCase() || 'XX';
}

function expandAirlineDisplayName(codeOrName: string): string {
  const trimmed = String(codeOrName || '').trim();
  if (!trimmed) return 'Unknown Carrier';
  if (trimmed.length > 2) return trimmed;
  const names: Record<string, string> = {
    UA: 'United Airlines',
    AC: 'Air Canada',
    DL: 'Delta Air Lines',
    AA: 'American Airlines',
    AS: 'Alaska Airlines',
    B6: 'JetBlue Airways',
    WN: 'Southwest Airlines',
    WS: 'WestJet',
    PD: 'Porter Airlines',
    F8: 'Flair Airlines',
    AF: 'Air France',
    BA: 'British Airways',
    LH: 'Lufthansa',
    NH: 'All Nippon Airways',
    JL: 'Japan Airlines',
    SQ: 'Singapore Airlines',
    CX: 'Cathay Pacific',
    KE: 'Korean Air',
    BR: 'EVA Air',
  };
  return names[trimmed.toUpperCase()] || trimmed.toUpperCase();
}

function normalizeFlightNumberOnly(flightNumberRaw: string, carrierCode: string): string {
  const raw = String(flightNumberRaw || '').trim().toUpperCase();
  if (!raw) return '000';
  const stripped = raw.replace(new RegExp(`^${carrierCode}\\s*-?\\s*`), '');
  return (stripped || raw).slice(0, 20);
}

function normalizeTripType(raw: string, hasReturnDate: boolean): TripType {
  const s = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
  if (s === 'one-way' || s === 'oneway') return 'one-way';
  if (s === 'open-jaw' || s === 'openjaw') return 'open-jaw';
  if (s === 'round-trip' || s === 'roundtrip') return 'round-trip';
  return hasReturnDate ? 'round-trip' : 'one-way';
}

function normalizeCabin(raw: string): CabinClass {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('first')) return 'first';
  if (s.includes('business') || s.includes('polaris')) return 'business';
  if (s.includes('premium')) return 'premium';
  return 'economy';
}

function normalizeStatus(raw: string): GAgentRowStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || s === 'bookable') return 'Bookable';
  if (s === 'sold out' || s === 'sold_out' || s === 'soldout') return 'Sold Out';
  if (s === 'unavailable' || s === 'not available') return 'Unavailable';
  if (s === 'canceled' || s === 'cancelled') return 'Canceled';
  if (s === 'unverified') return 'Unverified';
  if (s === 'error' || s === 'failed') return 'Error';
  return 'Unverified';
}

function normalizeTrackingMode(raw: string): TrackingMode | undefined {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'lightning lane') return 'Lightning Lane';
  if (s === 'park hopper') return 'Park Hopper';
  return undefined;
}

function parseDurationToMinutes(raw: string): number {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return 0;
  // Pure numeric minutes
  if (/^\d+(\.\d+)?$/.test(cleaned)) {
    return Math.max(0, Math.round(Number(cleaned)));
  }
  // Formats like "6h 04m", "5h 50m", "6h", "45m"
  const hrMatch = cleaned.match(/(\d+)\s*h/i);
  const minMatch = cleaned.match(/(\d+)\s*m/i);
  if (hrMatch || minMatch) {
    const hrs = hrMatch ? Number(hrMatch[1]) : 0;
    const mins = minMatch ? Number(minMatch[1]) : 0;
    return Math.max(0, hrs * 60 + mins);
  }
  return 0;
}

function parseBool(raw: string): boolean {
  const s = String(raw || '').trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === '1' || s === 'y';
}

function parseNum(raw: string, fallback = 0): number {
  const cleaned = String(raw || '').replace(/[$,\s]/g, '').trim();
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function parseOptionalNum(raw: string): number | undefined {
  const cleaned = String(raw || '').replace(/[$,\s]/g, '').trim();
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

export function sanitizeFirestoreId(raw: string, maxLen = 120): string {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, maxLen);
}

export function isDefaultRouteWindowTripName(tripName: string, routeTag?: string): boolean {
  const cleaned = String(tripName || '').trim();
  if (!cleaned) return true;
  if (routeTag && cleaned.toLowerCase() === String(routeTag).trim().toLowerCase()) {
    return true;
  }
  // Matches fallback format like "YYZ -> SFO (Jan 10-23, 2027)" or "YYZ → SFO (Jan 10–23, 2027)"
  return /^[A-Z]{3}\s*(?:->|→|–|-|to)\s*[A-Z]{3}\s*\([^)]+\)$/i.test(cleaned);
}

export function buildGAgentObservationId(trackKey: string, timestampNominal: string): string {
  const routePart = sanitizeFirestoreId(trackKey, 60);
  const tsPart = sanitizeFirestoreId(timestampNominal.slice(0, 19), 30);
  return sanitizeFirestoreId(`gagent_${routePart}_${tsPart}`, 124);
}

export function parseGAgentCsv(csvText: string): GAgentParseResult {
  const matrix = parseRfc4180Csv(csvText);
  const emptyStatusCounts: Record<GAgentRowStatus, number> = {
    Bookable: 0,
    'Sold Out': 0,
    Unavailable: 0,
    Canceled: 0,
    Unverified: 0,
    Error: 0,
  };

  if (matrix.length === 0) {
    return {
      headers: [],
      totalRows: 0,
      dedupedRows: 0,
      healedShiftRows: 0,
      hasArchivedAtColumn: false,
      statusCounts: emptyStatusCounts,
      warnings: [],
      bookableRows: [],
      allValidRows: [],
      latestTimestamp: null,
    };
  }

  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const idxMap = new Map<string, number>();
  headers.forEach((h, i) => idxMap.set(h, i));

  const hasArchivedAtColumn = idxMap.has('archived_at');

  const warnings: GAgentRowWarning[] = [];
  const dedupMap = new Map<string, ParsedGAgentRow>();
  let latestTimestamp: string | null = null;

  for (let r = 1; r < matrix.length; r++) {
    const cols = matrix[r];

    const get = (name: string): string => {
      const i = idxMap.get(name);
      return i !== undefined && i < cols.length ? (cols[i] || '').trim() : '';
    };

    const poohtraxId = get('poohtrax_id').slice(0, 40);
    const tripName = get('trip_name').slice(0, 120);
    const trackingMode = normalizeTrackingMode(get('tracking_mode'));
    const timestamp = get('timestamp_actual');
    const timestampNominal = get('timestamp_nominal') || timestamp;
    const routeId = get('route_id');
    const primaryKey = poohtraxId || routeId;
    const origin = get('origin').toUpperCase().slice(0, 3);
    const destination = get('destination').toUpperCase().slice(0, 3);
    const departureDate = get('departure_date').slice(0, 10);

    if (!primaryKey || !origin || !destination || !departureDate) {
      warnings.push({
        rowNumber: r + 1,
        routeId: primaryKey || 'UNKNOWN',
        departureDate: departureDate || 'N/A',
        flightLabel: get('flight_number') || 'N/A',
        status: 'Error',
        reason: 'Skipped malformed row missing poohtrax_id/route_id, origin, destination, or departure_date.',
      });
      continue;
    }

    if (timestamp && (!latestTimestamp || timestamp > latestTimestamp)) {
      latestTimestamp = timestamp;
    }

    const rawStatus = get('status');
    const status = normalizeStatus(rawStatus);
    emptyStatusCounts[status] = (emptyStatusCounts[status] || 0) + 1;

    const airlineRaw = get('airline');
    const operatingAirlineRaw = get('operating_airline') || airlineRaw;
    const flightNumberRaw = get('flight_number');
    const carrierCode = normalizeAirlineCode(airlineRaw, flightNumberRaw);
    const operatingAirlineCode = normalizeAirlineCode(operatingAirlineRaw, '');
    const flightNumOnly = normalizeFlightNumberOnly(flightNumberRaw, carrierCode);
    const rank = Math.max(1, Math.round(parseNum(get('rank'), 1)));
    const rawFareClass = get('fare_class');
    const fareClass = rawFareClass.includes('/')
      ? rawFareClass.split('/').slice(-1)[0].trim() || rawFareClass
      : rawFareClass || 'Standard';
    const fareTier: FareTier = normalizeFareTier(get('fare_tier'), fareClass) || 'Standard';
    const cabin = normalizeCabin(get('cabin'));
    const returnDate = get('return_date').slice(0, 10);
    const basePrice = parseNum(get('base_price'), 0);
    const rawCurrency = get('currency').toUpperCase() || 'USD';
    const currency: CurrencyType = rawCurrency === 'CAD' ? 'CAD' : 'USD';
    const fxToUsd = parseNum(
      get('fx_to_usd'),
      rawCurrency === 'USD' ? 1 : rawCurrency === 'CAD' ? 0.72 : 1
    );
    const freeBagsCount = Math.max(0, Math.round(parseNum(get('free_bags_count'), 0)));
    const bagFee = parseNum(get('bag_fee'), 0);
    const publicBag1Fee = freeBagsCount >= 1 ? 0 : bagFee;
    const effectiveUsdWith1Bag = parseNum(
      get('effective_usd_with_1bag'),
      rawCurrency === 'USD'
        ? Math.round((basePrice + publicBag1Fee) * 100) / 100
        : Math.round((basePrice + publicBag1Fee) * fxToUsd * 100) / 100
    );
    const comparableBaseUsd =
      rawCurrency === 'USD'
        ? Math.round(basePrice * 100) / 100
        : Math.round(basePrice * (fxToUsd > 0 ? fxToUsd : 1) * 100) / 100;

    if (status === 'Canceled' || status === 'Unverified' || status === 'Error') {
      warnings.push({
        rowNumber: r + 1,
        routeId,
        departureDate,
        flightLabel: `${carrierCode} ${flightNumOnly}`,
        status,
        reason: get('notes') || `Row flagged as ${status} (excluded from price charts).`,
      });
    }

    if (status === 'Bookable' && basePrice <= 0) {
      warnings.push({
        rowNumber: r + 1,
        routeId,
        departureDate,
        flightLabel: `${carrierCode} ${flightNumOnly}`,
        status: 'Error',
        reason: 'Bookable row had a missing or zero base_price.',
      });
      continue;
    }

    // 7-part dedup key aligned with G-Agent CSV v2 contract:
    // (timestamp_nominal, route_id, departure_date, return_date, flight_number, cabin, fare_class)
    const compositeKey = [
      timestampNominal,
      routeId || primaryKey,
      departureDate,
      returnDate || 'OW',
      flightNumberRaw ? `${carrierCode}${flightNumOnly}` : `rank_${rank}`,
      cabin,
      fareClass,
    ].join('|');

    const departTime = get('departure_time');
    const arriveTime = get('arrival_time');
    const durationMin = parseDurationToMinutes(get('duration'));
    const returnDurationMin = parseDurationToMinutes(get('return_duration'));

    // Compute daysOut from timestamp_actual -> departure_date if not explicit
    const depMs = new Date(`${departureDate}T00:00:00Z`).getTime();
    const obsMs = new Date((timestamp || timestampNominal || '').slice(0, 10) + 'T00:00:00Z').getTime();
    const computedDaysOut =
      !Number.isNaN(depMs) && !Number.isNaN(obsMs)
        ? Math.max(0, Math.round((depMs - obsMs) / 86_400_000))
        : 0;

    const parsedRow: ParsedGAgentRow = {
      rowNumber: r + 1,
      poohtraxId,
      tripName,
      trackingMode,
      primaryKey,
      timestamp: timestamp || timestampNominal || new Date().toISOString(),
      timestampNominal: timestampNominal || timestamp || new Date().toISOString(),
      driftMinutes: parseNum(get('drift_minutes'), 0),
      routeId: routeId || primaryKey,
      routeTag: get('route_tag') || `${origin} → ${destination}`,
      tripType: normalizeTripType(get('trip_type'), Boolean(returnDate)),
      origin,
      destination,
      returnOrigin: get('return_origin').toUpperCase().slice(0, 3) || undefined,
      returnDestination: get('return_destination').toUpperCase().slice(0, 3) || undefined,
      travelWindow: get('travel_window'),
      departureDate,
      returnDate,
      daysOut: computedDaysOut,
      dayOfWeek: '',
      pax: Math.max(1, Math.min(9, Math.round(parseNum(get('pax'), 1)))),
      cabin,
      rank,
      airline: carrierCode,
      operatingAirlineCode,
      operatingAirline: expandAirlineDisplayName(operatingAirlineRaw),
      flightNumber: flightNumOnly,
      aircraft: get('aircraft'),
      stops: Math.max(0, Math.round(parseNum(get('stops'), 0))),
      layoverAirports: get('layover_airports'),
      durationMin,
      departTime,
      arriveTime,
      returnAirline: get('return_airline'),
      returnFlightNumber: '',
      returnStops: Math.max(0, Math.round(parseNum(get('return_stops'), 0))),
      returnDurationMin,
      returnDepartTime: '',
      returnArriveTime: '',
      basePrice,
      currency,
      rawCurrency,
      fareClass,
      fareTier,
      carryOnIncluded: parseBool(get('carry_on_included')),
      freeBagsCount,
      bagFee,
      fxToUsd,
      effectiveUsdWith1Bag,
      typicalLowUsd: parseOptionalNum(get('typical_low_usd')),
      typicalHighUsd: parseOptionalNum(get('typical_high_usd')),
      priceLevel: get('price_level'),
      bestValueDate: get('best_value_date'),
      googleFlightInsight: get('google_flight_insights'),
      bookingUrl: /^https?:\/\//i.test(get('booking_url')) ? get('booking_url') : '',
      status,
      rawStatus,
      notes: get('notes'),
      archivedAt: get('archived_at') || undefined,
      compositeKey,
      comparableBaseUsd,
    };

    dedupMap.set(compositeKey, parsedRow);
  }

  const allValidRows = Array.from(dedupMap.values());
  const bookableRows = allValidRows.filter((row) => row.status === 'Bookable' && row.basePrice > 0);

  return {
    headers,
    totalRows: Math.max(0, matrix.length - 1),
    dedupedRows: allValidRows.length,
    healedShiftRows: 0,
    hasArchivedAtColumn,
    statusCounts: emptyStatusCounts,
    warnings,
    bookableRows,
    allValidRows,
    latestTimestamp,
  };
}

// ============================================================================
// WINDOW GROUPING: 1 SCROOGE GROTTO OBSERVATION PER (timestamp_nominal, route_id)
// ============================================================================
export function groupRowsIntoObservations(
  rows: ParsedGAgentRow[],
  workspaceID: string,
  sourceSheet: 'poohtrax' | 'scrooge_grotto',
  routeIdResolver?: (primaryKey: string, agentRouteId: string) => string
): MarketObservation[] {
  const groups = new Map<string, ParsedGAgentRow[]>();

  for (const row of rows) {
    const key = `${row.timestampNominal}|${row.primaryKey}`;
    const existing = groups.get(key);
    if (existing) existing.push(row);
    else groups.set(key, [row]);
  }

  const observations: MarketObservation[] = [];

  for (const groupRows of groups.values()) {
    if (groupRows.length === 0) continue;

    // Sort all Bookable rows by comparableBaseUsd ascending so mixed USD/CAD ranks cleanly
    const sorted = [...groupRows].sort((a, b) => a.comparableBaseUsd - b.comparableBaseUsd);
    const winner = sorted[0];

    // Check if the entire run is purely CAD or mixed/USD (non-CAD/USD converted via fx_to_usd)
    const allCad = sorted.every((r) => r.rawCurrency === 'CAD');
    const obsCurrency: CurrencyType = allCad ? 'CAD' : 'USD';
    const priceInObsCurrency = (r: ParsedGAgentRow): number =>
      obsCurrency === 'CAD' ? Math.round(r.basePrice * 100) / 100 : r.comparableBaseUsd;

    const prices = sorted.map(priceInObsCurrency).sort((a, b) => a - b);
    const minFare = prices[0];
    const maxFare = prices[prices.length - 1];
    const mid = Math.floor(prices.length / 2);
    const medianFare =
      prices.length % 2 === 0
        ? Math.round(((prices[mid - 1] + prices[mid]) / 2) * 100) / 100
        : prices[mid];

    const nonstopPrices = sorted.filter((r) => r.stops === 0).map(priceInObsCurrency);
    const nonstopMinFare = nonstopPrices.length > 0 ? Math.min(...nonstopPrices) : null;

    const carriersObserved = Array.from(new Set(sorted.map((r) => r.airline))).slice(0, 12);
    const marketStats: MarketStats = {
      offerCount: sorted.length,
      minFare,
      medianFare,
      maxFare,
      nonstopMinFare,
      carriersObserved,
    };

    // Build Top-5 offers preserving native currency + rich G-Agent sub-class metadata
    const topOffers: OfferSummary[] = sorted.slice(0, 5).map((r, idx) => ({
      rank: idx + 1,
      ignavId: sanitizeFirestoreId(
        `ga_${r.routeId}_${r.departureDate}_${r.airline}${r.flightNumber}_${r.fareClass}`,
        120
      ),
      amount: Math.round(r.basePrice * 100) / 100,
      currency: r.currency,
      ...(r.rawCurrency && r.rawCurrency !== r.currency ? { rawCurrency: r.rawCurrency } : {}),
      carrierCode: r.airline,
      operatingCarrierCode: r.operatingAirlineCode,
      flightNumber: r.flightNumber,
      operatingCarrier: r.operatingAirline.slice(0, 80),
      stops: r.stops,
      durationMinutes: r.durationMin,
      departureTimeLocal: `${r.departureDate}T${r.departTime || '08:00'}`,
      ...(r.returnAirline ? { returnCarrier: r.returnAirline.slice(0, 40) } : {}),
      ...(r.returnDate ? { returnStops: r.returnStops, returnDurationMinutes: r.returnDurationMin } : {}),
      hasMixedCarriers: Boolean(r.returnAirline && r.returnAirline !== r.airline),
      ...(r.fareClass ? { fareClass: r.fareClass.slice(0, 40) } : {}),
      fareTier: r.fareTier,
      ...(r.aircraft ? { aircraft: r.aircraft.slice(0, 60) } : {}),
      carryOnIncluded: r.carryOnIncluded,
      freeBagsCount: r.freeBagsCount,
      bagFee: r.bagFee,
      fxToUsd: r.fxToUsd,
      effectiveUsdWith1Bag: r.effectiveUsdWith1Bag,
      ...(r.bookingUrl ? { bookingUrl: r.bookingUrl.slice(0, 500) } : {}),
      departureDate: r.departureDate,
      ...(r.priceLevel ? { priceLevel: r.priceLevel.slice(0, 30) } : {}),
    }));

    // Compact per-date window breakdown WITH up to 20 carrier/sub-class candidates per date
    // so Fare Tier + Base / 1 Bag / 2 Bags + Card Perks can dynamically re-rank winners per date!
    const rowsByDate = new Map<string, ParsedGAgentRow[]>();
    for (const r of sorted) {
      const list = rowsByDate.get(r.departureDate);
      if (list) list.push(r);
      else rowsByDate.set(r.departureDate, [r]);
    }
    const windowDateMatrix: WindowDateEntry[] = Array.from(rowsByDate.entries())
      .sort(([dA], [dB]) => dA.localeCompare(dB))
      .slice(0, 31)
      .map(([, dayRows]) => {
        const best = dayRows[0];
        const candidates: WindowDateCandidate[] = dayRows.slice(0, 20).map((r) => ({
          carrierCode: r.airline,
          operatingCarrierCode: r.operatingAirlineCode,
          operatingCarrier: r.operatingAirline.slice(0, 80),
          flightNumber: r.flightNumber,
          ...(r.fareClass ? { fareClass: r.fareClass.slice(0, 40) } : {}),
          fareTier: r.fareTier,
          carryOnIncluded: r.carryOnIncluded,
          basePrice: Math.round(r.basePrice * 100) / 100,
          currency: r.currency,
          ...(r.rawCurrency && r.rawCurrency !== r.currency ? { rawCurrency: r.rawCurrency } : {}),
          fxToUsd: r.fxToUsd,
          freeBagsCount: r.freeBagsCount,
          bagFee: r.bagFee,
          effectiveUsdWith1Bag: r.effectiveUsdWith1Bag,
          stops: r.stops,
          durationMinutes: r.durationMin,
          ...(r.departTime ? { departureTime: r.departTime.slice(0, 20) } : {}),
          ...(r.priceLevel ? { priceLevel: r.priceLevel.slice(0, 30) } : {}),
          ...(r.bookingUrl ? { bookingUrl: r.bookingUrl.slice(0, 500) } : {}),
        }));
        return {
          depDate: best.departureDate,
          ...(best.returnDate ? { retDate: best.returnDate } : {}),
          basePrice: Math.round(best.basePrice * 100) / 100,
          currency: best.currency,
          ...(best.rawCurrency && best.rawCurrency !== best.currency ? { rawCurrency: best.rawCurrency } : {}),
          fxToUsd: best.fxToUsd,
          freeBagsCount: best.freeBagsCount,
          bagFee: best.bagFee,
          effectiveUsdWith1Bag: best.effectiveUsdWith1Bag,
          carrierCode: best.airline,
          operatingCarrierCode: best.operatingAirlineCode,
          flightNumber: best.flightNumber,
          ...(best.fareClass ? { fareClass: best.fareClass.slice(0, 40) } : {}),
          fareTier: best.fareTier,
          carryOnIncluded: best.carryOnIncluded,
          stops: best.stops,
          ...(best.priceLevel ? { priceLevel: best.priceLevel.slice(0, 30) } : {}),
          candidates,
        };
      });

    const obsId = buildGAgentObservationId(winner.primaryKey, winner.timestampNominal);
    const resolvedRouteId = routeIdResolver
      ? routeIdResolver(winner.primaryKey, winner.routeId)
      : sanitizeFirestoreId(`ga_${winner.primaryKey}`, 120);

    const parsedObsDate = new Date(winner.timestamp);
    const dayOfWeek = Number.isNaN(parsedObsDate.getTime()) ? new Date().getDay() : parsedObsDate.getDay();

    const typicalLowRow = sorted.find((r) => r.typicalLowUsd !== undefined);
    const typicalHighRow = sorted.find((r) => r.typicalHighUsd !== undefined);
    const insightRow = sorted.find((r) => r.googleFlightInsight);
    const bestValRow = sorted.find((r) => r.bestValueDate);
    const archivedRow = sorted.find((r) => r.archivedAt);
    const modeRow = sorted.find((r) => r.trackingMode);

    const stopFilter: StopFilter = sorted.every((r) => r.stops === 0)
      ? 'nonstop'
      : sorted.every((r) => r.stops <= 1)
        ? '1stop'
        : 'any';

    const obs: MarketObservation = {
      id: obsId,
      workspaceID,
      routeId: resolvedRouteId,
      origin: winner.origin,
      dest: winner.destination,
      depDate: winner.departureDate,
      ...(winner.returnDate ? { retDate: winner.returnDate } : {}),
      cabin: winner.cabin,
      pax: winner.pax,
      stopFilter,
      observedLowestFare: minFare,
      currency: obsCurrency,
      carrierCode: winner.airline,
      flightNumber: winner.flightNumber,
      operatingCarrier: winner.operatingAirline.slice(0, 80),
      stops: winner.stops,
      durationMinutes: winner.durationMin,
      departureTimeLocal: `${winner.departureDate}T${winner.departTime || '08:00'}`.slice(0, 40),
      ignavId: topOffers[0]?.ignavId || obsId,
      enginePredictedFare: minFare,
      predictionDelta: 0,
      daysToDeparture: winner.daysOut,
      dayOfWeek,
      isHoliday: false,
      observedAt: winner.timestamp.slice(0, 40),
      createdAt: new Date().toISOString(),
      mode: 'live',
      cached: false,
      topOffers,
      marketStats,
      // v6 G-Agent rich fields
      provider: 'g_agent',
      sourceSheet,
      ...(modeRow?.trackingMode ? { trackingMode: modeRow.trackingMode } : {}),
      ...(winner.poohtraxId ? { poohtraxId: winner.poohtraxId.slice(0, 40) } : {}),
      ...(winner.tripName ? { tripName: winner.tripName.slice(0, 120) } : {}),
      agentRouteId: winner.routeId.slice(0, 128),
      timestampNominal: winner.timestampNominal.slice(0, 40),
      ...(winner.travelWindow ? { travelWindow: winner.travelWindow.slice(0, 80) } : {}),
      driftMinutes: winner.driftMinutes,
      effectiveUsdWith1Bag: winner.effectiveUsdWith1Bag,
      bagFee: winner.bagFee,
      fxToUsd: winner.fxToUsd,
      ...(winner.fareClass ? { fareClass: winner.fareClass.slice(0, 40) } : {}),
      fareTier: winner.fareTier,
      carryOnIncluded: winner.carryOnIncluded,
      freeBagsCount: winner.freeBagsCount,
      ...(typicalLowRow?.typicalLowUsd !== undefined ? { typicalLowUsd: typicalLowRow.typicalLowUsd } : {}),
      ...(typicalHighRow?.typicalHighUsd !== undefined ? { typicalHighUsd: typicalHighRow.typicalHighUsd } : {}),
      ...(winner.priceLevel ? { priceLevel: winner.priceLevel.slice(0, 30) } : {}),
      ...(bestValRow?.bestValueDate ? { bestValueDate: bestValRow.bestValueDate.slice(0, 40) } : {}),
      ...(insightRow?.googleFlightInsight
        ? { googleFlightInsight: insightRow.googleFlightInsight.slice(0, 400) }
        : {}),
      ...(winner.bookingUrl ? { bookingUrl: winner.bookingUrl.slice(0, 500) } : {}),
      ...(winner.aircraft ? { aircraft: winner.aircraft.slice(0, 60) } : {}),
      windowDateMatrix,
      ...(archivedRow?.archivedAt ? { archivedAt: archivedRow.archivedAt.slice(0, 40) } : {}),
    };

    observations.push(obs);
  }

  return observations.sort((a, b) => a.observedAt.localeCompare(b.observedAt));
}

// ============================================================================
// TWO-WAY POOH SYNC DIFF ENGINE (POOHTRAX CSV vs FIRESTORE STATE)
// ============================================================================
function datesWithinWindow(targetDep: string, minDep: string, maxDep: string): boolean {
  if (!targetDep || !minDep || !maxDep) return false;
  const t = new Date(`${targetDep}T00:00:00Z`).getTime();
  const lo = new Date(`${minDep}T00:00:00Z`).getTime() - 3 * 86_400_000;
  const hi = new Date(`${maxDep}T00:00:00Z`).getTime() + 3 * 86_400_000;
  if (Number.isNaN(t) || Number.isNaN(lo) || Number.isNaN(hi)) return false;
  return t >= lo && t <= hi;
}

function buildMatrixCandidateSignature(obs: MarketObservation): string {
  if (!Array.isArray(obs.windowDateMatrix) || obs.windowDateMatrix.length === 0) return '';
  return obs.windowDateMatrix
    .map((e) => {
      const cands = (e.candidates || [])
        .map(
          (c) =>
            `${c.carrierCode}${c.flightNumber}:${c.fareClass || ''}:${c.fareTier || ''}:${c.carryOnIncluded ?? ''}:${c.basePrice}:${c.freeBagsCount ?? ''}`
        )
        .join(',');
      return `${e.depDate}[${cands}]`;
    })
    .join(';');
}

function hasObservationChanged(existing: MarketObservation, incoming: MarketObservation): boolean {
  return (
    Math.abs((existing.observedLowestFare || 0) - (incoming.observedLowestFare || 0)) > 0.01 ||
    (existing.marketStats?.offerCount || 0) !== (incoming.marketStats?.offerCount || 0) ||
    (existing.archivedAt || '') !== (incoming.archivedAt || '') ||
    (existing.typicalLowUsd ?? null) !== (incoming.typicalLowUsd ?? null) ||
    (existing.typicalHighUsd ?? null) !== (incoming.typicalHighUsd ?? null) ||
    (existing.carrierCode || '') !== (incoming.carrierCode || '') ||
    (existing.fareClass || '') !== (incoming.fareClass || '') ||
    (existing.fareTier || '') !== (incoming.fareTier || '') ||
    (existing.carryOnIncluded ?? null) !== (incoming.carryOnIncluded ?? null) ||
    (existing.poohtraxId || '') !== (incoming.poohtraxId || '') ||
    (existing.tripName || '') !== (incoming.tripName || '') ||
    (existing.trackingMode || '') !== (incoming.trackingMode || '') ||
    (existing.bagFee ?? null) !== (incoming.bagFee ?? null) ||
    (existing.freeBagsCount ?? null) !== (incoming.freeBagsCount ?? null) ||
    (existing.fxToUsd ?? null) !== (incoming.fxToUsd ?? null) ||
    Math.abs((existing.effectiveUsdWith1Bag || 0) - (incoming.effectiveUsdWith1Bag || 0)) > 0.01 ||
    (existing.googleFlightInsight || '') !== (incoming.googleFlightInsight || '') ||
    (existing.priceLevel || '') !== (incoming.priceLevel || '') ||
    (existing.bestValueDate || '') !== (incoming.bestValueDate || '') ||
    (existing.durationMinutes || 0) !== (incoming.durationMinutes || 0) ||
    buildMatrixCandidateSignature(existing) !== buildMatrixCandidateSignature(incoming)
  );
}

export function buildPoohtraxSyncPlan(
  csvText: string,
  existingRoutes: Route[],
  existingObservations: MarketObservation[],
  workspaceID: string
): GAgentSyncPlan {
  const parseResult = parseGAgentCsv(csvText);

  // Organize bookable rows by primaryKey (poohtrax_id if present, else route_id)
  const rowsByTrackKey = new Map<string, ParsedGAgentRow[]>();
  for (const row of parseResult.bookableRows) {
    const arr = rowsByTrackKey.get(row.primaryKey);
    if (arr) arr.push(row);
    else rowsByTrackKey.set(row.primaryKey, [row]);
  }

  const matchedExistingByTrackKey = new Map<string, Route>();
  const autoLinkRoutes: AutoLinkPooh[] = [];
  const tripNameUpdates: SheetTripNameUpdate[] = [];
  const linkedActiveRouteIds: string[] = [];
  const usedRouteIds = new Set<string>();

  for (const [primaryKey, rows] of rowsByTrackKey.entries()) {
    // Pick the chronologically latest row for current metadata (trip_name, dates, window)
    const latestRow = rows.reduce(
      (best, cur) => (cur.timestamp >= best.timestamp ? cur : best),
      rows[0]
    );
    const depDates = rows.map((r) => r.departureDate).sort();
    const minDep = depDates[0];
    const maxDep = depDates[depDates.length - 1];
    const latestSheetTripName = latestRow.tripName || '';
    const latestIsDefaultName = isDefaultRouteWindowTripName(
      latestSheetTripName,
      latestRow.routeTag
    );

    // 1. Direct match by immutable poohtraxId first, then silent route_id fallback
    const directMatch = existingRoutes.find(
      (r) =>
        !usedRouteIds.has(r.id) &&
        ((latestRow.poohtraxId && r.poohtraxId === latestRow.poohtraxId) ||
          (r.agentRouteId &&
            (r.agentRouteId === latestRow.routeId || r.agentRouteId === primaryKey)))
    );

    if (directMatch) {
      matchedExistingByTrackKey.set(primaryKey, directMatch);
      usedRouteIds.add(directMatch.id);
      linkedActiveRouteIds.push(directMatch.id);

      // Detect intentional trip_name update on the G-Agent side without clobbering untouched in-app names
      if (
        !latestIsDefaultName &&
        latestSheetTripName &&
        latestSheetTripName !== (directMatch.lastSheetTripName || '') &&
        latestSheetTripName !== directMatch.tag
      ) {
        tripNameUpdates.push({
          existingRoute: directMatch,
          primaryKey,
          poohtraxId: latestRow.poohtraxId,
          oldName: directMatch.tag,
          newSheetName: latestSheetTripName,
          wasUnnamed: isDefaultRouteWindowTripName(directMatch.tag, latestRow.routeTag),
        });
      }
      continue;
    }

    // 2. Auto-link match against manual/API Pooh (origin, dest, cabin, tripType, date inside window; never pair Seed)
    const candidate = existingRoutes.find(
      (r) =>
        r.id !== SEED_ROUTE_ID &&
        !usedRouteIds.has(r.id) &&
        r.origin.toUpperCase() === latestRow.origin &&
        r.dest.toUpperCase() === latestRow.destination &&
        r.cabin === latestRow.cabin &&
        r.tripType === latestRow.tripType &&
        datesWithinWindow(r.depDate, minDep, maxDep)
    );

    if (candidate) {
      matchedExistingByTrackKey.set(primaryKey, candidate);
      usedRouteIds.add(candidate.id);
      const uniqueRuns = new Set(rows.map((r) => r.timestampNominal)).size;
      const latestPullAt = rows.reduce(
        (max, r) => (r.timestamp > max ? r.timestamp : max),
        rows[0].timestamp
      );
      autoLinkRoutes.push({
        existingRoute: candidate,
        primaryKey,
        poohtraxId: latestRow.poohtraxId,
        agentRouteId: latestRow.routeId,
        trackingMode: latestRow.trackingMode,
        sheetTripName: latestSheetTripName,
        isDefaultTripName: latestIsDefaultName,
        travelWindow: latestRow.travelWindow,
        runCount: uniqueRuns,
        latestPullAt,
      });
    }
  }

  // Group into daily observations using resolved FARETASMIC! routeId
  const allGroupedObservations = groupRowsIntoObservations(
    parseResult.bookableRows,
    workspaceID,
    'poohtrax',
    (primaryKey) => {
      const matched = matchedExistingByTrackKey.get(primaryKey);
      return matched ? matched.id : sanitizeFirestoreId(`ga_${primaryKey}`, 120);
    }
  );

  const latestObservationByAgentRoute: Record<string, MarketObservation> = {};
  for (const obs of allGroupedObservations) {
    const key = obs.poohtraxId || obs.agentRouteId;
    if (!key) continue;
    const prev = latestObservationByAgentRoute[key];
    if (!prev || obs.observedAt >= prev.observedAt) {
      latestObservationByAgentRoute[key] = obs;
      if (obs.agentRouteId && obs.agentRouteId !== key) {
        latestObservationByAgentRoute[obs.agentRouteId] = obs;
      }
    }
  }

  // Diff against existing Scrooge Grotto observations (match by ID or silent timestampNominal+route_id fallback)
  const existingById = new Map<string, MarketObservation>();
  const existingByLegacySig = new Map<string, MarketObservation>();
  for (const obs of existingObservations) {
    existingById.set(obs.id, obs);
    if (obs.timestampNominal && obs.agentRouteId) {
      existingByLegacySig.set(`${obs.timestampNominal}|${obs.agentRouteId}`, obs);
    }
  }

  const newObservations: MarketObservation[] = [];
  const updatedObservations: MarketObservation[] = [];
  let unchangedCount = 0;

  for (const obs of allGroupedObservations) {
    const existing =
      existingById.get(obs.id) ||
      (obs.timestampNominal && obs.agentRouteId
        ? existingByLegacySig.get(`${obs.timestampNominal}|${obs.agentRouteId}`)
        : undefined);
    if (!existing) {
      newObservations.push(obs);
    } else if (existing.provider === 'g_agent' && hasObservationChanged(existing, obs)) {
      updatedObservations.push({ ...obs, id: existing.id, createdAt: existing.createdAt || obs.createdAt });
    } else {
      unchangedCount++;
    }
  }

  // Build DiscoveredNewPooh list for unmatched tracks
  const newRoutes: DiscoveredNewPooh[] = [];
  for (const [primaryKey, rows] of rowsByTrackKey.entries()) {
    if (matchedExistingByTrackKey.has(primaryKey)) continue;
    const latestObs = latestObservationByAgentRoute[primaryKey];
    if (!latestObs) continue;

    const latestRow = rows.reduce(
      (best, cur) => (cur.timestamp >= best.timestamp ? cur : best),
      rows[0]
    );
    const uniqueRuns = new Set(rows.map((r) => r.timestampNominal)).size;
    const carriers = Array.from(new Set(rows.map((r) => r.airline))).sort();
    const depDates = rows.map((r) => r.departureDate).sort();
    const bestDep = latestObs.bestValueDate || latestObs.depDate || depDates[0];

    const destCity =
      AIRPORT_DICTIONARY.find((a) => a.iata === latestRow.destination)?.city || latestRow.destination;
    const sheetTripName = latestRow.tripName || '';
    const isDefaultTripName = isDefaultRouteWindowTripName(sheetTripName, latestRow.routeTag);
    const fallbackLabel =
      sheetTripName ||
      latestRow.routeTag ||
      `${latestRow.origin} → ${destCity} (${latestRow.travelWindow || bestDep})`;
    const suggestedTag = !isDefaultTripName ? sheetTripName : fallbackLabel;

    newRoutes.push({
      primaryKey,
      poohtraxId: latestRow.poohtraxId,
      agentRouteId: latestRow.routeId,
      trackingMode: latestRow.trackingMode,
      sheetTripName,
      isDefaultTripName,
      suggestedTag: suggestedTag.slice(0, 120),
      origin: latestRow.origin,
      dest: latestRow.destination,
      tripType: latestRow.tripType,
      cabin: latestRow.cabin,
      currency: latestObs.currency,
      depDate: bestDep.slice(0, 10),
      retDate: latestRow.returnDate || '',
      travelWindow: latestRow.travelWindow,
      pax: latestRow.pax,
      stopFilter: latestObs.stopFilter || 'any',
      airlines: carriers,
      latestLowestFare: latestObs.observedLowestFare,
      runCount: uniqueRuns,
      latestPullAt: latestObs.observedAt,
      latestObservation: latestObs,
    });
  }

  // Identify retired G-Agent Poohs (tracked as agent, absent from active POOHTRAX CSV)
  const activeTrackKeys = new Set(rowsByTrackKey.keys());
  const activeRouteIds = new Set(parseResult.bookableRows.map((r) => r.routeId));
  const retiredRoutes: RetiredPoohCandidate[] = existingRoutes
    .filter((r) => {
      if (r.trackingSource !== 'agent') return false;
      const key = r.poohtraxId || r.agentRouteId;
      if (!key) return false;
      return !activeTrackKeys.has(key) && !(r.agentRouteId && activeRouteIds.has(r.agentRouteId));
    })
    .map((r) => ({
      existingRoute: r,
      primaryKey: r.poohtraxId || r.agentRouteId!,
      poohtraxId: r.poohtraxId,
      agentRouteId: r.agentRouteId || r.poohtraxId!,
      lastAgentPullAt: r.lastAgentPullAt || r.latestPullAt,
    }));

  // Identify manual/API Poohs still waiting for G-Agent handoff (never include Seed route)
  const pendingAgentRoutes: Route[] = existingRoutes.filter(
    (r) => r.id !== SEED_ROUTE_ID && r.trackingSource !== 'agent' && !usedRouteIds.has(r.id)
  );

  return {
    parseResult,
    newObservations,
    updatedObservations,
    unchangedCount,
    newRoutes,
    autoLinkRoutes,
    tripNameUpdates,
    linkedActiveRouteIds,
    retiredRoutes,
    pendingAgentRoutes,
    latestObservationByAgentRoute,
    allGroupedObservations,
  };
}

// ============================================================================
// SCROOGE GROTTO ARCHIVE RECONCILIATION (ADDITIVE, NEVER DELETES API PULLS)
// ============================================================================
export function buildArchiveReconcilePlan(
  archiveCsvText: string,
  existingRoutes: Route[],
  existingObservations: MarketObservation[],
  workspaceID: string
): ArchiveReconcilePlan {
  const parseResult = parseGAgentCsv(archiveCsvText);
  const grouped = groupRowsIntoObservations(
    parseResult.bookableRows,
    workspaceID,
    'scrooge_grotto',
    (primaryKey, agentRouteId) => {
      const match = existingRoutes.find(
        (r) =>
          (r.poohtraxId && r.poohtraxId === primaryKey) ||
          (r.agentRouteId && (r.agentRouteId === agentRouteId || r.agentRouteId === primaryKey))
      );
      return match ? match.id : sanitizeFirestoreId(`ga_${primaryKey}`, 120);
    }
  );

  const existingById = new Map<string, MarketObservation>();
  const existingByLegacySig = new Map<string, MarketObservation>();
  for (const obs of existingObservations) {
    existingById.set(obs.id, obs);
    if (obs.timestampNominal && obs.agentRouteId) {
      existingByLegacySig.set(`${obs.timestampNominal}|${obs.agentRouteId}`, obs);
    }
  }

  const missingObservations: MarketObservation[] = [];
  const editedObservations: ArchiveReconcilePlan['editedObservations'] = [];
  let unchangedCount = 0;

  for (const incoming of grouped) {
    const existing =
      existingById.get(incoming.id) ||
      (incoming.timestampNominal && incoming.agentRouteId
        ? existingByLegacySig.get(`${incoming.timestampNominal}|${incoming.agentRouteId}`)
        : undefined);
    if (!existing) {
      missingObservations.push(incoming);
    } else if (existing.provider === 'g_agent' && hasObservationChanged(existing, incoming)) {
      const diffs: string[] = [];
      if (Math.abs(existing.observedLowestFare - incoming.observedLowestFare) > 0.01) {
        diffs.push(`Fare $${existing.observedLowestFare} → $${incoming.observedLowestFare}`);
      }
      if ((existing.archivedAt || '') !== (incoming.archivedAt || '')) {
        diffs.push(`Archived ${incoming.archivedAt || 'cleared'}`);
      }
      if ((existing.marketStats?.offerCount || 0) !== (incoming.marketStats?.offerCount || 0)) {
        diffs.push(`Offers ${existing.marketStats?.offerCount || 0} → ${incoming.marketStats?.offerCount || 0}`);
      }
      if ((existing.tripName || '') !== (incoming.tripName || '') && incoming.tripName) {
        diffs.push(`Name → ${incoming.tripName}`);
      }
      editedObservations.push({
        existing,
        incoming: { ...incoming, id: existing.id, createdAt: existing.createdAt || incoming.createdAt },
        diffSummary: diffs.join(' • ') || 'Metadata refreshed',
      });
    } else {
      unchangedCount++;
    }
  }

  const archivedAgentRouteIds = Array.from(
    new Set(
      parseResult.allValidRows
        .filter((r) => Boolean(r.archivedAt))
        .map((r) => r.primaryKey)
    )
  );
  const archivedSet = new Set(archivedAgentRouteIds);
  const activePoohsFoundInArchive = existingRoutes.filter(
    (r) =>
      r.id !== SEED_ROUTE_ID &&
      ((r.poohtraxId && archivedSet.has(r.poohtraxId)) ||
        (r.agentRouteId && archivedSet.has(r.agentRouteId)))
  );

  return {
    parseResult,
    missingObservations,
    editedObservations,
    unchangedCount,
    archivedAgentRouteIds,
    activePoohsFoundInArchive,
  };
}

// ============================================================================
// BUILD A NEW POOH ROUTE OBJECT FROM DISCOVERED G-AGENT ROUTE
// ============================================================================
export function createRouteFromDiscoveredPooh(
  discovered: DiscoveredNewPooh,
  customTag = '',
  allObsForRoute: MarketObservation[] = []
): Route {
  const finalTag = (customTag || '').trim() || discovered.suggestedTag;
  const isCustomNamed = finalTag !== discovered.suggestedTag;
  const sortedObs = [...allObsForRoute].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  const latest = sortedObs[sortedObs.length - 1] || discovered.latestObservation;
  const currentPrice = Math.round(latest.observedLowestFare);
  const horizon =
    latest.windowDateMatrix && latest.windowDateMatrix.length >= 2
      ? Math.min(90, Math.max(2, latest.windowDateMatrix.length))
      : 14;

  // Build a full 14-day AeroFlux forward curve anchored exact-to-the-dollar at day 0 = currentPrice
  const sim = generateAeroFluxTrajectory(
    {
      origin: discovered.origin,
      dest: discovered.dest,
      horizon,
      currency: discovered.currency,
      cabin: discovered.cabin,
      pax: discovered.pax,
      depDate: discovered.depDate,
    },
    { seedBasePrice: currentPrice }
  );
  const scaleRatio = currentPrice / Math.max(1, sim.dataPoints[0] || currentPrice);
  const forecastDataPoints = sim.dataPoints.map((pt, idx) =>
    idx === 0 ? currentPrice : Math.round(Math.max(49, pt * scaleRatio))
  );

  const historyLog = sortedObs
    .slice(-10)
    .reverse()
    .map(
      (o) =>
        `🤖 G-Agent: $${Math.round(o.observedLowestFare)} ${o.currency} (${o.carrierCode} ${o.flightNumber}, ${o.depDate})`
    );

  return {
    id: sanitizeFirestoreId(`ga_${discovered.primaryKey}`, 120),
    tag: finalTag.slice(0, 120),
    origin: discovered.origin,
    dest: discovered.dest,
    currency: discovered.currency,
    horizon,
    trackingDuration: 60,
    currentPrice,
    dataPoints: forecastDataPoints,
    holidayDays: sim.holidayDays,
    historyLog,
    tripType: discovered.tripType,
    depDate: discovered.depDate,
    retDate: discovered.retDate,
    pax: discovered.pax,
    cabin: discovered.cabin,
    stopFilter: discovered.stopFilter,
    preBuffer: 0,
    coreSpan: 7,
    postBuffer: 0,
    airlines: discovered.airlines,
    latestNote: latest.googleFlightInsight
      ? `🤖 G-Agent: ${latest.googleFlightInsight.slice(0, 240)}`
      : `🤖 G-Agent: ${latest.carrierCode} ${latest.flightNumber} ($${currentPrice} ${latest.currency})`,
    verifiedSpots: [
      {
        dayIndex: 0,
        price: currentPrice,
        date: latest.observedAt.slice(0, 10),
        carrier: `${latest.carrierCode} ${latest.flightNumber}`,
        note: latest.priceLevel ? `G-Agent (${latest.priceLevel})` : 'G-Agent Verified',
        cabin: latest.cabin,
      },
    ],
    cabinAnchors: {
      [discovered.cabin]: currentPrice,
    },
    latestTopOffers: latest.topOffers,
    latestMarketStats: latest.marketStats,
    latestPullAt: latest.observedAt,
    updatedAt: new Date().toISOString(),
    trackingSource: 'agent',
    trackingMode: discovered.trackingMode || latest.trackingMode,
    poohtraxId: discovered.poohtraxId || undefined,
    agentRouteId: discovered.agentRouteId,
    lastSheetTripName: discovered.sheetTripName || undefined,
    travelWindow: discovered.travelWindow,
    customNamed: isCustomNamed,
    lastAgentPullAt: latest.observedAt,
  };
}

// ============================================================================
// CLIPBOARD SPEC FORMATTER FOR PARTNER-ADDED POOHS ("Copy for G-Agent")
// ============================================================================
export function formatRouteForGAgentCopy(route: Route): string {
  const tripLabel =
    route.tripType === 'one-way'
      ? 'one_way'
      : route.tripType === 'open-jaw'
        ? 'open_jaw'
        : 'round_trip';
  const airlinesText =
    route.airlines && route.airlines.length > 0 ? route.airlines.join(', ') : 'Any';
  const datePart = route.retDate
    ? `${route.depDate} to ${route.retDate}`
    : `${route.depDate} (One-Way)`;
  const suggestedId = `${route.origin}-${route.dest}-${(route.depDate || '').replace(/-/g, '')}${
    route.retDate ? `-${route.retDate.replace(/-/g, '')}` : ''
  }`;
  const modeLabel =
    route.trackingMode ||
    (route.airlines && route.airlines.length > 0 && route.airlines.length <= 2
      ? 'Lightning Lane'
      : 'Park Hopper');

  return [
    `Add new route to POOHTRAX:`,
    `- poohtrax_id: ${route.poohtraxId || '(assign next POOH-XXX)'}`,
    `- trip_name: ${route.tag}`,
    `- tracking_mode: ${modeLabel}`,
    `- route_id: ${suggestedId}`,
    `- trip_type: ${tripLabel}`,
    `- origin: ${route.origin}`,
    `- destination: ${route.dest}`,
    `- dates: ${datePart}`,
    `- pax: ${Number(route.pax) || 1}`,
    `- cabin: ${route.cabin}`,
    `- stops: ${route.stopFilter}`,
    `- preferred_airlines: ${airlinesText}`,
    `- currency: ${route.currency}`,
    route.notes ? `- notes: ${route.notes}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}
