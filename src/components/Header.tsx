import React from 'react';
import { APP_CONFIG } from '../config';
import { GAgentHealthInfo, WaterfallStatusInfo } from '../types';

interface HeaderProps {
  apiFetches: number;
  serpapiFetches: number;
  scrappaFetches: number;
  ignavFetches: number;
  maxFetches: number;
  isShieldEnabled: boolean;
  lockThreshold: number;
  onOpenVault?: () => void;
  onOpenFareLadders?: () => void;
  onOpenGAgentSync?: () => void;
  onOpenTheme: () => void;
  onOpenSettings: () => void;
  onShuffleQA: () => void;
  onAddFlight: () => void;
  hasActiveRoute: boolean;
  isDeveloperMode?: boolean;
  isActiveRouteSeed?: boolean;
  activeTripsCount?: number;
  activePoohPullsCount?: number;
  activePoohQuotesCount?: number;
  agentTripsCount?: number;
  apiTripsCount?: number;
  maxMonitors?: number;
  dbStatus?: 'connected' | 'checking' | 'disconnected';
  lastDbSync?: string;
  archiveCount?: number | null;
  scroogedTripsCount?: number;
  scroogedPullsCount?: number;
  scroogedQuotesCount?: number;
  tronminalSynced?: boolean;
  onSyncCloud?: () => void;
  gAgentHealth?: GAgentHealthInfo;
  waterfallStatus?: WaterfallStatusInfo | null;
}

