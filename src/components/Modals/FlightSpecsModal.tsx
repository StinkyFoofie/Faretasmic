import React, { useEffect, useMemo, useState } from 'react';
import {
  Route,
  CabinClass,
  BagPricingConfig,
  CheckedBagOption,
  CurrencyType,
  FareTier,
  FareTierFilter,
} from '../../types';
import { formatRouteForGAgentCopy } from '../../engine/gAgentSync';
import { isSeedRoute } from '../../engine/aeroflux';
import { formatCabinDisplay } from '../../engine/cabins';
import { MarketObservation } from '../../services/marketVault';
import {
  ComputedBagPrice,
  DEFAULT_BAG_PRICING_CONFIG,
  FARE_TIER_ORDER,
  computeEffectiveBagPrice,
  cycleFareTierFilter,
  formatFareClassBadge,
  getFareTierFilterFullLabel,
  getFareTierFilterShortLabel,
  matchesFareTierFilter,
  normalizeFareTier,
} from '../../engine/bagPricing';
import { formatFareLadderTooltip } from '../../data/airlineFareLadders';

interface FlightSpecsModalProps {
  route: Route;
  activeCabin: CabinClass;
  availableCabins?: CabinClass[];
  displayHorizon?: number;
  vaultObservations?: MarketObservation[];
  bagPricingConfig?: BagPricingConfig;
  onClose: () => void;
  onRenameRoute?: (routeId: string, newTag: string) => void;
  onCopySuccess?: (msg: string) => void;
}

const TIME_OF_DAY_LABELS: Record<string, string> = {
  anytime: 'Anytime',
  morning: 'Morning (06:00 - 12:00)',
  afternoon: 'Afternoon (12:00 - 18:00)',
  evening: 'Evening / Redeye (18:00+)',
};

function formatMilitaryTimestamp(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    const datePart = d.toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });
    const timePart = d.toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    });
    return `${datePart} @ ${timePart}`;
  } catch {
    return d.toISOString();
  }
}

