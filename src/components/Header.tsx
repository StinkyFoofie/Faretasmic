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
  onOpenGAgentSync?: () => void;
  onOpenTheme: () => void;
  onOpenSettings: () => void;
  onShuffleQA: () => void;
  onAddFlight: () => void;
  hasActiveRoute: boolean;
  activeTripsCount?: number;
  agentTripsCount?: number;
  apiTripsCount?: number;
  maxMonitors?: number;
  dbStatus?: 'connected' | 'checking' | 'disconnected';
  lastDbSync?: string;
  archiveCount?: number | null;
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
  onOpenGAgentSync,
  onOpenTheme,
  onOpenSettings,
  onShuffleQA,
  onAddFlight,
  hasActiveRoute,
  activeTripsCount = 0,
  agentTripsCount = 0,
  apiTripsCount = 0,
  maxMonitors = 10,
  dbStatus = 'connected',
  lastDbSync = 'Connecting...',
  archiveCount = null,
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

  let light1Icon = '🟡';
  let light1Label = 'G-Agent: Checking...';
  let light1LabelColor = 'var(--warning)';
  let light1Sub = '∞ • Checking Sheet';
  let light1SubColor = 'var(--text-muted)';

  if (hasGAgentLink && gAgentHealth) {
    if (gAgentHealth.status === 'checking') {
      light1Icon = '🟡';
      light1Label = 'G-Agent: Checking...';
      light1LabelColor = 'var(--warning)';
      light1Sub = '∞ • Checking Sheet';
      light1SubColor = 'var(--text-muted)';
    } else if (gAgentHealth.status === 'offline') {
      light1Icon = '🔴';
      light1Label = 'G-Agent: Offline';
      light1LabelColor = 'var(--danger)';
      light1Sub = 'Click to Retry / CSV';
      light1SubColor = 'var(--danger)';
    } else if (gAgentHealth.status === 'updates_ready' && gAgentHealth.pendingNewPulls > 0) {
      light1Icon = '🟡';
      light1Label = 'G-Agent: Updates Ready';
      light1LabelColor = 'var(--warning)';
      light1Sub = `+${gAgentHealth.pendingNewPulls} New Pull${
        gAgentHealth.pendingNewPulls === 1 ? '' : 's'
      } • Click to Sync`;
      light1SubColor = 'var(--warning)';
    } else {
      light1Icon = '🟢';
      light1Label = 'G-Agent: Synced';
      light1LabelColor = 'var(--text-main)';
      light1Sub = '∞ • Up to Date';
      light1SubColor = 'var(--success)';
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
    ? `1. G-Agent Sheet: ${
        gAgentHealth.status === 'synced'
          ? 'Synced (∞)'
          : gAgentHealth.status === 'updates_ready'
            ? `+${gAgentHealth.pendingNewPulls} New Pulls Ready`
            : gAgentHealth.status === 'offline'
              ? `Offline (${gAgentHealth.error || 'Error'})`
              : 'Checking...'
      }${gAgentHealth.latencyMs ? ` • ${gAgentHealth.latencyMs}ms` : ''}${
        gAgentHealth.latestPullAt
          ? ` • Latest: ${new Date(gAgentHealth.latestPullAt).toLocaleDateString()}`
          : ''
      }`
    : '1. G-Agent Sheet: Not Linked (Configure in Settings)';

  const light1Tooltip = [
    gAgentLine,
    `2. SerpApi: ${serpRem}/${APP_CONFIG.SERPAPI_MONTHLY_LIMIT} left/mo (${
      waterfallStatus?.providers.serpapi.configured ? 'Live' : 'Sandbox'
    })`,
    `3. Scrappa: ${scrappaRem}/${APP_CONFIG.SCRAPPA_MONTHLY_LIMIT} left/mo (${
      waterfallStatus?.providers.scrappa.configured ? 'Live' : 'Sandbox'
    })`,
    `4. Ignav Reserve: ${ignavRem}/${APP_CONFIG.IGNAV_RESERVE_LIMIT} left one-time (${
      waterfallStatus?.providers.ignav.configured ? 'Guarded' : 'Sandbox'
    })`,
    'Click to open G-Agent Sync Studio',
  ].join('\n');

  // 2. LIGHT #2: Flights Capacity (Excludes 🤖 G-Agent Poohs from monthly 750-credit API capacity!)
  const freeSlots = Math.max(0, maxMonitors - apiTripsCount);
  const capacityPct = maxMonitors > 0 ? (apiTripsCount / maxMonitors) * 100 : 0;

  let flightsIcon = '🟢';
  const flightsLabel = `Flights: ${apiTripsCount}/${maxMonitors} API`;
  let flightsColor = 'var(--text-main)';

  if (apiTripsCount >= maxMonitors && maxMonitors > 0) {
    flightsIcon = '🔴';
    flightsColor = 'var(--danger)';
  } else if (freeSlots <= 2 || capacityPct >= 80) {
    flightsIcon = '🟡';
    flightsColor = 'var(--warning)';
  } else {
    flightsIcon = '🟢';
    flightsColor = 'var(--text-main)';
  }

  const flightsSub =
    agentTripsCount > 0
      ? `${agentTripsCount} 🤖 G-Agent (∞) • ${freeSlots} API Free`
      : `${activeTripsCount} Active (${freeSlots} API Free)`;

  const flightsTooltip = [
    `Total Monitored Poohs: ${activeTripsCount}`,
    `🤖 G-Agent Synced: ${agentTripsCount} (excluded from API credit cap)`,
    `⚡ Backup API Tracked: ${apiTripsCount}/${maxMonitors} monthly slots`,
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
  const archiveText =
    archiveCount !== null
      ? `${archiveCount} ${archiveCount === 1 ? 'pull' : 'pulls'}`
      : '—';
  const activeTripsText = `${activeTripsCount} ${activeTripsCount === 1 ? 'trip' : 'trips'}`;
  const tronminalText = tronminalSynced ? 'Synced' : 'Local';
  const starCommandTooltip = [
    `Star Command (Firestore): ${dbStateText}`,
    `Archive (scrooge_grotto): ${archiveText}`,
    `Active (poohtrax): ${activeTripsText}`,
    `Tronminal: ${tronminalText}`,
    `Last Sync: ${lastDbSync}`,
    'Click to re-sync cloud',
  ].join('\n');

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
          {APP_CONFIG.ENABLE_DEV_DATA_SHUFFLE && (
            <button
              className="secondary-btn btn-icon"
              id="ui-btn-shuffle"
              onClick={onShuffleQA}
              title={APP_CONFIG.TOOLTIP_BTN_SHUFFLE_QA}
              disabled={!hasActiveRoute}
              style={{ display: 'flex' }}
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
              title={`Scrooge Grotto Analytics Vault${archiveCount !== null ? ` (${archiveCount} pulls)` : ''}`}
            >
              🪙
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
          title={light1Tooltip}
          role="button"
          tabIndex={0}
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
        </div>

        {/* 2. Active Flights Capacity (Excludes G-Agent Poohs from Backup API Cap) */}
        <div className="telemetry-item" id="telem-item-flights" title={flightsTooltip}>
          <div className="telemetry-indicator" id="ui-icon-flights">
            {flightsIcon}
          </div>
          <div className="telemetry-text-group">
            <div className="telemetry-label" id="ui-lbl-flights" style={{ color: flightsColor }}>
              {flightsLabel}
            </div>
            <div className="telemetry-sub" id="ui-sub-flights">
              {flightsSub}
            </div>
          </div>
        </div>

        {/* 3. Fetch Shield (3-API Waterfall Guard) */}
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

        {/* 4. Star Command (Unified Firestore: Archive + Active + Tronminal) */}
        <div
          className="telemetry-item telemetry-item-clickable"
          id="telem-item-db"
          title={starCommandTooltip}
          role="button"
          tabIndex={0}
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
        </div>
      </div>
    </div>
  );
};
