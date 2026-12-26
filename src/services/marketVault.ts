import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  query,
  where,
  limit,
} from 'firebase/firestore';
import {
  db,
  WORKSPACE_ID,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  CabinClass,
  CurrencyType,
  DataProvider,
  FareTier,
  MarketStats,
  OfferSummary,
  Route,
  StopFilter,
  TrackingMode,
  WindowDateCandidate,
  WindowDateEntry,
} from '../types';
import { SEED_ROUTE_ID } from '../engine/aeroflux';

export interface MarketObservation {
  id: string;
  workspaceID: string;
  routeId?: string;
  origin: string;
  dest: string;
  depDate: string;
  retDate?: string;
  cabin: CabinClass;
  pax: number;
  stopFilter?: StopFilter;
  observedLowestFare: number;
  currency: CurrencyType;
  carrierCode: string;
  flightNumber: string;
  operatingCarrier: string;
  stops: number;
  durationMinutes: number;
  departureTimeLocal: string;
  ignavId: string;
  enginePredictedFare: number;
  predictionDelta: number;
  daysToDeparture: number;
  dayOfWeek: number;
  isHoliday: boolean;
  observedAt: string;
  createdAt: string;
  mode: 'live' | 'fixture';
  cached: boolean;
  topOffers: OfferSummary[];
  marketStats: MarketStats;
  // v6 Provider & G-Agent Rich Fields
  provider?: DataProvider;
  sourceSheet?: 'poohtrax' | 'scrooge_grotto';
  trackingMode?: TrackingMode;
  poohtraxId?: string;
  tripName?: string;
  agentRouteId?: string;
  timestampNominal?: string;
  travelWindow?: string;
  driftMinutes?: number;
  effectiveUsdWith1Bag?: number;
  bagFee?: number;
  fxToUsd?: number;
  fareClass?: string;
  fareTier?: FareTier;
  carryOnIncluded?: boolean;
  freeBagsCount?: number;
  typicalLowUsd?: number;
  typicalHighUsd?: number;
  priceLevel?: string;
  bestValueDate?: string;
  googleFlightInsight?: string;
  bookingUrl?: string;
  aircraft?: string;
  windowDateMatrix?: WindowDateEntry[];
  archivedAt?: string;
}

export interface TelemetrySettingsDoc {
  workspaceID: string;
  apiFetches: number;
  isShieldEnabled: boolean;
  lockThreshold: number;
  // v6 3-API Waterfall & G-Agent Sheet IDs
  serpapiFetches?: number;
  scrappaFetches?: number;
  ignavFetches?: number;
  lastMonthlyResetYm?: string;
  gAgentPoohtraxId?: string;
  gAgentGrottoId?: string;
  lastGAgentSyncAt?: string;
  lastArchiveAuditAt?: string;
  updatedAt: string;
}

export interface SaveObservationResult {
  record: MarketObservation;
  syncedToCloud: boolean;
  reason?: 'write_failed' | 'seed_not_archiveable';
  errorMessage?: string;
}

const OBSERVATIONS_COLLECTION = 'scrooge_grotto';
const ROUTES_COLLECTION = 'poohtrax';
const SETTINGS_COLLECTION = 'tronminal';
const TELEMETRY_DOC_ID = 'telemetry';
const LOCAL_OBS_KEY = 'faretasmic_saved_observations';

export function getCurrentYearMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function sanitizeId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned.length > 0 ? cleaned : `id_${Date.now()}`;
}

function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? stripUndefined(item)
          : item
      );
    } else if (v !== null && typeof v === 'object') {
      out[k] = stripUndefined(v);
    } else {
      out[k] = v;
    }
  }
  return out as T;
}

