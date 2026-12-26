import React from 'react';
import {
  Route,
  CabinClass,
  CacheCheckInfo,
  ProviderPreference,
  WaterfallStatusInfo,
} from '../../types';
import { APP_CONFIG } from '../../config';
import { isSeedRoute } from '../../engine/aeroflux';
import { formatCabinDisplay } from '../../engine/cabins';

interface LivePullConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  route: Route;
  activeCabin: CabinClass;
  serpapiFetches: number;
  scrappaFetches: number;
  ignavFetches: number;
  maxFetches: number;
  isShieldEnabled: boolean;
  lockThreshold: number;
  isLoading: boolean;
  waterfallStatus: WaterfallStatusInfo | null;
  preferredProvider: ProviderPreference;
  onChangePreferredProvider: (val: ProviderPreference) => void;
  allowIgnavReserve: boolean;
  onToggleAllowIgnavReserve: (val: boolean) => void;
  cacheInfo: CacheCheckInfo | null;
  forceRefresh: boolean;
  onToggleForceRefresh: (val: boolean) => void;
  fullMarketCapture: boolean;
  onToggleFullMarketCapture: (val: boolean) => void;
}

const PROVIDER_LABELS: Record<ProviderPreference, string> = {
  auto: 'Auto Waterfall (SerpApi ➔ Scrappa)',
  serpapi: '🔎 SerpApi (250/mo)',
  scrappa: '🕷️ Scrappa (500/mo)',
  ignav: '☔ Ignav Rainy-Day Reserve (1,000 one-time)',
};

