import { CabinClass, CurrencyType, DataProvider, OfferSummary, Route } from '../types';
import { MarketObservation } from '../services/marketVault';

export interface VaultFilterOptions {
  corridor?: string; // e.g. 'SFO->NRT' or 'all'
  origin?: string;
  dest?: string;
  depDate?: string;
  poohtraxId?: string;
  agentRouteId?: string;
  cabin?: CabinClass | 'all';
  currency?: CurrencyType | 'all';
  provider?: DataProvider | 'all';
  includeSandbox?: boolean; // default false (Live Only)
  dedupeCached?: boolean;   // default true (Proposal 3)
}

export interface TrendPoint {
  id: string;
  timestampMs: number;
  observedAtIso: string;
  shortDateLabel: string;
  fullTimestampLabel: string;
  daysToDeparture: number;
  xPct: number; // 0..100 normalized X coordinate
  minFare: number;
  medianFare: number;
  maxFare: number;
  nonstopMinFare: number | null;
  nonstopPremium: number | null;
  carrierCode: string;
  flightNumber: string;
  operatingCarrier: string;
  offerCount: number;
  mode: 'live' | 'fixture';
  provider: DataProvider;
  cached: boolean;
  flashDealGapDollars: number | null;
  flashDealGapPct: number | null;
  isThinBucket: boolean;
  observation: MarketObservation;
}

export interface BucketDepthAnalysis {
  observation: MarketObservation;
  topOffers: OfferSummary[];
  bestOffer: OfferSummary | null;
  secondOffer: OfferSummary | null;
  gapDollars: number | null;
  gapPct: number | null;
  isThinBucket: boolean;
  nonstopMinFare: number | null;
  nonstopPremiumDollars: number | null;
  nonstopPremiumPct: number | null;
}

export interface CarrierLeaderEntry {
  carrierCode: string;
  operatingCarrier: string;
  winCount: number;
  winPct: number;
  appearances: number;
  avgLowestFare: number;
  minFareSeen: number;
  nonstopRatePct: number;
}

export interface OracleAccuracyStats {
  sampleCount: number;
  mae: number;
  signedBias: number; // positive => Brunophesy predicts higher than observed; negative => lower
  biasLabel: string;
  within10PctRate: number;
  avgPredicted: number;
  avgObserved: number;
}

export interface CorridorSummary {
  key: string; // 'ORIGIN->DEST'
  label: string; // 'ORIGIN ➔ DEST'
  origin: string;
  dest: string;
  totalCount: number;
  liveCount: number;
  currencies: CurrencyType[];
  latestObservedAt: string;
}

export interface VaultSummaryKpis {
  sampleCount: number;
  liveCount: number;
  sandboxCount: number;
  lowestSeen: number | null;
  medianFare: number | null;
  avgNonstopPremium: number | null;
  totalOffersAnalyzed: number;
  currency: CurrencyType;
  typicalLowUsd: number | null;
  typicalHighUsd: number | null;
  latestPriceLevel: string | null;
}

export interface BrunophesyGrounding {
  isGrounded: boolean;
  liveSampleCount: number;
  neededForGrounding: number;
  blendWeight: number; // 0 when ungrounded, 0.40 -> 0.85 when grounded
  observedMin: number | null;
  observedMedian: number | null;
  observedMax: number | null;
  blendedLow: number;
  blendedMid: number;
  blendedHigh: number;
  empiricalSlope: number | null; // change from older half/first pull to latest pull
  empiricalTrendLabel: string | null;
  isThinBucket: boolean;
  flashDealGapDollars: number | null;
  flashDealGapPct: number | null;
  convictionBoost: number; // +8 when thin bucket detected
  mae: number | null;
  signedBias: number | null;
  biasLabel: string | null;
  latestObservedAt: string | null;
  nonstopPremiumDollars: number | null;
  typicalLowUsd?: number | null;
  typicalHighUsd?: number | null;
  priceLevel?: string | null;
  googleFlightInsight?: string | null;
}