export const Header: React.FC<HeaderProps> = ({
  apiFetches,
  serpapiFetches,
  scrappaFetches,
  ignavFetches,
  maxFetches,
  isShieldEnabled,
  lockThreshold,
  onOpenVault,
  onOpenFareLadders,
  onOpenGAgentSync,
  onOpenTheme,
  onOpenSettings,
  onShuffleQA,
  onAddFlight,
  hasActiveRoute,
  isDeveloperMode = false,
  isActiveRouteSeed = false,
  activeTripsCount = 0,
  activePoohPullsCount = 0,
  activePoohQuotesCount = 0,
  agentTripsCount = 0,
  apiTripsCount = 0,
  maxMonitors = 10,
  dbStatus = 'connected',
  lastDbSync = 'Connecting...',
  archiveCount = null,
  scroogedTripsCount = 0,
  scroogedPullsCount = 0,
  scroogedQuotesCount = 0,
  tronminalSynced = false,
  onSyncCloud,
  gAgentHealth,
  waterfallStatus,
}) => {
  // 1. LIGHT #1: G-Agent Primary Default -> 3-API Waterfall Fallback
  const hasGAgentLink = Boolean(gAgentHealth && gAgentHealth.sheetId && gAgentHealth.status !== 'unlinked');
  const serpRem = Math.max(0, APP_CONFIG.SERPAPI_MONTHLY_LIMIT - serpapiFetches);
  const scrappaRem = Math.max(0, APP_CONFIG.SCRAPPA_MONTHLY_LIMIT - scrappaFetches);
  const ignavRem = Math.max(0, APP_CONFIG.IGNAV_RESERVE_LIMIT - ignavFetches);
  const recurringRemaining = Math.max(0, maxFetches - apiFetches);

  const formatStarCommandTimestamp = (iso: string): string => {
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
  };

  const ORANGE_ALERT_COLOR = '#f97316';
  const isGAgentUpdatesReady = Boolean(
    hasGAgentLink &&
      gAgentHealth &&
      gAgentHealth.status === 'updates_ready' &&
      gAgentHealth.pendingNewPulls > 0
  );

  const hasTraxRatio = Boolean(
    gAgentHealth &&
      typeof gAgentHealth.sheetTraxCount === 'number' &&
      gAgentHealth.sheetTraxCount > 0
  );
  const currentTrax = gAgentHealth?.currentTraxCount ?? 0;
  const sheetTrax = gAgentHealth?.sheetTraxCount ?? 0;
  const traxRatioText = hasTraxRatio
    ? ` (${currentTrax.toLocaleString()}/${sheetTrax.toLocaleString()})`
    : '';
  const pendingTraxDelta = gAgentHealth?.pendingNewTrax ?? 0;

  let light1Icon = '🟡';
  let light1Label = 'G-Agent Checking...';
  let light1LabelColor = 'var(--warning)';
  let light1Sub = 'Checking Sheet';
  let light1SubColor = 'var(--text-muted)';

  if (hasGAgentLink && gAgentHealth) {
    if (gAgentHealth.status === 'checking') {
      light1Icon = '🟡';
      light1Label = 'G-Agent Checking...';
      light1LabelColor = 'var(--warning)';
      light1Sub = 'Checking Sheet';
      light1SubColor = 'var(--warning)';
    } else if (gAgentHealth.status === 'offline') {
      light1Icon = '🔴';
      light1Label = 'G-Agent Offline';
      light1LabelColor = 'var(--danger)';
      light1Sub = 'Click to Retry / CSV';
      light1SubColor = 'var(--danger)';
    } else if (isGAgentUpdatesReady) {
      light1Icon = '🟠';
      light1Label =
        pendingTraxDelta > 0
          ? `G-Agent +${pendingTraxDelta.toLocaleString()} TRAX${traxRatioText}`
          : `G-Agent ${gAgentHealth.pendingNewPulls} ${
              gAgentHealth.pendingNewPulls === 1 ? 'Edit' : 'Edits'
            }${traxRatioText}`;
      light1LabelColor = ORANGE_ALERT_COLOR;
      light1Sub = gAgentHealth.checkedAt
        ? formatStarCommandTimestamp(gAgentHealth.checkedAt)
        : formatStarCommandTimestamp(new Date().toISOString());
      light1SubColor = ORANGE_ALERT_COLOR;
    } else {
      light1Icon = '🟢';
      light1Label = 'G-Agent Synced';
      light1LabelColor = 'var(--text-main)';
      light1Sub = gAgentHealth.latestPullAt
        ? formatStarCommandTimestamp(gAgentHealth.latestPullAt)
        : 'Up to Date';
      light1SubColor = 'var(--text-muted)';
    }
  } else {
    // Fallback to active 3-API waterfall tier if no Google Sheet ID is saved
    const activeTier = waterfallStatus?.activeBackupProvider || 'serpapi';
    const tierName =
      activeTier === 'serpapi' ? 'SerpApi' : activeTier === 'scrappa' ? 'Scrappa' : 'Ignav';
    const tierLive = Boolean(waterfallStatus?.providers?.[activeTier]?.configured);
    light1Icon = tierLive ? '🟢' : '🟡';
    light1Label = `${tierName}: ${tierLive ? 'Online' : 'Sandbox'}`;
    light1LabelColor = tierLive ? 'var(--text-main)' : 'var(--warning)';
    light1Sub = `${recurringRemaining}/${maxFetches} Left • ${tierLive ? 'Live' : 'Sandbox'}`;
    light1SubColor = tierLive ? 'var(--text-muted)' : 'var(--warning)';
  }

  // Multi-line 4-Tier Hover Tooltip
  const gAgentLine = hasGAgentLink && gAgentHealth
    ? `1. G-Agent: ${
        gAgentHealth.status === 'synced'
          ? `Synced${
              hasTraxRatio
                ? ` • ${currentTrax.toLocaleString()}/${sheetTrax.toLocaleString()} TRAX`
                : ''
            }`
          : isGAgentUpdatesReady
            ? pendingTraxDelta > 0
              ? `+${pendingTraxDelta.toLocaleString()} TRAX Ready${traxRatioText}`
              : `${gAgentHealth.pendingNewPulls} ${
                  gAgentHealth.pendingNewPulls === 1 ? 'Edit' : 'Edits'
                } Ready${traxRatioText}`
            : gAgentHealth.status === 'offline'
              ? `Offline (${gAgentHealth.error || 'Error'})`
              : 'Checking...'
      }${gAgentHealth.latencyMs ? ` • ${gAgentHealth.latencyMs}ms` : ''}`
    : '1. G-Agent: Not Linked (Configure in Settings)';

  const light1TooltipLines = [
    'Click to open the G-Agent Sync window!',
    '',
    gAgentLine,
    `2. SerpApi: ${serpRem}/${APP_CONFIG.SERPAPI_MONTHLY_LIMIT} per month${
      waterfallStatus?.providers.serpapi.configured ? ' (Live)' : ''
    }`,
    `3. Scrappa: ${scrappaRem}/${APP_CONFIG.SCRAPPA_MONTHLY_LIMIT} per month${
      waterfallStatus?.providers.scrappa.configured ? ' (Live)' : ''
    }`,
    `4. Ignav (Rainy Day): ${ignavRem}/${APP_CONFIG.IGNAV_RESERVE_LIMIT}${
      waterfallStatus?.providers.ignav.configured ? ' (Guarded)' : ''
    }`,
  ];

  // 2. LIGHT #2 & #3: 3-API Waterfall Flights Capacity & Fetch Shield
  // Only shown when running on the 3-API waterfall or tracking API flights (never shown for pure G-Agent)
  const isGAgentPrimaryActive = Boolean(
    hasGAgentLink && gAgentHealth && gAgentHealth.status !== 'offline'
  );
  const showApiTelemetry = !isGAgentPrimaryActive || apiTripsCount > 0;
  const freeSlots = Math.max(0, maxMonitors - apiTripsCount);
  const capacityPct = maxMonitors > 0 ? (apiTripsCount / maxMonitors) * 100 : 0;

  let flightsIcon = '🟢';
  const flightsLabel = `Flights: ${apiTripsCount}/${maxMonitors}`;
  let flightsColor = 'var(--text-main)';

  if (apiTripsCount >= maxMonitors && maxMonitors > 0) {
    flightsIcon = '🔴';
    flightsColor = 'var(--danger)';
  } else if (freeSlots <= 2 || capacityPct >= 80) {
    flightsIcon = '🟡';
    flightsColor = 'var(--warning)';
  }

  const flightsTooltip = [
    `3-API Waterfall Flights: ${apiTripsCount}/${maxMonitors} monthly slots`,
    `Available API Slots: ${freeSlots}`,
  ].join('\n');

  // 3. LIGHT #3: Fetch Shield (Guards 3-API Waterfall monthly backup pool)
  const shieldPct = maxFetches > 0 ? Number(((lockThreshold / maxFetches) * 100).toFixed(1)) : 0;
  let shieldIcon = '🟢';
  let shieldSub = 'SHIELDS AT THE READY';
  let shieldColor = 'var(--text-muted)';

  if (!isShieldEnabled || apiFetches >= lockThreshold) {
    shieldIcon = '🔴';
    shieldSub = 'RED ALERT';
    shieldColor = 'var(--danger)';
  } else if (apiFetches >= lockThreshold - maxFetches * 0.1) {
    shieldIcon = '🟡';
    shieldSub = 'SHIELDS WEAKENING';
    shieldColor = 'var(--warning)';
  } else {
    shieldIcon = '🟢';
    shieldSub = 'SHIELDS AT THE READY';
    shieldColor = 'var(--text-muted)';
  }

  // 4. LIGHT #4: Star Command (Unified Firebase Firestore: scrooge_grotto + poohtrax + tronminal)
  let dbIcon = '🟢';
  const dbLabel = 'Star Command';
  let dbColor = 'var(--text-muted)';

  if (dbStatus === 'disconnected') {
    dbIcon = '🔴';
    dbColor = 'var(--danger)';
  } else if (dbStatus === 'checking') {
    dbIcon = '🟡';
    dbColor = 'var(--warning)';
  } else {
    dbIcon = '🟢';
    dbColor = 'var(--text-muted)';
  }

  const dbStateText =
    dbStatus === 'connected' ? 'Connected' : dbStatus === 'checking' ? 'Syncing...' : 'Offline';
  const vaultSummaryText =
    archiveCount !== null
      ? `${scroogedTripsCount} Scrooged • ${scroogedPullsCount} ${
          scroogedPullsCount === 1 ? 'Hunny' : 'Hunnys'
        } • ${scroogedQuotesCount.toLocaleString()} TRAX`
      : '—';
  const activeTripsText = `${activeTripsCount} ${
    activeTripsCount === 1 ? 'POOH' : 'POOHs'
  } • ${activePoohPullsCount} ${
    activePoohPullsCount === 1 ? 'Hunny' : 'Hunnys'
  } • ${activePoohQuotesCount.toLocaleString()} TRAX`;
  const tronminalText = tronminalSynced ? 'Synced' : 'Local';
  const starCommandTooltipLines = [
    'To infinity... click to radio Star Command!',
    '',
    `Star Command (Firestore): ${dbStateText}`,
    `POOHTRAX: ${activeTripsText}`,
    `Scrooge Grotto: ${vaultSummaryText}`,
    `Tronminal: ${tronminalText}`,
  ];

  return (
    <div className="mission-control-header" id="mission-control-dock">
      {/* ROW 1: PRIMARY ACTION & BRAND CONTROL BAR */}
      <header className="control-bar-primary">
        <div className="control-bar-left">
          <img
            src="/assets/aistudio/Faretasmic__Logo_v1_35c80ff8.png"
            alt="FARETASMIC!"
            id="ui-app-logo"
            className="app-logo-img"
          />
          <span id="ui-app-version" className="app-version">
            {APP_CONFIG.APP_VERSION}
          </span>
        </div>

        {/* Centered Add Pooh Action */}
        <div className="control-bar-center">
          <button
            type="button"
            className="primary-btn btn-add-pooh-control"
            id="ui-btn-add-pooh-control"
            onClick={onAddFlight}
            title="Create New Flight Surveillance Tracker (Add Pooh)"
          >
            <span>➕ Add Pooh</span>
          </button>
        </div>

        {/* Right Action Utilities */}
        <div className="control-bar-right">
          {APP_CONFIG.ENABLE_DEV_DATA_SHUFFLE && isDeveloperMode && (
            <button
              className="secondary-btn btn-icon"
              id="ui-btn-shuffle"
              onClick={onShuffleQA}
              title={
                isActiveRouteSeed
                  ? APP_CONFIG.TOOLTIP_BTN_SHUFFLE_QA
                  : 'Fauxrecast is only available on the 🌱 Seed route'
              }
              disabled={!hasActiveRoute || !isActiveRouteSeed}
              style={{
                display: 'flex',
                opacity: !hasActiveRoute || !isActiveRouteSeed ? 0.35 : 1,
                cursor: !hasActiveRoute || !isActiveRouteSeed ? 'not-allowed' : 'pointer',
              }}
            >
              {APP_CONFIG.EMOJI_BTN_SHUFFLE_QA}
            </button>
          )}
          {onOpenGAgentSync && (
            <button
              className="secondary-btn btn-icon"
              id="ui-btn-g-agent-sync"
              onClick={onOpenGAgentSync}
              title="G-Agent Google Sheet Sync & Archive Reconciliation"
            >
              🤖
            </button>
          )}
          {onOpenVault && (
            <button
              className="secondary-btn btn-icon"
              id="ui-btn-vault"
              onClick={onOpenVault}
              title={`Scrooge Grotto Analytics Vault${archiveCount !== null ? ` (${archiveCount} ${archiveCount === 1 ? 'Hunny' : 'Hunnys'})` : ''}`}
            >
              🪙
            </button>
          )}
          {onOpenFareLadders && (
            <button
              className="secondary-btn btn-icon"
              id="ui-btn-fare-ladders"
              onClick={onOpenFareLadders}
              title="Airline Cabin & Fare Ladders (UA • AC • DL • AA • AS)"
            >
              🏷️
            </button>
          )}
          <button
            className="secondary-btn btn-icon"
            id="ui-btn-theme"
            onClick={onOpenTheme}
            title={APP_CONFIG.TOOLTIP_BTN_THEME}
          >
            {APP_CONFIG.EMOJI_BTN_THEME}
          </button>
          <button
            className="secondary-btn btn-icon"
            id="ui-btn-settings"
            onClick={onOpenSettings}
            title={APP_CONFIG.TOOLTIP_BTN_SETTINGS}
          >
            {APP_CONFIG.EMOJI_BTN_SETTINGS}
          </button>
        </div>
      </header>

      {/* ROW 2: 4-LIGHT MISSION CONTROL TELEMETRY RIBBON (G-Agent | Flights | Shield | Star Command) */}
      <div className="telemetry-ribbon" id="ui-telemetry-ribbon">
        {/* 1. G-Agent Primary Sync Status (4-Tier Tooltip) */}
        <div
          className="telemetry-item telemetry-item-clickable"
          id="telem-item-ignav"
          role="button"
          tabIndex={0}
          aria-label={light1TooltipLines.filter(Boolean).join('. ')}
          onClick={onOpenGAgentSync}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenGAgentSync?.();
            }
          }}
        >
          <div className="telemetry-indicator" id="ui-icon-ignav">
            {light1Icon}
          </div>
          <div className="telemetry-text-group">
            <div className="telemetry-label" id="ui-lbl-ignav" style={{ color: light1LabelColor }}>
              {light1Label}
            </div>
            <div className="telemetry-sub" id="ui-sub-ignav" style={{ color: light1SubColor }}>
              {light1Sub}
            </div>
          </div>
          <div className="telemetry-hover-tooltip" role="tooltip">
            {light1TooltipLines.map((line, idx) =>
              line === '' ? (
                <div key={idx} className="telemetry-hover-tooltip-blank" />
              ) : (
                <div
                  key={idx}
                  className={idx === 0 ? 'telemetry-hover-tooltip-cta' : 'telemetry-hover-tooltip-line'}
                  style={
                    isGAgentUpdatesReady && (idx === 0 || idx === 2)
                      ? { color: ORANGE_ALERT_COLOR, fontWeight: idx === 0 ? 700 : 600 }
                      : undefined
                  }
                >
                  {line}
                </div>
              )
            )}
          </div>
        </div>

        {/* 2. 3-API Waterfall Flights Capacity (Dynamically shown only when 3-API is active) */}
        {showApiTelemetry && (
          <div className="telemetry-item" id="telem-item-flights" title={flightsTooltip}>
            <div className="telemetry-indicator" id="ui-icon-flights">
              {flightsIcon}
            </div>
            <div className="telemetry-text-group">
              <div className="telemetry-label" id="ui-lbl-flights" style={{ color: flightsColor }}>
                {flightsLabel}
              </div>
            </div>
          </div>
        )}

        {/* 3. Fetch Shield (Dynamically shown only when 3-API is active) */}
        {showApiTelemetry && (
          <div className="telemetry-item" id="telem-item-shield">
            <div className="telemetry-indicator" id="ui-icon-gate">
              {shieldIcon}
            </div>
            <div className="telemetry-text-group">
              <div className="telemetry-label" id="ui-lbl-shield">
                🛡️ Shield at {shieldPct}%
              </div>
              <div className="telemetry-sub" id="ui-sub-gate" style={{ color: shieldColor }}>
                {shieldSub}
              </div>
            </div>
          </div>
        )}

        {/* 4. Star Command (Unified Firestore: Archive + Active + Tronminal) */}
        <div
          className="telemetry-item telemetry-item-clickable"
          id="telem-item-db"
          role="button"
          tabIndex={0}
          aria-label={starCommandTooltipLines.filter(Boolean).join('. ')}
          onClick={onSyncCloud}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSyncCloud?.();
            }
          }}
        >
          <div className="telemetry-indicator" id="ui-icon-db">
            {dbIcon}
          </div>
          <div className="telemetry-text-group">
            <div className="telemetry-label" id="ui-lbl-db">
              {dbLabel}
            </div>
            <div className="telemetry-sub" id="ui-sub-db" style={{ color: dbColor }}>
              {lastDbSync}
            </div>
          </div>
          <div className="telemetry-hover-tooltip" role="tooltip">
            {starCommandTooltipLines.map((line, idx) =>
              line === '' ? (
                <div key={idx} className="telemetry-hover-tooltip-blank" />
              ) : (
                <div
                  key={idx}
                  className={idx === 0 ? 'telemetry-hover-tooltip-cta' : 'telemetry-hover-tooltip-line'}
                >
                  {line}
                </div>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
