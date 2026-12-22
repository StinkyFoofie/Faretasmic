import {
  AirlineBagPerk,
  BagPricingConfig,
  CheckedBagOption,
  CurrencyType,
  OfferSummary,
  WindowDateCandidate,
  WindowDateEntry,
} from '../types';
import { MarketObservation } from '../services/marketVault';

// ============================================================================
// FARETASMIC! v6 DYNAMIC BAGGAGE & AIRLINE CREDIT CARD PERKS PRICING ENGINE
// Pure UI/analytics layer: keeps CSV/Firestore 100% objective market data while
// applying personal airline credit card bag perks ONLY on matching operating
// carriers (codeshare-safe!).
// ============================================================================

export const BAG_PRICING_STORAGE_KEY = 'faretasmic_bag_pricing_v1';

export const DEFAULT_AIRLINE_BAG_PERKS: AirlineBagPerk[] = [
  {
    id: 'perk_ua_club',
    cardName: 'United Club Card',
    airlineCode: 'UA',
    freeBags: 2,
  },
];

export const DEFAULT_BAG_PRICING_CONFIG: BagPricingConfig = {
  checkedBags: 0,
  applyCardPerks: true,
  perks: DEFAULT_AIRLINE_BAG_PERKS,
};

export interface BagPriceQuoteInput {
  basePrice: number;
  currency: CurrencyType;
  rawCurrency?: string;
  fxToUsd?: number;
  fxCadToUsd?: number;
  carrierCode: string;
  operatingCarrierCode?: string;
  operatingCarrier?: string;
  freeBagsCount?: number;
  bagFee?: number;
  effectiveUsdWith1Bag?: number;
}

export interface ComputedBagPrice {
  totalPrice: number;
  basePriceConverted: number;
  bagCostConverted: number;
  currency: CurrencyType;
  operatingCarrierCode: string;
  fareFreeBags: number;
  effectiveFreeBags: number;
  paidBags: number;
  appliedPerk: AirlineBagPerk | null;
  perkSavedAmount: number;
  isEstimated2ndBag: boolean;
  hasBagFeeData: boolean;
}

export interface ScoredDateCandidate {
  candidate: WindowDateCandidate;
  pricing: ComputedBagPrice;
}

export interface ResolvedDateWinner {
  depDate: string;
  retDate?: string;
  winner: WindowDateCandidate;
  pricing: ComputedBagPrice;
  baseWinner: WindowDateCandidate;
  didFlipFromBase: boolean;
  allScored: ScoredDateCandidate[];
}

