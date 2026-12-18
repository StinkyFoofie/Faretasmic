import React, { useState, useEffect } from 'react';
import { Route } from '../../types';

interface ManualTrueUpModalProps {
  isOpen: boolean;
  route: Route | null;
  onLogManualFare: (spot: {
    fare: number;
    carrier: string;
    leg: 'outbound' | 'return' | 'both';
    note: string;
  }) => void;
  onClose: () => void;
}

export const ManualTrueUpModal: React.FC<ManualTrueUpModalProps> = ({
  isOpen,
  route,
  onLogManualFare,
  onClose,
}) => {
  const [verifiedFare, setVerifiedFare] = useState<number | ''>(() =>
    route ? Math.round(route.currentPrice) : 350
  );
  const [carrierInput, setCarrierInput] = useState<string>(() =>
    route?.airlines?.[0] ? `${route.airlines[0]} 101` : 'DL 412'
  );
  const [legSelection, setLegSelection] = useState<'outbound' | 'return' | 'both'>('outbound');
  const [observationNotes, setObservationNotes] = useState<string>('');

  // Sync defaults whenever opened for the active route
  useEffect(() => {
    if (isOpen && route) {
      setVerifiedFare(Math.round(route.currentPrice));
      setCarrierInput(route.airlines?.[0] ? `${route.airlines[0]} 101` : 'DL 412');
      setLegSelection('outbound');
      setObservationNotes('');
    }
  }, [isOpen, route?.id]);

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
      leg: legSelection,
      note: observationNotes.trim(),
    });
  };

  return (
    <div className="modal-overlay active" id="modal-true-up" onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: '520px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span>✍️ MANUAL TRUE-UP / SPOT (0 CREDITS)</span>
          <button
            className="secondary-btn"
            style={{
              width: '32px',
              height: '32px',
              padding: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
              Log verified fares observed directly on an airline portal or Google Flights to anchor your Oracle baseline with zero Ignav API usage.
            </p>

            <div className="form-row">
              <div className="form-group" style={{ flex: 1 }}>
                <label>VERIFIED FARE ({route.currency})</label>
                <input
                  type="number"
                  className="form-control"
                  min={1}
                  value={verifiedFare}
                  onChange={(e) => setVerifiedFare(parseFloat(e.target.value) || '')}
                  placeholder="e.g. 389"
                  style={{ fontWeight: 'bold', fontSize: '16px' }}
                />
              </div>
              <div className="form-group" style={{ flex: 1 }}>
                <label>CARRIER / FLIGHT #</label>
                <input
                  type="text"
                  className="form-control"
                  value={carrierInput}
                  onChange={(e) => setCarrierInput(e.target.value)}
                  placeholder="e.g. DL 412"
                />
              </div>
            </div>

            <div className="form-group">
              <label>APPLY OBSERVATION TO LEG:</label>
              <div
                style={{
                  display: 'flex',
                  gap: '14px',
                  alignItems: 'center',
                  marginTop: '4px',
                  fontSize: '13px',
                }}
              >
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', textTransform: 'none' }}>
                  <input
                    type="radio"
                    name="trueup-leg"
                    value="outbound"
                    checked={legSelection === 'outbound'}
                    onChange={() => setLegSelection('outbound')}
                  />{' '}
                  Outbound Anchor
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', textTransform: 'none' }}>
                  <input
                    type="radio"
                    name="trueup-leg"
                    value="return"
                    checked={legSelection === 'return'}
                    onChange={() => setLegSelection('return')}
                  />{' '}
                  Return Anchor
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', textTransform: 'none' }}>
                  <input
                    type="radio"
                    name="trueup-leg"
                    value="both"
                    checked={legSelection === 'both'}
                    onChange={() => setLegSelection('both')}
                  />{' '}
                  Both Legs
                </label>
              </div>
            </div>

            <div className="form-group">
              <label>OBSERVATION NOTES (Optional)</label>
              <input
                type="text"
                className="form-control"
                value={observationNotes}
                onChange={(e) => setObservationNotes(e.target.value)}
                placeholder="e.g. Google Flights flash deal, includes carry-on, Main Cabin"
              />
            </div>

            <div
              style={{
                background: 'var(--bg-input)',
                padding: '10px',
                borderLeft: '4px solid var(--success)',
                fontSize: '12px',
                color: 'var(--text-main)',
                lineHeight: 1.4,
              }}
            >
              🟢 <strong>ZERO API IMPACT:</strong> Anchors observed price directly into the timeline, updates the Oracle gauge, and pins your observation note to the itinerary.
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button className="secondary-btn" onClick={onClose}>
            CANCEL
          </button>
          <button className="primary-btn" onClick={handleManualSubmit}>
            📌 Log Verified Fare
          </button>
        </div>
      </div>
    </div>
  );
};
