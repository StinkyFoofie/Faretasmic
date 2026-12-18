import React, { useState, useEffect } from 'react';
import { AeroFluxHolidaysModal } from './AeroFluxHolidaysModal';

interface SettingsModalProps {
  isOpen: boolean;
  currentFetches: number;
  maxFetches: number;
  isShieldEnabled: boolean;
  lockThreshold: number;
  onSave: (threshold: number, shieldEnabled: boolean, syncedFetches?: number) => void;
  onOpenOverride: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  currentFetches,
  maxFetches,
  isShieldEnabled: initialShieldEnabled,
  lockThreshold: initialLockThreshold,
  onSave,
  onOpenOverride,
  onClose,
}) => {
  const [shieldEnabled, setShieldEnabled] = useState(initialShieldEnabled);
  const [threshold, setThreshold] = useState(initialLockThreshold);
  const [fetchesInput, setFetchesInput] = useState(currentFetches);
  const [isHolidaysModalOpen, setIsHolidaysModalOpen] = useState(false);

  useEffect(() => {
    setShieldEnabled(initialShieldEnabled);
    setThreshold(initialLockThreshold);
    setFetchesInput(currentFetches);
  }, [initialShieldEnabled, initialLockThreshold, currentFetches, isOpen]);

  if (!isOpen) return null;

  // Dynamic active month window label
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
  });
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });

  const clampedFetches = Math.min(maxFetches, Math.max(0, fetchesInput || 0));
  const rem = Math.max(0, maxFetches - clampedFetches);
  const shieldPct = maxFetches > 0 ? Number(((threshold / maxFetches) * 100).toFixed(1)) : 0;

  let statusText = `🟢 SHIELDS AT THE READY (${rem} calls remaining)`;
  let statusColor = 'var(--success)';

  if (!shieldEnabled) {
    statusText = '🔴 SHIELDS DOWN (Shield Disabled)';
    statusColor = 'var(--danger)';
  } else if (clampedFetches >= threshold) {
    statusText = '🔴 SHIELDS BLOCKING (Threshold reached)';
    statusColor = 'var(--danger)';
  } else if (clampedFetches >= threshold - maxFetches * 0.1) {
    statusText = `🟡 SHIELDS WEAKENING (${rem} calls remaining)`;
    statusColor = 'var(--warning)';
  }

  return (
    <div className="modal-overlay active" id="modal-settings" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" style={{ justifyContent: 'center', position: 'relative' }}>
          <span style={{ flex: 1, textAlign: 'center' }}>⚙️ SETTINGS</span>
          <button
            className="secondary-btn"
            style={{
              position: 'absolute',
              right: '15px',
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
          <div className="form-group">
            <label>IGNAV USAGE TELEMETRY</label>
            <div style={{ paddingLeft: '14px', marginTop: '8px' }}>
              <div style={{ fontSize: '14px', color: 'var(--text-main)', fontWeight: 'bold' }}>
                <span style={{ color: 'var(--text-muted)', fontWeight: 'normal' }}>
                  Current Window:
                </span>{' '}
                {monthStart} - {monthEnd}
              </div>

              {/* Token Counter Calibration (Sync with ignav.com dashboard) */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                  marginTop: '10px',
                }}
              >
                <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                  Sync Used Calls:
                </span>
                <input
                  type="number"
                  className="form-control"
                  id="input-sync-used-calls"
                  min={0}
                  max={maxFetches}
                  value={fetchesInput}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    setFetchesInput(isNaN(parsed) ? 0 : Math.min(maxFetches, Math.max(0, parsed)));
                  }}
                  style={{ maxWidth: '82px', textAlign: 'center', padding: '4px 6px', height: '32px' }}
                />
                <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                  / {maxFetches}
                </span>
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ padding: '4px 8px', fontSize: '11px' }}
                  onClick={() => setFetchesInput(0)}
                  title="Reset counter to 0 to match a fresh Ignav balance"
                >
                  RESET 0
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ padding: '4px 8px', fontSize: '11px' }}
                  onClick={onOpenOverride}
                >
                  QUICK EDIT
                </button>
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '5px' }}>
                Ignav bills HTTP 200 live calls without quota headers—calibrate here to match your ignav.com dashboard.
              </div>

              <div
                style={{
                  marginTop: '14px',
                  padding: '10px',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                }}
              >
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 'bold',
                    color: 'var(--text-muted)',
                    marginBottom: '6px',
                    textTransform: 'uppercase',
                  }}
                >
                  Capacity Budget Assumptions
                </div>
                <ul
                  style={{
                    fontSize: '13px',
                    lineHeight: 1.6,
                    marginLeft: '20px',
                    color: 'var(--text-main)',
                  }}
                >
                  <li>
                    <strong style={{ color: 'var(--text-muted)', fontWeight: 'normal' }}>
                      Genesis Baseline Sweep:
                    </strong>{' '}
                    14 initial calls
                  </li>
                  <li>
                    <strong style={{ color: 'var(--text-muted)', fontWeight: 'normal' }}>
                      Daily Surveillance:
                    </strong>{' '}
                    2 calls / day (1 Outbound + 1 Return)
                  </li>
                  <li>
                    <strong style={{ color: 'var(--text-muted)', fontWeight: 'normal' }}>
                      Tracking Window:
                    </strong>{' '}
                    30 consecutive days (~74 calls / route)
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <hr style={{ border: 0, borderTop: '1px solid var(--border)' }} />

          <div className="form-group">
            <label>FAIL-SAFE HARD LOCK</label>
            <div style={{ paddingLeft: '14px', marginTop: '8px' }}>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  fontSize: '14px',
                  color: 'var(--text-main)',
                  textTransform: 'none',
                }}
              >
                <input
                  type="checkbox"
                  checked={shieldEnabled}
                  onChange={(e) => setShieldEnabled(e.target.checked)}
                />{' '}
                Enable Fetch Shield
              </label>
              <div
                style={{
                  fontSize: '11px',
                  color: 'var(--text-muted)',
                  marginTop: '4px',
                }}
              >
                Safety tripwire: Automatically halts live Ignav calls when the threshold is hit.
              </div>
              <div
                className="form-row"
                style={{ marginTop: '12px', alignItems: 'center' }}
              >
                <input
                  type="number"
                  className="form-control"
                  id="input-lock-threshold"
                  min="1"
                  max="9999"
                  value={threshold}
                  onChange={(e) => setThreshold(parseInt(e.target.value, 10) || 0)}
                  style={{ maxWidth: '90px', textAlign: 'center' }}
                />
                <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                  Calls Threshold ({shieldPct}%)
                </span>
              </div>
              <div
                style={{
                  fontSize: '13px',
                  color: statusColor,
                  marginTop: '12px',
                }}
                id="ui-settings-shield-status"
              >
                {statusText}
              </div>
            </div>
          </div>

          <hr style={{ border: 0, borderTop: '1px solid var(--border)' }} />

          {/* AeroFlux Section */}
          <div className="form-group">
            <label>AEROFLUX</label>
            <div style={{ paddingLeft: '14px', marginTop: '8px' }}>
              <div style={{ fontSize: '13px', color: 'var(--text-main)', marginBottom: '8px' }}>
                Calendar surge modeling and regional holiday intelligence matrix.
              </div>
              <button
                type="button"
                className="secondary-btn"
                id="btn-aeroflux-holidays"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  padding: '6px 14px',
                  fontWeight: 'bold',
                }}
                onClick={() => setIsHolidaysModalOpen(true)}
              >
                📅 Holidays
              </button>
            </div>
          </div>
        </div>
        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button className="secondary-btn" onClick={onClose}>
            CLOSE
          </button>
          <button
            className="primary-btn"
            onClick={() => onSave(threshold, shieldEnabled, clampedFetches)}
          >
            SAVE
          </button>
        </div>
      </div>

      <AeroFluxHolidaysModal
        isOpen={isHolidaysModalOpen}
        onClose={() => setIsHolidaysModalOpen(false)}
      />
    </div>
  );
};
