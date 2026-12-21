import {
  CabinClass,
  CurrencyType,
  GAgentRowStatus,
  MarketStats,
  OfferSummary,
  Route,
  StopFilter,
  TripType,
  WindowDateEntry,
} from '../types';
import { MarketObservation } from '../services/marketVault';
import { AIRPORT_DICTIONARY } from '../config';

// ============================================================================
// FARETASMIC! v6 G-AGENT CSV PARSER, DIFF ENGINE & ARCHIVE RECONCILER
// Strictly aligned with 48-col POOHTRAX + 49-col Scrooge Grotto CSV contract
// ============================================================================

export interface ParsedGAgentRow {
  rowNumber: number;
  poohtraxId: string;
  tripName: string;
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
  fareClass: string;
  carryOnIncluded: boolean;
  freeBagsCount: number;
  bagFee: number;
  fxCadToUsd: number;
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
  wasShiftHealed: boolean;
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
  if (!s || s === 'bookable' || s === 'active') return 'Bookable';
  if (s === 'sold out' || s === 'sold_out' || s === 'soldout') return 'Sold Out';
  if (s === 'unavailable' || s === 'not available') return 'Unavailable';
  if (s === 'canceled' || s === 'cancelled') return 'Canceled';
  if (s === 'unverified') return 'Unverified';
  if (s === 'error' || s === 'failed') return 'Error';
  return 'Unverified';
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
  const returnStopsIdx = idxMap.get('return_stops') ?? -1;

  const warnings: GAgentRowWarning[] = [];
  const dedupMap = new Map<string, ParsedGAgentRow>();
  let healedShiftRows = 0;
  let latestTimestamp: string | null = null;

  for (let r = 1; r < matrix.length; r++) {
    let cols = [...matrix[r]];
    let wasShiftHealed = false;

    // Auto-heal the historical `","` return_stops shift bug (shifts cols 29..48 left by 1)
    if (
      returnStopsIdx >= 0 &&
      cols.length === headers.length - 1 &&
      typeof cols[returnStopsIdx] === 'string' &&
      cols[returnStopsIdx].includes(',')
    ) {
      const [left, ...rest] = cols[returnStopsIdx].split(',');
      cols.splice(returnStopsIdx, 1, left, rest.join(','));
      wasShiftHealed = true;
      healedShiftRows++;
    }

    const get = (name: string): string => {
      const i = idxMap.get(name);
      return i !== undefined && i < cols.length ? (cols[i] || '').trim() : '';
    };

    const poohtraxId = get('poohtrax_id').slice(0, 40);
    const tripName = get('trip_name').slice(0, 120);
    const timestamp = get('timestamp');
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
    const flightNumOnly = normalizeFlightNumberOnly(flightNumberRaw, carrierCode);
    const rank = Math.max(1, Math.round(parseNum(get('rank'), 1)));
    const fareClass = get('fare_class');
    const returnDate = get('return_date').slice(0, 10);
    const basePrice = parseNum(get('base_price'), 0);
    const currencyRaw = get('currency').toUpperCase();
    const currency: CurrencyType = currencyRaw === 'CAD' ? 'CAD' : 'USD';
    const fxCadToUsd = parseNum(get('fx_cad_to_usd'), currency === 'CAD' ? 0.72 : 1);
    const bagFee = parseNum(get('bag_fee'), 0);
    const effectiveUsdWith1Bag = parseNum(
      get('effective_usd_with_1bag'),
      currency === 'CAD' ? Math.round((basePrice + bagFee) * fxCadToUsd * 100) / 100 : basePrice + bagFee
    );
    const comparableBaseUsd =
      currency === 'CAD' && fxCadToUsd > 0
        ? Math.round(basePrice * fxCadToUsd * 100) / 100
        : Math.round(basePrice * 100) / 100;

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

    const compositeKey = [
      timestampNominal,
      primaryKey,
      routeId || primaryKey,
      departureDate,
      returnDate || 'OW',
      flightNumberRaw ? `${carrierCode}${flightNumOnly}` : `rank_${rank}`,
      fareClass || 'STD',
    ].join('|');

    const parsedRow: ParsedGAgentRow = {
      rowNumber: r + 1,
      poohtraxId,
      tripName,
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
      daysOut: Math.round(parseNum(get('days_out'), 0)),
      dayOfWeek: get('day_of_week'),
      pax: Math.max(1, Math.min(9, Math.round(parseNum(get('pax'), 1)))),
      cabin: normalizeCabin(get('cabin')),
      rank,
      airline: carrierCode,
      operatingAirline: expandAirlineDisplayName(operatingAirlineRaw),
      flightNumber: flightNumOnly,
      aircraft: get('aircraft'),
      stops: Math.max(0, Math.round(parseNum(get('stops'), 0))),
      layoverAirports: get('layover_airports'),
      durationMin: Math.max(0, Math.round(parseNum(get('duration_min'), 0))),
      departTime: get('depart_time'),
      arriveTime: get('arrive_time'),
      returnAirline: get('return_airline'),
      returnFlightNumber: get('return_flight_number'),
      returnStops: Math.max(0, Math.round(parseNum(get('return_stops'), 0))),
      returnDurationMin: Math.max(0, Math.round(parseNum(get('return_duration_min'), 0))),
      returnDepartTime: get('return_depart_time'),
      returnArriveTime: get('return_arrive_time'),
      basePrice,
      currency,
      fareClass,
      carryOnIncluded: parseBool(get('carry_on_included')),
      freeBagsCount: Math.max(0, Math.round(parseNum(get('free_bags_count'), 0))),
      bagFee,
      fxCadToUsd,
      effectiveUsdWith1Bag,
      typicalLowUsd: parseOptionalNum(get('typical_low_usd')),
      typicalHighUsd: parseOptionalNum(get('typical_high_usd')),
      priceLevel: get('price_level'),
      bestValueDate: get('best_value_date'),
      googleFlightInsight: get('google_flight_insight'),
      bookingUrl: get('booking_url'),
      status,
      rawStatus,
      notes: get('notes'),
      archivedAt: get('archived_at') || undefined,
      compositeKey,
      comparableBaseUsd,
      wasShiftHealed,
    };

    dedupMap.set(compositeKey, parsedRow);
  }

