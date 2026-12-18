import React from 'react';
import { Route } from '../types';

interface ItineraryDetailsProps {
  route: Route;
  onOpenFlightHistory?: () => void;
  flightHistoryCount?: number;
  onTriggerLivePull?: () => void;
  onOpenManualTrueUp?: () => void;
  onOpenFlightSpecs?: () => void;
}

export const ItineraryDetails: React.FC<ItineraryDetailsProps> = ({
  route,
  onOpenFlightHistory,
  flightHistoryCount = 0,
  onTriggerLivePull,
  onOpenManualTrueUp,
  onOpenFlightSpecs,
}) => {
  const d1 = route.depDate
    ? new Date(route.depDate).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      })
    : 'TBD';

  const d2 = route.retDate
    ? new Date(route.retDate).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      })
    : 'TBD';

  const isOneWay = route.tripType === 'one-way';
  const isOpenJaw = route.tripType === 'open-jaw' || (route.returnOrigin && route.returnOrigin !== route.dest);

  const datesSummary = isOneWay ? d1 : `${d1} – ${d2}`;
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
          <div className="passport-tag-badge" title={route.tag}>
            🏷️ <strong>{route.tag}</strong>
          </div>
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
              title="Inspect Complete Flight Specifications & Manifest (Baggage, Stops, Times)"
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

          {onTriggerLivePull && (
            <button
              type="button"
              className="secondary-btn btn-passport-action btn-pull-live"
              id="ui-btn-pull-live-fare"
              onClick={onTriggerLivePull}
              title="Pull Live Market Fare & Archive to Scrooge Grotto Cloud Training Vault"
            >
              <span>⚡ Pull Live Fare</span>
            </button>
          )}

          {onOpenFlightHistory && (
            <button
              type="button"
              className="secondary-btn btn-passport-action"
              id="ui-btn-flight-history"
              onClick={onOpenFlightHistory}
              title="Flight Number & Codeshare History Log"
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
