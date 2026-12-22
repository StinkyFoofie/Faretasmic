import React, { useState, useEffect } from 'react';
import { AeroFluxHolidaysModal } from './AeroFluxHolidaysModal';
import { APP_CONFIG } from '../../config';
import { AirlineBagPerk, WaterfallStatusInfo } from '../../types';

export interface SettingsSavePayload {
  lockThreshold: number;
  isShieldEnabled: boolean;
  serpapiFetches: number;
  scrappaFetches: number;
  ignavFetches: number;
  gAgentPoohtraxId: string;
  gAgentGrottoId: string;
  airlineBagPerks: AirlineBagPerk[];
}

interface SettingsModalProps {
  isOpen: boolean;
  sheetsOnly?: boolean;
  serpapiFetches: number;
  scrappaFetches: number;
  ignavFetches: number;
  lastMonthlyResetYm: string;
  maxFetches: number;
  isShieldEnabled: boolean;
  lockThreshold: number;
  gAgentPoohtraxId: string;
  gAgentGrottoId: string;
  airlineBagPerks: AirlineBagPerk[];
  isDeveloperMode: boolean;
  onToggleDeveloperMode: (enabled: boolean) => void;
  waterfallStatus?: WaterfallStatusInfo | null;
  onSave: (payload: SettingsSavePayload) => void;
  onOpenOverride: () => void;
  onClose: () => void;
  onCopySuccess?: (msg: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  sheetsOnly = false,
  serpapiFetches: initSerp,
  scrappaFetches: initScrappa,
  ignavFetches: initIgnav,
  lastMonthlyResetYm,
  maxFetches,
  isShieldEnabled: initialShieldEnabled,
  lockThreshold: initialLockThreshold,
  gAgentPoohtraxId: initPoohtraxId,
  gAgentGrottoId: initGrottoId,
  airlineBagPerks: initBagPerks,
  isDeveloperMode,
  onToggleDeveloperMode,
  waterfallStatus,
  onSave,
  onOpenOverride,
  onClose,
  onCopySuccess,
}) => {
  const [shieldEnabled, setShieldEnabled] = useState(initialShieldEnabled);
  const [threshold, setThreshold] = useState(initialLockThreshold);
  const [serpInput, setSerpInput] = useState(initSerp);
  const [scrappaInput, setScrappaInput] = useState(initScrappa);
  const [ignavInput, setIgnavInput] = useState(initIgnav);
  const [poohtraxIdInput, setPoohtraxIdInput] = useState(initPoohtraxId);
  const [grottoIdInput, setGrottoIdInput] = useState(initGrottoId);
  const [perksInput, setPerksInput] = useState<AirlineBagPerk[]>(initBagPerks);
  const [newPerkCard, setNewPerkCard] = useState('');
  const [newPerkAirline, setNewPerkAirline] = useState('');
  const [newPerkBags, setNewPerkBags] = useState<number>(1);
  const [pingResult, setPingResult] = useState<Record<string, string>>({});
  const [isHolidaysModalOpen, setIsHolidaysModalOpen] = useState(false);

  useEffect(() => {
    setShieldEnabled(initialShieldEnabled);
    setThreshold(initialLockThreshold);
    setSerpInput(initSerp);
    setScrappaInput(initScrappa);
    setIgnavInput(initIgnav);
    setPoohtraxIdInput(initPoohtraxId);
    setGrottoIdInput(initGrottoId);
    setPerksInput(initBagPerks);
    setNewPerkCard('');
    setNewPerkAirline('');
    setNewPerkBags(1);
    setPingResult({});
  }, [
    initialShieldEnabled,
    initialLockThreshold,
    initSerp,
    initScrappa,
    initIgnav,
    initPoohtraxId,
    initGrottoId,
    initBagPerks,
    isOpen,
  ]);

  useEffect(() => {
    if (!isOpen || isHolidaysModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isHolidaysModalOpen, onClose]);

  if (!isOpen) return null;

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
  });
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });

  const recurringUsed = Math.max(0, (serpInput || 0) + (scrappaInput || 0));
  const rem = Math.max(0, maxFetches - recurringUsed);
  const shieldPct = maxFetches > 0 ? Number(((threshold / maxFetches) * 100).toFixed(1)) : 0;

  let statusText = `🟢 SHIELDS AT THE READY (${rem} monthly backup calls remaining)`;
  let statusColor = 'var(--success)';

  if (!shieldEnabled) {
    statusText = '🔴 SHIELDS DOWN (Shield Disabled)';
    statusColor = 'var(--danger)';
  } else if (recurringUsed >= threshold) {
    statusText = '🔴 SHIELDS BLOCKING (Threshold reached)';
    statusColor = 'var(--danger)';
  } else if (recurringUsed >= threshold - maxFetches * 0.1) {
    statusText = `🟡 SHIELDS WEAKENING (${rem} monthly backup calls remaining)`;
    statusColor = 'var(--warning)';
  }

  const handleTestSheetPing = async (key: 'poohtrax' | 'grotto', sheetId: string) => {
    if (!sheetId.trim()) {
      setPingResult((p) => ({ ...p, [key]: '⚠️ Enter a Sheet ID first' }));
      return;
    }
    setPingResult((p) => ({ ...p, [key]: '⏳ Testing...' }));
    try {
      const resp = await fetch('/api/g-agent/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId: sheetId.trim(), forceRefresh: true }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        setPingResult((p) => ({ ...p, [key]: `🔴 ${json.error || 'Failed'}` }));
      } else {
        setPingResult((p) => ({
          ...p,
          [key]: `🟢 Connected (${json.latencyMs}ms • ${json.headerCount} cols • ${json.rowCount} rows)`,
        }));
      }
    } catch (err: any) {
      setPingResult((p) => ({ ...p, [key]: `🔴 ${err?.message || 'Network error'}` }));
    }
  };

  const handleCopyId = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      onCopySuccess?.(`📋 Copied ${label} Sheet ID!`);
    } catch {
      onCopySuccess?.(`Sheet ID: ${val}`);
    }
  };

  return (
    <div
      className="modal-overlay active"
      id="modal-settings"
      style={sheetsOnly ? { zIndex: 1050 } : undefined}
      onClick={onClose}
    >
      <div
        className="modal-content"
        style={{ maxWidth: '600px', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ justifyContent: 'center', position: 'relative' }}>
          <span style={{ flex: 1, textAlign: 'center' }}>
            {sheetsOnly ? '🤖 G-AGENT GOOGLE SHEET IDs' : '⚙️ SETTINGS'}
          </span>
          <button
            className="secondary-btn"
            style={{
              position: 'absolute',
              right: '15px',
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

        <div className="modal-body" style={{ overflowY: 'auto' }}>
          {/* SECTION 1: G-AGENT GOOGLE SHEET IDs (PRIMARY $0 ENGINE) */}
          <div className="form-group">
            {!sheetsOnly && <label>🤖 G-AGENT GOOGLE SHEET IDs (PRIMARY • ∞ READ-ONLY)</label>}
            <div style={{ paddingLeft: sheetsOnly ? '0px' : '10px', marginTop: sheetsOnly ? '0px' : '8px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                Zero-login anonymous CSV viewer links. Changing CSV filenames in Drive will never break these Sheet IDs.
              </div>

              {/* POOHTRAX Active Sheet ID */}
              <div
                style={{
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  padding: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--accent)' }}>
                    POOHTRAX (Active Daily Sheet — 51 cols)
                  </span>
                  <div style={{ display: 'flex', gap: '5px' }}>
                    <button
                      type="button"
                      className="secondary-btn"
                      style={{ padding: '2px 7px', fontSize: '10px' }}
                      onClick={() => handleCopyId('POOHTRAX', poohtraxIdInput)}
                    >
                      📋 Copy
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      style={{ padding: '2px 7px', fontSize: '10px' }}
                      onClick={() => handleTestSheetPing('poohtrax', poohtraxIdInput)}
                    >
                      Test Ping
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  className="form-control"
                  id="input-gagent-poohtrax-id"
                  value={poohtraxIdInput}
                  onChange={(e) => setPoohtraxIdInput(e.target.value)}
                  placeholder={APP_CONFIG.DEFAULT_G_AGENT_POOHTRAX_ID}
                  style={{ fontSize: '11.5px', fontFamily: 'monospace' }}
                />
                {pingResult.poohtrax && (
                  <div style={{ fontSize: '11px', marginTop: '5px', color: 'var(--text-main)' }}>
                    {pingResult.poohtrax}
                  </div>
                )}
              </div>

              {/* Scrooge Grotto Archive Sheet ID */}
              <div
                style={{
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  padding: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--accent)' }}>
                    SCROOGE GROTTO (Archive Sheet — 52 cols)
                  </span>
                  <div style={{ display: 'flex', gap: '5px' }}>
                    <button
                      type="button"
                      className="secondary-btn"
                      style={{ padding: '2px 7px', fontSize: '10px' }}
                      onClick={() => handleCopyId('Scrooge Grotto', grottoIdInput)}
                    >
                      📋 Copy
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      style={{ padding: '2px 7px', fontSize: '10px' }}
                      onClick={() => handleTestSheetPing('grotto', grottoIdInput)}
                    >
                      Test Ping
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  className="form-control"
                  id="input-gagent-grotto-id"
                  value={grottoIdInput}
                  onChange={(e) => setGrottoIdInput(e.target.value)}
                  placeholder={APP_CONFIG.DEFAULT_G_AGENT_GROTTO_ID}
                  style={{ fontSize: '11.5px', fontFamily: 'monospace' }}
                />
                {pingResult.grotto && (
                  <div style={{ fontSize: '11px', marginTop: '5px', color: 'var(--text-main)' }}>
                    {pingResult.grotto}
                  </div>
                )}
              </div>
            </div>
          </div>

          {!sheetsOnly && (
            <>
              <hr style={{ border: 0, borderTop: '1px solid var(--border)' }} />

              {/* SECTION 2: 3-API WATERFALL BACKUP TELEMETRY */}
              <div className="form-group">
            <label>⚡ 3-API WATERFALL BACKUP TELEMETRY (SPOT-CHECKS)</label>
            <div style={{ paddingLeft: '10px', marginTop: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                <div style={{ fontSize: '13px', color: 'var(--text-main)', fontWeight: 'bold' }}>
                  <span style={{ color: 'var(--text-muted)', fontWeight: 'normal' }}>Monthly Window:</span>{' '}
                  {monthStart} – {monthEnd}
                </div>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Auto-resets 1st of month ({lastMonthlyResetYm})
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
                {/* Tier 1: SerpApi */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '8px 10px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 800 }}>
                      1. 🔎 SerpApi{' '}
                      <span style={{ fontSize: '10px', color: waterfallStatus?.providers.serpapi.configured ? 'var(--success)' : 'var(--text-muted)' }}>
                        ({waterfallStatus?.providers.serpapi.configured ? 'LIVE KEY' : 'SANDBOX'})
                      </span>
                    </div>
                    <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                      250/mo • Resets 1st of month
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="number"
                      className="form-control"
                      min={0}
                      max={APP_CONFIG.SERPAPI_MONTHLY_LIMIT}
                      value={serpInput}
                      onChange={(e) => setSerpInput(Math.max(0, parseInt(e.target.value, 10) || 0))}
                      style={{ width: '68px', textAlign: 'center', height: '30px', padding: '2px 6px' }}
                    />
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      / {APP_CONFIG.SERPAPI_MONTHLY_LIMIT}
                    </span>
                  </div>
                </div>

                {/* Tier 2: Scrappa */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '8px 10px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 800 }}>
                      2. 🕷️ Scrappa{' '}
                      <span style={{ fontSize: '10px', color: waterfallStatus?.providers.scrappa.configured ? 'var(--success)' : 'var(--text-muted)' }}>
                        ({waterfallStatus?.providers.scrappa.configured ? 'LIVE KEY' : 'SANDBOX'})
                      </span>
                    </div>
                    <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                      500/mo • Auto-rollover from SerpApi • Resets 1st
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="number"
                      className="form-control"
                      min={0}
                      max={APP_CONFIG.SCRAPPA_MONTHLY_LIMIT}
                      value={scrappaInput}
                      onChange={(e) => setScrappaInput(Math.max(0, parseInt(e.target.value, 10) || 0))}
                      style={{ width: '68px', textAlign: 'center', height: '30px', padding: '2px 6px' }}
                    />
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      / {APP_CONFIG.SCRAPPA_MONTHLY_LIMIT}
                    </span>
                  </div>
                </div>

                {/* Tier 3: Ignav Rainy-Day Reserve */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '8px 10px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 800 }}>
                      3. ☔ Ignav Reserve{' '}
                      <span style={{ fontSize: '10px', color: waterfallStatus?.providers.ignav.configured ? 'var(--warning)' : 'var(--text-muted)' }}>
                        ({waterfallStatus?.providers.ignav.configured ? 'LIVE KEY' : 'SANDBOX'})
                      </span>
                    </div>
                    <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                      1,000 one-time • Never resets • Explicit guard
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="number"
                      className="form-control"
                      min={0}
                      max={APP_CONFIG.IGNAV_RESERVE_LIMIT}
                      value={ignavInput}
                      onChange={(e) => setIgnavInput(Math.max(0, parseInt(e.target.value, 10) || 0))}
                      style={{ width: '68px', textAlign: 'center', height: '30px', padding: '2px 6px' }}
                    />
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      / {APP_CONFIG.IGNAV_RESERVE_LIMIT}
                    </span>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ padding: '4px 9px', fontSize: '11px' }}
                  onClick={() => {
                    setSerpInput(0);
                    setScrappaInput(0);
                  }}
                  title="Reset recurring monthly SerpApi & Scrappa counters to 0"
                >
                  RESET MONTHLY (0)
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ padding: '4px 9px', fontSize: '11px' }}
                  onClick={onOpenOverride}
                >
                  QUICK EDIT
                </button>
              </div>
            </div>
          </div>

          <hr style={{ border: 0, borderTop: '1px solid var(--border)' }} />

          {/* SECTION 3: FAIL-SAFE SHIELD */}
          <div className="form-group">
            <label>🛡️ FAIL-SAFE HARD LOCK (3-API BACKUP POOL)</label>
            <div style={{ paddingLeft: '10px', marginTop: '8px' }}>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  fontSize: '14px',
                  color: 'var(--text-main)',
                  textTransform: 'none',
                }}
              >
                <input
                  type="checkbox"
                  checked={shieldEnabled}
                  onChange={(e) => setShieldEnabled(e.target.checked)}
                />{' '}
                Enable Fetch Shield
              </label>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                Safety tripwire: Automatically halts recurring live API spot-checks when the monthly pool threshold is hit. Never blocks $0 G-Agent Sync.
              </div>
              <div className="form-row" style={{ marginTop: '10px', alignItems: 'center' }}>
                <input
                  type="number"
                  className="form-control"
                  id="input-lock-threshold"
                  min="1"
                  max="9999"
                  value={threshold}
                  onChange={(e) => setThreshold(parseInt(e.target.value, 10) || 0)}
                  style={{ maxWidth: '90px', textAlign: 'center' }}
                />
                <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                  Monthly Pool Cap ({shieldPct}% of {maxFetches})
                </span>
              </div>
              <div
                style={{ fontSize: '13px', color: statusColor, marginTop: '10px' }}
                id="ui-settings-shield-status"
              >
                {statusText}
              </div>
            </div>
          </div>

          <hr style={{ border: 0, borderTop: '1px solid var(--border)' }} />

          {/* SECTION 3.5: MY AIRLINE BAG PERKS (CREDIT CARDS) */}
          <div className="form-group">
            <label>💳 MY AIRLINE BAG PERKS (CREDIT CARDS)</label>
            <div style={{ paddingLeft: '10px', marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                Applies free checked bags in Tikimetry &amp; Offer Rankings when <strong>💳 Card Perks</strong> is ON. Matches the <strong>operating airline</strong> only (codeshare-safe).
              </div>

              {perksInput.length === 0 ? (
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 'var(--radius)',
                    background: 'var(--bg-input)',
                    border: '1px dashed var(--border)',
                    fontSize: '11.5px',
                    color: 'var(--text-muted)',
                  }}
                >
                  No airline credit card bag perks configured yet. Add one below!
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {perksInput.map((perk) => (
                    <div
                      key={perk.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        padding: '8px 10px',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-main)' }}>
                          💳 {perk.cardName}{' '}
                          <span
                            style={{
                              fontSize: '10px',
                              fontFamily: 'monospace',
                              padding: '1px 5px',
                              borderRadius: '4px',
                              background: 'rgba(16, 185, 129, 0.16)',
                              color: 'var(--success)',
                              border: '1px solid rgba(16, 185, 129, 0.3)',
                              marginLeft: '4px',
                            }}
                          >
                            {perk.airlineCode} operated
                          </span>
                        </div>
                        <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          {perk.freeBags} free checked bag{perk.freeBags > 1 ? 's' : ''} per passenger
                        </div>
                      </div>
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => setPerksInput((prev) => prev.filter((p) => p.id !== perk.id))}
                        style={{ padding: '3px 8px', fontSize: '10.5px', color: 'var(--danger)' }}
                        title="Remove card perk"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Quick Add Card Perk Row */}
              <div
                style={{
                  display: 'flex',
                  gap: '6px',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  marginTop: '2px',
                }}
              >
                <input
                  type="text"
                  className="form-control"
                  placeholder="Card name (e.g. Aeroplan Visa)"
                  value={newPerkCard}
                  maxLength={60}
                  onChange={(e) => setNewPerkCard(e.target.value)}
                  style={{ flex: '1 1 160px', height: '32px', fontSize: '11.5px', padding: '4px 8px' }}
                />
                <input
                  type="text"
                  className="form-control"
                  placeholder="IATA (AC)"
                  value={newPerkAirline}
                  maxLength={2}
                  onChange={(e) => setNewPerkAirline(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  style={{ width: '74px', height: '32px', fontSize: '11.5px', textAlign: 'center', fontFamily: 'monospace', padding: '4px 6px' }}
                />
                <select
                  className="form-control"
                  value={newPerkBags}
                  onChange={(e) => setNewPerkBags(Number(e.target.value) || 1)}
                  style={{ width: '92px', height: '32px', fontSize: '11.5px', padding: '4px 6px' }}
                >
                  <option value={1}>1 Free Bag</option>
                  <option value={2}>2 Free Bags</option>
                </select>
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={!newPerkCard.trim() || newPerkAirline.trim().length !== 2}
                  onClick={() => {
                    const card = newPerkCard.trim().slice(0, 60);
                    const code = newPerkAirline.trim().toUpperCase().slice(0, 2);
                    if (!card || code.length !== 2) return;
                    setPerksInput((prev) => [
                      ...prev,
                      {
                        id: `perk_${code.toLowerCase()}_${Date.now()}`,
                        cardName: card,
                        airlineCode: code,
                        freeBags: newPerkBags,
                      },
                    ]);
                    setNewPerkCard('');
                    setNewPerkAirline('');
                    setNewPerkBags(1);
                  }}
                  style={{ height: '32px', padding: '0 10px', fontSize: '11px', fontWeight: 800 }}
                >
                  + Add
                </button>
              </div>
            </div>
          </div>

          <hr style={{ border: 0, borderTop: '1px solid var(--border)' }} />

          {/* SECTION 4: AEROFLUX */}
          <div className="form-group">
            <label>AEROFLUX</label>
            <div style={{ paddingLeft: '10px', marginTop: '8px' }}>
              <div style={{ fontSize: '13px', color: 'var(--text-main)', marginBottom: '8px' }}>
                Calendar surge modeling and regional holiday intelligence matrix.
              </div>
              <button
                type="button"
                className="secondary-btn"
                id="btn-aeroflux-holidays"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  padding: '6px 14px',
                  fontWeight: 'bold',
                }}
                onClick={() => setIsHolidaysModalOpen(true)}
              >
                📅 Holidays
              </button>
            </div>
          </div>

          <hr style={{ border: 0, borderTop: '1px solid var(--border)' }} />

          {/* SECTION 5: DEVELOPER'S MODE */}
          <div className="form-group">
            <label>🛠️ DEVELOPER&apos;S MODE</label>
            <div style={{ paddingLeft: '10px', marginTop: '8px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  padding: '10px 12px',
                  background: 'var(--bg-input)',
                  border: isDeveloperMode ? '1px solid var(--accent)' : '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)' }}>
                    Enable Developer&apos;s Mode
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', lineHeight: 1.4 }}>
                    Adds the 🌱 Seed QA Sandbox route (non-archiveable) and shows the 🌀 Fauxrecast button in the header.
                  </div>
                </div>
                <button
                  type="button"
                  id="toggle-developer-mode"
                  role="switch"
                  aria-checked={isDeveloperMode}
                  aria-label="Toggle Developer's Mode"
                  onClick={() => onToggleDeveloperMode(!isDeveloperMode)}
                  style={{
                    position: 'relative',
                    width: '46px',
                    height: '26px',
                    borderRadius: '13px',
                    border: isDeveloperMode ? '1px solid var(--accent)' : '1px solid var(--border)',
                    background: isDeveloperMode ? 'var(--accent)' : 'var(--bg-surface)',
                    cursor: 'pointer',
                    flexShrink: 0,
                    padding: 0,
                    transition: 'background 0.2s ease, border-color 0.2s ease',
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      top: '2px',
                      left: isDeveloperMode ? '22px' : '2px',
                      width: '20px',
                      height: '20px',
                      borderRadius: '50%',
                      background: isDeveloperMode ? 'var(--bg-base)' : 'var(--text-muted)',
                      transition: 'left 0.2s ease, background 0.2s ease',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.35)',
                    }}
                  />
                </button>
              </div>
            </div>
          </div>
            </>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button className="secondary-btn" onClick={onClose}>
            CLOSE
          </button>
          <button
            className="primary-btn"
            onClick={() =>
              onSave({
                lockThreshold: Math.max(1, threshold || 700),
                isShieldEnabled: shieldEnabled,
                serpapiFetches: Math.max(0, serpInput || 0),
                scrappaFetches: Math.max(0, scrappaInput || 0),
                ignavFetches: Math.max(0, ignavInput || 0),
                gAgentPoohtraxId: poohtraxIdInput.trim(),
                gAgentGrottoId: grottoIdInput.trim(),
                airlineBagPerks: perksInput,
              })
            }
          >
            SAVE
          </button>
        </div>
      </div>

      <AeroFluxHolidaysModal
        isOpen={isHolidaysModalOpen}
        onClose={() => setIsHolidaysModalOpen(false)}
      />
    </div>
  );
};
