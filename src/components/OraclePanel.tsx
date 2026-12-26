import React from 'react';
import { Route, CabinClass } from '../types';
import { generateCabinSpecificTrajectory } from '../engine/aeroflux';
import { MarketObservation } from '../services/marketVault';
import { computeBrunophesyGrounding } from '../engine/vaultAnalytics';

interface OraclePanelProps {
  route: Route;
  activeCabin?: CabinClass;
  vaultObservations?: MarketObservation[];
  onOpenInputsModal?: () => void;
}

export const OraclePanel: React.FC<OraclePanelProps> = ({
  route,
  activeCabin = 'economy',
  vaultObservations = [],
  onOpenInputsModal,
}) => {
  const effectiveDataPoints = generateCabinSpecificTrajectory(route, activeCabin);
  const effectiveCurrentPrice = effectiveDataPoints[0] || route.currentPrice;

  const maxVal = Math.max(...effectiveDataPoints);
  const minVal = Math.min(...effectiveDataPoints);
  const modelHigh = Math.ceil(maxVal * 1.10);
  const modelLow = Math.floor(minVal * 0.90);
  const modelMid = Math.round((modelHigh + modelLow) / 2);

  // Part 3: Live-Only Progressive Brunophesy Grounding (strictly mode === 'live', activates at 3+ pulls)
  const grounding = computeBrunophesyGrounding(route, activeCabin, vaultObservations, {
    cLow: modelLow,
    cMid: modelMid,
    cHigh: modelHigh,
  });

  const cHigh = grounding.isGrounded ? grounding.blendedHigh : modelHigh;
  const cLow = grounding.isGrounded ? grounding.blendedLow : modelLow;
  const cMid = grounding.isGrounded ? grounding.blendedMid : modelMid;
  const cRange = Math.max(1, cHigh - cLow);

  const latestGoogleInsight = (() => {
    if (grounding.googleFlightInsight && grounding.googleFlightInsight.trim()) {
      return grounding.googleFlightInsight.trim();
    }
    if (route.latestNote && route.latestNote.startsWith('🤖 G-Agent:')) {
      const stripped = route.latestNote.replace(/^🤖\s*G-Agent:\s*/i, '').trim();
      if (stripped && !stripped.startsWith('$')) return stripped;
    }
    return null;
  })();

  const latestInsightMeta = (() => {
    const rawTs = grounding.latestObservedAt || route.latestPullAt;
    if (!rawTs) return null;
    const d = new Date(rawTs);
    if (Number.isNaN(d.getTime())) return null;
    try {
      const dateLabel = d.toLocaleDateString('en-US', {
        month: 'short',
        day: '2-digit',
        year: 'numeric',
      });
      const timePart = d.toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        timeZoneName: 'short',
      });
      return { dateLabel, fullLabel: `${dateLabel} @ ${timePart}` };
    } catch {
      return null;
    }
  })();

  // Standard deviation and volatility ratio
  const n = effectiveDataPoints.length;
  const mean = effectiveDataPoints.reduce((acc, v) => acc + v, 0) / (n || 1);
  const variance = effectiveDataPoints.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (n || 1);
  const stdDev = Math.sqrt(variance);
  const volatilityRatio = stdDev / Math.max(1, mean);

  // 3-day synthetic slope OR real empirical vault drift when grounded
  const p0 = effectiveDataPoints[0] ?? effectiveCurrentPrice;
  const p3 = effectiveDataPoints[Math.min(3, n - 1)] ?? p0;
  const slope3d = p0 - p3;
  let trendLabel = '⚖️ Stable Plateau';
  if (grounding.isGrounded && grounding.empiricalTrendLabel) {
    trendLabel = grounding.empiricalTrendLabel;
  } else if (slope3d < -6) {
    trendLabel = `📉 Downward Drift (-$${Math.abs(slope3d)}/3d)`;
  } else if (slope3d > 6) {
    trendLabel = `📈 Climbing Trend (+$${slope3d}/3d)`;
  }

  // Dynamic Full-Spectrum Conviction (28% - 95%), boosted +8% on live thin-bucket flash deals
  let dynamicScore = Math.round(84 - (volatilityRatio * 115));
  if (effectiveCurrentPrice <= cLow * 1.05) dynamicScore += 8;
  if (grounding.isGrounded && grounding.empiricalSlope !== null && grounding.empiricalSlope <= -10) {
    dynamicScore += 6;
  } else if (!grounding.isGrounded && slope3d < -8) {
    dynamicScore += 6;
  }
  if (volatilityRatio > 0.20) dynamicScore -= 16;
  if (grounding.isGrounded && grounding.convictionBoost > 0) {
    dynamicScore += grounding.convictionBoost;
  }
  const confidenceScore = Math.min(95, Math.max(28, dynamicScore));

  // Drop vs Mid
  const drop = Math.round(((cMid - effectiveCurrentPrice) / cMid) * 100);
  const isBuy = effectiveCurrentPrice < cMid;

  // Spectrum gauge needle percentage
  let percent = ((effectiveCurrentPrice - cLow) / cRange) * 100;
  if (percent < 5) percent = 5;
  if (percent > 95) percent = 95;

  // Target fare on spectrum gauge
  const targetFare = route.targetFares?.[activeCabin];
  let percentTarget: number | null = null;
  let isTargetHit = false;
  let targetDelta = 0;

  if (targetFare !== undefined) {
    let tPct = ((targetFare - cLow) / cRange) * 100;
    if (tPct < 3) tPct = 3;
    if (tPct > 97) tPct = 97;
    percentTarget = tPct;
    targetDelta = effectiveCurrentPrice - targetFare;
    isTargetHit = targetDelta <= 0;
  }

  // Pillar 2: Multi-Tiered Airline 21/14/7-Day Advance Purchase (AP) Curve
  let actionByDateLabel = 'Within 14 Days';
  let actionByCountdown = '14d buffer';
  let isActionUrgent = false;

  if (route.depDate) {
    const dep = new Date(route.depDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const daysToDep = Math.ceil((dep.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

    actionByDateLabel = dep.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });

    if (daysToDep <= 7) {
      actionByCountdown = '🔴 Critical: Last-Minute Distress (<7d)';
      isActionUrgent = true;
    } else if (daysToDep <= 14) {
      actionByCountdown = `🟠 14-Day Walk-Up Tier (${daysToDep}d left)`;
      isActionUrgent = true;
    } else if (daysToDep <= 21) {
      actionByCountdown = `🟡 21-Day Advance Tier (${daysToDep}d left)`;
    } else {
      actionByCountdown = `🟢 Prime Booking Window (${daysToDep}d to dep)`;
    }
  }

  // Pillar 3: Outbound vs Return split leg bias
  const outboundAnchor = effectiveDataPoints[0] ?? 0;
  const returnAnchor = effectiveDataPoints[route.horizon - 1] ?? 0;
  const splitDiff = outboundAnchor - returnAnchor;
  let splitBiasLabel = 'Balanced Split';
  if (splitDiff > 15) {
    splitBiasLabel = `Outbound Heavy (+$${Math.abs(splitDiff)} vs return)`;
  } else if (splitDiff < -15) {
    splitBiasLabel = `Return Heavy (+$${Math.abs(splitDiff)} vs outbound)`;
  } else {
    splitBiasLabel = `Balanced (~$${outboundAnchor}/leg)`;
  }

  // Pillar 4: Target delta
  let targetDeltaLabel = 'Target: Not Set';
  if (targetFare !== undefined) {
    if (isTargetHit) {
      targetDeltaLabel = `🎯 TARGET REACHED (-$${Math.abs(targetDelta)} ${route.currency})`;
    } else {
      targetDeltaLabel = `+$${targetDelta} ${route.currency} above target`;
    }
  }

  // Speedometer Needle Math: Theta = (Confidence * 1.8) - 90 deg (from -90 to +90 deg)
  const needleAngle = (confidenceScore * 1.8) - 90;

  // Confidence Range Coloring (0-50% Red, 51-75% Yellow, 76-100% Green)
  let rangeColor = 'var(--danger)';
  let pillTextColor = '#ffffff';
  if (confidenceScore >= 76) {
    rangeColor = 'var(--success)';
    pillTextColor = '#ffffff';
  } else if (confidenceScore >= 51) {
    rangeColor = 'var(--warning)';
    pillTextColor = '#18181b';
  } else {
    rangeColor = 'var(--danger)';
    pillTextColor = '#ffffff';
  }

  // Geometry for animated percentage label on the outer perimeter:
  const cx = 105;
  const cy = 95;
  const outerR = 88;
  const rad = (needleAngle * Math.PI) / 180;
  const labelX = cx + outerR * Math.sin(rad);
  const labelY = cy - outerR * Math.cos(rad);

  // 3-Stage Traffic Light Recommendation Assessment with Target-Aware Priority:
  const dollarDiff = Math.abs(Math.round(effectiveCurrentPrice - cMid));
  const surgeAmount = Math.round(((effectiveCurrentPrice - cMid) / cMid) * 100);
  let trafficLightState: 'buy' | 'wait' | 'surge' = 'wait';
  let trafficIcon = '🟡';
  let trafficStatus = 'WAIT & TRACK';
  let trafficAssessment = 'Fair Price Corridor';

  if (isTargetHit && targetFare !== undefined) {
    trafficLightState = 'buy';
    trafficIcon = '🟢';
    const underBudget = Math.abs(targetDelta);
    trafficStatus = 'TARGET UNLOCKED';
    trafficAssessment = underBudget > 0
      ? `$${underBudget} Under Budget`
      : 'Exact Budget Met';
  } else if (isBuy && drop >= 3) {
    trafficLightState = 'buy';
    trafficIcon = '🟢';
    trafficStatus = 'BUY NOW';
    trafficAssessment = `$${dollarDiff} Below Typical`;
  } else if (surgeAmount > 10 || isActionUrgent) {
    trafficLightState = 'surge';
    trafficIcon = '🔴';
    trafficStatus = 'SURGE WARNING';
    trafficAssessment = `$${dollarDiff} Above Average`;
  } else {
    trafficLightState = 'wait';
    trafficIcon = '🟡';
    trafficStatus = 'WAIT & TRACK';
    trafficAssessment = 'Fair Price Corridor';
  }

  return (
    <div className="panel" id="panel-oracle" style={{ display: 'flex' }}>
      {/* Oracle Header with Centered Title & Top-Right Ruler Button */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
          width: '100%',
          marginBottom: '2px',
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
          <span>🔮</span>
          <span>BRUNOPHESY</span>
          <span>🔮</span>
        </div>
        {onOpenInputsModal && (
          <button
            type="button"
            className="secondary-btn btn-icon"
            id="ui-btn-brunophesy-inputs"
            onClick={onOpenInputsModal}
            title="Inspect Brunophesy Input Matrix & Mathematical Vectors"
            style={{
              position: 'absolute',
              right: 0,
              top: '50%',
              transform: 'translateY(-50%)',
              height: '24px',
              width: '24px',
              padding: 0,
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 'var(--radius)',
              borderColor: 'var(--border)',
            }}
          >
            <span>📐</span>
          </button>
        )}
      </div>

      {/* Responsive 2-Column Body: Smolder + Verdict (Left) | 4 KPIs + Google Insight (Right) */}
      <div className="oracle-body-split">
        <div className="oracle-left-half">
          {/* Speedometer Confidence Dial SVG with Animated Orbiting Percentage */}
          <div
            className="speedometer-wrapper"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          margin: '2px 0 6px 0',
        }}
      >
        <div style={{ position: 'relative', width: '210px', height: '115px' }}>
          <svg width="210" height="115" viewBox="0 0 210 115">
            <defs>
              <linearGradient id="gaugeArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="var(--danger)" />
                <stop offset="50%" stopColor="var(--warning)" />
                <stop offset="100%" stopColor="var(--success)" />
              </linearGradient>
            </defs>

            {/* Gauge Background Track (Semi-circle radius 68 from 37,95 to 173,95) */}
            <path
              d="M 37 95 A 68 68 0 0 1 173 95"
              fill="none"
              stroke="var(--bg-input)"
              strokeWidth="12"
              strokeLinecap="round"
            />

            {/* Zone 1: Low Confidence / High Volatility (0% to 50% - Red) */}
            <path
              d="M 37 95 A 68 68 0 0 1 105 27"
              fill="none"
              stroke="var(--danger)"
              strokeWidth="8"
              strokeOpacity="0.85"
              strokeLinecap="round"
            />
            {/* Zone 2: Moderate Conviction (51% to 75% - Yellow/Amber) */}
            <path
              d="M 105 27 A 68 68 0 0 1 153 47"
              fill="none"
              stroke="var(--warning)"
              strokeWidth="8"
              strokeOpacity="0.85"
            />
            {/* Zone 3: High Conviction (76% to 100% - Green) */}
            <path
              d="M 153 47 A 68 68 0 0 1 173 95"
              fill="none"
              stroke="var(--success)"
              strokeWidth="8"
              strokeOpacity="0.85"
              strokeLinecap="round"
            />

            {/* Scale Tick Marks */}
            <circle cx="37" cy="95" r="2" fill="var(--text-muted)" />
            <circle cx="105" cy="27" r="2" fill="var(--text-muted)" />
            <circle cx="153" cy="47" r="2" fill="var(--text-muted)" />
            <circle cx="173" cy="95" r="2" fill="var(--text-muted)" />

            {/* Dynamic Needle Pointing Outwards */}
            <g
              transform={`translate(${cx}, ${cy}) rotate(${needleAngle})`}
              style={{ transition: 'transform 0.6s cubic-bezier(0.34, 1.56, 0.64, 1)' }}
            >
              <polygon
                points="0,-66 -3,-10 3,-10"
                fill={rangeColor}
                filter="drop-shadow(0 0 4px rgba(0,0,0,0.5))"
              />
              <circle cx="0" cy="0" r="5" fill={rangeColor} />
              <circle cx="0" cy="0" r="2" fill="var(--text-inverse)" />
            </g>

            {/* Animated Percentage Badge on Outer Perimeter (Dynamically matches range color) */}
            <g
              transform={`translate(${labelX}, ${labelY})`}
              style={{ transition: 'transform 0.6s cubic-bezier(0.34, 1.56, 0.64, 1)' }}
            >
              <rect
                x="-19"
                y="-10"
                width="38"
                height="20"
                rx="10"
                fill={rangeColor}
                stroke={rangeColor}
                strokeWidth="1.5"
                filter="drop-shadow(0 2px 5px rgba(0,0,0,0.4))"
              />
              <text
                x="0"
                y="0.5"
                textAnchor="middle"
                dominantBaseline="central"
                fill={pillTextColor}
                fontSize="11"
                fontWeight="900"
                fontFamily="var(--font-main)"
              >
                {confidenceScore}%
              </text>
            </g>
          </svg>

          {/* Centered Sub-Label in Hub Base: Flynn's Smolder */}
          <div
            style={{
              position: 'absolute',
              bottom: '0px',
              left: '50%',
              transform: 'translateX(-50%)',
              textAlign: 'center',
              lineHeight: 1,
            }}
          >
            <div
              style={{
                fontSize: '9px',
                fontWeight: 'bold',
                color: 'var(--text-muted)',
                textTransform: 'uppercase',
                letterSpacing: '0.5px',
              }}
            >
              FLYNN'S SMOLDER
            </div>
          </div>
        </div>
      </div>

      {/* Recommendation Badge (3-State Traffic Light Assessment with Signal Lens Housing) */}
      <div
        id="badge-oracle-recommendation-status"
        className={`status-badge status-${trafficLightState}`}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          margin: '4px 0 2px 0',
          height: 'auto',
          minHeight: '40px',
          maxHeight: 'none',
          padding: '4px 10px',
        }}
      >
        <span
          className="signal-lens"
          style={{
            background: 'rgba(0, 0, 0, 0.35)',
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.5)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '13px',
            lineHeight: 1,
            flexShrink: 0,
          }}
        >
          {trafficIcon}
        </span>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            lineHeight: 1.25,
          }}
        >
          <span
            style={{
              fontWeight: 800,
              fontSize: '12px',
              letterSpacing: '0.4px',
              textTransform: 'uppercase',
            }}
          >
            {trafficStatus}
          </span>
          <span
            style={{
              fontSize: '10.5px',
              fontWeight: 600,
              opacity: 0.95,
            }}
          >
            {trafficAssessment}
          </span>
        </div>
      </div>

      {/* Live Vault Grounding, Google Flights Typical Range & Thin-Bucket Flash Deal Indicator */}
      {(grounding.isGrounded ||
        grounding.isThinBucket ||
        (grounding.typicalLowUsd && grounding.typicalHighUsd)) && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            flexWrap: 'wrap',
            gap: '6px',
            margin: '4px 0 2px 0',
            fontSize: '10px',
          }}
        >
          {grounding.isGrounded && (
            <span
              title={`Blended ${Math.round(grounding.blendWeight * 100)}% Scrooge Grotto empirical truth (${grounding.liveSampleCount} live ${grounding.liveSampleCount === 1 ? 'Hunny' : 'Hunnys'})`}
              style={{
                background: 'var(--bg-input)',
                border: '1px solid var(--accent)',
                color: 'var(--accent)',
                padding: '2px 7px',
                borderRadius: '10px',
                fontWeight: 700,
              }}
            >
              🪙 Vault Grounded ({grounding.liveSampleCount} live • {Math.round(grounding.blendWeight * 100)}%)
            </span>
          )}
          {grounding.typicalLowUsd && grounding.typicalHighUsd && (
            <span
              title={
                grounding.googleFlightInsight ||
                `Google Flights typical range: $${Math.round(grounding.typicalLowUsd)}–$${Math.round(grounding.typicalHighUsd)} USD`
              }
              style={{
                background: 'var(--bg-input)',
                border: '1px solid var(--border)',
                color: 'var(--text-main)',
                padding: '2px 7px',
                borderRadius: '10px',
                fontWeight: 700,
              }}
            >
              📊 Typical ${Math.round(grounding.typicalLowUsd)}–${Math.round(grounding.typicalHighUsd)}
              {grounding.priceLevel ? ` (${grounding.priceLevel})` : ''}
            </span>
          )}
          {grounding.isThinBucket && grounding.flashDealGapDollars !== null && (
            <span
              title={`#1 fare undercuts #2 by $${grounding.flashDealGapDollars} (${grounding.flashDealGapPct}%) — last-seat flash deal risk!`}
              style={{
                background: 'rgba(245, 158, 11, 0.16)',
                border: '1px solid var(--warning)',
                color: 'var(--warning)',
                padding: '2px 7px',
                borderRadius: '10px',
                fontWeight: 800,
              }}
            >
              🔥 Thin Fare Bucket (+${Math.round(grounding.flashDealGapDollars)} jump)
            </span>
          )}
        </div>
      )}

        </div>
        <div className="oracle-right-half">
          {/* 4 Pillars Analytics Grid */}
          <div
            className="oracle-pillars-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '8px',
          marginTop: '6px',
          fontSize: '11px',
        }}
      >
        {/* Pillar 1: Conviction & Volatility (Sunglasses Emoji) */}
        <div
          style={{
            background: 'var(--bg-input)',
            padding: '7px 9px',
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            textAlign: 'center',
          }}
        >
          <div style={{ color: 'var(--text-muted)', fontSize: '10px', textTransform: 'uppercase' }}>
            😎 CONFIDENCE
          </div>
          <div style={{ fontWeight: 'bold', color: 'var(--text-main)', marginTop: '2px' }}>
            {confidenceScore >= 76 ? 'High Precision' : confidenceScore >= 51 ? 'Moderate Corridor' : 'High Volatility'} (σ ±${Math.round(stdDev)})
          </div>
          <div style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '1px' }}>
            {trendLabel}
          </div>
        </div>

        {/* Pillar 2: Action-By Deadline */}
        <div
          style={{
            background: 'var(--bg-input)',
            padding: '7px 9px',
            borderRadius: 'var(--radius)',
            border: `1px solid ${isActionUrgent ? 'var(--warning)' : 'var(--border)'}`,
            textAlign: 'center',
          }}
        >
          <div style={{ color: 'var(--text-muted)', fontSize: '10px', textTransform: 'uppercase' }}>
            ⏳ BUY BY
          </div>
          <div
            style={{
              fontWeight: 'bold',
              color: isActionUrgent ? 'var(--warning)' : 'var(--text-main)',
              marginTop: '2px',
            }}
          >
            {actionByDateLabel}
          </div>
          <div style={{ fontSize: '9px', color: 'var(--text-muted)' }}>
            {actionByCountdown}
          </div>
        </div>

        {/* Pillar 3: Split Leg Bias */}
        <div
          style={{
            background: 'var(--bg-input)',
            padding: '7px 9px',
            borderRadius: 'var(--radius)',
            border: '1px solid var(--border)',
            textAlign: 'center',
          }}
        >
          <div style={{ color: 'var(--text-muted)', fontSize: '10px', textTransform: 'uppercase' }}>
            ⚖️ Leg Split Bias
          </div>
          <div style={{ fontWeight: 'bold', color: 'var(--text-main)', marginTop: '2px' }}>
            {splitBiasLabel}
          </div>
        </div>

        {/* Pillar 4: Target Delta (Money Bag Emoji) */}
        <div
          style={{
            background: 'var(--bg-input)',
            padding: '7px 9px',
            borderRadius: 'var(--radius)',
            border: `1px solid ${isTargetHit ? 'var(--success)' : 'var(--border)'}`,
            textAlign: 'center',
          }}
        >
          <div style={{ color: 'var(--text-muted)', fontSize: '10px', textTransform: 'uppercase' }}>
            💰 Budget Delta
          </div>
          <div
            style={{
              fontWeight: 'bold',
              color: isTargetHit ? 'var(--success)' : 'var(--text-main)',
              marginTop: '2px',
            }}
          >
            {targetDeltaLabel}
          </div>
        </div>
      </div>

      {/* Latest Pull Google Flights Insight */}
      {latestGoogleInsight && (
        <div
          className="itinerary-note-banner"
          id="oracle-google-flight-insight"
          style={{ marginTop: '8px', flexDirection: 'column', alignItems: 'flex-start', gap: '4px' }}
          title={
            latestInsightMeta
              ? `Last Hunny: ${latestInsightMeta.fullLabel}`
              : 'From last G-Agent Hunny'
          }
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12.5px', lineHeight: 1 }}>💡</span>
            <strong style={{ color: 'var(--accent)', letterSpacing: '0.2px' }}>
              GOOGLE FLIGHTS INSIGHT
            </strong>
            {latestInsightMeta && (
              <span style={{ color: 'var(--text-muted)', fontSize: '10.5px', fontWeight: 600 }}>
                ({latestInsightMeta.dateLabel})
              </span>
            )}
          </div>
          <div style={{ minWidth: 0, lineHeight: 1.4, color: 'var(--text-main)' }}>
            {latestGoogleInsight}
          </div>
        </div>
      )}
        </div>
      </div>
    </div>
  );
};