export interface ScoredOfferSummary {
  offer: OfferSummary;
  dynamicRank: number;
  pricing: ComputedBagPrice;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function loadBagPricingConfig(): BagPricingConfig {
  try {
    const raw = localStorage.getItem(BAG_PRICING_STORAGE_KEY);
    if (!raw) return DEFAULT_BAG_PRICING_CONFIG;
    const parsed = JSON.parse(raw);
    const checkedBags: CheckedBagOption =
      parsed?.checkedBags === 1 || parsed?.checkedBags === 2 ? parsed.checkedBags : 0;
    const applyCardPerks =
      typeof parsed?.applyCardPerks === 'boolean' ? parsed.applyCardPerks : true;
    const perks: AirlineBagPerk[] = Array.isArray(parsed?.perks)
      ? parsed.perks
          .filter(
            (p: any) =>
              p &&
              typeof p.cardName === 'string' &&
              p.cardName.trim().length > 0 &&
              typeof p.airlineCode === 'string' &&
              p.airlineCode.trim().length >= 2
          )
          .map((p: any, idx: number) => ({
            id: String(p.id || `perk_${idx}`),
            cardName: String(p.cardName).trim().slice(0, 60),
            airlineCode: String(p.airlineCode).trim().toUpperCase().slice(0, 2),
            freeBags: Math.max(1, Math.min(3, Math.round(Number(p.freeBags) || 1))),
          }))
      : DEFAULT_AIRLINE_BAG_PERKS;

    return {
      checkedBags,
      applyCardPerks,
      perks,
    };
  } catch {
    return DEFAULT_BAG_PRICING_CONFIG;
  }
}

export function saveBagPricingConfig(config: BagPricingConfig): void {
  try {
    localStorage.setItem(BAG_PRICING_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore localStorage quota errors
  }
}

const AIRLINE_NAME_TO_CODE: Array<[string, string]> = [
  ['united', 'UA'],
  ['air canada', 'AC'],
  ['jazz aviation', 'AC'],
  ['rouge', 'AC'],
  ['delta', 'DL'],
  ['american', 'AA'],
  ['alaska', 'AS'],
  ['jetblue', 'B6'],
  ['southwest', 'WN'],
  ['westjet', 'WS'],
  ['porter', 'PD'],
  ['flair', 'F8'],
  ['air france', 'AF'],
  ['british airways', 'BA'],
  ['lufthansa', 'LH'],
  ['all nippon', 'NH'],
  ['ana', 'NH'],
  ['japan airlines', 'JL'],
  ['cathay', 'CX'],
  ['singapore', 'SQ'],
  ['korean', 'KE'],
  ['eva air', 'BR'],
  ['china airlines', 'CI'],
  ['asiana', 'OZ'],
  ['qantas', 'QF'],
  ['emirates', 'EK'],
  ['qatar', 'QR'],
];

/**
 * Resolves the 2-letter IATA code of the OPERATING carrier (codeshare-safe).
 * Never substitutes the marketing carrier when operatingCarrier is explicitly
 * provided as another airline (e.g. UA marketed, Air Canada operated -> 'AC').
 */
export function resolveOperatingAirlineCode(
  operatingCarrierCode?: string,
  operatingCarrier?: string,
  marketingCarrierCode?: string
): string {
  const explicitCode = String(operatingCarrierCode || '').trim().toUpperCase();
  if (/^[A-Z0-9]{2}$/.test(explicitCode)) return explicitCode;

  const opName = String(operatingCarrier || '').trim();
  if (opName) {
    if (/^[A-Za-z0-9]{2}$/.test(opName)) return opName.toUpperCase();
    const lower = opName.toLowerCase();
    for (const [needle, code] of AIRLINE_NAME_TO_CODE) {
      if (lower.includes(needle)) return code;
    }
  }

  const mkt = String(marketingCarrierCode || '').trim().toUpperCase();
  return /^[A-Z0-9]{2}$/.test(mkt) ? mkt : mkt.slice(0, 2) || 'XX';
}

/**
 * Computes effective fare for a flight quote under the user's selected
 * baggage tier (Base / 1 Bag / 2 Bags) and airline credit card perks.
 */
export function computeEffectiveBagPrice(
  quote: BagPriceQuoteInput,
  config: BagPricingConfig,
  targetCurrency: CurrencyType = 'USD',
  fallbackCadToUsd = 0.7
): ComputedBagPrice {
  const operatingCode = resolveOperatingAirlineCode(
    quote.operatingCarrierCode,
    quote.operatingCarrier,
    quote.carrierCode
  );

  const rawCur = (quote.rawCurrency || quote.currency || 'USD').toUpperCase();
  const explicitFx = quote.fxToUsd ?? quote.fxCadToUsd;
  const fxToUsd =
    rawCur === 'USD'
      ? 1
      : explicitFx && explicitFx > 0
        ? explicitFx
        : rawCur === 'CAD'
          ? fallbackCadToUsd
          : 1;

  // Conversion factor from quote's native currency -> targetCurrency
  let scale = 1;
  if (rawCur === targetCurrency) {
    scale = 1;
  } else if (targetCurrency === 'USD') {
    scale = fxToUsd;
  } else {
    // targetCurrency === 'CAD'
    const usdPerCad = fallbackCadToUsd > 0 ? fallbackCadToUsd : 0.7;
    scale = fxToUsd / usdPerCad;
  }

  const basePriceConverted = round2((Number(quote.basePrice) || 0) * scale);
  const fareFreeBags = Math.max(0, Math.round(Number(quote.freeBagsCount) || 0));
  const bagFeeNative = Math.max(0, Number(quote.bagFee) || 0);
  const hasBagFeeData = quote.bagFee !== undefined || quote.freeBagsCount !== undefined;

  // Find best matching card perk for the OPERATING carrier (codeshare-safe!)
  let matchedPerk: AirlineBagPerk | null = null;
  if (config.applyCardPerks && config.checkedBags > 0 && Array.isArray(config.perks)) {
    for (const perk of config.perks) {
      if (perk.airlineCode.toUpperCase() === operatingCode) {
        if (!matchedPerk || perk.freeBags > matchedPerk.freeBags) {
          matchedPerk = perk;
        }
      }
    }
  }

  const perkFreeBags = matchedPerk ? matchedPerk.freeBags : 0;
  const effectiveFreeBags = Math.max(fareFreeBags, perkFreeBags);
  const appliedPerk =
    matchedPerk && perkFreeBags > fareFreeBags && config.checkedBags > fareFreeBags
      ? matchedPerk
      : null;

  const publicPaidBags = Math.max(0, config.checkedBags - fareFreeBags);
  const paidBags = Math.max(0, config.checkedBags - effectiveFreeBags);
  const waivedBagsByPerk = Math.max(0, publicPaidBags - paidBags);
  const perkSavedAmount = round2(waivedBagsByPerk * bagFeeNative * scale);

  // Align 1-bag public USD calculation exactly with CSV's effective_usd_with_1bag when available
  if (
    config.checkedBags === 1 &&
    paidBags === 1 &&
    !appliedPerk &&
    targetCurrency === 'USD' &&
    typeof quote.effectiveUsdWith1Bag === 'number' &&
    quote.effectiveUsdWith1Bag > 0
  ) {
    const totalPrice = round2(quote.effectiveUsdWith1Bag);
    const bagCostConverted = round2(Math.max(0, totalPrice - basePriceConverted));
    return {
      totalPrice,
      basePriceConverted,
      bagCostConverted,
      currency: targetCurrency,
      operatingCarrierCode: operatingCode,
      fareFreeBags,
      effectiveFreeBags,
      paidBags,
      appliedPerk: null,
      perkSavedAmount: 0,
      isEstimated2ndBag: false,
      hasBagFeeData: true,
    };
  }

  const bagCostConverted = round2(paidBags * bagFeeNative * scale);
  const totalPrice = round2(basePriceConverted + bagCostConverted);
  const isEstimated2ndBag = paidBags >= 2 && bagFeeNative > 0;

  return {
    totalPrice,
    basePriceConverted,
    bagCostConverted,
    currency: targetCurrency,
    operatingCarrierCode: operatingCode,
    fareFreeBags,
    effectiveFreeBags,
    paidBags,
    appliedPerk,
    perkSavedAmount,
    isEstimated2ndBag,
    hasBagFeeData,
  };
}

function entryToFallbackCandidate(entry: WindowDateEntry): WindowDateCandidate {
  return {
    carrierCode: entry.carrierCode,
    operatingCarrierCode: entry.operatingCarrierCode,
    flightNumber: entry.flightNumber,
    basePrice: entry.basePrice,
    currency: entry.currency,
    rawCurrency: entry.rawCurrency,
    fxToUsd: entry.fxToUsd,
    freeBagsCount: entry.freeBagsCount,
    bagFee: entry.bagFee,
    effectiveUsdWith1Bag: entry.effectiveUsdWith1Bag,
    stops: entry.stops,
    priceLevel: entry.priceLevel,
  };
}

/**
 * Evaluates all candidates stored on a WindowDateEntry and returns the true
 * winning carrier + price under the active bag tier & Card Perks config.
 */
export function pickBestCandidateForDate(
  entry: WindowDateEntry,
  config: BagPricingConfig,
  targetCurrency: CurrencyType = 'USD',
  fallbackCadToUsd = 0.7
): ResolvedDateWinner {
  const pool =
    Array.isArray(entry.candidates) && entry.candidates.length > 0
      ? entry.candidates
      : [entryToFallbackCandidate(entry)];

  const baseWinner = pool[0];
  const allScored: ScoredDateCandidate[] = pool
    .map((candidate) => ({
      candidate,
      pricing: computeEffectiveBagPrice(candidate, config, targetCurrency, fallbackCadToUsd),
    }))
    .sort((a, b) => {
      const diff = a.pricing.totalPrice - b.pricing.totalPrice;
      if (Math.abs(diff) > 0.005) return diff;
      const stopsDiff = (a.candidate.stops || 0) - (b.candidate.stops || 0);
      if (stopsDiff !== 0) return stopsDiff;
      return a.pricing.basePriceConverted - b.pricing.basePriceConverted;
    });

  const best = allScored[0];
  const didFlipFromBase =
    best.candidate.carrierCode !== baseWinner.carrierCode ||
    best.candidate.flightNumber !== baseWinner.flightNumber;

  return {
    depDate: entry.depDate,
    retDate: entry.retDate,
    winner: best.candidate,
    pricing: best.pricing,
    baseWinner,
    didFlipFromBase,
    allScored,
  };
}

/**
 * Re-ranks Top Offers dynamically according to the active bag tier & Card Perks.
 */
export function reRankOffers(
  offers: OfferSummary[],
  config: BagPricingConfig,
  targetCurrency: CurrencyType = 'USD',
  fallbackCadToUsd = 0.7
): ScoredOfferSummary[] {
  return offers
    .map((offer) => ({
      offer,
      dynamicRank: offer.rank,
      pricing: computeEffectiveBagPrice(
        {
          basePrice: offer.amount,
          currency: offer.currency,
          rawCurrency: offer.rawCurrency,
          fxToUsd: offer.fxToUsd,
          fxCadToUsd: offer.fxCadToUsd,
          carrierCode: offer.carrierCode,
          operatingCarrierCode: offer.operatingCarrierCode,
          operatingCarrier: offer.operatingCarrier,
          freeBagsCount: offer.freeBagsCount,
          bagFee: offer.bagFee,
          effectiveUsdWith1Bag: offer.effectiveUsdWith1Bag,
        },
        config,
        targetCurrency,
        fallbackCadToUsd
      ),
    }))
    .sort((a, b) => {
      const diff = a.pricing.totalPrice - b.pricing.totalPrice;
      if (Math.abs(diff) > 0.005) return diff;
      return a.offer.rank - b.offer.rank;
    })
    .map((item, idx) => ({
      ...item,
      dynamicRank: idx + 1,
    }));
}

/**
 * Computes the best fare for a historical Scrooge Grotto MarketObservation
 * under the active bag tier & Card Perks (used by Vault Trends charts & summary).
 */
export function computeObservationBagAdjustedFare(
  obs: MarketObservation,
  config: BagPricingConfig,
  targetCurrency?: CurrencyType
): {
  price: number;
  carrierCode: string;
  flightNumber: string;
  appliedPerk: AirlineBagPerk | null;
  isEstimated2ndBag: boolean;
} {
  const cur: CurrencyType = targetCurrency || obs.currency || 'USD';
  const fallbackFx = obs.fxToUsd ?? obs.fxCadToUsd ?? 0.7;

  if (config.checkedBags === 0 && cur === obs.currency) {
    return {
      price: Math.round(obs.observedLowestFare),
      carrierCode: obs.carrierCode,
      flightNumber: obs.flightNumber,
      appliedPerk: null,
      isEstimated2ndBag: false,
    };
  }

  // Prefer per-date candidates matrix when available so cross-carrier flips apply accurately
  if (Array.isArray(obs.windowDateMatrix) && obs.windowDateMatrix.length > 0) {
    let best: ResolvedDateWinner | null = null;
    for (const entry of obs.windowDateMatrix) {
      const resolved = pickBestCandidateForDate(entry, config, cur, fallbackFx);
      if (!best || resolved.pricing.totalPrice < best.pricing.totalPrice) {
        best = resolved;
      }
    }
    if (best) {
      return {
        price: Math.round(best.pricing.totalPrice),
        carrierCode: best.winner.carrierCode,
        flightNumber: best.winner.flightNumber,
        appliedPerk: best.pricing.appliedPerk,
        isEstimated2ndBag: best.pricing.isEstimated2ndBag,
      };
    }
  }

  if (Array.isArray(obs.topOffers) && obs.topOffers.length > 0) {
    const ranked = reRankOffers(obs.topOffers, config, cur, fallbackFx);
    if (ranked[0]) {
      return {
        price: Math.round(ranked[0].pricing.totalPrice),
        carrierCode: ranked[0].offer.carrierCode,
        flightNumber: ranked[0].offer.flightNumber,
        appliedPerk: ranked[0].pricing.appliedPerk,
        isEstimated2ndBag: ranked[0].pricing.isEstimated2ndBag,
      };
    }
  }

  const single = computeEffectiveBagPrice(
    {
      basePrice: obs.observedLowestFare,
      currency: obs.currency,
      fxToUsd: obs.fxToUsd,
      fxCadToUsd: obs.fxCadToUsd,
      carrierCode: obs.carrierCode,
      operatingCarrier: obs.operatingCarrier,
      freeBagsCount: obs.freeBagsCount,
      bagFee: obs.bagFee,
      effectiveUsdWith1Bag: obs.effectiveUsdWith1Bag,
    },
    config,
    cur,
    fallbackFx
  );
  return {
    price: Math.round(single.totalPrice),
    carrierCode: obs.carrierCode,
    flightNumber: obs.flightNumber,
    appliedPerk: single.appliedPerk,
    isEstimated2ndBag: single.isEstimated2ndBag,
  };
}

export function getBagOptionShortLabel(bags: CheckedBagOption): string {
  if (bags === 0) return 'Base';
  if (bags === 1) return '1 Bag';
  return '2 Bags';
}
