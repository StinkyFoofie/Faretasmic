import React, { useEffect } from 'react';
import { Route, CabinClass } from '../../types';

interface FlightSpecsModalProps {
  route: Route;
  activeCabin: CabinClass;
  onClose: () => void;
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
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const isOneWay = route.tripType === 'one-way';
  const isOpenJaw = route.tripType === 'open-jaw';

  const d1 = route.depDate
    ? new Date(route.depDate).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'TBD';

  const d2 = route.retDate
    ? new Date(route.retDate).toLocaleDateString('en-US', {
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
          maxWidth: '560px',
          width: '94%',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Header */}
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '20px' }}>🐻</span>
            <div className="modal-title" style={{ fontSize: '16px', lineHeight: 1.2 }}>
              Poohs for {route.tag}
            </div>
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

          {/* Proposal 3: Latest Pulled Market Snapshot (Top 5 Offers & Stats) */}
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
                        </strong>
                        <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                          {offer.stops === 0 ? 'Nonstop' : `${offer.stops} stop${offer.stops > 1 ? 's' : ''}`}
                          {hrs > 0 || mins > 0 ? ` • ${hrs}h ${mins}m` : ''}
                          {depTime ? ` • Dep ${depTime}` : ''}
                        </span>
                      </div>
                      <strong
                        style={{
                          fontSize: '13px',
                          color: offer.rank === 1 ? 'var(--success)' : 'var(--text-main)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        ${offer.amount.toFixed(0)} {offer.currency}
                      </strong>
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
