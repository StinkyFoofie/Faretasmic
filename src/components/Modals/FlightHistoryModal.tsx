import React, { useState, useEffect, useMemo } from 'react';
import { Route, CabinClass, CurrencyType, DataProvider } from '../../types';
import {
  MarketObservation,
  getCloudMarketObservations,
  exportTrainingDataAsJSON,
} from '../../services/marketVault';
import {
  extractAvailableCorridors,
  extractAvailableCurrencies,
  filterVaultObservations,
  computeVaultSummaryKpis,
  computeTrendSeries,
  computeRepeatTripBreakdown,
  computeCarrierLeaderboard,
  computeOracleAccuracy,
} from '../../engine/vaultAnalytics';
import { isSeedRoute } from '../../engine/aeroflux';
import { CABIN_ORDER, formatCabinDisplay, getUnavailableCabinTooltip } from '../../engine/cabins';
import { useOutsideClick } from '../../hooks/useOutsideClick';

interface FlightHistoryModalProps {
  isOpen: boolean;
  route: Route | null;
  activeCabin?: CabinClass;
  initialTab?: 'audit' | 'vault';
  vaultObservations?: MarketObservation[];
  onRefreshVault?: () => Promise<void> | void;
  onOpenArchiveReconcile?: () => void;
  onClose: () => void;
}

export interface TraxLogRow {
  id: string;
  timestampMs: number;
  timestampLabel: string;
  sourceKind: 'g_agent' | 'manual' | 'live_api' | 'sandbox' | 'system';
  sourceLabel: string;
  carriers: string[];
  cheapestCarriers: string[];
  cabin: CabinClass;
  fareLabel: string;
  depDateLabel: string;
  notes: string;
}

function formatMilitaryTimestamp(iso?: string): { ms: number; label: string } {
  if (!iso) return { ms: 0, label: '—' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { ms: 0, label: iso };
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
    return { ms: d.getTime(), label: `${datePart} @ ${timePart}` };
  } catch {
    return { ms: d.getTime(), label: iso };
  }
}

function formatCalendarDate(raw?: string): string {
  const cleaned = (raw || '').trim();
  if (!cleaned || cleaned === '—') return '—';
  const ymd = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const d = ymd
    ? new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]))
    : new Date(cleaned);
  if (Number.isNaN(d.getTime())) return cleaned;
  try {
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });
  } catch {
    return cleaned;
  }
}

function extractTwoLetterCode(raw?: string): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  const match = cleaned.match(/^([A-Z0-9]{2})(?:\b|[\s\d-])/);
  if (match && match[1] !== 'XX') return match[1];
  if (/^[A-Z0-9]{2}$/.test(cleaned) && cleaned !== 'XX') return cleaned;
  return null;
}

function extractAllObservationCarriers(obs: MarketObservation): {
  carriers: string[];
  cheapestCarriers: string[];
} {
  const codes = new Set<string>();
  const cheapest = new Set<string>();
  const minFare = Number(obs.observedLowestFare);
  const obsCurrency = (obs.currency || 'USD').toUpperCase();

  const toComparableFare = (
    fare?: number,
    currency?: string,
    fxToUsd?: number
  ): number => {
    const num = Number(fare);
    if (!Number.isFinite(num) || num <= 0) return NaN;
    const itemCur = (currency || obsCurrency).toUpperCase();
    if (obsCurrency === 'USD' && itemCur !== 'USD') {
      const fx = Number(fxToUsd ?? obs.fxToUsd);
      if (Number.isFinite(fx) && fx > 0) {
        return Math.round(num * fx * 100) / 100;
      }
      return NaN;
    }
    return Math.round(num * 100) / 100;
  };

  const add = (
    raw?: string,
    fare?: number,
    currency?: string,
    fxToUsd?: number
  ) => {
    const code = extractTwoLetterCode(raw);
    if (!code) return;
    codes.add(code);
    const comparable = toComparableFare(fare, currency, fxToUsd);
    if (
      Number.isFinite(comparable) &&
      Number.isFinite(minFare) &&
      Math.abs(comparable - minFare) <= 0.5
    ) {
      cheapest.add(code);
    }
  };

  const winnerCode = extractTwoLetterCode(obs.carrierCode);
  if (winnerCode) {
    codes.add(winnerCode);
    cheapest.add(winnerCode);
  }

  if (Array.isArray(obs.topOffers)) {
    for (const offer of obs.topOffers) {
      add(
        offer.carrierCode,
        Number(offer.amount),
        offer.rawCurrency || offer.currency,
        offer.fxToUsd
      );
    }
  }
  if (Array.isArray(obs.windowDateMatrix)) {
    for (const entry of obs.windowDateMatrix) {
      add(
        entry.carrierCode,
        Number(entry.basePrice),
        entry.rawCurrency || entry.currency,
        entry.fxToUsd
      );
      if (Array.isArray(entry.candidates)) {
        for (const cand of entry.candidates) {
          add(
            cand.carrierCode,
            Number(cand.basePrice),
            cand.rawCurrency || cand.currency,
            cand.fxToUsd
          );
        }
      }
    }
  }

  return {
    carriers: Array.from(codes).sort((a, b) => a.localeCompare(b)),
    cheapestCarriers: Array.from(cheapest).sort((a, b) => a.localeCompare(b)),
  };
}

function parseCabinToken(raw?: string, fallback: CabinClass = 'economy'): CabinClass {
  const v = (raw || '').trim().toLowerCase();
  if (v === 'first') return 'first';
  if (v === 'business') return 'business';
  if (v === 'premium' || v === 'premium_economy' || v === 'premium economy') return 'premium';
  if (v === 'economy') return 'economy';
  return fallback;
}

