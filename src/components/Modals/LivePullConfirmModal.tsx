import React from 'react';
import { Route, CabinClass, CacheCheckInfo } from '../../types';

interface LivePullConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  route: Route;
  activeCabin: CabinClass;
  apiFetches: number;
  maxFetches: number;
  isShieldEnabled: boolean;
  lockThreshold: number;
  isLoading: boolean;
  serverMode: 'live' | 'fixture' | 'offline';
  cacheInfo: CacheCheckInfo | null;
  forceRefresh: boolean;
  onToggleForceRefresh: (val: boolean) => void;
  fullMarketCapture: boolean;
  onToggleFullMarketCapture: (val: boolean) => void;
}

export const LivePullConfirmModal: React.FC<LivePullConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  route,
  activeCabin,
  apiFetches,
  maxFetches,
  isShieldEnabled,
  lockThreshold,
  isLoading,
  serverMode,
  cacheInfo,
  forceRefresh,
  onToggleForceRefresh,
  fullMarketCapture,
  onToggleFullMarketCapture,
}) => {
  if (!isOpen) return null;

  const shieldPct = maxFetches > 0 ? Number(((lockThreshold / maxFetches) * 100).toFixed(1)) : 0;
  const isLiveMode = serverMode === 'live';
  const isCacheWarm = Boolean(cacheInfo?.hit);
  const willBurnCredit = isLiveMode && (!isCacheWarm || forceRefresh);
  const isLocked = willBurnCredit && isShieldEnabled && apiFetches >= lockThreshold;
  const remainingCalls = Math.max(0, maxFetches - apiFetches);

  const ageMins = cacheInfo?.ageSeconds !== undefined ? Math.max(0, Math.floor(cacheInfo.ageSeconds / 60)) : 0;
  const expiresMins =
    cacheInfo?.expiresInSeconds !== undefined ? Math.max(1, Math.ceil(cacheInfo.expiresInSeconds / 60)) : 15;

  return (
    <div className="modal-overlay" style={{ display: 'flex' }} onClick={onClose}>
      <div
        className="modal-content"
        id="modal-live-pull-confirm"
        style={{ maxWidth: '460px', padding: '18px 22px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ marginBottom: '14px' }}>
          <h2 style={{ fontSize: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>📡</span> {isLiveMode ? 'Live Market Fare Pull (Ignav)' : 'Fixture Sandbox Pull (Ignav)'}
          </h2>
          <button className="secondary-btn" onClick={onClose} style={{ padding: '2px 8px' }}>
            ✕
          </button>
        </div>

        {/* Route Snapshot Card */}
        <div
          style={{
            background: 'var(--bg-input)',
            padding: '12px 14px',
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontWeight: 'bold', fontSize: '15px', color: 'var(--text-main)' }}>
              {route.origin} ➔ {route.dest}
            </span>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 'bold',
                textTransform: 'uppercase',
                background: 'var(--accent-glow)',
                color: 'var(--accent)',
                padding: '2px 8px',
                borderRadius: '10px',
              }}
            >
              💺 {activeCabin}
            </span>
          </div>

          <div style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            <span>🛫 {route.depDate || 'Unspecified Date'}</span>
            {route.retDate && route.tripType !== 'one-way' && <span>🛬 {route.retDate}</span>}
            <span>
              👤 {route.pax}A
              {route.children ? ` + ${route.children}C` : ''}
              {route.infantsInSeat ? ` + ${route.infantsInSeat}IS` : ''}
              {route.infantsOnLap ? ` + ${route.infantsOnLap}IL` : ''}
            </span>
            <span>🛑 {route.stopFilter === 'nonstop' ? 'Nonstop' : route.stopFilter === '1stop' ? '≤1 Stop' : 'Any Stops'}</span>
            {route.checkedBags ? <span>🧳 {route.checkedBags} Checked</span> : null}
          </div>
          {((route.airlines && route.airlines.length > 0) ||
            (route.excludedAirlines && route.excludedAirlines.length > 0)) && (
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '6px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {route.airlines && route.airlines.length > 0 && (
                <span>✈️ Preferred: <strong>{route.airlines.join(', ')}</strong></span>
              )}
              {route.excludedAirlines && route.excludedAirlines.length > 0 && (
                <span>🚫 Excluded: <strong>{route.excludedAirlines.join(', ')}</strong></span>
              )}
            </div>
          )}
        </div>

        {/* Token Shield Meter Card */}
        <div
          style={{
            background: 'var(--bg-surface)',
            border: isLocked
              ? '1px solid var(--danger)'
              : willBurnCredit
              ? '1px solid var(--warning)'
              : '1px solid var(--border)',
            padding: '12px',
            borderRadius: 'var(--radius)',
            marginBottom: '12px',
            fontSize: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
            <span style={{ color: 'var(--text-muted)' }}>Token Meter Balance:</span>
            <span style={{ fontWeight: 'bold', color: isLocked ? 'var(--danger)' : 'var(--success)' }}>
              {apiFetches} / {maxFetches} Used ({remainingCalls} Remaining)
            </span>
          </div>

          <div
            style={{
              width: '100%',
              height: '6px',
              background: 'var(--bg-input)',
              borderRadius: '4px',
              overflow: 'hidden',
              marginBottom: '10px',
            }}
          >
            <div
              style={{
                width: `${Math.min(100, (apiFetches / maxFetches) * 100)}%`,
                height: '100%',
                background: isLocked ? 'var(--danger)' : 'var(--accent)',
                transition: 'width 0.3s ease',
              }}
            />
          </div>

          {/* Real Server Posture Banner */}
          <p style={{ margin: 0, fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: '1.45' }}>
            {isLocked ? (
              <span style={{ color: 'var(--danger)', fontWeight: 'bold' }}>
                🔒 Shield Circuit Breaker Active ({shieldPct}% threshold reached). Live pull blocked to protect remaining tokens.
              </span>
            ) : serverMode === 'offline' ? (
              <span style={{ color: 'var(--danger)', fontWeight: 'bold' }}>
                🔴 Backend Proxy Unreachable. Check server status before pulling.
              </span>
            ) : isLiveMode && isCacheWarm && !forceRefresh ? (
              <span style={{ color: 'var(--success)' }}>
                🧊 <strong>15-Min Cooldown Cache Active:</strong> Cached {ageMins === 0 ? '<1m' : `${ageMins}m`} ago (expires in ~{expiresMins}m). Pulling now costs <strong>0 credits</strong>.
              </span>
            ) : isLiveMode ? (
              <span style={{ color: 'var(--warning)' }}>
                ⚡ <strong>Live Ignav Armed:</strong> Executing this search consumes <strong>1 Ignav credit</strong> on HTTP 200 and archives Best + Top 5 offers.
              </span>
            ) : (
              <span>
                🧪 <strong>Fixture Sandbox Active:</strong> No <code>IGNAV_API_KEY</code> detected (<strong>0 credits burned</strong>). Exercises full Top-5 extraction and vault archiving safely.
              </span>
            )}
          </p>

          {/* Proposal #4: Full-Market Capture Toggle (Default ON) */}
          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              marginTop: '10px',
              paddingTop: '8px',
              borderTop: '1px solid var(--border)',
              fontSize: '11.5px',
              color: 'var(--text-main)',
              cursor: 'pointer',
              textTransform: 'none',
              lineHeight: 1.35,
            }}
          >
            <input
              type="checkbox"
              id="chk-full-market-capture"
              checked={fullMarketCapture}
              onChange={(e) => onToggleFullMarketCapture(e.target.checked)}
              style={{ marginTop: '2px' }}
            />
            <span>
              <strong>🪙 Full-Market Capture (Maximize Token Value)</strong>
              <span style={{ display: 'block', fontSize: '10.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                {fullMarketCapture
                  ? '1 credit archives ALL carriers & stops to Scrooge Grotto; your trip still displays your preferred carriers/stops.'
                  : 'Strict mode: sends your airline & stop filters upstream (narrows Scrooge Grotto carrier data).'}
              </span>
            </span>
          </label>

          {/* Cooldown Cache Manual Bypass Toggle */}
          {isCacheWarm && (
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginTop: '8px',
                paddingTop: '8px',
                borderTop: '1px solid var(--border)',
                fontSize: '11.5px',
                color: 'var(--text-main)',
                cursor: 'pointer',
                textTransform: 'none',
              }}
            >
              <input
                type="checkbox"
                id="chk-bypass-cooldown-cache"
                checked={forceRefresh}
                onChange={(e) => onToggleForceRefresh(e.target.checked)}
              />
              <span>
                Bypass 15-min cooldown cache {isLiveMode ? '(burns 1 live credit)' : '(refresh sandbox fixture)'}
              </span>
            </label>
          )}
        </div>

        {/* Modal Actions */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button
            type="button"
            className="secondary-btn"
            onClick={onClose}
            disabled={isLoading}
            style={{ padding: '8px 14px', fontSize: '12px' }}
          >
            Cancel
          </button>
          <button
            type="button"
            className="primary-btn"
            id="btn-confirm-live-pull"
            onClick={onConfirm}
            disabled={isLocked || isLoading || serverMode === 'offline'}
            style={{
              padding: '8px 18px',
              fontSize: '12px',
              fontWeight: 'bold',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            {isLoading
              ? '📡 Fetching Offers...'
              : willBurnCredit
              ? '⚡ Pull Live Fare (1 Credit)'
              : isCacheWarm
              ? '🧊 Load Cached Pull (0 Credits)'
              : '🧪 Run Sandbox Pull (0 Credits)'}
          </button>
        </div>
      </div>
    </div>
  );
};
