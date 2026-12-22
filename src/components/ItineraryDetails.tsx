import React, { useState, useEffect } from 'react';
import { Route } from '../types';
import { formatRouteForGAgentCopy } from '../engine/gAgentSync';
import { isSeedRoute } from '../engine/aeroflux';

interface ItineraryDetailsProps {
  route: Route;
  onOpenFlightHistory?: () => void;
  flightHistoryCount?: number;
  onTriggerLivePull?: () => void;
  onOpenGAgentSync?: () => void;
  onOpenManualTrueUp?: () => void;
  onOpenFlightSpecs?: () => void;
  onRenameRoute?: (routeId: string, newTag: string) => void;
  onCopySuccess?: (msg: string) => void;
}

export const ItineraryDetails: React.FC<ItineraryDetailsProps> = ({
  route,
  onOpenFlightHistory,
  flightHistoryCount = 0,
  onTriggerLivePull,
  onOpenGAgentSync,
  onOpenManualTrueUp,
  onOpenFlightSpecs,
  onRenameRoute,
  onCopySuccess,
}) => {
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftTag, setDraftTag] = useState(route.tag);

  useEffect(() => {
    setDraftTag(route.tag);
    setIsRenaming(false);
  }, [route.id, route.tag]);

  const commitRename = () => {
    const cleaned = draftTag.trim();
    if (cleaned && cleaned !== route.tag && onRenameRoute) {
      onRenameRoute(route.id, cleaned);
    }
    setIsRenaming(false);
  };

  const handleCopyForGAgent = async () => {
    const spec = formatRouteForGAgentCopy(route);
    try {
      await navigator.clipboard.writeText(spec);
      onCopySuccess?.(`📋 Copied G-Agent spec for "${route.tag}"!`);
    } catch {
      onCopySuccess?.('📋 Clipboard blocked — copy spec inside G-Agent Sync modal.');
    }
  };

  const d1 = route.depDate
    ? new Date(`${route.depDate}T00:00:00`).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      })
    : 'TBD';

  const d2 = route.retDate
    ? new Date(`${route.retDate}T00:00:00`).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      })
    : 'TBD';

  const isOneWay = route.tripType === 'one-way';
  const isOpenJaw = route.tripType === 'open-jaw' || (route.returnOrigin && route.returnOrigin !== route.dest);
  const isAgentSynced = route.trackingSource === 'agent';

  const datesSummary = route.travelWindow
    ? route.travelWindow
    : isOneWay
      ? d1
      : `${d1} – ${d2}`;
  const routeSummary = isOneWay
    ? `${route.origin} ➔ ${route.dest}`
    : isOpenJaw
    ? `${route.origin} ➔ ${route.dest} (🔀)`
    : `${route.origin} ⇄ ${route.dest}`;

  const cabStr = route.cabin
    ? route.cabin.charAt(0).toUpperCase() + route.cabin.slice(1)
    : 'Economy';

  return (
    <div className="panel details-panel-passport" id="panel-poohtrax-trax">
      {/* Flight Passport Strip: Ultra-compact, elegant single-row bar */}
      <div className="flight-passport-strip">
        {/* Left: Traveler Boarding Badge */}
        <div className="passport-badge-cluster">
          {isRenaming ? (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <input
                type="text"
                value={draftTag}
                maxLength={120}
                autoFocus
                onChange={(e) => setDraftTag(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename();
                  if (e.key === 'Escape') {
                    setDraftTag(route.tag);
                    setIsRenaming(false);
                  }
                }}
                style={{
                  background: 'var(--bg-input)',
                  border: '1px solid var(--accent)',
                  color: 'var(--text-main)',
                  borderRadius: '6px',
                  padding: '2px 8px',
                  fontSize: '12px',
                  fontWeight: 700,
                  width: '185px',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                className="secondary-btn"
                onClick={commitRename}
                style={{ padding: '2px 6px', fontSize: '10px' }}
              >
                ✓
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setDraftTag(route.tag);
                  setIsRenaming(false);
                }}
                style={{ padding: '2px 6px', fontSize: '10px' }}
              >
                ✕
              </button>
            </div>
          ) : (
            <div className="passport-tag-badge" title={route.tag} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <span>🏷️ <strong>{route.tag}</strong></span>
              {onRenameRoute && (
                <button
                  type="button"
                  onClick={() => setIsRenaming(true)}
                  title="Rename this Pooh flight"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    padding: '0 2px',
                    fontSize: '11px',
                    opacity: 0.75,
                    color: 'var(--text-muted)',
                  }}
                >
                  ✏️
                </button>
              )}
            </div>
          )}

          {/* v6 Source Indicator */}
          {isSeedRoute(route) ? (
            <span
              style={{
                fontSize: '10px',
                fontWeight: 800,
                padding: '2px 6px',
                borderRadius: '6px',
                background: 'rgba(139, 92, 246, 0.14)',
                color: 'var(--accent)',
                border: '1px solid rgba(139, 92, 246, 0.35)',
                whiteSpace: 'nowrap',
              }}
              title="Seed QA Sandbox route — Fauxrecast enabled, never archived to Scrooge Grotto"
            >
              🌱 QA Sandbox
            </span>
          ) : isAgentSynced ? (
            <>
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  padding: '2px 6px',
                  borderRadius: '6px',
                  background: 'rgba(16, 185, 129, 0.14)',
                  color: 'var(--success)',
                  border: '1px solid rgba(16, 185, 129, 0.3)',
                  whiteSpace: 'nowrap',
                }}
                title={`Tracked automatically by G-Agent${route.poohtraxId ? ` (${route.poohtraxId})` : ''}`}
              >
                {route.poohtraxId ? `🐻 ${route.poohtraxId}` : '🐻 G-Agent'}
              </span>
              {route.trackingMode && (
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '6px',
                    background:
                      route.trackingMode === 'Lightning Lane'
                        ? 'rgba(245, 158, 11, 0.16)'
                        : 'rgba(56, 189, 248, 0.16)',
                    color:
                      route.trackingMode === 'Lightning Lane' ? 'var(--warning)' : 'var(--accent)',
                    border:
                      route.trackingMode === 'Lightning Lane'
                        ? '1px solid rgba(245, 158, 11, 0.4)'
                        : '1px solid rgba(56, 189, 248, 0.4)',
                    whiteSpace: 'nowrap',
                  }}
                  title={
                    route.trackingMode === 'Lightning Lane'
                      ? 'Lightning Lane: G-Agent pins and tracks 1–2 specific target flights'
                      : 'Park Hopper: G-Agent browses and ranks the Top 5 best flights'
                  }
                >
                  {route.trackingMode === 'Lightning Lane' ? '⚡ Lightning Lane' : '🎟️ Park Hopper'}
                </span>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={handleCopyForGAgent}
              style={{
                fontSize: '10px',
                fontWeight: 800,
                padding: '2px 6px',
                borderRadius: '6px',
                background: 'var(--bg-input)',
                color: 'var(--text-muted)',
                border: '1px solid var(--border)',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
              title="Click to copy formatted spec for G-Agent POOHTRAX sheet"
            >
              📋 Pending G-Agent
            </button>
          )}

          <div className="passport-meta-divider">•</div>
          <div className="passport-route-badge">
            🛫 <strong>{routeSummary}</strong>
          </div>
          <div className="passport-meta-divider">•</div>
          <div className="passport-dates-badge">
            📅 {datesSummary}
          </div>
          <div className="passport-meta-divider">•</div>
          <div className="passport-pax-badge">
            👤 {route.pax} PAX ({cabStr})
          </div>
        </div>

        {/* Right: Integrated Actions Cluster */}
        <div className="passport-actions-cluster">
          {onOpenFlightSpecs && (
            <button
              type="button"
              className="secondary-btn btn-passport-action"
              id="ui-btn-flight-specs"
              onClick={onOpenFlightSpecs}
              title="Inspect Complete Flight Specifications & Rename Pooh"
            >
              <span>🐻 Poohs</span>
            </button>
          )}

          {onOpenManualTrueUp && (
            <button
              type="button"
              className="secondary-btn btn-passport-action"
              id="ui-btn-manual-spot"
              onClick={onOpenManualTrueUp}
              title="Manual True-Up / Spot (0 API Calls)"
            >
              <span>✍️ True-Up / Spot</span>
            </button>
          )}

          {isAgentSynced && onOpenGAgentSync ? (
            <>
              <button
                type="button"
                className="secondary-btn btn-passport-action btn-pull-live"
                id="ui-btn-sync-g-agent"
                onClick={onOpenGAgentSync}
                title="Sync Latest Daily Pulls from G-Agent POOHTRAX Sheet (∞ • $0)"
              >
                <span>🔄 Sync G-Agent</span>
              </button>
              {onTriggerLivePull && (
                <button
                  type="button"
                  className="secondary-btn btn-passport-action"
                  id="ui-btn-pull-live-fare"
                  onClick={onTriggerLivePull}
                  title="On-Demand 3-API Waterfall Spot-Check (SerpApi / Scrappa / Ignav Reserve)"
                  style={{ opacity: 0.85 }}
                >
                  <span>⚡ Spot Check</span>
                </button>
              )}
            </>
          ) : (
            onTriggerLivePull && (
              <button
                type="button"
                className="secondary-btn btn-passport-action btn-pull-live"
                id="ui-btn-pull-live-fare"
                onClick={onTriggerLivePull}
                title={
                  isSeedRoute(route)
                    ? 'Test Market Fare Pull via 3-API Waterfall (Seed — not archived to Scrooge Grotto)'
                    : 'Pull Live Market Fare via 3-API Waterfall & Archive to Scrooge Grotto'
                }
              >
                <span>⚡ Pull Live Fare</span>
              </button>
            )
          )}

          {onOpenFlightHistory && (
            <button
              type="button"
              className="secondary-btn btn-passport-action"
              id="ui-btn-flight-history"
              onClick={onOpenFlightHistory}
              title="Scrooge Grotto Vault & Flight History Log"
            >
              <span>📋 F# Log</span>
              {flightHistoryCount > 0 && (
                <span className="passport-log-count-badge">
                  {flightHistoryCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Observation Note Banner (Appears underneath when active) */}
      {route.latestNote && (
        <div className="itinerary-note-banner" style={{ marginTop: '6px' }}>
          <span style={{ fontSize: '13px' }}>📝</span>
          <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <strong style={{ color: 'var(--accent)' }}>LATEST OBSERVATION:</strong> {route.latestNote}
          </div>
        </div>
      )}
    </div>
  );
};