export function buildPoohTraxLog(
  route: Route | null,
  vaultObservations: MarketObservation[] = []
): TraxLogRow[] {
  if (!route) return [];
  const rows: TraxLogRow[] = [];
  const isSeed = isSeedRoute(route);

  // 1. Real G-Agent & 3-API pulls from Scrooge Grotto matched to this POOH
  const matchedObs = isSeed
    ? []
    : vaultObservations.filter((obs) => {
        if (route.poohtraxId && obs.poohtraxId) {
          return obs.poohtraxId === route.poohtraxId;
        }
        if (route.agentRouteId && obs.agentRouteId) {
          return obs.agentRouteId === route.agentRouteId;
        }
        return obs.routeId === route.id;
      });

  const hasVaultGAgentObs = matchedObs.some((o) => (o.provider || 'g_agent') === 'g_agent');
  const hasVaultLiveApiObs = matchedObs.some((o) => o.provider && o.provider !== 'g_agent');

  for (const obs of matchedObs) {
    const { ms, label } = formatMilitaryTimestamp(obs.observedAt || obs.createdAt);
    const prov = obs.provider || 'ignav';
    const isAgent = prov === 'g_agent';
    const { carriers, cheapestCarriers } = extractAllObservationCarriers(obs);
    const bestFlight = [obs.carrierCode, obs.flightNumber].filter(Boolean).join(' ').trim();
    const noteParts: string[] = [];
    if (bestFlight) noteParts.push(`Best: ${bestFlight}`);
    if (obs.priceLevel) noteParts.push(obs.priceLevel);
    if (obs.googleFlightInsight) noteParts.push(obs.googleFlightInsight);
    else if (obs.windowDateMatrix && obs.windowDateMatrix.length > 0) {
      noteParts.push(`${obs.windowDateMatrix.length}-day window sweep`);
    }

    rows.push({
      id: `obs_${obs.id}`,
      timestampMs: ms,
      timestampLabel: label,
      sourceKind: obs.mode !== 'live' ? 'sandbox' : isAgent ? 'g_agent' : 'live_api',
      sourceLabel:
        obs.mode !== 'live'
          ? '🧪 Sandbox'
          : isAgent
            ? '🤖 G-Agent'
            : prov === 'serpapi'
              ? '⚡ SerpApi'
              : prov === 'scrappa'
                ? '⚡ Scrappa'
                : '⚡ Ignav',
      carriers: carriers.length > 0 ? carriers : ['—'],
      cheapestCarriers,
      cabin: obs.cabin || route.cabin || 'economy',
      fareLabel: `$${Math.round(obs.observedLowestFare)} ${obs.currency || route.currency}`,
      depDateLabel: formatCalendarDate(obs.bestValueDate || obs.depDate),
      notes: noteParts.join(' • ') || 'Market Hunny archived',
    });
  }

  // 2. Manual TRAX, QA Sandbox, and any unarchived historyLog entries
  if (Array.isArray(route.historyLog) && route.historyLog.length > 0) {
    route.historyLog.forEach((entry, idx) => {
      const trimmed = String(entry || '').trim();
      if (!trimmed) return;

      // Avoid double-counting G-Agent pulls when Scrooge Grotto already has them
      if (hasVaultGAgentObs && trimmed.startsWith('🤖 G-Agent:')) return;
      if (hasVaultLiveApiObs && /live pull/i.test(trimmed)) return;

      // Structured v6 Manual TRAX format:
      // ✍️ Manual TRAX | ISO | cabin | carrier | $fare | depDate | note
      if (trimmed.startsWith('✍️ Manual TRAX |')) {
        const parts = trimmed.split(' | ');
        const iso = parts[1] || '';
        const cabin = parseCabinToken(parts[2], route.cabin || 'economy');
        const carrierRaw = (parts[3] || '').trim();
        const fareRaw = (parts[4] || '').trim();
        const depDate = (parts[5] || '').trim() || route.depDate || '—';
        const noteRaw = parts.slice(6).join(' | ').trim();
        const { ms, label } = formatMilitaryTimestamp(iso);
        const code = extractTwoLetterCode(carrierRaw);

        rows.push({
          id: `manual_${idx}_${ms}`,
          timestampMs: ms,
          timestampLabel: label,
          sourceKind: 'manual',
          sourceLabel: '✍️ Manual TRAX',
          carriers: code ? [code] : carrierRaw ? [carrierRaw.slice(0, 8)] : ['—'],
          cheapestCarriers: code ? [code] : [],
          cabin,
          fareLabel: fareRaw
            ? `${fareRaw.replace(/\.00$/, '')} ${route.currency}`
            : '—',
          depDateLabel: formatCalendarDate(depDate),
          notes: [carrierRaw && carrierRaw !== code ? carrierRaw : '', noteRaw]
            .filter(Boolean)
            .join(' — ') || 'Manual base fare logged',
        });
        return;
      }

      // Legacy G-Agent summary fallback (only when vault has 0 G-Agent docs loaded)
      if (trimmed.startsWith('🤖 G-Agent:')) {
        const fareMatch = trimmed.match(/\$(\d+(?:\.\d+)?)\s*([A-Z]{3})?/);
        const parenMatch = trimmed.match(/\(([^,)]+),\s*([^)]+)\)/);
        const carrierRaw = parenMatch?.[1]?.trim() || '';
        const depDate = parenMatch?.[2]?.trim() || route.depDate || '—';
        const code = extractTwoLetterCode(carrierRaw);

        rows.push({
          id: `legacy_ga_${idx}`,
          timestampMs: idx === 0 ? Date.now() - 1000 : Date.now() - (idx + 1) * 86400000,
          timestampLabel: depDate,
          sourceKind: 'g_agent',
          sourceLabel: '🤖 G-Agent',
          carriers: code ? [code] : ['—'],
          cheapestCarriers: code ? [code] : [],
          cabin: route.cabin || 'economy',
          fareLabel: fareMatch ? `$${Math.round(Number(fareMatch[1]))} ${fareMatch[2] || route.currency}` : '—',
          depDateLabel: formatCalendarDate(depDate),
          notes: carrierRaw ? `Best: ${carrierRaw}` : trimmed,
        });
        return;
      }

      // Legacy Manual TRAX / Manual Spot / Live Pull / QA Sandbox string parser
      // e.g. "03/17/26 : UA 1906 ($389.00 Manual TRAX [BUSINESS]) — flash deal"
      const legacyMatch = trimmed.match(/^(\d{2}\/\d{2}\/\d{2})\s*:\s*([^(]+?)\s*\(\$([\d.]+)\s+([^)]+)\)(?:\s*[—-]\s*(.*))?$/);
      const isManual = /manual\s*(trax|spot|pooh)/i.test(trimmed);
      const isSandboxEvent = isSeed || /genesis|fauxrecast|crash|spike|steady|dip/i.test(trimmed);

      if (legacyMatch) {
        const [, mmddyy, carrierPart, fareVal, tagPart, extraNote] = legacyMatch;
        const [mm, dd, yy] = mmddyy.split('/').map(Number);
        const parsedDate = new Date(2000 + yy, (mm || 1) - 1, dd || 1);
        const ms = Number.isNaN(parsedDate.getTime()) ? 0 : parsedDate.getTime() - idx;
        const dateLabel = Number.isNaN(parsedDate.getTime())
          ? mmddyy
          : parsedDate.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
        const cabinBracket = tagPart.match(/\[([A-Z_]+)\]/i);
        const cabin = parseCabinToken(cabinBracket?.[1], route.cabin || 'economy');
        const code = extractTwoLetterCode(carrierPart);

        rows.push({
          id: `legacy_${idx}`,
          timestampMs: ms,
          timestampLabel: dateLabel,
          sourceKind: isManual ? 'manual' : isSandboxEvent ? 'sandbox' : 'live_api',
          sourceLabel: isManual
            ? '✍️ Manual TRAX'
            : isSandboxEvent
              ? '🌱 QA Sandbox'
              : '⚡ Live Hunny',
          carriers: code ? [code] : carrierPart.trim() ? [carrierPart.trim().slice(0, 8)] : ['—'],
          cheapestCarriers: code ? [code] : [],
          cabin,
          fareLabel: `$${Math.round(Number(fareVal))} ${route.currency}`,
          depDateLabel: formatCalendarDate(route.depDate),
          notes: [carrierPart.trim(), extraNote?.trim() || ''].filter(Boolean).join(' — '),
        });
        return;
      }

      // Catch-all fallback
      const fallbackCode = extractTwoLetterCode(route.airlines?.[0]);
      rows.push({
        id: `raw_${idx}`,
        timestampMs: Math.max(0, 1000 - idx),
        timestampLabel: '—',
        sourceKind: isManual ? 'manual' : isSandboxEvent ? 'sandbox' : 'system',
        sourceLabel: isManual ? '✍️ Manual TRAX' : isSandboxEvent ? '🌱 QA Sandbox' : '📋 Log',
        carriers: fallbackCode ? [fallbackCode] : ['—'],
        cheapestCarriers: [],
        cabin: route.cabin || 'economy',
        fareLabel: '—',
        depDateLabel: formatCalendarDate(route.depDate),
        notes: trimmed,
      });
    });
  }

  return rows.sort((a, b) => b.timestampMs - a.timestampMs);
}

