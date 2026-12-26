import React, { useState, useMemo, useEffect, useRef, useLayoutEffect } from 'react';
import {
  Route,
  VerifiedSpot,
  CabinClass,
  HolidayEvent,
  BagPricingConfig,
  CheckedBagOption,
  FareTier,
  FareTierFilter,
  ThemeId,
} from '../types';
import { detectHolidayWindow, generateCabinSpecificTrajectory, SEED_ROUTE_ID } from '../engine/aeroflux';
import { useOutsideClick } from '../hooks/useOutsideClick';
import { MarketObservation } from '../services/marketVault';
import {
  filterVaultObservations,
  buildMultiFlightWindowSeries,
  buildGrottolyticsModel,
  FlightDatePoint,
} from '../engine/vaultAnalytics';
import {
  DEFAULT_BAG_PRICING_CONFIG,
  FARE_TIER_ORDER,
  computeObservationBagAdjustedFare,
  formatFareClassBadge,
  getBagOptionShortLabel,
  getCabinCompatibleFareTiers,
  getSandboxTierMultiplier,
  normalizeFareTier,
  pickBestCandidateForDate,
} from '../engine/bagPricing';
import {
  CABIN_LABELS,
  CABIN_ORDER,
  formatCabinDisplay,
  getAvailableCabinsForRoute,
  getUnavailableCabinTooltip,
} from '../engine/cabins';
import {
  getFlightSeriesStyle,
  isLightDisneyTheme,
} from '../data/airlinePalette';

interface PriceChartProps {
  route: Route;
  selectedCabin?: CabinClass;
  availableCabins?: CabinClass[];
  onSelectCabin?: (cabin: CabinClass) => void;
  vaultObservations?: MarketObservation[];
  bagPricingConfig?: BagPricingConfig;
  onChangeCheckedBags?: (bags: CheckedBagOption) => void;
  onToggleCardPerks?: () => void;
  onChangeFareTierFilter?: (filter: FareTierFilter) => void;
  activeTheme?: ThemeId;
}

const CABIN_MULTIPLIER: Record<CabinClass, number> = {
  economy: 1.0,
  premium: 1.65,
  business: 3.2,
  first: 4.8,
};

const CABIN_BUTTON_WIDTHS: Record<CabinClass, string> = {
  economy: '112px',
  premium: '172px',
  business: '120px',
  first: '98px',
};

const TIER_BUTTON_WIDTHS: Record<FareTierFilter, string> = {
  all: '110px',
  standard_plus: '110px',
  Basic: '96px',
  Standard: '112px',
  Extra: '94px',
  Refundable: '124px',
};