export function getObservationTimestampMs(obs: MarketObservation): number {
  const raw = obs.observedAt || obs.createdAt;
  const ms = raw ? new Date(raw).getTime() : NaN;
  return Number.isFinite(ms) ? ms : 0;
}

export function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100;
}

export function extractAvailableCurrencies(observations: MarketObservation[]): CurrencyType[] {
  const set = new Set<CurrencyType>();
  for (const obs of observations) {
    set.add(obs.currency === 'CAD' ? 'CAD' : 'USD');
  }
  return Array.from(set).sort();
}

export function extractAvailableCorridors(observations: MarketObservation[]): CorridorSummary[] {
  const map = new Map<
    string,
    {
      origin: string;
      dest: string;
      totalCount: number;
      liveCount: number;
      currencies: Set<CurrencyType>;
      latestMs: number;
      latestIso: string;
    }
  >();

  for (const obs of observations) {
    const origin = (obs.origin || '').toUpperCase();
    const dest = (obs.dest || '').toUpperCase();
    if (!origin || !dest) continue;
    const key = `${origin}->${dest}`;
    const curr: CurrencyType = obs.currency === 'CAD' ? 'CAD' : 'USD';
    const ms = getObservationTimestampMs(obs);
    const iso = obs.observedAt || obs.createdAt || '';

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        origin,
        dest,
        totalCount: 1,
        liveCount: obs.mode === 'live' ? 1 : 0,
        currencies: new Set([curr]),
        latestMs: ms,
        latestIso: iso,
      });
    } else {
      existing.totalCount += 1;
      if (obs.mode === 'live') existing.liveCount += 1;
      existing.currencies.add(curr);
      if (ms > existing.latestMs) {
        existing.latestMs = ms;
        existing.latestIso = iso;
      }
    }
  }

  return Array.from(map.entries())
    .map(([key, v]) => ({
      key,
      label: `${v.origin} ➔ ${v.dest}`,
      origin: v.origin,
      dest: v.dest,
      totalCount: v.totalCount,
      liveCount: v.liveCount,
      currencies: Array.from(v.currencies).sort(),
      latestObservedAt: v.latestIso,
    }))
    .sort((a, b) => b.liveCount - a.liveCount || b.totalCount - a.totalCount || a.key.localeCompare(b.key));
}

/**
 * Filter observations with Proposal 2 (Currency separation), Live-Only default,
 * and Proposal 3 (Cached duplicate collapsing + exact timestamp sorting).
 */