export const FlightHistoryModal: React.FC<FlightHistoryModalProps> = ({
  isOpen,
  route,
  activeCabin = 'economy',
  initialTab = 'audit',
  vaultObservations,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'audit' | 'vault'>(initialTab);
  const [fallbackObservations, setFallbackObservations] = useState<MarketObservation[]>([]);
  const [isLoadingVault, setIsLoadingVault] = useState(false);

  // Analytics Filters
  const [corridorFilter, setCorridorFilter] = useState<string>('all');
  const [cabinFilter, setCabinFilter] = useState<CabinClass | 'all'>('all');
  const [providerFilter, setProviderFilter] = useState<DataProvider | 'all'>('all');
  const [currencyFilter, setCurrencyFilter] = useState<CurrencyType>('USD');
  const [includeSandbox, setIncludeSandbox] = useState<boolean>(false);
  const [xAxisMode, setXAxisMode] = useState<'date' | 'dday'>('dday');
  const [hoveredPtIdx, setHoveredPtIdx] = useState<number | null>(null);
  const [isVaultCabinOpen, setIsVaultCabinOpen] = useState(false);
  const vaultCabinRef = useOutsideClick<HTMLDivElement>(isVaultCabinOpen, () =>
    setIsVaultCabinOpen(false)
  );

  const rawObservations = vaultObservations ?? fallbackObservations;

  // Sync active tab and sensible defaults whenever modal opens
  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      if (route) {
        const activeKey = `${route.origin.toUpperCase()}->${route.dest.toUpperCase()}`;
        const hasActiveData = rawObservations.some(
          (o) => `${o.origin.toUpperCase()}->${o.dest.toUpperCase()}` === activeKey
        );
        setCorridorFilter(hasActiveData ? activeKey : 'all');
        setCurrencyFilter(route.currency === 'CAD' ? 'CAD' : 'USD');
      } else {
        setCorridorFilter('all');
      }
      setCabinFilter('all');
      setProviderFilter('all');
      setXAxisMode('dday');
      setIsVaultCabinOpen(false);
      setHoveredPtIdx(null);

      // Only query Firestore if parent didn't pass single-read vaultObservations
      if (!vaultObservations) {
        setIsLoadingVault(true);
        getCloudMarketObservations(500)
          .then((obs) => setFallbackObservations(obs))
          .finally(() => setIsLoadingVault(false));
      }
    }
  }, [isOpen, initialTab]);

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const availableCorridors = useMemo(
    () => extractAvailableCorridors(rawObservations),
    [rawObservations]
  );

  // Determine currencies present in the selected corridor/sandbox slice (Proposal 2: never average USD & CAD)
  const scopeBeforeCurrency = useMemo(
    () =>
      filterVaultObservations(rawObservations, {
        corridor: corridorFilter,
        cabin: cabinFilter,
        provider: providerFilter,
        currency: 'all',
        includeSandbox,
        dedupeCached: true,
      }),
    [rawObservations, corridorFilter, cabinFilter, providerFilter, includeSandbox]
  );

  const availableCurrencies = useMemo(
    () => extractAvailableCurrencies(scopeBeforeCurrency),
    [scopeBeforeCurrency]
  );

  // Ensure selected currency is valid for current slice
  const effectiveCurrency: CurrencyType = useMemo(() => {
    if (availableCurrencies.length === 0) {
      return route?.currency === 'CAD' ? 'CAD' : 'USD';
    }
    if (availableCurrencies.includes(currencyFilter)) {
      return currencyFilter;
    }
    return availableCurrencies[0];
  }, [availableCurrencies, currencyFilter, route?.currency]);

  const filteredObservations = useMemo(
    () =>
      filterVaultObservations(rawObservations, {
        corridor: corridorFilter,
        cabin: cabinFilter,
        provider: providerFilter,
        currency: effectiveCurrency,
        includeSandbox,
        dedupeCached: true,
      }),
    [rawObservations, corridorFilter, cabinFilter, providerFilter, effectiveCurrency, includeSandbox]
  );

  // Check if sandbox data exists when Live Only returns 0
  const sandboxCountInScope = useMemo(() => {
    if (includeSandbox) return 0;
    return filterVaultObservations(rawObservations, {
      corridor: corridorFilter,
      cabin: cabinFilter,
      provider: providerFilter,
      currency: 'all',
      includeSandbox: true,
      dedupeCached: true,
    }).length;
  }, [rawObservations, corridorFilter, cabinFilter, providerFilter, includeSandbox]);

  const availableVaultCabins = useMemo(() => {
    const slice = filterVaultObservations(rawObservations, {
      corridor: corridorFilter,
      cabin: 'all',
      provider: providerFilter,
      currency: 'all',
      includeSandbox,
      dedupeCached: true,
    });
    const set = new Set<CabinClass>();
    for (const o of slice) {
      if (o.cabin) set.add(o.cabin);
    }
    return CABIN_ORDER.filter((c) => set.has(c));
  }, [rawObservations, corridorFilter, providerFilter, includeSandbox]);

  useEffect(() => {
    if (cabinFilter !== 'all' && !availableVaultCabins.includes(cabinFilter)) {
      setCabinFilter('all');
    }
  }, [cabinFilter, availableVaultCabins]);

  const availableProviders = useMemo(() => {
    const set = new Set<DataProvider>();
    for (const o of rawObservations) {
      set.add(o.provider || 'ignav');
    }
    return Array.from(set);
  }, [rawObservations]);

  const hasAnySandboxInVault = useMemo(
    () => rawObservations.some((o) => o.mode !== 'live'),
    [rawObservations]
  );

  const kpis = useMemo(
    () => computeVaultSummaryKpis(filteredObservations, effectiveCurrency),
    [filteredObservations, effectiveCurrency]
  );
  const trendSeries = useMemo(
    () => computeTrendSeries(filteredObservations, xAxisMode),
    [filteredObservations, xAxisMode]
  );
  const repeatTrips = useMemo(
    () => computeRepeatTripBreakdown(filteredObservations),
    [filteredObservations]
  );
  const carrierLeaders = useMemo(
    () => computeCarrierLeaderboard(filteredObservations),
    [filteredObservations]
  );
  const oracleAccuracy = useMemo(
    () => computeOracleAccuracy(filteredObservations),
    [filteredObservations]
  );

  // Active target overlay if viewing active route + matching cabin
  const matchingTarget = useMemo(() => {
    if (!route) return undefined;
    const activeKey = `${route.origin.toUpperCase()}->${route.dest.toUpperCase()}`;
    if (corridorFilter !== activeKey) return undefined;
    const targetCabin: CabinClass = cabinFilter === 'all' ? activeCabin : cabinFilter;
    return route.targetFares?.[targetCabin];
  }, [route, corridorFilter, cabinFilter, activeCabin]);

  // SVG chart scale
  const chartScale = useMemo(() => {
    if (trendSeries.length === 0) return { low: 0, mid: 100, high: 200, range: 200 };
    const vals: number[] = [];
    trendSeries.forEach((pt) => {
      vals.push(pt.minFare, pt.medianFare);
      if (pt.nonstopMinFare !== null) vals.push(pt.nonstopMinFare);
    });
    if (matchingTarget !== undefined) vals.push(matchingTarget);
    const rMin = Math.min(...vals);
    const rMax = Math.max(...vals);
    const pad = Math.max(20, Math.round((rMax - rMin) * 0.14));
    const low = Math.max(0, Math.floor((rMin - pad) / 5) * 5);
    const high = Math.ceil((rMax + pad) / 5) * 5;
    return { low, mid: Math.round((low + high) / 2), high, range: Math.max(1, high - low) };
  }, [trendSeries, matchingTarget]);

  const toY = (fare: number) =>
    Math.max(3, Math.min(97, 100 - ((fare - chartScale.low) / chartScale.range) * 100));

  const minPath = useMemo(
    () => trendSeries.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.xPct} ${toY(pt.minFare)}`).join(' '),
    [trendSeries, chartScale]
  );
  const medPath = useMemo(
    () => trendSeries.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.xPct} ${toY(pt.medianFare)}`).join(' '),
    [trendSeries, chartScale]
  );
  const nsPath = useMemo(() => {
    const ns = trendSeries.filter((pt) => pt.nonstopMinFare !== null);
    if (ns.length < 2) return '';
    return ns.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.xPct} ${toY(pt.nonstopMinFare!)}`).join(' ');
  }, [trendSeries, chartScale]);

  if (!isOpen) return null;

  const isSeed = isSeedRoute(route);
  const traxRows = buildPoohTraxLog(route, rawObservations);

  const ledgerDesc = [...filteredObservations].reverse();
  const hoveredPt = hoveredPtIdx !== null ? trendSeries[hoveredPtIdx] : null;

  return (
    <div className="modal-overlay active" id="modal-flight-history" onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: '960px', width: '95vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '18px' }}>{activeTab === 'vault' ? '🪙' : '🦆'}</span>
              <span style={{ fontWeight: 800, fontSize: '15px', letterSpacing: '0.3px' }}>
                {activeTab === 'vault' ? 'McDUCKALYTICS' : 'DuckPOOHnomics'}
              </span>
            </div>

            {activeTab === 'audit' && route && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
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
                  >
                    🌱 QA Sandbox
                  </span>
                ) : route.poohtraxId ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      fontSize: '12.5px',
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
                      fontSize: '12.5px',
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
                <strong style={{ fontSize: '13.5px', color: 'var(--text-main)' }}>
                  {route.tag || 'Itinerary'}
                </strong>
                <span className="passport-meta-pill" style={{ padding: '3px 8px' }}>
                  🛫 {route.origin} {route.tripType === 'one-way' ? '➔' : '⇄'} {route.dest}
                </span>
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

        <div className="modal-body" style={{ maxHeight: '78vh', overflowY: 'auto', padding: '16px' }}>
          {/* Tab Navigation */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
              borderBottom: '1px solid var(--border)',
              paddingBottom: '10px',
              marginBottom: '14px',
            }}
          >
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={activeTab === 'audit' ? 'primary-btn' : 'secondary-btn'}
                onClick={() => setActiveTab('audit')}
                style={{
                  padding: '6px 12px',
                  fontSize: '11.5px',
                  fontWeight: 'bold',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>📋 TRAX HISTORY</span>
                <span
                  style={{
                    background: activeTab === 'audit' ? 'rgba(0,0,0,0.25)' : 'var(--accent)',
                    color: '#ffffff',
                    padding: '1px 7px',
                    borderRadius: '10px',
                    fontSize: '11px',
                    fontWeight: 800,
                  }}
                >
                  {traxRows.length}
                </span>
              </button>
              <button
                type="button"
                id="btn-history-tab-vault"
                className={activeTab === 'vault' ? 'primary-btn' : 'secondary-btn'}
                onClick={() => setActiveTab('vault')}
                style={{
                  padding: '6px 12px',
                  fontSize: '11.5px',
                  fontWeight: 'bold',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>🪙 McDUCKALYTICS</span>
                <span
                  style={{
                    background: activeTab === 'vault' ? 'rgba(0,0,0,0.25)' : 'var(--accent)',
                    color: '#ffffff',
                    padding: '1px 7px',
                    borderRadius: '10px',
                    fontSize: '11px',
                    fontWeight: 800,
                  }}
                >
                  {rawObservations.length}
                </span>
              </button>
            </div>

            {activeTab === 'vault' && rawObservations.length > 0 && (
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="secondary-btn"
                  id="btn-export-training-data"
                  onClick={() => exportTrainingDataAsJSON(filteredObservations.length > 0 ? filteredObservations : rawObservations)}
                  title="Download archived dataset as JSON"
                  style={{
                    fontSize: '11px',
                    padding: '5px 10px',
                    fontWeight: 'bold',
                    color: 'var(--success)',
                    borderColor: 'var(--success)',
                  }}
                >
                  📥 Export JSON
                </button>
              </div>
            )}
          </div>

          {/* ================================================================ */}
          {/* TAB 1: TRAX HISTORY (1 LINE PER PULL — G-AGENT + MANUAL TRAX)    */}
          {/* ================================================================ */}
          {activeTab === 'audit' && (
            <div>
              {traxRows.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)', fontSize: '12px' }}>
                  No G-Agent Hunnys or Manual TRAX logged for this POOH yet.
                </div>
              ) : (
                <div className="table-responsive" style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: 'var(--bg-input)', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '10.5px' }}>
                        <th style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>DATE / TIME</th>
                        <th style={{ padding: '7px 8px', whiteSpace: 'nowrap', textAlign: 'center' }}>SOURCE</th>
                        <th style={{ padding: '7px 8px', whiteSpace: 'nowrap', textAlign: 'center' }}>AIRLINES</th>
                        <th style={{ padding: '7px 8px', whiteSpace: 'nowrap', textAlign: 'center' }}>CABIN</th>
                        <th style={{ padding: '7px 8px', whiteSpace: 'nowrap', textAlign: 'center' }}>BASE FARE</th>
                        <th style={{ padding: '7px 8px', whiteSpace: 'nowrap', textAlign: 'center' }}>EARLIEST BEST DATE</th>
                        <th style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>NOTES</th>
                      </tr>
                    </thead>
                    <tbody>
                      {traxRows.map((row, index) => (
                        <tr
                          key={row.id}
                          style={{
                            borderBottom: index < traxRows.length - 1 ? '1px solid var(--border)' : 'none',
                            background: index % 2 === 0 ? 'transparent' : 'var(--bg-hover)',
                          }}
                        >
                          <td style={{ padding: '7px 8px', whiteSpace: 'nowrap', fontWeight: 700, color: 'var(--text-main)', fontSize: '11px' }}>
                            {row.timestampLabel}
                          </td>
                          <td style={{ padding: '7px 8px', whiteSpace: 'nowrap', textAlign: 'center' }}>
                            {row.sourceKind === 'g_agent' ? (
                              <span
                                className="g-agent-source-pill"
                                style={{ fontSize: '10.5px', padding: '2px 7px', borderRadius: '6px' }}
                              >
                                {row.sourceLabel}
                              </span>
                            ) : row.sourceKind === 'manual' ? (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  padding: '2px 7px',
                                  borderRadius: '6px',
                                  background: 'rgba(245, 158, 11, 0.16)',
                                  color: 'var(--warning)',
                                  border: '1px solid rgba(245, 158, 11, 0.38)',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {row.sourceLabel}
                              </span>
                            ) : row.sourceKind === 'sandbox' ? (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  padding: '2px 7px',
                                  borderRadius: '6px',
                                  background: 'rgba(139, 92, 246, 0.14)',
                                  color: 'var(--accent)',
                                  border: '1px solid rgba(139, 92, 246, 0.35)',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {row.sourceLabel}
                              </span>
                            ) : (
                              <span
                                className="passport-meta-pill"
                                style={{ fontSize: '10.5px', padding: '2px 7px', borderRadius: '6px' }}
                              >
                                {row.sourceLabel}
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '7px 8px', whiteSpace: 'nowrap', textAlign: 'center' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', flexWrap: 'nowrap' }}>
                              {row.carriers.map((code) => {
                                const isCheapest = row.cheapestCarriers.includes(code);
                                return (
                                  <span
                                    key={code}
                                    title={
                                      isCheapest
                                        ? row.cheapestCarriers.length > 1
                                          ? 'Cheapest fare in this Hunny (within $0.50)'
                                          : 'Cheapest fare in this Hunny'
                                        : undefined
                                    }
                                    style={{
                                      background: isCheapest
                                        ? 'rgba(16, 185, 129, 0.16)'
                                        : 'var(--bg-badge)',
                                      color: isCheapest ? 'var(--success)' : 'var(--text-badge)',
                                      border: isCheapest
                                        ? '1px solid rgba(16, 185, 129, 0.42)'
                                        : '1px solid transparent',
                                      padding: '1px 5px',
                                      borderRadius: '4px',
                                      fontWeight: 800,
                                      fontSize: '10px',
                                      letterSpacing: '0.3px',
                                    }}
                                  >
                                    {code}
                                  </span>
                                );
                              })}
                            </div>
                          </td>
                          <td style={{ padding: '7px 8px', whiteSpace: 'nowrap', textAlign: 'center', color: 'var(--text-main)', fontWeight: 600 }}>
                            {formatCabinDisplay(row.cabin)}
                          </td>
                          <td style={{ padding: '7px 8px', whiteSpace: 'nowrap', textAlign: 'center', fontWeight: 800, color: 'var(--success)' }}>
                            {row.fareLabel}
                          </td>
                          <td style={{ padding: '7px 8px', whiteSpace: 'nowrap', textAlign: 'center', color: 'var(--text-muted)', fontWeight: 600 }}>
                            {row.depDateLabel}
                          </td>
                          <td style={{ padding: '5px 8px', maxWidth: '260px' }}>
                            <div className="trax-notes-scroll" title={row.notes}>
                              {row.notes}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 2: McDUCKALYTICS — SCROOGE GROTTO REPEAT-ROUTE VAULT         */}
          {/* ================================================================ */}
          {activeTab === 'vault' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Filter Bar */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  background: 'var(--bg-input)',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius)',
                  border: '1px solid var(--border)',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                  {/* Corridor Selector (pools all Active + Scrooged repeat trips on the same route!) */}
                  <select
                    id="select-vault-corridor"
                    value={corridorFilter}
                    onChange={(e) => {
                      setCorridorFilter(e.target.value);
                      setHoveredPtIdx(null);
                    }}
                    className="form-control"
                    style={{ width: 'auto', minWidth: '175px', height: '30px', fontSize: '11.5px', padding: '0 8px' }}
                  >
                    <option value="all">🌐 All Corridors ({rawObservations.length})</option>
                    {availableCorridors.map((c) => {
                      const isActive =
                        route &&
                        c.origin === route.origin.toUpperCase() &&
                        c.dest === route.dest.toUpperCase();
                      return (
                        <option key={c.key} value={c.key}>
                          {isActive ? '⭐ ' : '✈️ '}
                          {c.label} ({c.totalCount} Hunny{c.totalCount === 1 ? '' : 's'})
                        </option>
                      );
                    })}
                  </select>

                  {/* Cabin Selector (Main-Page Custom Dropdown Design + Grayed/Disabled Cabins Without Grotto Data) */}
                  <div
                    ref={vaultCabinRef}
                    className={`custom-select ${isVaultCabinOpen ? 'open' : ''}`}
                    id="cs-vault-cabin"
                    style={{ width: 'auto', minWidth: '155px' }}
                  >
                    <div
                      className="custom-select-trigger custom-select-trigger-centered"
                      style={{ height: '30px', fontSize: '11.5px', padding: '0 8px' }}
                      onClick={() => setIsVaultCabinOpen(!isVaultCabinOpen)}
                    >
                      <span className="c-text">
                        {cabinFilter === 'all' ? '✈️ All Cabins' : formatCabinDisplay(cabinFilter)}
                      </span>
                      <span className="c-arrow">▼</span>
                    </div>
                    {isVaultCabinOpen && (
                      <div className="custom-select-options" style={{ display: 'block', zIndex: 120, minWidth: '180px' }}>
                        <div
                          className={`custom-option ${cabinFilter === 'all' ? 'selected' : ''}`}
                          onClick={() => {
                            setCabinFilter('all');
                            setIsVaultCabinOpen(false);
                          }}
                          style={{ fontSize: '11.5px', padding: '6px 10px', textAlign: 'left' }}
                        >
                          ✈️ All Cabins
                        </div>
                        {CABIN_ORDER.map((c) => {
                          const isAvailable = availableVaultCabins.includes(c);
                          return (
                            <div
                              key={c}
                              className={`custom-option ${cabinFilter === c ? 'selected' : ''} ${!isAvailable ? 'unavailable' : ''}`}
                              aria-disabled={!isAvailable}
                              title={!isAvailable ? getUnavailableCabinTooltip(c) : undefined}
                              onClick={() => {
                                if (!isAvailable) return;
                                setCabinFilter(c);
                                setIsVaultCabinOpen(false);
                              }}
                              style={{ fontSize: '11.5px', padding: '6px 10px', textAlign: 'left' }}
                            >
                              {formatCabinDisplay(c)}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* v6 Provider Filter (Auto-hidden when vault is pure single-provider like G-Agent) */}
                  {availableProviders.length > 1 && (
                    <select
                      id="select-vault-provider"
                      value={providerFilter}
                      onChange={(e) => setProviderFilter(e.target.value as DataProvider | 'all')}
                      className="form-control"
                      style={{ width: 'auto', minWidth: '125px', height: '30px', fontSize: '11.5px', padding: '0 8px' }}
                    >
                      <option value="all">🔌 All Sources</option>
                      <option value="g_agent">🤖 G-Agent</option>
                      <option value="serpapi">🔎 SerpApi</option>
                      <option value="scrappa">🕷️ Scrappa</option>
                      <option value="ignav">⚡ Ignav</option>
                    </select>
                  )}

                  {/* Currency Selector (Shown whenever mixed USD & CAD exist so averages never blend!) */}
                  {availableCurrencies.length > 1 && (
                    <div
                      style={{
                        display: 'inline-flex',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                        padding: '2px',
                        gap: '2px',
                      }}
                      title="USD and CAD are strictly separated so averages are never blended"
                    >
                      {availableCurrencies.map((curr) => (
                        <button
                          key={curr}
                          type="button"
                          onClick={() => setCurrencyFilter(curr)}
                          style={{
                            border: 'none',
                            borderRadius: 'calc(var(--radius) - 2px)',
                            padding: '3px 8px',
                            fontSize: '10.5px',
                            fontWeight: 800,
                            cursor: 'pointer',
                            background: effectiveCurrency === curr ? 'var(--accent)' : 'transparent',
                            color: effectiveCurrency === curr ? 'var(--text-inverse)' : 'var(--text-muted)',
                            fontFamily: 'var(--font-main)',
                          }}
                        >
                          {curr}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Live Only / Include Sandbox Toggle (Auto-hidden when 0 sandbox pulls exist in vault) */}
                {hasAnySandboxInVault && (
                  <button
                    type="button"
                    id="btn-vault-toggle-sandbox"
                    className="secondary-btn"
                    onClick={() => setIncludeSandbox(!includeSandbox)}
                    style={{
                      height: '28px',
                      padding: '0 10px',
                      fontSize: '11px',
                      fontWeight: 700,
                      borderColor: includeSandbox ? 'var(--warning)' : 'var(--success)',
                      color: includeSandbox ? 'var(--warning)' : 'var(--success)',
                    }}
                  >
                    {includeSandbox ? '🧪 Including Sandbox' : '⚡ Live Hunnys Only'}
                  </button>
                )}
              </div>

              {isLoadingVault ? (
                <div style={{ textAlign: 'center', padding: '36px', color: 'var(--text-muted)', fontSize: '12.5px' }}>
                  ⏳ Diving into McDUCKALYTICS...
                </div>
              ) : filteredObservations.length === 0 ? (
                <div
                  style={{
                    textAlign: 'center',
                    padding: '36px 20px',
                    background: 'var(--bg-input)',
                    borderRadius: 'var(--radius)',
                    border: '1px dashed var(--border)',
                  }}
                >
                  <div style={{ fontSize: '28px', marginBottom: '8px' }}>🪙</div>
                  <div style={{ fontWeight: 800, color: 'var(--text-main)', marginBottom: '6px', fontSize: '14px' }}>
                    {rawObservations.length === 0
                      ? 'McDUCKALYTICS Is Ready for Your First Hunny'
                      : `No ${includeSandbox ? '' : 'Live '}Hunnys Match This Filter`}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', maxWidth: '430px', margin: '0 auto 12px' }}>
                    {!includeSandbox && sandboxCountInScope > 0
                      ? `You have ${sandboxCountInScope} Sandbox fixture Hunny${sandboxCountInScope === 1 ? '' : 's'} archived. McDUCKALYTICS defaults to Live Only so fixture tests never skew real pricing.`
                      : 'Sync your G-Agent POOHTRAX or Scrooge Grotto Sheet to start stacking longitudinal repeat-route data.'}
                  </div>
                  {!includeSandbox && sandboxCountInScope > 0 && (
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => setIncludeSandbox(true)}
                      style={{ borderColor: 'var(--warning)', color: 'var(--warning)', fontWeight: 700, fontSize: '11.5px', padding: '6px 14px' }}
                    >
                      🧪 Include {sandboxCountInScope} Sandbox Hunny{sandboxCountInScope === 1 ? '' : 's'}
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* 4 KPI SUMMARY CARDS */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
                      gap: '10px',
                    }}
                  >
                    <div
                      style={{
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                        padding: '10px 12px',
                      }}
                    >
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                        💎 Lowest Seen ({effectiveCurrency})
                      </div>
                      <div style={{ fontSize: '20px', fontWeight: 900, color: 'var(--success)', marginTop: '2px' }}>
                        ${kpis.lowestSeen?.toFixed(0)}
                      </div>
                      <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                        Across {kpis.sampleCount} Hunny{kpis.sampleCount === 1 ? '' : 's'} ({kpis.totalOffersAnalyzed} offers)
                      </div>
                    </div>

                    <div
                      style={{
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                        padding: '10px 12px',
                      }}
                    >
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                        📊 Market Median
                      </div>
                      <div style={{ fontSize: '20px', fontWeight: 900, color: 'var(--text-main)', marginTop: '2px' }}>
                        ${kpis.medianFare?.toFixed(0)}
                      </div>
                      <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                        {kpis.typicalLowUsd && kpis.typicalHighUsd
                          ? `Google Typical $${Math.round(kpis.typicalLowUsd)}–$${Math.round(kpis.typicalHighUsd)}${
                              kpis.latestPriceLevel ? ` (${kpis.latestPriceLevel})` : ''
                            }`
                          : `${kpis.liveCount} live${kpis.sandboxCount > 0 ? ` • ${kpis.sandboxCount} sandbox` : ''}`}
                      </div>
                    </div>

                    <div
                      style={{
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                        padding: '10px 12px',
                      }}
                    >
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                        🛫 Nonstop Premium
                      </div>
                      <div style={{ fontSize: '20px', fontWeight: 900, color: 'var(--accent)', marginTop: '2px' }}>
                        {kpis.avgNonstopPremium === null
                          ? '—'
                          : kpis.avgNonstopPremium === 0
                          ? '$0'
                          : `+$${Math.round(kpis.avgNonstopPremium)}`}
                      </div>
                      <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                        {kpis.avgNonstopPremium === null
                          ? 'No nonstop offers seen'
                          : kpis.avgNonstopPremium === 0
                          ? 'Nonstop is cheapest!'
                          : 'Avg over cheapest 1+ stop'}
                      </div>
                    </div>

                    {/* 4TH KPI CARD: BRUNOPHESY ACCURACY (WHEN POPULATED) OR REPEAT TRIPS COUNT */}
                    {oracleAccuracy ? (
                      <div
                        style={{
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border)',
                          borderRadius: 'var(--radius)',
                          padding: '10px 12px',
                        }}
                      >
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                          🔮 Brunophesy Accuracy
                        </div>
                        <div style={{ fontSize: '20px', fontWeight: 900, color: 'var(--warning)', marginTop: '2px' }}>
                          ±${oracleAccuracy.mae}
                        </div>
                        <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                          {oracleAccuracy.biasLabel} ({oracleAccuracy.within10PctRate}% ≤10%)
                        </div>
                      </div>
                    ) : (
                      <div
                        style={{
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border)',
                          borderRadius: 'var(--radius)',
                          padding: '10px 12px',
                        }}
                      >
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                          🔁 Tracked Trips
                        </div>
                        <div style={{ fontSize: '20px', fontWeight: 900, color: 'var(--warning)', marginTop: '2px' }}>
                          {repeatTrips.length} POOH{repeatTrips.length === 1 ? '' : 's'}
                        </div>
                        <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                          {repeatTrips.filter((t) => t.status === 'active').length} active •{' '}
                          {repeatTrips.filter((t) => t.status === 'scrooged').length} scrooged
                        </div>
                      </div>
                    )}
                  </div>

                  {/* MODULE 1: CORRIDOR BOOKING CURVE (DEFAULTS TO BY D-DAY FOR REPEAT TRIPS) */}
                  <div
                    style={{
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                      padding: '12px 14px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '8px',
                        marginBottom: '10px',
                      }}
                    >
                      <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-main)' }}>
                        📈 Corridor Booking Curve & Nonstop Spread ({effectiveCurrency})
                      </div>
                      <div
                        style={{
                          display: 'inline-flex',
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border)',
                          borderRadius: 'var(--radius)',
                          padding: '2px',
                          gap: '2px',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setXAxisMode('dday')}
                          style={{
                            border: 'none',
                            borderRadius: 'calc(var(--radius) - 2px)',
                            padding: '3px 8px',
                            fontSize: '10px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: xAxisMode === 'dday' ? 'var(--accent)' : 'transparent',
                            color: xAxisMode === 'dday' ? 'var(--text-inverse)' : 'var(--text-muted)',
                            fontFamily: 'var(--font-main)',
                          }}
                        >
                          By D-Day
                        </button>
                        <button
                          type="button"
                          onClick={() => setXAxisMode('date')}
                          style={{
                            border: 'none',
                            borderRadius: 'calc(var(--radius) - 2px)',
                            padding: '3px 8px',
                            fontSize: '10px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: xAxisMode === 'date' ? 'var(--accent)' : 'transparent',
                            color: xAxisMode === 'date' ? 'var(--text-inverse)' : 'var(--text-muted)',
                            fontFamily: 'var(--font-main)',
                          }}
                        >
                          By Date
                        </button>
                      </div>
                    </div>

                    {trendSeries.length < 2 ? (
                      <div style={{ textAlign: 'center', padding: '18px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
                        1 Hunny recorded (${trendSeries[0]?.minFare.toFixed(2)} on {trendSeries[0]?.fullTimestampLabel}). Add 1 more Hunny to trace a multi-point trendline.
                      </div>
                    ) : (
                      <>
                        {/* Interactive Hover Strip */}
                        <div
                          style={{
                            minHeight: '22px',
                            marginBottom: '6px',
                            fontSize: '11px',
                            color: 'var(--text-muted)',
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: '10px',
                            alignItems: 'center',
                          }}
                        >
                          {hoveredPt ? (
                            <>
                              <strong style={{ color: 'var(--text-main)' }}>
                                {hoveredPt.fullTimestampLabel} (D-{hoveredPt.daysToDeparture})
                              </strong>
                              <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                                Min: ${hoveredPt.minFare.toFixed(0)} ({hoveredPt.carrierCode} {hoveredPt.flightNumber})
                              </span>
                              <span>Med: ${hoveredPt.medianFare.toFixed(0)}</span>
                              {hoveredPt.nonstopMinFare !== null && (
                                <span style={{ color: 'var(--success)', fontWeight: 700 }}>
                                  Nonstop: ${hoveredPt.nonstopMinFare.toFixed(0)}
                                </span>
                              )}
                              <span>{hoveredPt.offerCount} offers</span>
                              {hoveredPt.isThinBucket && hoveredPt.flashDealGapDollars !== null && (
                                <span style={{ color: 'var(--warning)', fontWeight: 800 }}>
                                  🔥 Thin Bucket (+${Math.round(hoveredPt.flashDealGapDollars)} to #2)
                                </span>
                              )}
                            </>
                          ) : (
                            <span>Hover any point to inspect timestamp, carrier, nonstop premium & bucket depth.</span>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'stretch', gap: '8px', height: '165px' }}>
                          {/* Y-Axis */}
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'space-between',
                              fontSize: '10px',
                              color: 'var(--text-muted)',
                              width: '44px',
                              textAlign: 'right',
                              padding: '4px 0',
                            }}
                          >
                            <span>${chartScale.high}</span>
                            <span>${chartScale.mid}</span>
                            <span>${chartScale.low}</span>
                          </div>

                          {/* Plot Box */}
                          <div
                            style={{
                              flex: 1,
                              position: 'relative',
                              background: 'var(--bg-surface)',
                              border: '1px solid var(--border)',
                              borderRadius: 'var(--radius)',
                              overflow: 'visible',
                            }}
                          >
                            {matchingTarget !== undefined && (
                              <div
                                style={{
                                  position: 'absolute',
                                  top: `${toY(matchingTarget)}%`,
                                  left: 0,
                                  right: 0,
                                  borderTop: '1.5px dashed var(--warning)',
                                  pointerEvents: 'none',
                                }}
                              >
                                <span
                                  style={{
                                    position: 'absolute',
                                    right: '4px',
                                    top: '-10px',
                                    background: 'var(--warning)',
                                    color: '#18181b',
                                    fontSize: '9px',
                                    fontWeight: 900,
                                    padding: '1px 5px',
                                    borderRadius: '8px',
                                  }}
                                >
                                  🎯 ${matchingTarget}
                                </span>
                              </div>
                            )}

                            <svg
                              width="100%"
                              height="100%"
                              viewBox="0 0 100 100"
                              preserveAspectRatio="none"
                              style={{ display: 'block' }}
                            >
                              <path
                                d={medPath}
                                stroke="var(--text-muted)"
                                strokeWidth="1.4"
                                strokeDasharray="4 3"
                                strokeOpacity="0.65"
                                fill="none"
                                vectorEffect="non-scaling-stroke"
                              />
                              {nsPath && (
                                <path
                                  d={nsPath}
                                  stroke="var(--success)"
                                  strokeWidth="1.75"
                                  fill="none"
                                  vectorEffect="non-scaling-stroke"
                                />
                              )}
                              <path
                                d={minPath}
                                stroke="var(--accent)"
                                strokeWidth="2.2"
                                fill="none"
                                vectorEffect="non-scaling-stroke"
                              />
                            </svg>

                            {trendSeries.map((pt, idx) => (
                              <div
                                key={pt.id}
                                onMouseEnter={() => setHoveredPtIdx(idx)}
                                onMouseLeave={() => setHoveredPtIdx(null)}
                                style={{
                                  position: 'absolute',
                                  left: `${pt.xPct}%`,
                                  top: `${toY(pt.minFare)}%`,
                                  width: hoveredPtIdx === idx ? '11px' : '8px',
                                  height: hoveredPtIdx === idx ? '11px' : '8px',
                                  borderRadius: '50%',
                                  background: pt.isThinBucket ? 'var(--warning)' : 'var(--accent)',
                                  border: '2px solid var(--bg-surface)',
                                  transform: 'translate(-50%, -50%)',
                                  cursor: 'pointer',
                                  zIndex: hoveredPtIdx === idx ? 5 : 2,
                                }}
                              />
                            ))}
                          </div>
                        </div>

                        {/* X-Axis Labels + Legend */}
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginTop: '6px',
                            paddingLeft: '52px',
                            fontSize: '10px',
                            color: 'var(--text-muted)',
                            flexWrap: 'wrap',
                            gap: '8px',
                          }}
                        >
                          <span>
                            {xAxisMode === 'date'
                              ? trendSeries[0]?.shortDateLabel
                              : `D-${trendSeries[0]?.daysToDeparture}`}
                          </span>
                          <div style={{ display: 'flex', gap: '10px' }}>
                            <span>
                              <strong style={{ color: 'var(--accent)' }}>━━</strong> Min
                            </span>
                            <span>
                              <strong style={{ color: 'var(--text-muted)' }}>╌╌</strong> Median
                            </span>
                            <span>
                              <strong style={{ color: 'var(--success)' }}>━━</strong> Nonstop
                            </span>
                          </div>
                          <span>
                            {xAxisMode === 'date'
                              ? trendSeries[trendSeries.length - 1]?.shortDateLabel
                              : `D-${trendSeries[trendSeries.length - 1]?.daysToDeparture}`}
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  {/* 2-COLUMN DEEP DIVE: MODULE 2 (REPEAT TRIPS BREAKDOWN) & MODULE 3 (CARRIER LEADERBOARD) */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
                      gap: '12px',
                    }}
                  >
                    {/* MODULE 2: REPEAT TRIPS (POOH-BY-POOH) COMPARISON */}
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
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                        <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-main)' }}>
                          🔁 Repeat Trips Breakdown
                        </div>
                        <span
                          className="passport-meta-pill"
                          style={{ fontSize: '10px', padding: '2px 7px' }}
                        >
                          {repeatTrips.length} Trip{repeatTrips.length === 1 ? '' : 's'}
                        </span>
                      </div>

                      {repeatTrips.length === 0 ? (
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', padding: '14px 0' }}>
                          No trips recorded in this corridor slice yet.
                        </div>
                      ) : (
                        <>
                          <div className="table-responsive">
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', textAlign: 'left' }}>
                              <thead>
                                <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '10px' }}>
                                  <th style={{ padding: '4px 6px' }}>POOH / TRIP</th>
                                  <th style={{ padding: '4px 6px' }}>HUNNYS</th>
                                  <th style={{ padding: '4px 6px' }}>LOW / MED</th>
                                  <th style={{ padding: '4px 6px' }}>BEST</th>
                                </tr>
                              </thead>
                              <tbody>
                                {(() => {
                                  const allTimeLowest = Math.min(...repeatTrips.map((t) => t.lowestFare));
                                  return repeatTrips.map((trip, idx) => {
                                    const isBestEver = repeatTrips.length > 1 && trip.lowestFare === allTimeLowest;
                                    return (
                                      <tr
                                        key={trip.key}
                                        style={{
                                          borderBottom:
                                            idx < repeatTrips.length - 1 ? '1px solid var(--border)' : 'none',
                                        }}
                                      >
                                        <td style={{ padding: '6px' }}>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                            {trip.poohtraxId && (
                                              <span
                                                style={{
                                                  fontSize: '9.5px',
                                                  fontWeight: 800,
                                                  padding: '1px 5px',
                                                  borderRadius: '4px',
                                                  background:
                                                    trip.status === 'scrooged'
                                                      ? 'rgba(245, 158, 11, 0.16)'
                                                      : 'rgba(16, 185, 129, 0.14)',
                                                  color:
                                                    trip.status === 'scrooged'
                                                      ? 'var(--warning)'
                                                      : 'var(--success)',
                                                  whiteSpace: 'nowrap',
                                                }}
                                              >
                                                {trip.status === 'scrooged' ? '🪙' : '🐻'} {trip.poohtraxId}
                                              </span>
                                            )}
                                            <span
                                              style={{
                                                fontWeight: 700,
                                                color: 'var(--text-main)',
                                                maxWidth: '140px',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                whiteSpace: 'nowrap',
                                              }}
                                              title={trip.tripName}
                                            >
                                              {trip.tripName}
                                            </span>
                                          </div>
                                          <div style={{ fontSize: '9.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                            📅 {trip.travelWindow} • {trip.status === 'scrooged' ? 'Scrooged' : 'Active'}
                                          </div>
                                        </td>
                                        <td style={{ padding: '6px', fontWeight: 700, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                                          {trip.pullCount}
                                        </td>
                                        <td style={{ padding: '6px', whiteSpace: 'nowrap' }}>
                                          <strong style={{ color: 'var(--success)' }}>
                                            {isBestEver ? '💎 ' : ''}${Math.round(trip.lowestFare)}
                                          </strong>
                                          <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>
                                            {' '}
                                            / ${Math.round(trip.medianFare)}
                                          </span>
                                        </td>
                                        <td style={{ padding: '6px', whiteSpace: 'nowrap', fontWeight: 700, color: 'var(--text-main)' }}>
                                          {trip.bestCarrier}
                                        </td>
                                      </tr>
                                    );
                                  });
                                })()}
                              </tbody>
                            </table>
                          </div>
                          {repeatTrips.length === 1 && (
                            <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                              1 trip tracked on this corridor so far—future repeat flights on this route stack here automatically!
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    {/* MODULE 3: CARRIER DOMINANCE LEADERBOARD */}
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
                      <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-main)' }}>
                        🏆 Carrier Dominance Leaderboard
                      </div>

                      {carrierLeaders.length === 0 ? (
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', padding: '14px 0' }}>
                          No carrier standings yet.
                        </div>
                      ) : (
                        <div className="table-responsive">
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', textAlign: 'left' }}>
                            <thead>
                              <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '10px' }}>
                                <th style={{ padding: '4px 6px' }}>CARRIER</th>
                                <th style={{ padding: '4px 6px' }}>#1 WIN %</th>
                                <th style={{ padding: '4px 6px' }}>AVG LOW</th>
                                <th style={{ padding: '4px 6px' }}>NONSTOP</th>
                              </tr>
                            </thead>
                            <tbody>
                              {carrierLeaders.slice(0, 6).map((c, idx) => (
                                <tr
                                  key={c.carrierCode}
                                  style={{
                                    borderBottom:
                                      idx < Math.min(5, carrierLeaders.length - 1)
                                        ? '1px solid var(--border)'
                                        : 'none',
                                  }}
                                >
                                  <td style={{ padding: '6px' }}>
                                    <div style={{ fontWeight: 800, color: 'var(--text-main)' }}>
                                      {idx === 0 ? '🥇 ' : idx === 1 ? '🥈 ' : idx === 2 ? '🥉 ' : ''}
                                      {c.carrierCode}
                                    </div>
                                    <div style={{ fontSize: '9.5px', color: 'var(--text-muted)', maxWidth: '125px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {c.operatingCarrier}
                                    </div>
                                  </td>
                                  <td style={{ padding: '6px', minWidth: '80px' }}>
                                    <div style={{ fontWeight: 800, color: c.winPct > 0 ? 'var(--accent)' : 'var(--text-muted)' }}>
                                      {c.winPct}% ({c.winCount})
                                    </div>
                                    <div style={{ height: '4px', background: 'var(--bg-surface)', borderRadius: '2px', overflow: 'hidden', marginTop: '2px' }}>
                                      <div style={{ height: '100%', width: `${Math.max(4, c.winPct)}%`, background: 'var(--accent)' }} />
                                    </div>
                                  </td>
                                  <td style={{ padding: '6px', fontWeight: 700, color: 'var(--text-main)' }}>
                                    ${c.avgLowestFare.toFixed(0)}
                                    <div style={{ fontSize: '9.5px', color: 'var(--success)', fontWeight: 600 }}>
                                      Min ${c.minFareSeen.toFixed(0)}
                                    </div>
                                  </td>
                                  <td style={{ padding: '6px', color: c.nonstopRatePct >= 50 ? 'var(--success)' : 'var(--text-muted)', fontWeight: 700 }}>
                                    {c.nonstopRatePct}%
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* RAW ARCHIVE LEDGER TABLE (24h Military Timestamps + Cabin Vibe + Auto-Hidden Empty Columns) */}
                  {(() => {
                    const hasPredictedBaselines = ledgerDesc.some(
                      (o) => typeof o.enginePredictedFare === 'number' && o.enginePredictedFare > 0
                    );
                    return (
                      <div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginBottom: '6px',
                            fontSize: '11px',
                            color: 'var(--text-muted)',
                          }}
                        >
                          <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>
                            📜 Archived Hunny Ledger ({ledgerDesc.length} deduplicated)
                          </span>
                          <span>
                            Collection: <code>faretasmic / scrooge_grotto</code>
                          </span>
                        </div>

                        <div className="table-responsive" style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', textAlign: 'left' }}>
                            <thead>
                              <tr style={{ background: 'var(--bg-input)', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                                <th style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>TIMESTAMP</th>
                                <th style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>ROUTE / DEP</th>
                                <th style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>FLIGHT</th>
                                <th style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>CABIN</th>
                                <th style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>MIN / MED</th>
                                {hasPredictedBaselines && (
                                  <>
                                    <th style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>PREDICTED</th>
                                    <th style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>DELTA (Δ)</th>
                                  </>
                                )}
                                <th style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>SOURCE</th>
                              </tr>
                            </thead>
                            <tbody>
                              {ledgerDesc.slice(0, 50).map((obs, idx) => {
                                const isUnder = obs.predictionDelta < 0;
                                const prov = obs.provider || 'ignav';
                                return (
                                  <tr
                                    key={obs.id || idx}
                                    style={{
                                      borderBottom: idx < Math.min(49, ledgerDesc.length - 1) ? '1px solid var(--border)' : 'none',
                                      background: idx % 2 === 0 ? 'transparent' : 'var(--bg-hover)',
                                    }}
                                  >
                                    <td style={{ padding: '6px 8px', whiteSpace: 'nowrap', color: 'var(--text-muted)', fontWeight: 600 }}>
                                      {formatMilitaryTimestamp(obs.observedAt || obs.createdAt).label}
                                    </td>
                                    <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                        <strong>
                                          {obs.origin} ➔ {obs.dest}
                                        </strong>
                                        {obs.poohtraxId && (
                                          <span
                                            style={{
                                              fontSize: '9px',
                                              fontWeight: 800,
                                              fontFamily: 'monospace',
                                              padding: '1px 4px',
                                              borderRadius: '4px',
                                              background: 'rgba(16, 185, 129, 0.14)',
                                              color: 'var(--success)',
                                            }}
                                          >
                                            {obs.poohtraxId}
                                          </span>
                                        )}
                                      </div>
                                      <div style={{ fontSize: '9.5px', color: 'var(--text-muted)' }}>
                                        {obs.depDate} (D-{obs.daysToDeparture})
                                      </div>
                                    </td>
                                    <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>
                                      <strong>
                                        {obs.carrierCode} {obs.flightNumber}
                                      </strong>
                                      <div style={{ fontSize: '9.5px', color: 'var(--text-muted)' }}>
                                        {obs.marketStats?.offerCount || obs.topOffers?.length || 1} offers
                                      </div>
                                    </td>
                                    <td style={{ padding: '6px 8px', whiteSpace: 'nowrap', fontWeight: 600 }}>
                                      {formatCabinDisplay(obs.cabin)}
                                    </td>
                                    <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>
                                      <strong style={{ color: 'var(--text-main)' }}>
                                        ${obs.observedLowestFare.toFixed(0)}
                                      </strong>
                                      {obs.marketStats?.medianFare ? (
                                        <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>
                                          {' '}
                                          / ${Math.round(obs.marketStats.medianFare)}
                                        </span>
                                      ) : null}
                                    </td>
                                    {hasPredictedBaselines && (
                                      <>
                                        <td style={{ padding: '6px 8px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                                          {obs.enginePredictedFare ? `$${obs.enginePredictedFare.toFixed(0)}` : '—'}
                                        </td>
                                        <td
                                          style={{
                                            padding: '6px 8px',
                                            fontWeight: 'bold',
                                            color: isUnder ? 'var(--success)' : 'var(--warning)',
                                            whiteSpace: 'nowrap',
                                          }}
                                        >
                                          {obs.enginePredictedFare && obs.predictionDelta !== undefined
                                            ? `${obs.predictionDelta > 0 ? '+' : ''}$${obs.predictionDelta.toFixed(0)}`
                                            : '—'}
                                        </td>
                                      </>
                                    )}
                                    <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>
                                      {obs.mode === 'live' && prov === 'g_agent' ? (
                                        <span
                                          className="g-agent-source-pill"
                                          style={{ fontSize: '9.5px', padding: '2px 6px', borderRadius: '6px' }}
                                        >
                                          🤖 G-Agent
                                        </span>
                                      ) : (
                                        <span
                                          style={{
                                            fontSize: '9.5px',
                                            padding: '2px 6px',
                                            borderRadius: '6px',
                                            fontWeight: 'bold',
                                            background:
                                              obs.mode !== 'live'
                                                ? 'var(--bg-badge)'
                                                : prov === 'serpapi' || prov === 'scrappa'
                                                  ? 'var(--accent)'
                                                  : 'var(--warning)',
                                            color:
                                              obs.mode !== 'live'
                                                ? 'var(--text-badge)'
                                                : prov === 'ignav'
                                                  ? '#18181b'
                                                  : '#ffffff',
                                          }}
                                        >
                                          {obs.mode !== 'live'
                                            ? `🧪 ${prov.toUpperCase()}`
                                            : prov === 'serpapi'
                                              ? '🔎 SERPAPI'
                                              : prov === 'scrappa'
                                                ? '🕷️ SCRAPPA'
                                                : '⚡ IGNAV'}
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })()}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