function sanitizeCabinRecord(
  rec?: Partial<Record<CabinClass, number>>
): Partial<Record<CabinClass, number>> | undefined {
  if (!rec || typeof rec !== 'object') return undefined;
  const allowed: CabinClass[] = ['economy', 'premium', 'business', 'first'];
  const cleaned: Partial<Record<CabinClass, number>> = {};
  for (const c of allowed) {
    const val = rec[c];
    if (typeof val === 'number' && !isNaN(val) && val > 0 && val < 100000) {
      cleaned[c] = Math.round(val);
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function sanitizeCabinBoolRecord(
  rec?: boolean | Partial<Record<CabinClass, boolean>>
): boolean | Partial<Record<CabinClass, boolean>> | undefined {
  if (typeof rec === 'boolean') return rec;
  if (!rec || typeof rec !== 'object') return undefined;
  const allowed: CabinClass[] = ['economy', 'premium', 'business', 'first'];
  const cleaned: Partial<Record<CabinClass, boolean>> = {};
  for (const c of allowed) {
    if (typeof rec[c] === 'boolean') {
      cleaned[c] = rec[c];
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function sanitizeMarketStats(stats?: MarketStats): MarketStats | undefined {
  if (!stats || typeof stats !== 'object') return undefined;
  return stripUndefined({
    offerCount: Math.max(0, Math.round(Number(stats.offerCount) || 0)),
    minFare: Number(stats.minFare) || 0,
    medianFare: Number(stats.medianFare) || 0,
    maxFare: Number(stats.maxFare) || 0,
    nonstopMinFare:
      stats.nonstopMinFare === null || stats.nonstopMinFare === undefined
        ? null
        : Number(stats.nonstopMinFare),
    carriersObserved: Array.isArray(stats.carriersObserved)
      ? stats.carriersObserved.map((c) => String(c).slice(0, 8)).slice(0, 15)
      : [],
  });
}

const VALID_FARE_TIERS: readonly FareTier[] = ['Basic', 'Standard', 'Extra', 'Refundable'];

function sanitizeFareTier(raw?: unknown): FareTier | undefined {
  return typeof raw === 'string' && VALID_FARE_TIERS.includes(raw as FareTier)
    ? (raw as FareTier)
    : undefined;
}

function sanitizeTopOffers(offers?: OfferSummary[]): OfferSummary[] | undefined {
  if (!Array.isArray(offers)) return undefined;
  return offers.slice(0, 5).map((o, idx) =>
    stripUndefined({
      rank: Number(o.rank) || idx + 1,
      ignavId: String(o.ignavId || `offer_${idx}`).slice(0, 128),
      amount: Number(o.amount) || 0,
      currency: o.currency === 'CAD' ? 'CAD' : 'USD',
      rawCurrency: o.rawCurrency ? String(o.rawCurrency).toUpperCase().slice(0, 6) : undefined,
      carrierCode: String(o.carrierCode || 'XX').slice(0, 6),
      operatingCarrierCode: o.operatingCarrierCode
        ? String(o.operatingCarrierCode).toUpperCase().slice(0, 6)
        : undefined,
      flightNumber: String(o.flightNumber || '0').slice(0, 20),
      operatingCarrier: String(o.operatingCarrier || 'Carrier').slice(0, 80),
      stops: Math.max(0, Math.round(Number(o.stops) || 0)),
      durationMinutes: Math.max(0, Math.round(Number(o.durationMinutes) || 0)),
      departureTimeLocal: String(o.departureTimeLocal || '').slice(0, 40),
      returnCarrier: o.returnCarrier ? String(o.returnCarrier).slice(0, 80) : undefined,
      returnStops:
        o.returnStops !== undefined ? Math.max(0, Math.round(Number(o.returnStops) || 0)) : undefined,
      returnDurationMinutes:
        o.returnDurationMinutes !== undefined
          ? Math.max(0, Math.round(Number(o.returnDurationMinutes) || 0))
          : undefined,
      hasMixedCarriers: Boolean(o.hasMixedCarriers),
      fareClass: o.fareClass ? String(o.fareClass).slice(0, 40) : undefined,
      fareTier: sanitizeFareTier(o.fareTier),
      aircraft: o.aircraft ? String(o.aircraft).slice(0, 60) : undefined,
      carryOnIncluded: o.carryOnIncluded !== undefined ? Boolean(o.carryOnIncluded) : undefined,
      freeBagsCount: o.freeBagsCount !== undefined ? Math.max(0, Math.round(Number(o.freeBagsCount))) : undefined,
      bagFee: o.bagFee !== undefined ? Number(o.bagFee) : undefined,
      fxToUsd: o.fxToUsd !== undefined ? Number(o.fxToUsd) : undefined,
      effectiveUsdWith1Bag: o.effectiveUsdWith1Bag !== undefined ? Number(o.effectiveUsdWith1Bag) : undefined,
      bookingUrl: o.bookingUrl ? String(o.bookingUrl).slice(0, 500) : undefined,
      departureDate: o.departureDate ? String(o.departureDate).slice(0, 10) : undefined,
      priceLevel: o.priceLevel ? String(o.priceLevel).slice(0, 30) : undefined,
    })
  );
}

function sanitizeWindowCandidates(
  candidates?: WindowDateCandidate[]
): WindowDateCandidate[] | undefined {
  if (!Array.isArray(candidates) || candidates.length === 0) return undefined;
  return candidates.slice(0, 20).map((c) =>
    stripUndefined({
      carrierCode: String(c.carrierCode || 'XX').slice(0, 6),
      operatingCarrierCode: c.operatingCarrierCode
        ? String(c.operatingCarrierCode).toUpperCase().slice(0, 6)
        : undefined,
      operatingCarrier: c.operatingCarrier ? String(c.operatingCarrier).slice(0, 80) : undefined,
      flightNumber: String(c.flightNumber || '0').slice(0, 20),
      fareClass: c.fareClass ? String(c.fareClass).slice(0, 40) : undefined,
      fareTier: sanitizeFareTier(c.fareTier),
      carryOnIncluded: c.carryOnIncluded !== undefined ? Boolean(c.carryOnIncluded) : undefined,
      basePrice: Number(c.basePrice) || 0,
      currency: c.currency === 'CAD' ? 'CAD' : 'USD',
      rawCurrency: c.rawCurrency ? String(c.rawCurrency).toUpperCase().slice(0, 6) : undefined,
      fxToUsd: c.fxToUsd !== undefined ? Number(c.fxToUsd) : undefined,
      freeBagsCount:
        c.freeBagsCount !== undefined ? Math.max(0, Math.round(Number(c.freeBagsCount))) : undefined,
      bagFee: c.bagFee !== undefined ? Number(c.bagFee) : undefined,
      effectiveUsdWith1Bag:
        c.effectiveUsdWith1Bag !== undefined ? Number(c.effectiveUsdWith1Bag) : undefined,
      stops: Math.max(0, Math.round(Number(c.stops) || 0)),
      durationMinutes:
        c.durationMinutes !== undefined
          ? Math.max(0, Math.round(Number(c.durationMinutes)))
          : undefined,
      departureTime: c.departureTime ? String(c.departureTime).slice(0, 20) : undefined,
      priceLevel: c.priceLevel ? String(c.priceLevel).slice(0, 30) : undefined,
      bookingUrl: c.bookingUrl ? String(c.bookingUrl).slice(0, 500) : undefined,
    })
  );
}

function sanitizeWindowMatrix(matrix?: WindowDateEntry[]): WindowDateEntry[] | undefined {
  if (!Array.isArray(matrix) || matrix.length === 0) return undefined;
  return matrix.slice(0, 31).map((m) =>
    stripUndefined({
      depDate: String(m.depDate || '').slice(0, 10),
      retDate: m.retDate ? String(m.retDate).slice(0, 10) : undefined,
      basePrice: Number(m.basePrice) || 0,
      currency: m.currency === 'CAD' ? 'CAD' : 'USD',
      rawCurrency: m.rawCurrency ? String(m.rawCurrency).toUpperCase().slice(0, 6) : undefined,
      fxToUsd: m.fxToUsd !== undefined ? Number(m.fxToUsd) : undefined,
      freeBagsCount:
        m.freeBagsCount !== undefined ? Math.max(0, Math.round(Number(m.freeBagsCount))) : undefined,
      bagFee: m.bagFee !== undefined ? Number(m.bagFee) : undefined,
      effectiveUsdWith1Bag:
        m.effectiveUsdWith1Bag !== undefined ? Number(m.effectiveUsdWith1Bag) : undefined,
      carrierCode: String(m.carrierCode || 'XX').slice(0, 6),
      operatingCarrierCode: m.operatingCarrierCode
        ? String(m.operatingCarrierCode).toUpperCase().slice(0, 6)
        : undefined,
      flightNumber: String(m.flightNumber || '0').slice(0, 20),
      fareClass: m.fareClass ? String(m.fareClass).slice(0, 40) : undefined,
      fareTier: sanitizeFareTier(m.fareTier),
      carryOnIncluded: m.carryOnIncluded !== undefined ? Boolean(m.carryOnIncluded) : undefined,
      stops: Math.max(0, Math.round(Number(m.stops) || 0)),
      priceLevel: m.priceLevel ? String(m.priceLevel).slice(0, 30) : undefined,
      candidates: sanitizeWindowCandidates(m.candidates),
    })
  );
}

function sanitizeObservationForCloud(
  observation: Omit<MarketObservation, 'id' | 'createdAt' | 'workspaceID'> & {
    id?: string;
    createdAt?: string;
  }
): MarketObservation {
  const now = new Date();
  const id = sanitizeId(
    observation.id ||
      `obs_${observation.origin.toLowerCase()}_${observation.dest.toLowerCase()}_${observation.depDate.replace(/-/g, '')}_${now.getTime()}`
  );

  const validProviders: DataProvider[] = ['g_agent', 'serpapi', 'scrappa', 'ignav'];
  const provider: DataProvider | undefined =
    observation.provider && validProviders.includes(observation.provider)
      ? observation.provider
      : undefined;

  return stripUndefined({
    id,
    workspaceID: WORKSPACE_ID,
    routeId: observation.routeId ? sanitizeId(observation.routeId) : undefined,
    origin: String(observation.origin).toUpperCase().slice(0, 3),
    dest: String(observation.dest).toUpperCase().slice(0, 3),
    depDate: String(observation.depDate).slice(0, 10),
    retDate: observation.retDate ? String(observation.retDate).slice(0, 10) : undefined,
    cabin: ['economy', 'premium', 'business', 'first'].includes(observation.cabin)
      ? observation.cabin
      : 'economy',
    pax: Math.min(9, Math.max(1, Math.round(Number(observation.pax) || 1))),
    stopFilter: observation.stopFilter && ['nonstop', '1stop', 'any'].includes(observation.stopFilter)
      ? observation.stopFilter
      : 'any',
    observedLowestFare: Math.min(99999, Math.max(1, Number(observation.observedLowestFare) || 1)),
    currency: observation.currency === 'CAD' ? 'CAD' : 'USD',
    carrierCode: String(observation.carrierCode || 'XX').slice(0, 6),
    flightNumber: String(observation.flightNumber || '0').slice(0, 20),
    operatingCarrier: String(observation.operatingCarrier || 'Commercial Airline').slice(0, 80),
    stops: Math.max(0, Math.round(Number(observation.stops) || 0)),
    durationMinutes: Math.max(0, Math.round(Number(observation.durationMinutes) || 0)),
    departureTimeLocal: String(observation.departureTimeLocal || '').slice(0, 40),
    ignavId: String(observation.ignavId || id).slice(0, 128),
    enginePredictedFare: Number(observation.enginePredictedFare) || 0,
    predictionDelta: Number(observation.predictionDelta) || 0,
    daysToDeparture: Number(observation.daysToDeparture) || 0,
    dayOfWeek: Number(observation.dayOfWeek) || 0,
    isHoliday: Boolean(observation.isHoliday),
    observedAt: String(observation.observedAt || now.toISOString()).slice(0, 40),
    createdAt: String(observation.createdAt || now.toISOString()).slice(0, 40),
    mode: observation.mode === 'fixture' ? 'fixture' : 'live',
    cached: Boolean(observation.cached),
    topOffers: sanitizeTopOffers(observation.topOffers) || [],
    marketStats: sanitizeMarketStats(observation.marketStats) || {
      offerCount: 1,
      minFare: observation.observedLowestFare,
      medianFare: observation.observedLowestFare,
      maxFare: observation.observedLowestFare,
      nonstopMinFare: observation.stops === 0 ? observation.observedLowestFare : null,
      carriersObserved: [observation.carrierCode],
    },
    provider,
    sourceSheet:
      observation.sourceSheet === 'poohtrax' || observation.sourceSheet === 'scrooge_grotto'
        ? observation.sourceSheet
        : undefined,
    trackingMode:
      observation.trackingMode === 'Lightning Lane' || observation.trackingMode === 'Park Hopper'
        ? observation.trackingMode
        : undefined,
    poohtraxId: observation.poohtraxId ? String(observation.poohtraxId).trim().slice(0, 40) : undefined,
    tripName: observation.tripName ? String(observation.tripName).trim().slice(0, 120) : undefined,
    agentRouteId: observation.agentRouteId ? String(observation.agentRouteId).slice(0, 128) : undefined,
    timestampNominal: observation.timestampNominal
      ? String(observation.timestampNominal).slice(0, 40)
      : undefined,
    travelWindow: observation.travelWindow ? String(observation.travelWindow).slice(0, 80) : undefined,
    driftMinutes:
      observation.driftMinutes !== undefined ? Number(observation.driftMinutes) : undefined,
    effectiveUsdWith1Bag:
      observation.effectiveUsdWith1Bag !== undefined
        ? Number(observation.effectiveUsdWith1Bag)
        : undefined,
    bagFee: observation.bagFee !== undefined ? Number(observation.bagFee) : undefined,
    fxToUsd: observation.fxToUsd !== undefined ? Number(observation.fxToUsd) : undefined,
    fareClass: observation.fareClass ? String(observation.fareClass).trim().slice(0, 40) : undefined,
    fareTier: sanitizeFareTier(observation.fareTier),
    carryOnIncluded:
      observation.carryOnIncluded !== undefined ? Boolean(observation.carryOnIncluded) : undefined,
    freeBagsCount:
      observation.freeBagsCount !== undefined ? Number(observation.freeBagsCount) : undefined,
    typicalLowUsd:
      observation.typicalLowUsd !== undefined ? Number(observation.typicalLowUsd) : undefined,
    typicalHighUsd:
      observation.typicalHighUsd !== undefined ? Number(observation.typicalHighUsd) : undefined,
    priceLevel: observation.priceLevel ? String(observation.priceLevel).slice(0, 30) : undefined,
    bestValueDate: observation.bestValueDate ? String(observation.bestValueDate).slice(0, 40) : undefined,
    googleFlightInsight: observation.googleFlightInsight
      ? String(observation.googleFlightInsight).slice(0, 400)
      : undefined,
    bookingUrl: observation.bookingUrl ? String(observation.bookingUrl).slice(0, 500) : undefined,
    aircraft: observation.aircraft ? String(observation.aircraft).slice(0, 60) : undefined,
    windowDateMatrix: sanitizeWindowMatrix(observation.windowDateMatrix),
    archivedAt: observation.archivedAt ? String(observation.archivedAt).slice(0, 40) : undefined,
  });
}

function sanitizeRouteForCloud(route: Route): Record<string, any> {
  const validId = sanitizeId(route.id);
  const nowIso = new Date().toISOString();
  const payload: Record<string, any> = {
    id: validId,
    workspaceID: WORKSPACE_ID,
    tag: String(route.tag || `${route.origin} to ${route.dest}`).slice(0, 120),
    origin: String(route.origin || 'SFO').toUpperCase().slice(0, 3),
    dest: String(route.dest || 'JFK').toUpperCase().slice(0, 3),
    returnOrigin: route.returnOrigin
      ? String(route.returnOrigin).toUpperCase().slice(0, 3)
      : undefined,
    returnDest: route.returnDest
      ? String(route.returnDest).toUpperCase().slice(0, 3)
      : undefined,
    currency: route.currency === 'CAD' ? 'CAD' : 'USD',
    horizon: Math.min(90, Math.max(1, Math.round(Number(route.horizon) || 14))),
    trackingDuration: Math.min(365, Math.max(1, Math.round(Number(route.trackingDuration) || 30))),
    currentPrice: Math.min(99999, Math.max(0, Math.round(Number(route.currentPrice) || 0))),
    dataPoints: Array.isArray(route.dataPoints)
      ? route.dataPoints.slice(0, 90).map((n) => Math.round(Number(n) || 0))
      : [],
    historyLog: Array.isArray(route.historyLog)
      ? route.historyLog.slice(0, 20).map((s) => String(s).slice(0, 160))
      : [],
    tripType: ['round-trip', 'one-way', 'open-jaw'].includes(route.tripType)
      ? route.tripType
      : 'round-trip',
    depDate: String(route.depDate || '').slice(0, 10),
    retDate: route.retDate ? String(route.retDate).slice(0, 10) : undefined,
    pax: Math.min(9, Math.max(1, parseInt(String(route.pax || 1), 10) || 1)),
    children:
      route.children !== undefined && Number(route.children) > 0
        ? Math.min(8, Math.max(0, Math.round(Number(route.children))))
        : undefined,
    infantsInSeat:
      route.infantsInSeat !== undefined && Number(route.infantsInSeat) > 0
        ? Math.min(8, Math.max(0, Math.round(Number(route.infantsInSeat))))
        : undefined,
    infantsOnLap:
      route.infantsOnLap !== undefined && Number(route.infantsOnLap) > 0
        ? Math.min(9, Math.max(0, Math.round(Number(route.infantsOnLap))))
        : undefined,
    checkedBags:
      route.checkedBags !== undefined && Number(route.checkedBags) > 0
        ? Math.min(9, Math.max(0, Math.round(Number(route.checkedBags))))
        : undefined,
    cabin: ['economy', 'premium', 'business', 'first'].includes(route.cabin)
      ? route.cabin
      : 'economy',
    stopFilter: ['nonstop', '1stop', 'any'].includes(route.stopFilter)
      ? route.stopFilter
      : 'any',
    preBuffer: Number(route.preBuffer) || 0,
    coreSpan: Number(route.coreSpan) || 7,
    postBuffer: Number(route.postBuffer) || 0,
    airlines: Array.isArray(route.airlines)
      ? route.airlines.slice(0, 20).map((a) => String(a).toUpperCase().slice(0, 6))
      : [],
    excludedAirlines:
      Array.isArray(route.excludedAirlines) && route.excludedAirlines.length > 0
        ? route.excludedAirlines.slice(0, 20).map((a) => String(a).toUpperCase().slice(0, 6))
        : undefined,
    latestNote: route.latestNote ? String(route.latestNote).slice(0, 300) : undefined,
    verifiedSpots: Array.isArray(route.verifiedSpots)
      ? route.verifiedSpots.slice(0, 30).map((s) =>
          stripUndefined({
            dayIndex: Math.round(Number(s.dayIndex) || 0),
            price: Number(s.price) || 0,
            date: String(s.date || '').slice(0, 20),
            carrier: s.carrier ? String(s.carrier).slice(0, 40) : undefined,
            note: s.note ? String(s.note).slice(0, 160) : undefined,
            leg: s.leg,
            cabin: s.cabin,
          })
        )
      : undefined,
    targetFares: sanitizeCabinRecord(route.targetFares),
    targetDates:
      Array.isArray(route.targetDates) && route.targetDates.length > 0
        ? Array.from(
            new Set(
              route.targetDates
                .map((d) => String(d || '').trim().slice(0, 10))
                .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
            )
          )
            .sort()
            .slice(0, 31)
        : undefined,
    plannedDepDate:
      route.plannedDepDate && /^\d{4}-\d{2}-\d{2}$/.test(String(route.plannedDepDate).trim())
        ? String(route.plannedDepDate).trim().slice(0, 10)
        : undefined,
    plannedRetDate:
      route.plannedRetDate && /^\d{4}-\d{2}-\d{2}$/.test(String(route.plannedRetDate).trim())
        ? String(route.plannedRetDate).trim().slice(0, 10)
        : undefined,
    cabinAnchors: sanitizeCabinRecord(route.cabinAnchors),
    latestTopOffers: sanitizeTopOffers(route.latestTopOffers),
    latestMarketStats: sanitizeMarketStats(route.latestMarketStats),
    latestPullAt: route.latestPullAt ? String(route.latestPullAt).slice(0, 40) : undefined,
    excludeBasicEconomy: Boolean(route.excludeBasicEconomy),
    timeOfDay: ['anytime', 'morning', 'afternoon', 'evening'].includes(route.timeOfDay || '')
      ? route.timeOfDay
      : 'anytime',
    returnTimeOfDay:
      route.returnTimeOfDay &&
      ['anytime', 'morning', 'afternoon', 'evening'].includes(route.returnTimeOfDay)
        ? route.returnTimeOfDay
        : undefined,
    holidayDays: Array.isArray(route.holidayDays) ? route.holidayDays.slice(0, 90) : undefined,
    isTargetHitCelebrated: sanitizeCabinBoolRecord(route.isTargetHitCelebrated),
    notes: route.notes ? String(route.notes).slice(0, 500) : undefined,
    archetypeLabel: route.archetypeLabel ? String(route.archetypeLabel).slice(0, 120) : undefined,
    // v6 G-Agent Lifecycle Fields
    trackingSource:
      route.trackingSource === 'agent' || route.trackingSource === 'api'
        ? route.trackingSource
        : undefined,
    trackingMode:
      route.trackingMode === 'Lightning Lane' || route.trackingMode === 'Park Hopper'
        ? route.trackingMode
        : undefined,
    poohtraxId: route.poohtraxId ? String(route.poohtraxId).trim().slice(0, 40) : undefined,
    agentRouteId: route.agentRouteId ? String(route.agentRouteId).slice(0, 128) : undefined,
    lastSheetTripName: route.lastSheetTripName ? String(route.lastSheetTripName).trim().slice(0, 120) : undefined,
    travelWindow: route.travelWindow ? String(route.travelWindow).slice(0, 80) : undefined,
    customNamed: route.customNamed !== undefined ? Boolean(route.customNamed) : undefined,
    lastAgentPullAt: route.lastAgentPullAt ? String(route.lastAgentPullAt).slice(0, 40) : undefined,
    updatedAt: nowIso,
  };

  return stripUndefined(payload);
}

// ============================================================================
// 1. SCROOGE GROTTO — MARKET OBSERVATIONS (G-AGENT + 3-API WATERFALL)
// ============================================================================
export async function saveMarketObservation(
  observation: Omit<MarketObservation, 'id' | 'createdAt' | 'workspaceID'> & {
    id?: string;
    createdAt?: string;
  }
): Promise<SaveObservationResult> {
  const fullRecord = sanitizeObservationForCloud(observation);

  // Seed route is strictly for QA/Fauxrecast testing and is never archiveable in Scrooge Grotto
  if (fullRecord.routeId === SEED_ROUTE_ID) {
    return {
      record: fullRecord,
      syncedToCloud: false,
      reason: 'seed_not_archiveable',
    };
  }

  // Always maintain local cache backup immediately
  try {
    const existing = getLocalObservations();
    const updated = [fullRecord, ...existing.filter((o) => o.id !== fullRecord.id)].slice(0, 250);
    localStorage.setItem(LOCAL_OBS_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('[MarketVault] Local storage save error:', e);
  }

  // Write directly to Firestore (always-active zero-login workspace)
  try {
    const docRef = doc(db, OBSERVATIONS_COLLECTION, fullRecord.id);
    await setDoc(docRef, fullRecord);
    return {
      record: fullRecord,
      syncedToCloud: true,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.warn('[MarketVault] Firestore observation write failed:', errorMessage);
    try {
      handleFirestoreError(error, OperationType.WRITE, `${OBSERVATIONS_COLLECTION}/${fullRecord.id}`);
    } catch {
      // Structured error logged for diagnostics; return honest failure result to UI
    }
    return {
      record: fullRecord,
      syncedToCloud: false,
      reason: 'write_failed',
      errorMessage,
    };
  }
}

export async function upsertGAgentObservation(
  observation: MarketObservation
): Promise<SaveObservationResult> {
  return saveMarketObservation({
    ...observation,
    provider: 'g_agent',
    mode: 'live',
  });
}

export function getLocalObservations(): MarketObservation[] {
  try {
    const raw = localStorage.getItem(LOCAL_OBS_KEY);
    const parsed: MarketObservation[] = raw ? JSON.parse(raw) : [];
    return parsed.filter((o) => o.routeId !== SEED_ROUTE_ID);
  } catch {
    return [];
  }
}

export async function getCloudMarketObservations(limitCount = 100): Promise<MarketObservation[]> {
  try {
    const colRef = collection(db, OBSERVATIONS_COLLECTION);
    const q = query(colRef, where('workspaceID', '==', WORKSPACE_ID), limit(limitCount));
    const snapshot = await getDocs(q);
    const records: MarketObservation[] = [];
    snapshot.forEach((docSnap) => {
      const obs = docSnap.data() as MarketObservation;
      if (obs.routeId !== SEED_ROUTE_ID) {
        records.push(obs);
      }
    });

    records.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    if (records.length > 0) {
      localStorage.setItem(LOCAL_OBS_KEY, JSON.stringify(records));
      return records;
    }
  } catch (err) {
    console.warn('[MarketVault] Could not fetch observations from cloud:', err);
    try {
      handleFirestoreError(err, OperationType.LIST, OBSERVATIONS_COLLECTION);
    } catch {
      // Fallback gracefully
    }
  }

  return getLocalObservations();
}

export async function loadCloudVaultObservations(
  limitCount = 500
): Promise<{ observations: MarketObservation[]; ok: boolean }> {
  try {
    const colRef = collection(db, OBSERVATIONS_COLLECTION);
    const q = query(colRef, where('workspaceID', '==', WORKSPACE_ID), limit(limitCount));
    const snapshot = await getDocs(q);
    const records: MarketObservation[] = [];
    snapshot.forEach((docSnap) => {
      const obs = docSnap.data() as MarketObservation;
      if (obs.routeId !== SEED_ROUTE_ID) {
        records.push(obs);
      }
    });
    records.sort((a, b) => (b.observedAt || b.createdAt || '').localeCompare(a.observedAt || a.createdAt || ''));
    try {
      if (records.length > 0) {
        localStorage.setItem(LOCAL_OBS_KEY, JSON.stringify(records.slice(0, 250)));
      }
    } catch {
      // Ignore storage quota error
    }
    return { observations: records, ok: true };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.LIST, OBSERVATIONS_COLLECTION);
    } catch {
      // Logged
    }
    return { observations: getLocalObservations(), ok: false };
  }
}

export async function getCloudArchiveCount(): Promise<{ count: number; ok: boolean }> {
  const res = await loadCloudVaultObservations(500);
  return { count: res.observations.length, ok: res.ok };
}

// ============================================================================
// 2. TRACKED ROUTES — WORKSPACE-SYNCED POOHTRAX TRIPS & ZURGULATE TARGETS
// ============================================================================
export async function loadCloudRoutes(): Promise<{ routes: Route[]; ok: boolean }> {
  try {
    const colRef = collection(db, ROUTES_COLLECTION);
    const q = query(colRef, where('workspaceID', '==', WORKSPACE_ID), limit(50));
    const snapshot = await getDocs(q);
    const routes: Route[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as Route & { workspaceID?: string };
      const { workspaceID: _omit, ...routeObj } = data;
      routes.push(routeObj as Route);
    });
    routes.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return { routes, ok: true };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.LIST, ROUTES_COLLECTION);
    } catch {
      // Logged
    }
    return { routes: [], ok: false };
  }
}

export async function saveCloudRoute(route: Route): Promise<boolean> {
  const sanitized = sanitizeRouteForCloud(route);
  const path = `${ROUTES_COLLECTION}/${sanitized.id}`;
  try {
    await setDoc(doc(db, ROUTES_COLLECTION, sanitized.id), sanitized);
    return true;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Logged
    }
    return false;
  }
}

export async function deleteCloudRoute(routeId: string): Promise<boolean> {
  const validId = sanitizeId(routeId);
  const path = `${ROUTES_COLLECTION}/${validId}`;
  try {
    await deleteDoc(doc(db, ROUTES_COLLECTION, validId));
    return true;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.DELETE, path);
    } catch {
      // Logged
    }
    return false;
  }
}

