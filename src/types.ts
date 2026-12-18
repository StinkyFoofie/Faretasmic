export type CurrencyType = 'USD' | 'CAD';
export type TripType = 'round-trip' | 'one-way' | 'open-jaw';
export type StopFilter = 'nonstop' | '1stop' | 'any';
export type CabinClass = 'economy' | 'premium' | 'business' | 'first';
export type ChartFormat = 'bar' | 'line';
export type TimeOfDay = 'anytime' | 'morning' | 'afternoon' | 'evening';

export type ThemeId =
  | 'fantasmic-sorcerer'
  | 'tomorrowland-tron'
  | 'haunted-mansion'
  | 'forbidden-mountain'
  | 'main-street-sunshine'
  | 'cinderella-castle'
  | 'neverland-skies'
  | 'epcot-spaceship-earth'
  | 'maleficent-domain'
  | 'pixie-hollow-spring';

export type ToastStyle =
  | 'pixie-dust'
  | 'bippity-boppity'
  | 'space-mountain'
  | 'genie-lamp';

export interface ToastStyleDefinition {
  id: ToastStyle;
  label: string;
  emoji: string;
  description: string;
}

export interface Airport {
  iata: string;
  city: string;
  name: string;
}

export interface AirlineItem {
  code: string;
  name: string;
}

export interface OfferSummary {
  rank: number;
  ignavId: string;
  amount: number;
  currency: CurrencyType;
  carrierCode: string;
  flightNumber: string;
  operatingCarrier: string;
  stops: number;
  durationMinutes: number;
  departureTimeLocal: string;
  returnCarrier?: string;
  returnStops?: number;
  returnDurationMinutes?: number;
  hasMixedCarriers: boolean;
}

export interface MarketStats {
  offerCount: number;
  minFare: number;
  medianFare: number;
  maxFare: number;
  nonstopMinFare?: number | null;
  carriersObserved: string[];
}

export interface IgnavStatusInfo {
  mode: 'live' | 'fixture';
  configured: boolean;
  cacheTtlSeconds: number;
  activeCacheEntries: number;
}

export interface CacheCheckInfo {
  hit: boolean;
  mode: 'live' | 'fixture';
  cachedAt?: string;
  ageSeconds?: number;
  expiresInSeconds?: number;
}

export interface VerifiedSpot {
  dayIndex: number;
  price: number;
  date: string;
  carrier?: string;
  note?: string;
  leg?: 'outbound' | 'return' | 'both';
  cabin?: CabinClass;
}

export interface HolidayEvent {
  id: string;
  name: string;
  emoji: string;
  surgeMultiplier: number;
}

export interface Route {
  id: string;
  tag: string;
  origin: string;
  dest: string;
  returnOrigin?: string; // Open-jaw support
  returnDest?: string;   // Open-jaw support
  currency: CurrencyType;
  horizon: number;
  trackingDuration: number;
  currentPrice: number;
  dataPoints: number[];
  historyLog: string[];
  tripType: TripType;
  depDate: string;
  retDate: string;
  pax: number | string;
  cabin: CabinClass;
  stopFilter: StopFilter;
  preBuffer: number | string;
  coreSpan: number | string;
  postBuffer: number | string;
  airlines: string[];
  latestNote?: string;
  verifiedSpots?: VerifiedSpot[];
  // v1 Enhancements
  targetFares?: Partial<Record<CabinClass, number>>; // Proposal 1: Multi-cabin target memory
  excludeBasicEconomy?: boolean;                    // Carry-on guarantee
  timeOfDay?: TimeOfDay;                            // Preferred departure time window
  holidayDays?: (HolidayEvent | null)[] | { dayIndex: number; holiday: HolidayEvent }[];
  isTargetHitCelebrated?: boolean | Partial<Record<CabinClass, boolean>>;
  notes?: string;
  archetypeLabel?: string;
  // v9 Pre-IGDAV Readiness & Cloud Sync Enhancements
  cabinAnchors?: Partial<Record<CabinClass, number>>;
  latestTopOffers?: OfferSummary[];
  latestMarketStats?: MarketStats;
  latestPullAt?: string;
  updatedAt?: string;
  // v10 Full Ignav Parameter Support
  children?: number;
  infantsInSeat?: number;
  infantsOnLap?: number;
  checkedBags?: number;
  excludedAirlines?: string[];
  returnTimeOfDay?: TimeOfDay;
}

export interface ToastMessage {
  id: string;
  text: string;
  collapsing?: boolean;
  isCelebration?: boolean;
  style?: ToastStyle;
}
