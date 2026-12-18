import React, { useState, useEffect } from 'react';
import { Route, CabinClass } from '../types';
import { generateCabinSpecificTrajectory } from '../engine/aeroflux';
import { useOutsideClick } from '../hooks/useOutsideClick';

interface TargetSurveillanceBoxProps {
  route: Route;
  activeCabin: CabinClass;
  onCabinChange: (cabin: CabinClass) => void;
  onUpdateTargetFare: (cabin: CabinClass, fare: number | undefined) => void;
  onAutoAnchorTarget: (cabin: CabinClass) => void;
}

const CABIN_LABELS: Record<CabinClass, string> = {
  economy: 'Economy',
  premium: 'Premium Economy',
  business: 'Business',
  first: 'First',
};

export const TargetSurveillanceBox: React.FC<TargetSurveillanceBoxProps> = ({
  route,
  activeCabin,
  onCabinChange,
  onUpdateTargetFare,
  onAutoAnchorTarget,
}) => {
  const [isCabinSelectOpen, setIsCabinSelectOpen] = useState(false);
  const cabinSelectRef = useOutsideClick<HTMLDivElement>(isCabinSelectOpen, () =>
    setIsCabinSelectOpen(false)
  );

  // Compute effective current price for selected cabin
  const effectivePoints = generateCabinSpecificTrajectory(route, activeCabin);
  const effectiveCurrentPrice = effectivePoints[0] || route.currentPrice;

  const currentTarget = route.targetFares?.[activeCabin];
  const [inputValue, setInputValue] = useState<string>(
    currentTarget !== undefined ? currentTarget.toString() : ''
  );

  // Synchronize input value when active cabin or route.targetFares changes
  useEffect(() => {
    const val = route.targetFares?.[activeCabin];
    setInputValue(val !== undefined ? val.toString() : '');
  }, [activeCabin, route.targetFares]);

  // Commit value only on explicit Enter or blur (no toasts per keystroke!)
  const handleCommit = () => {
    const trimmed = inputValue.trim();
    if (trimmed === '') {
      if (currentTarget !== undefined) {
        onUpdateTargetFare(activeCabin, undefined);
      }
      return;
    }
    const parsed = parseFloat(trimmed);
    if (!isNaN(parsed) && parsed > 0) {
      const rounded = Math.round(parsed);
      if (rounded !== currentTarget) {
        onUpdateTargetFare(activeCabin, rounded);
      }
    } else {
      // Revert if invalid
      setInputValue(currentTarget !== undefined ? currentTarget.toString() : '');
    }
  };

  const delta = currentTarget !== undefined ? effectiveCurrentPrice - currentTarget : null;
  const isTargetMet = delta !== null && delta <= 0;
  const pctDelta = currentTarget && currentTarget > 0 ? Math.round((Math.abs(delta!) / currentTarget) * 100) : 0;

  // Spectrum bounds calculation for historical price gauge
  const maxVal = Math.max(...effectivePoints);
  const minVal = Math.min(...effectivePoints);
  const cHigh = Math.ceil(maxVal * 1.10);
  const cLow = Math.floor(minVal * 0.90);
  const cRange = Math.max(1, cHigh - cLow);

  let percent = ((effectiveCurrentPrice - cLow) / cRange) * 100;
  if (percent < 5) percent = 5;
  if (percent > 95) percent = 95;

  let percentTarget: number | null = null;
  if (currentTarget !== undefined) {
    let tPct = ((currentTarget - cLow) / cRange) * 100;
    if (tPct < 3) tPct = 3;
    if (tPct > 97) tPct = 97;
    percentTarget = tPct;
  }

  let pillLabel = '';
  if (delta !== null) {
    if (delta === 0) {
      pillLabel = '🎯 ON TARGET ($0)';
    } else if (isTargetMet) {
      pillLabel = `-$${Math.abs(delta)} (-${pctDelta}%) from 🎯`;
    } else {
      pillLabel = `+$${delta} (+${pctDelta}%) from 🎯`;
    }
  }

  return (
    <div className="panel target-surveillance-panel" id="panel-target-surveillance" style={{ paddingBottom: '18px' }}>
      {/* Row 1: Middle-aligned Title by itself with Symmetrical Water Pistol Emojis */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          marginBottom: '8px',
          width: '100%',
          gap: '8px',
        }}
      >
        <div
          className="panel-title"
          style={{
            margin: 0,
            textAlign: 'center',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
          }}
        >
          <span>🔫</span>
          <span>Zurgulate</span>
          <span style={{ display: 'inline-block', transform: 'scaleX(-1)' }}>🔫</span>
        </div>
      </div>

      <div className="form-row" style={{ alignItems: 'flex-start', gap: '8px' }}>
        {/* Left Column: Cabin Selector */}
        <div
          ref={cabinSelectRef}
          className={`custom-select ${isCabinSelectOpen ? 'open' : ''}`}
          id="cs-target-cabin"
          style={{ flex: '1.1' }}
        >
          <div
            className="custom-select-trigger custom-select-trigger-centered"
            style={{ height: '34px', fontSize: '12px', padding: '4px 8px' }}
            onClick={() => setIsCabinSelectOpen(!isCabinSelectOpen)}
          >
            <span className="c-text">💺 {CABIN_LABELS[activeCabin]}</span>
            <span className="c-arrow">▼</span>
          </div>
          {isCabinSelectOpen && (
            <div className="custom-select-options" style={{ display: 'block', zIndex: 100 }}>
              {(Object.keys(CABIN_LABELS) as CabinClass[]).map((c) => (
                <div
                  key={c}
                  className={`custom-option ${activeCabin === c ? 'selected' : ''}`}
                  onClick={() => {
                    onCabinChange(c);
                    setIsCabinSelectOpen(false);
                  }}
                  style={{ fontSize: '12px', padding: '6px 10px' }}
                >
                  💺 {CABIN_LABELS[c]}
                  {route.targetFares?.[c] && (
                    <span style={{ fontSize: '10px', opacity: 0.8, marginLeft: '6px' }}>
                      (${route.targetFares[c]})
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Column: Target Hit Pill, Target Fare Input & 🎯 25th% Button Stacked */}
        <div style={{ flex: '1', display: 'flex', flexDirection: 'column', gap: '5px' }}>
          {/* Hit Target Pill: Positioned above the currency field */}
          {currentTarget !== undefined && (
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1px' }}>
              <span
                className={`target-delta-pill ${isTargetMet ? 'pill-met' : 'pill-active'}`}
                style={{
                  fontSize: '9.5px',
                  padding: '2px 8px',
                  borderRadius: '12px',
                  fontWeight: 'bold',
                  background: isTargetMet ? 'var(--success)' : 'var(--warning)',
                  color: 'var(--text-inverse)',
                  whiteSpace: 'nowrap',
                  textAlign: 'center',
                  boxShadow: isTargetMet ? '0 0 8px var(--success)' : undefined,
                }}
              >
                {pillLabel}
              </span>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', position: 'relative', width: '100%' }}>
            <span
              style={{
                position: 'absolute',
                left: '8px',
                color: 'var(--text-muted)',
                fontSize: '13px',
                fontWeight: 'bold',
                pointerEvents: 'none',
              }}
            >
              $
            </span>
            <input
              type="number"
              className="form-control"
              id="input-target-fare-val"
              placeholder="Target (↵)"
              title="Type target fare and press Enter ↵ to save"
              min={1}
              max={99999}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCommit();
                }
              }}
              onBlur={handleCommit}
              style={{
                height: '34px',
                width: '100%',
                paddingLeft: '22px',
                paddingRight: '24px',
                fontSize: '13px',
                fontWeight: 'bold',
                borderColor: isTargetMet ? 'var(--success)' : undefined,
                boxShadow: isTargetMet ? '0 0 6px var(--success)' : undefined,
              }}
            />
            <button
              type="button"
              onClick={handleCommit}
              title="Press to save target"
              style={{
                position: 'absolute',
                right: '4px',
                background: 'transparent',
                border: 'none',
                color: 'var(--accent)',
                fontSize: '12px',
                fontWeight: 'bold',
                cursor: 'pointer',
                padding: '2px',
                lineHeight: 1,
              }}
            >
              ↵
            </button>
          </div>

          <button
            type="button"
            className="secondary-btn"
            id="btn-auto-set-target"
            onClick={() => onAutoAnchorTarget(activeCabin)}
            style={{
              fontSize: '11px',
              padding: '3px 6px',
              height: '26px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              color: 'var(--accent)',
              borderColor: 'var(--border)',
              width: '100%',
              fontWeight: 700,
            }}
            title="Anchor target to 25th percentile of historical price trajectory"
          >
            <span>
              🎯 25<sup style={{ fontSize: '8px', position: 'relative', top: '-2px', lineHeight: 0, fontWeight: 800 }}>th</sup>%
            </span>
          </button>
        </div>
      </div>

      {/* Historical Price Spectrum Gauge Relocated to Bottom of Zurgulate */}
      <div
        style={{
          marginTop: '6px',
          fontSize: '11px',
          color: 'var(--text-muted)',
          fontWeight: 'bold',
          textAlign: 'center',
          letterSpacing: '0.3px',
        }}
      >
        HISTORICAL PRICE GAUGE ({route.horizon}-DAY SET)
      </div>
      <div
        className="gauge-container"
        id="container-price-spectrum-gauge"
        style={{ position: 'relative', margin: '4px 0 22px 0' }}
      >
        <div className="gauge-segment gauge-low" id="ui-gauge-low-bounds">
          ${cLow}
        </div>
        <div className="gauge-segment gauge-typ">TYPICAL</div>
        <div className="gauge-segment gauge-hi" id="ui-gauge-hi-bounds">
          ${cHigh}
        </div>

        {/* Current Price Marker */}
        <div
          className="gauge-marker"
          id="ui-gauge-needle"
          style={{ left: `${percent}%` }}
          title={`Current Price: $${effectiveCurrentPrice}`}
        />

        {/* Target Fare Pin Marker with bottom 🎯 emoji */}
        {percentTarget !== null && (
          <div
            className="gauge-target-marker"
            id="ui-gauge-target-pin"
            style={{
              position: 'absolute',
              left: `${percentTarget}%`,
              top: '-5px',
              width: '3px',
              height: '48px',
              background: 'var(--warning)',
              boxShadow: '0 0 8px var(--warning)',
              transform: 'translateX(-50%)',
              zIndex: 4,
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              pointerEvents: 'auto',
              transition: 'left 0.3s ease',
            }}
            title={`Target Budget: $${currentTarget} (${CABIN_LABELS[activeCabin]})`}
          >
            <span
              style={{
                position: 'absolute',
                bottom: '-15px',
                left: '50%',
                transform: 'translateX(-50%)',
                fontSize: '14px',
                lineHeight: 1,
                filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.6))',
                userSelect: 'none',
                pointerEvents: 'none',
              }}
            >
              🎯
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
