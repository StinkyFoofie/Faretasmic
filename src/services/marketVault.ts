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
  OWNER_EMAIL,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  CabinClass,
  CurrencyType,
  MarketStats,
  OfferSummary,
  Route,
  StopFilter,
} from '../types';

export interface MarketObservation {
  id: string;
  ownerEmail: string;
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
}

export interface TelemetrySettingsDoc {
  ownerEmail: string;
  apiFetches: number;
  isShieldEnabled: boolean;
  lockThreshold: number;
  updatedAt: string;
}

export interface SaveObservationResult {
  record: MarketObservation;
  syncedToCloud: boolean;
  reason?: 'auth_required' | 'write_failed';
  errorMessage?: string;
}

const OBSERVATIONS_COLLECTION = 'scrooge_grotto';
const ROUTES_COLLECTION = 'poohtrax';
const SETTINGS_COLLECTION = 'tronminal';
const TELEMETRY_DOC_ID = 'telemetry';
const LOCAL_OBS_KEY = 'faretasmic_saved_observations';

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

function sanitizeTopOffers(offers?: OfferSummary[]): OfferSummary[] | undefined {
  if (!Array.isArray(offers)) return undefined;
  return offers.slice(0, 5).map((o, idx) =>
    stripUndefined({
      rank: Number(o.rank) || idx + 1,
      ignavId: String(o.ignavId || `offer_${idx}`).slice(0, 128),
      amount: Number(o.amount) || 0,
      currency: o.currency === 'CAD' ? 'CAD' : 'USD',
      carrierCode: String(o.carrierCode || 'XX').slice(0, 6),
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
    })
  );
}

function sanitizeRouteForCloud(route: Route): Record<string, any> {
  const validId = sanitizeId(route.id);
  const nowIso = new Date().toISOString();
  const payload: Record<string, any> = {
    id: validId,
    ownerEmail: OWNER_EMAIL,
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
    isTargetHitCelebrated: route.isTargetHitCelebrated,
    notes: route.notes ? String(route.notes).slice(0, 500) : undefined,
    archetypeLabel: route.archetypeLabel ? String(route.archetypeLabel).slice(0, 120) : undefined,
    updatedAt: nowIso,
  };

  return stripUndefined(payload);
}

