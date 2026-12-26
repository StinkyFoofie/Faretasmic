import React, { useState, useEffect } from 'react';
import {
  AIRLINE_FARE_LADDERS,
  AirlineFareLadder,
  getAirlineFareLadder,
} from '../../data/airlineFareLadders';
import { getAirlineBrandColor, isLightDisneyTheme } from '../../data/airlinePalette';
import { ThemeId } from '../../types';

interface FareLaddersModalProps {
  isOpen: boolean;
  preferredCarrierCode?: string;
  activeTheme?: ThemeId;
  onClose: () => void;
}

export const FareLaddersModal: React.FC<FareLaddersModalProps> = ({
  isOpen,
  preferredCarrierCode,
  activeTheme,
  onClose,
}) => {
  const [selectedCode, setSelectedCode] = useState<AirlineFareLadder['code']>('UA');
  const isLightTheme = isLightDisneyTheme(activeTheme);

  useEffect(() => {
    if (!isOpen) return;
    const matched = getAirlineFareLadder(preferredCarrierCode);
    if (matched) {
      setSelectedCode(matched.code);
    }
  }, [isOpen, preferredCarrierCode]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeAirline =
    AIRLINE_FARE_LADDERS.find((a) => a.code === selectedCode) ?? AIRLINE_FARE_LADDERS[0];
  const activeBrandColor = getAirlineBrandColor(activeAirline.code, isLightTheme);

  return (
    <div
      className="modal-overlay active"
      id="modal-fare-ladders"
      onClick={onClose}
      style={{ zIndex: 10050 }}
    >
      <div
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '94vw',
          maxWidth: '820px',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div className="modal-header" style={{ justifyContent: 'center', position: 'relative' }}>
          <span style={{ flex: 1, textAlign: 'center' }}>
            🏷️ AIRLINE CABIN &amp; FARE LADDERS
          </span>
          <button
            type="button"
            className="secondary-btn"
            aria-label="Close Fare Ladders"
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

        <div
          className="modal-body"
          style={{
            padding: '15px 18px',
            gap: '14px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Airline Selector Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {AIRLINE_FARE_LADDERS.map((airline) => {
                const isSelected = airline.code === activeAirline.code;
                const brandColor = getAirlineBrandColor(airline.code, isLightTheme);
                return (
                  <button
                    key={airline.code}
                    type="button"
                    id={`btn-fare-ladder-${airline.code.toLowerCase()}`}
                    className={`fare-ladder-carrier-btn ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => setSelectedCode(airline.code)}
                    style={{
                      ['--carrier-brand' as string]: brandColor,
                    }}
                  >
                    <span className="fare-ladder-carrier-code">{airline.code}</span>
                    <span className="fare-ladder-carrier-name">{airline.shortName}</span>
                  </button>
                );
              })}
            </div>

            <div
              style={{
                fontSize: '11px',
                color: 'var(--text-muted)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <span
                style={{
                  fontWeight: 700,
                  color: activeBrandColor,
                }}
              >
                {activeAirline.alliance}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                1st Bag: <strong style={{ color: 'var(--text-main)' }}>{activeAirline.standard1stBagFee}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                2nd Bag: <strong style={{ color: 'var(--text-main)' }}>{activeAirline.standard2ndBagFee}</strong>
              </span>
            </div>
          </div>

          {/* Carrier Quick Note */}
          <div
            style={{
              background: `color-mix(in srgb, ${activeBrandColor} ${isLightTheme ? '6%' : '9%'}, var(--bg-input))`,
              border: `1px solid color-mix(in srgb, ${activeBrandColor} 38%, var(--border))`,
              borderRadius: 'var(--radius)',
              padding: '9px 12px',
              fontSize: '11.5px',
              color: 'var(--text-main)',
              lineHeight: 1.45,
            }}
          >
            <strong style={{ color: activeBrandColor }}>{activeAirline.name}:</strong>{' '}
            {activeAirline.quickNote}
          </div>

          {/* Section 1: Primary Cabins */}
          <div>
            <div
              style={{
                fontSize: '10.5px',
                fontWeight: 800,
                letterSpacing: '0.6px',
                textTransform: 'uppercase',
                color: 'var(--text-muted)',
                marginBottom: '7px',
              }}
            >
              Primary Cabins (<span style={{ color: activeBrandColor }}>{activeAirline.name}</span>)
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                gap: '8px',
              }}
            >
              {activeAirline.primaryCabins.map((c) => (
                <div
                  key={c.cabin}
                  style={{
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                    padding: '9px 10px',
                    opacity: c.offered ? 1 : 0.55,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '6px',
                      fontSize: '10.5px',
                      color: 'var(--text-muted)',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                    }}
                  >
                    <span>
                      {c.emoji} {c.canonicalLabel}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: '12.5px',
                      fontWeight: 800,
                      color: c.offered ? activeBrandColor : 'var(--text-muted)',
                    }}
                  >
                    {c.brandedName}
                  </div>
                  <div style={{ fontSize: '10.5px', color: 'var(--text-main)', fontWeight: 700 }}>
                    {c.routeScope} · {c.includedBags}
                  </div>
                  <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', lineHeight: 1.35 }}>
                    {c.notes}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Section 2: Economy Fare Ladder */}
          <div>
            <div
              style={{
                fontSize: '10.5px',
                fontWeight: 800,
                letterSpacing: '0.6px',
                textTransform: 'uppercase',
                color: 'var(--text-muted)',
                marginBottom: '7px',
              }}
            >
              Economy Fare Ladder — North America (<span style={{ color: activeBrandColor }}>{activeAirline.code}</span>)
            </div>

            <div
              style={{
                overflowX: 'auto',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
                background: 'var(--bg-input)',
              }}
            >
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontSize: '11.5px',
                  textAlign: 'left',
                }}
              >
                <thead>
                  <tr
                    style={{
                      borderBottom: '1px solid var(--border)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-muted)',
                      fontSize: '10px',
                      textTransform: 'uppercase',
                      letterSpacing: '0.4px',
                    }}
                  >
                    <th style={{ padding: '8px 10px' }}>FARETASMIC Tier</th>
                    <th style={{ padding: '8px 10px' }}>Branded Fare</th>
                    <th style={{ padding: '8px 10px' }}>Carry-On</th>
                    <th style={{ padding: '8px 10px' }}>Checked Bags</th>
                    <th style={{ padding: '8px 10px' }}>Seats</th>
                    <th style={{ padding: '8px 10px' }}>Changes &amp; Refund</th>
                  </tr>
                </thead>
                <tbody>
                  {activeAirline.economyLadder.map((row, idx) => {
                    const tierSlug = row.tier.toLowerCase();
                    const hasFreeBags = /^[1-9]\s+free/i.test(row.checkedBags);
                    return (
                      <tr
                        key={`${row.tier}_${row.brandedName}`}
                        style={{
                          borderBottom:
                            idx !== activeAirline.economyLadder.length - 1
                              ? '1px solid var(--border)'
                              : 'none',
                          verticalAlign: 'top',
                        }}
                      >
                        <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                          <span className={`fare-tier-badge tier-${tierSlug}`}>
                            {row.tier}
                          </span>
                        </td>
                        <td style={{ padding: '9px 10px', fontWeight: 700, color: 'var(--text-main)' }}>
                          <div>{row.brandedName}</div>
                          {row.note && (
                            <div
                              style={{
                                fontSize: '10px',
                                fontWeight: 500,
                                color: 'var(--text-muted)',
                                marginTop: '2px',
                                lineHeight: 1.3,
                              }}
                            >
                              {row.note}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                          {row.carryOnIncluded ? (
                            <span style={{ color: 'var(--success)', fontWeight: 700 }}>
                              ✓ {row.carryOnLabel}
                            </span>
                          ) : (
                            <span className="fare-no-carryon">{row.carryOnLabel}</span>
                          )}
                        </td>
                        <td
                          style={{
                            padding: '9px 10px',
                            whiteSpace: 'nowrap',
                            color: hasFreeBags ? 'var(--success)' : 'var(--text-main)',
                            fontWeight: hasFreeBags ? 700 : 500,
                          }}
                        >
                          {hasFreeBags ? `🧳 ${row.checkedBags}` : row.checkedBags}
                        </td>
                        <td style={{ padding: '9px 10px', color: 'var(--text-muted)' }}>
                          {row.seatSelection}
                        </td>
                        <td style={{ padding: '9px 10px', color: 'var(--text-muted)', lineHeight: 1.35 }}>
                          {row.changesAndRefund}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Canonical Mapping Legend */}
          <div
            style={{
              fontSize: '10.5px',
              color: 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px',
              paddingTop: '2px',
            }}
          >
            <span>
              FARETASMIC! maps all airline sub-classes into 4 canonical filter tiers:{' '}
              <strong style={{ color: 'var(--text-main)' }}>
                Basic • Standard • Extra • Refundable
              </strong>
              . Hover any fare badge in Flight Specs or Tikimetry for live rule details.
            </span>
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="primary-btn"
            onClick={onClose}
            style={{ minWidth: '100px' }}
          >
            CLOSE
          </button>
        </div>
      </div>
    </div>
  );
};
