import React, { useEffect } from 'react';
import { Route, CabinClass } from '../../types';
import { generateCabinSpecificTrajectory } from '../../engine/aeroflux';
import { MarketObservation } from '../../services/marketVault';
import { computeBrunophesyGrounding } from '../../engine/vaultAnalytics';

interface BrunophesyInputsModalProps {
  route: Route;
  activeCabin: CabinClass;
  vaultObservations?: MarketObservation[];
  onClose: () => void;
}

const CABIN_LABELS: Record<CabinClass, string> = {
  economy: 'Economy',
  premium: 'Premium Economy',
  business: 'Business',
  first: 'First',
};

export const BrunophesyInputsModal: React.FC<BrunophesyInputsModalProps> = ({
  route,
  activeCabin,
  vaultObservations = [],
  onClose,
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Trajectory & Volatility calculations matching OraclePanel
  const effectiveDataPoints = generateCabinSpecificTrajectory(route, activeCabin);
  const effectiveCurrentPrice = effectiveDataPoints[0] || route.currentPrice;

  const maxVal = Math.max(...effectiveDataPoints);
  const minVal = Math.min(...effectiveDataPoints);
  const modelHigh = Math.ceil(maxVal * 1.10);
  const modelLow = Math.floor(minVal * 0.90);
  const modelMid = Math.round((modelHigh + modelLow) / 2);

  const grounding = computeBrunophesyGrounding(route, activeCabin, vaultObservations, {
    cLow: modelLow,
    cMid: modelMid,
    cHigh: modelHigh,
  });

  const cHigh = grounding.isGrounded ? grounding.blendedHigh : modelHigh;
  const cLow = grounding.isGrounded ? grounding.blendedLow : modelLow;
  const cMid = grounding.isGrounded ? grounding.blendedMid : modelMid;

  const n = effectiveDataPoints.length;
  const mean = effectiveDataPoints.reduce((acc, v) => acc + v, 0) / (n || 1);
  const variance = effectiveDataPoints.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (n || 1);
  const stdDev = Math.sqrt(variance);
  const volatilityRatio = stdDev / Math.max(1, mean);

  // 3-day slope / empirical vault drift
  const p0 = effectiveDataPoints[0] ?? effectiveCurrentPrice;
  const p3 = effectiveDataPoints[Math.min(3, n - 1)] ?? p0;
  const slope3d = p0 - p3;
  let trendLabel = '⚖️ Stable Plateau';
  if (grounding.isGrounded && grounding.empiricalTrendLabel) {
    trendLabel = grounding.empiricalTrendLabel;
  } else if (slope3d < -6) {
    trendLabel = `📉 Downward Drift (-$${Math.abs(slope3d)} / 3d)`;
  } else if (slope3d > 6) {
    trendLabel = `📈 Climbing Trend (+$${slope3d} / 3d)`;
  }

  // AP Curve countdown
  let daysToDep = 0;
  let apTierLabel = 'Prime Booking Window';
  let apTierColor = 'var(--success)';
  if (route.depDate) {
    const dep = new Date(route.depDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    daysToDep = Math.ceil((dep.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

    if (daysToDep <= 7) {
      apTierLabel = '🔴 Critical Last-Minute Distress Tier (<7 Days)';
      apTierColor = 'var(--danger)';
    } else if (daysToDep <= 14) {
      apTierLabel = '🟠 14-Day Walk-Up Curve Tier (7-14 Days)';
      apTierColor = 'var(--warning)';
    } else if (daysToDep <= 21) {
      apTierLabel = '🟡 21-Day Advance Purchase Tier (14-21 Days)';
      apTierColor = 'var(--warning)';
    } else {
      apTierLabel = `🟢 Prime Early Booking Window (${daysToDep} Days Out)`;
      apTierColor = 'var(--success)';
    }
  }

  // Leg split balance
  const outboundAnchor = effectiveDataPoints[0] ?? 0;
  const returnAnchor = effectiveDataPoints[route.horizon - 1] ?? 0;
  const splitDiff = outboundAnchor - returnAnchor;
  let splitBiasLabel = 'Balanced Split';
  if (splitDiff > 15) {
    splitBiasLabel = `Outbound Heavy (+$${Math.abs(splitDiff)} vs return)`;
  } else if (splitDiff < -15) {
    splitBiasLabel = `Return Heavy (+$${Math.abs(splitDiff)} vs outbound)`;
  } else {
    splitBiasLabel = `Balanced (~$${outboundAnchor} / leg)`;
  }

  // Target fare status
  const targetFare = route.targetFares?.[activeCabin];
  const targetDelta = targetFare !== undefined ? effectiveCurrentPrice - targetFare : null;
  const isTargetHit = targetDelta !== null && targetDelta <= 0;

  const pre = route.preBuffer !== undefined ? Number(route.preBuffer) : 0;
  const core = route.coreSpan !== undefined ? Number(route.coreSpan) : 14;
  const post = route.postBuffer !== undefined ? Number(route.postBuffer) : 0;
  const totalHorizon = route.horizon || (pre + core + post);

  return (
    <div className="modal-overlay active" id="modal-brunophesy-inputs" onClick={onClose}>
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
        {/* Header */}
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '20px' }}>📐</span>
            <div>
              <div className="modal-title" style={{ fontSize: '16px', lineHeight: 1.2 }}>
                Brunophesy Input Matrix & Telemetry
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                {route.tag} • Viewing: {CABIN_LABELS[activeCabin]}
              </div>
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

        {/* Modal Body: 5 Mathematical Pillars */}
        <div className="modal-body" style={{ padding: '16px', gap: '14px', overflowY: 'auto' }}>
          {/* Pillar 1: Vector Sweep Buffers */}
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
              📐 1. Vector Sweep Buffers & Date Flexibility
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px', fontSize: '12.5px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Pre-Departure Buffer:</span>
                <strong>{pre} Day{pre === 1 ? '' : 's'} (Scanning earlier flights)</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Core Anchor Span:</span>
                <strong>{core} Day{core === 1 ? '' : 's'} (Trip duration)</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Post-Return Buffer:</span>
                <strong>{post} Day{post === 1 ? '' : 's'} (Scanning later flights)</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--accent)', fontWeight: 800 }}>
                <span>Total Genesis Horizon:</span>
                <span>{totalHorizon} Continuous Model Days</span>
              </div>
            </div>
          </div>

          {/* Pillar 2: Volatility & Market Archetype */}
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
              📊 2. Volatility & Market Archetype
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px', fontSize: '12.5px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Market Archetype:</span>
                <strong>{route.archetypeLabel || 'Standard Corridor'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Volatility Ratio (σ/μ):</span>
                <strong>{volatilityRatio.toFixed(3)} ({volatilityRatio < 0.12 ? '🟢 Stable' : '🟡 Volatile'})</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>3-Day Price Velocity:</span>
                <strong>{trendLabel}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>Mean Fare (μ) & Spread (σ):</span>
                <strong>${Math.round(mean)} (±${Math.round(stdDev)})</strong>
              </div>
            </div>
          </div>

          {/* Pillar 3: Spectrum Bounds & Price Corridors */}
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
              🎯 3. Spectrum Bounds & Equilibrium Corridors
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px', fontSize: '12.5px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Corridor Floor (cLow):</span>
                <strong style={{ color: 'var(--success)' }}>${cLow} (10th percentile floor)</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Fair Value Anchor (cMid):</span>
                <strong>${cMid} (Corridor median)</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Surge Ceiling (cHigh):</span>
                <strong style={{ color: 'var(--danger)' }}>${cHigh} (Surge barrier)</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>Leg Split Bias:</span>
                <strong>{splitBiasLabel}</strong>
              </div>
            </div>
          </div>

          {/* Pillar 4: Advance Purchase Curve */}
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
              ⏳ 4. Airline Advance Purchase (AP) Curve
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px', fontSize: '12.5px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Days to Departure:</span>
                <strong>{daysToDep > 0 ? `${daysToDep} Days Out` : 'Departs Today / Past'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>Active Booking Tier:</span>
                <strong style={{ color: apTierColor }}>{apTierLabel}</strong>
              </div>
            </div>
          </div>

          {/* Pillar 5: Target Surveillance Alignment */}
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
              🎯 5. Target Surveillance Alignment
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px', fontSize: '12.5px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Current Fare:</span>
                <strong>${effectiveCurrentPrice} {route.currency}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Configured Target:</span>
                <strong>{targetFare !== undefined ? `$${targetFare} ${route.currency}` : 'Target Not Set'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>Status:</span>
                {targetFare !== undefined ? (
                  isTargetHit ? (
                    <strong style={{ color: 'var(--success)' }}>
                      🎉 TARGET UNLOCKED (-${Math.abs(targetDelta!)} under budget)
                    </strong>
                  ) : (
                    <strong style={{ color: 'var(--warning)' }}>
                      +${targetDelta} above target
                    </strong>
                  )
                ) : (
                  <span>Set target in Zurgulate window</span>
                )}
              </div>
            </div>
          </div>

          {/* Pillar 6: Scrooge Grotto Empirical Grounding (Live-Only) */}
          <div
            style={{
              background: 'var(--bg-input)',
              border: `1px solid ${grounding.isGrounded ? 'var(--accent)' : 'var(--border)'}`,
              borderRadius: 'var(--radius)',
              padding: '12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ fontSize: '11px', fontWeight: 800, color: 'var(--accent)', textTransform: 'uppercase' }}>
              🪙 6. Scrooge Grotto Empirical Grounding (Live Only)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '6px', fontSize: '12.5px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Grounding Status:</span>
                <strong style={{ color: grounding.isGrounded ? 'var(--success)' : 'var(--text-muted)' }}>
                  {grounding.isGrounded
                    ? `🟢 Active (${grounding.liveSampleCount} Live ${grounding.liveSampleCount === 1 ? 'Hunny' : 'Hunnys'} • ${Math.round(grounding.blendWeight * 100)}% Vault Weight)`
                    : `Model-Only (${grounding.liveSampleCount}/3 Live Hunnys for this trip)`}
                </strong>
              </div>
              {grounding.observedMin !== null && grounding.observedMedian !== null && (
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Live Observed Min / Median:</span>
                  <strong>
                    ${grounding.observedMin} / ${grounding.observedMedian} {route.currency}
                  </strong>
                </div>
              )}
              {grounding.mae !== null && (
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>AeroFlux Accuracy (MAE):</span>
                  <strong>
                    ±${grounding.mae} ({grounding.biasLabel})
                  </strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>Fare Bucket Depth (#1 vs #2):</span>
                {grounding.flashDealGapDollars !== null ? (
                  <strong style={{ color: grounding.isThinBucket ? 'var(--warning)' : 'var(--text-main)' }}>
                    {grounding.isThinBucket
                      ? `🔥 Thin Bucket (+$${grounding.flashDealGapDollars} / +${grounding.flashDealGapPct}% • +8% Conviction)`
                      : `Healthy Depth (+$${grounding.flashDealGapDollars} / +${grounding.flashDealGapPct}%)`}
                  </strong>
                ) : (
                  <span style={{ color: 'var(--text-muted)' }}>Awaiting live multi-offer Hunny</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="modal-footer" style={{ padding: '12px 16px', display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="secondary-btn" onClick={onClose}>
            Close Matrix
          </button>
        </div>
      </div>
    </div>
  );
};