export function filterVaultObservations(
  observations: MarketObservation[],
  options: VaultFilterOptions = {}
): MarketObservation[] {
  const {
    corridor,
    origin,
    dest,
    depDate,
    poohtraxId,
    agentRouteId,
    cabin = 'all',
    currency = 'all',
    provider = 'all',
    includeSandbox = false,
    dedupeCached = true,
  } = options;

  let filtered = observations.filter((obs) => {
    if (!includeSandbox && obs.mode !== 'live') return false;

    if (corridor && corridor !== 'all') {
      const [cOrig, cDest] = corridor.split('->');
      if (
        (obs.origin || '').toUpperCase() !== (cOrig || '').toUpperCase() ||
        (obs.dest || '').toUpperCase() !== (cDest || '').toUpperCase()
      ) {
        return false;
      }
    }

    if (poohtraxId && obs.poohtraxId) {
      if (obs.poohtraxId !== poohtraxId) return false;
    } else if (agentRouteId && obs.agentRouteId && obs.agentRouteId !== agentRouteId) {
      return false;
    }
    if (origin && (obs.origin || '').toUpperCase() !== origin.toUpperCase()) return false;
    if (dest && (obs.dest || '').toUpperCase() !== dest.toUpperCase()) return false;
    if (depDate && !poohtraxId && !agentRouteId && obs.depDate !== depDate) return false;
    if (cabin && cabin !== 'all' && obs.cabin !== cabin) return false;

    const obsProvider: DataProvider = obs.provider || 'ignav';
    if (provider && provider !== 'all' && obsProvider !== provider) return false;

    const obsCurr: CurrencyType = obs.currency === 'CAD' ? 'CAD' : 'USD';
    if (currency && currency !== 'all' && obsCurr !== currency) return false;

    return typeof obs.observedLowestFare === 'number' && obs.observedLowestFare > 0;
  });

  // Sort chronologically ascending by exact timestamp
  filtered.sort((a, b) => getObservationTimestampMs(a) - getObservationTimestampMs(b));

  // Proposal 3: Collapse cached repeat pulls of the exact same snapshot within 20 minutes
  if (dedupeCached && filtered.length > 1) {
    const deduped: MarketObservation[] = [];
    for (const obs of filtered) {
      if (obs.cached) {
        const obsMs = getObservationTimestampMs(obs);
        const duplicatePrior = deduped.find((prev) => {
          const sameTrip =
            prev.origin === obs.origin &&
            prev.dest === obs.dest &&
            prev.depDate === obs.depDate &&
            prev.cabin === obs.cabin &&
            prev.mode === obs.mode;
          if (!sameTrip) return false;
          const timeDeltaMs = Math.abs(obsMs - getObservationTimestampMs(prev));
          const sameQuote =
            (prev.ignavId && obs.ignavId && prev.ignavId === obs.ignavId) ||
            Math.abs(prev.observedLowestFare - obs.observedLowestFare) < 0.01;
          return sameQuote && timeDeltaMs <= 20 * 60 * 1000;
        });
        if (duplicatePrior) continue;
      }
      deduped.push(obs);
    }
    filtered = deduped;
  }

  return filtered;
}

export function analyzeOfferBucket(obs: MarketObservation): BucketDepthAnalysis {
  const rawOffers = Array.isArray(obs.topOffers) ? [...obs.topOffers] : [];
  rawOffers.sort((a, b) => Number(a.amount) - Number(b.amount));

  const bestOffer = rawOffers[0] || null;
  const secondOffer = rawOffers[1] || null;

  let gapDollars: number | null = null;
  let gapPct: number | null = null;
  let isThinBucket = false;

  if (bestOffer && secondOffer && bestOffer.amount > 0 && secondOffer.amount >= bestOffer.amount) {
    gapDollars = Math.round((secondOffer.amount - bestOffer.amount) * 100) / 100;
    gapPct = Math.round(((secondOffer.amount - bestOffer.amount) / secondOffer.amount) * 1000) / 10;
    isThinBucket = gapDollars >= 60 || gapPct >= 12;
  }

  const nonstopMinFare =
    obs.marketStats?.nonstopMinFare !== null && obs.marketStats?.nonstopMinFare !== undefined
      ? Number(obs.marketStats.nonstopMinFare)
      : obs.stops === 0
      ? obs.observedLowestFare
      : null;

  let nonstopPremiumDollars: number | null = null;
  let nonstopPremiumPct: number | null = null;
  const minFare = obs.marketStats?.minFare || obs.observedLowestFare;
  if (nonstopMinFare !== null && minFare > 0) {
    nonstopPremiumDollars = Math.max(0, Math.round((nonstopMinFare - minFare) * 100) / 100);
    nonstopPremiumPct = Math.round((nonstopPremiumDollars / minFare) * 1000) / 10;
  }

  return {
    observation: obs,
    topOffers: rawOffers.slice(0, 5),
    bestOffer,
    secondOffer,
    gapDollars,
    gapPct,
    isThinBucket,
    nonstopMinFare,
    nonstopPremiumDollars,
    nonstopPremiumPct,
  };
}

/**
 * Module 1: Build exact-timestamp or D-Day trendline series.
 */