// ============================================================================
// 3. TELEMETRY SETTINGS — G-AGENT SHEET IDs, 3-API WATERFALL COUNTERS & SHIELD
// ============================================================================
export async function loadCloudTelemetrySettings(): Promise<{
  settings: TelemetrySettingsDoc | null;
  ok: boolean;
}> {
  const path = `${SETTINGS_COLLECTION}/${TELEMETRY_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, SETTINGS_COLLECTION, TELEMETRY_DOC_ID));
    if (!snap.exists()) {
      return { settings: null, ok: true };
    }
    return { settings: snap.data() as TelemetrySettingsDoc, ok: true };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.GET, path);
    } catch {
      // Logged
    }
    return { settings: null, ok: false };
  }
}

export async function saveCloudTelemetrySettings(settings: {
  apiFetches: number;
  isShieldEnabled: boolean;
  lockThreshold: number;
  serpapiFetches?: number;
  scrappaFetches?: number;
  ignavFetches?: number;
  lastMonthlyResetYm?: string;
  gAgentPoohtraxId?: string;
  gAgentGrottoId?: string;
  lastGAgentSyncAt?: string;
  lastArchiveAuditAt?: string;
}): Promise<boolean> {
  const payload: TelemetrySettingsDoc = stripUndefined({
    workspaceID: WORKSPACE_ID,
    apiFetches: Math.min(100000, Math.max(0, Math.round(Number(settings.apiFetches) || 0))),
    isShieldEnabled: Boolean(settings.isShieldEnabled),
    lockThreshold: Math.min(100000, Math.max(1, Math.round(Number(settings.lockThreshold) || 700))),
    serpapiFetches:
      settings.serpapiFetches !== undefined
        ? Math.min(100000, Math.max(0, Math.round(Number(settings.serpapiFetches) || 0)))
        : undefined,
    scrappaFetches:
      settings.scrappaFetches !== undefined
        ? Math.min(100000, Math.max(0, Math.round(Number(settings.scrappaFetches) || 0)))
        : undefined,
    ignavFetches:
      settings.ignavFetches !== undefined
        ? Math.min(100000, Math.max(0, Math.round(Number(settings.ignavFetches) || 0)))
        : undefined,
    lastMonthlyResetYm: settings.lastMonthlyResetYm
      ? String(settings.lastMonthlyResetYm).slice(0, 10)
      : undefined,
    gAgentPoohtraxId: settings.gAgentPoohtraxId
      ? String(settings.gAgentPoohtraxId).trim().slice(0, 256)
      : undefined,
    gAgentGrottoId: settings.gAgentGrottoId
      ? String(settings.gAgentGrottoId).trim().slice(0, 256)
      : undefined,
    lastGAgentSyncAt: settings.lastGAgentSyncAt
      ? String(settings.lastGAgentSyncAt).slice(0, 40)
      : undefined,
    lastArchiveAuditAt: settings.lastArchiveAuditAt
      ? String(settings.lastArchiveAuditAt).slice(0, 40)
      : undefined,
    updatedAt: new Date().toISOString(),
  });

  const path = `${SETTINGS_COLLECTION}/${TELEMETRY_DOC_ID}`;
  try {
    await setDoc(doc(db, SETTINGS_COLLECTION, TELEMETRY_DOC_ID), payload);
    return true;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Logged
    }
    return false;
  }
}

export function exportTrainingDataAsJSON(observations: MarketObservation[]): void {
  const exportPayload = {
    dataset: 'FARETASMIC! Flight Price Ground Truth Corpus',
    exportedAt: new Date().toISOString(),
    recordCount: observations.length,
    description:
      'Empirical airline market pulls (G-Agent + 3-API Waterfall: best fare, Top-5 offers, min/median/max stats, window breakdowns)',
    observations,
  };

  const dataStr =
    'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(exportPayload, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute('href', dataStr);
  downloadAnchor.setAttribute(
    'download',
    `faretasmic_training_dataset_${new Date().toISOString().split('T')[0]}.json`
  );
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}
