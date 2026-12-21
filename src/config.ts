import { Airport, AirlineItem, ThemeId, ToastStyleDefinition } from './types';

export const APP_CONFIG = {
  APP_TITLE: "✨ FARETASMIC!",
  APP_VERSION: "v6",
  FIREBASE: {
    apiKey: "AIzaSyDtUAQVNKqQQ-nIVPIzHZuW7gUjg1j7C_c",
    authDomain: "faretasmic.firebaseapp.com",
    projectId: "faretasmic"
  },
  // Verified Live G-Agent Google Sheet IDs (Read-Only Viewer mode, zero-login)
  DEFAULT_G_AGENT_POOHTRAX_ID: "1sJcjwFD1B3TF-CCts_3qc33O21sHSMHEFVqldXrEtCE",
  DEFAULT_G_AGENT_GROTTO_ID: "1qFd20RHDk1Kd_iNU24mn3ditifRhkoSzTMDnKsQA-90",
  // 3-API Waterfall Backup Limits (SerpApi 250/mo + Scrappa 500/mo = 750/mo recurring; Ignav 1,000 one-time)
  SERPAPI_MONTHLY_LIMIT: 250,
  SCRAPPA_MONTHLY_LIMIT: 500,
  IGNAV_RESERVE_LIMIT: 1000,
  MONTHLY_RECURRING_BACKUP_POOL: 750,
  DEFAULT_FAILSAFE_LOCKOUT_CALLS: 700,
  MAXIMUM_FREE_TIER_MONTHLY_CALLS: 750,
  DEFAULT_CABIN_CLASS: "economy" as const,
  DEFAULT_HOME_ORIGIN_AIRPORT_IATA: "SFO",
  ENABLE_DEV_DATA_SHUFFLE: true,

  BTN_ADD_FLIGHT_EMPTY: "ADD POOH",
  BTN_ADD_FLIGHT_MAIN: "ADD POOH",
  BTN_BOOK_SEARCH: "💳 Book/Search Flights 🌐",
  BTN_EXPORT_CSV: "📥 EXPORT CSV",
  BTN_START_TRACKING: "Start Tracking",
  BTN_UNTRACK: "🗑️ UNTRACK",

  EMOJI_BTN_SETTINGS: "⚙️",
  EMOJI_BTN_SHUFFLE_QA: "🌀",
  EMOJI_BTN_THEME: "🎨",

  EMPTY_STATE_SUBTITLE: "Configure a route to begin price surveillance.",
  EMPTY_STATE_TITLE: "🔭 No Flights Monitored",
  PLACEHOLDER_ADD_CARRIER: "+ Add Carrier...",
  PLACEHOLDER_DESTINATION_IATA: "Select Destination",
  PLACEHOLDER_SELECT_ROUTE: "-- Select Route --",
  PLACEHOLDER_TRIP_NAME: "Another Disney Vacation...",
  TOAST_FLIGHT_ADDED: "🚀 Flight Added! Surveillance Active",
  TOAST_SETTINGS_SAVED: "⚙️ Settings Successfully Saved",
  TOAST_FAUXRECAST_GENERATED: "🌀 Fauxrecast generated via AeroCadabra",

  TOOLTIP_BTN_SETTINGS: "Settings",
  TOOLTIP_BTN_SHUFFLE_QA: "Fauxrecast (AeroCadabra Engine)",
  TOOLTIP_BTN_THEME: "Theme"
};

export interface ThemeConfigItem {
  id: ThemeId | 'random';
  label: string;
  isRandom?: boolean;
  category?: 'dark' | 'light';
}

export const THEMES_LIST: ThemeConfigItem[] = [
  { id: 'random', label: '🎲 Random Theme', isRandom: true },
  // Dark Themes (Alphabetical A-Z)
  { id: 'fantasmic-sorcerer', label: '✨ Fantasmic Sorcerer', category: 'dark' },
  { id: 'forbidden-mountain', label: '🏔️ Forbidden Mountain', category: 'dark' },
  { id: 'haunted-mansion', label: '🔮 Haunted Mansion', category: 'dark' },
  { id: 'maleficent-domain', label: '🐉 Maleficent\'s Domain', category: 'dark' },
  { id: 'tomorrowland-tron', label: '🌐 Tomorrowland TRON', category: 'dark' },
  // Light Themes (Alphabetical A-Z)
  { id: 'cinderella-castle', label: '🏰 Cinderella Castle', category: 'light' },
  { id: 'epcot-spaceship-earth', label: '🌐 Epcot Spaceship Earth', category: 'light' },
  { id: 'main-street-sunshine', label: '☀️ Main Street Sunshine', category: 'light' },
  { id: 'neverland-skies', label: '✨ Neverland Skies', category: 'light' },
  { id: 'pixie-hollow-spring', label: '🧚 Pixie Hollow Spring', category: 'light' },
];