function formatDateWithWeekday(iso?: string): string {
  if (!iso) return 'TBD';
  const clean = iso.includes('T') ? iso.split('T')[0] : iso;
  const d = new Date(`${clean}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  const datePart = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
  return `${datePart} (${weekday})`;
}

interface SnapshotCandidateItem {
  key: string;
  carrierCode: string;
  operatingCarrierCode?: string;
  operatingCarrier?: string;
  flightNumber: string;
  fareClass?: string;
  fareTier?: FareTier;
  carryOnIncluded?: boolean;
  departureDate?: string;
  stops: number;
  durationMinutes?: number;
  departureTime?: string;
  aircraft?: string;
  bookingUrl?: string;
  basePricing: ComputedBagPrice;
  bagPricing: ComputedBagPrice;
}

export const FlightSpecsModal: React.FC<FlightSpecsModalProps> = ({
  route,
  activeCabin,
  availableCabins,
  displayHorizon,
  vaultObservations = [],
  bagPricingConfig = DEFAULT_BAG_PRICING_CONFIG,
  onClose,
  onRenameRoute,
  onCopySuccess,
}) => {
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(route.tag);
  // Independent local checked-bags cycle (1 -> 2 -> 0 -> 1), card perks, and fare-tier filter
  const [modalCheckedBags, setModalCheckedBags] = useState<CheckedBagOption>(1);
  const [modalApplyPerks, setModalApplyPerks] = useState<boolean>(true);
  const [modalFareTierFilter, setModalFareTierFilter] = useState<FareTierFilter>('all');

  useEffect(() => {
    setDraftName(route.tag);
    setIsEditingName(false);
  }, [route.id, route.tag]);

  useEffect(() => {
    setModalCheckedBags(1);
    setModalApplyPerks(true);
    setModalFareTierFilter('all');
  }, [route.id]);

  const handleCycleBags = () => {
    setModalCheckedBags((prev) => (prev === 1 ? 2 : prev === 2 ? 0 : 1));
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isEditingName) {
          setIsEditingName(false);
          setDraftName(route.tag);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, isEditingName, route.tag]);

  const handleSaveRename = () => {
    const cleaned = draftName.trim();
    if (cleaned && cleaned !== route.tag && onRenameRoute) {
      onRenameRoute(route.id, cleaned);
    }
    setIsEditingName(false);
  };

  const handleCopySpec = async () => {
    const spec = formatRouteForGAgentCopy(route);
    try {
      await navigator.clipboard.writeText(spec);
      onCopySuccess?.(`📋 Copied G-Agent spec for "${route.tag}"!`);
    } catch {
      onCopySuccess?.('📋 Clipboard permission blocked — copy from G-Agent Sync modal.');
    }
  };

  const isSeed = isSeedRoute(route);
  const isOneWay = route.tripType === 'one-way';
  const isOpenJaw = route.tripType === 'open-jaw';
  const isAgentSynced = route.trackingSource === 'agent' && !isSeed;
  const isLightningLane = isAgentSynced && route.trackingMode === 'Lightning Lane';
  const isParkHopper = isAgentSynced && route.trackingMode === 'Park Hopper';

  const effectiveHorizon = displayHorizon ?? route.horizon;
  const trackedCabins: CabinClass[] =
    availableCabins && availableCabins.length > 0
      ? availableCabins
      : [route.cabin || 'economy'];

  const d1 = formatDateWithWeekday(route.depDate);
  const d2 = formatDateWithWeekday(route.retDate);

  const returnOrigin = route.returnOrigin || route.dest;
  const returnDest = route.returnDest || route.origin;

  let filterLabel = 'All Flights';
  if (route.stopFilter === 'nonstop') filterLabel = 'Nonstop Flights Only';
  if (route.stopFilter === '1stop') filterLabel = 'Max 1 Layover';

  const timeLabel = TIME_OF_DAY_LABELS[route.timeOfDay || 'anytime'] || 'Anytime';
  const paxCount = Number(route.pax) || 1;
  const displayBagCount: 1 | 2 = modalCheckedBags === 2 ? 2 : 1;
  const sortByBags = modalCheckedBags > 0;

  // Latest matching G-Agent observation (provides full travel window matrix + pinned candidates)
  const latestWindowObs = useMemo(() => {
    if (!isAgentSynced || vaultObservations.length === 0) return null;
    const matches = vaultObservations.filter(
      (o) =>
        (route.poohtraxId && o.poohtraxId === route.poohtraxId) ||
        (route.agentRouteId && o.agentRouteId === route.agentRouteId) ||
        o.routeId === route.id
    );
    if (matches.length === 0) return null;
    matches.sort((a, b) =>
      (b.observedAt || b.createdAt || '').localeCompare(a.observedAt || a.createdAt || '')
    );
    return matches[0];
  }, [isAgentSynced, vaultObservations, route.poohtraxId, route.agentRouteId, route.id]);

  // Derive real observed flights, carriers, stops, and baggage policy from latest pull + window matrix
  const observedScope = useMemo(() => {
    const flightSet = new Set<string>();
    const carrierSet = new Set<string>();
    const stopSet = new Set<number>();
    let carryOnObserved: boolean | null = null;
    const bagFeeMap = new Map<string, string>();
    const mainCur = (route.currency || 'USD').toUpperCase();
    const fallbackFx =
      latestWindowObs?.fxToUsd && latestWindowObs.fxToUsd > 0 ? latestWindowObs.fxToUsd : 0.7;

    const addBagFee = (
      carrierCode?: string,
      bagFee?: number,
      rawCur?: string,
      rowFx?: number
    ) => {
      if (typeof bagFee !== 'number' || bagFee <= 0 || !carrierCode) return;
      const carrier = carrierCode.trim().toUpperCase();
      if (!carrier) return;
      const cur = (rawCur || mainCur).toUpperCase();
      let label = `${carrier} $${Number(bagFee.toFixed(2))} ${cur}`;
      if (cur !== mainCur) {
        let converted: number | null = null;
        if (mainCur === 'USD') {
          const fx = rowFx && rowFx > 0 ? rowFx : fallbackFx;
          converted = bagFee * fx;
        } else if (mainCur === 'CAD' && cur === 'USD') {
          const cadToUsd = rowFx && rowFx > 0 && rowFx !== 1 ? rowFx : fallbackFx;
          converted = bagFee / cadToUsd;
        } else if (rowFx && rowFx > 0) {
          converted = (bagFee * rowFx) / fallbackFx;
        }
        if (converted !== null && Number.isFinite(converted)) {
          label += ` ($${converted.toFixed(2)} ${mainCur})`;
        }
      }
      // Prefer an entry with explicit rowFx over fallback if already seen
      if (!bagFeeMap.has(carrier) || (rowFx && rowFx > 0)) {
        bagFeeMap.set(carrier, label);
      }
    };

    const addFlight = (carrier?: string, flightNum?: string) => {
      const c = (carrier || '').trim().toUpperCase();
      const f = (flightNum || '').trim().toUpperCase();
      if (c) carrierSet.add(c);
      if (c && f) {
        flightSet.add(f.startsWith(c) ? f : `${c} ${f}`);
      } else if (f) {
        flightSet.add(f);
      }
    };

    if (route.latestTopOffers) {
      for (const o of route.latestTopOffers) {
        addFlight(o.carrierCode, o.flightNumber);
        if (typeof o.stops === 'number') stopSet.add(o.stops);
        if (typeof o.carryOnIncluded === 'boolean' && carryOnObserved === null) {
          carryOnObserved = o.carryOnIncluded;
        }
        addBagFee(o.carrierCode, o.bagFee, o.rawCurrency || o.currency, o.fxToUsd);
      }
    }

    if (latestWindowObs?.windowDateMatrix) {
      for (const entry of latestWindowObs.windowDateMatrix) {
        addFlight(entry.carrierCode, entry.flightNumber);
        if (typeof entry.stops === 'number') stopSet.add(entry.stops);
        if (entry.candidates) {
          for (const cand of entry.candidates) {
            addFlight(cand.carrierCode, cand.flightNumber);
            if (typeof cand.stops === 'number') stopSet.add(cand.stops);
            addBagFee(
              cand.carrierCode,
              cand.bagFee,
              cand.rawCurrency || cand.currency,
              cand.fxToUsd ?? entry.fxToUsd
            );
          }
        }
      }
    }

    if (route.latestMarketStats?.carriersObserved) {
      for (const c of route.latestMarketStats.carriersObserved) {
        if (c) carrierSet.add(c.trim().toUpperCase());
      }
    }

    if (carrierSet.size === 0 && route.airlines?.length) {
      for (const c of route.airlines) carrierSet.add(c.trim().toUpperCase());
    }

    const sortedStops = Array.from(stopSet).sort((a, b) => a - b);
    let stopsSummary = '—';
    if (sortedStops.length === 1) {
      stopsSummary =
        sortedStops[0] === 0
          ? 'Nonstop'
          : `${sortedStops[0]} Stop${sortedStops[0] > 1 ? 's' : ''}`;
    } else if (sortedStops.length > 1) {
      stopsSummary = sortedStops
        .map((s) => (s === 0 ? 'Nonstop' : `${s} Stop${s > 1 ? 's' : ''}`))
        .join(' / ');
    }

    return {
      flights: Array.from(flightSet),
      carriers: Array.from(carrierSet),
      stopsSummary,
      carryOnObserved,
      bagFeeNotes: Array.from(bagFeeMap.values()),
    };
  }, [route.latestTopOffers, route.latestMarketStats, route.airlines, route.currency, latestWindowObs]);

  // True full-window fare-tier + bag-aware Top 5 + dynamic Min/Median/Max
  const { topFiveOffers, dynamicStats, presentFareTiers, totalUnfilteredCount } = useMemo<{
    topFiveOffers: SnapshotCandidateItem[];
    dynamicStats: {
      minFare: number;
      medianFare: number;
      maxFare: number;
      offerCount: number;
    } | null;
    presentFareTiers: FareTier[];
    totalUnfilteredCount: number;
  }>(() => {
    const targetCurrency: CurrencyType = route.currency || 'USD';
    const fallbackFx = latestWindowObs?.fxToUsd && latestWindowObs.fxToUsd > 0 ? latestWindowObs.fxToUsd : 0.7;
    const baseCfg: BagPricingConfig = {
      checkedBags: 0,
      applyCardPerks: modalApplyPerks,
      perks: bagPricingConfig.perks,
    };
    const bagCfg: BagPricingConfig = {
      checkedBags: displayBagCount,
      applyCardPerks: modalApplyPerks,
      perks: bagPricingConfig.perks,
    };

    // Index aircraft & operating carrier metadata from latestTopOffers for optional enrichment
    const metaBySig = new Map<string, { aircraft?: string; operatingCarrier?: string }>();
    if (route.latestTopOffers) {
      for (const o of route.latestTopOffers) {
        const sig = `${o.departureDate || ''}|${(o.carrierCode || '').toUpperCase()}|${(o.flightNumber || '').toUpperCase()}`;
        metaBySig.set(sig, { aircraft: o.aircraft, operatingCarrier: o.operatingCarrier });
      }
    }

    const allCandidates: SnapshotCandidateItem[] = [];
    const seen = new Set<string>();
    const tierSet = new Set<FareTier>();

    if (latestWindowObs?.windowDateMatrix && latestWindowObs.windowDateMatrix.length > 0) {
      for (const entry of latestWindowObs.windowDateMatrix) {
        const rowCandidates =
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
                },
              ];

        for (const cand of rowCandidates) {
          const fcNorm = (cand.fareClass || '').trim();
          const tier = normalizeFareTier(cand.fareTier, fcNorm);
          if (tier) tierSet.add(tier);

          const baseSig = `${entry.depDate}|${(cand.carrierCode || '').toUpperCase()}|${(cand.flightNumber || '').toUpperCase()}`;
          const sig = `${baseSig}|${fcNorm.toUpperCase()}`;
          if (seen.has(sig)) continue;
          seen.add(sig);

          const meta = metaBySig.get(baseSig);
          const quote = {
            basePrice: cand.basePrice,
            currency: cand.currency || targetCurrency,
            rawCurrency: cand.rawCurrency,
            fxToUsd: cand.fxToUsd ?? entry.fxToUsd ?? fallbackFx,
            carrierCode: cand.carrierCode,
            operatingCarrierCode: cand.operatingCarrierCode,
            operatingCarrier: cand.operatingCarrier || meta?.operatingCarrier,
            freeBagsCount: cand.freeBagsCount,
            bagFee: cand.bagFee,
            effectiveUsdWith1Bag: cand.effectiveUsdWith1Bag,
          };

          allCandidates.push({
            key: sig,
            carrierCode: cand.carrierCode,
            operatingCarrierCode: cand.operatingCarrierCode,
            operatingCarrier: cand.operatingCarrier || meta?.operatingCarrier,
            flightNumber: cand.flightNumber,
            fareClass: fcNorm || undefined,
            fareTier: tier,
            carryOnIncluded: cand.carryOnIncluded,
            departureDate: entry.depDate,
            stops: cand.stops ?? 0,
            durationMinutes: cand.durationMinutes,
            departureTime: cand.departureTime,
            aircraft: meta?.aircraft,
            bookingUrl: cand.bookingUrl,
            basePricing: computeEffectiveBagPrice(quote, baseCfg, targetCurrency, fallbackFx),
            bagPricing: computeEffectiveBagPrice(quote, bagCfg, targetCurrency, fallbackFx),
          });
        }
      }
    } else if (route.latestTopOffers && route.latestTopOffers.length > 0) {
      for (const o of route.latestTopOffers) {
        const tier = normalizeFareTier(o.fareTier, o.fareClass);
        if (tier) tierSet.add(tier);
        const quote = {
          basePrice: o.amount,
          currency: o.currency || targetCurrency,
          rawCurrency: o.rawCurrency,
          fxToUsd: o.fxToUsd ?? fallbackFx,
          carrierCode: o.carrierCode,
          operatingCarrierCode: o.operatingCarrierCode,
          operatingCarrier: o.operatingCarrier,
          freeBagsCount: o.freeBagsCount,
          bagFee: o.bagFee,
          effectiveUsdWith1Bag: o.effectiveUsdWith1Bag,
        };
        allCandidates.push({
          key: `${o.rank}_${o.ignavId}`,
          carrierCode: o.carrierCode,
          operatingCarrierCode: o.operatingCarrierCode,
          operatingCarrier: o.operatingCarrier,
          flightNumber: o.flightNumber,
          fareClass: o.fareClass,
          fareTier: tier,
          carryOnIncluded: o.carryOnIncluded,
          departureDate: o.departureDate,
          stops: o.stops,
          durationMinutes: o.durationMinutes,
          departureTime: o.departureTimeLocal,
          aircraft: o.aircraft,
          bookingUrl: o.bookingUrl,
          basePricing: computeEffectiveBagPrice(quote, baseCfg, targetCurrency, fallbackFx),
          bagPricing: computeEffectiveBagPrice(quote, bagCfg, targetCurrency, fallbackFx),
        });
      }
    }

    const candidates =
      modalFareTierFilter === 'all'
        ? allCandidates
        : allCandidates.filter((c) => matchesFareTierFilter(c.fareTier, modalFareTierFilter));

    candidates.sort((a, b) => {
      const primaryA = sortByBags ? a.bagPricing.totalPrice : a.basePricing.totalPrice;
      const primaryB = sortByBags ? b.bagPricing.totalPrice : b.basePricing.totalPrice;
      if (Math.abs(primaryA - primaryB) > 0.005) return primaryA - primaryB;
      const secA = sortByBags ? a.basePricing.totalPrice : a.bagPricing.totalPrice;
      const secB = sortByBags ? b.basePricing.totalPrice : b.bagPricing.totalPrice;
      if (Math.abs(secA - secB) > 0.005) return secA - secB;
      return (a.departureDate || '').localeCompare(b.departureDate || '');
    });

    const activePrices = candidates
      .map((c) => (sortByBags ? c.bagPricing.totalPrice : c.basePricing.totalPrice))
      .filter((p) => Number.isFinite(p) && p > 0)
      .sort((a, b) => a - b);

    let computedStats: {
      minFare: number;
      medianFare: number;
      maxFare: number;
      offerCount: number;
    } | null = null;

    if (activePrices.length > 0) {
      const midIdx = Math.floor(activePrices.length / 2);
      const medianFare =
        activePrices.length % 2 === 1
          ? activePrices[midIdx]
          : (activePrices[midIdx - 1] + activePrices[midIdx]) / 2;
      computedStats = {
        minFare: activePrices[0],
        medianFare,
        maxFare: activePrices[activePrices.length - 1],
        offerCount:
          modalFareTierFilter === 'all'
            ? route.latestMarketStats?.offerCount || candidates.length
            : candidates.length,
      };
    } else if (modalFareTierFilter === 'all' && route.latestMarketStats) {
      computedStats = {
        minFare: route.latestMarketStats.minFare,
        medianFare: route.latestMarketStats.medianFare,
        maxFare: route.latestMarketStats.maxFare,
        offerCount: route.latestMarketStats.offerCount,
      };
    }

    return {
      topFiveOffers: candidates.slice(0, 5),
      dynamicStats: computedStats,
      presentFareTiers: FARE_TIER_ORDER.filter((t) => tierSet.has(t)),
      totalUnfilteredCount: allCandidates.length,
    };
  }, [
    latestWindowObs,
    route.latestTopOffers,
    route.latestMarketStats,
    route.currency,
    bagPricingConfig.perks,
    displayBagCount,
    sortByBags,
    modalApplyPerks,
    modalFareTierFilter,
  ]);

  const handleCycleModalTier = () => {
    setModalFareTierFilter((prev) => cycleFareTierFilter(prev, presentFareTiers));
  };

  return (
    <div className="modal-overlay active" id="modal-flight-specs" onClick={onClose}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '590px',
          width: '94%',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Header: POOH-ID Pill -> Flight Name -> Icon-Only Edit Pencil -> Top-Right X */}
        <div className="modal-header" style={{ gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
            {isSeed ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  flexShrink: 0,
                  fontSize: '13px',
                  fontWeight: 800,
                  lineHeight: 1.2,
                  padding: '3px 8px',
                  borderRadius: '7px',
                  background: 'rgba(139, 92, 246, 0.14)',
                  color: 'var(--accent)',
                  border: '1px solid rgba(139, 92, 246, 0.35)',
                  whiteSpace: 'nowrap',
                }}
              >
                🌱 QA Sandbox
              </span>
            ) : route.poohtraxId ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  flexShrink: 0,
                  fontSize: '13px',
                  fontWeight: 800,
                  lineHeight: 1.2,
                  padding: '3px 8px',
                  borderRadius: '7px',
                  background: 'rgba(16, 185, 129, 0.14)',
                  color: 'var(--success)',
                  border: '1px solid rgba(16, 185, 129, 0.3)',
                  whiteSpace: 'nowrap',
                }}
              >
                🐻 {route.poohtraxId}
              </span>
            ) : (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  flexShrink: 0,
                  fontSize: '13px',
                  fontWeight: 800,
                  lineHeight: 1.2,
                  padding: '3px 8px',
                  borderRadius: '7px',
                  background: 'var(--bg-input)',
                  color: 'var(--text-muted)',
                  border: '1px solid var(--border)',
                  whiteSpace: 'nowrap',
                }}
              >
                🐻 POOH
              </span>
            )}

            {isEditingName ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1, minWidth: 0 }}>
                <input
                  type="text"
                  className="form-control"
                  value={draftName}
                  maxLength={120}
                  autoFocus
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveRename();
                    if (e.key === 'Escape') {
                      setIsEditingName(false);
                      setDraftName(route.tag);
                    }
                  }}
                  style={{ height: '32px', fontSize: '13px', padding: '4px 8px', flex: 1 }}
                />
                <button
                  type="button"
                  className="primary-btn"
                  onClick={handleSaveRename}
                  style={{ padding: '4px 10px', fontSize: '11px' }}
                >
                  Save
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    setIsEditingName(false);
                    setDraftName(route.tag);
                  }}
                  style={{ padding: '4px 8px', fontSize: '11px' }}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                <div
                  className="modal-title"
                  style={{
                    fontSize: '15px',
                    lineHeight: 1.2,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={route.tag}
                >
                  {route.tag}
                </div>
                {onRenameRoute && (
                  <button
                    type="button"
                    onClick={() => setIsEditingName(true)}
                    title="Rename this Pooh flight"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '2px 4px',
                      fontSize: '13px',
                      opacity: 0.78,
                      color: 'var(--text-muted)',
                      flexShrink: 0,
                      lineHeight: 1,
                    }}
                  >
                    ✏️
                  </button>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            className="secondary-btn btn-icon"
            onClick={onClose}
            title="Close (Esc)"
          >
            ✕
          </button>
        </div>

        {/* Modal Body */}
        <div className="modal-body" style={{ padding: '16px', gap: '14px', overflowY: 'auto' }}>
          {/* v6 Compact 2-Pill Source & Mode Strip */}
          <div
            style={{
              background: 'var(--bg-input)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              padding: '10px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {/* Pill 1: Source / API Provider */}
              {isAgentSynced ? (
                <span
                  className="g-agent-source-pill"
                  title="G-Agent Primary Google Sheets Sync ($0 • ∞)"
                >
                  🤖 G-Agent
                </span>
              ) : (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    lineHeight: 1.2,
                    padding: '3px 8px',
                    borderRadius: '7px',
                    background: isSeed ? 'rgba(139, 92, 246, 0.14)' : 'var(--bg-surface)',
                    color: isSeed ? 'var(--accent)' : 'var(--text-main)',
                    border: isSeed
                      ? '1px solid rgba(139, 92, 246, 0.35)'
                      : '1px solid var(--border)',
                    whiteSpace: 'nowrap',
                  }}
                  title={
                    isSeed
                      ? 'Local QA Sandbox simulator — never archived to Scrooge Grotto'
                      : '3-API Waterfall Backup (SerpApi → Scrappa → Ignav)'
                  }
                >
                  {isSeed ? '🌱 QA Sandbox' : '📡 3-API Waterfall'}
                </span>
              )}

              {/* Pill 2: Tracking Mode */}
              {isSeed ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    lineHeight: 1.2,
                    padding: '3px 8px',
                    borderRadius: '7px',
                    background: 'rgba(139, 92, 246, 0.14)',
                    color: 'var(--accent)',
                    border: '1px solid rgba(139, 92, 246, 0.35)',
                    whiteSpace: 'nowrap',
                  }}
                  title="AeroCadabra Fauxrecast simulator mode"
                >
                  🌀 Fauxrecast
                </span>
              ) : isAgentSynced && route.trackingMode ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    lineHeight: 1.2,
                    padding: '3px 8px',
                    borderRadius: '7px',
                    background: isLightningLane
                      ? 'rgba(245, 158, 11, 0.16)'
                      : 'rgba(56, 189, 248, 0.16)',
                    color: isLightningLane ? 'var(--warning)' : 'var(--accent)',
                    border: isLightningLane
                      ? '1px solid rgba(245, 158, 11, 0.4)'
                      : '1px solid rgba(56, 189, 248, 0.4)',
                    whiteSpace: 'nowrap',
                  }}
                  title={
                    isLightningLane
                      ? 'Lightning Lane: G-Agent pins and tracks 1–2 specific target flights'
                      : 'Park Hopper: G-Agent browses and ranks the Top 5 best flights'
                  }
                >
                  {isLightningLane ? '⚡ Lightning Lane' : '🎟️ Park Hopper'}
                </span>
              ) : null}
            </div>

            {!isAgentSynced && !isSeed && (
              <button
                type="button"
                className="secondary-btn"
                onClick={handleCopySpec}
                style={{ padding: '4px 10px', fontSize: '11px', fontWeight: 700 }}
              >
                📋 Copy for G-Agent
              </button>
            )}
          </div>

          {/* Card 1: Trip & Travel Window */}
          <div
            style={{
              background: 'var(--bg-input)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.35px' }}>
              📍 PeterPlanifest
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', fontSize: '13px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '32px', padding: '4px 0', borderBottom: '1px solid var(--border)', gap: '8px' }}>
                <span style={{ color: 'var(--text-muted)' }}>🛫 Route:</span>
                <strong>
                  {isOneWay
                    ? `${route.origin} ➔ ${route.dest}`
                    : isOpenJaw
                      ? `${route.origin} ➔ ${route.dest} / ${returnOrigin} ➔ ${returnDest}`
                      : `${route.origin} ⇄ ${route.dest}`}
                </strong>
              </div>

              {route.travelWindow ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '32px', padding: '4px 0', borderBottom: '1px solid var(--border)', gap: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>🗓️ Window:</span>
                  <strong>
                    {route.travelWindow}{' '}
                    <span style={{ fontWeight: 600, fontSize: '11.5px', color: 'var(--text-muted)' }}>
                      ({effectiveHorizon}-Day)
                    </span>
                  </strong>
                </div>
              ) : null}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '32px', padding: '4px 0', borderBottom: '1px solid var(--border)', gap: '8px' }}>
                <span style={{ color: 'var(--text-muted)' }}>
                  {route.travelWindow ? '🏷️ Best Observed Date:' : '🛫 Outbound Date:'}
                </span>
                <strong>{d1}</strong>
              </div>

              {!isOneWay && !route.travelWindow && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '32px', padding: '4px 0', borderBottom: '1px solid var(--border)', gap: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{isOpenJaw ? '🔀 Return Date:' : '🛬 Return Date:'}</span>
                  <strong>{d2}</strong>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '32px', padding: '4px 0', borderBottom: '1px solid var(--border)', gap: '8px' }}>
                <span style={{ color: 'var(--text-muted)' }}>
                  💺 {trackedCabins.length === 1 ? 'Cabin' : 'Cabins'}:
                </span>
                <strong style={{ textAlign: 'right' }}>
                  {trackedCabins.map((c) => formatCabinDisplay(c)).join(' • ')}
                </strong>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '32px', padding: '4px 0', borderBottom: '1px solid var(--border)', gap: '8px' }}>
                <span style={{ color: 'var(--text-muted)' }}>👤 Passengers (PAX):</span>
                <strong>{paxCount} PAX</strong>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '32px', padding: '4px 0', gap: '8px' }}>
                <span style={{ color: 'var(--text-muted)' }}>💵 Currency:</span>
                <strong>{route.currency}</strong>
              </div>
            </div>
          </div>

          {/* Card 2: Mode-Specific Scope (Lightning Lane vs Park Hopper vs API/Sandbox) */}
          {isLightningLane ? (
            <div
              style={{
                background: 'var(--bg-input)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                borderRadius: 'var(--radius)',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--warning)', textTransform: 'uppercase', letterSpacing: '0.35px' }}>
                ⚡ Lightning Lane
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', fontSize: '13px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '32px', padding: '4px 0', borderBottom: '1px solid var(--border)', gap: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>
                    {observedScope.flights.length === 1 ? 'Flight' : 'Flights'}:
                  </span>
                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {observedScope.flights.length > 0 ? (
                      observedScope.flights.map((flt) => (
                        <span
                          key={flt}
                          style={{
                            fontSize: '11.5px',
                            padding: '2px 7px',
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border)',
                            borderRadius: '6px',
                            fontWeight: 700,
                          }}
                        >
                          ✈️ {flt}
                        </span>
                      ))
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>Pending first Hunny</span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '32px', padding: '4px 0', borderBottom: '1px solid var(--border)', gap: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>
                    {observedScope.carriers.length === 1 ? 'Carrier' : 'Carriers'}:
                  </span>
                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {observedScope.carriers.length > 0 ? (
                      observedScope.carriers.map((carrier) => (
                        <span
                          key={carrier}
                          style={{
                            fontSize: '11.5px',
                            padding: '2px 7px',
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border)',
                            borderRadius: '6px',
                            fontWeight: 700,
                          }}
                        >
                          {carrier}
                        </span>
                      ))
                    ) : (
                      <span>—</span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '32px', padding: '4px 0', borderBottom: '1px solid var(--border)', gap: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>🛑 Stops:</span>
                  <strong>{observedScope.stopsSummary}</strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '32px', padding: '4px 0', gap: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>🧳 Bag Fees:</span>
                  <strong style={{ textAlign: 'right', fontSize: '12px' }}>
                    {observedScope.bagFeeNotes.length > 0
                      ? observedScope.bagFeeNotes.join(' • ')
                      : observedScope.carryOnObserved === true
                        ? 'Carry-on included'
                        : 'Per airline tariff'}
                  </strong>
                </div>
              </div>
            </div>
          ) : isParkHopper ? (
            <div
              style={{
                background: 'var(--bg-input)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                borderRadius: 'var(--radius)',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.35px' }}>
                🎟️ Park Hopper
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '7px', fontSize: '13px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: '5px', gap: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Sweep Strategy:</span>
                  <strong>Top 5 Ranked Offers / Hunny</strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: '5px', gap: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Carriers Observed:</span>
                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {observedScope.carriers.length > 0 ? (
                      observedScope.carriers.map((carrier) => (
                        <span
                          key={carrier}
                          style={{
                            fontSize: '11.5px',
                            padding: '2px 7px',
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border)',
                            borderRadius: '6px',
                            fontWeight: 700,
                          }}
                        >
                          {carrier}
                        </span>
                      ))
                    ) : (
                      <span>Open Market (All Carriers)</span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: '5px', gap: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>🛑 Stops:</span>
                  <strong>{observedScope.stopsSummary}</strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>📊 Observed Spread:</span>
                  <strong>
                    {route.latestMarketStats
                      ? `$${Math.round(route.latestMarketStats.minFare)} – $${Math.round(route.latestMarketStats.maxFare)} ${route.currency}`
                      : '—'}
                  </strong>
                </div>
              </div>
            </div>
          ) : (
            /* API / Pending G-Agent / QA Sandbox Parameters */
            <div
              style={{
                background: 'var(--bg-input)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.35px' }}>
                ✈️ Search & Tracking Parameters
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '7px', fontSize: '13px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '5px', alignItems: 'center' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Target Airlines:</span>
                  <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {route.airlines && route.airlines.length > 0 ? (
                      route.airlines.map((carrier: string) => (
                        <span
                          key={carrier}
                          style={{
                            fontSize: '11px',
                            padding: '2px 6px',
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border)',
                            borderRadius: '4px',
                            fontWeight: 700,
                          }}
                        >
                          {carrier}
                        </span>
                      ))
                    ) : (
                      <span>All Available Carriers</span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '5px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>🛑 Stops Filter:</span>
                  <strong>{filterLabel}</strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '5px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>⏰ Preferred Time:</span>
                  <strong>{timeLabel}</strong>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '5px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>🧳 Carry-On Policy:</span>
                  {route.excludeBasicEconomy ? (
                    <span style={{ color: 'var(--success)', fontWeight: 700 }}>
                      ✅ Included (Basic Economy Excluded)
                    </span>
                  ) : (
                    <span>Permitted (Basic Economy Allowed)</span>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>🔭 Forecast Window:</span>
                  <strong>{effectiveHorizon}-Day Trajectory</strong>
                </div>
              </div>
            </div>
          )}

          {/* Card 3: Full-Window Fare-Tier & Bag-Aware Top 5 Snapshot */}
          {(topFiveOffers.length > 0 || totalUnfilteredCount > 0) && (
            <div
              id="panel-latest-top-offers"
              style={{
                background: 'var(--bg-input)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.35px' }}>
                  {isLightningLane
                    ? '⚡ LIGHTNING LANE TOP 5'
                    : isParkHopper
                      ? '🎟️ PARK HOPPER TOP 5'
                      : '📊 LATEST HUNNY TOP 5'}
                </span>
                {route.latestPullAt && (
                  <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', fontWeight: 600 }}>
                    {formatMilitaryTimestamp(route.latestPullAt)}
                  </span>
                )}
              </div>

              {dynamicStats && (
                <div className="specs-stats-grid">
                  <div className="specs-stat-bubble">
                    <div className="specs-stat-label">Min</div>
                    <strong style={{ color: 'var(--success)' }}>${Math.round(dynamicStats.minFare)}</strong>
                  </div>
                  <div className="specs-stat-bubble">
                    <div className="specs-stat-label">Median</div>
                    <strong>${Math.round(dynamicStats.medianFare)}</strong>
                  </div>
                  <div className="specs-stat-bubble">
                    <div className="specs-stat-label">Max</div>
                    <strong style={{ color: 'var(--danger)' }}>${Math.round(dynamicStats.maxFare)}</strong>
                  </div>
                  <button
                    type="button"
                    className="specs-stat-bubble specs-bags-cycle-btn"
                    id="ui-btn-specs-cycle-bags"
                    onClick={handleCycleBags}
                    title={`Click to cycle checked bags (1 → 2 → 0) • Currently ${modalCheckedBags} bag${modalCheckedBags === 1 ? '' : 's'}${modalCheckedBags > 0 ? (modalApplyPerks ? ' with card perks applied' : ' without card perks') : ''}`}
                  >
                    <div className="specs-stat-label specs-bags-label">
                      <span>🧳 BAGS</span>
                      <span className="specs-cycle-icon" aria-hidden="true">↻</span>
                    </div>
                    <strong style={{ color: 'var(--accent)' }}>{modalCheckedBags}</strong>
                  </button>
                  <div className="specs-stat-bubble">
                    <div className="specs-stat-label">TRAX</div>
                    <strong>{dynamicStats.offerCount}</strong>
                  </div>
                </div>
              )}

              {/* Column Header Strip: Card Perks Switch + Fare Tier Cycler + 2-Column Fare Comparison */}
              <div className="specs-offer-col-header">
                <div className="specs-header-left-group">
                  <button
                    type="button"
                    role="switch"
                    id="ui-toggle-specs-card-perks"
                    aria-checked={modalApplyPerks}
                    disabled={!sortByBags}
                    className={`specs-perks-toggle${modalApplyPerks ? ' is-on' : ''}${!sortByBags ? ' is-disabled' : ''}`}
                    onClick={() => setModalApplyPerks((prev) => !prev)}
                    title={
                      !sortByBags
                        ? 'Card perks apply when 1 or 2 bags are selected'
                        : modalApplyPerks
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

                  <button
                    type="button"
                    id="ui-btn-specs-cycle-tier"
                    className={`specs-tier-cycle-pill${modalFareTierFilter !== 'all' ? ' is-filtered' : ''}`}
                    onClick={handleCycleModalTier}
                    title={`Fare Tier filter: ${getFareTierFilterFullLabel(modalFareTierFilter)} — click to cycle`}
                  >
                    <span className="specs-col-emoji" aria-hidden="true">🏷️</span>
                    <span className="specs-col-text">{getFareTierFilterShortLabel(modalFareTierFilter)}</span>
                    <span className="specs-cycle-icon" aria-hidden="true">↻</span>
                  </button>
                </div>
                <div className="specs-price-cols">
                  <span
                    className="specs-price-col-label"
                    style={{ color: !sortByBags ? 'var(--accent)' : 'var(--text-muted)' }}
                  >
                    <span className="specs-col-text">BASE</span>
                    {!sortByBags && <span className="specs-col-sort" aria-hidden="true">▼</span>}
                  </span>
                  <span
                    className="specs-price-col-label"
                    style={{ color: sortByBags ? 'var(--accent)' : 'var(--text-muted)' }}
                  >
                    <span className="specs-col-text">
                      {displayBagCount} BAG{displayBagCount > 1 ? 'S' : ''}
                    </span>
                    {modalApplyPerks && <span className="specs-col-emoji" aria-hidden="true">💳</span>}
                    {sortByBags && <span className="specs-col-sort" aria-hidden="true">▼</span>}
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                {topFiveOffers.length === 0 ? (
                  <div
                    className="specs-offer-row"
                    style={{
                      justifyContent: 'center',
                      color: 'var(--text-muted)',
                      fontSize: '11.5px',
                      padding: '12px',
                    }}
                  >
                    No {getFareTierFilterShortLabel(modalFareTierFilter)} fares in latest Hunny — click 🏷️ to switch tiers.
                  </div>
                ) : (
                  topFiveOffers.map((item, idx) => {
                  const dynamicRank = idx + 1;
                  const hrs = Math.floor((item.durationMinutes || 0) / 60);
                  const mins = (item.durationMinutes || 0) % 60;
                  const depTime = item.departureTime
                    ? item.departureTime.includes('T')
                      ? item.departureTime.split('T')[1]?.slice(0, 5)
                      : item.departureTime.slice(0, 5)
                    : '';
                  const safeBookingUrl =
                    item.bookingUrl && /^https?:\/\//i.test(item.bookingUrl)
                      ? item.bookingUrl
                      : null;

                  const fareBadgeLabel = formatFareClassBadge(item.fareClass, item.fareTier);
                  const tierSlug = (item.fareTier || 'Standard').toLowerCase();

                  const bagSubText = item.bagPricing.appliedPerk
                    ? `💳 ${item.bagPricing.appliedPerk.cardName} ($0)`
                    : item.bagPricing.bagCostConverted > 0
                      ? `+$${Math.round(item.bagPricing.bagCostConverted)} bag${item.bagPricing.paidBags > 1 ? 's' : ''}${item.bagPricing.isEstimated2ndBag ? ' est.' : ''}`
                      : item.bagPricing.fareFreeBags > 0
                        ? `🧳 ${item.bagPricing.fareFreeBags} free`
                        : '$0 bag';

                  return (
                    <div
                      key={`${dynamicRank}_${item.key}`}
                      className="specs-offer-row"
                      style={{
                        border: dynamicRank === 1 ? '1px solid var(--success)' : '1px solid var(--border)',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
                        <strong
                          style={{
                            color: 'var(--text-main)',
                            lineHeight: 1.3,
                            display: 'flex',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '5px',
                          }}
                        >
                          <span>
                            #{dynamicRank} {item.carrierCode} {item.flightNumber}
                          </span>
                          {item.operatingCarrier && (
                            <span style={{ fontWeight: 500, fontSize: '11px', color: 'var(--text-muted)' }}>
                              ({item.operatingCarrier})
                            </span>
                          )}
                          {fareBadgeLabel && (
                            <span
                              className={`fare-tier-badge tier-${tierSlug}`}
                              title={formatFareLadderTooltip(
                                item.operatingCarrier || item.carrierCode,
                                item.fareClass,
                                item.fareTier
                              )}
                              style={{ cursor: 'help' }}
                            >
                              {fareBadgeLabel}
                            </span>
                          )}
                          {item.departureDate && (
                            <span style={{ fontWeight: 600, fontSize: '10.5px', color: 'var(--accent)', whiteSpace: 'nowrap' }}>
                              {formatDateWithWeekday(item.departureDate)}
                            </span>
                          )}
                        </strong>
                        <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', lineHeight: 1.35 }}>
                          {item.stops === 0 ? 'Nonstop' : `${item.stops} stop${item.stops > 1 ? 's' : ''}`}
                          {hrs > 0 || mins > 0 ? ` • ${hrs}h ${mins}m` : ''}
                          {depTime ? ` • Dep ${depTime}` : ''}
                          {item.aircraft ? ` • ${item.aircraft}` : ''}
                          {item.carryOnIncluded === false && (
                            <>
                              {' • '}
                              <span className="fare-no-carryon">No carry-on</span>
                            </>
                          )}
                          {' • '}
                          <span
                            style={{
                              color:
                                item.bagPricing.appliedPerk || item.bagPricing.fareFreeBags > 0
                                  ? 'var(--success)'
                                  : 'var(--text-muted)',
                              fontWeight:
                                item.bagPricing.appliedPerk || item.bagPricing.fareFreeBags > 0 ? 700 : 500,
                            }}
                          >
                            {bagSubText}
                          </span>
                          {safeBookingUrl && (
                            <>
                              {' • '}
                              <a
                                href={safeBookingUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ fontSize: '10.5px', color: 'var(--accent)', textDecoration: 'underline', fontWeight: 600 }}
                              >
                                Book ↗
                              </a>
                            </>
                          )}
                        </span>
                      </div>

                      <div className="specs-price-cols">
                        <div className="specs-price-cell" style={{ opacity: sortByBags ? 0.72 : 1 }}>
                          <strong
                            style={{
                              fontSize: !sortByBags ? '13px' : '12px',
                              color: !sortByBags && dynamicRank === 1 ? 'var(--success)' : 'var(--text-main)',
                            }}
                          >
                            ${Math.round(item.basePricing.totalPrice)}
                          </strong>
                          <span className="specs-price-cur">{item.basePricing.currency}</span>
                        </div>
                        <div className="specs-price-cell" style={{ opacity: sortByBags ? 1 : 0.72 }}>
                          <strong
                            style={{
                              fontSize: sortByBags ? '13px' : '12px',
                              color: sortByBags && dynamicRank === 1 ? 'var(--success)' : 'var(--text-main)',
                            }}
                          >
                            ${Math.round(item.bagPricing.totalPrice)}
                            {item.bagPricing.isEstimated2ndBag ? '*' : ''}
                          </strong>
                          <span className="specs-price-cur">{item.bagPricing.currency}</span>
                        </div>
                      </div>
                    </div>
                  );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="modal-footer" style={{ padding: '12px 16px', display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="secondary-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