export const LivePullConfirmModal: React.FC<LivePullConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  route,
  activeCabin,
  serpapiFetches,
  scrappaFetches,
  ignavFetches,
  maxFetches,
  isShieldEnabled,
  lockThreshold,
  isLoading,
  waterfallStatus,
  preferredProvider,
  onChangePreferredProvider,
  allowIgnavReserve,
  onToggleAllowIgnavReserve,
  cacheInfo,
  forceRefresh,
  onToggleForceRefresh,
  fullMarketCapture,
  onToggleFullMarketCapture,
}) => {
  if (!isOpen) return null;

  const isSeed = isSeedRoute(route);
  const recurringUsed = serpapiFetches + scrappaFetches;
  const serpRem = Math.max(0, APP_CONFIG.SERPAPI_MONTHLY_LIMIT - serpapiFetches);
  const scrappaRem = Math.max(0, APP_CONFIG.SCRAPPA_MONTHLY_LIMIT - scrappaFetches);
  const ignavRem = Math.max(0, APP_CONFIG.IGNAV_RESERVE_LIMIT - ignavFetches);

  // Determine effective provider that will execute
  const resolvedProvider =
    cacheInfo?.provider ||
    (preferredProvider !== 'auto'
      ? preferredProvider
      : waterfallStatus?.activeBackupProvider || 'serpapi');

  const providerStatus = waterfallStatus?.providers?.[resolvedProvider];
  const isLiveMode = Boolean(providerStatus?.configured);
  const isCacheWarm = Boolean(cacheInfo?.hit);
  const willBurnCredit = isLiveMode && (!isCacheWarm || forceRefresh);

  // Ignav Rainy-Day Reserve Guard (never spends silently!)
  const needsIgnavApproval =
    isLiveMode &&
    resolvedProvider === 'ignav' &&
    willBurnCredit &&
    !allowIgnavReserve;

  const shieldPct = maxFetches > 0 ? Number(((lockThreshold / maxFetches) * 100).toFixed(1)) : 0;
  const isLocked =
    willBurnCredit &&
    resolvedProvider !== 'ignav' &&
    isShieldEnabled &&
    recurringUsed >= lockThreshold;

  const ageMins =
    cacheInfo?.ageSeconds !== undefined ? Math.max(0, Math.floor(cacheInfo.ageSeconds / 60)) : 0;
  const expiresMins =
    cacheInfo?.expiresInSeconds !== undefined
      ? Math.max(1, Math.ceil(cacheInfo.expiresInSeconds / 60))
      : 15;

  const providerDisplayName =
    resolvedProvider === 'serpapi'
      ? 'SerpApi'
      : resolvedProvider === 'scrappa'
        ? 'Scrappa'
        : 'Ignav Reserve';

  return (
    <div className="modal-overlay" style={{ display: 'flex' }} onClick={onClose}>
      <div
        className="modal-content"
        id="modal-live-pull-confirm"
        style={{ maxWidth: '500px', padding: '18px 22px', maxHeight: '92vh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ marginBottom: '12px' }}>
          <h2 style={{ fontSize: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>📡</span>{' '}
            {isLiveMode
              ? `Live Spot-Check (${providerDisplayName})`
              : `Sandbox Spot-Check (${providerDisplayName})`}
          </h2>
          <button className="secondary-btn" onClick={onClose} style={{ padding: '2px 8px' }}>
            ✕
          </button>
        </div>

        {/* Notice for Seed QA Sandbox Route */}
        {isSeed && (
          <div
            style={{
              background: 'rgba(139, 92, 246, 0.10)',
              border: '1px solid rgba(139, 92, 246, 0.35)',
              borderRadius: 'var(--radius)',
              padding: '8px 10px',
              fontSize: '11.5px',
              color: 'var(--text-main)',
              marginBottom: '10px',
            }}
          >
            🌱 <strong>Seed QA Sandbox (Not Archiveable):</strong> Hunnys update this test route locally and are never archived to Scrooge Grotto.
          </div>
        )}

        {/* Gentle reminder if Pooh is already G-Agent tracked */}
        {!isSeed && route.trackingSource === 'agent' && (
          <div
            style={{
              background: 'rgba(16, 185, 129, 0.10)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              borderRadius: 'var(--radius)',
              padding: '8px 10px',
              fontSize: '11.5px',
              color: 'var(--text-main)',
              marginBottom: '10px',
            }}
          >
            🤖 <strong>G-Agent Primary Active:</strong> This Pooh already gets $0 daily Hunnys from POOHTRAX. Use this only for an instant mid-day API spot-check.
          </div>
        )}

        {/* Route Snapshot Card */}
        <div
          style={{
            background: 'var(--bg-input)',
            padding: '10px 12px',
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            marginBottom: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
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
              {formatCabinDisplay(activeCabin)}
            </span>
          </div>

          <div style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            <span>🛫 {route.depDate || 'Unspecified Date'}</span>
            {route.retDate && route.tripType !== 'one-way' && <span>🛬 {route.retDate}</span>}
            <span>👤 {route.pax}A</span>
            <span>🛑 {route.stopFilter === 'nonstop' ? 'Nonstop' : route.stopFilter === '1stop' ? '≤1 Stop' : 'Any Stops'}</span>
          </div>
        </div>

        {/* Provider Selector */}
        <div style={{ marginBottom: '12px' }}>
          <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', display: 'block', marginBottom: '5px' }}>
            3-API WATERFALL PROVIDER ROUTE
          </label>
          <select
            className="form-control"
            value={preferredProvider}
            onChange={(e) => onChangePreferredProvider(e.target.value as ProviderPreference)}
            style={{ fontSize: '12px', fontWeight: 700 }}
          >
            {(Object.keys(PROVIDER_LABELS) as ProviderPreference[]).map((p) => (
              <option key={p} value={p}>
                {PROVIDER_LABELS[p]}
              </option>
            ))}
          </select>
        </div>

        {/* 3-Tier Balance Strip */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '6px',
            marginBottom: '12px',
            fontSize: '11px',
          }}
        >
          <div
            style={{
              background: 'var(--bg-input)',
              padding: '7px',
              borderRadius: 'var(--radius)',
              border: resolvedProvider === 'serpapi' ? '1px solid var(--accent)' : '1px solid var(--border)',
              textAlign: 'center',
            }}
          >
            <div style={{ fontWeight: 800 }}>🔎 SerpApi</div>
            <div style={{ color: 'var(--success)', fontWeight: 700 }}>{serpRem}/{APP_CONFIG.SERPAPI_MONTHLY_LIMIT} left</div>
            <div style={{ fontSize: '9.5px', color: 'var(--text-muted)' }}>
              {waterfallStatus?.providers.serpapi.configured ? 'Live' : 'Sandbox'}
            </div>
          </div>
          <div
            style={{
              background: 'var(--bg-input)',
              padding: '7px',
              borderRadius: 'var(--radius)',
              border: resolvedProvider === 'scrappa' ? '1px solid var(--accent)' : '1px solid var(--border)',
              textAlign: 'center',
            }}
          >
            <div style={{ fontWeight: 800 }}>🕷️ Scrappa</div>
            <div style={{ color: 'var(--success)', fontWeight: 700 }}>{scrappaRem}/{APP_CONFIG.SCRAPPA_MONTHLY_LIMIT} left</div>
            <div style={{ fontSize: '9.5px', color: 'var(--text-muted)' }}>
              {waterfallStatus?.providers.scrappa.configured ? 'Live' : 'Sandbox'}
            </div>
          </div>
          <div
            style={{
              background: 'var(--bg-input)',
              padding: '7px',
              borderRadius: 'var(--radius)',
              border: resolvedProvider === 'ignav' ? '1px solid var(--warning)' : '1px solid var(--border)',
              textAlign: 'center',
            }}
          >
            <div style={{ fontWeight: 800 }}>☔ Ignav</div>
            <div style={{ color: 'var(--warning)', fontWeight: 700 }}>{ignavRem}/{APP_CONFIG.IGNAV_RESERVE_LIMIT} left</div>
            <div style={{ fontSize: '9.5px', color: 'var(--text-muted)' }}>
              {waterfallStatus?.providers.ignav.configured ? 'Reserve' : 'Sandbox'}
            </div>
          </div>
        </div>

        {/* Status & Guards Box */}
        <div
          style={{
            background: 'var(--bg-surface)',
            border: isLocked || needsIgnavApproval
              ? '1px solid var(--danger)'
              : willBurnCredit
                ? '1px solid var(--warning)'
                : '1px solid var(--border)',
            padding: '11px',
            borderRadius: 'var(--radius)',
            marginBottom: '12px',
            fontSize: '12px',
          }}
        >
          <p style={{ margin: 0, fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: '1.45' }}>
            {isLocked ? (
              <span style={{ color: 'var(--danger)', fontWeight: 'bold' }}>
                🔒 Shield Circuit Breaker Active ({shieldPct}% monthly pool reached). Live Hunny blocked.
              </span>
            ) : isLiveMode && isCacheWarm && !forceRefresh ? (
              <span style={{ color: 'var(--success)' }}>
                🧊 <strong>15-Min Cooldown Cache Active:</strong> Cached {ageMins === 0 ? '<1m' : `${ageMins}m`} ago (expires in ~{expiresMins}m). Pulling now costs <strong>0 credits</strong>.
              </span>
            ) : isLiveMode ? (
              <span style={{ color: 'var(--warning)' }}>
                ⚡ <strong>Live {providerDisplayName} Armed:</strong> Consumes <strong>1 credit</strong> on HTTP 200
                {isSeed
                  ? ' (Seed test only — not archived to Scrooge Grotto).'
                  : ' and archives Best + Top 5 offers to Scrooge Grotto.'}
              </span>
            ) : (
              <span>
                🧪 <strong>{providerDisplayName} Sandbox Active:</strong> No live API key detected for {providerDisplayName} (<strong>0 credits burned</strong>).{' '}
                {isSeed
                  ? 'Updates Seed locally for testing (never archived to Scrooge Grotto).'
                  : 'Exercises full normalization & Scrooge Grotto archiving safely.'}
              </span>
            )}
          </p>

          {/* Mandatory Ignav Rainy-Day Reserve Guard */}
          {resolvedProvider === 'ignav' && isLiveMode && (
            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
                marginTop: '10px',
                padding: '8px',
                borderRadius: 'var(--radius)',
                background: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.45)',
                fontSize: '11.5px',
                color: 'var(--text-main)',
                cursor: 'pointer',
                textTransform: 'none',
              }}
            >
              <input
                type="checkbox"
                id="chk-approve-ignav-reserve"
                checked={allowIgnavReserve}
                onChange={(e) => onToggleAllowIgnavReserve(e.target.checked)}
                style={{ marginTop: '2px' }}
              />
              <span>
                <strong>☔ Approve Ignav Rainy-Day Reserve</strong>
                <span style={{ display: 'block', fontSize: '10.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  Ignav tokens are one-time and never reset monthly. Check to confirm spending 1 reserve token.
                </span>
              </span>
            </label>
          )}

          {/* Full-Market Capture Toggle (only for archiveable routes) */}
          {!isSeed && (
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
                <strong>🪙 Full-Market Capture (Maximize Credit Value)</strong>
                <span style={{ display: 'block', fontSize: '10.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  {fullMarketCapture
                    ? '1 credit archives ALL carriers & stops to Scrooge Grotto; your trip still shows preferred filters.'
                    : 'Strict mode: sends your airline & stop filters upstream.'}
                </span>
              </span>
            </label>
          )}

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

        {/* Actions */}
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
            disabled={isLocked || needsIgnavApproval || isLoading}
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
              : needsIgnavApproval
                ? '🔒 Approve Ignav Reserve First'
                : willBurnCredit
                  ? `⚡ Pull via ${providerDisplayName} (1 Credit)`
                  : isCacheWarm
                    ? '🧊 Load Cached Hunny (0 Credits)'
                    : `🧪 Sandbox Hunny via ${providerDisplayName} (0 Credits)`}
          </button>
        </div>
      </div>
    </div>
  );
};