export function computeTrendSeries(
  observations: MarketObservation[],
  xAxisMode: 'date' | 'dday' = 'date'
): TrendPoint[] {
  if (observations.length === 0) return [];

  const ordered =
    xAxisMode === 'dday'
      ? [...observations].sort(
          (a, b) =>
            (b.daysToDeparture ?? 0) - (a.daysToDeparture ?? 0) ||
            getObservationTimestampMs(a) - getObservationTimestampMs(b)
        )
      : [...observations].sort(
          (a, b) => getObservationTimestampMs(a) - getObservationTimestampMs(b)
        );

  const timestamps = ordered.map(getObservationTimestampMs);
  const minTs = Math.min(...timestamps);
  const maxTs = Math.max(...timestamps);
  const tsSpan = maxTs - minTs;

  const ddays = ordered.map((o) => Math.max(0, Number(o.daysToDeparture ?? 0)));
  const maxDday = Math.max(...ddays);
  const minDday = Math.min(...ddays);
  const ddaySpan = maxDday - minDday;

  return ordered.map((obs, idx) => {
    const ts = getObservationTimestampMs(obs);
    const d = new Date(ts || Date.now());
    const minFare = Number(obs.marketStats?.minFare || obs.observedLowestFare);
    const medianFare = Number(obs.marketStats?.medianFare || obs.observedLowestFare);
    const maxFare = Number(obs.marketStats?.maxFare || Math.max(minFare, medianFare));
    const nonstopMinFare =
      obs.marketStats?.nonstopMinFare !== null && obs.marketStats?.nonstopMinFare !== undefined
        ? Number(obs.marketStats.nonstopMinFare)
        : obs.stops === 0
        ? minFare
        : null;
    const nonstopPremium =
      nonstopMinFare !== null ? Math.max(0, Math.round((nonstopMinFare - minFare) * 100) / 100) : null;

    const bucket = analyzeOfferBucket(obs);

    let xPct = 50;
    if (ordered.length > 1) {
      if (xAxisMode === 'date') {
        xPct = tsSpan > 0 ? ((ts - minTs) / tsSpan) * 100 : (idx / (ordered.length - 1)) * 100;
      } else {
        const dday = Math.max(0, Number(obs.daysToDeparture ?? 0));
        // Higher D-Day on left (earlier booking), lower D-Day on right (closer to departure)
        xPct =
          ddaySpan > 0
            ? ((maxDday - dday) / ddaySpan) * 100
            : (idx / (ordered.length - 1)) * 100;
      }
    }

    const shortDateLabel = d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });

    const fullTimestampLabel = d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    return {
      id: obs.id || `pt_${idx}`,
      timestampMs: ts,
      observedAtIso: obs.observedAt || obs.createdAt || '',
      shortDateLabel,
      fullTimestampLabel,
      daysToDeparture: Math.max(0, Number(obs.daysToDeparture ?? 0)),
      xPct: Math.max(0, Math.min(100, xPct)),
      minFare,
      medianFare,
      maxFare,
      nonstopMinFare,
      nonstopPremium,
      carrierCode: obs.carrierCode || 'XX',
      flightNumber: obs.flightNumber || '',
      operatingCarrier: obs.operatingCarrier || obs.carrierCode || 'Carrier',
      offerCount: Number(obs.marketStats?.offerCount || obs.topOffers?.length || 1),
      mode: obs.mode === 'live' ? 'live' : 'fixture',
      provider: obs.provider || 'ignav',
      cached: Boolean(obs.cached),
      flashDealGapDollars: bucket.gapDollars,
      flashDealGapPct: bucket.gapPct,
      isThinBucket: bucket.isThinBucket,
      observation: obs,
    };
  });
}

/**
 * Module 2: Latest Fare Bucket Depth analysis.
 */
export function computeBucketDepth(observations: MarketObservation[]): BucketDepthAnalysis | null {
  if (observations.length === 0) return null;
  const sortedDesc = [...observations].sort(
    (a, b) => getObservationTimestampMs(b) - getObservationTimestampMs(a)
  );
  return analyzeOfferBucket(sortedDesc[0]);
}