export const TOAST_STYLES_LIST: ToastStyleDefinition[] = [
  {
    id: 'pixie-dust',
    label: 'Pixie Dust',
    emoji: '✨',
    description: 'Golden shimmer drift with twinkling starbursts',
  },
  {
    id: 'bippity-boppity',
    label: 'Bippity Boppity Boo',
    emoji: '🪄',
    description: 'Fairy godmother wand swoop with celestial aura',
  },
  {
    id: 'space-mountain',
    label: 'Space Mountain',
    emoji: '🚀',
    description: 'Supersonic warp rush with hyperdrive cyan pulse',
  },
  {
    id: 'genie-lamp',
    label: 'Genie Lamp Wonder',
    emoji: '🧞',
    description: 'Mystic cosmic curl and iridescent cobalt flame',
  },
];

export const AIRPORT_DICTIONARY: Airport[] = [
  { iata: "SFO", city: "San Francisco", name: "SFO Int." },
  { iata: "JFK", city: "New York", name: "John F. Kennedy" },
  { iata: "LAX", city: "Los Angeles", name: "LAX Int." },
  { iata: "ORD", city: "Chicago", name: "O'Hare" },
  { iata: "SEA", city: "Seattle", name: "Seattle-Tacoma" },
  { iata: "HND", city: "Tokyo", name: "Haneda" },
  { iata: "NRT", city: "Tokyo", name: "Narita" },
  { iata: "LHR", city: "London", name: "Heathrow" },
  { iata: "CDG", city: "Paris", name: "Charles de Gaulle" },
  { iata: "YYZ", city: "Toronto", name: "Pearson Int." },
  { iata: "YVR", city: "Vancouver", name: "Vancouver Int." },
  { iata: "YUL", city: "Montreal", name: "Trudeau" },
  { iata: "YYC", city: "Calgary", name: "Calgary Int." },
  { iata: "YOW", city: "Ottawa", name: "Macdonald-Cartier" },
  { iata: "MCO", city: "Orlando", name: "Orlando Int." },
  { iata: "SLC", city: "Salt Lake City", name: "Salt Lake City Int." },
  { iata: "ATL", city: "Atlanta", name: "Hartsfield-Jackson" },
  { iata: "DFW", city: "Dallas/Fort Worth", name: "DFW Int." },
  { iata: "DEN", city: "Denver", name: "Denver Int." },
  { iata: "MIA", city: "Miami", name: "Miami Int." },
  { iata: "CLT", city: "Charlotte", name: "Douglas Int." },
  { iata: "PHX", city: "Phoenix", name: "Sky Harbor" },
  { iata: "IAH", city: "Houston", name: "George Bush Intercontinental" },
  { iata: "BOS", city: "Boston", name: "Logan Int." },
  { iata: "MSP", city: "Minneapolis", name: "St. Paul Int." },
  { iata: "DTW", city: "Detroit", name: "Metropolitan Wayne" },
  { iata: "PHL", city: "Philadelphia", name: "Philadelphia Int." },
  { iata: "SAN", city: "San Diego", name: "San Diego Int." },
  { iata: "TPA", city: "Tampa", name: "Tampa Int." },
  { iata: "PDX", city: "Portland", name: "Portland Int." },
  { iata: "HNL", city: "Honolulu", name: "Daniel K. Inouye Int." }
];

export const AIRLINE_GROUPS: Record<string, AirlineItem[]> = {
  "North America": [
    { code: "AC", name: "Air Canada (AC)" },
    { code: "AS", name: "Alaska Airlines (AS)" },
    { code: "AA", name: "American Airlines (AA)" },
    { code: "DL", name: "Delta Air Lines (DL)" },
    { code: "B6", name: "JetBlue Airways (B6)" },
    { code: "WN", name: "Southwest Airlines (WN)" },
    { code: "UA", name: "United Airlines (UA)" },
    { code: "WS", name: "WestJet (WS)" }
  ],
  "Asia": [
    { code: "NH", name: "All Nippon Airways (NH)" },
    { code: "OZ", name: "Asiana Airlines (OZ)" },
    { code: "CX", name: "Cathay Pacific (CX)" },
    { code: "CI", name: "China Airlines (CI)" },
    { code: "BR", name: "EVA Air (BR)" },
    { code: "JL", name: "Japan Airlines (JL)" },
    { code: "KE", name: "Korean Air (KE)" },
    { code: "SQ", name: "Singapore Airlines (SQ)" }
  ],
  "Europe": [
    { code: "AF", name: "Air France (AF)" },
    { code: "BA", name: "British Airways (BA)" },
    { code: "LH", name: "Lufthansa (LH)" }
  ]
};
