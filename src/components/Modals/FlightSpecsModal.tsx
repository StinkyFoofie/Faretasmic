import React, { useEffect, useState } from 'react';
import { Route, CabinClass } from '../../types';
import { formatRouteForGAgentCopy } from '../../engine/gAgentSync';

interface FlightSpecsModalProps {
  route: Route;
  activeCabin: CabinClass;
  onClose: () => void;
  onRenameRoute?: (routeId: string, newTag: string) => void;
  onCopySuccess?: (msg: string) => void;
}

const CABIN_LABELS: Record<CabinClass, string> = {
  economy: 'Economy',
  premium: 'Premium Economy',
  business: 'Business',
  first: 'First',
};

const TIME_OF_DAY_LABELS: Record<string, string> = {
  anytime: 'Anytime',
  morning: 'Morning (06:00 - 12:00)',
  afternoon: 'Afternoon (12:00 - 18:00)',
  evening: 'Evening / Redeye (18:00+)',
};

export const FlightSpecsModal: React.FC<FlightSpecsModalProps> = ({
  route,
  activeCabin,
  onClose,
  onRenameRoute,
  onCopySuccess,
}) => {
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(route.tag);

  useEffect(() => {
    setDraftName(route.tag);
    setIsEditingName(false);
  }, [route.id, route.tag]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isEditingName) {
          setIsEditingName(false);
          setDraftName(route.tag);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, isEditingName, route.tag]);

  const handleSaveRename = () => {
    const cleaned = draftName.trim();
    if (cleaned && cleaned !== route.tag && onRenameRoute) {
      onRenameRoute(route.id, cleaned);
    }
    setIsEditingName(false);
  };

  const handleCopySpec = async () => {
    const spec = formatRouteForGAgentCopy(route);
    try {
      await navigator.clipboard.writeText(spec);
      onCopySuccess?.(`📋 Copied G-Agent spec for "${route.tag}"!`);
    } catch {
      onCopySuccess?.('📋 Clipboard permission blocked — copy from G-Agent Sync modal.');
    }
  };

  const isOneWay = route.tripType === 'one-way';
  const isOpenJaw = route.tripType === 'open-jaw';
  const isAgentSynced = route.trackingSource === 'agent';

  const d1 = route.depDate
    ? new Date(`${route.depDate}T00:00:00`).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'TBD';

  const d2 = route.retDate
    ? new Date(`${route.retDate}T00:00:00`).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'TBD';

  const returnOrigin = route.returnOrigin || route.dest;
  const returnDest = route.returnDest || route.origin;

  let typeStr = 'Round-Trip';
  if (isOneWay) typeStr = 'One-Way';
  if (isOpenJaw) typeStr = 'Open-Jaw (Multi-City)';

  let filterLabel = 'All Flights';
  if (route.stopFilter === 'nonstop') filterLabel = 'Nonstop Flights Only';
  if (route.stopFilter === '1stop') filterLabel = 'Max 1 Layover';

  const timeLabel = TIME_OF_DAY_LABELS[route.timeOfDay || 'anytime'] || 'Anytime';
  const paxCount = Number(route.pax) || 1;

  return (
    <div className="modal-overlay active" id="modal-flight-specs" onClick={onClose}>
      <div
        className="modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '580px',
          width: '94%',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Header with Inline Pooh Rename */}
        <div className="modal-header" style={{ gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
            <span style={{ fontSize: '20px' }}>🐻</span>
            {isEditingName ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1 }}>
                <input
                  type="text"
                  className="form-control"
                  value={draftName}
                  maxLength={120}
                  autoFocus
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveRename();
                    if (e.key === 'Escape') {
                      setIsEditingName(false);
                      setDraftName(route.tag);
                    }
                  }}
                  style={{ height: '32px', fontSize: '13px', padding: '4px 8px', flex: 1 }}
                />
                <button
                  type="button"
                  className="primary-btn"
                  onClick={handleSaveRename}
                  style={{ padding: '4px 10px', fontSize: '11px' }}
                >
                  Save
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    setIsEditingName(false);
                    setDraftName(route.tag);
                  }}
                  style={{ padding: '4px 8px', fontSize: '11px' }}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                <div
                  className="modal-title"
                  style={{
                    fontSize: '16px',
                    lineHeight: 1.2,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={route.tag}
                >
                  Poohs for {route.tag}
                </div>
                {onRenameRoute && (
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setIsEditingName(true)}
                    title="Rename this Pooh flight"
                    style={{ padding: '3px 8px', fontSize: '11px', whiteSpace: 'nowrap' }}
                  >
                    ✏️ Rename
                  </button>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            className="secondary-btn btn-icon"
            onClick={onClose}
            title="Close (Esc)"
          >
            ✕
          </button>
        </div>

        {/* Modal Body */}
        <div className="modal-body" style={{ padding: '16px', gap: '14px', overflowY: 'auto' }}>
          {/* v6 Tracking Source Banner */}
          <div
            style={{
              background: isAgentSynced ? 'rgba(16, 185, 129, 0.10)' : 'var(--bg-input)',
              border: isAgentSynced ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              padding: '10px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ fontSize: '12px' }}>
              <strong style={{ color: isAgentSynced ? 'var(--success)' : 'var(--accent)' }}>
                {isAgentSynced ? '🤖 G-Agent Synced (∞ Primary)' : '📋 Pending G-Agent (API Mode)'}
              </strong>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                {isAgentSynced
                  ? `${route.poohtraxId ? `POOHTRAX ID: ${route.poohtraxId}` : 'Linked to POOHTRAX Sheet'}${
                      route.travelWindow ? ` • Window: ${route.travelWindow}` : ''
                    }`
                  : 'Copy this Pooh spec to add it to your POOHTRAX Google Sheet for $0 daily tracking.'}
              </div>
            </div>
            {!isAgentSynced && (
              <button
                type="button"
                className="secondary-btn"
                onClick={handleCopySpec}
                style={{ padding: '5px 10px', fontSize: '11px', fontWeight: 700 }}
              >
                📋 Copy for G-Agent
              </button>
            )}
          </div>

          {/* Card: Routing & Schedule */}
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
            <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--accent)', textTransform: 'uppercase' }}>
              📍 Routing & Schedule ({typeStr})
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px', fontSize: '13px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>🛫 Outbound:</span>
                <strong>{route.origin} ➔ {route.dest} ({d1})</strong>
              </div>

              {route.travelWindow && (
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>🗓️ Travel Window:</span>
                  <strong>{route.travelWindow}</strong>
                </div>
              )}

              {!isOneWay && (
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{isOpenJaw ? '🔀 Return:' : '🛬 Return:'}</span>
                  <strong>{returnOrigin} ➔ {returnDest} ({d2})</strong>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>⏰ Preferred Time:</span>
                <strong>{timeLabel}</strong>
              </div>
            </div>
          </div>

          {/* Card: Cabin, Passengers & Baggage */}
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
            <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--accent)', textTransform: 'uppercase' }}>
              👤 Passengers, Cabin & Allowance
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px', fontSize: '13px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Party Size:</span>
                <strong>{paxCount} Passenger{paxCount > 1 ? 's' : ''} (PAX)</strong>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Configured Cabin:</span>
                <strong>{CABIN_LABELS[route.cabin || 'economy']} (Viewing: {CABIN_LABELS[activeCabin]})</strong>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>🧳 Carry-On Policy:</span>
                {route.excludeBasicEconomy ? (
                  <span style={{ color: 'var(--success)', fontWeight: 700 }}>
                    ✅ Included (Basic Economy Excluded)
                  </span>
                ) : (
                  <span>Permitted (Basic Economy Allowed)</span>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>🛑 Stops Filter:</span>
                <strong>{filterLabel}</strong>
              </div>
            </div>
          </div>

          {/* Card: Carriers & Tracking Parameters */}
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
            <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--accent)', textTransform: 'uppercase' }}>
              ✈️ Airlines & Tracking Engine
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px', fontSize: '13px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px', alignItems: 'center' }}>
                <span style={{ color: 'var(--text-muted)' }}>Target Airlines:</span>
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  {route.airlines && route.airlines.length > 0 ? (
                    route.airlines.map((carrier: string) => (
                      <span
                        key={carrier}
                        style={{
                          fontSize: '11px',
                          padding: '2px 6px',
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border)',
                          borderRadius: '4px',
                          fontWeight: 700,
                        }}
                      >
                        {carrier}
                      </span>
                    ))
                  ) : (
                    <span>All Available Carriers</span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>⏱️ Surveillance Horizon:</span>
                <strong>{route.trackingDuration} Days ({route.currency})</strong>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>🔭 Genesis Sweep Model:</span>
                <strong>{route.horizon}-Day Continuous Trajectory</strong>
              </div>
            </div>
          </div>

          {/* Latest Pulled Market Snapshot (Top 5 Offers & Stats + v6 G-Agent Rich Fields) */}
          {route.latestTopOffers && route.latestTopOffers.length > 0 && (
            <div
              id="panel-latest-top-offers"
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
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--accent)', textTransform: 'uppercase' }}>
                  📊 Latest Market Snapshot (Top {route.latestTopOffers.length})
                </span>
                {route.latestPullAt && (
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                    {new Date(route.latestPullAt).toLocaleString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                )}
              </div>

              {route.latestMarketStats && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gap: '6px',
                    textAlign: 'center',
                    fontSize: '11px',
                  }}
                >
                  <div style={{ background: 'var(--bg-surface)', padding: '5px', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Min</div>
                    <strong style={{ color: 'var(--success)' }}>${Math.round(route.latestMarketStats.minFare)}</strong>
                  </div>
                  <div style={{ background: 'var(--bg-surface)', padding: '5px', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Median</div>
                    <strong>${Math.round(route.latestMarketStats.medianFare)}</strong>
                  </div>
                  <div style={{ background: 'var(--bg-surface)', padding: '5px', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Max</div>
                    <strong style={{ color: 'var(--danger)' }}>${Math.round(route.latestMarketStats.maxFare)}</strong>
                  </div>
                  <div style={{ background: 'var(--bg-surface)', padding: '5px', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Offers</div>
                    <strong>{route.latestMarketStats.offerCount}</strong>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginTop: '2px' }}>
                {route.latestTopOffers.map((offer) => {
                  const hrs = Math.floor((offer.durationMinutes || 0) / 60);
                  const mins = (offer.durationMinutes || 0) % 60;
                  const depTime = offer.departureTimeLocal?.includes('T')
                    ? offer.departureTimeLocal.split('T')[1]?.slice(0, 5)
                    : '';
                  const safeBookingUrl =
                    offer.bookingUrl && /^https?:\/\//i.test(offer.bookingUrl)
                      ? offer.bookingUrl
                      : null;

                  return (
                    <div
                      key={`${offer.rank}_${offer.ignavId}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '12px',
                        padding: '6px 8px',
                        background: 'var(--bg-surface)',
                        borderRadius: 'var(--radius)',
                        border: offer.rank === 1 ? '1px solid var(--success)' : '1px solid var(--border)',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                        <strong style={{ color: 'var(--text-main)' }}>
                          #{offer.rank} {offer.carrierCode} {offer.flightNumber}{' '}
                          <span style={{ fontWeight: 500, fontSize: '11px', color: 'var(--text-muted)' }}>
                            ({offer.operatingCarrier})
                          </span>
                          {offer.departureDate && (
                            <span style={{ fontWeight: 600, fontSize: '10.5px', color: 'var(--accent)', marginLeft: '6px' }}>
                              {offer.departureDate}
                            </span>
                          )}
                        </strong>
                        <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                          {offer.stops === 0 ? 'Nonstop' : `${offer.stops} stop${offer.stops > 1 ? 's' : ''}`}
                          {hrs > 0 || mins > 0 ? ` • ${hrs}h ${mins}m` : ''}
                          {depTime ? ` • Dep ${depTime}` : ''}
                          {offer.aircraft ? ` • ${offer.aircraft}` : ''}
                          {offer.effectiveUsdWith1Bag
                            ? ` • ~$${Math.round(offer.effectiveUsdWith1Bag)} USD w/1 bag`
                            : ''}
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
                        <strong
                          style={{
                            fontSize: '13px',
                            color: offer.rank === 1 ? 'var(--success)' : 'var(--text-main)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          ${offer.amount.toFixed(0)} {offer.currency}
                        </strong>
                        {safeBookingUrl && (
                          <a
                            href={safeBookingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ fontSize: '10px', color: 'var(--accent)', textDecoration: 'underline' }}
                          >
                            Book ↗
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="modal-footer" style={{ padding: '12px 16px', display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="secondary-btn" onClick={onClose}>
            Close Pooh
          </button>
        </div>
      </div>
    </div>
  );
};