/**
 * Module 3: Carrier Dominance Leaderboard.
 */
export function computeCarrierLeaderboard(observations: MarketObservation[]): CarrierLeaderEntry[] {
  if (observations.length === 0) return [];

  const stats = new Map<
    string,
    {
      carrierCode: string;
      operatingCarrier: string;
      winCount: number;
      appearances: number;
      fareSum: number;
      minFareSeen: number;
      nonstopAppearances: number;
    }
  >();

  for (const obs of observations) {
    const winCode = (obs.carrierCode || 'XX').toUpperCase();
    const seenInThisPull = new Set<string>();

    const offers: OfferSummary[] =
      Array.isArray(obs.topOffers) && obs.topOffers.length > 0
        ? obs.topOffers
        : [
            {
              rank: 1,
              ignavId: obs.ignavId || obs.id,
              amount: obs.observedLowestFare,
              currency: obs.currency,
              carrierCode: winCode,
              flightNumber: obs.flightNumber,
              operatingCarrier: obs.operatingCarrier,
              stops: obs.stops,
              durationMinutes: obs.durationMinutes,
              departureTimeLocal: obs.departureTimeLocal,
              hasMixedCarriers: false,
            },
          ];

    // Record best offer per carrier per pull
    const bestPerCarrierInPull = new Map<string, OfferSummary>();
    for (const offer of offers) {
      const code = (offer.carrierCode || 'XX').toUpperCase();
      const prev = bestPerCarrierInPull.get(code);
      if (!prev || offer.amount < prev.amount) {
        bestPerCarrierInPull.set(code, offer);
      }
    }

    bestPerCarrierInPull.forEach((offer, code) => {
      seenInThisPull.add(code);
      const existing = stats.get(code);
      const isWinner = code === winCode;
      if (!existing) {
        stats.set(code, {
          carrierCode: code,
          operatingCarrier: offer.operatingCarrier || code,
          winCount: isWinner ? 1 : 0,
          appearances: 1,
          fareSum: offer.amount,
          minFareSeen: offer.amount,
          nonstopAppearances: offer.stops === 0 ? 1 : 0,
        });
      } else {
        if (isWinner) existing.winCount += 1;
        existing.appearances += 1;
        existing.fareSum += offer.amount;
        existing.minFareSeen = Math.min(existing.minFareSeen, offer.amount);
        if (offer.stops === 0) existing.nonstopAppearances += 1;
        if (
          offer.operatingCarrier &&
          offer.operatingCarrier.length > existing.operatingCarrier.length
        ) {
          existing.operatingCarrier = offer.operatingCarrier;
        }
      }
    });

    // Guarantee winner counted even if topOffers omitted them
    if (!seenInThisPull.has(winCode)) {
      const existing = stats.get(winCode);
      if (!existing) {
        stats.set(winCode, {
          carrierCode: winCode,
          operatingCarrier: obs.operatingCarrier || winCode,
          winCount: 1,
          appearances: 1,
          fareSum: obs.observedLowestFare,
          minFareSeen: obs.observedLowestFare,
          nonstopAppearances: obs.stops === 0 ? 1 : 0,
        });
      } else {
        existing.winCount += 1;
        existing.appearances += 1;
        existing.fareSum += obs.observedLowestFare;
        existing.minFareSeen = Math.min(existing.minFareSeen, obs.observedLowestFare);
        if (obs.stops === 0) existing.nonstopAppearances += 1;
      }
    }
  }

  const totalPulls = observations.length;

  return Array.from(stats.values())
    .map((entry) => ({
      carrierCode: entry.carrierCode,
      operatingCarrier: entry.operatingCarrier,
      winCount: entry.winCount,
      winPct: Math.round((entry.winCount / totalPulls) * 100),
      appearances: entry.appearances,
      avgLowestFare: Math.round((entry.fareSum / entry.appearances) * 100) / 100,
      minFareSeen: Math.round(entry.minFareSeen * 100) / 100,
      nonstopRatePct: Math.round((entry.nonstopAppearances / entry.appearances) * 100),
    }))
    .sort((a, b) => b.winCount - a.winCount || a.avgLowestFare - b.avgLowestFare);
}

