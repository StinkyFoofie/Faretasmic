import { ThemeId } from '../types';
import { THEMES_LIST } from '../config';

// ============================================================================
// FARETASMIC! v7 THEME-ADAPTIVE AIRLINE BRAND PALETTE
// Authentic airline livery colors calibrated for crisp WCAG-friendly legibility
// on BOTH dark themes (5) and light themes (5), plus multi-flight tint shifts
// when Park Hopper plots 2+ flights from the same airline.
// ============================================================================

export interface AirlineColorSpec {
  code: string;
  name: string;
  /** Primary stroke & text color on dark themes */
  dark: string;
  /** Secondary tint on dark themes (2nd flight from same carrier) */
  darkAlt: string;
  /** Primary stroke & text color on light themes */
  light: string;
  /** Secondary tint on light themes (2nd flight from same carrier) */
  lightAlt: string;
}

const LIGHT_THEME_IDS = new Set<ThemeId>(
  THEMES_LIST.filter((t) => t.category === 'light' && t.id !== 'random').map(
    (t) => t.id as ThemeId
  )
);

export function isLightDisneyTheme(themeId?: ThemeId | string): boolean {
  if (!themeId) return false;
  return LIGHT_THEME_IDS.has(themeId as ThemeId);
}

const AIRLINE_PALETTE_MAP: Record<string, AirlineColorSpec> = {
  // North America
  UA: {
    code: 'UA',
    name: 'United Airlines',
    dark: '#38BDF8', // Electric United Sky-Cobalt (pops cleanly on dark surfaces)
    darkAlt: '#93C5FD',
    light: '#005DAA', // Iconic United Royal Blue
    lightAlt: '#2563EB',
  },
  AC: {
    code: 'AC',
    name: 'Air Canada',
    dark: '#F87171', // Crisp Maple Coral-Red
    darkAlt: '#FCA5A5',
    light: '#D81E27', // Iconic Air Canada Crimson
    lightAlt: '#B91C1C',
  },
  DL: {
    code: 'DL',
    name: 'Delta Air Lines',
    dark: '#A78BFA', // Luminous Delta Indigo-Violet (distinct from UA blue & AC red)
    darkAlt: '#C4B5FD',
    light: '#3B28CC', // Deep Delta Indigo
    lightAlt: '#5B21B6',
  },
  AA: {
    code: 'AA',
    name: 'American Airlines',
    dark: '#60A5FA', // Bright Cerulean Steel
    darkAlt: '#BFDBFE',
    light: '#0078D2', // American Cerulean
    lightAlt: '#0369A1',
  },
  AS: {
    code: 'AS',
    name: 'Alaska Airlines',
    dark: '#2DD4BF', // Aurora Teal
    darkAlt: '#99F6E4',
    light: '#006B6B', // Pacific Deep Teal
    lightAlt: '#0F766E',
  },
  B6: {
    code: 'B6',
    name: 'JetBlue Airways',
    dark: '#22D3EE',
    darkAlt: '#67E8F9',
    light: '#003876',
    lightAlt: '#0284C7',
  },
  WN: {
    code: 'WN',
    name: 'Southwest Airlines',
    dark: '#FBBF24', // Canyon Gold
    darkAlt: '#FDE68A',
    light: '#C2410C', // Warm Canyon Amber-Orange
    lightAlt: '#B45309',
  },
  WS: {
    code: 'WS',
    name: 'WestJet',
    dark: '#34D399',
    darkAlt: '#6EE7B7',
    light: '#00857C',
    lightAlt: '#047857',
  },
  PD: {
    code: 'PD',
    name: 'Porter Airlines',
    dark: '#93C5FD',
    darkAlt: '#BFDBFE',
    light: '#1E3A8A',
    lightAlt: '#1D4ED8',
  },
  F8: {
    code: 'F8',
    name: 'Flair Airlines',
    dark: '#A3E635',
    darkAlt: '#BEF264',
    light: '#4D7C0F',
    lightAlt: '#65A30D',
  },

  // Asia-Pacific
  NH: {
    code: 'NH',
    name: 'All Nippon Airways',
    dark: '#60A5FA',
    darkAlt: '#93C5FD',
    light: '#00469B',
    lightAlt: '#1D4ED8',
  },
  JL: {
    code: 'JL',
    name: 'Japan Airlines',
    dark: '#FB7185',
    darkAlt: '#FDA4AF',
    light: '#C8102E',
    lightAlt: '#9F1239',
  },
  SQ: {
    code: 'SQ',
    name: 'Singapore Airlines',
    dark: '#FBBF24',
    darkAlt: '#FDE047',
    light: '#B45309',
    lightAlt: '#92400E',
  },
  CX: {
    code: 'CX',
    name: 'Cathay Pacific',
    dark: '#34D399',
    darkAlt: '#6EE7B7',
    light: '#006564',
    lightAlt: '#047857',
  },
  BR: {
    code: 'BR',
    name: 'EVA Air',
    dark: '#4ADE80',
    darkAlt: '#86EFAC',
    light: '#15803D',
    lightAlt: '#166534',
  },
  CI: {
    code: 'CI',
    name: 'China Airlines',
    dark: '#F472B6',
    darkAlt: '#F9A8D4',
    light: '#BE185D',
    lightAlt: '#9D174D',
  },
  KE: {
    code: 'KE',
    name: 'Korean Air',
    dark: '#38BDF8',
    darkAlt: '#7DD3FC',
    light: '#0065B3',
    lightAlt: '#0369A1',
  },
  OZ: {
    code: 'OZ',
    name: 'Asiana Airlines',
    dark: '#FB923C',
    darkAlt: '#FDBA74',
    light: '#C2410C',
    lightAlt: '#9A3412',
  },

  // Europe
  BA: {
    code: 'BA',
    name: 'British Airways',
    dark: '#818CF8',
    darkAlt: '#A5B4FC',
    light: '#1E3A8A',
    lightAlt: '#1D4ED8',
  },
  AF: {
    code: 'AF',
    name: 'Air France',
    dark: '#60A5FA',
    darkAlt: '#93C5FD',
    light: '#002157',
    lightAlt: '#1E40AF',
  },
  LH: {
    code: 'LH',
    name: 'Lufthansa',
    dark: '#FACC15',
    darkAlt: '#FEF08A',
    light: '#A16207',
    lightAlt: '#854D0E',
  },
};