  const allValidRows = Array.from(dedupMap.values());
  const bookableRows = allValidRows.filter((row) => row.status === 'Bookable' && row.basePrice > 0);

  return {
    headers,
    totalRows: Math.max(0, matrix.length - 1),
    dedupedRows: allValidRows.length,
    healedShiftRows,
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
  ownerEmail: string,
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

    // Check if the entire run is purely CAD or mixed/USD
    const allCad = sorted.every((r) => r.currency === 'CAD');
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

    // Build Top-5 offers preserving native currency + rich G-Agent metadata
    const topOffers: OfferSummary[] = sorted.slice(0, 5).map((r, idx) => ({
      rank: idx + 1,
      ignavId: sanitizeFirestoreId(`ga_${r.routeId}_${r.departureDate}_${r.airline}${r.flightNumber}`, 120),
      amount: Math.round(r.basePrice * 100) / 100,
      currency: r.currency,
      carrierCode: r.airline,
      flightNumber: r.flightNumber,
      operatingCarrier: r.operatingAirline.slice(0, 80),
      stops: r.stops,
      durationMinutes: r.durationMin,
      departureTimeLocal: `${r.departureDate}T${r.departTime || '08:00'}`,
      ...(r.returnAirline ? { returnCarrier: r.returnAirline.slice(0, 40) } : {}),
      ...(r.returnDate ? { returnStops: r.returnStops, returnDurationMinutes: r.returnDurationMin } : {}),
      hasMixedCarriers: Boolean(r.returnAirline && r.returnAirline !== r.airline),
      ...(r.fareClass ? { fareClass: r.fareClass.slice(0, 40) } : {}),
      ...(r.aircraft ? { aircraft: r.aircraft.slice(0, 60) } : {}),
      carryOnIncluded: r.carryOnIncluded,
      freeBagsCount: r.freeBagsCount,
      bagFee: r.bagFee,
      fxCadToUsd: r.fxCadToUsd,
      effectiveUsdWith1Bag: r.effectiveUsdWith1Bag,
      ...(r.bookingUrl ? { bookingUrl: r.bookingUrl.slice(0, 500) } : {}),
      departureDate: r.departureDate,
      ...(r.priceLevel ? { priceLevel: r.priceLevel.slice(0, 30) } : {}),
    }));

    // Compact per-date window breakdown (best offer per departure_date, up to 31 dates)
    const byDate = new Map<string, ParsedGAgentRow>();
    for (const r of sorted) {
      if (!byDate.has(r.departureDate)) {
        byDate.set(r.departureDate, r);
      }
    }
    const windowDateMatrix: WindowDateEntry[] = Array.from(byDate.values())
      .sort((a, b) => a.departureDate.localeCompare(b.departureDate))
      .slice(0, 31)
      .map((r) => ({
        depDate: r.departureDate,
        ...(r.returnDate ? { retDate: r.returnDate } : {}),
        basePrice: Math.round(r.basePrice * 100) / 100,
        currency: r.currency,
        effectiveUsdWith1Bag: r.effectiveUsdWith1Bag,
        carrierCode: r.airline,
        flightNumber: r.flightNumber,
        stops: r.stops,
        ...(r.priceLevel ? { priceLevel: r.priceLevel.slice(0, 30) } : {}),
      }));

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

    const stopFilter: StopFilter = sorted.every((r) => r.stops === 0)
      ? 'nonstop'
      : sorted.every((r) => r.stops <= 1)
        ? '1stop'
        : 'any';

    const obs: MarketObservation = {
      id: obsId,
      ownerEmail,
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
      ...(winner.poohtraxId ? { poohtraxId: winner.poohtraxId.slice(0, 40) } : {}),
      ...(winner.tripName ? { tripName: winner.tripName.slice(0, 120) } : {}),
      agentRouteId: winner.routeId.slice(0, 128),
      timestampNominal: winner.timestampNominal.slice(0, 40),
      ...(winner.travelWindow ? { travelWindow: winner.travelWindow.slice(0, 80) } : {}),
      driftMinutes: winner.driftMinutes,
      effectiveUsdWith1Bag: winner.effectiveUsdWith1Bag,
      bagFee: winner.bagFee,
      fxCadToUsd: winner.fxCadToUsd,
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

function hasObservationChanged(existing: MarketObservation, incoming: MarketObservation): boolean {
  return (
    Math.abs((existing.observedLowestFare || 0) - (incoming.observedLowestFare || 0)) > 0.01 ||
    (existing.marketStats?.offerCount || 0) !== (incoming.marketStats?.offerCount || 0) ||
    (existing.archivedAt || '') !== (incoming.archivedAt || '') ||
    (existing.typicalLowUsd ?? null) !== (incoming.typicalLowUsd ?? null) ||
    (existing.typicalHighUsd ?? null) !== (incoming.typicalHighUsd ?? null) ||
    (existing.carrierCode || '') !== (incoming.carrierCode || '') ||
    (existing.poohtraxId || '') !== (incoming.poohtraxId || '') ||
    (existing.tripName || '') !== (incoming.tripName || '')
  );
}

export function buildPoohtraxSyncPlan(
  csvText: string,
  existingRoutes: Route[],
  existingObservations: MarketObservation[],
  ownerEmail: string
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

    // 2. Auto-link match against manual/API Pooh (origin, dest, cabin, tripType, date inside window)
    const candidate = existingRoutes.find(
      (r) =>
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
    ownerEmail,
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
      updatedObservations.push({ ...obs, id: existing.id });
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

  // Identify manual/API Poohs still waiting for G-Agent handoff
  const pendingAgentRoutes: Route[] = existingRoutes.filter(
    (r) => r.trackingSource !== 'agent' && !usedRouteIds.has(r.id)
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
  ownerEmail: string
): ArchiveReconcilePlan {
  const parseResult = parseGAgentCsv(archiveCsvText);
  const grouped = groupRowsIntoObservations(
    parseResult.bookableRows,
    ownerEmail,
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
        incoming: { ...incoming, id: existing.id },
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
      (r.poohtraxId && archivedSet.has(r.poohtraxId)) ||
      (r.agentRouteId && archivedSet.has(r.agentRouteId))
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
  customTag: string,
  allObsForRoute: MarketObservation[]
): Route {
  const finalTag = customTag.trim() || discovered.suggestedTag;
  const isCustomNamed = finalTag !== discovered.suggestedTag;
  const sortedObs = [...allObsForRoute].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  const dataPoints = sortedObs.map((o) => Math.round(o.observedLowestFare));
  const latest = sortedObs[sortedObs.length - 1] || discovered.latestObservation;
  const currentPrice = Math.round(latest.observedLowestFare);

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
    horizon: Math.max(14, dataPoints.length + 14),
    trackingDuration: 60,
    currentPrice,
    dataPoints: dataPoints.length > 0 ? dataPoints : [currentPrice],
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
    verifiedSpots: sortedObs.slice(-20).map((o, idx) => ({
      dayIndex: idx,
      price: Math.round(o.observedLowestFare),
      date: o.observedAt.slice(0, 10),
      carrier: `${o.carrierCode} ${o.flightNumber}`,
      note: o.priceLevel ? `G-Agent (${o.priceLevel})` : 'G-Agent Verified',
      cabin: o.cabin,
    })),
    cabinAnchors: {
      [discovered.cabin]: currentPrice,
    },
    latestTopOffers: latest.topOffers,
    latestMarketStats: latest.marketStats,
    latestPullAt: latest.observedAt,
    updatedAt: new Date().toISOString(),
    trackingSource: 'agent',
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

  return [
    `Add new route to POOHTRAX:`,
    `- poohtrax_id: ${route.poohtraxId || '(assign next POOH-XXX)'}`,
    `- trip_name: ${route.tag}`,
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
