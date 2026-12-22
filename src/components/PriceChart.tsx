import React, { useState, useMemo } from 'react';
import {
  Route,
  ChartFormat,
  VerifiedSpot,
  CabinClass,
  HolidayEvent,
  BagPricingConfig,
  CheckedBagOption,
} from '../types';
import { detectHolidayWindow, generateCabinSpecificTrajectory } from '../engine/aeroflux';
import { useOutsideClick } from '../hooks/useOutsideClick';
import { MarketObservation } from '../services/marketVault';
import {
  filterVaultObservations,
  computeTrendSeries,
  TrendPoint,
} from '../engine/vaultAnalytics';
import {
  DEFAULT_BAG_PRICING_CONFIG,
  ResolvedDateWinner,
  computeObservationBagAdjustedFare,
  getBagOptionShortLabel,
  pickBestCandidateForDate,
} from '../engine/bagPricing';

interface PriceChartProps {
  route: Route;
  selectedCabin?: CabinClass;
  onSelectCabin?: (cabin: CabinClass) => void;
  vaultObservations?: MarketObservation[];
  bagPricingConfig?: BagPricingConfig;
  onChangeCheckedBags?: (bags: CheckedBagOption) => void;
  onToggleCardPerks?: () => void;
}

const CABIN_LABELS: Record<CabinClass, string> = {
  economy: 'Economy',
  premium: 'Premium Economy',
  business: 'Business',
  first: 'First',
};

const CABIN_MULTIPLIER: Record<CabinClass, number> = {
  economy: 1.0,
  premium: 1.65,
  business: 3.2,
  first: 4.8,
};

const CABIN_BUTTON_WIDTHS: Record<CabinClass, string> = {
  economy: '124px',
  premium: '185px',
  business: '134px',
  first: '108px',
};

const FORMAT_BUTTON_WIDTHS: Record<ChartFormat, string> = {
  bar: '134px',
  line: '138px',
};