const FALLBACK_CYCLE: Array<{ dark: string; light: string }> = [
  { dark: '#38BDF8', light: '#0284C7' },
  { dark: '#F87171', light: '#DC2626' },
  { dark: '#34D399', light: '#059669' },
  { dark: '#FBBF24', light: '#D97706' },
  { dark: '#C084FC', light: '#7C3AED' },
  { dark: '#F472B6', light: '#DB2777' },
];

function hashCode(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/**
 * Returns the primary theme-adaptive brand hex color for a 2-letter airline code.
 */
export function getAirlineBrandColor(
  carrierCode: string | undefined,
  isLightTheme: boolean,
  variantIndex = 0
): string {
  const code = String(carrierCode || '').trim().toUpperCase().slice(0, 2);
  const spec = AIRLINE_PALETTE_MAP[code];
  if (spec) {
    if (isLightTheme) {
      return variantIndex % 2 === 0 ? spec.light : spec.lightAlt;
    }
    return variantIndex % 2 === 0 ? spec.dark : spec.darkAlt;
  }
  const pick = FALLBACK_CYCLE[(hashCode(code || 'XX') + variantIndex) % FALLBACK_CYCLE.length];
  return isLightTheme ? pick.light : pick.dark;
}

export interface FlightSeriesVisualStyle {
  color: string;
  dashArray?: string;
  hollowDot: boolean;
  sameCarrierIndex: number;
}

/**
 * Resolves stroke color, optional dash style, and dot marker style for a flight
 * series in multi-flight charts (handles multiple flights from the same airline
 * cleanly in Park Hopper mode).
 */
export function getFlightSeriesStyle(
  carrierCode: string | undefined,
  sameCarrierIndex: number,
  isLightTheme: boolean
): FlightSeriesVisualStyle {
  const color = getAirlineBrandColor(carrierCode, isLightTheme, sameCarrierIndex);
  if (sameCarrierIndex === 0) {
    return { color, dashArray: undefined, hollowDot: false, sameCarrierIndex };
  }
  if (sameCarrierIndex === 1) {
    return { color, dashArray: '6 3', hollowDot: true, sameCarrierIndex };
  }
  return { color, dashArray: '2.5 2.5', hollowDot: true, sameCarrierIndex };
}
