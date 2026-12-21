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
  computeBucketDepth,
  computeCarrierLeaderboard,
  computeOracleAccuracy,
} from '../../engine/vaultAnalytics';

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

interface ParsedHistoryItem {
  id: string;
  dateStr: string;
  carrier: string;
  eventType: string;
  changeStr: string;
  notes: string;
}

const CABIN_LABELS: Record<CabinClass, string> = {
  economy: 'Economy',
  premium: 'Premium',
  business: 'Business',
  first: 'First',
};

function formatDuration(mins: number): string {
  if (!mins || mins <= 0) return '—';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export const FlightHistoryModal: React.FC<FlightHistoryModalProps> = ({
  isOpen,
  route,
  activeCabin = 'economy',
  initialTab = 'audit',
  vaultObservations,
  onRefreshVault,
  onOpenArchiveReconcile,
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
  const [xAxisMode, setXAxisMode] = useState<'date' | 'dday'>('date');
  const [hoveredPtIdx, setHoveredPtIdx] = useState<number | null>(null);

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

  const kpis = useMemo(
    () => computeVaultSummaryKpis(filteredObservations, effectiveCurrency),
    [filteredObservations, effectiveCurrency]
  );
  const trendSeries = useMemo(
    () => computeTrendSeries(filteredObservations, xAxisMode),
    [filteredObservations, xAxisMode]
  );
  const bucketDepth = useMemo(
    () => computeBucketDepth(filteredObservations),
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

  const handleRefresh = async () => {
    setIsLoadingVault(true);
    try {
      if (onRefreshVault) {
        await onRefreshVault();
      } else {
        const obs = await getCloudMarketObservations(500);
        setFallbackObservations(obs);
      }
    } finally {
      setIsLoadingVault(false);
    }
  };

  if (!isOpen) return null;

  // Parse history log entries into structured audit events (Tab 1)
  const parsedItems: ParsedHistoryItem[] = [];
  if (route && route.historyLog && route.historyLog.length > 0) {
    route.historyLog.forEach((entry, idx) => {
      const carrier = route.airlines && route.airlines[0] ? route.airlines[0] : 'All Carriers';
      let eventType = 'Surveillance Check';
      let changeStr = `${route.origin} ➔ ${route.dest}`;
      let notes = entry;
      const dateStr = new Date(Date.now() - idx * 86400000).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });

      if (entry.toLowerCase().includes('flight #') || entry.includes('➔')) {
        eventType = 'Flight # Renumbered';
        changeStr = entry;
        notes = 'Carrier updated operating flight number or equipment schedule';
      } else if (entry.toLowerCase().includes('codeshare')) {
        eventType = 'Codeshare Update';
        changeStr = entry;
        notes = 'Partner alliance codeshare attached or modified';
      } else if (entry.toLowerCase().includes('reroute') || entry.toLowerCase().includes('divert')) {
        eventType = 'Reroute Event';
        changeStr = entry;
        notes = 'Schedule or route adjustment detected';
      } else if (
        entry.toLowerCase().includes('live pull') ||
        entry.toLowerCase().includes('fixture pull') ||
        entry.toLowerCase().includes('spot')
      ) {
        eventType = '📌 Market Spot Recorded';
        changeStr = entry;
        notes = 'Verified ground truth fare recorded to system ledger';
      }

      parsedItems.push({
        id: `audit_${idx}`,
        dateStr,
        carrier,
        eventType,
        changeStr,
        notes,
      });
    });
  }

  const ledgerDesc = [...filteredObservations].reverse();
  const hoveredPt = hoveredPtIdx !== null ? trendSeries[hoveredPtIdx] : null;

  return (
    <div className="modal-overlay active" id="modal-flight-history" onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: '920px', width: '95vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '18px' }}>{activeTab === 'vault' ? '🪙' : '📋'}</span>
            <span style={{ fontWeight: 'bold', fontSize: '14px', letterSpacing: '0.3px' }}>
              {activeTab === 'vault'
                ? 'SCROOGE GROTTO • ANALYTICS VAULT'
                : 'FLIGHT # & CODESHARE AUDIT LOG'}
            </span>
          </div>

          <button
            className="secondary-btn"
            style={{
              width: '32px',
              height: '32px',
              padding: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            onClick={onClose}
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
                style={{ padding: '6px 12px', fontSize: '11.5px', fontWeight: 'bold' }}
              >
                📋 Itinerary Logs ({parsedItems.length})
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
                <span>🪙 Scrooge Grotto Analytics</span>
                <span
                  style={{
                    background: activeTab === 'vault' ? 'rgba(0,0,0,0.25)' : 'var(--accent)',
                    color: '#ffffff',
                    padding: '1px 6px',
                    borderRadius: '10px',
                    fontSize: '9.5px',
                  }}
                >
                  {rawObservations.length}
                </span>
              </button>
            </div>

            {activeTab === 'vault' && (
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                {onOpenArchiveReconcile && (
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      onClose();
                      onOpenArchiveReconcile();
                    }}
                    style={{ fontSize: '11px', padding: '5px 10px', fontWeight: 700 }}
                    title="Run additive archive audit against Scrooge Grotto Google Sheet"
                  >
                    🔍 Reconcile Sheet
                  </button>
                )}
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={handleRefresh}
                  disabled={isLoadingVault}
                  style={{ fontSize: '11px', padding: '5px 10px' }}
                  title="Re-sync Scrooge Grotto from Firestore"
                >
                  {isLoadingVault ? '⏳ Syncing...' : '🔄 Sync Vault'}
                </button>
                {rawObservations.length > 0 && (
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
                )}
              </div>
            )}
          </div>

          {/* ================================================================ */}
          {/* TAB 1: ITINERARY HISTORY LOG                                     */}
          {/* ================================================================ */}
          {activeTab === 'audit' && (
            <div>
              {route && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: 'var(--bg-input)',
                    padding: '10px 14px',
                    borderRadius: 'var(--radius)',
                    border: '1px solid var(--border)',
                    marginBottom: '12px',
                    fontSize: '12px',
                    flexWrap: 'wrap',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontWeight: 'bold', color: 'var(--text-main)', fontSize: '13px' }}>
                      {route.tag || 'Itinerary'}
                    </span>
                    <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
                      ({route.origin} ➔ {route.dest})
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '10px', color: 'var(--text-muted)' }}>
                    <span>🛫 Dep: {route.depDate || 'TBD'}</span>
                    <span>👤 {route.pax} PAX</span>
                  </div>
                </div>
              )}

              {parsedItems.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)', fontSize: '12px' }}>
                  No flight number changes or surveillance events recorded yet.
                </div>
              ) : (
                <div className="table-responsive" style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: 'var(--bg-input)', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '11px' }}>
                        <th style={{ padding: '8px' }}>DATE</th>
                        <th style={{ padding: '8px' }}>CARRIER</th>
                        <th style={{ padding: '8px' }}>EVENT TYPE</th>
                        <th style={{ padding: '8px' }}>CHANGE DETAILS</th>
                        <th style={{ padding: '8px' }}>LOG NOTES</th>
                      </tr>
                    </thead>
                    <tbody>
                      {parsedItems.map((item, index) => (
                        <tr
                          key={item.id}
                          style={{
                            borderBottom: index < parsedItems.length - 1 ? '1px solid var(--border)' : 'none',
                            background: index % 2 === 0 ? 'transparent' : 'var(--bg-hover)',
                          }}
                        >
                          <td style={{ padding: '8px', whiteSpace: 'nowrap', fontWeight: 'bold' }}>{item.dateStr}</td>
                          <td style={{ padding: '8px', whiteSpace: 'nowrap' }}>
                            <span
                              style={{
                                background: 'var(--bg-badge)',
                                color: 'var(--text-badge)',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                fontWeight: 'bold',
                                fontSize: '10px',
                              }}
                            >
                              {item.carrier}
                            </span>
                          </td>
                          <td style={{ padding: '8px', whiteSpace: 'nowrap', color: 'var(--accent)', fontWeight: 600 }}>{item.eventType}</td>
                          <td style={{ padding: '8px', fontWeight: 'bold', color: 'var(--text-main)' }}>{item.changeStr}</td>
                          <td style={{ padding: '8px', color: 'var(--text-muted)', fontSize: '11px' }}>{item.notes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 2: OPTION A — SCROOGE GROTTO 4-MODULE ANALYTICS VAULT        */}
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
                  {/* Corridor Selector (supports Active, All, and Archived/Untracked past trips!) */}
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
                          {c.label} ({c.liveCount} live / {c.totalCount} total)
                        </option>
                      );
                    })}
                  </select>

                  {/* Cabin Selector */}
                  <select
                    id="select-vault-cabin"
                    value={cabinFilter}
                    onChange={(e) => setCabinFilter(e.target.value as CabinClass | 'all')}
                    className="form-control"
                    style={{ width: 'auto', minWidth: '120px', height: '30px', fontSize: '11.5px', padding: '0 8px' }}
                  >
                    <option value="all">💺 All Cabins</option>
                    {(Object.keys(CABIN_LABELS) as CabinClass[]).map((c) => (
                      <option key={c} value={c}>
                        {CABIN_LABELS[c]}
                      </option>
                    ))}
                  </select>

                  {/* v6 Provider Filter */}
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

                  {/* Proposal 2: Currency Selector (Shown whenever mixed USD & CAD exist so averages never blend!) */}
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
                      title="Proposal #2: USD and CAD are strictly separated so averages are never blended"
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

                {/* Live Only / Include Sandbox Toggle */}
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
                  {includeSandbox ? '🧪 Including Sandbox' : '⚡ Live Pulls Only'}
                </button>
              </div>

              {isLoadingVault ? (
                <div style={{ textAlign: 'center', padding: '36px', color: 'var(--text-muted)', fontSize: '12.5px' }}>
                  ⏳ Hydrating Scrooge Grotto analytics...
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
                      ? 'Scrooge Grotto Is Ready for Your First Pull'
                      : `No ${includeSandbox ? '' : 'Live '}Pulls Match This Filter`}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)', maxWidth: '430px', margin: '0 auto 12px' }}>
                    {!includeSandbox && sandboxCountInScope > 0
                      ? `You have ${sandboxCountInScope} Sandbox fixture pull${sandboxCountInScope === 1 ? '' : 's'} archived. Analytics default to Live Only so fixture tests never skew real pricing.`
                      : 'Click "⚡ Pull Live Fare" on any tracked trip to archive full-market Top-5 offers into Scrooge Grotto.'}
                  </div>
                  {!includeSandbox && sandboxCountInScope > 0 && (
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => setIncludeSandbox(true)}
                      style={{ borderColor: 'var(--warning)', color: 'var(--warning)', fontWeight: 700, fontSize: '11.5px', padding: '6px 14px' }}
                    >
                      🧪 Include {sandboxCountInScope} Sandbox Pull{sandboxCountInScope === 1 ? '' : 's'}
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
                        Across {kpis.sampleCount} pull{kpis.sampleCount === 1 ? '' : 's'} ({kpis.totalOffersAnalyzed} offers)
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

                    {/* MODULE 4: BRUNOPHESY ACCURACY SCORECARD */}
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
                        {oracleAccuracy ? `±$${oracleAccuracy.mae}` : '—'}
                      </div>
                      <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                        {oracleAccuracy
                          ? `${oracleAccuracy.biasLabel} (${oracleAccuracy.within10PctRate}% ≤10%)`
                          : 'Needs predicted baseline'}
                      </div>
                    </div>
                  </div>

                  {/* MODULE 1: OBSERVED TRENDLINE + NONSTOP PREMIUM */}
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
                        📈 Observed Price Trendline & Nonstop Spread ({effectiveCurrency})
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
                      </div>
                    </div>

                    {trendSeries.length < 2 ? (
                      <div style={{ textAlign: 'center', padding: '18px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
                        1 pull recorded (${trendSeries[0]?.minFare.toFixed(2)} on {trendSeries[0]?.fullTimestampLabel}). Add 1 more pull to trace a multi-point trendline.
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

                  {/* 2-COLUMN DEEP DIVE: MODULE 2 (BUCKET DEPTH) & MODULE 3 (CARRIER LEADERBOARD) */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
                      gap: '12px',
                    }}
                  >
                    {/* MODULE 2: FARE BUCKET DEPTH ("LAST-SEAT FLASH DEAL" DETECTOR) */}
                    <div
                      style={{
                        background: 'var(--bg-input)',
                        border: bucketDepth?.isThinBucket
                          ? '1px solid var(--warning)'
                          : '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                        padding: '12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                        <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-main)' }}>
                          🪣 Fare Bucket Depth (Latest Top 5)
                        </div>
                        {bucketDepth?.isThinBucket && (
                          <span
                            style={{
                              background: 'var(--warning)',
                              color: '#18181b',
                              padding: '2px 7px',
                              borderRadius: '10px',
                              fontSize: '9.5px',
                              fontWeight: 900,
                            }}
                          >
                            🔥 LAST-SEAT FLASH DEAL
                          </span>
                        )}
                      </div>

                      {bucketDepth && bucketDepth.topOffers.length > 0 ? (
                        <>
                          {bucketDepth.gapDollars !== null && (
                            <div
                              style={{
                                fontSize: '11px',
                                padding: '6px 8px',
                                borderRadius: 'var(--radius)',
                                background: bucketDepth.isThinBucket
                                  ? 'rgba(245, 158, 11, 0.14)'
                                  : 'var(--bg-surface)',
                                border: '1px solid var(--border)',
                                color: bucketDepth.isThinBucket ? 'var(--warning)' : 'var(--text-muted)',
                              }}
                            >
                              {bucketDepth.isThinBucket
                                ? `⚡ #1 undercuts #2 by $${bucketDepth.gapDollars.toFixed(0)} (${bucketDepth.gapPct}%) — thin fare bucket, likely 1-2 seats left!`
                                : `Healthy inventory depth: #2 sits only +$${bucketDepth.gapDollars.toFixed(0)} (+${bucketDepth.gapPct}%) above #1.`}
                            </div>
                          )}

                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {bucketDepth.topOffers.map((offer, i) => {
                              const bestAmt = bucketDepth.topOffers[0].amount || 1;
                              const maxAmt =
                                bucketDepth.topOffers[bucketDepth.topOffers.length - 1].amount || bestAmt;
                              const span = Math.max(1, maxAmt - bestAmt);
                              const barPct =
                                i === 0 ? 45 : Math.min(100, 45 + ((offer.amount - bestAmt) / span) * 55);
                              const delta = Math.round(offer.amount - bestAmt);

                              return (
                                <div
                                  key={`${offer.ignavId}_${i}`}
                                  style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '3px',
                                    fontSize: '11px',
                                  }}
                                >
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span style={{ color: 'var(--text-main)', fontWeight: i === 0 ? 800 : 600 }}>
                                      #{i + 1} {offer.carrierCode} {offer.flightNumber} •{' '}
                                      <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                                        {offer.stops === 0 ? 'Nonstop' : `${offer.stops} stop`} • {formatDuration(offer.durationMinutes)}
                                      </span>
                                    </span>
                                    <span style={{ fontWeight: 800, color: i === 0 ? 'var(--success)' : 'var(--text-main)' }}>
                                      ${offer.amount.toFixed(0)}{' '}
                                      {i > 0 && (
                                        <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600 }}>
                                          (+${delta})
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                  <div
                                    style={{
                                      height: '5px',
                                      width: '100%',
                                      background: 'var(--bg-surface)',
                                      borderRadius: '3px',
                                      overflow: 'hidden',
                                    }}
                                  >
                                    <div
                                      style={{
                                        height: '100%',
                                        width: `${barPct}%`,
                                        background: i === 0 ? 'var(--success)' : 'var(--accent)',
                                        opacity: i === 0 ? 1 : 0.65,
                                      }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </>
                      ) : (
                        <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', padding: '14px 0' }}>
                          No multi-offer Top-5 depth recorded in this slice yet.
                        </div>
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

                  {/* RAW ARCHIVE LEDGER TABLE */}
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
                        📜 Archived Pull Ledger ({ledgerDesc.length} deduplicated)
                      </span>
                      <span>
                        Collection: <code>faretasmic / scrooge_grotto</code>
                      </span>
                    </div>

                    <div className="table-responsive" style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', textAlign: 'left' }}>
                        <thead>
                          <tr style={{ background: 'var(--bg-input)', borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                            <th style={{ padding: '6px 8px' }}>TIMESTAMP</th>
                            <th style={{ padding: '6px 8px' }}>ROUTE / DEP</th>
                            <th style={{ padding: '6px 8px' }}>FLIGHT</th>
                            <th style={{ padding: '6px 8px' }}>CABIN</th>
                            <th style={{ padding: '6px 8px' }}>MIN / MED</th>
                            <th style={{ padding: '6px 8px' }}>PREDICTED</th>
                            <th style={{ padding: '6px 8px' }}>DELTA (Δ)</th>
                            <th style={{ padding: '6px 8px' }}>MODE</th>
                          </tr>
                        </thead>
                        <tbody>
                          {ledgerDesc.slice(0, 50).map((obs, idx) => {
                            const isUnder = obs.predictionDelta < 0;
                            return (
                              <tr
                                key={obs.id || idx}
                                style={{
                                  borderBottom: idx < Math.min(49, ledgerDesc.length - 1) ? '1px solid var(--border)' : 'none',
                                  background: idx % 2 === 0 ? 'transparent' : 'var(--bg-hover)',
                                }}
                              >
                                <td style={{ padding: '6px 8px', whiteSpace: 'nowrap', color: 'var(--text-muted)' }}>
                                  {new Date(obs.observedAt || obs.createdAt).toLocaleDateString('en-US', {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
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
                                <td style={{ padding: '6px 8px', textTransform: 'capitalize' }}>{obs.cabin}</td>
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
                                <td style={{ padding: '6px 8px', color: 'var(--text-muted)' }}>
                                  ${obs.enginePredictedFare ? obs.enginePredictedFare.toFixed(0) : '—'}
                                </td>
                                <td
                                  style={{
                                    padding: '6px 8px',
                                    fontWeight: 'bold',
                                    color: isUnder ? 'var(--success)' : 'var(--warning)',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {obs.predictionDelta !== undefined
                                    ? `${obs.predictionDelta > 0 ? '+' : ''}$${obs.predictionDelta.toFixed(0)}`
                                    : '—'}
                                </td>
                                <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>
                                  {(() => {
                                    const prov = obs.provider || 'ignav';
                                    const badgeLabel =
                                      obs.mode !== 'live'
                                        ? `🧪 ${prov.toUpperCase()}`
                                        : prov === 'g_agent'
                                          ? '🤖 G-AGENT'
                                          : prov === 'serpapi'
                                            ? '🔎 SERPAPI'
                                            : prov === 'scrappa'
                                              ? '🕷️ SCRAPPA'
                                              : '⚡ IGNAV';
                                    const badgeBg =
                                      obs.mode !== 'live'
                                        ? 'var(--bg-badge)'
                                        : prov === 'g_agent'
                                          ? 'var(--success)'
                                          : prov === 'serpapi' || prov === 'scrappa'
                                            ? 'var(--accent)'
                                            : 'var(--warning)';
                                    const badgeColor =
                                      obs.mode !== 'live'
                                        ? 'var(--text-badge)'
                                        : prov === 'ignav'
                                          ? '#18181b'
                                          : '#ffffff';
                                    return (
                                      <span
                                        style={{
                                          fontSize: '9px',
                                          padding: '2px 6px',
                                          borderRadius: '8px',
                                          fontWeight: 'bold',
                                          background: badgeBg,
                                          color: badgeColor,
                                        }}
                                      >
                                        {badgeLabel}
                                      </span>
                                    );
                                  })()}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