/**
 * Module 4: Brunophesy Accuracy Scorecard (MAE + Signed Directional Bias).
 */
export function computeOracleAccuracy(observations: MarketObservation[]): OracleAccuracyStats | null {
  const valid = observations.filter(
    (o) =>
      typeof o.enginePredictedFare === 'number' &&
      o.enginePredictedFare > 0 &&
      typeof o.observedLowestFare === 'number' &&
      o.observedLowestFare > 0
  );
  if (valid.length === 0) return null;

  let absErrSum = 0;
  let signedSum = 0; // predicted - observed (+ means oracle runs high, - means oracle runs low)
  let within10Count = 0;
  let predSum = 0;
  let obsSum = 0;

  for (const o of valid) {
    const diff = o.enginePredictedFare - o.observedLowestFare;
    const absDiff = Math.abs(diff);
    absErrSum += absDiff;
    signedSum += diff;
    predSum += o.enginePredictedFare;
    obsSum += o.observedLowestFare;
    if (absDiff / o.observedLowestFare <= 0.1) {
      within10Count += 1;
    }
  }

  const n = valid.length;
  const mae = Math.round(absErrSum / n);
  const signedBias = Math.round(signedSum / n);
  const within10PctRate = Math.round((within10Count / n) * 100);

  let biasLabel = 'Calibrated (Neutral)';
  if (signedBias >= 15) {
    biasLabel = `Runs +$${signedBias} high`;
  } else if (signedBias <= -15) {
    biasLabel = `Runs -$${Math.abs(signedBias)} low`;
  } else {
    biasLabel = `Well-calibrated (${signedBias >= 0 ? '+' : '-'}$${Math.abs(signedBias)})`;
  }

  return {
    sampleCount: n,
    mae,
    signedBias,
    biasLabel,
    within10PctRate,
    avgPredicted: Math.round(predSum / n),
    avgObserved: Math.round(obsSum / n),
  };
}

/**
 * High-level KPIs for Scrooge Grotto Dashboard header cards.
 */
export function computeVaultSummaryKpis(
  observations: MarketObservation[],
  fallbackCurrency: CurrencyType = 'USD'
): VaultSummaryKpis {
  if (observations.length === 0) {
    return {
      sampleCount: 0,
      liveCount: 0,
      sandboxCount: 0,
      lowestSeen: null,
      medianFare: null,
      avgNonstopPremium: null,
      totalOffersAnalyzed: 0,
      currency: fallbackCurrency,
      typicalLowUsd: null,
      typicalHighUsd: null,
      latestPriceLevel: null,
    };
  }

  const minFares = observations.map((o) => Number(o.marketStats?.minFare || o.observedLowestFare));
  const lowestSeen = Math.round(Math.min(...minFares) * 100) / 100;
  const medianFare = Math.round(computeMedian(minFares) * 100) / 100;

  const premiums: number[] = [];
  let totalOffers = 0;
  let liveCount = 0;
  let sandboxCount = 0;

  for (const o of observations) {
    if (o.mode === 'live') liveCount += 1;
    else sandboxCount += 1;

    totalOffers += Number(o.marketStats?.offerCount || o.topOffers?.length || 1);

    const minF = Number(o.marketStats?.minFare || o.observedLowestFare);
    const ns = o.marketStats?.nonstopMinFare;
    if (ns !== null && ns !== undefined && Number(ns) >= minF) {
      premiums.push(Number(ns) - minF);
    }
  }

  const avgNonstopPremium =
    premiums.length > 0
      ? Math.round((premiums.reduce((a, b) => a + b, 0) / premiums.length) * 100) / 100
      : null;

  const firstCurr: CurrencyType = observations[0]?.currency === 'CAD' ? 'CAD' : 'USD';
  const sortedNewest = [...observations].sort(
    (a, b) => getObservationTimestampMs(b) - getObservationTimestampMs(a)
  );
  const withTypical = sortedNewest.find(
    (o) => typeof o.typicalLowUsd === 'number' && typeof o.typicalHighUsd === 'number'
  );
  const withLevel = sortedNewest.find((o) => Boolean(o.priceLevel));

  return {
    sampleCount: observations.length,
    liveCount,
    sandboxCount,
    lowestSeen,
    medianFare,
    avgNonstopPremium,
    totalOffersAnalyzed: totalOffers,
    currency: firstCurr,
    typicalLowUsd: withTypical?.typicalLowUsd ?? null,
    typicalHighUsd: withTypical?.typicalHighUsd ?? null,
    latestPriceLevel: withLevel?.priceLevel ?? null,
  };
}

