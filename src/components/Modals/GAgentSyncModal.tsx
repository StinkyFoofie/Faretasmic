import React, { useState, useEffect, useRef } from 'react';
import { Route } from '../../types';
import { MarketObservation } from '../../services/marketVault';
import {
  ArchiveReconcilePlan,
  buildArchiveReconcilePlan,
  buildPoohtraxSyncPlan,
  formatRouteForGAgentCopy,
  GAgentSyncPlan,
} from '../../engine/gAgentSync';
import { WORKSPACE_ID } from '../../lib/firebase';

export interface GAgentCommitPayload {
  plan: GAgentSyncPlan;
  selectedNewAgentRouteIds: string[];
  customNamesByAgentRouteId: Record<string, string>;
  selectedAutoLinkRouteIds: string[];
  selectedTripNameUpdateRouteIds: string[];
  selectedRetireRouteIds: string[];
}

interface GAgentSyncModalProps {
  isOpen: boolean;
  initialTab?: 'poohtrax' | 'archive';
  poohtraxSheetId: string;
  grottoSheetId: string;
  routes: Route[];
  vaultObservations: MarketObservation[];
  lastGAgentSyncAt?: string | null;
  lastArchiveAuditAt?: string | null;
  onClose: () => void;
  onOpenSettings: () => void;
  onCommitPoohtraxSync: (payload: GAgentCommitPayload) => Promise<void>;
  onCommitArchiveReconcile: (plan: ArchiveReconcilePlan) => Promise<void>;
  onCopySuccess: (message: string) => void;
}

