import {
  BagPricingConfig,
  CabinClass,
  CurrencyType,
  DataProvider,
  FareTier,
  FareTierFilter,
  OfferSummary,
  Route,
  WindowDateCandidate,
} from '../types';
import { MarketObservation } from '../services/marketVault';
import {
  computeEffectiveBagPrice,
  ComputedBagPrice,
  matchesFareTierFilter,
  normalizeFareTier,
} from './bagPricing';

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

export interface RepeatTripSummary {
  key: string;
  poohtraxId: string | null;
  tripName: string;
  travelWindow: string;
  status: 'active' | 'scrooged';
  pullCount: number;
  lowestFare: number;
  medianFare: number;
  bestCarrier: string;
  latestObservedAt: string;
  latestMs: number;
  currency: CurrencyType;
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
 * Module 2 (McDatalytics): Repeat Trips (POOH-by-POOH) Breakdown across a corridor.
 * Groups all active + archived ("Scrooged") POOH trips so repeat trips on the same route
 * stack side-by-side for instant historical comparison.
 */
export function computeRepeatTripBreakdown(
  observations: MarketObservation[]
): RepeatTripSummary[] {
  if (observations.length === 0) return [];

  const groups = new Map<string, MarketObservation[]>();
  for (const obs of observations) {
    const key =
      obs.poohtraxId ||
      obs.agentRouteId ||
      obs.routeId ||
      `${(obs.origin || '').toUpperCase()}->${(obs.dest || '').toUpperCase()}_${obs.depDate || 'flex'}`;
    const list = groups.get(key);
    if (list) list.push(obs);
    else groups.set(key, [obs]);
  }

  const summaries: RepeatTripSummary[] = [];
  groups.forEach((list, key) => {
    const sortedNewest = [...list].sort(
      (a, b) => getObservationTimestampMs(b) - getObservationTimestampMs(a)
    );
    const latest = sortedNewest[0];
    const fares = list.map((o) => Number(o.marketStats?.minFare || o.observedLowestFare));
    const lowestFare = Math.round(Math.min(...fares) * 100) / 100;
    const medianFare = Math.round(computeMedian(fares) * 100) / 100;

    // Find observation that achieved the lowest fare for best carrier attribution
    const bestObs =
      list.reduce((best, cur) => {
        const curF = Number(cur.marketStats?.minFare || cur.observedLowestFare);
        const bestF = Number(best.marketStats?.minFare || best.observedLowestFare);
        return curF < bestF ? cur : best;
      }, list[0]) || latest;

    const withName = sortedNewest.find((o) => Boolean(o.tripName && o.tripName.trim()));
    const withWindow = sortedNewest.find((o) => Boolean(o.travelWindow && o.travelWindow.trim()));
    const hasActiveSheetPull = list.some((o) => o.sourceSheet === 'poohtrax');
    const hasArchivedPull = list.some(
      (o) => Boolean(o.archivedAt) || o.sourceSheet === 'scrooge_grotto'
    );
    const status: 'active' | 'scrooged' =
      hasArchivedPull && !hasActiveSheetPull ? 'scrooged' : 'active';

    const fallbackWindow = latest.retDate
      ? `${latest.depDate} – ${latest.retDate}`
      : latest.depDate || 'Flexible';

    const bestCarrier = [bestObs.carrierCode, bestObs.flightNumber]
      .filter(Boolean)
      .join(' ')
      .trim() || bestObs.carrierCode || '—';

    summaries.push({
      key,
      poohtraxId: sortedNewest.find((o) => Boolean(o.poohtraxId))?.poohtraxId || null,
      tripName: withName?.tripName?.trim() || `${latest.origin} ➔ ${latest.dest}`,
      travelWindow: withWindow?.travelWindow?.trim() || fallbackWindow,
      status,
      pullCount: list.length,
      lowestFare,
      medianFare,
      bestCarrier,
      latestObservedAt: latest.observedAt || latest.createdAt || '',
      latestMs: getObservationTimestampMs(latest),
      currency: latest.currency === 'CAD' ? 'CAD' : 'USD',
    });
  });

  return summaries.sort((a, b) => b.latestMs - a.latestMs);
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

  let empiricalTrendLabel = `⚖️ Vault Stable (${liveSampleCount} live ${liveSampleCount === 1 ? 'Hunny' : 'Hunnys'})`;
  if (empiricalSlope <= -10) {
    empiricalTrendLabel = `📉 Vault Dropping (-$${Math.abs(empiricalSlope)} across ${recentWindow.length} ${recentWindow.length === 1 ? 'Hunny' : 'Hunnys'})`;
  } else if (empiricalSlope >= 10) {
    empiricalTrendLabel = `📈 Vault Climbing (+$${empiricalSlope} across ${recentWindow.length} ${recentWindow.length === 1 ? 'Hunny' : 'Hunnys'})`;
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

// ============================================================================
// TIKIALITY: MULTI-FLIGHT WINDOW SERIES + PAST-HUNNY HISTORICAL ENVELOPE
// ============================================================================

export interface FlightDatePoint {
  dayIndex: number;
  depDate: string;
  price: number | null;
  candidate: WindowDateCandidate | null;
  pricing: ComputedBagPrice | null;
  matchedTierFilter: boolean;
  /** Lowest effective fare seen for this flight on this date in PRIOR Hunnys (strictly matching tier) */
  histLow: number | null;
  /** Highest effective fare seen for this flight on this date in PRIOR Hunnys (strictly matching tier) */
  histHigh: number | null;
  /** Number of prior Hunnys that logged a matching-tier quote for this flight & date */
  histCount: number;
}

export interface MultiFlightSeries {
  flightKey: string; // e.g. "UA 2462"
  carrierCode: string;
  operatingCarrierCode: string;
  flightNumber: string;
  sameCarrierIndex: number; // 0 for first flight of carrier, 1 for second, etc.
  minPrice: number;
  avgPrice: number;
  points: FlightDatePoint[];
  hasPastHistory: boolean;
}

export interface MultiFlightWindowData {
  dates: string[];
  flights: MultiFlightSeries[];
  priorHunnyCount: number;
  priorHunnyRangeLabel: string | null;
  bestPoint: {
    dayIndex: number;
    depDate: string;
    flightKey: string;
    carrierCode: string;
    flightNumber: string;
    price: number;
    appliedPerkName?: string;
  } | null;
}

function makeFlightKey(carrierCode: string, flightNumber: string): string {
  const c = String(carrierCode || 'XX').trim().toUpperCase();
  const f = String(flightNumber || '').trim().toUpperCase();
  return f ? `${c} ${f}` : c;
}

function pickBestCandidateForFlight(
  candidates: WindowDateCandidate[],
  flightKey: string,
  config: BagPricingConfig,
  currency: CurrencyType,
  fallbackFx: number,
  allowUnmatchedFallback: boolean
): { candidate: WindowDateCandidate; pricing: ComputedBagPrice; matchedTierFilter: boolean } | null {
  const flightCands = candidates.filter(
    (c) => makeFlightKey(c.carrierCode, c.flightNumber) === flightKey
  );
  if (flightCands.length === 0) return null;

  const tierFilter: FareTierFilter = config.fareTierFilter || 'all';
  const matched =
    tierFilter === 'all'
      ? flightCands
      : flightCands.filter((c) =>
          matchesFareTierFilter(normalizeFareTier(c.fareTier, c.fareClass), tierFilter)
        );

  const matchedTierFilter = matched.length > 0;
  if (!matchedTierFilter && !allowUnmatchedFallback) return null;

  const pool = matchedTierFilter ? matched : flightCands;
  let best: { candidate: WindowDateCandidate; pricing: ComputedBagPrice } | null = null;
  for (const cand of pool) {
    const pricing = computeEffectiveBagPrice(cand, config, currency, fallbackFx);
    if (!best || pricing.totalPrice < best.pricing.totalPrice) {
      best = { candidate: cand, pricing };
    }
  }
  return best ? { ...best, matchedTierFilter } : null;
}

export function buildMultiFlightWindowSeries(
  latestObs: MarketObservation,
  priorObsList: MarketObservation[],
  bagPricingConfig: BagPricingConfig,
  currency: CurrencyType,
  maxFlights = 5,
  priceMultiplier = 1
): MultiFlightWindowData | null {
  if (!latestObs.windowDateMatrix || latestObs.windowDateMatrix.length < 2) {
    return null;
  }

  const sortedMatrix = [...latestObs.windowDateMatrix].sort((a, b) =>
    a.depDate.localeCompare(b.depDate)
  );
  const dates = sortedMatrix.map((e) => e.depDate);
  const fallbackFx = latestObs.fxToUsd && latestObs.fxToUsd > 0 ? latestObs.fxToUsd : 0.7;

  // Discover all distinct flights present in the latest Hunny
  const flightMeta = new Map<
    string,
    { carrierCode: string; operatingCarrierCode: string; flightNumber: string }
  >();
  for (const entry of sortedMatrix) {
    const cands: WindowDateCandidate[] =
      Array.isArray(entry.candidates) && entry.candidates.length > 0
        ? entry.candidates
        : [
            {
              carrierCode: entry.carrierCode,
              operatingCarrierCode: entry.operatingCarrierCode,
              flightNumber: entry.flightNumber,
              fareClass: entry.fareClass,
              fareTier: entry.fareTier,
              carryOnIncluded: entry.carryOnIncluded,
              basePrice: entry.basePrice,
              currency: entry.currency,
              rawCurrency: entry.rawCurrency,
              fxToUsd: entry.fxToUsd,
              freeBagsCount: entry.freeBagsCount,
              bagFee: entry.bagFee,
              effectiveUsdWith1Bag: entry.effectiveUsdWith1Bag,
              stops: entry.stops,
              priceLevel: entry.priceLevel,
            },
          ];

    for (const c of cands) {
      const key = makeFlightKey(c.carrierCode, c.flightNumber);
      if (!flightMeta.has(key)) {
        flightMeta.set(key, {
          carrierCode: String(c.carrierCode || 'XX').trim().toUpperCase(),
          operatingCarrierCode: String(c.operatingCarrierCode || c.carrierCode || 'XX')
            .trim()
            .toUpperCase(),
          flightNumber: String(c.flightNumber || '').trim(),
        });
      }
    }
  }

  // Filter out the latest observation from prior history and sort chronologically
  const priorHunnys = priorObsList
    .filter(
      (o) =>
        o.id !== latestObs.id &&
        Array.isArray(o.windowDateMatrix) &&
        o.windowDateMatrix.length > 0
    )
    .sort((a, b) => getObservationTimestampMs(a) - getObservationTimestampMs(b));

  // Pre-index prior Hunnys by depDate for fast envelope lookup
  const priorByDate = new Map<
    string,
    Array<{ fx: number; candidates: WindowDateCandidate[] }>
  >();
  for (const obs of priorHunnys) {
    const fx = obs.fxToUsd && obs.fxToUsd > 0 ? obs.fxToUsd : fallbackFx;
    for (const entry of obs.windowDateMatrix || []) {
      const cands: WindowDateCandidate[] =
        Array.isArray(entry.candidates) && entry.candidates.length > 0
          ? entry.candidates
          : [
              {
                carrierCode: entry.carrierCode,
                operatingCarrierCode: entry.operatingCarrierCode,
                flightNumber: entry.flightNumber,
                fareClass: entry.fareClass,
                fareTier: entry.fareTier,
                carryOnIncluded: entry.carryOnIncluded,
                basePrice: entry.basePrice,
                currency: entry.currency,
                rawCurrency: entry.rawCurrency,
                fxToUsd: entry.fxToUsd,
                freeBagsCount: entry.freeBagsCount,
                bagFee: entry.bagFee,
                effectiveUsdWith1Bag: entry.effectiveUsdWith1Bag,
                stops: entry.stops,
                priceLevel: entry.priceLevel,
              },
            ];
      const bucket = priorByDate.get(entry.depDate);
      if (bucket) bucket.push({ fx, candidates: cands });
      else priorByDate.set(entry.depDate, [{ fx, candidates: cands }]);
    }
  }

  // Build candidate series for every distinct flight
  const rawSeries: Array<Omit<MultiFlightSeries, 'sameCarrierIndex'>> = [];

  for (const [flightKey, meta] of flightMeta.entries()) {
    const points: FlightDatePoint[] = [];
    const validPrices: number[] = [];
    let hasPastHistory = false;

    sortedMatrix.forEach((entry, dayIndex) => {
      const cands: WindowDateCandidate[] =
        Array.isArray(entry.candidates) && entry.candidates.length > 0
          ? entry.candidates
          : [
              {
                carrierCode: entry.carrierCode,
                operatingCarrierCode: entry.operatingCarrierCode,
                flightNumber: entry.flightNumber,
                fareClass: entry.fareClass,
                fareTier: entry.fareTier,
                carryOnIncluded: entry.carryOnIncluded,
                basePrice: entry.basePrice,
                currency: entry.currency,
                rawCurrency: entry.rawCurrency,
                fxToUsd: entry.fxToUsd,
                freeBagsCount: entry.freeBagsCount,
                bagFee: entry.bagFee,
                effectiveUsdWith1Bag: entry.effectiveUsdWith1Bag,
                stops: entry.stops,
                priceLevel: entry.priceLevel,
              },
            ];

      const picked = pickBestCandidateForFlight(
        cands,
        flightKey,
        bagPricingConfig,
        currency,
        fallbackFx,
        true
      );
      const price = picked
        ? Math.round(Math.max(1, picked.pricing.totalPrice * priceMultiplier))
        : null;
      if (price !== null) validPrices.push(price);

      // Strict tier-matched past-Hunny min/max envelope
      let histLow: number | null = null;
      let histHigh: number | null = null;
      let histCount = 0;
      const priorEntries = priorByDate.get(entry.depDate) || [];
      for (const pEntry of priorEntries) {
        const pPick = pickBestCandidateForFlight(
          pEntry.candidates,
          flightKey,
          bagPricingConfig,
          currency,
          pEntry.fx,
          false // strict: never pollute Standard/Extra/Refundable band with Basic rows
        );
        if (pPick) {
          const hp = Math.round(Math.max(1, pPick.pricing.totalPrice * priceMultiplier));
          histLow = histLow === null ? hp : Math.min(histLow, hp);
          histHigh = histHigh === null ? hp : Math.max(histHigh, hp);
          histCount += 1;
        }
      }
      if (histCount > 0) hasPastHistory = true;

      points.push({
        dayIndex,
        depDate: entry.depDate,
        price,
        candidate: picked?.candidate ?? null,
        pricing: picked?.pricing ?? null,
        matchedTierFilter: picked?.matchedTierFilter ?? false,
        histLow,
        histHigh,
        histCount,
      });
    });

    if (validPrices.length === 0) continue;
    const minPrice = Math.min(...validPrices);
    const avgPrice =
      Math.round((validPrices.reduce((a, b) => a + b, 0) / validPrices.length) * 10) / 10;

    rawSeries.push({
      flightKey,
      carrierCode: meta.carrierCode,
      operatingCarrierCode: meta.operatingCarrierCode,
      flightNumber: meta.flightNumber,
      minPrice,
      avgPrice,
      points,
      hasPastHistory,
    });
  }

  // Rank cheapest-first (minPrice, then avgPrice) and cap at maxFlights (5 for Park Hopper)
  rawSeries.sort((a, b) => a.minPrice - b.minPrice || a.avgPrice - b.avgPrice);
  const topSeries = rawSeries.slice(0, maxFlights);

  // Assign same-airline index so 2+ flights on the same carrier get distinct tints/dashes
  const carrierCounts = new Map<string, number>();
  const flights: MultiFlightSeries[] = topSeries.map((s) => {
    const idx = carrierCounts.get(s.carrierCode) ?? 0;
    carrierCounts.set(s.carrierCode, idx + 1);
    return { ...s, sameCarrierIndex: idx };
  });

  // Identify Best Value point across all plotted flights (preferring matchedTierFilter)
  const activeTier: FareTierFilter = bagPricingConfig.fareTierFilter || 'all';
  const hasAnyMatched =
    activeTier !== 'all' &&
    flights.some((f) => f.points.some((p) => p.price !== null && p.matchedTierFilter));

  let bestPoint: MultiFlightWindowData['bestPoint'] = null;
  for (const f of flights) {
    for (const p of f.points) {
      if (p.price === null) continue;
      if (hasAnyMatched && !p.matchedTierFilter) continue;
      if (!bestPoint || p.price < bestPoint.price) {
        bestPoint = {
          dayIndex: p.dayIndex,
          depDate: p.depDate,
          flightKey: f.flightKey,
          carrierCode: f.carrierCode,
          flightNumber: f.flightNumber,
          price: p.price,
          appliedPerkName: p.pricing?.appliedPerk?.cardName,
        };
      }
    }
  }

  let priorHunnyRangeLabel: string | null = null;
  if (priorHunnys.length > 0) {
    const fmt = (ms: number) =>
      new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const firstMs = getObservationTimestampMs(priorHunnys[0]);
    const lastMs = getObservationTimestampMs(priorHunnys[priorHunnys.length - 1]);
    priorHunnyRangeLabel =
      priorHunnys.length === 1 ? fmt(firstMs) : `${fmt(firstMs)}–${fmt(lastMs)}`;
  }

  return {
    dates,
    flights,
    priorHunnyCount: priorHunnys.length,
    priorHunnyRangeLabel,
    bestPoint,
  };
}

// ============================================================================
// GROTTOLYTICS: PER-FLIGHT HISTORY + TYPICAL BAND + NORMAL VS. SPIKE CONE
// ============================================================================

export interface GrottolyticsFlightPoint {
  obsId: string;
  obsIndex: number;
  xPct: number;
  price: number | null;
  matchedTierFilter: boolean;
  carrierCode: string;
  flightNumber: string;
  fareTier?: FareTier;
  fareClass?: string;
}

export interface GrottolyticsFlightSeries {
  flightKey: string;
  carrierCode: string;
  flightNumber: string;
  sameCarrierIndex: number;
  latestPrice: number;
  points: GrottolyticsFlightPoint[];
}

export interface GrottolyticsProjectionPoint {
  dday: number;
  xPct: number;
  normalPrice: number;
  spikePrice: number;
  label: string;
  milestoneNote?: string;
}

export interface GrottolyticsSnapshotMeta {
  id: string;
  timestampMs: number;
  shortDateLabel: string;
  fullTimestampLabel: string;
  daysToDeparture: number;
  xPct: number;
  offerCount: number;
  minFare: number;
}

export interface GrottolyticsModel {
  xAxisMode: 'date' | 'dday';
  anchoredDepDate: string | null;
  snapshots: GrottolyticsSnapshotMeta[];
  flights: GrottolyticsFlightSeries[];
  typicalLow: number | null;
  typicalHigh: number | null;
  todayXPct: number | null;
  latestDday: number;
  projections: GrottolyticsProjectionPoint[];
  scale: { low: number; mid: number; high: number; range: number };
}

function diffDaysIso(fromMs: number, targetIso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetIso)) return null;
  const fromDate = new Date(fromMs);
  const fromMidnight = Date.UTC(
    fromDate.getFullYear(),
    fromDate.getMonth(),
    fromDate.getDate()
  );
  const [y, m, d] = targetIso.split('-').map(Number);
  const targetMidnight = Date.UTC(y, m - 1, d);
  return Math.max(0, Math.round((targetMidnight - fromMidnight) / 86_400_000));
}

export function buildGrottolyticsModel(
  observations: MarketObservation[],
  bagPricingConfig: BagPricingConfig,
  currency: CurrencyType,
  xAxisMode: 'date' | 'dday',
  plannedDepDate?: string,
  activeTarget?: number,
  maxFlights = 5,
  priceMultiplier = 1
): GrottolyticsModel | null {
  if (observations.length === 0) return null;

  const sorted = [...observations].sort(
    (a, b) => getObservationTimestampMs(a) - getObservationTimestampMs(b)
  );
  const latestObs = sorted[sorted.length - 1];
  const fallbackFx = latestObs.fxToUsd && latestObs.fxToUsd > 0 ? latestObs.fxToUsd : 0.7;

  // Check if plannedDepDate exists in the latest window matrix (valid anchor)
  const validPlannedDep =
    plannedDepDate && /^\d{4}-\d{2}-\d{2}$/.test(plannedDepDate) ? plannedDepDate : null;

  // Compute D-Day for each observation
  const obsDdays = sorted.map((obs) => {
    const ms = getObservationTimestampMs(obs);
    if (validPlannedDep) {
      const d = diffDaysIso(ms, validPlannedDep);
      if (d !== null) return d;
    }
    return Math.max(0, Number(obs.daysToDeparture ?? 0));
  });

  const maxObservedDday = Math.max(...obsDdays);
  const latestDday = obsDdays[obsDdays.length - 1] ?? 0;

  // Determine whether we have room to draw the forward Today -> D-0 projection cone
  const showForwardCone = xAxisMode === 'dday' && latestDday > 0;
  // In D-Day mode, X spans from maxObservedDday (left = 0%) all the way to D-0 (right = 100%)
  const ddayDomainMax = Math.max(1, maxObservedDday);

  const timestamps = sorted.map(getObservationTimestampMs);
  const minTs = Math.min(...timestamps);
  const maxTs = Math.max(...timestamps);
  const tsSpan = maxTs - minTs;

  const xForObs = (idx: number): number => {
    if (xAxisMode === 'dday') {
      if (showForwardCone) {
        return Math.max(0, Math.min(100, ((ddayDomainMax - obsDdays[idx]) / ddayDomainMax) * 100));
      }
      const minD = Math.min(...obsDdays);
      const span = maxObservedDday - minD;
      return span > 0
        ? ((maxObservedDday - obsDdays[idx]) / span) * 100
        : sorted.length > 1
          ? (idx / (sorted.length - 1)) * 100
          : 50;
    }
    return tsSpan > 0
      ? ((timestamps[idx] - minTs) / tsSpan) * 100
      : sorted.length > 1
        ? (idx / (sorted.length - 1)) * 100
        : 50;
  };

  // Discover distinct flights across observations (prioritize flights in latest Hunny)
  const flightKeySet = new Set<string>();
  const collectFlights = (obs: MarketObservation) => {
    if (Array.isArray(obs.windowDateMatrix) && obs.windowDateMatrix.length > 0) {
      for (const entry of obs.windowDateMatrix) {
        if (validPlannedDep && entry.depDate !== validPlannedDep) continue;
        const cands =
          Array.isArray(entry.candidates) && entry.candidates.length > 0 ? entry.candidates : [];
        if (cands.length > 0) {
          cands.forEach((c) => flightKeySet.add(makeFlightKey(c.carrierCode, c.flightNumber)));
        } else {
          flightKeySet.add(makeFlightKey(entry.carrierCode, entry.flightNumber));
        }
      }
    } else if (obs.carrierCode) {
      flightKeySet.add(makeFlightKey(obs.carrierCode, obs.flightNumber));
    }
  };
  collectFlights(latestObs);
  if (flightKeySet.size === 0) {
    sorted.forEach(collectFlights);
  }

  // Evaluate each flight across each Hunny snapshot
  const rawFlights: Array<{
    flightKey: string;
    carrierCode: string;
    flightNumber: string;
    latestPrice: number;
    points: GrottolyticsFlightPoint[];
  }> = [];

  for (const flightKey of flightKeySet) {
    const [carrierCode, ...fnParts] = flightKey.split(' ');
    const flightNumber = fnParts.join(' ');
    const points: GrottolyticsFlightPoint[] = [];

    sorted.forEach((obs, idx) => {
      const fx = obs.fxToUsd && obs.fxToUsd > 0 ? obs.fxToUsd : fallbackFx;
      let bestPrice: number | null = null;
      let matchedTier = false;
      let bestTier: FareTier | undefined;
      let bestClass: string | undefined;

      if (Array.isArray(obs.windowDateMatrix) && obs.windowDateMatrix.length > 0) {
        const scopedEntries = validPlannedDep
          ? obs.windowDateMatrix.filter((e) => e.depDate === validPlannedDep)
          : obs.windowDateMatrix;
        const entriesToScan = scopedEntries.length > 0 ? scopedEntries : obs.windowDateMatrix;

        // First try strict matching tier across scoped dates; fallback only on latest or if needed
        let bestMatched: { price: number; tier?: FareTier; cls?: string } | null = null;
        let bestAny: { price: number; tier?: FareTier; cls?: string } | null = null;

        for (const entry of entriesToScan) {
          const cands: WindowDateCandidate[] =
            Array.isArray(entry.candidates) && entry.candidates.length > 0
              ? entry.candidates
              : [
                  {
                    carrierCode: entry.carrierCode,
                    operatingCarrierCode: entry.operatingCarrierCode,
                    flightNumber: entry.flightNumber,
                    fareClass: entry.fareClass,
                    fareTier: entry.fareTier,
                    carryOnIncluded: entry.carryOnIncluded,
                    basePrice: entry.basePrice,
                    currency: entry.currency,
                    rawCurrency: entry.rawCurrency,
                    fxToUsd: entry.fxToUsd,
                    freeBagsCount: entry.freeBagsCount,
                    bagFee: entry.bagFee,
                    effectiveUsdWith1Bag: entry.effectiveUsdWith1Bag,
                    stops: entry.stops,
                    priceLevel: entry.priceLevel,
                  },
                ];

          const strictPick = pickBestCandidateForFlight(
            cands,
            flightKey,
            bagPricingConfig,
            currency,
            fx,
            false
          );
          if (strictPick) {
            const p = Math.round(Math.max(1, strictPick.pricing.totalPrice * priceMultiplier));
            if (!bestMatched || p < bestMatched.price) {
              bestMatched = {
                price: p,
                tier: normalizeFareTier(strictPick.candidate.fareTier, strictPick.candidate.fareClass),
                cls: strictPick.candidate.fareClass,
              };
            }
          } else if (idx === sorted.length - 1) {
            const fallbackPick = pickBestCandidateForFlight(
              cands,
              flightKey,
              bagPricingConfig,
              currency,
              fx,
              true
            );
            if (fallbackPick) {
              const p = Math.round(Math.max(1, fallbackPick.pricing.totalPrice * priceMultiplier));
              if (!bestAny || p < bestAny.price) {
                bestAny = {
                  price: p,
                  tier: normalizeFareTier(
                    fallbackPick.candidate.fareTier,
                    fallbackPick.candidate.fareClass
                  ),
                  cls: fallbackPick.candidate.fareClass,
                };
              }
            }
          }
        }

        if (bestMatched) {
          bestPrice = bestMatched.price;
          matchedTier = true;
          bestTier = bestMatched.tier;
          bestClass = bestMatched.cls;
        } else if (bestAny) {
          bestPrice = bestAny.price;
          matchedTier = false;
          bestTier = bestAny.tier;
          bestClass = bestAny.cls;
        }
      } else if (makeFlightKey(obs.carrierCode, obs.flightNumber) === flightKey) {
        const pricing = computeEffectiveBagPrice(
          {
            basePrice: obs.observedLowestFare,
            currency: obs.currency,
            fxToUsd: obs.fxToUsd,
            carrierCode: obs.carrierCode,
            operatingCarrier: obs.operatingCarrier,
            freeBagsCount: obs.freeBagsCount,
            bagFee: obs.bagFee,
            effectiveUsdWith1Bag: obs.effectiveUsdWith1Bag,
          },
          bagPricingConfig,
          currency,
          fx
        );
        bestPrice = Math.round(Math.max(1, pricing.totalPrice * priceMultiplier));
        matchedTier = true;
        bestTier = normalizeFareTier(obs.fareTier, obs.fareClass);
        bestClass = obs.fareClass;
      }

      points.push({
        obsId: obs.id,
        obsIndex: idx,
        xPct: xForObs(idx),
        price: bestPrice,
        matchedTierFilter: matchedTier,
        carrierCode,
        flightNumber,
        fareTier: bestTier,
        fareClass: bestClass,
      });
    });

    const validPts = points.filter((p) => p.price !== null);
    if (validPts.length === 0) continue;
    const latestPrice = validPts[validPts.length - 1].price!;
    rawFlights.push({ flightKey, carrierCode, flightNumber, latestPrice, points });
  }

  rawFlights.sort((a, b) => a.latestPrice - b.latestPrice);
  const topFlights = rawFlights.slice(0, maxFlights);

  const carrierCounts = new Map<string, number>();
  const flights: GrottolyticsFlightSeries[] = topFlights.map((f) => {
    const idx = carrierCounts.get(f.carrierCode) ?? 0;
    carrierCounts.set(f.carrierCode, idx + 1);
    return { ...f, sameCarrierIndex: idx };
  });

  // Build snapshot metadata (with minimum fare across plotted flights per Hunny)
  const snapshots: GrottolyticsSnapshotMeta[] = sorted.map((obs, idx) => {
    const ms = getObservationTimestampMs(obs);
    const d = new Date(ms || Date.now());
    const flightPricesAtIdx = flights
      .map((f) => f.points[idx]?.price)
      .filter((p): p is number => typeof p === 'number' && p > 0);
    const minFare =
      flightPricesAtIdx.length > 0
        ? Math.min(...flightPricesAtIdx)
        : Math.round(obs.observedLowestFare * priceMultiplier);

    return {
      id: obs.id,
      timestampMs: ms,
      shortDateLabel: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      fullTimestampLabel: d.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      daysToDeparture: obsDdays[idx],
      xPct: xForObs(idx),
      offerCount: Number(obs.marketStats?.offerCount || obs.topOffers?.length || 1),
      minFare,
    };
  });

  // Extract Typical Market Range (Google Flights typicalLowUsd / typicalHighUsd)
  const newestFirst = [...sorted].reverse();
  const typicalObs = newestFirst.find(
    (o) => typeof o.typicalLowUsd === 'number' && typeof o.typicalHighUsd === 'number'
  );
  const usdToTarget = currency === 'CAD' ? 1 / (fallbackFx > 0 ? fallbackFx : 0.7) : 1;
  const typicalLow = typicalObs?.typicalLowUsd
    ? Math.round(typicalObs.typicalLowUsd * usdToTarget * priceMultiplier)
    : null;
  const typicalHigh = typicalObs?.typicalHighUsd
    ? Math.round(typicalObs.typicalHighUsd * usdToTarget * priceMultiplier)
    : null;

  // Build Forward Projection Cone ("Normal Pace" vs. "Procrastination Spike") when By D-Day
  const projections: GrottolyticsProjectionPoint[] = [];
  const todayXPct = showForwardCone ? snapshots[snapshots.length - 1].xPct : null;

  if (showForwardCone && snapshots.length > 0) {
    const anchorFare = snapshots[snapshots.length - 1].minFare;
    const firstFare = snapshots[0].minFare;
    const obsDaysSpan = Math.max(1, maxObservedDday - latestDday);
    const observedDailySlope = (anchorFare - firstFare) / obsDaysSpan;
    // Clamp normal daily drift so short noisy streaks don't shoot off-chart
    const clampedDailyDrift = Math.max(-1.2, Math.min(2.2, observedDailySlope * 0.55));

    // Anchor procrastination ceiling to real observed data (typicalHigh & upper fare ladder in latest Hunny)
    let observedLadderHigh = anchorFare * 1.55;
    if (Array.isArray(latestObs.windowDateMatrix)) {
      const scoped = validPlannedDep
        ? latestObs.windowDateMatrix.filter((e) => e.depDate === validPlannedDep)
        : latestObs.windowDateMatrix;
      const ladderPrices: number[] = [];
      for (const e of scoped) {
        for (const c of e.candidates || []) {
          const pr = computeEffectiveBagPrice(c, bagPricingConfig, currency, fallbackFx);
          if (pr.totalPrice > 0) ladderPrices.push(pr.totalPrice * priceMultiplier);
        }
      }
      if (ladderPrices.length > 0) {
        ladderPrices.sort((a, b) => a - b);
        // Use 85th percentile of observed sub-class ladder (reflects Extra/Refundable close-in buckets)
        observedLadderHigh = ladderPrices[Math.min(ladderPrices.length - 1, Math.floor(ladderPrices.length * 0.85))];
      }
    }
    const spikeCeiling = Math.round(
      Math.max(
        anchorFare * 1.55,
        typicalHigh ? Math.min(typicalHigh * 1.12, anchorFare * 2.15) : anchorFare * 1.65,
        Math.min(observedLadderHigh, anchorFare * 2.1)
      )
    );

    // Key advance-purchase (AP) fence checkpoints between latestDday and D-0
    const apMilestones = [28, 21, 14, 10, 7, 3, 0].filter((d) => d < latestDday);
    const checkpoints = [latestDday, ...apMilestones];
    if (checkpoints[checkpoints.length - 1] !== 0) checkpoints.push(0);

    for (const d of checkpoints) {
      const elapsedFromToday = latestDday - d;
      const progress = latestDday > 0 ? elapsedFromToday / latestDday : 1;

      // Normal pace: steady modest drift until D-7, slight close-in firming only at D-3/D-0
      const lateNudge = d <= 3 ? (4 - d) * 0.025 * anchorFare : 0;
      const normalRaw =
        d === latestDday
          ? anchorFare
          : Math.max(
              typicalLow ? Math.round(typicalLow * 0.95) : Math.round(anchorFare * 0.9),
              Math.round(anchorFare + clampedDailyDrift * elapsedFromToday + lateNudge)
            );

      // Procrastination spike: convex AP fence surge (21d -> 14d -> 7d -> 3d walk-up cliff)
      const apAccel =
        d === latestDday
          ? 0
          : Math.min(
              1,
              Math.pow(progress, 1.55) * 0.65 +
                (d <= 14 ? 0.12 : 0) +
                (d <= 7 ? 0.16 : 0) +
                (d <= 3 ? 0.14 : 0)
            );
      const spikeRaw =
        d === latestDday
          ? anchorFare
          : Math.max(normalRaw + 8, Math.round(anchorFare + (spikeCeiling - anchorFare) * apAccel));

      let milestoneNote: string | undefined;
      if (d === latestDday) milestoneNote = 'Today (Latest Hunny)';
      else if (d === 21) milestoneNote = '21-day AP fence';
      else if (d === 14) milestoneNote = '14-day AP fence (buckets tighten)';
      else if (d === 7) milestoneNote = '7-day cliff (Basic/Std often close)';
      else if (d === 3) milestoneNote = 'Last-minute walk-up surge';
      else if (d === 0) milestoneNote = 'Departure Day (D-0)';

      projections.push({
        dday: d,
        xPct: Math.max(0, Math.min(100, ((ddayDomainMax - d) / ddayDomainMax) * 100)),
        normalPrice: normalRaw,
        spikePrice: spikeRaw,
        label: `D-${d}`,
        milestoneNote,
      });
    }
  }

  // Compute Y-scale across all observed flight lines, projections, Typical band, and Target Fare
  const allY: number[] = [];
  flights.forEach((f) =>
    f.points.forEach((p) => {
      if (p.price !== null) allY.push(p.price);
    })
  );
  projections.forEach((p) => {
    allY.push(p.normalPrice, p.spikePrice);
  });
  if (typicalLow !== null) allY.push(typicalLow);
  if (typicalHigh !== null) allY.push(typicalHigh);
  if (activeTarget !== undefined) allY.push(activeTarget);

  const rawMin = allY.length > 0 ? Math.min(...allY) : 100;
  const rawMax = allY.length > 0 ? Math.max(...allY) : 300;
  const pad = Math.max(18, Math.round((rawMax - rawMin) * 0.12));
  const low = Math.max(0, Math.floor((rawMin - pad) / 10) * 10);
  const high = Math.ceil((rawMax + pad) / 10) * 10;
  const mid = Math.round((low + high) / 2);

  return {
    xAxisMode,
    anchoredDepDate: validPlannedDep,
    snapshots,
    flights,
    typicalLow,
    typicalHigh,
    todayXPct,
    latestDday,
    projections,
    scale: { low, mid, high, range: Math.max(1, high - low) },
  };
}