/**
 * Part 3: Live-Only Progressive Brunophesy Grounding.
 * Strictly filters mode === 'live' (never lets sandbox/fixture polls skew Oracle buy signals).
 * 0–2 live pulls: pure AeroFlux model.
 * 3+ live pulls: progressively blends cLow / cMid / cHigh (40% -> 85% weight), replaces synthetic
 * 3-day slope with real observed drift, and boosts buy conviction +8% on thin-bucket flash deals.
 */
export function computeBrunophesyGrounding(
  route: Route,
  activeCabin: CabinClass,
  allObservations: MarketObservation[] | undefined,
  modelBounds: { cLow: number; cMid: number; cHigh: number }
): BrunophesyGrounding {
  const liveTripObs = filterVaultObservations(allObservations || [], {
    origin: route.origin,
    dest: route.dest,
    depDate: route.poohtraxId || route.agentRouteId ? undefined : route.depDate || undefined,
    poohtraxId: route.poohtraxId || undefined,
    agentRouteId: route.agentRouteId || undefined,
    cabin: activeCabin,
    currency: route.currency,
    includeSandbox: false, // STRICTLY LIVE ONLY
    dedupeCached: true,
  });

  const liveSampleCount = liveTripObs.length;
  const accuracy = computeOracleAccuracy(liveTripObs);
  const bucket = computeBucketDepth(liveTripObs);

  const latestObs = liveSampleCount > 0 ? liveTripObs[liveSampleCount - 1] : null;
  const typicalLowUsd = latestObs?.typicalLowUsd ?? null;
  const typicalHighUsd = latestObs?.typicalHighUsd ?? null;
  const priceLevel = latestObs?.priceLevel ?? null;
  const googleFlightInsight = latestObs?.googleFlightInsight ?? null;

  const ungrounded: BrunophesyGrounding = {
    isGrounded: false,
    liveSampleCount,
    neededForGrounding: Math.max(0, 3 - liveSampleCount),
    blendWeight: 0,
    observedMin:
      liveSampleCount > 0
        ? Math.round(Math.min(...liveTripObs.map((o) => o.observedLowestFare)))
        : null,
    observedMedian:
      liveSampleCount > 0
        ? Math.round(computeMedian(liveTripObs.map((o) => o.observedLowestFare)))
        : null,
    observedMax:
      liveSampleCount > 0
        ? Math.round(Math.max(...liveTripObs.map((o) => o.observedLowestFare)))
        : null,
    blendedLow: modelBounds.cLow,
    blendedMid: modelBounds.cMid,
    blendedHigh: modelBounds.cHigh,
    empiricalSlope: null,
    empiricalTrendLabel: null,
    isThinBucket: Boolean(bucket?.isThinBucket),
    flashDealGapDollars: bucket?.gapDollars ?? null,
    flashDealGapPct: bucket?.gapPct ?? null,
    convictionBoost: 0,
    mae: accuracy?.mae ?? null,
    signedBias: accuracy?.signedBias ?? null,
    biasLabel: accuracy?.biasLabel ?? null,
    latestObservedAt: latestObs?.observedAt ?? null,
    nonstopPremiumDollars: bucket?.nonstopPremiumDollars ?? null,
    typicalLowUsd,
    typicalHighUsd,
    priceLevel,
    googleFlightInsight,
  };

  if (liveSampleCount < 3) {
    return ungrounded;
  }

  // Progressive blend weight: 40% at N=3, scaling by +9% per pull up to 85% at N>=8
  const blendWeight = Math.min(0.85, Math.round((0.4 + (liveSampleCount - 3) * 0.09) * 100) / 100);
  const modelWeight = 1 - blendWeight;

  const fares = liveTripObs.map((o) => o.observedLowestFare);
  const obsMin = Math.min(...fares);
  const obsMedian = computeMedian(fares);
  const obsMax = Math.max(...fares);

  // Guard observed floor/ceiling with modest padding (respecting Google Flights typical range if available)
  const empLow =
    typicalLowUsd && typicalLowUsd > 0
      ? Math.round(Math.min(obsMin * 0.96, typicalLowUsd))
      : Math.floor(obsMin * 0.96);
  const empMid = Math.round(obsMedian);
  const empHigh =
    typicalHighUsd && typicalHighUsd > empMid
      ? Math.round(Math.max(obsMax * 1.06, typicalHighUsd))
      : Math.ceil(Math.max(obsMax * 1.06, empMid + 20));

  const blendedLow = Math.round(modelBounds.cLow * modelWeight + empLow * blendWeight);
  const blendedMid = Math.round(modelBounds.cMid * modelWeight + empMid * blendWeight);
  const blendedHigh = Math.max(
    blendedMid + 10,
    Math.round(modelBounds.cHigh * modelWeight + empHigh * blendWeight)
  );

  const recentWindow = liveTripObs.slice(-5);
  const firstRecent = recentWindow[0].observedLowestFare;
  const latestRecent = recentWindow[recentWindow.length - 1].observedLowestFare;
  const empiricalSlope = Math.round(latestRecent - firstRecent);

  let empiricalTrendLabel = `⚖️ Vault Stable (${liveSampleCount} live pulls)`;
  if (empiricalSlope <= -10) {
    empiricalTrendLabel = `📉 Vault Dropping (-$${Math.abs(empiricalSlope)} across ${recentWindow.length} pulls)`;
  } else if (empiricalSlope >= 10) {
    empiricalTrendLabel = `📈 Vault Climbing (+$${empiricalSlope} across ${recentWindow.length} pulls)`;
  }

  const isThinBucket = Boolean(bucket?.isThinBucket);
  const convictionBoost = isThinBucket ? 8 : 0;

  return {
    isGrounded: true,
    liveSampleCount,
    neededForGrounding: 0,
    blendWeight,
    observedMin: Math.round(obsMin),
    observedMedian: Math.round(obsMedian),
    observedMax: Math.round(obsMax),
    blendedLow,
    blendedMid,
    blendedHigh,
    empiricalSlope,
    empiricalTrendLabel,
    isThinBucket,
    flashDealGapDollars: bucket?.gapDollars ?? null,
    flashDealGapPct: bucket?.gapPct ?? null,
    convictionBoost,
    mae: accuracy?.mae ?? null,
    signedBias: accuracy?.signedBias ?? null,
    biasLabel: accuracy?.biasLabel ?? null,
    latestObservedAt: latestObs?.observedAt ?? null,
    nonstopPremiumDollars: bucket?.nonstopPremiumDollars ?? null,
    typicalLowUsd,
    typicalHighUsd,
    priceLevel,
    googleFlightInsight,
  };
}
