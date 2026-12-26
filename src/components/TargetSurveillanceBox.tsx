import React, { useState, useEffect, useMemo, useId } from 'react';
import { Route, CabinClass, BagPricingConfig, CheckedBagOption, FareTier, FareTierFilter } from '../types';
import { generateCabinSpecificTrajectory, isSeedRoute } from '../engine/aeroflux';
import { MarketObservation } from '../services/marketVault';
import {
  CABIN_LABELS,
  CABIN_ORDER,
  formatCabinDisplay,
  getUnavailableCabinTooltip,
} from '../engine/cabins';
import {
  DEFAULT_BAG_PRICING_CONFIG,
  FARE_TIER_ORDER,
  computeObservationBagAdjustedFare,
  getCabinCompatibleFareTiers,
  getFareTierFilterEmoji,
  getSandboxTierMultiplier,
  normalizeFareTier,
  pickBestCandidateForDate,
} from '../engine/bagPricing';
import { useOutsideClick } from '../hooks/useOutsideClick';

interface TargetSurveillanceBoxProps {
  route: Route;
  activeCabin: CabinClass;
  availableCabins?: CabinClass[];
  displayHorizon?: number;
  vaultObservations?: MarketObservation[];
  bagPricingConfig?: BagPricingConfig;
  onCabinChange: (cabin: CabinClass) => void;
  onUpdateTargetFare: (cabin: CabinClass, fare: number | undefined) => void;
  onUpdateTargetDates?: (dates: string[]) => void;
  onAutoAnchorTarget: (cabin: CabinClass, customFare?: number, percentile?: number) => void;
  onResetAll?: (defaultCabin: CabinClass) => void;
}

interface WindowDateOption {
  iso: string;
  weekday: string;
  shortLabel: string;
  fare: number | null;
  isEarliestBest: boolean;
}

const CABIN_MULTIPLIER: Record<CabinClass, number> = {
  economy: 1.0,
  premium: 1.65,
  business: 3.2,
  first: 4.8,
};

