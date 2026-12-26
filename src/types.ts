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

export type DataProvider = 'g_agent' | 'serpapi' | 'scrappa' | 'ignav';
export type ApiBackupProvider = 'serpapi' | 'scrappa' | 'ignav';
export type ProviderPreference = 'auto' | ApiBackupProvider;
export type TrackingSource = 'agent' | 'api';
export type TrackingMode = 'Lightning Lane' | 'Park Hopper';
export type CheckedBagOption = 0 | 1 | 2;
export type FareTier = 'Basic' | 'Standard' | 'Extra' | 'Refundable';
export type FareTierFilter = 'all' | 'standard_plus' | FareTier;

export interface AirlineBagPerk {
  id: string;
  cardName: string;
  airlineCode: string; // 2-letter IATA operating carrier code (e.g., 'UA', 'AC')
  freeBags: number;    // 1 or 2 checked bags waived when operated by airlineCode
}

export interface BagPricingConfig {
  checkedBags: CheckedBagOption;
  applyCardPerks: boolean;
  perks: AirlineBagPerk[];
  fareTierFilter?: FareTierFilter;
}

export type GAgentRowStatus =
  | 'Bookable'
  | 'Sold Out'
  | 'Unavailable'
  | 'Canceled'
  | 'Unverified'
  | 'Error';

export interface WindowDateCandidate {
  carrierCode: string;
  operatingCarrierCode?: string;
  operatingCarrier?: string;
  flightNumber: string;
  fareClass?: string;
  fareTier?: FareTier;
  carryOnIncluded?: boolean;
  basePrice: number;
  currency: CurrencyType;
  rawCurrency?: string;
  fxToUsd?: number;
  freeBagsCount?: number;
  bagFee?: number;
  effectiveUsdWith1Bag?: number;
  stops: number;
  durationMinutes?: number;
  departureTime?: string;
  priceLevel?: string;
  bookingUrl?: string;
}

export interface WindowDateEntry {
  depDate: string;
  retDate?: string;
  basePrice: number;
  currency: CurrencyType;
  rawCurrency?: string;
  fxToUsd?: number;
  freeBagsCount?: number;
  bagFee?: number;
  effectiveUsdWith1Bag?: number;
  carrierCode: string;
  operatingCarrierCode?: string;
  flightNumber: string;
  fareClass?: string;
  fareTier?: FareTier;
  carryOnIncluded?: boolean;
  stops: number;
  priceLevel?: string;
  candidates?: WindowDateCandidate[];
}

export interface OfferSummary {
  rank: number;
  ignavId: string;
  amount: number;
  currency: CurrencyType;
  rawCurrency?: string;
  carrierCode: string;
  operatingCarrierCode?: string;
  flightNumber: string;
  operatingCarrier: string;
  stops: number;
  durationMinutes: number;
  departureTimeLocal: string;
  returnCarrier?: string;
  returnStops?: number;
  returnDurationMinutes?: number;
  hasMixedCarriers: boolean;
  // v6 G-Agent rich offer metadata
  fareClass?: string;
  fareTier?: FareTier;
  aircraft?: string;
  carryOnIncluded?: boolean;
  freeBagsCount?: number;
  bagFee?: number;
  fxToUsd?: number;
  effectiveUsdWith1Bag?: number;
  bookingUrl?: string;
  departureDate?: string;
  priceLevel?: string;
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

export interface ProviderTierStatus {
  configured: boolean;
  mode: 'live' | 'fixture';
  monthlyLimit: number;
  resetCadence: 'monthly' | 'one_time';
  upstreamOnline: boolean;
  latencyMs: number | null;
  checkedAt: string;
  error?: string;
  accountMeta?: {
    planName?: string;
    searchesPerMonth?: number;
    thisMonthUsage?: number;
    totalSearchesLeft?: number;
  };
}

export interface WaterfallStatusInfo {
  activeBackupProvider: ApiBackupProvider;
  anyLiveConfigured: boolean;
  cacheTtlSeconds: number;
  activeCacheEntries: number;
  providers: {
    serpapi: ProviderTierStatus;
    scrappa: ProviderTierStatus;
    ignav: ProviderTierStatus;
  };
}

export interface GAgentHealthInfo {
  status: 'unlinked' | 'checking' | 'synced' | 'updates_ready' | 'offline';
  sheetId: string;
  latencyMs: number | null;
  checkedAt: string | null;
  latestPullAt: string | null;
  pendingNewPulls: number;
  pendingNewTrax?: number;
  currentTraxCount?: number;
  sheetTraxCount?: number;
  rowCount: number;
  error?: string;
}

export interface CacheCheckInfo {
  hit: boolean;
  provider?: ApiBackupProvider;
  mode: 'live' | 'fixture';
  cachedAt?: string;
  ageSeconds?: number;
  expiresInSeconds?: number;
  requiresIgnavApproval?: boolean;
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
  targetDates?: string[];                            // Zurgulate analytics window date filter (YYYY-MM-DD)
  plannedDepDate?: string;                           // PeterPlanifest true target departure date (YYYY-MM-DD)
  plannedRetDate?: string;                           // PeterPlanifest true target return date (YYYY-MM-DD)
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
  // v6 G-Agent & 3-API Waterfall Lifecycle Fields
  trackingSource?: TrackingSource;
  trackingMode?: TrackingMode;
  poohtraxId?: string;        // Primary immutable Pooh ID (e.g. POOH-001)
  agentRouteId?: string;      // Internal route_id dedup/fallback key (not exposed in UX/UI)
  lastSheetTripName?: string; // Last synced trip_name from G-Agent sheet for smart rename detection
  travelWindow?: string;
  customNamed?: boolean;
  lastAgentPullAt?: string;
}

export interface ToastMessage {
  id: string;
  text: string;
  collapsing?: boolean;
  isCelebration?: boolean;
  style?: ToastStyle;
}