function parseLocalIsoDate(iso?: string): Date {
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) {
    const [y, m, d] = iso.trim().split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0);
  }
  const parsed = iso ? new Date(iso) : new Date();
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function formatShortIsoDate(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  return parseLocalIsoDate(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Builds an SVG path string across points that may contain null gaps without
 * dropping to zero (starts a new 'M' segment after any gap).
 */
function buildSegmentedLinePath(coords: Array<{ x: number; y: number | null }>): string {
  let d = '';
  let inSegment = false;
  for (const pt of coords) {
    if (pt.y === null || !Number.isFinite(pt.y)) {
      inSegment = false;
      continue;
    }
    d += `${inSegment ? 'L' : 'M'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)} `;
    inSegment = true;
  }
  return d.trim();
}

/**
 * Builds closed polygon segments for a past-Hunny [histLow, histHigh] band,
 * splitting cleanly across dates that have no prior history.
 */
function buildBandPolygonPaths(
  coords: Array<{ x: number; yHigh: number | null; yLow: number | null }>
): string[] {
  const paths: string[] = [];
  let seg: Array<{ x: number; yHigh: number; yLow: number }> = [];

  const flush = () => {
    if (seg.length >= 2) {
      const top = seg.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.yHigh.toFixed(2)}`).join(' ');
      const bot = [...seg]
        .reverse()
        .map((p) => `L ${p.x.toFixed(2)} ${p.yLow.toFixed(2)}`)
        .join(' ');
      paths.push(`${top} ${bot} Z`);
    } else if (seg.length === 1) {
      // Single isolated date with past history: render a narrow vertical pill ribbon
      const p = seg[0];
      const w = 1.4;
      const x1 = Math.max(0, p.x - w).toFixed(2);
      const x2 = Math.min(100, p.x + w).toFixed(2);
      paths.push(
        `M ${x1} ${p.yHigh.toFixed(2)} L ${x2} ${p.yHigh.toFixed(2)} L ${x2} ${p.yLow.toFixed(2)} L ${x1} ${p.yLow.toFixed(2)} Z`
      );
    }
    seg = [];
  };

  for (const pt of coords) {
    if (pt.yHigh !== null && pt.yLow !== null && Math.abs(pt.yLow - pt.yHigh) > 0.15) {
      seg.push({ x: pt.x, yHigh: pt.yHigh, yLow: pt.yLow });
    } else {
      flush();
    }
  }
  flush();
  return paths;
}

export const PriceChart: React.FC<PriceChartProps> = ({
  route,
  selectedCabin = 'economy',
  availableCabins,
  onSelectCabin,
  vaultObservations = [],
  bagPricingConfig = DEFAULT_BAG_PRICING_CONFIG,
  onChangeCheckedBags,
  onToggleCardPerks,
  onChangeFareTierFilter,
  activeTheme,
}) => {
  const isLightTheme = isLightDisneyTheme(activeTheme);
  const isSandboxRoute = route.id === SEED_ROUTE_ID;
  const activeTierFilter: FareTierFilter = bagPricingConfig.fareTierFilter ?? 'all';
  const resolvedAvailableCabins = useMemo(
    () => availableCabins ?? getAvailableCabinsForRoute(route, vaultObservations),
    [availableCabins, route, vaultObservations]
  );

  const [chartTab, setChartTab] = useState<'tikiality' | 'grottolytics'>('tikiality');
  const [vaultXAxis, setVaultXAxis] = useState<'date' | 'dday'>(() =>
    route.plannedDepDate ? 'dday' : 'date'
  );
  const [showPastHunnys, setShowPastHunnys] = useState<boolean>(true);
  const [focusedFlightKey, setFocusedFlightKey] = useState<string | null>(null);

  const [isCabinSelectOpen, setIsCabinSelectOpen] = useState(false);
  const [isTierSelectOpen, setIsTierSelectOpen] = useState(false);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [hoveredVaultSnapIdx, setHoveredVaultSnapIdx] = useState<number | null>(null);
  const [hoveredProjIdx, setHoveredProjIdx] = useState<number | null>(null);

  const cabinSelectRef = useOutsideClick<HTMLDivElement>(isCabinSelectOpen, () =>
    setIsCabinSelectOpen(false)
  );
  const tierSelectRef = useOutsideClick<HTMLDivElement>(isTierSelectOpen, () =>
    setIsTierSelectOpen(false)
  );

  const modeSliderRef = useRef<HTMLDivElement>(null);
  const tikialityTabRef = useRef<HTMLButtonElement>(null);
  const grottolyticsTabRef = useRef<HTMLButtonElement>(null);
  const [modeThumbStyle, setModeThumbStyle] = useState<{ left: number; width: number } | null>(
    null
  );

  // Auto-default Grottolytics X-axis: By D-Day when PeterPlanifest departure date is set, By Date when unset
  useEffect(() => {
    setVaultXAxis(route.plannedDepDate ? 'dday' : 'date');
  }, [route.id, route.plannedDepDate]);

  // Reset flight focus when switching routes
  useEffect(() => {
    setFocusedFlightKey(null);
    setHoveredIndex(null);
    setHoveredVaultSnapIdx(null);
    setHoveredProjIdx(null);
  }, [route.id]);

  // Close open dropdowns on Escape
  useEffect(() => {
    if (!isCabinSelectOpen && !isTierSelectOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsCabinSelectOpen(false);
        setIsTierSelectOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isCabinSelectOpen, isTierSelectOpen]);

  const isAgentWindowTracked = Boolean(route.poohtraxId || route.agentRouteId);
  const baseCabin = route.cabin || 'economy';
  const multiplier = CABIN_MULTIPLIER[selectedCabin] / CABIN_MULTIPLIER[baseCabin];

  // Filter observations for this route & cabin (live-only for real POOHs, sandbox allowed strictly on QA Sandbox)
  const routeObservations = useMemo(() => {
    return filterVaultObservations(vaultObservations, {
      origin: route.origin,
      dest: route.dest,
      depDate: isAgentWindowTracked ? undefined : route.depDate || undefined,
      poohtraxId: route.poohtraxId || undefined,
      agentRouteId: route.agentRouteId || undefined,
      cabin: selectedCabin,
      currency: route.currency,
      includeSandbox: isSandboxRoute,
      dedupeCached: true,
    });
  }, [
    vaultObservations,
    route.origin,
    route.dest,
    route.depDate,
    route.poohtraxId,
    route.agentRouteId,
    route.currency,
    selectedCabin,
    isAgentWindowTracked,
    isSandboxRoute,
  ]);

  useLayoutEffect(() => {
    const syncThumb = () => {
      const activeBtn =
        chartTab === 'grottolytics' ? grottolyticsTabRef.current : tikialityTabRef.current;
      if (!activeBtn) return;
      const nextLeft = activeBtn.offsetLeft;
      const nextWidth = activeBtn.offsetWidth;
      setModeThumbStyle((prev) =>
        prev && prev.left === nextLeft && prev.width === nextWidth
          ? prev
          : { left: nextLeft, width: nextWidth }
      );
    };

    syncThumb();

    const sliderEl = modeSliderRef.current;
    if (!sliderEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncThumb);
    ro.observe(sliderEl);
    if (tikialityTabRef.current) ro.observe(tikialityTabRef.current);
    if (grottolyticsTabRef.current) ro.observe(grottolyticsTabRef.current);
    return () => ro.disconnect();
  }, [chartTab, routeObservations.length, activeTheme]);

  // Latest observation with a multi-date window matrix
  const latestWindowObs = useMemo(() => {
    if (!isAgentWindowTracked || !vaultObservations || vaultObservations.length === 0) return null;
    const matches = vaultObservations.filter(
      (o) =>
        o.windowDateMatrix &&
        o.windowDateMatrix.length >= 2 &&
        ((route.poohtraxId && o.poohtraxId === route.poohtraxId) ||
          (route.agentRouteId && o.agentRouteId === route.agentRouteId)) &&
        (isSandboxRoute || o.mode === 'live')
    );
    if (matches.length === 0) return null;
    matches.sort((a, b) =>
      (b.observedAt || b.createdAt || '').localeCompare(a.observedAt || a.createdAt || '')
    );
    return matches[0];
  }, [isAgentWindowTracked, vaultObservations, route.poohtraxId, route.agentRouteId, isSandboxRoute]);

  // All prior Hunnys for this route (used for Past-Hunny gradient bands)
  const routeWindowHunnys = useMemo(() => {
    if (!isAgentWindowTracked || !vaultObservations || vaultObservations.length === 0) return [];
    return vaultObservations.filter(
      (o) =>
        o.windowDateMatrix &&
        o.windowDateMatrix.length >= 2 &&
        ((route.poohtraxId && o.poohtraxId === route.poohtraxId) ||
          (route.agentRouteId && o.agentRouteId === route.agentRouteId)) &&
        (isSandboxRoute || o.mode === 'live')
    );
  }, [isAgentWindowTracked, vaultObservations, route.poohtraxId, route.agentRouteId, isSandboxRoute]);

  // Discover Fare Tiers present across the route's observations (for Zurgulate-style Tier Dropdown)
  const presentFareTiers = useMemo<FareTier[]>(() => {
    const found = new Set<FareTier>();
    const collect = (tier?: FareTier | string, fareClass?: string) => {
      const norm = normalizeFareTier(tier, fareClass);
      if (norm) found.add(norm);
    };
    const inspectObs = (obs: MarketObservation | null | undefined) => {
      if (!obs) return;
      collect(obs.fareTier, obs.fareClass);
      obs.topOffers?.forEach((o) => collect(o.fareTier, o.fareClass));
      obs.windowDateMatrix?.forEach((entry) => {
        collect(entry.fareTier, entry.fareClass);
        entry.candidates?.forEach((c) => collect(c.fareTier, c.fareClass));
      });
    };
    inspectObs(latestWindowObs);
    routeObservations.forEach((o) => inspectObs(o));
    return FARE_TIER_ORDER.filter((t) => found.has(t));
  }, [latestWindowObs, routeObservations]);

  const compatibleTierOptions = useMemo(
    () => getCabinCompatibleFareTiers(selectedCabin, presentFareTiers),
    [selectedCabin, presentFareTiers]
  );

  const isTierFilterAvailable = useMemo(() => {
    const map = new Map<FareTierFilter, boolean>();
    const hasNonBasic = presentFareTiers.some((t) => t !== 'Basic');
    for (const opt of compatibleTierOptions) {
      if (isSandboxRoute || opt.filter === 'all') {
        map.set(opt.filter, true);
      } else if (opt.filter === 'standard_plus') {
        map.set(opt.filter, hasNonBasic || presentFareTiers.length === 0);
      } else {
        map.set(opt.filter, presentFareTiers.includes(opt.filter));
      }
    }
    return map;
  }, [compatibleTierOptions, presentFareTiers, isSandboxRoute]);

  // Preview lowest fare per compatible tier option (matching Zurgulate's inline dropdown prices)
  const tierPreviewFares = useMemo<Partial<Record<FareTierFilter, number>>>(() => {
    const previews: Partial<Record<FareTierFilter, number>> = {};
    const obsPool = latestWindowObs ? [latestWindowObs, ...routeObservations] : routeObservations;

    if (obsPool.length > 0) {
      for (const opt of compatibleTierOptions) {
        if (!isTierFilterAvailable.get(opt.filter)) continue;
        const cfgForTier: BagPricingConfig = {
          ...bagPricingConfig,
          fareTierFilter: opt.filter,
        };
        for (const obs of obsPool) {
          const fx = obs.fxToUsd ?? 0.7;
          if (Array.isArray(obs.windowDateMatrix) && obs.windowDateMatrix.length > 0) {
            const prices = obs.windowDateMatrix
              .map((e) => pickBestCandidateForDate(e, cfgForTier, route.currency, fx))
              .filter((r) => opt.filter === 'all' || r.matchedTierFilter)
              .map((r) => r.pricing.totalPrice * multiplier)
              .filter((v) => Number.isFinite(v) && v > 0);
            if (prices.length > 0) {
              previews[opt.filter] = Math.round(Math.min(...prices));
              break;
            }
          } else {
            const adj = computeObservationBagAdjustedFare(obs, cfgForTier, route.currency);
            if (Number.isFinite(adj.price) && adj.price > 0 && (opt.filter === 'all' || adj.matchedTierFilter)) {
              previews[opt.filter] = Math.round(adj.price * multiplier);
              break;
            }
          }
        }
      }
      return previews;
    }

    if (isSandboxRoute) {
      const synth = generateCabinSpecificTrajectory(route, selectedCabin);
      const refBase = synth.length > 0 ? Math.min(...synth) : route.currentPrice;
      for (const opt of compatibleTierOptions) {
        previews[opt.filter] = Math.round(
          refBase * getSandboxTierMultiplier(selectedCabin, opt.filter)
        );
      }
    }
    return previews;
  }, [
    latestWindowObs,
    routeObservations,
    compatibleTierOptions,
    isTierFilterAvailable,
    bagPricingConfig,
    route,
    selectedCabin,
    multiplier,
    isSandboxRoute,
  ]);

  const activeTierOption =
    compatibleTierOptions.find((o) => o.filter === activeTierFilter) || compatibleTierOptions[0];

  // ============================================================================
  // TAB 1: TIKIALITY — MULTI-FLIGHT DOT & LINE + PAST-HUNNY GRADIENT BANDS
  // ============================================================================
  const maxFlightsForMode = route.trackingMode === 'Park Hopper' ? 5 : 5;

  const multiFlightData = useMemo(() => {
    if (!latestWindowObs) return null;
    return buildMultiFlightWindowSeries(
      latestWindowObs,
      routeWindowHunnys,
      bagPricingConfig,
      route.currency,
      maxFlightsForMode,
      multiplier
    );
  }, [latestWindowObs, routeWindowHunnys, bagPricingConfig, route.currency, maxFlightsForMode, multiplier]);

  // Fallback synthetic trajectory for QA Sandbox / non-window routes
  const fallbackTrajectory = useMemo(() => {
    if (multiFlightData) return null;
    return generateCabinSpecificTrajectory(route, selectedCabin);
  }, [multiFlightData, route, selectedCabin]);

  const chartHorizon = multiFlightData ? multiFlightData.dates.length : route.horizon;
  const baseDate = multiFlightData
    ? parseLocalIsoDate(multiFlightData.dates[0])
    : parseLocalIsoDate(route.depDate);

  const getIsoDateForIndex = (offsetDays: number): string => {
    if (multiFlightData && multiFlightData.dates[offsetDays]) {
      return multiFlightData.dates[offsetDays];
    }
    const tmp = new Date(baseDate);
    tmp.setDate(tmp.getDate() + offsetDays);
    const y = tmp.getFullYear();
    const m = String(tmp.getMonth() + 1).padStart(2, '0');
    const day = String(tmp.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const getDateLabel = (offsetDays: number) => {
    const d = parseLocalIsoDate(getIsoDateForIndex(offsetDays));
    return d.toLocaleDateString('en-US', {
      month: 'numeric',
      day: 'numeric',
      year: '2-digit',
    });
  };

  // Active target fare & Zurgulate target dates + PeterPlanifest planned departure date
  const activeTarget = route.targetFares?.[selectedCabin];
  const targetDateSet = useMemo(
    () => new Set(Array.isArray(route.targetDates) ? route.targetDates : []),
    [route.targetDates]
  );

  const targetDateIndexSet = useMemo(() => {
    const set = new Set<number>();
    if (targetDateSet.size > 0) {
      for (let i = 0; i < chartHorizon; i++) {
        if (targetDateSet.has(getIsoDateForIndex(i))) set.add(i);
      }
    }
    return set;
  }, [targetDateSet, chartHorizon, multiFlightData, baseDate]);

  const plannedDepIndex = useMemo(() => {
    if (!route.plannedDepDate) return null;
    for (let i = 0; i < chartHorizon; i++) {
      if (getIsoDateForIndex(i) === route.plannedDepDate) return i;
    }
    return null;
  }, [route.plannedDepDate, chartHorizon, multiFlightData, baseDate]);

  // Holiday map by dayIndex
  const holidayMap = useMemo(() => {
    const map = new Map<number, HolidayEvent>();
    for (let i = 0; i < chartHorizon; i++) {
      let routeHol: HolidayEvent | null = null;
      if (!multiFlightData && route.holidayDays && route.holidayDays.length > 0) {
        const item = route.holidayDays[i];
        if (item) {
          routeHol = 'holiday' in item
            ? (item as { dayIndex: number; holiday: HolidayEvent }).holiday
            : (item as HolidayEvent);
        }
      }
      if (routeHol) {
        map.set(i, routeHol);
      } else {
        const d = parseLocalIsoDate(getIsoDateForIndex(i));
        const hol = detectHolidayWindow(d, route.origin, route.dest);
        if (hol) map.set(i, hol);
      }
    }
    return map;
  }, [chartHorizon, multiFlightData, route.holidayDays, route.origin, route.dest, baseDate]);

  // Compute Tikiality Y-axis scale cleanly across all plotted flights (+ past-Hunny envelope if enabled)
  const tikialityScale = useMemo(() => {
    const vals: number[] = [];
    if (multiFlightData) {
      for (const f of multiFlightData.flights) {
        for (const p of f.points) {
          if (p.price !== null) vals.push(p.price);
          if (showPastHunnys) {
            if (p.histLow !== null) vals.push(p.histLow);
            if (p.histHigh !== null) vals.push(p.histHigh);
          }
        }
      }
    } else if (fallbackTrajectory) {
      vals.push(...fallbackTrajectory.filter((v) => Number.isFinite(v) && v > 0));
    }
    if (activeTarget !== undefined && Number.isFinite(activeTarget)) {
      vals.push(activeTarget);
    }
    const rawMin = vals.length > 0 ? Math.min(...vals) : 100;
    const rawMax = vals.length > 0 ? Math.max(...vals) : 300;
    const pad = Math.max(14, Math.round((rawMax - rawMin) * 0.12));
    const low = Math.max(0, Math.floor((rawMin - pad) / 5) * 5);
    const high = Math.ceil((rawMax + pad) / 5) * 5;
    const mid = Math.round((low + high) / 2);
    return { low, mid, high, range: Math.max(1, high - low) };
  }, [multiFlightData, fallbackTrajectory, showPastHunnys, activeTarget]);

  const toTikialityY = (fare: number): number =>
    Math.max(2, Math.min(98, 100 - ((fare - tikialityScale.low) / tikialityScale.range) * 100));

  const toTikialityX = (idx: number): number =>
    chartHorizon > 1 ? (idx / (chartHorizon - 1)) * 100 : 50;

  const targetLineY =
    activeTarget !== undefined ? toTikialityY(activeTarget) : null;

  // Fallback verified spot map (strictly for QA Sandbox / non-window routes)
  const fallbackSpotMap = useMemo(() => {
    const map = new Map<number, VerifiedSpot>();
    if (multiFlightData || !route.verifiedSpots) return map;
    route.verifiedSpots.forEach((spot) => {
      const spotCabin = spot.cabin || baseCabin;
      if (spotCabin === selectedCabin) {
        map.set(spot.dayIndex, { ...spot, price: Math.round(spot.price) });
      } else if (!spot.cabin && !map.has(spot.dayIndex)) {
        map.set(spot.dayIndex, { ...spot, price: Math.round(spot.price * multiplier) });
      }
    });
    return map;
  }, [multiFlightData, route.verifiedSpots, baseCabin, selectedCabin, multiplier]);

  // Determine which flights show Past-Hunny gradient bands (1-2 flights: all; 3-5 flights: focused flight only to avoid clutter)
  const shouldRenderPastBand = (flightKey: string, totalFlights: number): boolean => {
    if (!showPastHunnys) return false;
    if (focusedFlightKey) return focusedFlightKey === flightKey;
    return totalFlights <= 2;
  };

  // Hover rows for Tikiality multi-flight comparison card
  const hoveredFlightRows = useMemo(() => {
    if (hoveredIndex === null || !multiFlightData) return [];
    return multiFlightData.flights
      .map((f) => {
        const pt: FlightDatePoint | undefined = f.points[hoveredIndex];
        const style = getFlightSeriesStyle(f.carrierCode, f.sameCarrierIndex, isLightTheme);
        return { flight: f, pt, style };
      })
      .filter((item) => item.pt && item.pt.price !== null)
      .sort((a, b) => (a.pt!.price ?? Infinity) - (b.pt!.price ?? Infinity));
  }, [hoveredIndex, multiFlightData, isLightTheme]);

  // ============================================================================
  // TAB 2: GROTTOLYTICS — PER-FLIGHT HISTORY + TYPICAL BAND + NORMAL/SPIKE CONE
  // ============================================================================
  const grottolyticsModel = useMemo(() => {
    return buildGrottolyticsModel(
      routeObservations,
      bagPricingConfig,
      route.currency,
      vaultXAxis,
      route.plannedDepDate,
      activeTarget,
      maxFlightsForMode,
      multiplier
    );
  }, [
    routeObservations,
    bagPricingConfig,
    route.currency,
    vaultXAxis,
    route.plannedDepDate,
    activeTarget,
    maxFlightsForMode,
    multiplier,
  ]);

  const toGrottoY = (fare: number): number => {
    if (!grottolyticsModel) return 50;
    const { low, range } = grottolyticsModel.scale;
    return Math.max(2, Math.min(98, 100 - ((fare - low) / range) * 100));
  };

  const grottoTargetY =
    grottolyticsModel && activeTarget !== undefined ? toGrottoY(activeTarget) : null;

  const hasPriorHunnys = Boolean(multiFlightData && multiFlightData.priorHunnyCount > 0);
  const activeHoveredHoliday = hoveredIndex !== null ? holidayMap.get(hoveredIndex) : null;
  const activeHoveredIsTargetDate = hoveredIndex !== null ? targetDateIndexSet.has(hoveredIndex) : false;
  const activeHoveredIsPlannedDep = hoveredIndex !== null && plannedDepIndex === hoveredIndex;

  // Smart horizontal clamping for floating hover card so edges never clip
  const getClampedTooltipLeft = (xPct: number): string => {
    const clamped = Math.max(24, Math.min(76, xPct));
    return `${clamped}%`;
  };

  return (
    <div className="panel panel-chart" id="panel-tikimetry">
      {/* Header: Static TIKIMETRY Title + Single Organized Toolbar Row */}
      <div className="tikimetry-header">
        <div className="panel-title" style={{ marginBottom: 0 }}>
          TIKIMETRY
        </div>

        <div className="tikimetry-toolbar-row">
          {/* Left: Animated Asymmetric TIKIALITY ⇄ GROTTOLYTICS Mode Slider */}
          <div className="tikimetry-toolbar-left">
            <div
              ref={modeSliderRef}
              className={`tikimetry-mode-slider ${
                chartTab === 'grottolytics' ? 'is-grottolytics' : 'is-tikiality'
              }`}
              role="tablist"
              aria-label="Tikimetry View"
            >
              <span
                className="tikimetry-mode-thumb"
                aria-hidden="true"
                style={
                  modeThumbStyle
                    ? {
                        width: `${modeThumbStyle.width}px`,
                        transform: `translateX(${modeThumbStyle.left}px)`,
                      }
                    : undefined
                }
              />
              <button
                ref={tikialityTabRef}
                type="button"
                role="tab"
                aria-selected={chartTab === 'tikiality'}
                id="btn-tikimetry-tab-forecast"
                className={`tikimetry-mode-option ${chartTab === 'tikiality' ? 'active' : ''}`}
                onClick={() => setChartTab('tikiality')}
              >
                <span className="tikimetry-mode-emoji is-palm" aria-hidden="true">🌴</span>
                <span>TIKIALITY</span>
              </button>
              <span className="tikimetry-mode-divider" aria-hidden="true" />
              <button
                ref={grottolyticsTabRef}
                type="button"
                role="tab"
                aria-selected={chartTab === 'grottolytics'}
                id="btn-tikimetry-tab-vault"
                className={`tikimetry-mode-option ${chartTab === 'grottolytics' ? 'active' : ''}`}
                onClick={() => setChartTab('grottolytics')}
              >
                <span className="tikimetry-mode-emoji is-coin" aria-hidden="true">🪙</span>
                <span>GROTTOLYTICS ({routeObservations.length})</span>
              </button>
            </div>
          </div>

          {/* Right: Primary Cabin -> Fare Tier -> Bags (+Perks) -> Past Hunnys / Axis */}
          <div className="tikimetry-toolbar-right">
            {/* 1. Primary Cabin Dropdown */}
            <div
              ref={cabinSelectRef}
              className={`custom-select ${isCabinSelectOpen ? 'open' : ''}`}
              id="cs-chart-cabin-switcher"
              style={{
                width: CABIN_BUTTON_WIDTHS[selectedCabin],
                transition: 'width 0.2s ease',
              }}
            >
              <div
                className="custom-select-trigger custom-select-trigger-centered"
                style={{ height: '28px', fontSize: '11px', fontWeight: 700 }}
                onClick={() => {
                  setIsCabinSelectOpen(!isCabinSelectOpen);
                  setIsTierSelectOpen(false);
                }}
              >
                <span className="c-text">{formatCabinDisplay(selectedCabin)}</span>
                <span className="c-arrow">▼</span>
              </div>

              {isCabinSelectOpen && (
                <div
                  className="custom-select-options"
                  style={{ display: 'block', zIndex: 110, minWidth: '164px' }}
                >
                  {CABIN_ORDER.map((c) => {
                    const isAvailable = resolvedAvailableCabins.includes(c);
                    return (
                      <div
                        key={c}
                        className={`custom-option ${selectedCabin === c ? 'selected' : ''} ${
                          !isAvailable ? 'unavailable' : ''
                        }`}
                        aria-disabled={!isAvailable}
                        title={!isAvailable ? getUnavailableCabinTooltip(c) : undefined}
                        onClick={() => {
                          if (!isAvailable) return;
                          if (onSelectCabin) onSelectCabin(c);
                          setIsCabinSelectOpen(false);
                        }}
                        style={{ fontSize: '11px', padding: '6px 10px', whiteSpace: 'nowrap' }}
                      >
                        {formatCabinDisplay(c)}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Fare Tier Dropdown */}
            {onChangeFareTierFilter && (
              <div
                ref={tierSelectRef}
                className={`custom-select ${isTierSelectOpen ? 'open' : ''}`}
                id="cs-chart-tier-switcher"
                style={{
                  width: TIER_BUTTON_WIDTHS[activeTierFilter] || '110px',
                  transition: 'width 0.2s ease',
                }}
              >
                <div
                  className="custom-select-trigger custom-select-trigger-centered"
                  style={{
                    height: '28px',
                    fontSize: '11px',
                    fontWeight: 700,
                    borderColor: activeTierFilter !== 'all' ? 'var(--accent)' : undefined,
                  }}
                  title={`Fare Tier Ladder (${CABIN_LABELS[selectedCabin]}): ${activeTierOption.description}`}
                  onClick={() => {
                    setIsTierSelectOpen(!isTierSelectOpen);
                    setIsCabinSelectOpen(false);
                  }}
                >
                  <span className="c-text" style={{ whiteSpace: 'nowrap' }}>
                    {activeTierOption.emoji} {activeTierOption.shortLabel}
                  </span>
                  <span className="c-arrow">▼</span>
                </div>

                {isTierSelectOpen && (
                  <div
                    className="custom-select-options"
                    style={{
                      display: 'block',
                      zIndex: 110,
                      minWidth: '176px',
                      right: 0,
                      left: 'auto',
                      maxHeight: '260px',
                    }}
                  >
                    {compatibleTierOptions.map((opt, idx) => {
                      const prevOpt = idx > 0 ? compatibleTierOptions[idx - 1] : null;
                      const showDivider = prevOpt !== null && prevOpt.group !== opt.group;
                      const isAvailable = isTierFilterAvailable.get(opt.filter) ?? false;
                      const previewFare = tierPreviewFares[opt.filter];
                      return (
                        <React.Fragment key={opt.filter}>
                          {showDivider && <div className="zurg-tier-divider" role="separator" />}
                          <div
                            className={`custom-option ${
                              activeTierFilter === opt.filter ? 'selected' : ''
                            } ${!isAvailable ? 'unavailable' : ''}`}
                            aria-disabled={!isAvailable}
                            title={!isAvailable ? `No TRAX for ${opt.shortLabel}!` : opt.description}
                            onClick={() => {
                              if (!isAvailable) return;
                              onChangeFareTierFilter(opt.filter);
                              setIsTierSelectOpen(false);
                            }}
                            style={{
                              fontSize: '11px',
                              padding: '6px 10px',
                              whiteSpace: 'nowrap',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '8px',
                            }}
                          >
                            <span>
                              {opt.emoji} {opt.label}
                            </span>
                            {isAvailable && previewFare !== undefined && (
                              <span style={{ fontSize: '10px', opacity: 0.78, fontVariantNumeric: 'tabular-nums' }}>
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
            )}

            {/* 3. Checked Bags (+ Card Perks when bags > 0) */}
            {onChangeCheckedBags && (
              <>
                <div
                  id="ui-tikimetry-bag-selector"
                  className="tikimetry-segmented"
                  title="Adjust Tikimetry fares & carrier rankings for checked luggage"
                >
                  {([0, 1, 2] as CheckedBagOption[]).map((bagCount) => {
                    const isActive = bagPricingConfig.checkedBags === bagCount;
                    return (
                      <button
                        key={bagCount}
                        type="button"
                        id={`btn-tikimetry-bags-${bagCount}`}
                        className={`tikimetry-seg-btn compact ${isActive ? 'active' : ''}`}
                        onClick={() => onChangeCheckedBags(bagCount)}
                      >
                        {bagCount === 0 ? 'Base' : bagCount === 1 ? '🧳 1 Bag' : '🧳 2 Bags'}
                      </button>
                    );
                  })}
                </div>

                {onToggleCardPerks && bagPricingConfig.checkedBags > 0 && (
                  <button
                    type="button"
                    id="btn-tikimetry-card-perks"
                    className={`secondary-btn tikimetry-perk-btn ${
                      bagPricingConfig.applyCardPerks ? 'is-on' : ''
                    }`}
                    onClick={onToggleCardPerks}
                    title={
                      bagPricingConfig.perks.length > 0
                        ? `Airline Card Bag Perks (${
                            bagPricingConfig.applyCardPerks ? 'ON' : 'OFF'
                          }): ${bagPricingConfig.perks
                            .map((p) => `${p.cardName} → ${p.airlineCode} (${p.freeBags} free)`)
                            .join(', ')} — codeshare-safe (operating carrier only)`
                        : 'No airline credit card perks configured in Settings'
                    }
                  >
                    💳 Perks {bagPricingConfig.applyCardPerks ? 'ON' : 'OFF'}
                  </button>
                )}
              </>
            )}

            {/* 4. Contextual Right-Most Control: Ghost Past Hunnys (Tikiality) OR By Date / By D-Day (Grottolytics) */}
            {chartTab === 'tikiality' ? (
              hasPriorHunnys && (
                <button
                  type="button"
                  id="btn-tikimetry-past-hunnys"
                  className={`secondary-btn tikimetry-ghost-toggle ${showPastHunnys ? 'is-on' : ''}`}
                  onClick={() => setShowPastHunnys((v) => !v)}
                  title={
                    showPastHunnys
                      ? `Showing muted past-Hunny high/low bands (${multiFlightData?.priorHunnyCount} prior Hunnys). Click to hide.`
                      : `Past-Hunny high/low bands hidden. Click to overlay ${multiFlightData?.priorHunnyCount} prior Hunnys.`
                  }
                >
                  👻 Past Hunnys
                </button>
              )
            ) : (
              <div
                className="tikimetry-segmented"
                title="By Date plots by Hunny capture date; By D-Day counts down to departure (D-0) with Normal vs. Procrastination Spike curves"
              >
                <button
                  type="button"
                  id="btn-grottolytics-axis-date"
                  className={`tikimetry-seg-btn compact ${vaultXAxis === 'date' ? 'active' : ''}`}
                  onClick={() => setVaultXAxis('date')}
                >
                  By Date
                </button>
                <button
                  type="button"
                  id="btn-grottolytics-axis-dday"
                  className={`tikimetry-seg-btn compact ${vaultXAxis === 'dday' ? 'active' : ''}`}
                  onClick={() => setVaultXAxis('dday')}
                >
                  By D-Day
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: TIKIALITY (MULTI-FLIGHT DOT & LINE + PAST-HUNNY BANDS)        */}
      {/* ==================================================================== */}
      {chartTab === 'tikiality' && (
        <div>
          <div className="chart-wrapper tikimetry-chart-wrapper" style={{ position: 'relative' }}>
            {/* Multi-Flight Comparison Floating Tooltip */}
            {hoveredIndex !== null && (
              <div
                className="tikimetry-hover-card"
                style={{
                  left: getClampedTooltipLeft(toTikialityX(hoveredIndex)),
                }}
              >
                <div className="tikimetry-hover-head">
                  <span>
                    Day {hoveredIndex + 1} · {getDateLabel(hoveredIndex)}
                  </span>
                  {activeHoveredIsPlannedDep && (
                    <span className="tikimetry-hover-tag is-dep">🛫 Target Dep</span>
                  )}
                  {multiFlightData?.bestPoint?.dayIndex === hoveredIndex && (
                    <span className="tikimetry-hover-tag is-best">📌 Best Value</span>
                  )}
                  {activeHoveredIsTargetDate && (
                    <span className="tikimetry-hover-tag is-slice">🎯 Window Slice</span>
                  )}
                  {activeHoveredHoliday && (
                    <span className="tikimetry-hover-tag is-holiday">
                      {activeHoveredHoliday.emoji} {activeHoveredHoliday.name}
                    </span>
                  )}
                </div>

                {multiFlightData ? (
                  <div className="tikimetry-hover-rows">
                    {hoveredFlightRows.map(({ flight, pt, style }, rowIdx) => {
                      if (!pt || pt.price === null) return null;
                      const badgeText = formatFareClassBadge(
                        pt.candidate?.fareClass,
                        pt.candidate?.fareTier
                      );
                      const hasHist =
                        pt.histLow !== null &&
                        pt.histHigh !== null &&
                        (pt.histLow !== pt.price || pt.histHigh !== pt.price);
                      return (
                        <div key={flight.flightKey} className="tikimetry-hover-row">
                          <span className="tikimetry-hover-flight" style={{ color: style.color }}>
                            <span
                              className="tikimetry-hover-swatch"
                              style={{
                                background: style.hollowDot ? 'transparent' : style.color,
                                borderColor: style.color,
                              }}
                            />
                            {flight.flightKey}
                          </span>
                          <strong className="tikimetry-hover-price">
                            ${pt.price}
                            {rowIdx === 0 && hoveredFlightRows.length > 1 ? ' ★' : ''}
                          </strong>
                          {badgeText && (
                            <span
                              className={`fare-tier-badge tier-${(
                                pt.candidate?.fareTier ||
                                normalizeFareTier(undefined, pt.candidate?.fareClass) ||
                                'standard'
                              ).toLowerCase()}`}
                            >
                              {badgeText}
                            </span>
                          )}
                          {bagPricingConfig.checkedBags > 0 && pt.pricing?.appliedPerk && (
                            <span className="tikimetry-hover-perk">💳 $0 bags</span>
                          )}
                          {bagPricingConfig.checkedBags > 0 &&
                            !pt.pricing?.appliedPerk &&
                            pt.pricing &&
                            pt.pricing.bagCostConverted > 0 && (
                              <span className="tikimetry-hover-muted">
                                +${Math.round(pt.pricing.bagCostConverted)} bag
                                {pt.pricing.paidBags > 1 ? 's' : ''}
                              </span>
                            )}
                          {hasHist && (
                            <span className="tikimetry-hover-muted">
                              Past ${pt.histLow}–${pt.histHigh}
                            </span>
                          )}
                          {activeTierFilter !== 'all' && !pt.matchedTierFilter && (
                            <span className="tikimetry-hover-warn">⚠️ Fallback</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="tikimetry-hover-rows">
                    <div className="tikimetry-hover-row">
                      <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                        AeroFlux Estimate
                      </span>
                      <strong className="tikimetry-hover-price">
                        ${Math.round(fallbackTrajectory?.[hoveredIndex] ?? route.currentPrice)}{' '}
                        {route.currency}
                      </strong>
                      {bagPricingConfig.checkedBags > 0 && (
                        <span className="tikimetry-hover-muted">
                          {getBagOptionShortLabel(bagPricingConfig.checkedBags)}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Y-Axis */}
            <div className="y-axis">
              <div className="y-axis-label-vert">Price ({route.currency})</div>
              <span id="ui-y-axis-high">${tikialityScale.high}</span>
              <span id="ui-y-axis-mid">${tikialityScale.mid}</span>
              <span id="ui-y-axis-low">${tikialityScale.low}</span>
            </div>

            {/* Plot Canvas */}
            <div
              className="mock-chart tikimetry-plot-canvas"
              id="ui-mock-chart-container"
              onMouseLeave={() => setHoveredIndex(null)}
            >
              {/* Dashed Horizontal Target Fare Line */}
              {targetLineY !== null && (
                <div className="chart-target-plane tikimetry-overlay-plane">
                  <div
                    className="chart-target-line"
                    style={{
                      position: 'absolute',
                      top: `${targetLineY}%`,
                      left: 0,
                      right: 0,
                      height: 0,
                      borderTop: '2px dashed var(--warning)',
                    }}
                  >
                    <div className="chart-target-badge tikimetry-target-badge">
                      🎯 Target: ${activeTarget}
                    </div>
                  </div>
                </div>
              )}

              {/* PeterPlanifest 🛫 Target Departure Vertical Line */}
              {plannedDepIndex !== null && (
                <div className="tikimetry-overlay-plane">
                  <div
                    className="tikimetry-planned-dep-guide"
                    style={{ left: `${toTikialityX(plannedDepIndex)}%` }}
                    title={`Target Departure: ${formatShortIsoDate(route.plannedDepDate)}`}
                  >
                    <span className="tikimetry-planned-dep-pill">🛫</span>
                  </div>
                </div>
              )}

              {/* Hover Vertical Crosshair */}
              {hoveredIndex !== null && (
                <div className="tikimetry-overlay-plane">
                  <div
                    className="tikimetry-crosshair"
                    style={{ left: `${toTikialityX(hoveredIndex)}%` }}
                  />
                </div>
              )}

              {/* SVG Layer: Gridlines + Past-Hunny Gradient Bands + Solid Multi-Flight Lines */}
              <div className="chart-svg-layer">
                <svg
                  width="100%"
                  height="100%"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  <defs>
                    {multiFlightData?.flights.map((f) => {
                      const style = getFlightSeriesStyle(
                        f.carrierCode,
                        f.sameCarrierIndex,
                        isLightTheme
                      );
                      const safeId = `tiki_grad_${f.flightKey.replace(/[^a-zA-Z0-9]/g, '_')}`;
                      return (
                        <linearGradient key={safeId} id={safeId} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={style.color} stopOpacity={isLightTheme ? 0.16 : 0.2} />
                          <stop offset="50%" stopColor={style.color} stopOpacity={isLightTheme ? 0.08 : 0.1} />
                          <stop offset="100%" stopColor={style.color} stopOpacity={isLightTheme ? 0.18 : 0.22} />
                        </linearGradient>
                      );
                    })}
                  </defs>

                  {/* Subtle horizontal reference grid */}
                  <line x1="0" y1="50" x2="100" y2="50" stroke="var(--border)" strokeOpacity="0.4" strokeWidth="1" vectorEffect="non-scaling-stroke" />

                  {multiFlightData ? (
                    <>
                      {/* Layer 1: Past-Hunny Muted Gradient Ribbons */}
                      {multiFlightData.flights.map((f) => {
                        if (!shouldRenderPastBand(f.flightKey, multiFlightData.flights.length)) {
                          return null;
                        }
                        const style = getFlightSeriesStyle(
                          f.carrierCode,
                          f.sameCarrierIndex,
                          isLightTheme
                        );
                        const safeId = `tiki_grad_${f.flightKey.replace(/[^a-zA-Z0-9]/g, '_')}`;
                        const isFocused = focusedFlightKey === f.flightKey;
                        const bandCoords = f.points.map((p) => {
                          if (p.histLow === null || p.histHigh === null) {
                            return { x: toTikialityX(p.dayIndex), yHigh: null, yLow: null };
                          }
                          const loVal = p.price !== null ? Math.min(p.price, p.histLow) : p.histLow;
                          const hiVal = p.price !== null ? Math.max(p.price, p.histHigh) : p.histHigh;
                          return {
                            x: toTikialityX(p.dayIndex),
                            yHigh: toTikialityY(hiVal),
                            yLow: toTikialityY(loVal),
                          };
                        });
                        const polygons = buildBandPolygonPaths(bandCoords);
                        const histLowLine = buildSegmentedLinePath(
                          f.points.map((p) => ({
                            x: toTikialityX(p.dayIndex),
                            y: p.histLow !== null ? toTikialityY(p.histLow) : null,
                          }))
                        );
                        const histHighLine = buildSegmentedLinePath(
                          f.points.map((p) => ({
                            x: toTikialityX(p.dayIndex),
                            y: p.histHigh !== null ? toTikialityY(p.histHigh) : null,
                          }))
                        );
                        return (
                          <g key={`band_${f.flightKey}`} opacity={isFocused ? 1 : 0.78}>
                            {polygons.map((poly, pi) => (
                              <path key={pi} d={poly} fill={`url(#${safeId})`} stroke="none" />
                            ))}
                            {histLowLine && (
                              <path
                                d={histLowLine}
                                fill="none"
                                stroke={style.color}
                                strokeOpacity={isLightTheme ? 0.35 : 0.42}
                                strokeWidth="1"
                                strokeDasharray="2 3"
                                vectorEffect="non-scaling-stroke"
                              />
                            )}
                            {histHighLine && (
                              <path
                                d={histHighLine}
                                fill="none"
                                stroke={style.color}
                                strokeOpacity={isLightTheme ? 0.25 : 0.3}
                                strokeWidth="1"
                                strokeDasharray="2 3"
                                vectorEffect="non-scaling-stroke"
                              />
                            )}
                          </g>
                        );
                      })}

                      {/* Layer 2: Latest-Hunny Solid Per-Flight Lines */}
                      {multiFlightData.flights.map((f) => {
                        const style = getFlightSeriesStyle(
                          f.carrierCode,
                          f.sameCarrierIndex,
                          isLightTheme
                        );
                        const isDimmed = Boolean(
                          focusedFlightKey && focusedFlightKey !== f.flightKey
                        );
                        const isFocused = focusedFlightKey === f.flightKey;
                        const pathD = buildSegmentedLinePath(
                          f.points.map((p) => ({
                            x: toTikialityX(p.dayIndex),
                            y: p.price !== null ? toTikialityY(p.price) : null,
                          }))
                        );
                        return (
                          <path
                            key={`line_${f.flightKey}`}
                            d={pathD}
                            fill="none"
                            stroke={style.color}
                            strokeWidth={isFocused ? 3 : isDimmed ? 1.4 : 2.3}
                            strokeDasharray={style.dashArray}
                            strokeOpacity={isDimmed ? 0.25 : 0.96}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                          />
                        );
                      })}
                    </>
                  ) : (
                    /* Fallback QA Sandbox Single Dot-and-Line Curve */
                    <path
                      d={buildSegmentedLinePath(
                        (fallbackTrajectory || []).map((pt, idx) => ({
                          x: toTikialityX(idx),
                          y: Number.isFinite(pt) ? toTikialityY(pt) : null,
                        }))
                      )}
                      stroke="var(--accent)"
                      strokeWidth="2.2"
                      fill="none"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                </svg>

                {/* Interactive Dots Layer */}
                {multiFlightData
                  ? multiFlightData.flights.map((f) => {
                      const style = getFlightSeriesStyle(
                        f.carrierCode,
                        f.sameCarrierIndex,
                        isLightTheme
                      );
                      const isDimmed = Boolean(
                        focusedFlightKey && focusedFlightKey !== f.flightKey
                      );
                      return f.points.map((p) => {
                        if (p.price === null) return null;
                        const x = toTikialityX(p.dayIndex);
                        const y = toTikialityY(p.price);
                        const isHovered = hoveredIndex === p.dayIndex;
                        const isBest =
                          multiFlightData.bestPoint?.dayIndex === p.dayIndex &&
                          multiFlightData.bestPoint?.flightKey === f.flightKey;
                        const isTargetDate = targetDateIndexSet.has(p.dayIndex);
                        const isUnmatched = activeTierFilter !== 'all' && !p.matchedTierFilter;
                        return (
                          <React.Fragment key={`dot_${f.flightKey}_${p.dayIndex}`}>
                            {isBest && !isDimmed && (
                              <span
                                className="tikimetry-dot-pin"
                                style={{ left: `${x}%`, top: `calc(${y}% - 15px)` }}
                                title={`Best Value: ${f.flightKey} ($${p.price})`}
                              >
                                📌
                              </span>
                            )}
                            <div
                              className={`chart-scatter-dot ${isBest ? 'verified-spot' : ''}`}
                              style={{
                                left: `${x}%`,
                                top: `${y}%`,
                                width: isHovered ? '10px' : isBest ? '9px' : '7px',
                                height: isHovered ? '10px' : isBest ? '9px' : '7px',
                                backgroundColor: style.hollowDot ? 'var(--bg-input)' : style.color,
                                border: isBest
                                  ? '2px solid var(--warning)'
                                  : isTargetDate
                                    ? '2px solid var(--success)'
                                    : style.hollowDot
                                      ? `2px solid ${style.color}`
                                      : '1.5px solid var(--bg-surface)',
                                boxShadow: isBest
                                  ? '0 0 8px var(--warning)'
                                  : isHovered
                                    ? `0 0 8px ${style.color}`
                                    : undefined,
                                opacity: isDimmed ? 0.2 : isUnmatched && !isHovered ? 0.45 : 1,
                                zIndex: isHovered ? 8 : isBest ? 6 : 4,
                                transition: 'transform 0.12s ease, opacity 0.15s ease',
                                transform: isHovered
                                  ? 'translate(-50%, -50%) scale(1.25)'
                                  : 'translate(-50%, -50%)',
                              }}
                            />
                          </React.Fragment>
                        );
                      });
                    })
                  : (fallbackTrajectory || []).map((pt, idx) => {
                      const x = toTikialityX(idx);
                      const y = toTikialityY(pt);
                      const isBest = fallbackSpotMap.has(idx);
                      const isTargetDate = targetDateIndexSet.has(idx);
                      const isHovered = hoveredIndex === idx;
                      return (
                        <React.Fragment key={`fb_dot_${idx}`}>
                          {(isBest || isTargetDate) && (
                            <span
                              className="tikimetry-dot-pin"
                              style={{ left: `${x}%`, top: `calc(${y}% - 15px)` }}
                            >
                              {isBest && <span>📌</span>}
                              {isTargetDate && <span>🎯</span>}
                            </span>
                          )}
                          <div
                            className={`chart-scatter-dot ${isBest ? 'verified-spot' : ''}`}
                            style={{
                              left: `${x}%`,
                              top: `${y}%`,
                              backgroundColor: isBest ? 'var(--warning)' : 'var(--accent)',
                              border: '1.5px solid var(--bg-surface)',
                              transform: isHovered
                                ? 'translate(-50%, -50%) scale(1.4)'
                                : 'translate(-50%, -50%)',
                              transition: 'transform 0.12s ease',
                            }}
                          />
                        </React.Fragment>
                      );
                    })}

                {/* Holiday Emojis (placed cleanly above the highest point on holiday dates) */}
                {Array.from(holidayMap.entries()).map(([idx, hol]) => {
                  let minY = 50;
                  if (multiFlightData) {
                    const ys = multiFlightData.flights
                      .map((f) => f.points[idx]?.price)
                      .filter((p): p is number => p !== null)
                      .map((p) => toTikialityY(p));
                    if (ys.length > 0) minY = Math.min(...ys);
                  } else if (fallbackTrajectory && fallbackTrajectory[idx] !== undefined) {
                    minY = toTikialityY(fallbackTrajectory[idx]);
                  }
                  return (
                    <span
                      key={`hol_${idx}`}
                      className="holiday-chart-pin"
                      title={`${hol.emoji} ${hol.name}`}
                      style={{
                        position: 'absolute',
                        left: `${toTikialityX(idx)}%`,
                        top: `${Math.max(4, minY - 12)}%`,
                        transform: 'translate(-50%, -50%)',
                        fontSize: '11px',
                        pointerEvents: 'none',
                        zIndex: 5,
                      }}
                    >
                      {hol.emoji}
                    </span>
                  );
                })}
              </div>

              {/* Full-Height Scrub Hover Columns (smooth vertical column hover) */}
              <div className="tikimetry-hover-columns">
                {Array.from({ length: chartHorizon }).map((_, idx) => (
                  <div
                    key={`col_${idx}`}
                    className="tikimetry-hover-col"
                    onMouseEnter={() => setHoveredIndex(idx)}
                  />
                ))}
              </div>

              {/* X-Axis Milestone Labels (inside reserved bottom 28px gutter — never collides with legend) */}
              <div className="tikimetry-xaxis-rail">
                {Array.from({ length: chartHorizon }).map((_, i) => {
                  const isStart = i === 0;
                  const isEnd = i === chartHorizon - 1;
                  const isMid = i === Math.floor(chartHorizon / 2) && !isStart && !isEnd;
                  if (!isStart && !isMid && !isEnd) return null;
                  return (
                    <div
                      key={`txl_${i}`}
                      className={`tikimetry-xaxis-tick ${
                        isStart ? 'is-start' : isEnd ? 'is-end' : 'is-mid'
                      }`}
                      style={{ left: `${toTikialityX(i)}%` }}
                    >
                      <span className="date">{getDateLabel(i)}</span>
                      <span>Day {i + 1}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Interactive Flight Legend Strip */}
          {multiFlightData && (
            <div className="tikimetry-legend-bar">
              <div className="tikimetry-legend-flights">
                {multiFlightData.flights.map((f) => {
                  const style = getFlightSeriesStyle(
                    f.carrierCode,
                    f.sameCarrierIndex,
                    isLightTheme
                  );
                  const isFocused = focusedFlightKey === f.flightKey;
                  const isDimmed = Boolean(focusedFlightKey && !isFocused);
                  return (
                    <button
                      key={f.flightKey}
                      type="button"
                      className={`tikimetry-legend-flight-btn ${isFocused ? 'is-focused' : ''} ${
                        isDimmed ? 'is-dimmed' : ''
                      }`}
                      style={{
                        borderColor: isFocused ? style.color : undefined,
                      }}
                      onClick={() =>
                        setFocusedFlightKey((prev) =>
                          prev === f.flightKey ? null : f.flightKey
                        )
                      }
                      title={
                        isFocused
                          ? `Showing ${f.flightKey} solo — click to show all flights`
                          : `Click to focus ${f.flightKey} and its past-Hunny band`
                      }
                    >
                      <span
                        className="tikimetry-legend-line"
                        style={{
                          borderTopColor: style.color,
                          borderTopStyle: style.dashArray ? 'dashed' : 'solid',
                        }}
                      />
                      <span className="tikimetry-legend-code" style={{ color: style.color }}>
                        {f.flightKey}
                      </span>
                      <span className="tikimetry-legend-price">low ${f.minPrice}</span>
                    </button>
                  );
                })}
              </div>

              <div className="tikimetry-legend-meta">
                {showPastHunnys && multiFlightData.priorHunnyCount > 0 && (
                  <span>
                    ░ Past Hunnys ({multiFlightData.priorHunnyRangeLabel}
                    {multiFlightData.flights.length > 2 && !focusedFlightKey
                      ? ' · click flight to isolate'
                      : ''}
                    )
                  </span>
                )}
                {route.plannedDepDate && plannedDepIndex !== null && (
                  <span>· 🛫 {formatShortIsoDate(route.plannedDepDate)}</span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: GROTTOLYTICS (PER-FLIGHT HISTORY + TYPICAL BAND + CONE)       */}
      {/* ==================================================================== */}
      {chartTab === 'grottolytics' && (
        <div>
          {!grottolyticsModel || grottolyticsModel.snapshots.length < 2 ? (
            <div className="tikimetry-empty-state">
              <div style={{ fontSize: '24px' }}>🪙</div>
              <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text-main)' }}>
                {routeObservations.length === 0
                  ? `No Vault Hunnys Yet for ${route.origin} ➔ ${route.dest} (${CABIN_LABELS[selectedCabin]})`
                  : `1 Vault Hunny Captured — Need 1 More to Plot Grottolytics`}
              </div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', maxWidth: '430px' }}>
                Capture at least 2 Hunnys to unlock per-flight trendlines, Google Flights Typical
                Range shading, and Normal vs. Procrastination Spike projections.
              </div>
            </div>
          ) : (
            <>
              {/* Quiet Scope Strip (zero pills, clean inline typography) */}
              <div className="tikimetry-grotto-scope">
                <span>
                  {grottolyticsModel.anchoredDepDate
                    ? `🛫 Tracking Target Departure ${formatShortIsoDate(
                        grottolyticsModel.anchoredDepDate
                      )} (D-${grottolyticsModel.latestDday})`
                    : `📅 Tracking Window Lowest (${route.travelWindow || route.depDate})`}
                </span>
                {grottolyticsModel.projections.length > 1 && (
                  <span>· Dashed cone modeled from current Hunnys &amp; AP fare fences</span>
                )}
              </div>

              <div className="chart-wrapper tikimetry-chart-wrapper" style={{ position: 'relative' }}>
                {/* Floating Hover Tooltip: Observed Hunny Snapshot OR Forward Modeled Checkpoint */}
                {hoveredVaultSnapIdx !== null && grottolyticsModel.snapshots[hoveredVaultSnapIdx] && (
                  <div
                    className="tikimetry-hover-card"
                    style={{
                      left: getClampedTooltipLeft(
                        grottolyticsModel.snapshots[hoveredVaultSnapIdx].xPct
                      ),
                    }}
                  >
                    <div className="tikimetry-hover-head">
                      <span>
                        {grottolyticsModel.snapshots[hoveredVaultSnapIdx].fullTimestampLabel} · D-
                        {grottolyticsModel.snapshots[hoveredVaultSnapIdx].daysToDeparture}
                      </span>
                      <span className="tikimetry-hover-muted">
                        {grottolyticsModel.snapshots[hoveredVaultSnapIdx].offerCount} TRAX
                      </span>
                    </div>
                    <div className="tikimetry-hover-rows">
                      {grottolyticsModel.flights
                        .map((f) => ({
                          f,
                          pt: f.points[hoveredVaultSnapIdx],
                          style: getFlightSeriesStyle(f.carrierCode, f.sameCarrierIndex, isLightTheme),
                        }))
                        .filter((item) => item.pt && item.pt.price !== null)
                        .sort((a, b) => (a.pt!.price ?? Infinity) - (b.pt!.price ?? Infinity))
                        .map(({ f, pt, style }) => (
                          <div key={f.flightKey} className="tikimetry-hover-row">
                            <span className="tikimetry-hover-flight" style={{ color: style.color }}>
                              <span
                                className="tikimetry-hover-swatch"
                                style={{
                                  background: style.hollowDot ? 'transparent' : style.color,
                                  borderColor: style.color,
                                }}
                              />
                              {f.flightKey}
                            </span>
                            <strong className="tikimetry-hover-price">${pt!.price}</strong>
                            {pt!.fareTier && (
                              <span className={`fare-tier-badge tier-${pt!.fareTier.toLowerCase()}`}>
                                {pt!.fareClass || pt!.fareTier}
                              </span>
                            )}
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {hoveredProjIdx !== null && grottolyticsModel.projections[hoveredProjIdx] && (
                  <div
                    className="tikimetry-hover-card"
                    style={{
                      left: getClampedTooltipLeft(
                        grottolyticsModel.projections[hoveredProjIdx].xPct
                      ),
                    }}
                  >
                    <div className="tikimetry-hover-head">
                      <span>
                        {grottolyticsModel.projections[hoveredProjIdx].label} ·{' '}
                        {grottolyticsModel.projections[hoveredProjIdx].milestoneNote || 'Projected'}
                      </span>
                      <span className="tikimetry-hover-tag is-modeled">Modeled</span>
                    </div>
                    <div className="tikimetry-hover-rows">
                      <div className="tikimetry-hover-row">
                        <span style={{ color: 'var(--success)', fontWeight: 700 }}>
                          Normal Pace
                        </span>
                        <strong className="tikimetry-hover-price">
                          ~${grottolyticsModel.projections[hoveredProjIdx].normalPrice}
                        </strong>
                      </div>
                      <div className="tikimetry-hover-row">
                        <span style={{ color: 'var(--warning)', fontWeight: 700 }}>
                          Procrastination Spike
                        </span>
                        <strong className="tikimetry-hover-price">
                          ~${grottolyticsModel.projections[hoveredProjIdx].spikePrice}
                        </strong>
                      </div>
                    </div>
                  </div>
                )}

                {/* Y-Axis */}
                <div className="y-axis">
                  <div className="y-axis-label-vert">Grotto ({route.currency})</div>
                  <span>${grottolyticsModel.scale.high}</span>
                  <span>${grottolyticsModel.scale.mid}</span>
                  <span>${grottolyticsModel.scale.low}</span>
                </div>

                {/* Plot Canvas */}
                <div
                  className="mock-chart tikimetry-plot-canvas"
                  onMouseLeave={() => {
                    setHoveredVaultSnapIdx(null);
                    setHoveredProjIdx(null);
                  }}
                >
                  {/* Target Fare Reference Line */}
                  {grottoTargetY !== null && (
                    <div className="chart-target-plane tikimetry-overlay-plane">
                      <div
                        style={{
                          position: 'absolute',
                          top: `${grottoTargetY}%`,
                          left: 0,
                          right: 0,
                          height: 0,
                          borderTop: '2px dashed var(--warning)',
                        }}
                      >
                        <div className="chart-target-badge tikimetry-target-badge">
                          🎯 Target: ${activeTarget}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Typical Market Range Label */}
                  {grottolyticsModel.typicalLow !== null &&
                    grottolyticsModel.typicalHigh !== null && (
                      <div className="tikimetry-overlay-plane">
                        <div
                          className="tikimetry-typical-label"
                          style={{
                            top: `${Math.max(
                              3,
                              toGrottoY(grottolyticsModel.typicalHigh) + 2
                            )}%`,
                          }}
                        >
                          Typical ${grottolyticsModel.typicalLow}–${grottolyticsModel.typicalHigh}
                        </div>
                      </div>
                    )}

                  {/* Vertical "Today" Divider when forward cone is visible */}
                  {grottolyticsModel.todayXPct !== null && (
                    <div className="tikimetry-overlay-plane">
                      <div
                        className="tikimetry-today-divider"
                        style={{ left: `${grottolyticsModel.todayXPct}%` }}
                      >
                        <span className="tikimetry-today-tag">
                          Today (D-{grottolyticsModel.latestDday})
                        </span>
                      </div>
                    </div>
                  )}

                  {/* SVG Layer: Typical Band + Forward Cone + Per-Flight Observed Lines */}
                  <div className="chart-svg-layer">
                    <svg
                      width="100%"
                      height="100%"
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                    >
                      <defs>
                        <linearGradient id="grotto_spike_cone" x1="0" y1="0" x2="1" y2="0">
                          <stop offset="0%" stopColor="var(--warning)" stopOpacity="0.06" />
                          <stop offset="100%" stopColor="var(--warning)" stopOpacity="0.22" />
                        </linearGradient>
                      </defs>

                      {/* Google Flights Typical Market Range Band */}
                      {grottolyticsModel.typicalLow !== null &&
                        grottolyticsModel.typicalHigh !== null && (() => {
                          const yTop = toGrottoY(grottolyticsModel.typicalHigh);
                          const yBot = toGrottoY(grottolyticsModel.typicalLow);
                          return (
                            <rect
                              x="0"
                              y={yTop}
                              width="100"
                              height={Math.max(1, yBot - yTop)}
                              fill="var(--accent)"
                              fillOpacity={isLightTheme ? 0.07 : 0.09}
                            />
                          );
                        })()}

                      {/* Forward Cone Shaded Fill + Dashed Normal & Procrastination Spike Curves */}
                      {grottolyticsModel.projections.length >= 2 && (() => {
                        const projs = grottolyticsModel.projections;
                        const spikePath = projs
                          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.xPct.toFixed(2)} ${toGrottoY(p.spikePrice).toFixed(2)}`)
                          .join(' ');
                        const normalPath = projs
                          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.xPct.toFixed(2)} ${toGrottoY(p.normalPrice).toFixed(2)}`)
                          .join(' ');
                        const conePoly = `${spikePath} ${[...projs]
                          .reverse()
                          .map((p) => `L ${p.xPct.toFixed(2)} ${toGrottoY(p.normalPrice).toFixed(2)}`)
                          .join(' ')} Z`;
                        return (
                          <g>
                            <path d={conePoly} fill="url(#grotto_spike_cone)" stroke="none" />
                            <path
                              d={normalPath}
                              fill="none"
                              stroke="var(--success)"
                              strokeWidth="1.9"
                              strokeDasharray="4 3"
                              strokeOpacity="0.9"
                              vectorEffect="non-scaling-stroke"
                            />
                            <path
                              d={spikePath}
                              fill="none"
                              stroke="var(--warning)"
                              strokeWidth="2.1"
                              strokeDasharray="5 3"
                              strokeOpacity="0.95"
                              vectorEffect="non-scaling-stroke"
                            />
                          </g>
                        );
                      })()}

                      {/* Per-Flight Observed Solid Lines */}
                      {grottolyticsModel.flights.map((f) => {
                        const style = getFlightSeriesStyle(
                          f.carrierCode,
                          f.sameCarrierIndex,
                          isLightTheme
                        );
                        const isDimmed = Boolean(
                          focusedFlightKey && focusedFlightKey !== f.flightKey
                        );
                        const pathD = buildSegmentedLinePath(
                          f.points.map((p) => ({
                            x: p.xPct,
                            y: p.price !== null ? toGrottoY(p.price) : null,
                          }))
                        );
                        return (
                          <path
                            key={`gl_${f.flightKey}`}
                            d={pathD}
                            fill="none"
                            stroke={style.color}
                            strokeWidth={focusedFlightKey === f.flightKey ? 3 : isDimmed ? 1.4 : 2.3}
                            strokeDasharray={style.dashArray}
                            strokeOpacity={isDimmed ? 0.25 : 0.96}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                          />
                        );
                      })}
                    </svg>

                    {/* Observed Flight Dots */}
                    {grottolyticsModel.flights.map((f) => {
                      const style = getFlightSeriesStyle(
                        f.carrierCode,
                        f.sameCarrierIndex,
                        isLightTheme
                      );
                      const isDimmed = Boolean(
                        focusedFlightKey && focusedFlightKey !== f.flightKey
                      );
                      return f.points.map((p) => {
                        if (p.price === null) return null;
                        const isHovered = hoveredVaultSnapIdx === p.obsIndex;
                        return (
                          <div
                            key={`gd_${f.flightKey}_${p.obsId}`}
                            className="chart-scatter-dot"
                            style={{
                              left: `${p.xPct}%`,
                              top: `${toGrottoY(p.price)}%`,
                              width: isHovered ? '10px' : '7.5px',
                              height: isHovered ? '10px' : '7.5px',
                              backgroundColor: style.hollowDot ? 'var(--bg-input)' : style.color,
                              border: style.hollowDot
                                ? `2px solid ${style.color}`
                                : '1.5px solid var(--bg-surface)',
                              opacity: isDimmed ? 0.22 : 1,
                              cursor: 'pointer',
                              pointerEvents: 'auto',
                              zIndex: isHovered ? 9 : 5,
                            }}
                            onMouseEnter={() => {
                              setHoveredProjIdx(null);
                              setHoveredVaultSnapIdx(p.obsIndex);
                            }}
                            onMouseLeave={() => setHoveredVaultSnapIdx(null)}
                          />
                        );
                      });
                    })}

                    {/* Projected Checkpoint Interactive Dots (Normal & Spike) */}
                    {grottolyticsModel.projections.slice(1).map((proj, relIdx) => {
                      const actualIdx = relIdx + 1;
                      const isHovered = hoveredProjIdx === actualIdx;
                      return (
                        <React.Fragment key={`gp_${proj.dday}`}>
                          <div
                            className="chart-scatter-dot"
                            style={{
                              left: `${proj.xPct}%`,
                              top: `${toGrottoY(proj.spikePrice)}%`,
                              width: isHovered ? '9px' : '6.5px',
                              height: isHovered ? '9px' : '6.5px',
                              backgroundColor: 'var(--bg-input)',
                              border: '2px solid var(--warning)',
                              cursor: 'pointer',
                              pointerEvents: 'auto',
                              zIndex: isHovered ? 9 : 4,
                            }}
                            onMouseEnter={() => {
                              setHoveredVaultSnapIdx(null);
                              setHoveredProjIdx(actualIdx);
                            }}
                            onMouseLeave={() => setHoveredProjIdx(null)}
                          />
                          <div
                            className="chart-scatter-dot"
                            style={{
                              left: `${proj.xPct}%`,
                              top: `${toGrottoY(proj.normalPrice)}%`,
                              width: isHovered ? '9px' : '6.5px',
                              height: isHovered ? '9px' : '6.5px',
                              backgroundColor: 'var(--bg-input)',
                              border: '2px solid var(--success)',
                              cursor: 'pointer',
                              pointerEvents: 'auto',
                              zIndex: isHovered ? 9 : 4,
                            }}
                            onMouseEnter={() => {
                              setHoveredVaultSnapIdx(null);
                              setHoveredProjIdx(actualIdx);
                            }}
                            onMouseLeave={() => setHoveredProjIdx(null)}
                          />
                        </React.Fragment>
                      );
                    })}
                  </div>

                  {/* X-Axis Milestone Labels (inside reserved bottom 28px gutter — never collides with legend) */}
                  <div className="tikimetry-xaxis-rail">
                    {grottolyticsModel.projections.length >= 2 ? (
                      <>
                        <div
                          className="tikimetry-xaxis-tick is-start"
                          style={{ left: `${grottolyticsModel.snapshots[0].xPct}%` }}
                        >
                          <span className="date">
                            D-{grottolyticsModel.snapshots[0].daysToDeparture}
                          </span>
                          <span>{grottolyticsModel.snapshots[0].shortDateLabel}</span>
                        </div>

                        {grottolyticsModel.todayXPct !== null &&
                          grottolyticsModel.todayXPct > 14 &&
                          grottolyticsModel.todayXPct < 86 && (
                            <div
                              className="tikimetry-xaxis-tick is-mid"
                              style={{ left: `${grottolyticsModel.todayXPct}%` }}
                            >
                              <span className="date">D-{grottolyticsModel.latestDday}</span>
                              <span>Today</span>
                            </div>
                          )}

                        <div
                          className="tikimetry-xaxis-tick is-end"
                          style={{ left: '100%' }}
                        >
                          <span className="date">D-0</span>
                          <span>
                            {grottolyticsModel.anchoredDepDate
                              ? formatShortIsoDate(grottolyticsModel.anchoredDepDate)
                              : 'Dep'}
                          </span>
                        </div>
                      </>
                    ) : (
                      grottolyticsModel.snapshots.map((snap, idx) => {
                        const isStart = idx === 0;
                        const isEnd = idx === grottolyticsModel.snapshots.length - 1;
                        const isMid =
                          idx === Math.floor((grottolyticsModel.snapshots.length - 1) / 2) &&
                          !isStart &&
                          !isEnd;
                        if (!isStart && !isMid && !isEnd) return null;
                        return (
                          <div
                            key={`gxl_${snap.id}`}
                            className={`tikimetry-xaxis-tick ${
                              isStart ? 'is-start' : isEnd ? 'is-end' : 'is-mid'
                            }`}
                            style={{ left: `${snap.xPct}%` }}
                          >
                            <span className="date">
                              {vaultXAxis === 'date'
                                ? snap.shortDateLabel
                                : `D-${snap.daysToDeparture}`}
                            </span>
                            <span>
                              {vaultXAxis === 'date'
                                ? `D-${snap.daysToDeparture}`
                                : snap.shortDateLabel}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {/* Grottolytics Interactive Legend */}
              <div className="tikimetry-legend-bar">
                <div className="tikimetry-legend-flights">
                  {grottolyticsModel.flights.map((f) => {
                    const style = getFlightSeriesStyle(
                      f.carrierCode,
                      f.sameCarrierIndex,
                      isLightTheme
                    );
                    const isFocused = focusedFlightKey === f.flightKey;
                    const isDimmed = Boolean(focusedFlightKey && !isFocused);
                    return (
                      <button
                        key={f.flightKey}
                        type="button"
                        className={`tikimetry-legend-flight-btn ${isFocused ? 'is-focused' : ''} ${
                          isDimmed ? 'is-dimmed' : ''
                        }`}
                        style={{ borderColor: isFocused ? style.color : undefined }}
                        onClick={() =>
                          setFocusedFlightKey((prev) =>
                            prev === f.flightKey ? null : f.flightKey
                          )
                        }
                      >
                        <span
                          className="tikimetry-legend-line"
                          style={{
                            borderTopColor: style.color,
                            borderTopStyle: style.dashArray ? 'dashed' : 'solid',
                          }}
                        />
                        <span className="tikimetry-legend-code" style={{ color: style.color }}>
                          {f.flightKey}
                        </span>
                        <span className="tikimetry-legend-price">${f.latestPrice}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="tikimetry-legend-meta">
                  {grottolyticsModel.projections.length >= 2 && (
                    <>
                      <span>
                        <strong style={{ color: 'var(--success)' }}>╌╌</strong> Normal Pace
                      </span>
                      <span>
                        · <strong style={{ color: 'var(--warning)' }}>╌╌</strong> Procrastination
                        Spike (est.)
                      </span>
                    </>
                  )}
                  {grottolyticsModel.typicalLow !== null &&
                    grottolyticsModel.typicalHigh !== null && (
                      <span>
                        {grottolyticsModel.projections.length >= 2 ? ' · ' : ''}░ Typical Range
                      </span>
                    )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