function parseLocalIso(iso: string): Date {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortMonthDay(iso: string): string {
  const d = parseLocalIso(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatMonthDayYear(iso: string): string {
  const d = parseLocalIso(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
}

function formatWeekday(iso: string): string {
  const d = parseLocalIso(iso);
  return d.toLocaleDateString('en-US', { weekday: 'short' });
}

function isContiguousDates(sortedIsos: string[]): boolean {
  if (sortedIsos.length <= 1) return true;
  for (let i = 1; i < sortedIsos.length; i++) {
    const prev = parseLocalIso(sortedIsos[i - 1]).getTime();
    const curr = parseLocalIso(sortedIsos[i]).getTime();
    const diffDays = Math.round((curr - prev) / 86_400_000);
    if (diffDays !== 1) return false;
  }
  return true;
}

function summarizeSelectedDates(sortedIsos: string[], compact = false): string {
  if (sortedIsos.length === 0) return '';
  if (sortedIsos.length === 1) {
    return compact ? formatShortMonthDay(sortedIsos[0]) : formatMonthDayYear(sortedIsos[0]);
  }
  if (isContiguousDates(sortedIsos)) {
    const first = parseLocalIso(sortedIsos[0]);
    const last = parseLocalIso(sortedIsos[sortedIsos.length - 1]);
    const firstMonth = first.toLocaleDateString('en-US', { month: 'short' });
    const lastMonth = last.toLocaleDateString('en-US', { month: 'short' });
    if (firstMonth === lastMonth && first.getFullYear() === last.getFullYear()) {
      return `${firstMonth} ${first.getDate()}–${last.getDate()}`;
    }
    return `${formatShortMonthDay(sortedIsos[0])}–${formatShortMonthDay(sortedIsos[sortedIsos.length - 1])}`;
  }
  return `${sortedIsos.length} Dates`;
}

interface KdeCurveModel {
  areaPath: string;
  linePath: string;
  /** Returns normalized density height in [0, 1] for any horizontal pct in [0, 100] */
  heightAtPct: (pct: number) => number;
}

const CURVE_SVG_W = 320;
const CURVE_SVG_H = 68;
const CURVE_TOP_PAD = 6;
const CURVE_BASELINE_Y = CURVE_SVG_H - 2; // 66
const CURVE_USABLE_H = CURVE_BASELINE_Y - CURVE_TOP_PAD; // 60

/**
 * Computes a smooth Gaussian Kernel Density Estimate (KDE) SVG curve
 * directly from observed scoped fares, aligned with mapFareToGaugePct (cLow -> 2%, cHigh -> 98%).
 */
function buildKdeCurve(samples: number[], cLow: number, cHigh: number): KdeCurveModel {
  const valid = samples.filter((v) => Number.isFinite(v) && v > 0);
  const range = Math.max(1, cHigh - cLow);
  const ptsCount = 72;

  // Compute spread (std & IQR) for Silverman bandwidth with graceful visual bounds
  let mean = (cLow + cHigh) / 2;
  let std = range * 0.2;
  let iqr = range * 0.3;

  if (valid.length > 0) {
    mean = valid.reduce((s, v) => s + v, 0) / valid.length;
    const variance =
      valid.reduce((s, v) => s + (v - mean) * (v - mean), 0) / Math.max(1, valid.length);
    std = Math.sqrt(variance);
    const sorted = [...valid].sort((a, b) => a - b);
    const q1 = sorted[Math.floor(sorted.length * 0.25)] ?? mean;
    const q3 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75))] ?? mean;
    iqr = Math.max(0, q3 - q1);
  }

  const robustSpread = iqr > 0 && std > 0 ? Math.min(std, iqr / 1.34) : std || iqr / 1.34;
  const silverman =
    robustSpread > 0 && valid.length > 1
      ? 1.06 * robustSpread * Math.pow(valid.length, -0.2)
      : range * 0.17;
  const bandwidth = Math.max(range * 0.085, Math.min(range * 0.23, silverman));

  // Evaluate density across xPct in [0, 100] where fare = cLow + ((pct - 2) / 96) * range
  const rawHeights: number[] = [];
  let maxD = 0;
  for (let i = 0; i <= ptsCount; i++) {
    const pct = (i / ptsCount) * 100;
    const fare = cLow + ((pct - 2) / 96) * range;
    let d = 0;
    if (valid.length > 0) {
      for (let j = 0; j < valid.length; j++) {
        const z = (fare - valid[j]) / bandwidth;
        d += Math.exp(-0.5 * z * z);
      }
      d /= valid.length;
    } else {
      const z = (fare - mean) / bandwidth;
      d = Math.exp(-0.5 * z * z);
    }
    // Gentle smooth taper at the outermost 4% edges so the curve settles gracefully onto the baseline
    let edgeWindow = 1;
    if (pct < 4) {
      const t = pct / 4;
      edgeWindow = t * t * (3 - 2 * t);
    } else if (pct > 96) {
      const t = (100 - pct) / 4;
      edgeWindow = t * t * (3 - 2 * t);
    }
    const val = d * edgeWindow;
    rawHeights.push(val);
    if (val > maxD) maxD = val;
  }

  const normHeights = rawHeights.map((v) => (maxD > 0 ? v / maxD : 0));

  const coords: Array<{ x: number; y: number }> = normHeights.map((h, i) => {
    const x = (i / ptsCount) * CURVE_SVG_W;
    const y = CURVE_BASELINE_Y - h * CURVE_USABLE_H;
    return { x, y };
  });

  // Build smooth quadratic midpoint SVG path
  let linePath = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  for (let i = 1; i < coords.length - 1; i++) {
    const midX = (coords[i].x + coords[i + 1].x) / 2;
    const midY = (coords[i].y + coords[i + 1].y) / 2;
    linePath += ` Q ${coords[i].x.toFixed(2)} ${coords[i].y.toFixed(2)} ${midX.toFixed(2)} ${midY.toFixed(2)}`;
  }
  const last = coords[coords.length - 1];
  linePath += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;

  const areaPath = `${linePath} L ${CURVE_SVG_W} ${CURVE_BASELINE_Y} L 0 ${CURVE_BASELINE_Y} Z`;

  const heightAtPct = (pct: number): number => {
    const clamped = Math.max(0, Math.min(100, pct));
    const exactIdx = (clamped / 100) * ptsCount;
    const lo = Math.floor(exactIdx);
    const hi = Math.min(ptsCount, lo + 1);
    const frac = exactIdx - lo;
    return normHeights[lo] * (1 - frac) + normHeights[hi] * frac;
  };

  return { areaPath, linePath, heightAtPct };
}

export const TargetSurveillanceBox: React.FC<TargetSurveillanceBoxProps> = ({
  route,
  activeCabin,
  availableCabins = CABIN_ORDER,
  displayHorizon,
  vaultObservations = [],
  bagPricingConfig = DEFAULT_BAG_PRICING_CONFIG,
  onCabinChange,
  onUpdateTargetFare,
  onUpdateTargetDates,
  onAutoAnchorTarget,
  onResetAll,
}) => {
  const effectiveHorizon = displayHorizon ?? route.horizon;
  const isSandbox = isSeedRoute(route);
  const svgUid = useId().replace(/:/g, '');
  const [hoverCurvePct, setHoverCurvePct] = useState<number | null>(null);
  const [isResetArmed, setIsResetArmed] = useState(false);
  const [isCabinSelectOpen, setIsCabinSelectOpen] = useState(false);
  const [isTierSelectOpen, setIsTierSelectOpen] = useState(false);
  const [isDateSelectOpen, setIsDateSelectOpen] = useState(false);
  // Independent local fare-tier, bag & card-perk controls (Option A: All Tiers default)
  const [zurgCheckedBags, setZurgCheckedBags] = useState<CheckedBagOption>(1);
  const [zurgApplyPerks, setZurgApplyPerks] = useState<boolean>(true);
  const [zurgFareTierFilter, setZurgFareTierFilter] = useState<FareTierFilter>('all');

  useEffect(() => {
    setZurgCheckedBags(1);
    setZurgApplyPerks(true);
    setZurgFareTierFilter('all');
    setIsTierSelectOpen(false);
    setIsResetArmed(false);
  }, [route.id]);

  // Auto-disarm 2-tap Reset button after 3.2 seconds
  useEffect(() => {
    if (!isResetArmed) return;
    const timer = window.setTimeout(() => setIsResetArmed(false), 3200);
    return () => window.clearTimeout(timer);
  }, [isResetArmed]);

  // Reset fare tier filter to All Tiers when primary cabin changes
  useEffect(() => {
    setZurgFareTierFilter('all');
    setIsTierSelectOpen(false);
  }, [activeCabin]);

  const handleCycleBags = () => {
    setZurgCheckedBags((prev) => (prev === 1 ? 2 : prev === 2 ? 0 : 1));
  };

  const zurgBagCfg: BagPricingConfig = useMemo(
    () => ({
      checkedBags: zurgCheckedBags,
      applyCardPerks: zurgApplyPerks,
      perks: bagPricingConfig.perks,
      fareTierFilter: zurgFareTierFilter,
    }),
    [zurgCheckedBags, zurgApplyPerks, zurgFareTierFilter, bagPricingConfig.perks]
  );

  const cabinSelectRef = useOutsideClick<HTMLDivElement>(isCabinSelectOpen, () =>
    setIsCabinSelectOpen(false)
  );
  const tierSelectRef = useOutsideClick<HTMLDivElement>(isTierSelectOpen, () =>
    setIsTierSelectOpen(false)
  );
  const dateSelectRef = useOutsideClick<HTMLDivElement>(isDateSelectOpen, () =>
    setIsDateSelectOpen(false)
  );
  const resetBtnRef = useOutsideClick<HTMLButtonElement>(isResetArmed, () =>
    setIsResetArmed(false)
  );

  useEffect(() => {
    if (!isDateSelectOpen && !isTierSelectOpen && !isCabinSelectOpen && !isResetArmed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsDateSelectOpen(false);
        setIsTierSelectOpen(false);
        setIsCabinSelectOpen(false);
        setIsResetArmed(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isDateSelectOpen, isTierSelectOpen, isCabinSelectOpen, isResetArmed]);

  // Synthetic AeroFlux fallback trajectory
  const syntheticPoints = useMemo(
    () => generateCabinSpecificTrajectory(route, activeCabin),
    [route, activeCabin]
  );

  // Matching live Scrooge Grotto observations for this POOH + activeCabin (chronological ascending)
  const matchingLiveObs = useMemo(() => {
    if (isSeedRoute(route) || !vaultObservations || vaultObservations.length === 0) return [];
    const baseCabin = route.cabin || 'economy';
    const filtered = vaultObservations.filter((obs) => {
      if (obs.mode !== 'live') return false;
      const matchesPooh =
        (route.poohtraxId && obs.poohtraxId === route.poohtraxId) ||
        (route.agentRouteId && obs.agentRouteId === route.agentRouteId) ||
        (!route.poohtraxId && !route.agentRouteId && obs.routeId === route.id);
      if (!matchesPooh) return false;
      return (obs.cabin || baseCabin) === activeCabin;
    });
    filtered.sort((a, b) =>
      (a.observedAt || a.createdAt || '').localeCompare(b.observedAt || b.createdAt || '')
    );
    return filtered;
  }, [route, activeCabin, vaultObservations]);

  // Distinct Fare Tiers actually observed across live Hunnys for this POOH + activeCabin
  const presentFareTiers = useMemo<FareTier[]>(() => {
    const found = new Set<FareTier>();
    for (const obs of matchingLiveObs) {
      const obsTier = normalizeFareTier(obs.fareTier, obs.fareClass);
      if (obsTier) found.add(obsTier);
      if (Array.isArray(obs.windowDateMatrix)) {
        for (const e of obs.windowDateMatrix) {
          const et = normalizeFareTier(e.fareTier, e.fareClass);
          if (et) found.add(et);
          if (Array.isArray(e.candidates)) {
            for (const c of e.candidates) {
              const ct = normalizeFareTier(c.fareTier, c.fareClass);
              if (ct) found.add(ct);
            }
          }
        }
      }
    }
    return FARE_TIER_ORDER.filter((t) => found.has(t));
  }, [matchingLiveObs]);

  const compatibleTierOptions = useMemo(
    () => getCabinCompatibleFareTiers(activeCabin, presentFareTiers),
    [activeCabin, presentFareTiers]
  );

  // Check if a given tier filter has real observed data (always unlocked on QA Sandbox)
  const isTierFilterAvailable = useMemo(() => {
    const map = new Map<FareTierFilter, boolean>();
    const hasLiveObs = matchingLiveObs.length > 0;
    const hasNonBasic = presentFareTiers.some((t) => t !== 'Basic');

    for (const opt of compatibleTierOptions) {
      if (isSandbox) {
        map.set(opt.filter, true);
      } else if (opt.filter === 'all') {
        map.set(opt.filter, true);
      } else if (!hasLiveObs) {
        map.set(opt.filter, false);
      } else if (opt.filter === 'standard_plus') {
        map.set(opt.filter, hasNonBasic);
      } else {
        map.set(opt.filter, presentFareTiers.includes(opt.filter));
      }
    }
    return map;
  }, [compatibleTierOptions, isSandbox, matchingLiveObs.length, presentFareTiers]);

  // Guard against stale/incompatible tier filter if live observations refresh
  useEffect(() => {
    const isCompatible = compatibleTierOptions.some((o) => o.filter === zurgFareTierFilter);
    const isAvailable = isTierFilterAvailable.get(zurgFareTierFilter) ?? false;
    if (!isCompatible || !isAvailable) {
      setZurgFareTierFilter('all');
    }
  }, [compatibleTierOptions, isTierFilterAvailable, zurgFareTierFilter]);

  const activeTierOption = useMemo(
    () =>
      compatibleTierOptions.find((o) => o.filter === zurgFareTierFilter) ||
      compatibleTierOptions[0],
    [compatibleTierOptions, zurgFareTierFilter]
  );

  // Build selectable date options from latest windowDateMatrix (fare-tier + bag + perk aware)
  const windowDateOptions: WindowDateOption[] = useMemo(() => {
    const latestWithMatrix = [...matchingLiveObs]
      .reverse()
      .find((o) => Array.isArray(o.windowDateMatrix) && o.windowDateMatrix.length > 0);

    if (latestWithMatrix && latestWithMatrix.windowDateMatrix) {
      const sortedEntries = [...latestWithMatrix.windowDateMatrix].sort((a, b) =>
        a.depDate.localeCompare(b.depDate)
      );
      const fallbackFx = latestWithMatrix.fxToUsd ?? 0.7;
      const rawItems = sortedEntries.map((entry) => {
        const resolved = pickBestCandidateForDate(entry, zurgBagCfg, route.currency, fallbackFx);
        const total = resolved.pricing.totalPrice;
        const allowed = zurgFareTierFilter === 'all' || resolved.matchedTierFilter;
        return {
          iso: entry.depDate,
          fare: allowed && Number.isFinite(total) && total > 0 ? Math.round(total) : null,
        };
      });
      let bestFare = Infinity;
      let bestIso = '';
      for (const item of rawItems) {
        if (item.fare !== null && item.fare < bestFare) {
          bestFare = item.fare;
          bestIso = item.iso;
        }
      }
      return rawItems.map((item) => ({
        iso: item.iso,
        weekday: formatWeekday(item.iso),
        shortLabel: formatShortMonthDay(item.iso),
        fare: item.fare,
        isEarliestBest: item.iso === bestIso,
      }));
    }

    // Fallback for QA Sandbox or non-window POOHs
    const start = parseLocalIso(route.depDate || toIsoDate(new Date()));
    const count = Math.max(1, Math.min(31, effectiveHorizon));
    const sandboxMult = isSandbox ? getSandboxTierMultiplier(activeCabin, zurgFareTierFilter) : 1;
    const items: { iso: string; fare: number | null }[] = [];
    for (let i = 0; i < count; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const pt = syntheticPoints[i];
      items.push({
        iso: toIsoDate(d),
        fare: Number.isFinite(pt) ? Math.round(pt * sandboxMult) : null,
      });
    }
    let bestFare = Infinity;
    let bestIso = '';
    for (const item of items) {
      if (item.fare !== null && item.fare < bestFare) {
        bestFare = item.fare;
        bestIso = item.iso;
      }
    }
    return items.map((item) => ({
      iso: item.iso,
      weekday: formatWeekday(item.iso),
      shortLabel: formatShortMonthDay(item.iso),
      fare: item.fare,
      isEarliestBest: item.iso === bestIso,
    }));
  }, [
    matchingLiveObs,
    route.currency,
    route.depDate,
    effectiveHorizon,
    syntheticPoints,
    zurgBagCfg,
    zurgFareTierFilter,
    isSandbox,
    activeCabin,
  ]);

  const validWindowIsoSet = useMemo(
    () => new Set(windowDateOptions.map((o) => o.iso)),
    [windowDateOptions]
  );

  // Selected target dates scoped to currently available window dates
  const selectedTargetDates = useMemo(() => {
    if (!Array.isArray(route.targetDates) || route.targetDates.length === 0) return [];
    const cleaned = route.targetDates.filter((d) => validWindowIsoSet.has(d));
    return Array.from(new Set(cleaned)).sort();
  }, [route.targetDates, validWindowIsoSet]);

  const selectedDateSet = useMemo(
    () => new Set(selectedTargetDates),
    [selectedTargetDates]
  );

  const handleToggleDate = (iso: string) => {
    if (!onUpdateTargetDates) return;
    const next = new Set(selectedTargetDates);
    if (next.has(iso)) next.delete(iso);
    else next.add(iso);
    onUpdateTargetDates(Array.from(next).sort());
  };

  const handleClearDates = () => {
    if (!onUpdateTargetDates) return;
    if (selectedTargetDates.length > 0) {
      onUpdateTargetDates([]);
    }
  };

  // Current lowest fare hint per compatible tier option (scoped to selected dates + active bags/perks)
  const tierPreviewFares = useMemo<Partial<Record<FareTierFilter, number>>>(() => {
    const previews: Partial<Record<FareTierFilter, number>> = {};
    const hasTargetDates = selectedTargetDates.length > 0;

    if (matchingLiveObs.length > 0) {
      for (const opt of compatibleTierOptions) {
        if (!isTierFilterAvailable.get(opt.filter)) continue;
        const cfgForTier: BagPricingConfig = {
          checkedBags: zurgCheckedBags,
          applyCardPerks: zurgApplyPerks,
          perks: bagPricingConfig.perks,
          fareTierFilter: opt.filter,
        };
        // Walk newest-to-oldest Hunny so each tier reflects its latest observed low in scope
        for (let i = matchingLiveObs.length - 1; i >= 0; i--) {
          const obs = matchingLiveObs[i];
          const fallbackFx = obs.fxToUsd ?? 0.7;
          if (Array.isArray(obs.windowDateMatrix) && obs.windowDateMatrix.length > 0) {
            const relevant = hasTargetDates
              ? obs.windowDateMatrix.filter((e) => selectedDateSet.has(e.depDate))
              : obs.windowDateMatrix;
            const prices = relevant
              .map((e) => pickBestCandidateForDate(e, cfgForTier, route.currency, fallbackFx))
              .filter((r) => opt.filter === 'all' || r.matchedTierFilter)
              .map((r) => r.pricing.totalPrice)
              .filter((v) => Number.isFinite(v) && v > 0);
            if (prices.length > 0) {
              previews[opt.filter] = Math.round(Math.min(...prices));
              break;
            }
          } else if (!hasTargetDates) {
            const adj = computeObservationBagAdjustedFare(obs, cfgForTier, route.currency);
            if (Number.isFinite(adj.price) && adj.price > 0 && (opt.filter === 'all' || adj.matchedTierFilter)) {
              previews[opt.filter] = Math.round(adj.price);
              break;
            }
          }
        }
      }
      return previews;
    }

    if (isSandbox) {
      const start = parseLocalIso(route.depDate || toIsoDate(new Date()));
      const count = Math.max(1, Math.min(31, effectiveHorizon));
      const basePts: number[] = [];
      for (let i = 0; i < count; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        const iso = toIsoDate(d);
        if (hasTargetDates && !selectedDateSet.has(iso)) continue;
        const pt = syntheticPoints[i];
        if (Number.isFinite(pt) && pt > 0) basePts.push(pt);
      }
      const refBase =
        basePts.length > 0
          ? hasTargetDates
            ? Math.min(...basePts)
            : basePts[0]
          : syntheticPoints[0] || route.currentPrice;
      for (const opt of compatibleTierOptions) {
        previews[opt.filter] = Math.round(
          refBase * getSandboxTierMultiplier(activeCabin, opt.filter)
        );
      }
    }

    return previews;
  }, [
    matchingLiveObs,
    compatibleTierOptions,
    isTierFilterAvailable,
    selectedTargetDates.length,
    selectedDateSet,
    zurgCheckedBags,
    zurgApplyPerks,
    bagPricingConfig.perks,
    route.currency,
    route.depDate,
    route.currentPrice,
    effectiveHorizon,
    syntheticPoints,
    isSandbox,
    activeCabin,
  ]);

  // Dynamic "No Basic" sweep verdict: detects if Extra or Refundable beats/replaces Standard under active dates + bags + perks
  const noBasicVerdict = useMemo<{
    isUpset: boolean;
    label: string;
    tooltip: string;
  } | null>(() => {
    if (zurgFareTierFilter !== 'standard_plus') return null;

    const hasTargetDates = selectedTargetDates.length > 0;
    const bagNote =
      zurgCheckedBags === 0
        ? 'Base (0 bags)'
        : `${zurgCheckedBags} bag${zurgCheckedBags > 1 ? 's' : ''}${zurgApplyPerks ? ' + Card Perks' : ''}`;

    const latestWithMatrix = [...matchingLiveObs]
      .reverse()
      .find((o) => Array.isArray(o.windowDateMatrix) && o.windowDateMatrix.length > 0);

    if (latestWithMatrix && latestWithMatrix.windowDateMatrix) {
      const fallbackFx = latestWithMatrix.fxToUsd ?? 0.7;
      const relevant = hasTargetDates
        ? latestWithMatrix.windowDateMatrix.filter((e) => selectedDateSet.has(e.depDate))
        : latestWithMatrix.windowDateMatrix;

      const noBasicCfg: BagPricingConfig = {
        checkedBags: zurgCheckedBags,
        applyCardPerks: zurgApplyPerks,
        perks: bagPricingConfig.perks,
        fareTierFilter: 'standard_plus',
      };
      const standardOnlyCfg: BagPricingConfig = {
        checkedBags: zurgCheckedBags,
        applyCardPerks: zurgApplyPerks,
        perks: bagPricingConfig.perks,
        fareTierFilter: 'Standard',
      };

      const noBasicWinners = relevant
        .map((e) => pickBestCandidateForDate(e, noBasicCfg, route.currency, fallbackFx))
        .filter((r) => r.matchedTierFilter && Number.isFinite(r.pricing.totalPrice) && r.pricing.totalPrice > 0)
        .sort((a, b) => a.pricing.totalPrice - b.pricing.totalPrice);

      const standardWinners = relevant
        .map((e) => pickBestCandidateForDate(e, standardOnlyCfg, route.currency, fallbackFx))
        .filter((r) => r.matchedTierFilter && Number.isFinite(r.pricing.totalPrice) && r.pricing.totalPrice > 0)
        .sort((a, b) => a.pricing.totalPrice - b.pricing.totalPrice);

      const topNoBasic = noBasicWinners[0];
      const topStandard = standardWinners[0];

      if (topNoBasic) {
        const winTier = normalizeFareTier(topNoBasic.winner.fareTier, topNoBasic.winner.fareClass);
        const winPrice = Math.round(topNoBasic.pricing.totalPrice);
        const stdPrice = topStandard ? Math.round(topStandard.pricing.totalPrice) : null;

        if (winTier === 'Extra' || winTier === 'Refundable') {
          const fareName =
            topNoBasic.winner.fareClass &&
            topNoBasic.winner.fareClass.toLowerCase() !== winTier.toLowerCase()
              ? topNoBasic.winner.fareClass
              : winTier;
          const winnerDesc = `${topNoBasic.winner.carrierCode} ${fareName}`;
          const tierEmoji = getFareTierFilterEmoji(winTier);

          if (stdPrice === null) {
            return {
              isUpset: true,
              label: `${tierEmoji} Standard unavailable — ${winnerDesc} ($${winPrice}) steps in!`,
              tooltip: `No Standard fares found on your scoped date(s) under ${bagNote}. No Basic surfaced ${winnerDesc} (${winTier}) at $${winPrice} ${route.currency}.`,
            };
          }
          const savings = stdPrice - winPrice;
          if (savings > 0) {
            return {
              isUpset: true,
              label: `${tierEmoji} Upset: ${winnerDesc} ($${winPrice}) beats Standard ($${stdPrice}) — saves $${savings}!`,
              tooltip: `With ${bagNote}, ${winnerDesc} (${winTier}) comes out $${savings} ${route.currency} cheaper than the lowest Standard fare ($${stdPrice} ${route.currency}).`,
            };
          }
          return {
            isUpset: true,
            label: `${tierEmoji} Free upgrade: ${winnerDesc} ($${winPrice}) ties Standard!`,
            tooltip: `With ${bagNote}, ${winnerDesc} (${winTier}) matches the lowest Standard fare ($${stdPrice} ${route.currency}) with better tier perks.`,
          };
        }

        return {
          isUpset: false,
          label: '👑 Standard holds the crown! 👑',
          tooltip: `No Basic sweep checked Extra & Refundable under ${bagNote} — Standard ($${winPrice} ${route.currency}) is still the cheapest non-Basic fare.`,
        };
      }
    }

    // Fallback (QA Sandbox or live obs without windowDateMatrix)
    return {
      isUpset: false,
      label: '👑 Standard holds the crown! 👑',
      tooltip: `No Basic sweep checked Extra & Refundable under ${bagNote} — Standard is still the cheapest non-Basic fare.`,
    };
  }, [
    zurgFareTierFilter,
    selectedTargetDates.length,
    selectedDateSet,
    zurgCheckedBags,
    zurgApplyPerks,
    bagPricingConfig.perks,
    matchingLiveObs,
    route.currency,
  ]);

  // Real Scrooge Grotto scoped metrics (bag + card-perk aware) vs AeroFlux fallback
  const scopedMetrics = useMemo(() => {
    const hasTargetDates = selectedTargetDates.length > 0;

    if (matchingLiveObs.length > 0) {
      const pullMins: number[] = [];
      const allScopedFares: number[] = [];
      const fallbackPullMins: number[] = [];
      const fallbackScopedFares: number[] = [];

      for (const obs of matchingLiveObs) {
        const fallbackFx = obs.fxToUsd ?? 0.7;
        if (Array.isArray(obs.windowDateMatrix) && obs.windowDateMatrix.length > 0) {
          const relevant = hasTargetDates
            ? obs.windowDateMatrix.filter((e) => selectedDateSet.has(e.depDate))
            : obs.windowDateMatrix;
          const resolvedList = relevant.map((e) =>
            pickBestCandidateForDate(e, zurgBagCfg, route.currency, fallbackFx)
          );
          const strictlyMatched = resolvedList
            .filter((r) => zurgFareTierFilter === 'all' || r.matchedTierFilter)
            .map((r) => r.pricing.totalPrice)
            .filter((v) => Number.isFinite(v) && v > 0);
          if (strictlyMatched.length > 0) {
            pullMins.push(Math.min(...strictlyMatched));
            allScopedFares.push(...strictlyMatched);
          }
          const anyPriced = resolvedList
            .map((r) => r.pricing.totalPrice)
            .filter((v) => Number.isFinite(v) && v > 0);
          if (anyPriced.length > 0) {
            fallbackPullMins.push(Math.min(...anyPriced));
            fallbackScopedFares.push(...anyPriced);
          }
        } else if (!hasTargetDates) {
          const adj = computeObservationBagAdjustedFare(obs, zurgBagCfg, route.currency);
          if (Number.isFinite(adj.price) && adj.price > 0) {
            if (zurgFareTierFilter === 'all' || adj.matchedTierFilter) {
              pullMins.push(adj.price);
              allScopedFares.push(adj.price);
            }
            fallbackPullMins.push(adj.price);
            fallbackScopedFares.push(adj.price);
          }
        }
      }

      const activePullMins = pullMins.length > 0 ? pullMins : fallbackPullMins;
      const activeScopedFares = allScopedFares.length > 0 ? allScopedFares : fallbackScopedFares;
      const didFallbackTier = zurgFareTierFilter !== 'all' && pullMins.length === 0 && fallbackPullMins.length > 0;

      if (activePullMins.length > 0 && activeScopedFares.length > 0) {
        const currentPrice = Math.round(activePullMins[activePullMins.length - 1]);
        const rawMin = Math.min(...activeScopedFares);
        const rawMax = Math.max(...activeScopedFares);

        // Give a crisp visual span if all pulls for a single date were identical
        let cLow = Math.round(rawMin);
        let cHigh = Math.round(rawMax);
        if (cHigh - cLow < 10) {
          const pad = Math.max(10, Math.round(currentPrice * 0.08));
          cLow = Math.max(1, Math.round(rawMin - pad));
          cHigh = Math.round(rawMax + pad);
        }

        const sortedFares = [...activeScopedFares].sort((a, b) => a - b);
        const p10 = Math.round(
          sortedFares[Math.floor(sortedFares.length * 0.1)] ?? currentPrice
        );
        const p25 = Math.round(
          sortedFares[Math.floor(sortedFares.length * 0.25)] ?? currentPrice
        );
        const p75 = Math.round(
          sortedFares[Math.min(sortedFares.length - 1, Math.floor(sortedFares.length * 0.75))] ??
            currentPrice
        );
        const midIdx = Math.floor(sortedFares.length / 2);
        const medianFare = Math.round(
          sortedFares.length % 2 === 1
            ? sortedFares[midIdx]
            : (sortedFares[midIdx - 1] + sortedFares[midIdx]) / 2
        );
        const avgFare = Math.round(
          activeScopedFares.reduce((sum, v) => sum + v, 0) / activeScopedFares.length
        );

        const windowPill = hasTargetDates
          ? summarizeSelectedDates(selectedTargetDates, true)
          : `${effectiveHorizon}-Day Window`;
        const hunnyPill = `${activePullMins.length} Hunny${activePullMins.length === 1 ? '' : 's'}`;

        return {
          currentPrice,
          cLow,
          cHigh,
          p10,
          p25,
          p75,
          medianFare,
          avgFare,
          samples: activeScopedFares,
          windowPill,
          hunnyPill,
          didFallbackTier,
          isRealVault: true,
        };
      }
    }

    // Fallback: QA Sandbox or unlinked route without live vault pulls
    const baseCabin = route.cabin || 'economy';
    const mult = CABIN_MULTIPLIER[activeCabin] / CABIN_MULTIPLIER[baseCabin];
    const sandboxTierMult = isSandbox
      ? getSandboxTierMultiplier(activeCabin, zurgFareTierFilter)
      : 1;
    const tierAdjustedSynthetic = syntheticPoints.map((p) => p * sandboxTierMult);
    const scopedSynthetic = hasTargetDates
      ? windowDateOptions
          .filter((o) => selectedDateSet.has(o.iso) && o.fare !== null)
          .map((o) => o.fare as number)
      : tierAdjustedSynthetic;
    const pts = scopedSynthetic.length > 0 ? scopedSynthetic : tierAdjustedSynthetic;
    const currentPrice = hasTargetDates
      ? Math.round(Math.min(...pts))
      : Math.round(pts[0] || route.currentPrice * mult * sandboxTierMult);
    const maxVal = Math.max(...pts);
    const minVal = Math.min(...pts);
    const cHigh = Math.ceil(maxVal * 1.1);
    const cLow = Math.max(1, Math.floor(minVal * 0.9));
    const sorted = [...pts].sort((a, b) => a - b);
    const p10 = Math.round(sorted[Math.floor(sorted.length * 0.1)] ?? currentPrice);
    const p25 = Math.round(sorted[Math.floor(sorted.length * 0.25)] ?? currentPrice);
    const p75 = Math.round(
      sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75))] ?? currentPrice
    );
    const midIdx = Math.floor(sorted.length / 2);
    const medianFare = Math.round(
      sorted.length % 2 === 1
        ? sorted[midIdx]
        : (sorted[midIdx - 1] + sorted[midIdx]) / 2
    );
    const avgFare = Math.round(pts.reduce((sum, v) => sum + v, 0) / Math.max(1, pts.length));
    const windowPill = hasTargetDates
      ? summarizeSelectedDates(selectedTargetDates, true)
      : `${effectiveHorizon}-Day Window`;

    return {
      currentPrice,
      cLow,
      cHigh,
      p10,
      p25,
      p75,
      medianFare,
      avgFare,
      samples: pts,
      windowPill,
      hunnyPill: '0 Hunnys',
      didFallbackTier: false,
      isRealVault: false,
    };
  }, [
    matchingLiveObs,
    selectedTargetDates,
    selectedDateSet,
    route.currency,
    route.cabin,
    route.currentPrice,
    activeCabin,
    effectiveHorizon,
    windowDateOptions,
    syntheticPoints,
    zurgBagCfg,
    zurgFareTierFilter,
    isSandbox,
  ]);

  const effectiveCurrentPrice = scopedMetrics.currentPrice;
  const cLow = scopedMetrics.cLow;
  const cHigh = scopedMetrics.cHigh;
  const cRange = Math.max(1, cHigh - cLow);

  const kdeCurve = useMemo(
    () => buildKdeCurve(scopedMetrics.samples, cLow, cHigh),
    [scopedMetrics.samples, cLow, cHigh]
  );

  const currentTarget = route.targetFares?.[activeCabin];
  const [inputValue, setInputValue] = useState<string>(
    currentTarget !== undefined ? currentTarget.toString() : ''
  );

  // Synchronize input value when active cabin or route.targetFares changes
  useEffect(() => {
    const val = route.targetFares?.[activeCabin];
    setInputValue(val !== undefined ? val.toString() : '');
  }, [activeCabin, route.targetFares]);

  // Commit value only on explicit Enter or blur (no toasts per keystroke!)
  const handleCommit = () => {
    const trimmed = inputValue.trim();
    if (trimmed === '') {
      if (currentTarget !== undefined) {
        onUpdateTargetFare(activeCabin, undefined);
      }
      return;
    }
    const parsed = parseFloat(trimmed);
    if (!isNaN(parsed) && parsed > 0) {
      const rounded = Math.round(parsed);
      if (rounded !== currentTarget) {
        onUpdateTargetFare(activeCabin, rounded);
      }
    } else {
      // Revert if invalid
      setInputValue(currentTarget !== undefined ? currentTarget.toString() : '');
    }
  };

  const handleClearTarget = () => {
    setInputValue('');
    if (currentTarget !== undefined) {
      onUpdateTargetFare(activeCabin, undefined);
    }
  };

  const trimmedTargetInput = inputValue.trim();
  const isTargetSavedUntouched =
    currentTarget !== undefined && trimmedTargetInput === String(currentTarget);
  const showTargetCommitBtn =
    !isTargetSavedUntouched && (trimmedTargetInput !== '' || currentTarget !== undefined);

  const delta = currentTarget !== undefined ? effectiveCurrentPrice - currentTarget : null;
  const isTargetMet = delta !== null && delta <= 0;
  const pctDelta =
    currentTarget && currentTarget > 0
      ? Math.round((Math.abs(delta!) / currentTarget) * 100)
      : 0;

  const mapFareToGaugePct = (fare: number): number => {
    const ratio = Math.max(0, Math.min(1, (fare - cLow) / cRange));
    return 2 + ratio * 96;
  };

  let percent = mapFareToGaugePct(effectiveCurrentPrice);
  let percentTarget: number | null =
    currentTarget !== undefined ? mapFareToGaugePct(currentTarget) : null;

  // Preserve strict left/right visual ordering whenever fares differ (even by $1 or past bounds)
  if (percentTarget !== null && currentTarget !== undefined) {
    const minVisualGap = 1.6;
    if (currentTarget > effectiveCurrentPrice && percentTarget < percent + minVisualGap) {
      if (percent + minVisualGap <= 98.5) {
        percentTarget = percent + minVisualGap;
      } else {
        percentTarget = 98.5;
        percent = Math.max(1.5, percentTarget - minVisualGap);
      }
    } else if (currentTarget < effectiveCurrentPrice && percentTarget > percent - minVisualGap) {
      if (percent - minVisualGap >= 1.5) {
        percentTarget = percent - minVisualGap;
      } else {
        percentTarget = 1.5;
        percent = Math.min(98.5, percentTarget + minVisualGap);
      }
    }
  }

  let pillLabel = '';
  if (delta !== null) {
    if (delta === 0) {
      pillLabel = '🎯 ON TARGET ($0)';
    } else if (isTargetMet) {
      pillLabel = `-$${Math.abs(delta)} (-${pctDelta}%) from 🎯`;
    } else {
      pillLabel = `+$${delta} (+${pctDelta}%) from 🎯`;
    }
  }

  const dateTriggerLabel =
    selectedTargetDates.length === 0
      ? `📅 Window (${windowDateOptions.length}d)`
      : `🎯 ${summarizeSelectedDates(selectedTargetDates, false)}`;

  // Safe default cabin fallback: Economy if tracked on this POOH, otherwise lowest available cabin
  const defaultCabin: CabinClass = availableCabins.includes('economy')
    ? 'economy'
    : availableCabins[0] || 'economy';

  const isZurgDirty =
    activeCabin !== defaultCabin ||
    zurgFareTierFilter !== 'all' ||
    selectedTargetDates.length > 0 ||
    currentTarget !== undefined ||
    inputValue.trim() !== '' ||
    route.targetFares?.[defaultCabin] !== undefined ||
    zurgCheckedBags !== 1 ||
    !zurgApplyPerks;

  const handleResetClick = () => {
    if (!isResetArmed) {
      setIsResetArmed(true);
      return;
    }
    setIsResetArmed(false);
    setIsCabinSelectOpen(false);
    setIsTierSelectOpen(false);
    setIsDateSelectOpen(false);
    setZurgFareTierFilter('all');
    setZurgCheckedBags(1);
    setZurgApplyPerks(true);
    setInputValue('');
    if (onResetAll) {
      onResetAll(defaultCabin);
    } else {
      if (activeCabin !== defaultCabin) onCabinChange(defaultCabin);
      if (currentTarget !== undefined) onUpdateTargetFare(activeCabin, undefined);
      if (selectedTargetDates.length > 0 && onUpdateTargetDates) onUpdateTargetDates([]);
    }
  };

  return (
    <div className="panel target-surveillance-panel" id="panel-target-surveillance" style={{ paddingBottom: '12px' }}>
      {/* Row 1: Middle-aligned Title with Symmetrical Water Pistol Emojis + Top-Right 2-Tap Reset Button */}
      <div
        style={{
          position: 'relative',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          marginBottom: '8px',
          width: '100%',
          minHeight: '24px',
        }}
      >
        <div
          className="panel-title"
          style={{
            margin: 0,
            textAlign: 'center',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
          }}
        >
          <span>🔫</span>
          <span>Zurgulate</span>
          <span style={{ display: 'inline-block', transform: 'scaleX(-1)' }}>🔫</span>
        </div>

        {(isZurgDirty || isResetArmed) && (
          <button
            ref={resetBtnRef}
            type="button"
            id="btn-zurg-reset-all"
            className={`zurg-reset-btn${isResetArmed ? ' is-armed' : ' is-dirty'}`}
            onClick={handleResetClick}
            title={
              isResetArmed
                ? 'Click again to confirm resetting all Zurgulate settings to defaults'
                : `Reset Zurgulate to defaults (${CABIN_LABELS[defaultCabin]} • All Tiers • Window • No Target • 1 Bag • Card Perks ON)`
            }
            aria-label="Reset Zurgulate to defaults"
          >
            {isResetArmed ? (
              'Reset?'
            ) : (
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                style={{ display: 'block' }}
              >
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            )}
          </button>
        )}
      </div>

      <div className="form-row" style={{ alignItems: 'center', gap: '8px' }}>
        {/* Left Column: Cabin Selector + Cabin-Compatible Fare Tier Dropdown + Target Date(s) Picker */}
        <div style={{ flex: '1.15', display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
          <div
            ref={cabinSelectRef}
            className={`custom-select ${isCabinSelectOpen ? 'open' : ''}`}
            id="cs-target-cabin"
          >
            <div
              className="custom-select-trigger custom-select-trigger-centered"
              style={{ height: '34px', fontSize: '12px', fontWeight: 700, padding: '4px 8px' }}
              onClick={() => {
                setIsCabinSelectOpen(!isCabinSelectOpen);
                setIsTierSelectOpen(false);
                setIsDateSelectOpen(false);
              }}
            >
              <span className="c-text">{formatCabinDisplay(activeCabin)}</span>
              <span className="c-arrow">▼</span>
            </div>
            {isCabinSelectOpen && (
              <div className="custom-select-options" style={{ display: 'block', zIndex: 110 }}>
                {CABIN_ORDER.map((c) => {
                  const isAvailable = availableCabins.includes(c);
                  return (
                    <div
                      key={c}
                      className={`custom-option ${activeCabin === c ? 'selected' : ''} ${!isAvailable ? 'unavailable' : ''}`}
                      aria-disabled={!isAvailable}
                      title={!isAvailable ? getUnavailableCabinTooltip(c) : undefined}
                      onClick={() => {
                        if (!isAvailable) return;
                        onCabinChange(c);
                        setIsCabinSelectOpen(false);
                      }}
                      style={{ fontSize: '12px', padding: '6px 10px' }}
                    >
                      {formatCabinDisplay(c)}
                      {isAvailable && route.targetFares?.[c] && (
                        <span style={{ fontSize: '10px', opacity: 0.8, marginLeft: '6px' }}>
                          (${route.targetFares[c]})
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Cabin-Compatible Fare Tier Ladder Dropdown */}
          <div
            ref={tierSelectRef}
            className={`custom-select ${isTierSelectOpen ? 'open' : ''}`}
            id="cs-target-tier"
          >
            <div
              className="custom-select-trigger custom-select-trigger-centered"
              style={{
                height: '32px',
                fontSize: '12px',
                fontWeight: 700,
                padding: '4px 8px',
                borderColor: zurgFareTierFilter !== 'all' ? 'var(--accent)' : undefined,
              }}
              title={`Fare Tier Ladder (${CABIN_LABELS[activeCabin]}): ${activeTierOption.description}`}
              onClick={() => {
                setIsTierSelectOpen(!isTierSelectOpen);
                setIsCabinSelectOpen(false);
                setIsDateSelectOpen(false);
              }}
            >
              <span className="c-text" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {activeTierOption.emoji} {activeTierOption.shortLabel}
              </span>
              <span className="c-arrow">▼</span>
            </div>
            {isTierSelectOpen && (
              <div className="custom-select-options" style={{ display: 'block', zIndex: 110, maxHeight: '260px' }}>
                {compatibleTierOptions.map((opt, idx) => {
                  const prevOpt = idx > 0 ? compatibleTierOptions[idx - 1] : null;
                  const showDivider = prevOpt !== null && prevOpt.group !== opt.group;
                  const isAvailable = isTierFilterAvailable.get(opt.filter) ?? false;
                  const previewFare = tierPreviewFares[opt.filter];
                  return (
                    <React.Fragment key={opt.filter}>
                      {showDivider && <div className="zurg-tier-divider" role="separator" />}
                      <div
                        className={`custom-option ${zurgFareTierFilter === opt.filter ? 'selected' : ''} ${!isAvailable ? 'unavailable' : ''}`}
                        aria-disabled={!isAvailable}
                        title={!isAvailable ? `No TRAX for ${opt.shortLabel}!` : opt.description}
                        onClick={() => {
                          if (!isAvailable) return;
                          setZurgFareTierFilter(opt.filter);
                          setIsTierSelectOpen(false);
                        }}
                        style={{ fontSize: '12px', padding: '6px 10px' }}
                      >
                        <span>
                          {opt.emoji} {opt.label}
                        </span>
                        {isAvailable && previewFare !== undefined && (
                          <span style={{ fontSize: '10px', opacity: 0.8, marginLeft: '6px' }}>
                            (${previewFare})
                          </span>
                        )}
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>

          {/* Target Date(s) Window Picker */}
          {onUpdateTargetDates && windowDateOptions.length > 0 && (
            <div
              ref={dateSelectRef}
              className={`custom-select ${isDateSelectOpen ? 'open' : ''}`}
              id="cs-target-dates"
            >
              <div
                className="custom-select-trigger custom-select-trigger-centered"
                style={{
                  height: '32px',
                  fontSize: '12px',
                  fontWeight: 700,
                  padding: '4px 8px',
                  borderColor: selectedTargetDates.length > 0 ? 'var(--accent)' : undefined,
                }}
                title={
                  selectedTargetDates.length > 0
                    ? `Window date filter: ${selectedTargetDates.map(formatMonthDayYear).join(', ')}`
                    : 'Filter Zurgulate curve & Tikimetry pins to specific departure date(s) in this sweep window'
                }
                onClick={() => {
                  setIsDateSelectOpen(!isDateSelectOpen);
                  setIsCabinSelectOpen(false);
                  setIsTierSelectOpen(false);
                }}
              >
                <span className="c-text" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {dateTriggerLabel}
                </span>
                <span className="c-arrow">▼</span>
              </div>

              {isDateSelectOpen && (() => {
                const earliestBestOpt = windowDateOptions.find((o) => o.isEarliestBest) || null;
                const plannedDepOpt = route.plannedDepDate
                  ? windowDateOptions.find((o) => o.iso === route.plannedDepDate) || null
                  : null;
                const isBestOnlySelected =
                  earliestBestOpt !== null &&
                  selectedTargetDates.length === 1 &&
                  selectedTargetDates[0] === earliestBestOpt.iso;
                const isPlannedOnlySelected =
                  plannedDepOpt !== null &&
                  selectedTargetDates.length === 1 &&
                  selectedTargetDates[0] === plannedDepOpt.iso;

                return (
                  <div className="zurg-date-popover" role="dialog" aria-label="Window Filter Dates">
                    <div className="zurg-date-popover-header">
                      <span className="zurg-date-popover-title">WINDOW DATE(S)</span>
                      {selectedTargetDates.length > 0 ? (
                        <button
                          type="button"
                          className="zurg-date-clear-btn"
                          onClick={handleClearDates}
                        >
                          Reset (Window)
                        </button>
                      ) : (
                        <span className="zurg-date-popover-hint">Pick 1 or range</span>
                      )}
                    </div>

                    {(earliestBestOpt || plannedDepOpt) && (
                      <div className="zurg-date-shortcuts">
                        {earliestBestOpt && (
                          <button
                            type="button"
                            className={`zurg-date-shortcut-btn${isBestOnlySelected ? ' is-active' : ''}`}
                            onClick={() => onUpdateTargetDates([earliestBestOpt.iso])}
                            title={`Jump to earliest lowest-fare date (${earliestBestOpt.shortLabel}${
                              earliestBestOpt.fare !== null ? ` — $${earliestBestOpt.fare}` : ''
                            })`}
                          >
                            Pick Best 📌
                          </button>
                        )}
                        {plannedDepOpt && (
                          <button
                            type="button"
                            className={`zurg-date-shortcut-btn is-planned${isPlannedOnlySelected ? ' is-active' : ''}`}
                            onClick={() => onUpdateTargetDates([plannedDepOpt.iso])}
                            title={`Isolate your PeterPlanifest Target Departure (${plannedDepOpt.shortLabel}${
                              plannedDepOpt.fare !== null ? ` — $${plannedDepOpt.fare}` : ''
                            })`}
                          >
                            🛫 {plannedDepOpt.shortLabel}
                          </button>
                        )}
                      </div>
                    )}

                    <div className="zurg-date-grid">
                      {windowDateOptions.map((opt) => {
                        const isSelected = selectedDateSet.has(opt.iso);
                        const isPlannedDep = route.plannedDepDate === opt.iso;
                        return (
                          <button
                            key={opt.iso}
                            type="button"
                            className={`zurg-date-chip${isSelected ? ' selected' : ''}${
                              isPlannedDep ? ' is-planned-dep' : ''
                            }`}
                            onClick={() => handleToggleDate(opt.iso)}
                            title={`${opt.weekday}, ${formatMonthDayYear(opt.iso)}${
                              opt.fare !== null ? ` — $${opt.fare} ${route.currency}` : ''
                            }${isPlannedDep ? ' (🛫 Your Target Departure)' : ''}${
                              opt.isEarliestBest ? ' (📌 Earliest Best Fare)' : ''
                            }`}
                          >
                            <span className="zurg-date-chip-day">
                              {isPlannedDep ? '🛫 ' : isSelected ? '🎯 ' : ''}
                              {opt.shortLabel}
                              {opt.isEarliestBest ? ' 📌' : ''}
                            </span>
                            {opt.fare !== null && (
                              <span className="zurg-date-chip-fare">${opt.fare}</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Right Column: Target Fare Input & 🎯 25th% Button Stacked (vertically centered beside Left funnel) */}
        <div style={{ flex: '1', display: 'flex', flexDirection: 'column', gap: '8px', justifyContent: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', position: 'relative', width: '100%' }}>
            <span
              style={{
                position: 'absolute',
                left: '8px',
                color: 'var(--text-muted)',
                fontSize: '12px',
                fontWeight: 700,
                pointerEvents: 'none',
              }}
            >
              $
            </span>
            <input
              type="number"
              className="form-control"
              id="input-target-fare-val"
              placeholder="🎯 Fare (↵)"
              title="Type target fare and press Enter ↵ to save"
              min={1}
              max={99999}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCommit();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setInputValue(currentTarget !== undefined ? currentTarget.toString() : '');
                  e.currentTarget.blur();
                }
              }}
              onBlur={handleCommit}
              style={{
                height: '34px',
                width: '100%',
                paddingLeft: '20px',
                paddingRight: '26px',
                fontSize: '12px',
                fontWeight: 700,
                borderColor: isTargetMet ? 'var(--success)' : undefined,
                boxShadow: isTargetMet ? '0 0 6px var(--success)' : undefined,
              }}
            />
            {isTargetSavedUntouched ? (
              <button
                type="button"
                id="btn-clear-target-fare"
                className="zurg-target-input-action is-clear"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleClearTarget}
                title={`Clear ${CABIN_LABELS[activeCabin]} target fare ($${currentTarget})`}
                aria-label={`Clear ${CABIN_LABELS[activeCabin]} target fare`}
              >
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  style={{ display: 'block' }}
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            ) : showTargetCommitBtn ? (
              <button
                type="button"
                id="btn-commit-target-fare"
                className="zurg-target-input-action is-commit"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleCommit}
                title="Press to save target"
                aria-label="Save target fare"
              >
                ↵
              </button>
            ) : null}
          </div>

          <div style={{ display: 'flex', gap: '6px', width: '100%' }}>
            <button
              type="button"
              className="secondary-btn"
              id="btn-auto-set-target-p10"
              onClick={() => onAutoAnchorTarget(activeCabin, scopedMetrics.p10, 10)}
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: '11.5px',
                padding: '4px 4px',
                height: '32px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '3px',
                color: 'var(--accent)',
                borderColor: 'var(--border)',
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
              title={
                selectedTargetDates.length > 0
                  ? `Anchor target to 10th percentile ($${scopedMetrics.p10}) across your selected target date(s)`
                  : `Anchor target to 10th percentile ($${scopedMetrics.p10}) of historical prices`
              }
            >
              <span>
                🎯 10<sup style={{ fontSize: '8px', position: 'relative', top: '-2px', lineHeight: 0, fontWeight: 800 }}>th</sup>%
              </span>
            </button>

            <button
              type="button"
              className="secondary-btn"
              id="btn-auto-set-target"
              onClick={() => onAutoAnchorTarget(activeCabin, scopedMetrics.p25, 25)}
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: '11.5px',
                padding: '4px 4px',
                height: '32px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '3px',
                color: 'var(--accent)',
                borderColor: 'var(--border)',
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
              title={
                selectedTargetDates.length > 0
                  ? `Anchor target to 25th percentile ($${scopedMetrics.p25}) across your selected target date(s)`
                  : `Anchor target to 25th percentile ($${scopedMetrics.p25}) of historical prices`
              }
            >
              <span>
                🎯 25<sup style={{ fontSize: '8px', position: 'relative', top: '-2px', lineHeight: 0, fontWeight: 800 }}>th</sup>%
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Row 3: Clean Bag Cycler + Credit Card Perks Slider */}
      <div className="zurg-bag-strip">
        <button
          type="button"
          id="ui-btn-zurg-cycle-bags"
          className="zurg-bags-cycle-pill"
          onClick={handleCycleBags}
          title={`Click to cycle checked bags (1 → 2 → 0) • Currently ${zurgCheckedBags === 0 ? 'Base (0 Bags)' : `${zurgCheckedBags} Bag${zurgCheckedBags > 1 ? 's' : ''}`}${zurgCheckedBags > 0 ? (zurgApplyPerks ? ' with card perks applied' : ' without card perks') : ''}`}
        >
          <span>
            🧳 {zurgCheckedBags === 0 ? '0 Bags' : `${zurgCheckedBags} Bag${zurgCheckedBags > 1 ? 's' : ''}`}
          </span>
          <span className="specs-cycle-icon" aria-hidden="true">↻</span>
        </button>

        <button
          type="button"
          role="switch"
          id="ui-toggle-zurg-card-perks"
          aria-checked={zurgApplyPerks}
          disabled={zurgCheckedBags === 0}
          className={`specs-perks-toggle${zurgApplyPerks ? ' is-on' : ''}${zurgCheckedBags === 0 ? ' is-disabled' : ''}`}
          onClick={() => setZurgApplyPerks((prev) => !prev)}
          title={
            zurgCheckedBags === 0
              ? 'Card perks apply when 1 or 2 bags are selected'
              : zurgApplyPerks
                ? 'Credit card bag perks ON — click to compare standard airline bag fees'
                : 'Credit card bag perks OFF — click to apply your card perks'
          }
        >
          <span className="specs-perks-label">
            <span className="specs-col-emoji" aria-hidden="true">💳</span>
            <span className="specs-col-text">Card Perks</span>
          </span>
          <span className="specs-perks-track" aria-hidden="true">
            <span className="specs-perks-thumb" />
          </span>
        </button>
      </div>

      {/* Historical Price Spectrum Gauge Header + Metadata Pills + Target Delta Pill */}
      <div
        className="zurg-gauge-header"
        style={{
          marginTop: '10px',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '5px',
        }}
      >
        <div
          style={{
            fontSize: '11.5px',
            color: 'var(--text-main)',
            fontWeight: 800,
            letterSpacing: '0.45px',
            lineHeight: 1.2,
          }}
        >
          HISTORICAL PRICE GAUGE
        </div>
        {/* Row 1: Scope Metadata Pills (Window • Hunnys • Currency) */}
        <div className="zurg-gauge-pills">
          <span className="zurg-gauge-pill">{scopedMetrics.windowPill}</span>
          <span className="zurg-gauge-pill">{scopedMetrics.hunnyPill}</span>
          <span className="zurg-gauge-pill">{route.currency}</span>
        </div>

        {/* Row 2: Active Cabin & Fare Tier Pills (distinct contrast color) */}
        <div className="zurg-gauge-pills zurg-gauge-pills-fare">
          <span
            className="zurg-gauge-pill zurg-gauge-pill-fare"
            title={`Primary Cabin shown on gauge: ${CABIN_LABELS[activeCabin]}`}
          >
            {formatCabinDisplay(activeCabin)}
          </span>
          <span
            className="zurg-gauge-pill zurg-gauge-pill-fare"
            title={
              scopedMetrics.didFallbackTier
                ? `No ${activeTierOption.shortLabel} fares observed on selected dates yet — showing all tiers`
                : `Fare Tier shown on gauge: ${activeTierOption.description}`
            }
          >
            {activeTierOption.emoji}{' '}
            {scopedMetrics.didFallbackTier
              ? `${activeTierOption.shortLabel} (All Fallback)`
              : activeTierOption.shortLabel}
          </span>
        </div>

        {/* Dynamic No Basic Sweep Verdict Pill */}
        {noBasicVerdict && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '2px', width: '100%' }}>
            <span
              className={`zurg-nobasic-verdict ${noBasicVerdict.isUpset ? 'is-upset' : 'is-crown'}`}
              title={noBasicVerdict.tooltip}
            >
              {noBasicVerdict.label}
            </span>
          </div>
        )}

        {/* Hit Target Pill: Centered below metadata pills & directly above the price gauge, bordered in --zurg-target */}
        {currentTarget !== undefined && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '2px' }}>
            <span
              className={`target-delta-pill zurg-target-delta-pill ${isTargetMet ? 'pill-met' : 'pill-active'}`}
              style={{
                background: isTargetMet ? 'var(--success)' : 'var(--warning)',
                color: 'var(--text-inverse)',
                boxShadow: isTargetMet
                  ? '0 0 8px var(--success), 0 0 6px var(--zurg-target-glow)'
                  : '0 0 6px var(--zurg-target-glow)',
              }}
            >
              {pillLabel}
            </span>
          </div>
        )}
      </div>

      {(() => {
        const targetCollides = percentTarget !== null && Math.abs(percent - percentTarget) < 26;
        const getAnchorAlignClass = (pct: number) =>
          pct <= 16 ? 'align-left' : pct >= 84 ? 'align-right' : 'align-center';
        const needleAlign = getAnchorAlignClass(percent);
        const targetAlign = percentTarget !== null ? getAnchorAlignClass(percentTarget) : 'align-center';

        // Real quartile zone splits (P25 = Green/Yellow seam, P75 = Yellow/Red seam)
        // Fallback to visual 25/75 if all observed fares are nearly identical
        const hasRealQuartileSpread = scopedMetrics.p75 - scopedMetrics.p25 >= cRange * 0.04;
        const p25Pct = hasRealQuartileSpread
          ? Math.max(6, Math.min(88, mapFareToGaugePct(scopedMetrics.p25)))
          : 26;
        const p75Pct = hasRealQuartileSpread
          ? Math.max(p25Pct + 4, Math.min(94, mapFareToGaugePct(scopedMetrics.p75)))
          : 74;

        const xP25 = (p25Pct / 100) * CURVE_SVG_W;
        const xP75 = (p75Pct / 100) * CURVE_SVG_W;

        const needleCurveH = kdeCurve.heightAtPct(percent);
        const needleDotTopPx = CURVE_BASELINE_Y - needleCurveH * CURVE_USABLE_H;

        const targetCurveH = percentTarget !== null ? kdeCurve.heightAtPct(percentTarget) : 0;
        const targetDotTopPx = CURVE_BASELINE_Y - targetCurveH * CURVE_USABLE_H;

        // Interactive hover scrub state
        const hoverFare =
          hoverCurvePct !== null
            ? Math.round(
                Math.max(cLow, Math.min(cHigh, cLow + ((hoverCurvePct - 2) / 96) * cRange))
              )
            : null;
        const hoverZoneLabel =
          hoverCurvePct !== null
            ? hoverCurvePct <= p25Pct
              ? 'Low (≤25th%)'
              : hoverCurvePct >= p75Pct
                ? 'High (≥75th%)'
                : 'Typical'
            : '';
        const hoverZoneClass =
          hoverCurvePct !== null
            ? hoverCurvePct <= p25Pct
              ? 'is-low'
              : hoverCurvePct >= p75Pct
                ? 'is-high'
                : 'is-typ'
            : '';
        const hoverDotTopPx =
          hoverCurvePct !== null
            ? CURVE_BASELINE_Y - kdeCurve.heightAtPct(hoverCurvePct) * CURVE_USABLE_H
            : 0;

        // Proximity "part the waters" yield: smoothly hide lifted top labels only when the hover pill approaches them
        const getLabelSpanPct = (pct: number, align: string, widthPct: number): [number, number] => {
          if (align === 'align-left') return [pct, pct + widthPct];
          if (align === 'align-right') return [pct - widthPct, pct];
          return [pct - widthPct / 2, pct + widthPct / 2];
        };

        // PeterPlanifest 🛫 Target Departure marker on the full-window KDE curve (always shown, incl. when matching lowest fare)
        const plannedDepOpt =
          selectedTargetDates.length === 0 && route.plannedDepDate
            ? windowDateOptions.find((o) => o.iso === route.plannedDepDate && o.fare !== null) || null
            : null;
        const plannedDepFare = plannedDepOpt?.fare ?? null;
        const plannedDepIsWindowLow =
          plannedDepFare !== null && plannedDepFare === effectiveCurrentPrice;
        const showPlannedPin = plannedDepOpt !== null && plannedDepFare !== null;
        const plannedPct = showPlannedPin ? mapFareToGaugePct(plannedDepFare) : null;
        const plannedDotTopPx =
          plannedPct !== null
            ? CURVE_BASELINE_Y - kdeCurve.heightAtPct(plannedPct) * CURVE_USABLE_H
            : 0;
        const plannedAlign = plannedPct !== null ? getAnchorAlignClass(plannedPct) : 'align-center';
        const plannedCollidesTopTarget =
          showPlannedPin &&
          plannedPct !== null &&
          targetCollides &&
          percentTarget !== null &&
          Math.abs(plannedPct - percentTarget) < 26;
        const hasAnyTopLabel = targetCollides || showPlannedPin;

        const hoverObscuresTopTarget = (() => {
          if (!targetCollides || hoverCurvePct === null || percentTarget === null) return false;
          const hoverAlign = getAnchorAlignClass(hoverCurvePct);
          const [tStart, tEnd] = getLabelSpanPct(percentTarget, targetAlign, 26);
          const [hStart, hEnd] = getLabelSpanPct(hoverCurvePct, hoverAlign, 46);
          return tStart <= hEnd + 4 && hStart <= tEnd + 4;
        })();

        const hoverObscuresTopPlanned = (() => {
          if (!showPlannedPin || hoverCurvePct === null || plannedPct === null) {
            return false;
          }
          const hoverAlign = getAnchorAlignClass(hoverCurvePct);
          const [pStart, pEnd] = getLabelSpanPct(plannedPct, plannedAlign, 24);
          const [hStart, hEnd] = getLabelSpanPct(hoverCurvePct, hoverAlign, 46);
          return pStart <= hEnd + 4 && hStart <= pEnd + 4;
        })();

        const clipLowId = `zurg-kde-low-${svgUid}`;
        const clipTypId = `zurg-kde-typ-${svgUid}`;
        const clipHiId = `zurg-kde-hi-${svgUid}`;
        const gradLowId = `zurg-grad-low-${svgUid}`;
        const gradTypId = `zurg-grad-typ-${svgUid}`;
        const gradHiId = `zurg-grad-hi-${svgUid}`;

        return (
          <div className="zurg-curve-shell">
            <div
              className="zurg-curve-stage"
              id="container-price-spectrum-gauge"
              title="Hover to scrub historical distribution • Double-click anywhere on curve to set 🎯 Target Fare"
              style={{
                marginTop: plannedCollidesTopTarget ? '38px' : hasAnyTopLabel ? '24px' : '16px',
              }}
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width <= 0) return;
                const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
                setHoverCurvePct(Math.max(2, Math.min(98, rawPct)));
              }}
              onMouseLeave={() => setHoverCurvePct(null)}
              onDoubleClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width <= 0) return;
                const rawPct = Math.max(2, Math.min(98, ((e.clientX - rect.left) / rect.width) * 100));
                const snappedFare = Math.round(
                  Math.max(cLow, Math.min(cHigh, cLow + ((rawPct - 2) / 96) * cRange))
                );
                if (Number.isFinite(snappedFare) && snappedFare > 0) {
                  setInputValue(String(snappedFare));
                  onUpdateTargetFare(activeCabin, snappedFare);
                }
              }}
            >
              <svg
                className="zurg-curve-svg"
                viewBox={`0 0 ${CURVE_SVG_W} ${CURVE_SVG_H}`}
                preserveAspectRatio="none"
                aria-label={`Historical fare distribution from $${cLow} to $${cHigh} ${route.currency}`}
              >
                <defs>
                  <clipPath id={clipLowId}>
                    <rect x={0} y={0} width={xP25} height={CURVE_SVG_H} />
                  </clipPath>
                  <clipPath id={clipTypId}>
                    <rect x={xP25} y={0} width={Math.max(0, xP75 - xP25)} height={CURVE_SVG_H} />
                  </clipPath>
                  <clipPath id={clipHiId}>
                    <rect x={xP75} y={0} width={Math.max(0, CURVE_SVG_W - xP75)} height={CURVE_SVG_H} />
                  </clipPath>

                  <linearGradient id={gradLowId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--success)" stopOpacity="0.62" />
                    <stop offset="100%" stopColor="var(--success)" stopOpacity="0.12" />
                  </linearGradient>
                  <linearGradient id={gradTypId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--warning)" stopOpacity="0.58" />
                    <stop offset="100%" stopColor="var(--warning)" stopOpacity="0.12" />
                  </linearGradient>
                  <linearGradient id={gradHiId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--danger)" stopOpacity="0.62" />
                    <stop offset="100%" stopColor="var(--danger)" stopOpacity="0.12" />
                  </linearGradient>
                </defs>

                {/* Shaded Density Zones (Green ≤P25 | Yellow P25–P75 | Red ≥P75) */}
                <path d={kdeCurve.areaPath} fill={`url(#${gradLowId})`} clipPath={`url(#${clipLowId})`} />
                <path d={kdeCurve.areaPath} fill={`url(#${gradTypId})`} clipPath={`url(#${clipTypId})`} />
                <path d={kdeCurve.areaPath} fill={`url(#${gradHiId})`} clipPath={`url(#${clipHiId})`} />

                {/* Subtle dashed quartile seam lines (P25 & P75) */}
                <line
                  x1={xP25}
                  y1={CURVE_TOP_PAD}
                  x2={xP25}
                  y2={CURVE_BASELINE_Y}
                  stroke="var(--success)"
                  strokeWidth="1"
                  strokeDasharray="2 2.5"
                  strokeOpacity="0.48"
                  vectorEffect="non-scaling-stroke"
                />
                <line
                  x1={xP75}
                  y1={CURVE_TOP_PAD}
                  x2={xP75}
                  y2={CURVE_BASELINE_Y}
                  stroke="var(--danger)"
                  strokeWidth="1"
                  strokeDasharray="2 2.5"
                  strokeOpacity="0.45"
                  vectorEffect="non-scaling-stroke"
                />

                {/* Crisp Colored Curve Strokes per Zone */}
                <path
                  d={kdeCurve.linePath}
                  fill="none"
                  stroke="var(--success)"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  clipPath={`url(#${clipLowId})`}
                />
                <path
                  d={kdeCurve.linePath}
                  fill="none"
                  stroke="var(--warning)"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  clipPath={`url(#${clipTypId})`}
                />
                <path
                  d={kdeCurve.linePath}
                  fill="none"
                  stroke="var(--danger)"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  clipPath={`url(#${clipHiId})`}
                />

                {/* Clean Baseline Axis */}
                <line
                  x1={0}
                  y1={CURVE_BASELINE_Y}
                  x2={CURVE_SVG_W}
                  y2={CURVE_BASELINE_Y}
                  stroke="var(--border)"
                  strokeWidth="1.5"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>

              {/* Interactive Hover Scrub Probe */}
              {hoverCurvePct !== null && hoverFare !== null && (
                <div
                  className="zurg-curve-hover-probe"
                  style={{ left: `${hoverCurvePct}%` }}
                  aria-hidden="true"
                >
                  <div
                    className={`zurg-curve-hover-badge ${hoverZoneClass} ${getAnchorAlignClass(hoverCurvePct)}`}
                  >
                    ${hoverFare} {route.currency} • {hoverZoneLabel}
                  </div>
                  <div
                    className="zurg-curve-hover-dot"
                    style={{ top: `${hoverDotTopPx}px` }}
                  />
                </div>
              )}

              {/* Current Price Pin (Last Hunny) with dot on curve + label directly underneath */}
              <div
                className="zurg-curve-pin zurg-curve-pin-current"
                id="ui-gauge-needle"
                style={{ left: `${percent}%` }}
                title={
                  selectedTargetDates.length > 0
                    ? `Last Hunny Low (${summarizeSelectedDates(selectedTargetDates, true)}): $${effectiveCurrentPrice} ${route.currency}`
                    : `Last Hunny Low: $${effectiveCurrentPrice} ${route.currency}`
                }
              >
                <div
                  className="zurg-curve-pin-stem"
                  style={{ top: `${needleDotTopPx}px` }}
                />
                <div
                  className="zurg-curve-pin-dot zurg-curve-pin-dot-current"
                  style={{ top: `${needleDotTopPx}px` }}
                />
                <div className={`gauge-pin-label gauge-pin-label-bottom ${needleAlign}`}>
                  <span className="gauge-pin-fare">
                    ${effectiveCurrentPrice} {route.currency}
                  </span>
                  <span className="gauge-pin-sub">(Last Hunny)</span>
                </div>
              </div>

              {/* PeterPlanifest 🛫 Target Departure Pin (always shown on curve when planned date has a fare in window) */}
              {showPlannedPin && plannedPct !== null && plannedDepOpt && plannedDepFare !== null && (() => {
                // Dynamic upward stem: connects the dot on the curve straight up to 3px below the fixed top label
                const labelBottomY = plannedCollidesTopTarget ? -20 : -4;
                const stemTopY = labelBottomY + 3; // stops 3px shy of label text (no touch)
                const stemHeight = Math.max(4, plannedDotTopPx - stemTopY);
                return (
                  <div
                    className="zurg-curve-pin zurg-curve-pin-planned"
                    id="ui-gauge-planned-dep-pin"
                    style={{ left: `${plannedPct}%` }}
                    title={`Target Departure (${plannedDepOpt.shortLabel}): $${plannedDepFare} ${route.currency}${
                      plannedDepIsWindowLow ? ' — matches Window Lowest Fare!' : ' in latest Hunny'
                    }`}
                  >
                    <div
                      className={`zurg-curve-pin-stem zurg-curve-pin-stem-planned${
                        hoverObscuresTopPlanned ? ' is-yielded' : ''
                      }`}
                      style={{
                        top: `${stemTopY}px`,
                        height: `${stemHeight}px`,
                        bottom: 'auto',
                      }}
                    />
                    <div
                      className="zurg-curve-pin-dot zurg-curve-pin-dot-planned"
                      style={{ top: `${plannedDotTopPx}px` }}
                    />
                    <div
                      className={`gauge-pin-label gauge-pin-label-top gauge-planned-label ${plannedAlign}${
                        plannedCollidesTopTarget ? ' is-stacked-top' : ''
                      }${hoverObscuresTopPlanned ? ' is-yielded' : ''}`}
                    >
                      <span className="gauge-pin-fare gauge-planned-fare">
                        🛫 ${plannedDepFare}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Target Fare Pin with dot on curve + 🎯 fare label (auto-lifts above curve when pins overlap) */}
              {percentTarget !== null && currentTarget !== undefined && (
                <div
                  className="zurg-curve-pin zurg-curve-pin-target gauge-target-marker"
                  id="ui-gauge-target-pin"
                  style={{ left: `${percentTarget}%` }}
                  title={`Target Budget: $${currentTarget} ${route.currency} (${CABIN_LABELS[activeCabin]})`}
                >
                  <div
                    className="zurg-curve-pin-stem zurg-curve-pin-stem-target"
                    style={{ top: `${Math.min(targetDotTopPx, CURVE_BASELINE_Y - 12)}px` }}
                  />
                  <div
                    className="zurg-curve-pin-dot zurg-curve-pin-dot-target"
                    style={{ top: `${targetDotTopPx}px` }}
                  />
                  <div
                    className={`gauge-pin-label gauge-target-label ${
                      targetCollides ? 'gauge-pin-label-top' : 'gauge-pin-label-bottom'
                    } ${targetAlign}${hoverObscuresTopTarget ? ' is-yielded' : ''}`}
                  >
                    <span className="gauge-pin-fare gauge-target-fare">
                      🎯 ${currentTarget} {route.currency}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Clean Baseline Axis Summary Row: Low | Med & Avg | High */}
            <div className="zurg-curve-footer">
              <span
                className="zurg-curve-bound is-low"
                id="ui-gauge-low-bounds"
                title={`Historical Low: $${cLow} ${route.currency} • 25th% Green/Yellow Border: $${scopedMetrics.p25} ${route.currency}`}
              >
                ${cLow}
              </span>
              <span
                className="zurg-curve-center"
                title={`Median: $${scopedMetrics.medianFare} ${route.currency} • Average: $${scopedMetrics.avgFare} ${route.currency} • 25th%: $${scopedMetrics.p25} • 75th%: $${scopedMetrics.p75}`}
              >
                Med: <strong>${scopedMetrics.medianFare}</strong> • Avg: <strong>${scopedMetrics.avgFare}</strong>
              </span>
              <span
                className="zurg-curve-bound is-high"
                id="ui-gauge-hi-bounds"
                title={`Historical High: $${cHigh} ${route.currency} • 75th% Yellow/Red Border: $${scopedMetrics.p75} ${route.currency}`}
              >
                ${cHigh}
              </span>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