// ============================================================================
// 1. SCROOGE GROTTO — IMMUTABLE MARKET OBSERVATIONS (BEST + TOP 5 + STATS)
// ============================================================================
export async function saveMarketObservation(
  observation: Omit<MarketObservation, 'id' | 'createdAt' | 'ownerEmail'>
): Promise<SaveObservationResult> {
  const now = new Date();
  const id = sanitizeId(
    `obs_${observation.origin.toLowerCase()}_${observation.dest.toLowerCase()}_${observation.depDate.replace(/-/g, '')}_${now.getTime()}`
  );

  const fullRecord: MarketObservation = stripUndefined({
    ...observation,
    id,
    ownerEmail: OWNER_EMAIL,
    routeId: observation.routeId ? sanitizeId(observation.routeId) : undefined,
    origin: String(observation.origin).toUpperCase().slice(0, 3),
    dest: String(observation.dest).toUpperCase().slice(0, 3),
    depDate: String(observation.depDate).slice(0, 10),
    retDate: observation.retDate ? String(observation.retDate).slice(0, 10) : undefined,
    carrierCode: String(observation.carrierCode || 'XX').slice(0, 6),
    flightNumber: String(observation.flightNumber || '0').slice(0, 20),
    operatingCarrier: String(observation.operatingCarrier || 'Commercial Airline').slice(0, 80),
    departureTimeLocal: String(observation.departureTimeLocal || '').slice(0, 40),
    ignavId: String(observation.ignavId || id).slice(0, 128),
    observedAt: String(observation.observedAt || now.toISOString()).slice(0, 40),
    createdAt: now.toISOString(),
    topOffers: sanitizeTopOffers(observation.topOffers) || [],
    marketStats: sanitizeMarketStats(observation.marketStats) || {
      offerCount: 1,
      minFare: observation.observedLowestFare,
      medianFare: observation.observedLowestFare,
      maxFare: observation.observedLowestFare,
      nonstopMinFare: observation.stops === 0 ? observation.observedLowestFare : null,
      carriersObserved: [observation.carrierCode],
    },
  });

  // Always maintain local cache backup immediately
  try {
    const existing = getLocalObservations();
    const updated = [fullRecord, ...existing.filter((o) => o.id !== id)].slice(0, 200);
    localStorage.setItem(LOCAL_OBS_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('[MarketVault] Local storage save error:', e);
  }

  // Write directly to Firestore (always-active zero-login workspace)
  try {
    const docRef = doc(db, OBSERVATIONS_COLLECTION, id);
    await setDoc(docRef, fullRecord);
    return {
      record: fullRecord,
      syncedToCloud: true,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.warn('[MarketVault] Firestore observation write failed:', errorMessage);
    try {
      handleFirestoreError(error, OperationType.CREATE, `${OBSERVATIONS_COLLECTION}/${id}`);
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

export function getLocalObservations(): MarketObservation[] {
  try {
    const raw = localStorage.getItem(LOCAL_OBS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function getCloudMarketObservations(limitCount = 100): Promise<MarketObservation[]> {
  try {
    const colRef = collection(db, OBSERVATIONS_COLLECTION);
    // Filter explicitly by ownerEmail to match Firestore Security Rules without requiring composite index
    const q = query(colRef, where('ownerEmail', '==', OWNER_EMAIL), limit(limitCount));
    const snapshot = await getDocs(q);
    const records: MarketObservation[] = [];
    snapshot.forEach((docSnap) => {
      records.push(docSnap.data() as MarketObservation);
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
    const q = query(colRef, where('ownerEmail', '==', OWNER_EMAIL), limit(limitCount));
    const snapshot = await getDocs(q);
    const records: MarketObservation[] = [];
    snapshot.forEach((docSnap) => {
      records.push(docSnap.data() as MarketObservation);
    });
    records.sort((a, b) => (b.observedAt || b.createdAt || '').localeCompare(a.observedAt || a.createdAt || ''));
    try {
      if (records.length > 0) {
        localStorage.setItem(LOCAL_OBS_KEY, JSON.stringify(records.slice(0, 200)));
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
// 2. TRACKED ROUTES — OWNER-SYNCED POOHTRAX TRIPS & ZURGULATE TARGETS
// ============================================================================
export async function loadCloudRoutes(): Promise<{ routes: Route[]; ok: boolean }> {
  try {
    const colRef = collection(db, ROUTES_COLLECTION);
    const q = query(colRef, where('ownerEmail', '==', OWNER_EMAIL), limit(50));
    const snapshot = await getDocs(q);
    const routes: Route[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as Route & { ownerEmail?: string };
      const { ownerEmail: _omit, ...routeObj } = data;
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
// 3. TELEMETRY SETTINGS — ALWAYS-ACTIVE API TOKEN COUNTER & FETCH SHIELD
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
}): Promise<boolean> {

  const payload: TelemetrySettingsDoc = {
    ownerEmail: OWNER_EMAIL,
    apiFetches: Math.min(100000, Math.max(0, Math.round(Number(settings.apiFetches) || 0))),
    isShieldEnabled: Boolean(settings.isShieldEnabled),
    lockThreshold: Math.min(100000, Math.max(1, Math.round(Number(settings.lockThreshold) || 950))),
    updatedAt: new Date().toISOString(),
  };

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

/**
 * 1-Click JSON Training Dataset Exporter
 * Bundles all historical ground truth observations (including Top-5 offers & market stats)
 * into a structured JSON file for trending analysis & calibration.
 */
export function exportTrainingDataAsJSON(observations: MarketObservation[]): void {
  const exportPayload = {
    dataset: 'FARETASMIC! Flight Price Ground Truth Corpus',
    exportedAt: new Date().toISOString(),
    recordCount: observations.length,
    description:
      'Empirical airline market pulls (best fare, Top-5 offers, min/median/max stats) paired with AeroFlux predictions',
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