export const PriceChart: React.FC<PriceChartProps> = ({
  route,
  selectedCabin = 'economy',
  onSelectCabin,
  vaultObservations = [],
  bagPricingConfig = DEFAULT_BAG_PRICING_CONFIG,
  onChangeCheckedBags,
  onToggleCardPerks,
}) => {
  const [chartTab, setChartTab] = useState<'forecast' | 'vault'>('forecast');
  const [chartFormat, setChartFormat] = useState<ChartFormat>('bar');
  const [vaultXAxis, setVaultXAxis] = useState<'date' | 'dday'>('date');
  const [includeSandbox, setIncludeSandbox] = useState<boolean>(false);
  const [corridorWideDates, setCorridorWideDates] = useState<boolean>(false);

  const [isFormatSelectOpen, setIsFormatSelectOpen] = useState(false);
  const [isCabinSelectOpen, setIsCabinSelectOpen] = useState(false);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [hoveredVaultIdx, setHoveredVaultIdx] = useState<number | null>(null);

  const cabinSelectRef = useOutsideClick<HTMLDivElement>(isCabinSelectOpen, () =>
    setIsCabinSelectOpen(false)
  );
  const formatSelectRef = useOutsideClick<HTMLDivElement>(isFormatSelectOpen, () =>
    setIsFormatSelectOpen(false)
  );

  const isAgentWindowTracked = Boolean(route.poohtraxId || route.agentRouteId);

  const parseLocalIsoDate = (iso?: string): Date => {
    if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) {
      const [y, m, d] = iso.trim().split('-').map(Number);
      return new Date(y, m - 1, d, 12, 0, 0);
    }
    const parsed = iso ? new Date(iso) : new Date();
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  };

  // For G-Agent window-tracked Poohs, anchor Tikimetry directly to the latest observed travel window matrix
  const latestWindowObs = useMemo(() => {
    if (!isAgentWindowTracked || !vaultObservations || vaultObservations.length === 0) return null;
    const matches = vaultObservations.filter(
      (o) =>
        o.windowDateMatrix &&
        o.windowDateMatrix.length >= 2 &&
        ((route.poohtraxId && o.poohtraxId === route.poohtraxId) ||
          (route.agentRouteId && o.agentRouteId === route.agentRouteId))
    );
    if (matches.length === 0) return null;
    matches.sort((a, b) =>
      (b.observedAt || b.createdAt || '').localeCompare(a.observedAt || a.createdAt || '')
    );
    return matches[0];
  }, [isAgentWindowTracked, vaultObservations, route.poohtraxId, route.agentRouteId]);

  const windowEntries = useMemo(() => {
    if (!latestWindowObs?.windowDateMatrix || latestWindowObs.windowDateMatrix.length < 2) {
      return null;
    }
    return [...latestWindowObs.windowDateMatrix].sort((a, b) =>
      a.depDate.localeCompare(b.depDate)
    );
  }, [latestWindowObs]);

  // Autonomous cabin-specific trajectory modeling (or live G-Agent window-date curve)
  const baseCabin = route.cabin || 'economy';
  const multiplier = CABIN_MULTIPLIER[selectedCabin] / CABIN_MULTIPLIER[baseCabin];

  const resolvedWindowEntries: ResolvedDateWinner[] | null = useMemo(() => {
    if (!windowEntries || !latestWindowObs) return null;
    const fallbackFx =
      (latestWindowObs.fxToUsd && latestWindowObs.fxToUsd > 0
        ? latestWindowObs.fxToUsd
        : latestWindowObs.fxCadToUsd && latestWindowObs.fxCadToUsd > 0
          ? latestWindowObs.fxCadToUsd
          : 0.7);
    return windowEntries.map((entry) =>
      pickBestCandidateForDate(entry, bagPricingConfig, route.currency, fallbackFx)
    );
  }, [windowEntries, latestWindowObs, bagPricingConfig, route.currency]);

  const effectiveDataPoints = useMemo(() => {
    if (resolvedWindowEntries) {
      return resolvedWindowEntries.map((resolved) =>
        Math.round(Math.max(1, resolved.pricing.totalPrice * multiplier))
      );
    }
    return generateCabinSpecificTrajectory(route, selectedCabin);
  }, [resolvedWindowEntries, route, selectedCabin, multiplier]);

  const chartHorizon = windowEntries ? windowEntries.length : route.horizon;

  const maxVal = Math.max(...effectiveDataPoints);
  const minVal = Math.min(...effectiveDataPoints);
  const cHigh = Math.ceil(maxVal * 1.10);
  const cLow = Math.floor(minVal * 0.90);
  const cMid = Math.round((cHigh + cLow) / 2);
  const cRange = Math.max(1, cHigh - cLow);

  const baseDate = windowEntries
    ? parseLocalIsoDate(windowEntries[0].depDate)
    : parseLocalIsoDate(route.depDate);

  // Map of verified spots by dayIndex
  const spotMap = new Map<number, VerifiedSpot>();
  if (resolvedWindowEntries && selectedCabin === baseCabin) {
    // Highlight the best-value (lowest effective fare) date in the observed G-Agent travel window
    let bestIdx = 0;
    let bestPrice = Infinity;
    effectiveDataPoints.forEach((p, idx) => {
      if (p < bestPrice) {
        bestPrice = p;
        bestIdx = idx;
      }
    });
    const bestResolved = resolvedWindowEntries[bestIdx];
    if (bestResolved) {
      spotMap.set(bestIdx, {
        dayIndex: bestIdx,
        price: effectiveDataPoints[bestIdx],
        date: bestResolved.depDate,
        carrier: `${bestResolved.winner.carrierCode} ${bestResolved.winner.flightNumber}`.trim(),
        note: bestResolved.pricing.appliedPerk
          ? `Best Value (${bestResolved.pricing.appliedPerk.cardName})`
          : 'Best Value in G-Agent Window',
        cabin: selectedCabin,
      });
    }
  } else if (route.verifiedSpots) {
    route.verifiedSpots.forEach((spot) => {
      const spotCabin = spot.cabin || baseCabin;
      if (spotCabin === selectedCabin) {
        spotMap.set(spot.dayIndex, {
          ...spot,
          price: Math.round(spot.price),
        });
      } else if (!spot.cabin && !spotMap.has(spot.dayIndex)) {
        spotMap.set(spot.dayIndex, {
          ...spot,
          price: Math.round(spot.price * multiplier),
        });
      }
    });
  }

  // Map of holidays by dayIndex
  const holidayMap = new Map<number, HolidayEvent>();
  for (let i = 0; i < chartHorizon; i++) {
    let routeHol: HolidayEvent | null = null;
    if (!windowEntries && route.holidayDays && route.holidayDays.length > 0) {
      const item = route.holidayDays[i];
      if (item) {
        if ('holiday' in item) {
          routeHol = (item as { dayIndex: number; holiday: HolidayEvent }).holiday;
        } else {
          routeHol = item as HolidayEvent;
        }
      }
    }

    if (routeHol) {
      holidayMap.set(i, routeHol);
    } else {
      const d = windowEntries
        ? parseLocalIsoDate(windowEntries[i].depDate)
        : (() => {
            const tmp = new Date(baseDate);
            tmp.setDate(tmp.getDate() + i);
            return tmp;
          })();
      const hol = detectHolidayWindow(d, route.origin, route.dest);
      if (hol) holidayMap.set(i, hol);
    }
  }

  // Pre-calculate line path and scatter dots (Forecast mode)
  let linePath = '';
  const scatterDots: {
    x: number;
    y: number;
    isVerifiedSpot: boolean;
    holiday?: HolidayEvent;
    index: number;
  }[] = [];

  if (chartFormat === 'line') {
    for (let i = 0; i < chartHorizon; i++) {
      const px = chartHorizon > 1 ? (i / (chartHorizon - 1)) * 100 : 50;
      const pt = Number.isFinite(effectiveDataPoints[i])
        ? effectiveDataPoints[i]
        : route.currentPrice;
      const py = 100 - ((pt - cLow) / cRange) * 100;
      scatterDots.push({
        x: px,
        y: py,
        isVerifiedSpot: spotMap.has(i),
        holiday: holidayMap.get(i),
        index: i,
      });
      linePath += `${i === 0 ? 'M' : 'L'} ${px} ${py} `;
    }
  }

  const getDateLabel = (offsetDays: number) => {
    const d = windowEntries && windowEntries[offsetDays]
      ? parseLocalIsoDate(windowEntries[offsetDays].depDate)
      : (() => {
          const tmp = new Date(baseDate);
          tmp.setDate(tmp.getDate() + offsetDays);
          return tmp;
        })();
    return d.toLocaleDateString('en-US', {
      month: 'numeric',
      day: 'numeric',
      year: '2-digit',
    });
  };

  const activeHoveredResolved =
    hoveredIndex !== null && resolvedWindowEntries && resolvedWindowEntries[hoveredIndex]
      ? resolvedWindowEntries[hoveredIndex]
      : null;

  // Active target fare calculation for dashed line
  const activeTarget = route.targetFares?.[selectedCabin];
  let targetLineY: number | null = null;
  if (activeTarget !== undefined) {
    const rawY = 100 - ((activeTarget - cLow) / cRange) * 100;
    targetLineY = Math.max(0, Math.min(100, rawY));
  }

  const activeHoveredSpot = hoveredIndex !== null ? spotMap.get(hoveredIndex) : null;
  const activeHoveredHoliday = hoveredIndex !== null ? holidayMap.get(hoveredIndex) : null;

  // ============================================================================
  // OPTION B: VAULT TRENDS SERIES (LIVE-ONLY DEFAULT + SANDBOX TOGGLE)
  // ============================================================================

  const vaultFiltered = useMemo(() => {
    return filterVaultObservations(vaultObservations, {
      origin: route.origin,
      dest: route.dest,
      depDate: corridorWideDates || isAgentWindowTracked ? undefined : route.depDate || undefined,
      poohtraxId: corridorWideDates ? undefined : route.poohtraxId || undefined,
      agentRouteId: corridorWideDates ? undefined : route.agentRouteId || undefined,
      cabin: selectedCabin,
      currency: route.currency,
      includeSandbox,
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
    includeSandbox,
    corridorWideDates,
    isAgentWindowTracked,
  ]);

  // Also check if sandbox pulls or corridor-wide pulls exist when current filter has < 2 points
  const sandboxAvailableCount = useMemo(() => {
    if (includeSandbox) return 0;
    return filterVaultObservations(vaultObservations, {
      origin: route.origin,
      dest: route.dest,
      depDate: corridorWideDates || isAgentWindowTracked ? undefined : route.depDate || undefined,
      poohtraxId: corridorWideDates ? undefined : route.poohtraxId || undefined,
      agentRouteId: corridorWideDates ? undefined : route.agentRouteId || undefined,
      cabin: selectedCabin,
      currency: route.currency,
      includeSandbox: true,
      dedupeCached: true,
    }).length;
  }, [
    vaultObservations,
    route.origin,
    route.dest,
    route.depDate,
    route.poohtraxId,
    route.agentRouteId,
    route.currency,
    selectedCabin,
    includeSandbox,
    corridorWideDates,
    isAgentWindowTracked,
  ]);

  const corridorOtherDatesCount = useMemo(() => {
    if (corridorWideDates || (!route.depDate && !isAgentWindowTracked)) return 0;
    const allDates = filterVaultObservations(vaultObservations, {
      origin: route.origin,
      dest: route.dest,
      cabin: selectedCabin,
      currency: route.currency,
      includeSandbox,
      dedupeCached: true,
    });
    return Math.max(0, allDates.length - vaultFiltered.length);
  }, [
    vaultObservations,
    route.origin,
    route.dest,
    route.depDate,
    route.currency,
    selectedCabin,
    includeSandbox,
    corridorWideDates,
    isAgentWindowTracked,
    vaultFiltered.length,
  ]);

  const vaultSeries: TrendPoint[] = useMemo(() => {
    const baseSeries = computeTrendSeries(vaultFiltered, vaultXAxis);
    if (bagPricingConfig.checkedBags === 0) return baseSeries;

    const obsById = new Map(vaultFiltered.map((o) => [o.id, o]));
    return baseSeries.map((pt) => {
      const obs = obsById.get(pt.id);
      if (!obs) return pt;
      const adj = computeObservationBagAdjustedFare(obs, bagPricingConfig, route.currency);
      const delta = adj.price - pt.minFare;
      return {
        ...pt,
        minFare: adj.price,
        medianFare: Math.max(adj.price, Math.round(pt.medianFare + delta)),
        nonstopMinFare:
          pt.nonstopMinFare !== null ? Math.max(adj.price, Math.round(pt.nonstopMinFare + delta)) : null,
        carrierCode: adj.carrierCode,
        flightNumber: adj.flightNumber,
      };
    });
  }, [vaultFiltered, vaultXAxis, bagPricingConfig, route.currency]);

  // Compute Y-scale for Vault Trends
  const vaultScale = useMemo(() => {
    if (vaultSeries.length === 0) {
      return { low: 0, mid: 100, high: 200, range: 200 };
    }
    const allVals: number[] = [];
    vaultSeries.forEach((pt) => {
      allVals.push(pt.minFare, pt.medianFare);
      if (pt.nonstopMinFare !== null) allVals.push(pt.nonstopMinFare);
    });
    if (activeTarget !== undefined) allVals.push(activeTarget);
    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);
    const pad = Math.max(20, Math.round((rawMax - rawMin) * 0.14));
    const low = Math.max(0, Math.floor((rawMin - pad) / 5) * 5);
    const high = Math.ceil((rawMax + pad) / 5) * 5;
    const mid = Math.round((low + high) / 2);
    return { low, mid, high, range: Math.max(1, high - low) };
  }, [vaultSeries, activeTarget]);

  const vaultY = (fare: number) =>
    Math.max(2, Math.min(98, 100 - ((fare - vaultScale.low) / vaultScale.range) * 100));

  const vaultMinPath = useMemo(() => {
    return vaultSeries
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.xPct} ${vaultY(pt.minFare)}`)
      .join(' ');
  }, [vaultSeries, vaultScale]);

  const vaultMedianPath = useMemo(() => {
    return vaultSeries
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.xPct} ${vaultY(pt.medianFare)}`)
      .join(' ');
  }, [vaultSeries, vaultScale]);

  const vaultNonstopPath = useMemo(() => {
    const nsPoints = vaultSeries.filter((pt) => pt.nonstopMinFare !== null);
    if (nsPoints.length < 2) return '';
    return nsPoints
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.xPct} ${vaultY(pt.nonstopMinFare!)}`)
      .join(' ');
  }, [vaultSeries, vaultScale]);

  const vaultTargetY =
    activeTarget !== undefined ? vaultY(activeTarget) : null;

  const activeHoveredVaultPt =
    hoveredVaultIdx !== null && vaultSeries[hoveredVaultIdx]
      ? vaultSeries[hoveredVaultIdx]
      : null;

  return (
    <div className="panel panel-chart">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
          marginBottom: '6px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div className="panel-title" style={{ marginBottom: 0 }}>
            {chartTab === 'forecast'
              ? `${route.horizon}-Day TIKIMETRY`
              : `TIKIMETRY • VAULT TRENDS`}
          </div>

          {/* Option B Segmented Toggle: Forecast | Vault Trends */}
          <div
            style={{
              display: 'inline-flex',
              background: 'var(--bg-input)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              padding: '2px',
              gap: '2px',
            }}
          >
            <button
              type="button"
              id="btn-tikimetry-tab-forecast"
              onClick={() => setChartTab('forecast')}
              style={{
                border: 'none',
                borderRadius: 'calc(var(--radius) - 2px)',
                padding: '3px 9px',
                fontSize: '10.5px',
                fontWeight: 700,
                cursor: 'pointer',
                background: chartTab === 'forecast' ? 'var(--accent)' : 'transparent',
                color: chartTab === 'forecast' ? 'var(--text-inverse)' : 'var(--text-muted)',
                fontFamily: 'var(--font-main)',
              }}
            >
              🔮 Forecast
            </button>
            <button
              type="button"
              id="btn-tikimetry-tab-vault"
              onClick={() => setChartTab('vault')}
              style={{
                border: 'none',
                borderRadius: 'calc(var(--radius) - 2px)',
                padding: '3px 9px',
                fontSize: '10.5px',
                fontWeight: 700,
                cursor: 'pointer',
                background: chartTab === 'vault' ? 'var(--accent)' : 'transparent',
                color: chartTab === 'vault' ? 'var(--text-inverse)' : 'var(--text-muted)',
                fontFamily: 'var(--font-main)',
              }}
            >
              🪙 Vault Trends ({vaultSeries.length})
            </button>
          </div>
        </div>

        {/* Control Cluster */}
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
          {/* Dynamic Baggage Tier Toggle: Base | 1 Bag | 2 Bags + Card Perks */}
          {onChangeCheckedBags && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
              <div
                id="ui-tikimetry-bag-selector"
                style={{
                  display: 'inline-flex',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  padding: '2px',
                  gap: '2px',
                }}
                title="Adjust Tikimetry fares & carrier rankings for checked luggage"
              >
                {([0, 1, 2] as CheckedBagOption[]).map((bagCount) => {
                  const isActive = bagPricingConfig.checkedBags === bagCount;
                  return (
                    <button
                      key={bagCount}
                      type="button"
                      id={`btn-tikimetry-bags-${bagCount}`}
                      onClick={() => onChangeCheckedBags(bagCount)}
                      style={{
                        border: 'none',
                        borderRadius: 'calc(var(--radius) - 2px)',
                        padding: '3px 7px',
                        fontSize: '10px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        background: isActive ? 'var(--accent)' : 'transparent',
                        color: isActive ? 'var(--text-inverse)' : 'var(--text-muted)',
                        fontFamily: 'var(--font-main)',
                        whiteSpace: 'nowrap',
                      }}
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
                  className="secondary-btn"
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
                  style={{
                    height: '26px',
                    padding: '0 8px',
                    fontSize: '10px',
                    fontWeight: 800,
                    borderColor: bagPricingConfig.applyCardPerks
                      ? 'var(--success)'
                      : 'var(--border)',
                    color: bagPricingConfig.applyCardPerks
                      ? 'var(--success)'
                      : 'var(--text-muted)',
                    background: bagPricingConfig.applyCardPerks
                      ? 'rgba(16, 185, 129, 0.12)'
                      : 'var(--bg-input)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  💳 Perks {bagPricingConfig.applyCardPerks ? 'ON' : 'OFF'}
                </button>
              )}
            </div>
          )}

          {/* Cabin Dropdown with Dynamic Width */}
          <div
            ref={cabinSelectRef}
            className={`custom-select ${isCabinSelectOpen ? 'open' : ''}`}
            id="cs-chart-cabin-switcher"
            style={{
              width: CABIN_BUTTON_WIDTHS[selectedCabin],
              transition: 'width 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
            }}
          >
            <div
              className="custom-select-trigger custom-select-trigger-centered"
              style={{ height: '28px', fontSize: '11px' }}
              onClick={() => {
                setIsCabinSelectOpen(!isCabinSelectOpen);
                setIsFormatSelectOpen(false);
              }}
            >
              <span className="c-text">💺 {CABIN_LABELS[selectedCabin]}</span>
              <span className="c-arrow">▼</span>
            </div>

            {isCabinSelectOpen && (
              <div
                className="custom-select-options"
                style={{
                  display: 'block',
                  zIndex: 100,
                  minWidth: '150px',
                }}
              >
                {(Object.keys(CABIN_LABELS) as CabinClass[]).map((c) => (
                  <div
                    key={c}
                    className={`custom-option ${selectedCabin === c ? 'selected' : ''}`}
                    onClick={() => {
                      if (onSelectCabin) onSelectCabin(c);
                      setIsCabinSelectOpen(false);
                    }}
                    style={{ fontSize: '11px', padding: '6px 8px' }}
                  >
                    💺 {CABIN_LABELS[c]}
                  </div>
                ))}
              </div>
            )}
          </div>

          {chartTab === 'forecast' ? (
            /* Custom Select: Chart Format with Dynamic Width */
            <div
              ref={formatSelectRef}
              className={`custom-select ${isFormatSelectOpen ? 'open' : ''}`}
              id="cs-chart-format"
              style={{
                width: FORMAT_BUTTON_WIDTHS[chartFormat],
                transition: 'width 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              }}
            >
              <div
                className="custom-select-trigger custom-select-trigger-centered"
                style={{ height: '28px', fontSize: '11px' }}
                onClick={() => {
                  setIsFormatSelectOpen(!isFormatSelectOpen);
                  setIsCabinSelectOpen(false);
                }}
              >
                <span className="c-text">
                  {chartFormat === 'bar' ? '📊 Bar Graph' : '📈 Line Graph'}
                </span>
                <span className="c-arrow">▼</span>
              </div>

              {isFormatSelectOpen && (
                <div className="custom-select-options" style={{ display: 'block', zIndex: 100 }}>
                  <div
                    className={`custom-option ${chartFormat === 'bar' ? 'selected' : ''}`}
                    onClick={() => {
                      setChartFormat('bar');
                      setIsFormatSelectOpen(false);
                    }}
                    style={{ fontSize: '11px', padding: '6px 8px' }}
                  >
                    📊 Bar Graph
                  </div>
                  <div
                    className={`custom-option ${chartFormat === 'line' ? 'selected' : ''}`}
                    onClick={() => {
                      setChartFormat('line');
                      setIsFormatSelectOpen(false);
                    }}
                    style={{ fontSize: '11px', padding: '6px 8px' }}
                  >
                    📈 Line Graph
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Vault Trends Controls: By Date / By D-Day + Sandbox Toggle */
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <div
                style={{
                  display: 'inline-flex',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  padding: '2px',
                  gap: '2px',
                }}
              >
                <button
                  type="button"
                  onClick={() => setVaultXAxis('date')}
                  style={{
                    border: 'none',
                    borderRadius: 'calc(var(--radius) - 2px)',
                    padding: '3px 7px',
                    fontSize: '10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: vaultXAxis === 'date' ? 'var(--accent)' : 'transparent',
                    color: vaultXAxis === 'date' ? 'var(--text-inverse)' : 'var(--text-muted)',
                    fontFamily: 'var(--font-main)',
                  }}
                >
                  By Date
                </button>
                <button
                  type="button"
                  onClick={() => setVaultXAxis('dday')}
                  style={{
                    border: 'none',
                    borderRadius: 'calc(var(--radius) - 2px)',
                    padding: '3px 7px',
                    fontSize: '10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: vaultXAxis === 'dday' ? 'var(--accent)' : 'transparent',
                    color: vaultXAxis === 'dday' ? 'var(--text-inverse)' : 'var(--text-muted)',
                    fontFamily: 'var(--font-main)',
                  }}
                >
                  By D-Day
                </button>
              </div>

              <button
                type="button"
                id="btn-tikimetry-toggle-sandbox"
                className="secondary-btn"
                onClick={() => setIncludeSandbox(!includeSandbox)}
                title="Defaults to Live Ignav pulls only. Toggle to include Sandbox fixture pulls."
                style={{
                  height: '26px',
                  padding: '0 8px',
                  fontSize: '10px',
                  fontWeight: 700,
                  borderColor: includeSandbox ? 'var(--warning)' : 'var(--border)',
                  color: includeSandbox ? 'var(--warning)' : 'var(--text-muted)',
                }}
              >
                {includeSandbox ? '🧪 +Sandbox ON' : '⚡ Live Only'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: FORECAST VIEW (ORIGINAL TIKIMETRY PRESERVED INTACT)           */}
      {/* ==================================================================== */}
      {chartTab === 'forecast' && (
        <div className="chart-wrapper" style={{ position: 'relative' }}>
          {/* Floating Precision Tooltip */}
          {hoveredIndex !== null && (
            <div
              className="chart-tooltip"
              style={{
                position: 'absolute',
                top: '-34px',
                left: '50%',
                transform: 'translateX(-50%)',
                background: 'var(--bg-surface)',
                border: activeHoveredSpot
                  ? '2px solid var(--warning)'
                  : activeHoveredHoliday
                  ? '2px solid var(--accent)'
                  : '1px solid var(--border-focus)',
                boxShadow: 'var(--shadow)',
                padding: '4px 10px',
                borderRadius: 'var(--radius)',
                fontSize: '11px',
                fontWeight: 'bold',
                color: 'var(--text-main)',
                zIndex: 10,
                pointerEvents: 'none',
                whiteSpace: 'nowrap',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>
                Day {hoveredIndex + 1} ({getDateLabel(hoveredIndex)}):{' '}
                <strong style={{ color: activeHoveredSpot ? 'var(--warning)' : 'var(--accent)' }}>
                  ${effectiveDataPoints[hoveredIndex]?.toFixed(2)}
                </strong>{' '}
                ({route.currency}
                {bagPricingConfig.checkedBags > 0
                  ? ` • ${getBagOptionShortLabel(bagPricingConfig.checkedBags)}${
                      activeHoveredResolved?.pricing.isEstimated2ndBag ? ' est.' : ''
                    }`
                  : ''}
                )
              </span>
              {activeHoveredHoliday && (
                <span
                  style={{
                    background: 'var(--bg-badge)',
                    color: 'var(--text-badge)',
                    padding: '1px 6px',
                    borderRadius: '3px',
                    fontSize: '10px',
                    border: '1px solid var(--border-hover)',
                  }}
                >
                  {activeHoveredHoliday.emoji} {activeHoveredHoliday.name}
                </span>
              )}
              {activeHoveredSpot ? (
                <span
                  style={{
                    background: 'var(--warning)',
                    color: 'var(--text-inverse)',
                    padding: '1px 6px',
                    borderRadius: '3px',
                    fontSize: '9px',
                  }}
                >
                  📌 {windowEntries ? 'Best Value • ' : ''}
                  {activeHoveredSpot.carrier || 'Verified Spot'}
                </span>
              ) : activeHoveredResolved ? (
                <span
                  style={{
                    background: 'var(--bg-badge)',
                    color: 'var(--text-badge)',
                    padding: '1px 6px',
                    borderRadius: '3px',
                    fontSize: '9px',
                    border: '1px solid var(--border-hover)',
                  }}
                >
                  🤖 {activeHoveredResolved.winner.carrierCode}{' '}
                  {activeHoveredResolved.winner.flightNumber}
                </span>
              ) : null}
              {bagPricingConfig.checkedBags > 0 && activeHoveredResolved && (
                activeHoveredResolved.pricing.appliedPerk ? (
                  <span
                    style={{
                      background: 'rgba(16, 185, 129, 0.16)',
                      color: 'var(--success)',
                      border: '1px solid rgba(16, 185, 129, 0.4)',
                      padding: '1px 6px',
                      borderRadius: '3px',
                      fontSize: '9px',
                    }}
                  >
                    💳 {activeHoveredResolved.pricing.appliedPerk.cardName} ($0 bags)
                    {activeHoveredResolved.didFlipFromBase ? ' ✨' : ''}
                  </span>
                ) : activeHoveredResolved.pricing.bagCostConverted > 0 ? (
                  <span
                    style={{
                      background: 'var(--bg-input)',
                      color: 'var(--text-muted)',
                      border: '1px solid var(--border)',
                      padding: '1px 6px',
                      borderRadius: '3px',
                      fontSize: '9px',
                    }}
                  >
                    Base ${Math.round(activeHoveredResolved.pricing.basePriceConverted)} + $
                    {Math.round(activeHoveredResolved.pricing.bagCostConverted)} bag
                    {activeHoveredResolved.pricing.paidBags > 1 ? 's' : ''}
                  </span>
                ) : null
              )}
            </div>
          )}

          <div className="y-axis">
            <div className="y-axis-label-vert">
              Price ({route.currency})
            </div>
            <span id="ui-y-axis-high">${cHigh}</span>
            <span id="ui-y-axis-mid">${cMid}</span>
            <span id="ui-y-axis-low">${cLow}</span>
          </div>

          <div className="mock-chart" id="ui-mock-chart-container" style={{ position: 'relative' }}>
            {/* Dashed Horizontal Target Fare Line Aligned to Plot Coordinates */}
            {targetLineY !== null && (
              <div
                className="chart-target-plane"
                style={{
                  position: 'absolute',
                  top: '10px',
                  bottom: '28px',
                  left: '10px',
                  right: '10px',
                  pointerEvents: 'none',
                  zIndex: 4,
                }}
              >
                <div
                  className="chart-target-line"
                  style={{
                    position: 'absolute',
                    top: `${targetLineY}%`,
                    left: 0,
                    right: 0,
                    height: 0,
                    borderTop: '2px dashed var(--warning)',
                    pointerEvents: 'none',
                  }}
                >
                  <div
                    className="chart-target-badge"
                    style={{
                      position: 'absolute',
                      right: '6px',
                      top: '-10px',
                      background: 'var(--warning)',
                      color: '#18181b',
                      padding: '1px 6px',
                      borderRadius: '10px',
                      fontSize: '9px',
                      fontWeight: '900',
                      letterSpacing: '0.3px',
                      boxShadow: '0 0 6px var(--warning)',
                      pointerEvents: 'none',
                    }}
                  >
                    🎯 Target: ${activeTarget}
                  </div>
                </div>
              </div>
            )}

            {chartFormat === 'bar' ? (
              Array.from({ length: chartHorizon }).map((_, i) => {
                const isVerifiedSpot = spotMap.has(i);
                const holiday = holidayMap.get(i);
                const isMilestone =
                  i === 0 ||
                  i === Math.floor(chartHorizon / 2) ||
                  i === chartHorizon - 1;
                const pt = Number.isFinite(effectiveDataPoints[i])
                  ? effectiveDataPoints[i]
                  : route.currentPrice;
                const heightBase = ((pt - cLow) / cRange) * 100;
                const heightPercent = Math.max(2, Math.min(100, heightBase));

                return (
                  <div
                    key={i}
                    className="chart-bar-container"
                    onMouseEnter={() => setHoveredIndex(i)}
                    onMouseLeave={() => setHoveredIndex(null)}
                  >
                    <div
                      className={`chart-bar ${isVerifiedSpot ? 'verified-spot' : ''}`}
                      style={{
                        height: `${heightPercent}%`,
                        border: isVerifiedSpot ? '2px solid var(--warning)' : undefined,
                        boxShadow: isVerifiedSpot ? '0 0 8px var(--warning)' : undefined,
                        opacity: hoveredIndex === i ? 1 : undefined,
                        position: 'relative',
                      }}
                    >
                      {holiday && (
                        <span
                          className="holiday-chart-pin"
                          title={`${holiday.emoji} ${holiday.name}`}
                          style={{
                            position: 'absolute',
                            top: isVerifiedSpot ? '-28px' : '-16px',
                            left: '50%',
                            transform: 'translateX(-50%)',
                            fontSize: '11px',
                            cursor: 'pointer',
                            filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.5))',
                          }}
                        >
                          {holiday.emoji}
                        </span>
                      )}

                      {isVerifiedSpot && (
                        <span
                          style={{
                            position: 'absolute',
                            top: '-16px',
                            left: '50%',
                            transform: 'translateX(-50%)',
                            fontSize: '11px',
                          }}
                        >
                          📌
                        </span>
                      )}
                    </div>

                    {isMilestone && (
                      <div className="x-axis-label">
                        <span className="date">{getDateLabel(i)}</span>
                        Day {i + 1}
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <>
                <div className="chart-svg-layer">
                  <svg
                    width="100%"
                    height="100%"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                  >
                    <path
                      d={linePath}
                      stroke="var(--accent)"
                      strokeWidth="1.5"
                      fill="none"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>

                  {scatterDots.map((dot) => (
                    <React.Fragment key={dot.index}>
                      {dot.holiday && (
                        <span
                          className="holiday-chart-pin"
                          title={`${dot.holiday.emoji} ${dot.holiday.name}`}
                          style={{
                            position: 'absolute',
                            left: `${dot.x}%`,
                            top: `calc(${dot.y}% - 14px)`,
                            transform: 'translate(-50%, -50%)',
                            fontSize: '11px',
                            pointerEvents: 'none',
                            zIndex: 5,
                          }}
                        >
                          {dot.holiday.emoji}
                        </span>
                      )}

                      <div
                        className={`chart-scatter-dot ${
                          dot.isVerifiedSpot ? 'verified-spot' : ''
                        }`}
                        style={{
                          left: `${dot.x}%`,
                          top: `${dot.y}%`,
                          backgroundColor: dot.isVerifiedSpot
                            ? 'var(--warning)'
                            : 'var(--accent)',
                          border: dot.isVerifiedSpot ? '2px solid var(--text-main)' : undefined,
                          boxShadow: dot.isVerifiedSpot ? '0 0 8px var(--warning)' : undefined,
                          transform:
                            hoveredIndex === dot.index
                              ? 'translate(-50%, -50%) scale(1.6)'
                              : 'translate(-50%, -50%)',
                          transition: 'transform 0.15s ease',
                          cursor: 'pointer',
                          pointerEvents: 'auto',
                        }}
                        onMouseEnter={() => setHoveredIndex(dot.index)}
                        onMouseLeave={() => setHoveredIndex(null)}
                      />
                    </React.Fragment>
                  ))}
                </div>

                {Array.from({ length: chartHorizon }).map((_, i) => {
                  const isMilestone =
                    i === 0 ||
                    i === Math.floor(chartHorizon / 2) ||
                    i === chartHorizon - 1;
                  if (!isMilestone) return null;

                  const px =
                    chartHorizon > 1
                      ? (i / (chartHorizon - 1)) * 100
                      : 50;

                  return (
                    <div
                      key={i}
                      className="chart-bar-container"
                      style={{
                        position: 'absolute',
                        left: `${px}%`,
                        bottom: '0',
                        width: '0',
                      }}
                    >
                      <div className="x-axis-label">
                        <span className="date">{getDateLabel(i)}</span>
                        Day {i + 1}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: OPTION B — VAULT TRENDS (EMPIRICAL OBSERVED HISTORY)          */}
      {/* ==================================================================== */}
      {chartTab === 'vault' && (
        <div>
          {vaultSeries.length < 2 ? (
            <div
              style={{
                minHeight: '215px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                padding: '20px',
                background: 'var(--bg-input)',
                borderRadius: 'var(--radius)',
                border: '1px dashed var(--border)',
                gap: '8px',
              }}
            >
              <div style={{ fontSize: '26px' }}>🪙</div>
              <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text-main)' }}>
                {vaultSeries.length === 0
                  ? `No ${includeSandbox ? '' : 'Live '}Vault Pulls Yet for ${route.origin} ➔ ${route.dest} (${CABIN_LABELS[selectedCabin]})`
                  : `1 ${includeSandbox ? '' : 'Live '}Vault Pull Captured — Need 1 More to Plot Trendline`}
              </div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', maxWidth: '420px' }}>
                {vaultSeries.length === 1
                  ? `Latest pull: $${vaultSeries[0].minFare.toFixed(2)} (${vaultSeries[0].carrierCode} ${vaultSeries[0].flightNumber} on ${vaultSeries[0].fullTimestampLabel}). Pull again later to trace price drift and nonstop premium.`
                  : 'Run at least 2 Ignav market pulls to unlock observed Min, Median, and Nonstop trendlines grounded in Scrooge Grotto.'}
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '4px' }}>
                {!includeSandbox && sandboxAvailableCount >= 2 && (
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setIncludeSandbox(true)}
                    style={{ fontSize: '11px', padding: '5px 10px', borderColor: 'var(--warning)', color: 'var(--warning)' }}
                  >
                    🧪 Preview {sandboxAvailableCount} Sandbox Pulls
                  </button>
                )}
                {corridorOtherDatesCount > 0 && !corridorWideDates && (
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setCorridorWideDates(true)}
                    style={{ fontSize: '11px', padding: '5px 10px', borderColor: 'var(--accent)', color: 'var(--accent)' }}
                  >
                    📅 Include {corridorOtherDatesCount} Pulls From Other {route.origin}➔{route.dest} Dates
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="chart-wrapper" style={{ position: 'relative' }}>
                {/* Floating Precision Hover Tooltip */}
                {activeHoveredVaultPt && (
                  <div
                    className="chart-tooltip"
                    style={{
                      position: 'absolute',
                      top: '-38px',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: 'var(--bg-surface)',
                      border: activeHoveredVaultPt.isThinBucket
                        ? '2px solid var(--warning)'
                        : '1px solid var(--accent)',
                      boxShadow: 'var(--shadow)',
                      padding: '4px 10px',
                      borderRadius: 'var(--radius)',
                      fontSize: '10.5px',
                      fontWeight: 'bold',
                      color: 'var(--text-main)',
                      zIndex: 15,
                      pointerEvents: 'none',
                      whiteSpace: 'nowrap',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <span>
                      {activeHoveredVaultPt.fullTimestampLabel} (D-{activeHoveredVaultPt.daysToDeparture})
                    </span>
                    <span style={{ color: 'var(--accent)' }}>
                      Min: ${activeHoveredVaultPt.minFare.toFixed(0)} ({activeHoveredVaultPt.carrierCode} {activeHoveredVaultPt.flightNumber})
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      Med: ${activeHoveredVaultPt.medianFare.toFixed(0)}
                    </span>
                    {activeHoveredVaultPt.nonstopMinFare !== null && (
                      <span style={{ color: 'var(--success)' }}>
                        NS: ${activeHoveredVaultPt.nonstopMinFare.toFixed(0)}
                        {activeHoveredVaultPt.nonstopPremium && activeHoveredVaultPt.nonstopPremium > 0
                          ? ` (+$${Math.round(activeHoveredVaultPt.nonstopPremium)})`
                          : ''}
                      </span>
                    )}
                    <span style={{ color: 'var(--text-muted)' }}>
                      {activeHoveredVaultPt.offerCount} offers
                    </span>
                    {activeHoveredVaultPt.isThinBucket && activeHoveredVaultPt.flashDealGapDollars !== null && (
                      <span
                        style={{
                          background: 'var(--warning)',
                          color: '#18181b',
                          padding: '1px 5px',
                          borderRadius: '4px',
                          fontSize: '9.5px',
                        }}
                      >
                        🔥 +${Math.round(activeHoveredVaultPt.flashDealGapDollars)} to #2
                      </span>
                    )}
                  </div>
                )}

                <div className="y-axis">
                  <div className="y-axis-label-vert">
                    Vault ({route.currency})
                  </div>
                  <span>${vaultScale.high}</span>
                  <span>${vaultScale.mid}</span>
                  <span>${vaultScale.low}</span>
                </div>

                <div className="mock-chart" style={{ position: 'relative' }}>
                  {/* Target Fare Reference Line */}
                  {vaultTargetY !== null && (
                    <div
                      className="chart-target-plane"
                      style={{
                        position: 'absolute',
                        top: '10px',
                        bottom: '28px',
                        left: '10px',
                        right: '10px',
                        pointerEvents: 'none',
                        zIndex: 4,
                      }}
                    >
                      <div
                        style={{
                          position: 'absolute',
                          top: `${vaultTargetY}%`,
                          left: 0,
                          right: 0,
                          height: 0,
                          borderTop: '2px dashed var(--warning)',
                        }}
                      >
                        <div
                          className="chart-target-badge"
                          style={{
                            position: 'absolute',
                            right: '6px',
                            top: '-10px',
                            background: 'var(--warning)',
                            color: '#18181b',
                            padding: '1px 6px',
                            borderRadius: '10px',
                            fontSize: '9px',
                            fontWeight: 900,
                            boxShadow: '0 0 6px var(--warning)',
                          }}
                        >
                          🎯 Target: ${activeTarget}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Multi-Line SVG Layer (Min, Median, Nonstop Min) */}
                  <div className="chart-svg-layer">
                    <svg
                      width="100%"
                      height="100%"
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                    >
                      {/* Market Median (dashed muted) */}
                      <path
                        d={vaultMedianPath}
                        stroke="var(--text-muted)"
                        strokeWidth="1.5"
                        strokeDasharray="4 3"
                        strokeOpacity="0.7"
                        fill="none"
                        vectorEffect="non-scaling-stroke"
                      />
                      {/* Nonstop Min (solid emerald) */}
                      {vaultNonstopPath && (
                        <path
                          d={vaultNonstopPath}
                          stroke="var(--success)"
                          strokeWidth="1.75"
                          strokeOpacity="0.9"
                          fill="none"
                          vectorEffect="non-scaling-stroke"
                        />
                      )}
                      {/* Observed Min (solid accent) */}
                      <path
                        d={vaultMinPath}
                        stroke="var(--accent)"
                        strokeWidth="2.25"
                        fill="none"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>

                    {/* Interactive Dots */}
                    {vaultSeries.map((pt, idx) => {
                      const yMin = vaultY(pt.minFare);
                      const isHovered = hoveredVaultIdx === idx;
                      return (
                        <React.Fragment key={pt.id}>
                          {pt.nonstopMinFare !== null && (
                            <div
                              style={{
                                position: 'absolute',
                                left: `${pt.xPct}%`,
                                top: `${vaultY(pt.nonstopMinFare)}%`,
                                width: '6px',
                                height: '6px',
                                borderRadius: '50%',
                                background: 'var(--success)',
                                transform: 'translate(-50%, -50%)',
                                pointerEvents: 'none',
                                opacity: 0.85,
                              }}
                            />
                          )}
                          <div
                            className="chart-scatter-dot"
                            style={{
                              left: `${pt.xPct}%`,
                              top: `${yMin}%`,
                              width: isHovered ? '11px' : '8px',
                              height: isHovered ? '11px' : '8px',
                              backgroundColor: pt.isThinBucket
                                ? 'var(--warning)'
                                : pt.mode === 'live'
                                ? 'var(--accent)'
                                : 'var(--text-muted)',
                              border: '2px solid var(--bg-surface)',
                              boxShadow: pt.isThinBucket ? '0 0 8px var(--warning)' : undefined,
                              transform: 'translate(-50%, -50%)',
                              cursor: 'pointer',
                              pointerEvents: 'auto',
                              zIndex: isHovered ? 9 : 6,
                            }}
                            onMouseEnter={() => setHoveredVaultIdx(idx)}
                            onMouseLeave={() => setHoveredVaultIdx(null)}
                          />
                        </React.Fragment>
                      );
                    })}
                  </div>

                  {/* X-Axis Milestone Labels (First, Middle, Latest) */}
                  {vaultSeries.map((pt, idx) => {
                    const isMilestone =
                      idx === 0 ||
                      idx === Math.floor((vaultSeries.length - 1) / 2) ||
                      idx === vaultSeries.length - 1;
                    if (!isMilestone) return null;
                    return (
                      <div
                        key={`xl_${pt.id}`}
                        className="chart-bar-container"
                        style={{
                          position: 'absolute',
                          left: `${pt.xPct}%`,
                          bottom: '0',
                          width: '0',
                        }}
                      >
                        <div className="x-axis-label">
                          <span className="date">
                            {vaultXAxis === 'date' ? pt.shortDateLabel : `D-${pt.daysToDeparture}`}
                          </span>
                          {vaultXAxis === 'date' ? `D-${pt.daysToDeparture}` : pt.shortDateLabel}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Legend & Date Scope Strip */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                  marginTop: '8px',
                  fontSize: '10.5px',
                  color: 'var(--text-muted)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <span>
                    <strong style={{ color: 'var(--accent)' }}>━━</strong> Observed Min
                  </span>
                  <span>
                    <strong style={{ color: 'var(--text-muted)' }}>╌╌</strong> Market Median
                  </span>
                  <span>
                    <strong style={{ color: 'var(--success)' }}>━━</strong> Nonstop Min
                  </span>
                  <span>
                    <strong style={{ color: 'var(--warning)' }}>●</strong> Thin Bucket Flash Deal
                  </span>
                </div>
                {route.depDate && (corridorOtherDatesCount > 0 || corridorWideDates) && (
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setCorridorWideDates(!corridorWideDates)}
                    style={{ fontSize: '10px', padding: '2px 8px' }}
                  >
                    {corridorWideDates
                      ? `Showing All ${route.origin}➔${route.dest} Dates`
                      : `+${corridorOtherDatesCount} Other Dates`}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
