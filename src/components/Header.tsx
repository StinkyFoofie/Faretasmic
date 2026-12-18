import React from 'react';
import { APP_CONFIG } from '../config';

interface HeaderProps {
  apiFetches: number;
  maxFetches: number;
  isShieldEnabled: boolean;
  lockThreshold: number;
  onOpenVault?: () => void;
  onOpenTheme: () => void;
  onOpenSettings: () => void;
  onShuffleQA: () => void;
  onAddFlight: () => void;
  hasActiveRoute: boolean;
  activeTripsCount?: number;
  maxMonitors?: number;
  dbStatus?: 'connected' | 'checking' | 'disconnected';
  lastDbSync?: string;
  archiveCount?: number | null;
  tronminalSynced?: boolean;
  onSyncCloud?: () => void;
  ignavHealth?: 'checking' | 'online' | 'offline';
  ignavMode?: 'live' | 'fixture' | 'offline';
  ignavLatencyMs?: number | null;
  ignavCheckedAt?: string | null;
  onPingIgnav?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  apiFetches,
  maxFetches,
  isShieldEnabled,
  lockThreshold,
  onOpenVault,
  onOpenTheme,
  onOpenSettings,
  onShuffleQA,
  onAddFlight,
  hasActiveRoute,
  activeTripsCount = 0,
  maxMonitors = 13,
  dbStatus = 'connected',
  lastDbSync = 'Connecting...',
  archiveCount = null,
  tronminalSynced = false,
  onSyncCloud,
  ignavHealth = 'checking',
  ignavMode = 'fixture',
  ignavLatencyMs = null,
  ignavCheckedAt = null,
  onPingIgnav,
}) => {
  // 1. Combined Ignav Health + Pull Runway Telemetry (Far Left)
  const remainingCalls = Math.max(0, maxFetches - apiFetches);
  const usedPct = maxFetches > 0 ? ((apiFetches / maxFetches) * 100).toFixed(1) : '0.0';
  const modeShortLabel = ignavMode === 'live' ? 'Live' : 'Sandbox';

  let ignavIcon = '🟡';
  let ignavLabel = 'Ignav: Pinging...';
  let ignavLabelColor = 'var(--warning)';
  let ignavSub = `${remainingCalls}/${maxFetches} Left • Checking`;
  let ignavSubColor = 'var(--text-muted)';

  if (ignavHealth === 'checking') {
    ignavIcon = '🟡';
    ignavLabel = 'Ignav: Pinging...';
    ignavLabelColor = 'var(--warning)';
    ignavSub = `${remainingCalls}/${maxFetches} Left • Checking`;
    ignavSubColor = 'var(--text-muted)';
  } else if (ignavHealth === 'offline' || ignavMode === 'offline') {
    ignavIcon = '🔴';
    ignavLabel = 'Ignav: Offline';
    ignavLabelColor = 'var(--danger)';
    ignavSub = `${remainingCalls}/${maxFetches} Left • Unreachable`;
    ignavSubColor = 'var(--danger)';
  } else if (remainingCalls <= 50) {
    ignavIcon = '🔴';
    ignavLabel = 'Ignav: Critical';
    ignavLabelColor = 'var(--danger)';
    ignavSub = `${remainingCalls}/${maxFetches} Left • ${modeShortLabel}`;
    ignavSubColor = 'var(--danger)';
  } else if (ignavMode !== 'live') {
    ignavIcon = '🟡';
    ignavLabel = 'Ignav: Online';
    ignavLabelColor = 'var(--warning)';
    ignavSub = `${remainingCalls}/${maxFetches} Left • Sandbox`;
    ignavSubColor = 'var(--warning)';
  } else if (remainingCalls <= 200) {
    ignavIcon = '🟡';
    ignavLabel = 'Ignav: Low';
    ignavLabelColor = 'var(--warning)';
    ignavSub = `${remainingCalls}/${maxFetches} Left • Live`;
    ignavSubColor = 'var(--warning)';
  } else {
    ignavIcon = '🟢';
    ignavLabel = 'Ignav: Online';
    ignavLabelColor = 'var(--text-main)';
    ignavSub = `${remainingCalls}/${maxFetches} Left • Live`;
    ignavSubColor = 'var(--text-muted)';
  }

  const pingDetails =
    ignavHealth === 'online'
      ? `Online${ignavLatencyMs !== null ? ` (${ignavLatencyMs}ms)` : ''}`
      : ignavHealth === 'offline'
      ? 'Offline / Unreachable'
      : 'Checking...';
  const modeDetails =
    ignavMode === 'live'
      ? 'Live Armed (1 credit/pull)'
      : ignavMode === 'fixture'
      ? 'Sandbox Mode (0 credits)'
      : 'Proxy Unreachable';
  const ignavTooltipLines = [
    `Ignav API: ${pingDetails}`,
    `Mode: ${modeDetails}`,
    `Used: ${apiFetches}/${maxFetches} (${usedPct}%)`,
    ...(ignavCheckedAt ? [`Checked: ${ignavCheckedAt}`] : []),
    'Click to re-ping (0 credits)',
  ];
  const ignavTooltip = ignavTooltipLines.join('\n');

  // 2. Flights Capacity Telemetry Calculations
  const freeSlots = Math.max(0, maxMonitors - activeTripsCount);
  const capacityPct = maxMonitors > 0 ? (activeTripsCount / maxMonitors) * 100 : 100;

  let flightsIcon = '🟢';
  const flightsLabel = `Flights: ${activeTripsCount}/${maxMonitors}`;
  let flightsColor = 'var(--text-main)';

  if (activeTripsCount >= maxMonitors || freeSlots === 0) {
    flightsIcon = '🔴';
    flightsColor = 'var(--danger)';
  } else if (freeSlots <= 2 || capacityPct >= 80) {
    flightsIcon = '🟡';
    flightsColor = 'var(--warning)';
  } else {
    flightsIcon = '🟢';
    flightsColor = 'var(--text-main)';
  }

  // 3. Fetch Shield Telemetry Calculations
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

  // 4. Star Command (Unified Firebase Firestore: scrooge_grotto + poohtrax + tronminal)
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
    'Click to re-sync',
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

      {/* ROW 2: 4-LIGHT MISSION CONTROL TELEMETRY RIBBON (Ignav | Flights | Shield | Scrooge Grotto) */}
      <div className="telemetry-ribbon" id="ui-telemetry-ribbon">
        {/* 1. Ignav Upstream Health & Pull Runway */}
        <div
          className="telemetry-item telemetry-item-clickable"
          id="telem-item-ignav"
          title={ignavTooltip}
          role="button"
          tabIndex={0}
          onClick={onPingIgnav}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onPingIgnav?.();
            }
          }}
        >
          <div className="telemetry-indicator" id="ui-icon-ignav">
            {ignavIcon}
          </div>
          <div className="telemetry-text-group">
            <div className="telemetry-label" id="ui-lbl-ignav" style={{ color: ignavLabelColor }}>
              {ignavLabel}
            </div>
            <div className="telemetry-sub" id="ui-sub-ignav" style={{ color: ignavSubColor }}>
              {ignavSub}
            </div>
          </div>
        </div>

        {/* 2. Active Flights Capacity (Tracked Trips Runway) */}
        <div className="telemetry-item" id="telem-item-flights">
          <div className="telemetry-indicator" id="ui-icon-flights">
            {flightsIcon}
          </div>
          <div className="telemetry-text-group">
            <div className="telemetry-label" id="ui-lbl-flights" style={{ color: flightsColor }}>
              {flightsLabel}
            </div>
            <div className="telemetry-sub" id="ui-sub-flights">
              {activeTripsCount} Active ({freeSlots} Free)
            </div>
          </div>
        </div>

        {/* 3. Fetch Shield */}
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