export const GAgentSyncModal: React.FC<GAgentSyncModalProps> = ({
  isOpen,
  initialTab = 'poohtrax',
  poohtraxSheetId,
  grottoSheetId,
  routes,
  vaultObservations,
  lastGAgentSyncAt,
  lastArchiveAuditAt,
  onClose,
  onOpenSettings,
  onCommitPoohtraxSync,
  onCommitArchiveReconcile,
  onCopySuccess,
}) => {
  const [activeTab, setActiveTab] = useState<'poohtrax' | 'archive'>(initialTab);
  const [isLoading, setIsLoading] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fetchMeta, setFetchMeta] = useState<{
    latencyMs: number;
    fetchedAt: string;
    sourceKind: string;
    rowCount: number;
  } | null>(null);

  const [poohtraxPlan, setPoohtraxPlan] = useState<GAgentSyncPlan | null>(null);
  const [archivePlan, setArchivePlan] = useState<ArchiveReconcilePlan | null>(null);

  // User selections for Preview-Before-Commit
  const [selectedNewIds, setSelectedNewIds] = useState<Record<string, boolean>>({});
  const [customNewNames, setCustomNewNames] = useState<Record<string, string>>({});
  const [selectedAutoLinks, setSelectedAutoLinks] = useState<Record<string, boolean>>({});
  const [selectedNameUpdates, setSelectedNameUpdates] = useState<Record<string, boolean>>({});
  const [selectedRetires, setSelectedRetires] = useState<Record<string, boolean>>({});

  // Manual CSV fallback
  const [showFallbackInput, setShowFallbackInput] = useState(false);
  const [pastedCsv, setPastedCsv] = useState('');
  const [showWarningsDetail, setShowWarningsDetail] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setErrorMsg(null);
    setShowFallbackInput(false);
    setPastedCsv('');
  }, [isOpen, initialTab]);

  // Escape key closes modal cleanly (only when no child modal like Sheet IDs is stacked above it)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.getElementById('modal-settings')) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Auto-fetch live POOHTRAX preview when modal opens on poohtrax tab
  useEffect(() => {
    if (isOpen && activeTab === 'poohtrax' && poohtraxSheetId && !poohtraxPlan && !isLoading) {
      handleFetchLive('poohtrax', false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeTab]);

  const hydratePoohtraxPlan = (csvText: string) => {
    const plan = buildPoohtraxSyncPlan(csvText, routes, vaultObservations, WORKSPACE_ID);
    setPoohtraxPlan(plan);

    const newChecks: Record<string, boolean> = {};
    const newNames: Record<string, string> = {};
    plan.newRoutes.forEach((nr) => {
      newChecks[nr.primaryKey] = true;
      newNames[nr.primaryKey] = nr.suggestedTag;
    });
    setSelectedNewIds(newChecks);
    setCustomNewNames(newNames);

    const linkChecks: Record<string, boolean> = {};
    plan.autoLinkRoutes.forEach((al) => {
      linkChecks[al.existingRoute.id] = true;
    });
    setSelectedAutoLinks(linkChecks);

    const nameUpdateChecks: Record<string, boolean> = {};
    plan.tripNameUpdates.forEach((u) => {
      nameUpdateChecks[u.existingRoute.id] = true;
    });
    setSelectedNameUpdates(nameUpdateChecks);

    // Retired routes are unchecked by default so nothing is ever deleted accidentally
    const retireChecks: Record<string, boolean> = {};
    plan.retiredRoutes.forEach((rr) => {
      retireChecks[rr.existingRoute.id] = false;
    });
    setSelectedRetires(retireChecks);
  };

  const hydrateArchivePlan = (csvText: string) => {
    const plan = buildArchiveReconcilePlan(csvText, routes, vaultObservations, WORKSPACE_ID);
    setArchivePlan(plan);
  };

  const handleFetchLive = async (target: 'poohtrax' | 'archive', forceRefresh = true) => {
    const sheetId = target === 'poohtrax' ? poohtraxSheetId : grottoSheetId;
    if (!sheetId || !sheetId.trim()) {
      setErrorMsg(
        `No Google Sheet ID configured for ${
          target === 'poohtrax' ? 'POOHTRAX' : 'Scrooge Grotto Archive'
        }. Open Settings to add it or drop a CSV file below.`
      );
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    try {
      const resp = await fetch('/api/g-agent/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId: sheetId.trim(), forceRefresh }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${resp.status} while fetching Google Sheet.`);
      }

      setFetchMeta({
        latencyMs: json.latencyMs,
        fetchedAt: json.fetchedAt,
        sourceKind: json.sourceKind,
        rowCount: json.rowCount,
      });

      if (target === 'poohtrax') {
        hydratePoohtraxPlan(json.csvText || '');
      } else {
        hydrateArchivePlan(json.csvText || '');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to reach Google Sheets.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleParseManualCsv = (csvText: string) => {
    if (!csvText.trim()) return;
    setErrorMsg(null);
    setFetchMeta({
      latencyMs: 1,
      fetchedAt: new Date().toISOString(),
      sourceKind: 'manual_csv',
      rowCount: Math.max(0, csvText.trim().split(/\r?\n/).length - 1),
    });
    if (activeTab === 'poohtrax') {
      hydratePoohtraxPlan(csvText);
    } else {
      hydrateArchivePlan(csvText);
    }
    setShowFallbackInput(false);
    setPastedCsv('');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleParseManualCsv(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCopyForGAgent = async (route: Route) => {
    const spec = formatRouteForGAgentCopy(route);
    try {
      await navigator.clipboard.writeText(spec);
      onCopySuccess(`📋 Copied G-Agent spec for "${route.tag}"!`);
    } catch {
      onCopySuccess('📋 Spec ready (clipboard permission blocked by browser).');
    }
  };

  const handleCommitPoohtrax = async () => {
    if (!poohtraxPlan || isCommitting) return;
    setIsCommitting(true);
    try {
      await onCommitPoohtraxSync({
        plan: poohtraxPlan,
        selectedNewAgentRouteIds: Object.entries(selectedNewIds)
          .filter(([, checked]) => checked)
          .map(([id]) => id),
        customNamesByAgentRouteId: customNewNames,
        selectedAutoLinkRouteIds: Object.entries(selectedAutoLinks)
          .filter(([, checked]) => checked)
          .map(([id]) => id),
        selectedTripNameUpdateRouteIds: Object.entries(selectedNameUpdates)
          .filter(([, checked]) => checked)
          .map(([id]) => id),
        selectedRetireRouteIds: Object.entries(selectedRetires)
          .filter(([, checked]) => checked)
          .map(([id]) => id),
      });
      setPoohtraxPlan(null);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to commit sync.');
    } finally {
      setIsCommitting(false);
    }
  };

  const handleCommitArchive = async () => {
    if (!archivePlan || isCommitting) return;
    setIsCommitting(true);
    try {
      await onCommitArchiveReconcile(archivePlan);
      setArchivePlan(null);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to reconcile archive.');
    } finally {
      setIsCommitting(false);
    }
  };

  if (!isOpen) return null;

  const staleLinkedCardCount = poohtraxPlan
    ? poohtraxPlan.linkedActiveRouteIds.filter((routeId) => {
        const existing = routes.find((r) => r.id === routeId);
        if (!existing) return false;
        const trackKey = existing.poohtraxId || existing.agentRouteId;
        if (!trackKey) return false;
        const latestObs =
          poohtraxPlan.latestObservationByAgentRoute[trackKey] ||
          (existing.agentRouteId
            ? poohtraxPlan.latestObservationByAgentRoute[existing.agentRouteId]
            : undefined);
        if (!latestObs) return false;
        const cardLastAt = existing.lastAgentPullAt || existing.latestPullAt || '';
        const obsAt = latestObs.observedAt || '';
        return (
          Boolean(obsAt && obsAt > cardLastAt) ||
          (Boolean(obsAt && obsAt === cardLastAt) &&
            (latestObs.marketStats?.offerCount !== existing.latestMarketStats?.offerCount ||
              Math.round(latestObs.observedLowestFare) !== existing.currentPrice))
        );
      }).length
    : 0;

  const hasPoohtraxActions = Boolean(
    poohtraxPlan &&
      (poohtraxPlan.newObservations.length > 0 ||
        poohtraxPlan.updatedObservations.length > 0 ||
        staleLinkedCardCount > 0 ||
        Object.values(selectedNewIds).some(Boolean) ||
        Object.values(selectedAutoLinks).some(Boolean) ||
        Object.values(selectedNameUpdates).some(Boolean) ||
        Object.values(selectedRetires).some(Boolean))
  );

  const hasArchiveActions = Boolean(
    archivePlan &&
      (archivePlan.missingObservations.length > 0 || archivePlan.editedObservations.length > 0)
  );

  return (
    <div className="modal-overlay active" id="modal-g-agent-sync" onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: '780px', width: '95vw', maxHeight: '90vh', overflow: 'hidden' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="modal-header"
          style={{ gap: '12px', flexWrap: 'wrap', background: 'var(--bg-input)' }}
        >
          <div style={{ flex: 1, minWidth: '220px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '18px' }}>🤖</span>
              <span style={{ fontSize: '15px', fontWeight: 900, letterSpacing: '0.4px' }}>
                G-AGENT GOOGLE SHEET SYNC
              </span>
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  padding: '2px 7px',
                  borderRadius: '6px',
                  textTransform: 'uppercase',
                  background: 'rgba(16, 185, 129, 0.16)',
                  color: 'var(--success)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                }}
              >
                ∞ Read-Only • Zero Login
              </span>
            </div>
            <div
              style={{
                fontSize: '11px',
                fontWeight: 400,
                color: 'var(--text-muted)',
                marginTop: '3px',
              }}
            >
              Preview daily POOHTRAX Hunnys, name newly discovered Poohs, or run an additive Scrooge
              Grotto archive check.
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="secondary-btn"
              onClick={onOpenSettings}
              style={{ padding: '6px 10px', fontSize: '11px', fontWeight: 700 }}
              title="Edit Google Sheet IDs"
            >
              ⚙️ Sheet IDs
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={onClose}
              style={{
                width: '32px',
                height: '32px',
                padding: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title="Close (Esc)"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        <div
          style={{
            padding: '10px 15px 0 15px',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              onClick={() => {
                setActiveTab('poohtrax');
                setErrorMsg(null);
              }}
              style={{
                padding: '8px 14px',
                fontSize: '11.5px',
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.4px',
                background: activeTab === 'poohtrax' ? 'var(--bg-input)' : 'transparent',
                color: activeTab === 'poohtrax' ? 'var(--accent)' : 'var(--text-muted)',
                border: 'none',
                borderBottom:
                  activeTab === 'poohtrax' ? '2px solid var(--accent)' : '2px solid transparent',
                borderRadius: '6px 6px 0 0',
                cursor: 'pointer',
              }}
            >
              🔄 POOHTRAX Daily Sync
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('archive');
                setErrorMsg(null);
              }}
              style={{
                padding: '8px 14px',
                fontSize: '11.5px',
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.4px',
                background: activeTab === 'archive' ? 'var(--bg-input)' : 'transparent',
                color: activeTab === 'archive' ? 'var(--accent)' : 'var(--text-muted)',
                border: 'none',
                borderBottom:
                  activeTab === 'archive' ? '2px solid var(--accent)' : '2px solid transparent',
                borderRadius: '6px 6px 0 0',
                cursor: 'pointer',
              }}
            >
              🔍 Reconcile Scrooge Grotto
            </button>
          </div>

          <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', paddingBottom: '6px' }}>
            {activeTab === 'poohtrax'
              ? lastGAgentSyncAt
                ? `Last Sync: ${new Date(lastGAgentSyncAt).toLocaleString()}`
                : 'Never synced yet'
              : lastArchiveAuditAt
                ? `Last Audit: ${new Date(lastArchiveAuditAt).toLocaleString()}`
                : 'No archive audit yet'}
          </div>
        </div>

        {/* Body */}
        <div className="modal-body" style={{ flex: 1, gap: '14px' }}>
          {/* Action Strip */}
          <div
            style={{
              padding: '12px',
              borderRadius: 'var(--radius)',
              background: 'var(--bg-input)',
              border: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontSize: '10px',
                  textTransform: 'uppercase',
                  fontWeight: 800,
                  letterSpacing: '0.4px',
                  color: 'var(--text-muted)',
                }}
              >
                {activeTab === 'poohtrax'
                  ? 'Active POOHTRAX Sheet ID'
                  : 'Scrooge Grotto Archive Sheet ID'}
              </div>
              <div
                style={{
                  fontSize: '11.5px',
                  fontFamily: 'monospace',
                  marginTop: '3px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  color: 'var(--text-main)',
                }}
              >
                {(activeTab === 'poohtrax' ? poohtraxSheetId : grottoSheetId) || 'Not configured'}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
              <button
                type="button"
                className="primary-btn"
                disabled={isLoading}
                onClick={() => handleFetchLive(activeTab, true)}
                style={{ padding: '8px 14px', fontSize: '11.5px', fontWeight: 800 }}
              >
                {isLoading
                  ? '⏳ Fetching...'
                  : activeTab === 'poohtrax'
                    ? '🔄 Fetch Live Sheet'
                    : '🔍 Audit Archive Sheet'}
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setShowFallbackInput((v) => !v)}
                style={{ padding: '8px 12px', fontSize: '11.5px', fontWeight: 700 }}
              >
                📂 CSV Fallback
              </button>
            </div>
          </div>

          {/* Drag-and-drop / Paste CSV Fallback */}
          {showFallbackInput && (
            <div
              style={{
                padding: '12px',
                borderRadius: 'var(--radius)',
                background: 'var(--bg-input)',
                border: '1px dashed var(--accent)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <span style={{ fontSize: '12px', fontWeight: 700 }}>
                  Offline CSV File / Paste Fallback
                </span>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => fileInputRef.current?.click()}
                  style={{ padding: '5px 10px', fontSize: '11px' }}
                >
                  📁 Choose .csv File
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />
              </div>
              <textarea
                rows={4}
                value={pastedCsv}
                onChange={(e) => setPastedCsv(e.target.value)}
                placeholder="Or paste raw POOHTRAX / Scrooge Grotto CSV text here..."
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  borderRadius: 'var(--radius)',
                  padding: '8px 10px',
                  fontSize: '11px',
                  fontFamily: 'monospace',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-main)',
                  outline: 'none',
                }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="primary-btn"
                  disabled={!pastedCsv.trim()}
                  onClick={() => handleParseManualCsv(pastedCsv)}
                  style={{ padding: '6px 12px', fontSize: '11.5px' }}
                >
                  Parse Pasted CSV
                </button>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius)',
                fontSize: '12px',
                fontWeight: 600,
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.4)',
                color: 'var(--danger)',
              }}
            >
              ⚠️ {errorMsg}
            </div>
          )}

          {/* Loading State */}
          {isLoading && !poohtraxPlan && activeTab === 'poohtrax' && (
            <div
              style={{
                padding: '28px 16px',
                borderRadius: 'var(--radius)',
                background: 'var(--bg-input)',
                border: '1px solid var(--border)',
                textAlign: 'center',
                fontSize: '12.5px',
                color: 'var(--text-muted)',
              }}
            >
              ⏳ Reading your live POOHTRAX Google Sheet (read-only)...
            </div>
          )}

          {/* TAB 1: POOHTRAX PREVIEW */}
          {activeTab === 'poohtrax' && poohtraxPlan && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Parse Summary Metrics */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                  gap: '10px',
                }}
              >
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius)',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div
                    style={{
                      fontSize: '10px',
                      textTransform: 'uppercase',
                      fontWeight: 800,
                      color: 'var(--text-muted)',
                    }}
                  >
                    New Daily Hunnys
                  </div>
                  <div
                    style={{
                      fontSize: '20px',
                      fontWeight: 900,
                      marginTop: '2px',
                      color: 'var(--success)',
                    }}
                  >
                    +{poohtraxPlan.newObservations.length}
                  </div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                    {poohtraxPlan.updatedObservations.length} updated •{' '}
                    {poohtraxPlan.unchangedCount} synced
                  </div>
                </div>

                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius)',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div
                    style={{
                      fontSize: '10px',
                      textTransform: 'uppercase',
                      fontWeight: 800,
                      color: 'var(--text-muted)',
                    }}
                  >
                    CSV Rows Parsed
                  </div>
                  <div style={{ fontSize: '20px', fontWeight: 900, marginTop: '2px' }}>
                    {poohtraxPlan.parseResult.dedupedRows}
                  </div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                    {poohtraxPlan.parseResult.statusCounts.Bookable} Bookable
                    {poohtraxPlan.parseResult.healedShiftRows > 0
                      ? ` • ${poohtraxPlan.parseResult.healedShiftRows} healed`
                      : ''}
                  </div>
                </div>

                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius)',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div
                    style={{
                      fontSize: '10px',
                      textTransform: 'uppercase',
                      fontWeight: 800,
                      color: 'var(--text-muted)',
                    }}
                  >
                    New / Unpaired POOHS
                  </div>
                  <div
                    style={{
                      fontSize: '20px',
                      fontWeight: 900,
                      marginTop: '2px',
                      color: 'var(--accent)',
                    }}
                  >
                    {poohtraxPlan.newRoutes.length} / {poohtraxPlan.autoLinkRoutes.length}
                  </div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                    {poohtraxPlan.linkedActiveRouteIds.length} already paired
                  </div>
                </div>

                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius)',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div
                    style={{
                      fontSize: '10px',
                      textTransform: 'uppercase',
                      fontWeight: 800,
                      color: 'var(--text-muted)',
                    }}
                  >
                    Status Warnings
                  </div>
                  <div
                    style={{
                      fontSize: '20px',
                      fontWeight: 900,
                      marginTop: '2px',
                      color:
                        poohtraxPlan.parseResult.warnings.length > 0
                          ? 'var(--warning)'
                          : 'var(--success)',
                    }}
                  >
                    {poohtraxPlan.parseResult.warnings.length}
                  </div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                    {fetchMeta ? `${fetchMeta.latencyMs}ms read-only` : 'Ready'}
                  </div>
                </div>
              </div>

              {/* Warnings Panel */}
              {poohtraxPlan.parseResult.warnings.length > 0 && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius)',
                    background: 'rgba(245, 158, 11, 0.10)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--warning)' }}>
                      ⚠️ {poohtraxPlan.parseResult.warnings.length} row(s) flagged (Canceled /
                      Unverified / Error) — excluded from price curves
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowWarningsDetail((v) => !v)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--warning)',
                        fontSize: '11px',
                        fontWeight: 700,
                        textDecoration: 'underline',
                        cursor: 'pointer',
                      }}
                    >
                      {showWarningsDetail ? 'Hide' : 'Inspect'}
                    </button>
                  </div>
                  {showWarningsDetail && (
                    <div
                      style={{
                        marginTop: '8px',
                        maxHeight: '140px',
                        overflowY: 'auto',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                        fontSize: '11px',
                      }}
                    >
                      {poohtraxPlan.parseResult.warnings.slice(0, 25).map((w, i) => (
                        <div
                          key={i}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: '8px',
                          }}
                        >
                          <span>
                            Row {w.rowNumber} • {w.departureDate} {w.flightLabel}
                          </span>
                          <span style={{ fontWeight: 700 }}>
                            {w.status}: {w.reason}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ✨ New Poohs Discovered — with Inline Rename Input! */}
              {poohtraxPlan.newRoutes.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 900,
                      textTransform: 'uppercase',
                      letterSpacing: '0.4px',
                      color: 'var(--accent)',
                    }}
                  >
                    ✨ New Poohs Discovered in Sheet — Review or Name Your Flight(s)
                  </div>
                  {poohtraxPlan.newRoutes.map((nr) => (
                    <div
                      key={nr.primaryKey}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 'var(--radius)',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--accent)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: '12px',
                        }}
                      >
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '10px',
                            cursor: 'pointer',
                            flex: 1,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(selectedNewIds[nr.primaryKey])}
                            onChange={(e) =>
                              setSelectedNewIds((prev) => ({
                                ...prev,
                                [nr.primaryKey]: e.target.checked,
                              }))
                            }
                            style={{ width: '16px', height: '16px', marginTop: '2px' }}
                          />
                          <div>
                            <div
                              style={{
                                fontSize: '12.5px',
                                fontWeight: 800,
                                display: 'flex',
                                alignItems: 'center',
                                gap: '7px',
                                flexWrap: 'wrap',
                              }}
                            >
                              {nr.poohtraxId && (
                                <span
                                  style={{
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    fontFamily: 'monospace',
                                    fontSize: '10.5px',
                                    fontWeight: 900,
                                    background: 'rgba(16, 185, 129, 0.16)',
                                    color: 'var(--success)',
                                    border: '1px solid rgba(16, 185, 129, 0.35)',
                                  }}
                                >
                                  {nr.poohtraxId}
                                </span>
                              )}
                              {nr.trackingMode && (
                                <span
                                  style={{
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    fontSize: '10px',
                                    fontWeight: 800,
                                    background:
                                      nr.trackingMode === 'Lightning Lane'
                                        ? 'rgba(245, 158, 11, 0.16)'
                                        : 'rgba(56, 189, 248, 0.16)',
                                    color:
                                      nr.trackingMode === 'Lightning Lane'
                                        ? 'var(--warning)'
                                        : 'var(--accent)',
                                    border:
                                      nr.trackingMode === 'Lightning Lane'
                                        ? '1px solid rgba(245, 158, 11, 0.35)'
                                        : '1px solid rgba(56, 189, 248, 0.35)',
                                  }}
                                >
                                  {nr.trackingMode === 'Lightning Lane'
                                    ? '⚡ Lightning Lane'
                                    : '🎟️ Park Hopper'}
                                </span>
                              )}
                              <span>
                                {nr.origin} ➔ {nr.dest} • {nr.travelWindow || nr.depDate}
                              </span>
                            </div>
                            <div
                              style={{
                                fontSize: '11px',
                                marginTop: '3px',
                                color: 'var(--text-muted)',
                              }}
                            >
                              {nr.cabin.toUpperCase()} • {nr.tripType} • {nr.runCount} daily run(s)
                              • Carriers: {nr.airlines.join(', ')}
                            </div>
                          </div>
                        </label>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div
                            style={{
                              fontSize: '15px',
                              fontWeight: 900,
                              color: 'var(--success)',
                            }}
                          >
                            ${Math.round(nr.latestLowestFare)} {nr.currency}
                          </div>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                            Latest Base Low
                          </div>
                        </div>
                      </div>

                      {/* Editable Trip Name right inside Preview */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              color: 'var(--text-muted)',
                              flexShrink: 0,
                            }}
                          >
                            ✏️ Trip Name:
                          </span>
                          <input
                            type="text"
                            className="form-control"
                            maxLength={120}
                            value={customNewNames[nr.primaryKey] ?? nr.suggestedTag}
                            onChange={(e) =>
                              setCustomNewNames((prev) => ({
                                ...prev,
                                [nr.primaryKey]: e.target.value,
                              }))
                            }
                            placeholder="Name this Pooh (e.g. Back to SFO for 🇨🇳 Visa)..."
                            style={{
                              flex: 1,
                              height: '34px',
                              minHeight: '34px',
                              padding: '6px 10px',
                              fontSize: '12.5px',
                              fontWeight: 600,
                            }}
                          />
                        </div>
                        <div
                          style={{
                            fontSize: '10.5px',
                            paddingLeft: '82px',
                            color: nr.isDefaultTripName ? 'var(--warning)' : 'var(--text-muted)',
                          }}
                        >
                          {nr.isDefaultTripName
                            ? '💡 Default route/window name detected — customize here now or update trip_name in G-Agent later.'
                            : '✅ Auto-filled from G-Agent trip_name (still editable here or anytime later).'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 🔗 Pair Unpaired Existing Poohs */}
              {poohtraxPlan.autoLinkRoutes.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 900,
                      textTransform: 'uppercase',
                      letterSpacing: '0.4px',
                      color: 'var(--success)',
                    }}
                  >
                    🔗 Pair Unpaired Poohs to G-Agent (Preserves Targets, Notes & Name)
                  </div>
                  {poohtraxPlan.autoLinkRoutes.map((al) => (
                    <label
                      key={al.existingRoute.id}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius)',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(selectedAutoLinks[al.existingRoute.id])}
                          onChange={(e) =>
                            setSelectedAutoLinks((prev) => ({
                              ...prev,
                              [al.existingRoute.id]: e.target.checked,
                            }))
                          }
                          style={{ width: '16px', height: '16px' }}
                        />
                        <div>
                          <div
                            style={{
                              fontSize: '12px',
                              fontWeight: 700,
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                            }}
                          >
                            {al.poohtraxId && (
                              <span
                                style={{
                                  padding: '1px 5px',
                                  borderRadius: '4px',
                                  fontFamily: 'monospace',
                                  fontSize: '10px',
                                  fontWeight: 900,
                                  background: 'rgba(16, 185, 129, 0.16)',
                                  color: 'var(--success)',
                                }}
                              >
                                {al.poohtraxId}
                              </span>
                            )}
                            {al.trackingMode && (
                              <span
                                style={{
                                  padding: '1px 5px',
                                  borderRadius: '4px',
                                  fontSize: '9.5px',
                                  fontWeight: 800,
                                  background:
                                    al.trackingMode === 'Lightning Lane'
                                      ? 'rgba(245, 158, 11, 0.16)'
                                      : 'rgba(56, 189, 248, 0.16)',
                                  color:
                                    al.trackingMode === 'Lightning Lane'
                                      ? 'var(--warning)'
                                      : 'var(--accent)',
                                }}
                              >
                                {al.trackingMode === 'Lightning Lane'
                                  ? '⚡ Lightning Lane'
                                  : '🎟️ Park Hopper'}
                              </span>
                            )}
                            <span>
                              {al.existingRoute.tag} ({al.existingRoute.origin} ➔{' '}
                              {al.existingRoute.dest})
                            </span>
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            Flips to 🤖 G-Agent Synced (stops routine API Hunnys)
                          </div>
                        </div>
                      </div>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--success)' }}>
                        {al.runCount} runs
                      </span>
                    </label>
                  ))}
                </div>
              )}

              {/* ✏️ Trip Name Updates Detected from G-Agent Sheet */}
              {poohtraxPlan.tripNameUpdates.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 900,
                      textTransform: 'uppercase',
                      letterSpacing: '0.4px',
                      color: 'var(--accent)',
                    }}
                  >
                    ✏️ Trip Name Updated in G-Agent Sheet
                  </div>
                  {poohtraxPlan.tripNameUpdates.map((upd) => (
                    <label
                      key={upd.existingRoute.id}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius)',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--accent)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(selectedNameUpdates[upd.existingRoute.id])}
                        onChange={(e) =>
                          setSelectedNameUpdates((prev) => ({
                            ...prev,
                            [upd.existingRoute.id]: e.target.checked,
                          }))
                        }
                        style={{ width: '16px', height: '16px' }}
                      />
                      <div>
                        <div
                          style={{
                            fontSize: '12px',
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            flexWrap: 'wrap',
                          }}
                        >
                          {upd.poohtraxId && (
                            <span
                              style={{
                                padding: '1px 5px',
                                borderRadius: '4px',
                                fontFamily: 'monospace',
                                fontSize: '10px',
                                fontWeight: 900,
                                background: 'rgba(16, 185, 129, 0.16)',
                                color: 'var(--success)',
                              }}
                            >
                              {upd.poohtraxId}
                            </span>
                          )}
                          <span
                            style={{
                              color: 'var(--text-muted)',
                              textDecoration: 'line-through',
                            }}
                          >
                            {upd.oldName}
                          </span>
                          <span>➔</span>
                          <span>{upd.newSheetName}</span>
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {upd.wasUnnamed
                            ? 'Upgrading default route/window name to your new G-Agent trip_name.'
                            : 'Sheet trip_name changed since last sync. Uncheck to keep your current in-app name.'}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              )}

              {/* 📦 Retired in Sheet (Optional Safe Prompt) */}
              {poohtraxPlan.retiredRoutes.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 900,
                      textTransform: 'uppercase',
                      letterSpacing: '0.4px',
                      color: 'var(--warning)',
                    }}
                  >
                    📦 Retired in Active Sheet (Optional — Unchecked by Default)
                  </div>
                  {poohtraxPlan.retiredRoutes.map((rr) => (
                    <label
                      key={rr.existingRoute.id}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius)',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(selectedRetires[rr.existingRoute.id])}
                        onChange={(e) =>
                          setSelectedRetires((prev) => ({
                            ...prev,
                            [rr.existingRoute.id]: e.target.checked,
                          }))
                        }
                        style={{ width: '16px', height: '16px' }}
                      />
                      <div>
                        <div
                          style={{
                            fontSize: '12px',
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          {rr.poohtraxId && (
                            <span style={{ fontFamily: 'monospace', fontSize: '10px', opacity: 0.8 }}>
                              {rr.poohtraxId}
                            </span>
                          )}
                          <span>{rr.existingRoute.tag}</span>
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          Not in active POOHTRAX CSV. Check to untrack from active dashboard
                          (history stays in Scrooge Grotto).
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              )}

              {/* 📋 Pending G-Agent Manual/Partner Poohs */}
              {poohtraxPlan.pendingAgentRoutes.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 900,
                      textTransform: 'uppercase',
                      letterSpacing: '0.4px',
                      color: 'var(--text-muted)',
                    }}
                  >
                    📋 Manual Poohs Not Yet in G-Agent Sheet
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {poohtraxPlan.pendingAgentRoutes.map((r) => (
                      <div
                        key={r.id}
                        style={{
                          padding: '9px 12px',
                          borderRadius: 'var(--radius)',
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: '12px',
                              fontWeight: 700,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {r.tag} ({r.origin} ➔ {r.dest})
                          </div>
                          <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                            {r.depDate} {r.retDate ? `→ ${r.retDate}` : '(One-Way)'} • API Mode
                          </div>
                        </div>
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() => handleCopyForGAgent(r)}
                          style={{
                            padding: '5px 10px',
                            fontSize: '11px',
                            fontWeight: 700,
                            flexShrink: 0,
                          }}
                        >
                          📋 Copy for G-Agent
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: SCROOGE GROTTO ARCHIVE RECONCILIATION */}
          {activeTab === 'archive' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius)',
                  fontSize: '11.5px',
                  background: 'rgba(56, 189, 248, 0.08)',
                  border: '1px solid rgba(56, 189, 248, 0.25)',
                  color: 'var(--text-muted)',
                  lineHeight: 1.5,
                }}
              >
                🛡️ <strong style={{ color: 'var(--text-main)' }}>Additive Audit Only:</strong>{' '}
                Compares your <strong>Scrooge Grotto</strong> archive Google Sheet against Firebase{' '}
                <code>scrooge_grotto</code>. Fills missing rows and updates edited G-Agent records —
                never deletes Firebase API or manual observations.
              </div>

              {archivePlan && (
                <>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, 1fr)',
                      gap: '10px',
                    }}
                  >
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius)',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '10px',
                          textTransform: 'uppercase',
                          fontWeight: 800,
                          color: 'var(--text-muted)',
                        }}
                      >
                        Missing in Firebase
                      </div>
                      <div
                        style={{
                          fontSize: '20px',
                          fontWeight: 900,
                          marginTop: '2px',
                          color: 'var(--success)',
                        }}
                      >
                        +{archivePlan.missingObservations.length}
                      </div>
                    </div>
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius)',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '10px',
                          textTransform: 'uppercase',
                          fontWeight: 800,
                          color: 'var(--text-muted)',
                        }}
                      >
                        Edited G-Agent Rows
                      </div>
                      <div
                        style={{
                          fontSize: '20px',
                          fontWeight: 900,
                          marginTop: '2px',
                          color: 'var(--warning)',
                        }}
                      >
                        {archivePlan.editedObservations.length}
                      </div>
                    </div>
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius)',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '10px',
                          textTransform: 'uppercase',
                          fontWeight: 800,
                          color: 'var(--text-muted)',
                        }}
                      >
                        Already Matched
                      </div>
                      <div style={{ fontSize: '20px', fontWeight: 900, marginTop: '2px' }}>
                        {archivePlan.unchangedCount}
                      </div>
                    </div>
                  </div>

                  {archivePlan.parseResult.totalRows === 0 && (
                    <div
                      style={{
                        padding: '16px',
                        borderRadius: 'var(--radius)',
                        textAlign: 'center',
                        fontSize: '12px',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      ✅ Scrooge Grotto Archive sheet is currently header-only (0 archived rows) —
                      your Firebase Vault is 100% in sync!
                    </div>
                  )}

                  {archivePlan.editedObservations.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          color: 'var(--warning)',
                        }}
                      >
                        Edited Archive Records Ready to Refresh
                      </div>
                      {archivePlan.editedObservations.map((e) => (
                        <div
                          key={e.incoming.id}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 'var(--radius)',
                            fontSize: '11.5px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: '8px',
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          <span style={{ fontFamily: 'monospace', fontSize: '11px' }}>
                            {e.incoming.poohtraxId || e.incoming.id}
                          </span>
                          <span style={{ color: 'var(--warning)' }}>{e.diffSummary}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {archivePlan.activePoohsFoundInArchive.length > 0 && (
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius)',
                        fontSize: '11.5px',
                        background: 'rgba(245, 158, 11, 0.1)',
                        border: '1px solid rgba(245, 158, 11, 0.35)',
                      }}
                    >
                      📦 Note: {archivePlan.activePoohsFoundInArchive.map((r) => r.tag).join(', ')}{' '}
                      already have archived rows in Scrooge Grotto. You can untrack them from active
                      POOHTRAX whenever ready.
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="modal-footer"
          style={{ gap: '12px', flexWrap: 'wrap', background: 'var(--bg-input)' }}
        >
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {activeTab === 'poohtrax'
              ? poohtraxPlan
                ? hasPoohtraxActions
                  ? 'Review selections above before committing to Firebase.'
                  : '✅ Everything in POOHTRAX is already up to date.'
                : 'Fetch the live POOHTRAX sheet to preview updates.'
              : archivePlan
                ? hasArchiveActions
                  ? 'Ready to apply additive archive reconciliation.'
                  : '✅ Archive audit complete — no missing rows.'
                : 'Run an archive audit against Scrooge Grotto.'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="secondary-btn"
              onClick={onClose}
              style={{ padding: '8px 14px', fontSize: '12px', fontWeight: 700 }}
            >
              Close
            </button>
            {activeTab === 'poohtrax' ? (
              <button
                type="button"
                className="primary-btn"
                disabled={!hasPoohtraxActions || isCommitting}
                onClick={handleCommitPoohtrax}
                style={{
                  padding: '8px 16px',
                  fontSize: '12px',
                  fontWeight: 900,
                  background: 'var(--success)',
                  color: '#fff',
                  opacity: !hasPoohtraxActions || isCommitting ? 0.45 : 1,
                }}
              >
                {isCommitting ? '⏳ Syncing...' : '✅ Commit Sync'}
              </button>
            ) : (
              <button
                type="button"
                className="primary-btn"
                disabled={!hasArchiveActions || isCommitting}
                onClick={handleCommitArchive}
                style={{
                  padding: '8px 16px',
                  fontSize: '12px',
                  fontWeight: 900,
                  opacity: !hasArchiveActions || isCommitting ? 0.45 : 1,
                }}
              >
                {isCommitting ? '⏳ Reconciling...' : '✅ Apply Reconciliation'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
