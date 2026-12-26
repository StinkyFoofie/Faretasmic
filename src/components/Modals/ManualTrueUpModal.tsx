import React, { useState, useEffect, useMemo } from 'react';
import { CabinClass, Route } from '../../types';
import { isSeedRoute } from '../../engine/aeroflux';
import { CABIN_ORDER, formatCabinDisplay } from '../../engine/cabins';
import { MarketObservation } from '../../services/marketVault';

export interface ManualPoohPayload {
  fare: number;
  carrier: string;
  cabin: CabinClass;
  observedDate: string;
  note: string;
}

interface ManualTrueUpModalProps {
  isOpen: boolean;
  route: Route | null;
  activeCabin: CabinClass;
  vaultObservations?: MarketObservation[];
  onLogManualFare: (spot: ManualPoohPayload) => void;
  onClose: () => void;
}

export const ManualTrueUpModal: React.FC<ManualTrueUpModalProps> = ({
  isOpen,
  route,
  activeCabin,
  vaultObservations = [],
  onLogManualFare,
  onClose,
}) => {
  const isSeed = isSeedRoute(route);
  const isAgentSynced = Boolean(route && route.trackingSource === 'agent' && !isSeed);

  // Extract observed/pinned flights from latest pull & travel window matrix for smart prefill & quick-tap chips
  const suggestedFlights = useMemo(() => {
    if (!route) return [];
    const seen = new Set<string>();
    const addFlight = (carrier?: string, num?: string) => {
      const c = (carrier || '').trim().toUpperCase();
      const n = (num || '').trim().toUpperCase();
      if (c && n) {
        seen.add(n.startsWith(c) ? n : `${c} ${n}`);
      } else if (n) {
        seen.add(n);
      }
    };

    if (route.latestTopOffers) {
      for (const o of route.latestTopOffers) {
        addFlight(o.carrierCode, o.flightNumber);
      }
    }

    if (isAgentSynced && vaultObservations.length > 0) {
      const matches = vaultObservations
        .filter(
          (o) =>
            (route.poohtraxId && o.poohtraxId === route.poohtraxId) ||
            (route.agentRouteId && o.agentRouteId === route.agentRouteId) ||
            o.routeId === route.id
        )
        .sort((a, b) =>
          (b.observedAt || b.createdAt || '').localeCompare(a.observedAt || a.createdAt || '')
        );
      const latestObs = matches[0];
      if (latestObs?.windowDateMatrix) {
        for (const entry of latestObs.windowDateMatrix) {
          addFlight(entry.carrierCode, entry.flightNumber);
          if (entry.candidates) {
            for (const cand of entry.candidates) {
              addFlight(cand.carrierCode, cand.flightNumber);
            }
          }
        }
      }
    }

    return Array.from(seen).slice(0, 6);
  }, [route, isAgentSynced, vaultObservations]);

  const getDefaultCarrier = () => {
    if (suggestedFlights.length > 0) return suggestedFlights[0];
    if (route?.airlines?.[0]) return route.airlines[0];
    return '';
  };

  const getDefaultDate = () => {
    if (route?.depDate && /^\d{4}-\d{2}-\d{2}$/.test(route.depDate)) {
      return route.depDate;
    }
    return new Date().toISOString().split('T')[0];
  };

  const [verifiedFare, setVerifiedFare] = useState<number | ''>(() =>
    route ? Math.round(route.currentPrice) : ''
  );
  const [carrierInput, setCarrierInput] = useState<string>(getDefaultCarrier);
  const [selectedCabin, setSelectedCabin] = useState<CabinClass>(activeCabin);
  const [observedDate, setObservedDate] = useState<string>(getDefaultDate);
  const [observationNotes, setObservationNotes] = useState<string>('');

  // Sync defaults whenever opened for the active route or cabin
  useEffect(() => {
    if (isOpen && route) {
      const anchorForCabin = route.cabinAnchors?.[activeCabin];
      setVerifiedFare(
        typeof anchorForCabin === 'number' && anchorForCabin > 0
          ? Math.round(anchorForCabin)
          : Math.round(route.currentPrice)
      );
      setCarrierInput(getDefaultCarrier());
      setSelectedCabin(activeCabin);
      setObservedDate(getDefaultDate());
      setObservationNotes('');
    }
  }, [isOpen, route?.id, activeCabin]);

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !route) return null;

  const handleManualSubmit = () => {
    const fareNum = typeof verifiedFare === 'number' ? verifiedFare : parseFloat(verifiedFare);
    if (!fareNum || isNaN(fareNum) || fareNum <= 0) return;

    onLogManualFare({
      fare: fareNum,
      carrier: carrierInput.trim() || 'Verified Carrier',
      cabin: selectedCabin,
      observedDate: observedDate || new Date().toISOString().split('T')[0],
      note: observationNotes.trim(),
    });
  };

  return (
    <div className="modal-overlay active" id="modal-true-up" onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: '540px' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header: MANUAL TRAX + POOH-ID / Trip Name / Cabin strip above header divider + Top-Right X */}
        <div className="modal-header" style={{ gap: '10px', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', flex: 1, minWidth: 0 }}>
            <span style={{ fontWeight: 800, whiteSpace: 'nowrap', letterSpacing: '0.3px' }}>
              ✍️ MANUAL TRAX
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {isSeed ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    lineHeight: 1.2,
                    padding: '3px 8px',
                    borderRadius: '7px',
                    background: 'rgba(139, 92, 246, 0.14)',
                    color: 'var(--accent)',
                    border: '1px solid rgba(139, 92, 246, 0.35)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  🌱 QA Sandbox
                </span>
              ) : route.poohtraxId ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    lineHeight: 1.2,
                    padding: '3px 8px',
                    borderRadius: '7px',
                    background: 'rgba(16, 185, 129, 0.14)',
                    color: 'var(--success)',
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  🐻 {route.poohtraxId}
                </span>
              ) : (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    lineHeight: 1.2,
                    padding: '3px 8px',
                    borderRadius: '7px',
                    background: 'var(--bg-input)',
                    color: 'var(--text-muted)',
                    border: '1px solid var(--border)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  🐻 POOH
                </span>
              )}
              <strong style={{ fontSize: '13.5px', color: 'var(--text-main)' }}>{route.tag}</strong>
              <span className="passport-meta-pill" style={{ padding: '3px 8px' }}>
                {formatCabinDisplay(selectedCabin)}
              </span>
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

        <div className="modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
              Log a new TRAX with data from Google Flights or airline!
            </p>

            {/* Cabin Picker (Defaults to Active Cabin; Allows Spotting Other Cabins) */}
            <div className="form-group">
              <label>CABIN CLASS</label>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, 1fr)',
                  gap: '6px',
                  marginTop: '4px',
                }}
              >
                {CABIN_ORDER.map((c) => {
                  const isSelected = selectedCabin === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setSelectedCabin(c);
                        const existingAnchor = route.cabinAnchors?.[c];
                        if (typeof existingAnchor === 'number' && existingAnchor > 0) {
                          setVerifiedFare(Math.round(existingAnchor));
                        }
                      }}
                      style={{
                        padding: '7px 10px',
                        fontSize: '12px',
                        fontWeight: isSelected ? 800 : 600,
                        borderRadius: 'var(--radius)',
                        border: isSelected ? '1px solid var(--accent)' : '1px solid var(--border)',
                        background: isSelected ? 'var(--accent)' : 'var(--bg-input)',
                        color: isSelected ? 'var(--text-inverse)' : 'var(--text-main)',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      {formatCabinDisplay(c)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="form-row" style={{ alignItems: 'flex-start' }}>
              <div className="form-group" style={{ flex: 1 }}>
                <label>VERIFIED BASE FARE ({route.currency})</label>
                <input
                  type="number"
                  className="form-control"
                  min={1}
                  value={verifiedFare}
                  onChange={(e) => setVerifiedFare(parseFloat(e.target.value) || '')}
                  placeholder="e.g. 389"
                  style={{ fontWeight: 'bold', fontSize: '16px', height: '40px' }}
                />
                <span
                  style={{
                    fontSize: '10.5px',
                    fontStyle: 'italic',
                    color: 'var(--text-muted)',
                    marginTop: '4px',
                    display: 'block',
                    lineHeight: 1.25,
                  }}
                >
                  Public base fare (card bag perks apply in UI)
                </span>
              </div>

              <div className="form-group" style={{ flex: 1 }}>
                <label>DEPARTURE DATE</label>
                <input
                  type="date"
                  className="form-control"
                  value={observedDate}
                  onChange={(e) => setObservedDate(e.target.value)}
                  style={{ fontSize: '13px', fontWeight: 600, height: '40px' }}
                />
              </div>
            </div>

            <div className="form-group">
              <label>CARRIER / FLIGHT #</label>
              <input
                type="text"
                className="form-control"
                value={carrierInput}
                onChange={(e) => setCarrierInput(e.target.value)}
                placeholder="e.g. UA 1906 or AC 561"
              />
              {suggestedFlights.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '6px' }}>
                  {suggestedFlights.map((flt) => {
                    const isPicked = carrierInput.trim().toUpperCase() === flt;
                    return (
                      <button
                        key={flt}
                        type="button"
                        onClick={() => setCarrierInput(flt)}
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '6px',
                          border: isPicked ? '1px solid var(--accent)' : '1px solid var(--border)',
                          background: isPicked ? 'var(--accent)' : 'var(--bg-surface)',
                          color: isPicked ? 'var(--text-inverse)' : 'var(--text-main)',
                          cursor: 'pointer',
                        }}
                      >
                        ✈️ {flt}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="form-group">
              <label>NOTES (OPTIONAL)</label>
              <input
                type="text"
                className="form-control"
                value={observationNotes}
                onChange={(e) => setObservationNotes(e.target.value)}
                placeholder="e.g. Google Flights flash deal, Main Cabin w/ carry-on"
              />
            </div>

            <div
              style={{
                background: 'var(--bg-input)',
                padding: '10px 12px',
                borderLeft: '4px solid var(--success)',
                borderRadius: 'var(--radius)',
                fontSize: '11.5px',
                color: 'var(--text-main)',
                lineHeight: 1.4,
              }}
            >
              {isSeed ? (
                <>
                  🌱 <strong>QA Sandbox TRAX:</strong> Updates Zurgulate, Brunophesy, Tikimetry & DuckPOOHnomics locally (never written to Star Command or Scrooge Grotto).
                </>
              ) : isAgentSynced ? (
                <>
                  🤖 <strong>Lightweight Star Command TRAX:</strong> Updates Zurgulate, Brunophesy, PeterPlanifest & DuckPOOHnomics while keeping Scrooge Grotto 100% pure G-Agent Sheet canon. Next G-Agent sync naturally refreshes the active fare.
                </>
              ) : (
                <>
                  🟢 <strong>Zero API Calls:</strong> Anchors verified TRAX directly in Star Command across Zurgulate, Brunophesy, Tikimetry & DuckPOOHnomics.
                </>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary-btn" onClick={handleManualSubmit}>
            ✍️ LOG MANUAL TRAX
          </button>
        </div>
      </div>
    </div>
  );
};
