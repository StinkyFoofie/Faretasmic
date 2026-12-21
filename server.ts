import express, { Request, Response } from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

app.use(cors());
app.use(express.json({ limit: '6mb' }));

// ============================================================================
// FARETASMIC! v6 SERVER
// 1) Zero-Login Read-Only G-Agent Google Sheet CSV Proxy (SSRF-Hardened)
// 2) Key-Ready 3-API Waterfall Router (SerpApi -> Scrappa -> Ignav Reserve)
// ============================================================================
type ApiProviderId = 'serpapi' | 'scrappa' | 'ignav';
type ProviderPreference = 'auto' | ApiProviderId;

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const UPSTREAM_TIMEOUT_MS = 15 * 1000; // 15 seconds
const HEALTH_CACHE_TTL_MS = 30 * 1000; // 30 seconds
const HEALTH_TIMEOUT_MS = 5 * 1000; // 5 seconds
const G_AGENT_TIMEOUT_MS = 12 * 1000; // 12 seconds
const G_AGENT_CACHE_TTL_MS = 20 * 1000; // 20 seconds
const G_AGENT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB safety cap

const IGNAV_HEALTH_URL = 'https://ignav.com/api/health';
const SHEET_ID_REGEX = /^[a-zA-Z0-9_-]{10,128}$/;
const GID_REGEX = /^\d{1,12}$/;

interface CacheEntry {
  provider: ApiProviderId;
  mode: 'live' | 'fixture';
  data: any;
  priceInsights?: any;
  diagnostics?: Record<string, any>;
  cachedAt: number;
  cachedAtIso: string;
}

interface HealthCheckResult {
  upstreamOnline: boolean;
  upstreamStatus: 'online' | 'offline';
  httpStatus: number | null;
  latencyMs: number | null;
  checkedAt: string;
  checkedAtMs: number;
  error?: string;
  meta?: Record<string, any>;
}

interface SearchExecutionResult {
  status: number;
  body: Record<string, any>;
}

interface GAgentFetchCacheEntry {
  id: string;
  gid?: string;
  sourceKind: 'sheets_export' | 'drive_download';
  httpStatus: number;
  latencyMs: number;
  fetchedAt: string;
  fetchedAtMs: number;
  csvText: string;
  lineCount: number;
  rowCount: number;
  headerCount: number;
  headers: string[];
  runSignatures: string[];
  latestTimestamp: string | null;
}

const searchCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<SearchExecutionResult>>();
const gAgentCache = new Map<string, GAgentFetchCacheEntry>();

let cachedIgnavHealth: HealthCheckResult | null = null;
let inFlightIgnavHealth: Promise<HealthCheckResult> | null = null;
let cachedSerpApiHealth: HealthCheckResult | null = null;

// ============================================================================
// PROVIDER CONFIGURATION HELPERS
// ============================================================================
function getSerpApiKey(): string {
  return (process.env.SERPAPI_API_KEY || '').trim();
}
function getScrappaApiKey(): string {
  return (process.env.SCRAPPA_API_KEY || '').trim();
}
function getIgnavApiKey(): string {
  return (process.env.IGNAV_API_KEY || '').trim();
}
function isProviderConfigured(provider: ApiProviderId): boolean {
  if (provider === 'serpapi') return getSerpApiKey().length > 0;
  if (provider === 'scrappa') return getScrappaApiKey().length > 0;
  return getIgnavApiKey().length > 0;
}

function purgeExpiredCache(): void {
  const now = Date.now();
  for (const [key, entry] of searchCache.entries()) {
    if (now - entry.cachedAt >= CACHE_TTL_MS) {
      searchCache.delete(key);
    }
  }
  for (const [key, entry] of gAgentCache.entries()) {
    if (now - entry.fetchedAtMs >= G_AGENT_CACHE_TTL_MS) {
      gAgentCache.delete(key);
    }
  }
}

// ============================================================================
// G-AGENT STRICT GOOGLE SHEET / DRIVE ID VALIDATION & READ-ONLY FETCH
// ============================================================================
function extractValidatedGoogleSheetRef(
  rawInput: unknown,
  rawGid?: unknown
): { id: string; gid?: string } | { error: string } {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { error: 'Google Sheet ID is required.' };
  }

  let extractedId = '';
  let extractedGid = rawGid !== undefined && rawGid !== null ? String(rawGid).trim() : '';

  if (SHEET_ID_REGEX.test(trimmed)) {
    extractedId = trimmed;
  } else {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(trimmed);
    } catch {
      return { error: 'Invalid Google Sheet ID or Google Sheets URL format.' };
    }

    if (parsedUrl.protocol !== 'https:') {
      return { error: 'Only HTTPS Google Sheets or Google Drive links are allowed.' };
    }

    const host = parsedUrl.hostname.toLowerCase();
    if (host !== 'docs.google.com' && host !== 'drive.google.com') {
      return { error: 'Host not permitted. Only docs.google.com and drive.google.com are allowed.' };
    }

    const sheetMatch = parsedUrl.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,128})(?:\/|$)/);
    const fileMatch = parsedUrl.pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]{10,128})(?:\/|$)/);
    const queryId = parsedUrl.searchParams.get('id') || '';

    if (sheetMatch) {
      extractedId = sheetMatch[1];
    } else if (fileMatch) {
      extractedId = fileMatch[1];
    } else if (SHEET_ID_REGEX.test(queryId)) {
      extractedId = queryId;
    } else {
      return { error: 'Could not extract a valid Google Sheet or Drive file ID from URL.' };
    }

    if (!extractedGid) {
      const qGid = parsedUrl.searchParams.get('gid') || '';
      const hashGidMatch = parsedUrl.hash.match(/gid=(\d{1,12})/);
      extractedGid = qGid || (hashGidMatch ? hashGidMatch[1] : '');
    }
  }

  if (!SHEET_ID_REGEX.test(extractedId)) {
    return { error: 'Google Sheet ID contains invalid characters or length.' };
  }

  if (extractedGid && !GID_REGEX.test(extractedGid)) {
    return { error: 'Sheet gid parameter must be numeric.' };
  }

  return {
    id: extractedId,
    ...(extractedGid ? { gid: extractedGid } : {}),
  };
}

function parseCsvLineQuick(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

function summarizeGAgentCsv(csvText: string): {
  lineCount: number;
  rowCount: number;
  headerCount: number;
  headers: string[];
  runSignatures: string[];
  latestTimestamp: string | null;
} {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return {
      lineCount: 0,
      rowCount: 0,
      headerCount: 0,
      headers: [],
      runSignatures: [],
      latestTimestamp: null,
    };
  }

  const headers = parseCsvLineQuick(lines[0]).map((h) => h.trim().toLowerCase());
  const tsIdx = headers.indexOf('timestamp');
  const tsNomIdx = headers.indexOf('timestamp_nominal');
  const poohtraxIdIdx = headers.indexOf('poohtrax_id');
  const routeIdIdx = headers.indexOf('route_id');
  const statusIdx = headers.indexOf('status');

  const sigSet = new Set<string>();
  let latestTimestamp: string | null = null;

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLineQuick(lines[i]);
    const ts = tsIdx >= 0 ? (cols[tsIdx] || '').trim() : '';
    const tsNom = tsNomIdx >= 0 ? (cols[tsNomIdx] || '').trim() : ts;
    const poohtraxId = poohtraxIdIdx >= 0 ? (cols[poohtraxIdIdx] || '').trim() : '';
    const routeId = routeIdIdx >= 0 ? (cols[routeIdIdx] || '').trim() : '';
    const trackKey = poohtraxId || routeId;
    const status = statusIdx >= 0 ? (cols[statusIdx] || '').trim().toLowerCase() : 'bookable';

    if (ts && (!latestTimestamp || ts > latestTimestamp)) {
      latestTimestamp = ts;
    }
    if (tsNom && trackKey && (status === '' || status === 'bookable' || status === 'active')) {
      sigSet.add(`${tsNom}|${trackKey}`);
    }
  }

  return {
    lineCount: lines.length,
    rowCount: Math.max(0, lines.length - 1),
    headerCount: headers.length,
    headers,
    runSignatures: Array.from(sigSet).sort(),
    latestTimestamp,
  };
}

async function fetchGoogleSheetCsvReadOnly(
  id: string,
  gid?: string,
  forceRefresh = false
): Promise<GAgentFetchCacheEntry> {
  purgeExpiredCache();
  const cacheKey = `${id}:${gid || ''}`;
  if (!forceRefresh) {
    const cached = gAgentCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAtMs < G_AGENT_CACHE_TTL_MS) {
      return cached;
    }
  }

  const candidates: Array<{ kind: 'sheets_export' | 'drive_download'; url: string }> = [
    {
      kind: 'sheets_export',
      url: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=csv${
        gid ? `&gid=${encodeURIComponent(gid)}` : ''
      }`,
    },
    {
      kind: 'drive_download',
      url: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`,
    },
  ];

  let lastError = 'Unable to fetch CSV from Google Sheets.';

  for (const candidate of candidates) {
    const start = Date.now();
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), G_AGENT_TIMEOUT_MS);

    try {
      const response = await fetch(candidate.url, {
        method: 'GET',
        headers: {
          Accept: 'text/csv, text/plain;q=0.9, */*;q=0.1',
          'User-Agent': 'FARETASMIC-GAgent-Sync/6.0',
        },
        redirect: 'follow',
        signal: controller.signal,
      });
      clearTimeout(timeoutHandle);

      const latencyMs = Math.max(1, Date.now() - start);
      if (!response.ok) {
        lastError =
          response.status === 401 || response.status === 403
            ? `Access denied (HTTP ${response.status}). Ensure sharing is set to "Anyone with the link → Viewer".`
            : `Google returned HTTP ${response.status}.`;
        continue;
      }

      const contentLength = Number(response.headers.get('content-length') || 0);
      if (contentLength > G_AGENT_MAX_BYTES) {
        throw new Error('CSV exceeds 5 MB safety cap.');
      }

      const text = await response.text();
      if (Buffer.byteLength(text, 'utf-8') > G_AGENT_MAX_BYTES) {
        throw new Error('CSV exceeds 5 MB safety cap.');
      }

      const trimmedHead = text.trimStart().slice(0, 400).toLowerCase();
      if (
        trimmedHead.startsWith('<!doctype html') ||
        trimmedHead.startsWith('<html') ||
        trimmedHead.includes('accounts.google.com/servicelogin')
      ) {
        lastError =
          'Google returned a sign-in page instead of CSV. Set sheet sharing to "Anyone with the link → Viewer".';
        continue;
      }

      const summary = summarizeGAgentCsv(text);
      const entry: GAgentFetchCacheEntry = {
        id,
        ...(gid ? { gid } : {}),
        sourceKind: candidate.kind,
        httpStatus: response.status,
        latencyMs,
        fetchedAt: new Date().toISOString(),
        fetchedAtMs: Date.now(),
        csvText: text,
        ...summary,
      };
      gAgentCache.set(cacheKey, entry);
      return entry;
    } catch (err: any) {
      clearTimeout(timeoutHandle);
      lastError =
        err?.name === 'AbortError'
          ? 'Google Sheets request timed out after 12 seconds.'
          : err?.message || 'Network error contacting Google Sheets.';
    }
  }

  throw new Error(lastError);
}

// ----------------------------------------------------------------------------
// POST /api/g-agent/ping — Lightweight read-only Google Sheet liveness + diff check
// ----------------------------------------------------------------------------
app.post('/api/g-agent/ping', async (req: Request, res: Response) => {
  const ref = extractValidatedGoogleSheetRef(req.body?.sheetId, req.body?.gid);
  if ('error' in ref) {
    return res.status(400).json({ ok: false, error: ref.error });
  }

  try {
    const entry = await fetchGoogleSheetCsvReadOnly(ref.id, ref.gid, req.body?.forceRefresh === true);
    return res.json({
      ok: true,
      id: entry.id,
      gid: entry.gid,
      sourceKind: entry.sourceKind,
      httpStatus: entry.httpStatus,
      latencyMs: entry.latencyMs,
      checkedAt: entry.fetchedAt,
      lineCount: entry.lineCount,
      rowCount: entry.rowCount,
      headerCount: entry.headerCount,
      runSignatures: entry.runSignatures,
      latestTimestamp: entry.latestTimestamp,
    });
  } catch (err: any) {
    return res.status(502).json({
      ok: false,
      id: ref.id,
      error: err?.message || 'Failed to ping Google Sheet.',
      checkedAt: new Date().toISOString(),
    });
  }
});

// ----------------------------------------------------------------------------
// POST /api/g-agent/fetch — Zero-login read-only Google Sheet CSV proxy
// ----------------------------------------------------------------------------
app.post('/api/g-agent/fetch', async (req: Request, res: Response) => {
  const ref = extractValidatedGoogleSheetRef(req.body?.sheetId, req.body?.gid);
  if ('error' in ref) {
    return res.status(400).json({ ok: false, error: ref.error });
  }

  try {
    const entry = await fetchGoogleSheetCsvReadOnly(ref.id, ref.gid, req.body?.forceRefresh === true);
    return res.json({
      ok: true,
      id: entry.id,
      gid: entry.gid,
      sourceKind: entry.sourceKind,
      httpStatus: entry.httpStatus,
      latencyMs: entry.latencyMs,
      fetchedAt: entry.fetchedAt,
      lineCount: entry.lineCount,
      rowCount: entry.rowCount,
      headerCount: entry.headerCount,
      runSignatures: entry.runSignatures,
      latestTimestamp: entry.latestTimestamp,
      csvText: entry.csvText,
    });
  } catch (err: any) {
    return res.status(502).json({
      ok: false,
      id: ref.id,
      error: err?.message || 'Failed to fetch CSV from Google Sheet.',
      fetchedAt: new Date().toISOString(),
    });
  }
});

// ============================================================================
// PROVIDER HEALTH CHECKS (0-CREDIT)
// ============================================================================
async function checkIgnavHealth(forceRefresh = false): Promise<HealthCheckResult> {
  const now = Date.now();
  if (!forceRefresh && cachedIgnavHealth && now - cachedIgnavHealth.checkedAtMs < HEALTH_CACHE_TTL_MS) {
    return cachedIgnavHealth;
  }

  if (inFlightIgnavHealth) {
    return inFlightIgnavHealth;
  }

  inFlightIgnavHealth = (async () => {
    const start = Date.now();
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);

    try {
      const response = await fetch(IGNAV_HEALTH_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeoutHandle);
      const latencyMs = Math.max(1, Date.now() - start);
      const result: HealthCheckResult = {
        upstreamOnline: response.ok,
        upstreamStatus: response.ok ? 'online' : 'offline',
        httpStatus: response.status,
        latencyMs,
        checkedAt: new Date().toISOString(),
        checkedAtMs: Date.now(),
        ...(response.ok ? {} : { error: `HTTP ${response.status}` }),
      };
      cachedIgnavHealth = result;
      return result;
    } catch (err: any) {
      clearTimeout(timeoutHandle);
      const latencyMs = Math.max(1, Date.now() - start);
      const result: HealthCheckResult = {
        upstreamOnline: false,
        upstreamStatus: 'offline',
        httpStatus: null,
        latencyMs,
        checkedAt: new Date().toISOString(),
        checkedAtMs: Date.now(),
        error: err?.name === 'AbortError' ? 'Timeout (5s)' : err?.message || 'Network error',
      };
      cachedIgnavHealth = result;
      return result;
    } finally {
      inFlightIgnavHealth = null;
    }
  })();

  return inFlightIgnavHealth;
}

async function checkSerpApiAccount(forceRefresh = false): Promise<HealthCheckResult> {
  const apiKey = getSerpApiKey();
  if (!apiKey) {
    return {
      upstreamOnline: true,
      upstreamStatus: 'online',
      httpStatus: null,
      latencyMs: null,
      checkedAt: new Date().toISOString(),
      checkedAtMs: Date.now(),
    };
  }

  const now = Date.now();
  if (!forceRefresh && cachedSerpApiHealth && now - cachedSerpApiHealth.checkedAtMs < 60_000) {
    return cachedSerpApiHealth;
  }

  const start = Date.now();
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const resp = await fetch(
      `https://serpapi.com/account.json?api_key=${encodeURIComponent(apiKey)}`,
      { method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal }
    );
    clearTimeout(timeoutHandle);
    const latencyMs = Math.max(1, Date.now() - start);
    let meta: Record<string, any> | undefined;
    if (resp.ok) {
      const json: any = await resp.json().catch(() => null);
      if (json && typeof json === 'object') {
        meta = {
          planName: json.plan_name,
          searchesPerMonth: json.searches_per_month,
          thisMonthUsage: json.this_month_usage,
          totalSearchesLeft: json.total_searches_left,
        };
      }
    }
    cachedSerpApiHealth = {
      upstreamOnline: resp.ok,
      upstreamStatus: resp.ok ? 'online' : 'offline',
      httpStatus: resp.status,
      latencyMs,
      checkedAt: new Date().toISOString(),
      checkedAtMs: Date.now(),
      ...(meta ? { meta } : {}),
      ...(resp.ok ? {} : { error: `HTTP ${resp.status}` }),
    };
    return cachedSerpApiHealth;
  } catch (err: any) {
    clearTimeout(timeoutHandle);
    cachedSerpApiHealth = {
      upstreamOnline: false,
      upstreamStatus: 'offline',
      httpStatus: null,
      latencyMs: Math.max(1, Date.now() - start),
      checkedAt: new Date().toISOString(),
      checkedAtMs: Date.now(),
      error: err?.name === 'AbortError' ? 'Timeout (5s)' : err?.message || 'Network error',
    };
    return cachedSerpApiHealth;
  }
}

// ============================================================================
// NORMALIZED REQUEST BUILDER & FIXTURE SANDBOX
// ============================================================================
function mapCabinToIgnav(cabin?: string): string {
  switch (String(cabin || 'economy').toLowerCase()) {
    case 'premium':
    case 'premium_economy':
      return 'premium_economy';
    case 'business':
      return 'business';
    case 'first':
      return 'first';
    default:
      return 'economy';
  }
}

function mapCabinToSerpApiClass(cabin?: string): string {
  switch (String(cabin || 'economy').toLowerCase()) {
    case 'premium':
    case 'premium_economy':
      return '2';
    case 'business':
      return '3';
    case 'first':
      return '4';
    default:
      return '1';
  }
}

function mapTimeOfDayToRange(timeOfDay?: string): { earliest_hour: number; latest_hour: number } | undefined {
  switch (String(timeOfDay || 'anytime').toLowerCase()) {
    case 'morning':
      return { earliest_hour: 5, latest_hour: 11 };
    case 'afternoon':
      return { earliest_hour: 12, latest_hour: 17 };
    case 'evening':
      return { earliest_hour: 18, latest_hour: 23 };
    default:
      return undefined;
  }
}

function buildNormalizedSearchRequest(body: any) {
  const origin = String(body.origin || '').trim().toUpperCase().slice(0, 3);
  const destination = String(body.dest || '').trim().toUpperCase().slice(0, 3);
  const departure_date = String(body.depDate || '').trim().slice(0, 10);
  const return_date = body.retDate ? String(body.retDate).trim().slice(0, 10) : undefined;
  const isRoundTrip = Boolean(return_date && body.tripType !== 'one-way');
  const currency = String(body.currency || 'USD').toUpperCase() === 'CAD' ? 'CAD' : 'USD';
  const fullMarketCapture = body.fullMarketCapture !== false;

  const parsedAdults = Math.min(9, Math.max(1, parseInt(String(body.pax || 1), 10) || 1));
  const maxRemainingSeats = Math.max(0, 9 - parsedAdults);
  const parsedChildren = Math.min(maxRemainingSeats, Math.max(0, parseInt(String(body.children || 0), 10) || 0));
  const parsedInfantsInSeat = Math.min(
    Math.max(0, maxRemainingSeats - parsedChildren),
    Math.max(0, parseInt(String(body.infantsInSeat || 0), 10) || 0)
  );
  const parsedInfantsOnLap = Math.min(
    parsedAdults,
    Math.max(0, parseInt(String(body.infantsOnLap || 0), 10) || 0)
  );
  const seatedTravelers = parsedAdults + parsedChildren + parsedInfantsInSeat;
  const cabin_class = mapCabinToIgnav(body.cabin);

  const payload: Record<string, any> = {
    origin,
    destination,
    departure_date,
    adults: parsedAdults,
    cabin_class,
  };

  if (parsedChildren > 0) payload.children = parsedChildren;
  if (parsedInfantsInSeat > 0) payload.infants_in_seat = parsedInfantsInSeat;
  if (parsedInfantsOnLap > 0) payload.infants_on_lap = parsedInfantsOnLap;
  if (isRoundTrip && return_date) payload.return_date = return_date;

  if (!fullMarketCapture) {
    if (body.stopFilter === 'nonstop') payload.max_stops = 0;
    else if (body.stopFilter === '1stop') payload.max_stops = 1;

    if (Array.isArray(body.airlines) && body.airlines.length > 0) {
      const cleanedAirlines = Array.from(
        new Set(
          body.airlines
            .map((code: any) => String(code || '').trim().toUpperCase())
            .filter((code: string) => /^[A-Z0-9]{2}$/.test(code))
        )
      ).sort();
      if (cleanedAirlines.length > 0) payload.airlines_include = cleanedAirlines;
    }

    if (Array.isArray(body.excludedAirlines) && body.excludedAirlines.length > 0) {
      const cleanedExcluded = Array.from(
        new Set(
          body.excludedAirlines
            .map((code: any) => String(code || '').trim().toUpperCase())
            .filter((code: string) => /^[A-Z0-9]{2}$/.test(code))
        )
      ).sort();
      if (cleanedExcluded.length > 0) payload.airlines_exclude = cleanedExcluded;
    }
  }

  if (body.excludeBasicEconomy === true) {
    payload.carry_on_bags = Math.min(9, seatedTravelers);
  }

  const parsedCheckedBags = Math.min(
    Math.min(9, seatedTravelers),
    Math.max(0, parseInt(String(body.checkedBags || 0), 10) || 0)
  );
  if (parsedCheckedBags > 0) payload.checked_bags = parsedCheckedBags;

  const depRange = mapTimeOfDayToRange(body.timeOfDay);
  if (depRange) payload.departure_time_range = depRange;

  if (isRoundTrip) {
    const retRange = mapTimeOfDayToRange(body.returnTimeOfDay);
    if (retRange) payload.return_time_range = retRange;
  }

  const endpoint = isRoundTrip
    ? 'https://ignav.com/api/fares/round-trip'
    : 'https://ignav.com/api/fares/one-way';

  return {
    origin,
    destination,
    departure_date,
    return_date,
    isRoundTrip,
    currency,
    fullMarketCapture,
    cabinRaw: String(body.cabin || 'economy'),
    stopFilter: String(body.stopFilter || 'any'),
    payload,
    endpoint,
  };
}

function buildCacheKey(provider: ApiProviderId, mode: 'live' | 'fixture', normalized: ReturnType<typeof buildNormalizedSearchRequest>): string {
  return JSON.stringify({
    provider,
    mode,
    isRoundTrip: normalized.isRoundTrip,
    currency: normalized.currency,
    payload: normalized.payload,
  });
}

function buildContextualizedFixture(
  normalized: ReturnType<typeof buildNormalizedSearchRequest>,
  provider: ApiProviderId
) {
  const { origin, destination, departure_date, return_date, payload, currency } = normalized;
  const fixturePath = path.resolve(__dirname, 'fixtures/ignav_snapshot.json');
  let fixtureData: any = {};

  if (fs.existsSync(fixturePath)) {
    const raw = fs.readFileSync(fixturePath, 'utf-8');
    fixtureData = JSON.parse(raw);
  } else {
    fixtureData = {
      origin,
      destination,
      departure_date,
      observed_at: new Date().toISOString(),
      itineraries: [
        {
          ignav_id: `${provider}_${origin.toLowerCase()}_${destination.toLowerCase()}_fixture`,
          cabin_class: payload.cabin_class,
          has_mixed_carriers: false,
          price: { amount: 248.0, currency, status: 'verified' },
          outbound: {
            carrier: 'United Airlines',
            duration_minutes: 330,
            segments: [
              {
                marketing_carrier_code: 'UA',
                flight_number: '2462',
                operating_carrier_name: 'United Airlines',
                departure_airport: origin,
                departure_time_local: `${departure_date}T08:15:00`,
                arrival_airport: destination,
                arrival_time_local: `${departure_date}T11:20:00`,
                duration_minutes: 330,
                aircraft: 'Boeing 737 MAX 9',
              },
            ],
          },
        },
      ],
    };
  }

  const cabinPriceScale: Record<string, number> = {
    economy: 1.0,
    premium_economy: 1.65,
    business: 3.1,
    first: 4.6,
  };
  const providerOffset = provider === 'serpapi' ? 0 : provider === 'scrappa' ? 4 : -3;
  const totalSeated =
    (payload.adults || 1) + (payload.children || 0) + (payload.infants_in_seat || 0);
  const scale = (cabinPriceScale[payload.cabin_class] || 1.0) * totalSeated;
  const carryOnBump = payload.carry_on_bags ? 1.08 : 1.0;
  const checkedBagFee = (payload.checked_bags || 0) * (return_date ? 70 : 35);

  let itineraries = (fixtureData.itineraries || []).map((itn: any, idx: number) => {
    const baseAmt = Number(itn.price?.amount) || 260;
    const scaledAmt = Math.max(
      49,
      Math.round(baseAmt * scale * carryOnBump + checkedBagFee + providerOffset)
    );
    const outSegments = (itn.outbound?.segments || []).map((seg: any) => ({
      ...seg,
      departure_airport: origin,
      arrival_airport: destination,
      departure_time_local: `${departure_date}T${(seg.departure_time_local || '08:15:00').split('T')[1] || '08:15:00'}`,
      arrival_time_local: `${departure_date}T${(seg.arrival_time_local || '16:45:00').split('T')[1] || '16:45:00'}`,
    }));

    const mapped: any = {
      ...itn,
      ignav_id: `${provider}_fix_${idx + 1}_${origin}_${destination}`,
      cabin_class: payload.cabin_class,
      price: {
        ...itn.price,
        currency,
        amount: scaledAmt,
      },
      outbound: {
        ...itn.outbound,
        segments: outSegments,
      },
    };

    if (return_date) {
      mapped.return = {
        carrier: itn.outbound?.carrier || 'Delta Air Lines',
        duration_minutes: (itn.outbound?.duration_minutes || 330) + 15,
        segments: [
          {
            marketing_carrier_code: outSegments[0]?.marketing_carrier_code || 'DL',
            flight_number: String(Number(outSegments[0]?.flight_number || 412) + 1),
            operating_carrier_name: outSegments[0]?.operating_carrier_name || 'Delta Air Lines',
            departure_airport: destination,
            departure_time_local: `${return_date}T11:20:00`,
            arrival_airport: origin,
            arrival_time_local: `${return_date}T19:50:00`,
            duration_minutes: (itn.outbound?.duration_minutes || 330) + 15,
          },
        ],
      };
    }
    return mapped;
  });

  if (Array.isArray(payload.airlines_include) && payload.airlines_include.length > 0) {
    const matched = itineraries.filter((itn: any) =>
      payload.airlines_include.includes(
        String(itn.outbound?.segments?.[0]?.marketing_carrier_code || '').toUpperCase()
      )
    );
    if (matched.length > 0) itineraries = matched;
  }
  if (Array.isArray(payload.airlines_exclude) && payload.airlines_exclude.length > 0) {
    const filtered = itineraries.filter(
      (itn: any) =>
        !payload.airlines_exclude.includes(
          String(itn.outbound?.segments?.[0]?.marketing_carrier_code || '').toUpperCase()
        )
    );
    if (filtered.length > 0) itineraries = filtered;
  }

  const lowest = itineraries.reduce(
    (min: number, itn: any) => Math.min(min, Number(itn.price?.amount) || 99999),
    99999
  );
  const priceInsights =
    provider === 'serpapi' || provider === 'scrappa'
      ? {
          lowest_price: lowest < 99999 ? lowest : 250,
          price_level: 'typical',
          typical_price_range: [
            Math.round((lowest < 99999 ? lowest : 250) * 0.85),
            Math.round((lowest < 99999 ? lowest : 250) * 1.45),
          ],
        }
      : undefined;

  return {
    data: {
      ...fixtureData,
      origin,
      destination,
      departure_date,
      ...(return_date ? { return_date } : {}),
      observed_at: new Date().toISOString(),
      itineraries,
    },
    priceInsights,
  };
}

// ============================================================================
// GOOGLE FLIGHTS RESPONSE NORMALIZERS (SERPAPI & SCRAPPA)
// ============================================================================
function extractAirlineCodeFromFlightNumber(flightNumberStr?: string, airlineName?: string): {
  code: string;
  num: string;
} {
  const raw = String(flightNumberStr || '').trim().toUpperCase();
  const match = raw.match(/^([A-Z0-9]{2})\s*-?\s*(\d{1,5}[A-Z]?)$/);
  if (match) {
    return { code: match[1], num: match[2] };
  }
  const name = String(airlineName || '').toLowerCase();
  const knownMap: Record<string, string> = {
    'air canada': 'AC',
    'united': 'UA',
    'delta': 'DL',
    'american': 'AA',
    'alaska': 'AS',
    'jetblue': 'B6',
    'southwest': 'WN',
    'westjet': 'WS',
    'porter': 'PD',
    'flair': 'F8',
    'air france': 'AF',
    'british airways': 'BA',
    'lufthansa': 'LH',
    'japan airlines': 'JL',
    'ana': 'NH',
    'singapore': 'SQ',
    'cathay': 'CX',
    'korean': 'KE',
    'eva': 'BR',
  };
  for (const [k, v] of Object.entries(knownMap)) {
    if (name.includes(k)) {
      return { code: v, num: raw.replace(/[^0-9]/g, '') || '000' };
    }
  }
  return {
    code: raw.slice(0, 2).replace(/[^A-Z0-9]/g, '') || 'XX',
    num: raw.replace(/[^0-9]/g, '') || '000',
  };
}

function normalizeSerpApiToCanonical(
  rawJson: any,
  normalized: ReturnType<typeof buildNormalizedSearchRequest>
) {
  const best = Array.isArray(rawJson?.best_flights) ? rawJson.best_flights : [];
  const other = Array.isArray(rawJson?.other_flights) ? rawJson.other_flights : [];
  const combined = [...best, ...other];

  const itineraries = combined
    .map((item: any, idx: number) => {
      const priceVal = Number(item?.price);
      if (!Number.isFinite(priceVal) || priceVal <= 0) return null;
      const flightsArr = Array.isArray(item?.flights) ? item.flights : [];
      const segments = flightsArr.map((leg: any) => {
        const parsed = extractAirlineCodeFromFlightNumber(leg?.flight_number, leg?.airline);
        return {
          marketing_carrier_code: parsed.code,
          flight_number: parsed.num,
          operating_carrier_name: String(leg?.airline || parsed.code),
          departure_airport: String(leg?.departure_airport?.id || normalized.origin),
          departure_time_local: String(leg?.departure_airport?.time || `${normalized.departure_date}T08:00:00`),
          arrival_airport: String(leg?.arrival_airport?.id || normalized.destination),
          arrival_time_local: String(leg?.arrival_airport?.time || `${normalized.departure_date}T12:00:00`),
          duration_minutes: Number(leg?.duration) || 0,
          aircraft: leg?.airplane ? String(leg.airplane) : undefined,
        };
      });

      const carriersSet = new Set(segments.map((s: any) => s.marketing_carrier_code));
      const firstSeg = segments[0];

      return {
        ignav_id: `serpapi_${normalized.origin}_${normalized.destination}_${idx + 1}_${priceVal}`,
        cabin_class: normalized.payload.cabin_class,
        has_mixed_carriers: carriersSet.size > 1,
        price: {
          amount: Math.round(priceVal * 100) / 100,
          currency: normalized.currency,
          status: 'verified',
        },
        outbound: {
          carrier: firstSeg?.operating_carrier_name || 'Unknown',
          duration_minutes:
            Number(item?.total_duration) ||
            segments.reduce((acc: number, s: any) => acc + (s.duration_minutes || 0), 0),
          segments:
            segments.length > 0
              ? segments
              : [
                  {
                    marketing_carrier_code: 'XX',
                    flight_number: '000',
                    operating_carrier_name: 'Google Flights Carrier',
                    departure_airport: normalized.origin,
                    departure_time_local: `${normalized.departure_date}T08:00:00`,
                    arrival_airport: normalized.destination,
                    arrival_time_local: `${normalized.departure_date}T12:00:00`,
                    duration_minutes: Number(item?.total_duration) || 0,
                  },
                ],
        },
      };
    })
    .filter(Boolean);

  const rawInsights = rawJson?.price_insights;
  const priceInsights =
    rawInsights && typeof rawInsights === 'object'
      ? {
          lowest_price: Number(rawInsights.lowest_price) || undefined,
          price_level: rawInsights.price_level ? String(rawInsights.price_level) : undefined,
          typical_price_range:
            Array.isArray(rawInsights.typical_price_range) && rawInsights.typical_price_range.length >= 2
              ? [Number(rawInsights.typical_price_range[0]), Number(rawInsights.typical_price_range[1])]
              : undefined,
        }
      : undefined;

  return {
    data: {
      origin: normalized.origin,
      destination: normalized.destination,
      departure_date: normalized.departure_date,
      ...(normalized.return_date ? { return_date: normalized.return_date } : {}),
      observed_at: new Date().toISOString(),
      itineraries,
    },
    priceInsights,
    diagnostics: {
      topLevelKeys: rawJson && typeof rawJson === 'object' ? Object.keys(rawJson).slice(0, 20) : [],
      bestCount: best.length,
      otherCount: other.length,
      parsedCount: itineraries.length,
    },
  };
}

function normalizeScrappaToCanonical(
  rawJson: any,
  normalized: ReturnType<typeof buildNormalizedSearchRequest>
) {
  const payloadRoot = rawJson?.data && typeof rawJson.data === 'object' ? rawJson.data : rawJson;

  // Shape A: Google Flights SerpApi-like shape (best_flights / other_flights)
  if (Array.isArray(payloadRoot?.best_flights) || Array.isArray(payloadRoot?.other_flights)) {
    const mapped = normalizeSerpApiToCanonical(payloadRoot, normalized);
    mapped.data.itineraries = mapped.data.itineraries.map((itn: any, idx: number) => ({
      ...itn,
      ignav_id: `scrappa_${normalized.origin}_${normalized.destination}_${idx + 1}_${itn.price?.amount || 0}`,
    }));
    return mapped;
  }

  // Shape B: Already-canonical or flat itineraries/flights array
  const rawList: any[] = Array.isArray(payloadRoot?.itineraries)
    ? payloadRoot.itineraries
    : Array.isArray(payloadRoot?.flights)
      ? payloadRoot.flights
      : Array.isArray(payloadRoot?.results)
        ? payloadRoot.results
        : [];

  const itineraries = rawList
    .map((item: any, idx: number) => {
      const priceVal = Number(
        typeof item?.price === 'object' ? item.price?.amount ?? item.price?.total : item?.price ?? item?.amount
      );
      if (!Number.isFinite(priceVal) || priceVal <= 0) return null;

      if (item?.outbound?.segments && Array.isArray(item.outbound.segments)) {
        return {
          ...item,
          ignav_id: item.ignav_id || `scrappa_${normalized.origin}_${normalized.destination}_${idx + 1}`,
          price: {
            amount: Math.round(priceVal * 100) / 100,
            currency: item.price?.currency || normalized.currency,
            status: 'verified',
          },
        };
      }

      const rawLegs = Array.isArray(item?.segments)
        ? item.segments
        : Array.isArray(item?.legs)
          ? item.legs
          : Array.isArray(item?.flights)
            ? item.flights
            : [];

      const parsedPrimary = extractAirlineCodeFromFlightNumber(
        item?.flight_number || rawLegs[0]?.flight_number,
        item?.airline || item?.carrier || rawLegs[0]?.airline
      );

      const segments =
        rawLegs.length > 0
          ? rawLegs.map((leg: any) => {
              const p = extractAirlineCodeFromFlightNumber(
                leg?.flight_number,
                leg?.airline || leg?.carrier
              );
              return {
                marketing_carrier_code: leg?.carrier_code || p.code,
                flight_number: p.num,
                operating_carrier_name: String(leg?.airline || leg?.carrier || p.code),
                departure_airport: String(
                  leg?.departure_airport?.id || leg?.departure_airport || leg?.origin || normalized.origin
                ),
                departure_time_local: String(
                  leg?.departure_time || leg?.departure_airport?.time || `${normalized.departure_date}T08:00:00`
                ),
                arrival_airport: String(
                  leg?.arrival_airport?.id || leg?.arrival_airport || leg?.destination || normalized.destination
                ),
                arrival_time_local: String(
                  leg?.arrival_time || leg?.arrival_airport?.time || `${normalized.departure_date}T12:00:00`
                ),
                duration_minutes: Number(leg?.duration_minutes || leg?.duration) || 0,
              };
            })
          : [
              {
                marketing_carrier_code: parsedPrimary.code,
                flight_number: parsedPrimary.num,
                operating_carrier_name: String(item?.airline || item?.carrier || parsedPrimary.code),
                departure_airport: normalized.origin,
                departure_time_local: String(item?.departure_time || `${normalized.departure_date}T08:00:00`),
                arrival_airport: normalized.destination,
                arrival_time_local: String(item?.arrival_time || `${normalized.departure_date}T12:00:00`),
                duration_minutes: Number(item?.duration_minutes || item?.total_duration || item?.duration) || 0,
              },
            ];

      return {
        ignav_id: `scrappa_${normalized.origin}_${normalized.destination}_${idx + 1}_${priceVal}`,
        cabin_class: normalized.payload.cabin_class,
        has_mixed_carriers: new Set(segments.map((s: any) => s.marketing_carrier_code)).size > 1,
        price: {
          amount: Math.round(priceVal * 100) / 100,
          currency: String(item?.currency || normalized.currency).toUpperCase(),
          status: 'verified',
        },
        outbound: {
          carrier: segments[0]?.operating_carrier_name || 'Unknown',
          duration_minutes:
            Number(item?.total_duration || item?.duration_minutes || item?.duration) ||
            segments.reduce((acc: number, s: any) => acc + (s.duration_minutes || 0), 0),
          segments,
        },
      };
    })
    .filter(Boolean);

  return {
    data: {
      origin: normalized.origin,
      destination: normalized.destination,
      departure_date: normalized.departure_date,
      ...(normalized.return_date ? { return_date: normalized.return_date } : {}),
      observed_at: new Date().toISOString(),
      itineraries,
    },
    priceInsights: payloadRoot?.price_insights || undefined,
    diagnostics: {
      topLevelKeys: rawJson && typeof rawJson === 'object' ? Object.keys(rawJson).slice(0, 20) : [],
      parsedCount: itineraries.length,
    },
  };
}

// ============================================================================
// INDIVIDUAL PROVIDER EXECUTORS
// ============================================================================
async function executeLiveProviderSearch(
  provider: ApiProviderId,
  normalized: ReturnType<typeof buildNormalizedSearchRequest>
): Promise<{
  ok: boolean;
  httpStatus: number;
  retriable: boolean;
  data?: any;
  priceInsights?: any;
  diagnostics?: Record<string, any>;
  error?: string;
  details?: string;
}> {
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    if (provider === 'serpapi') {
      const apiKey = getSerpApiKey();
      const params = new URLSearchParams({
        engine: 'google_flights',
        departure_id: normalized.origin,
        arrival_id: normalized.destination,
        outbound_date: normalized.departure_date,
        type: normalized.isRoundTrip ? '1' : '2',
        travel_class: mapCabinToSerpApiClass(normalized.cabinRaw),
        adults: String(normalized.payload.adults || 1),
        currency: normalized.currency,
        hl: 'en',
        gl: normalized.currency === 'CAD' ? 'ca' : 'us',
        api_key: apiKey,
      });
      if (normalized.isRoundTrip && normalized.return_date) {
        params.set('return_date', normalized.return_date);
      }
      if (normalized.payload.children) params.set('children', String(normalized.payload.children));
      if (normalized.payload.infants_in_seat) params.set('infants_in_seat', String(normalized.payload.infants_in_seat));
      if (normalized.payload.infants_on_lap) params.set('infants_on_lap', String(normalized.payload.infants_on_lap));
      if (normalized.payload.max_stops === 0) params.set('stops', '1');
      else if (normalized.payload.max_stops === 1) params.set('stops', '2');

      const response = await fetch(`https://serpapi.com/search.json?${params.toString()}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeoutHandle);

      if (!response.ok) {
        const errorText = await response.text();
        return {
          ok: false,
          httpStatus: response.status,
          retriable: response.status === 429 || response.status >= 500,
          error: `SerpApi upstream error (${response.status})`,
          details: errorText.slice(0, 400),
        };
      }

      const rawJson = await response.json();
      const canonical = normalizeSerpApiToCanonical(rawJson, normalized);
      return {
        ok: true,
        httpStatus: 200,
        retriable: false,
        ...canonical,
      };
    }

    if (provider === 'scrappa') {
      const apiKey = getScrappaApiKey();
      const params = new URLSearchParams({
        origin: normalized.origin,
        destination: normalized.destination,
        departure_date: normalized.departure_date,
        adults: String(normalized.payload.adults || 1),
        cabin: normalized.payload.cabin_class,
        currency: normalized.currency,
      });
      if (normalized.isRoundTrip && normalized.return_date) {
        params.set('return_date', normalized.return_date);
      }

      const response = await fetch(`https://api.scrappa.co/flights/search?${params.toString()}`, {
        method: 'GET',
        headers: {
          'X-API-KEY': apiKey,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutHandle);

      if (!response.ok) {
        const errorText = await response.text();
        return {
          ok: false,
          httpStatus: response.status,
          retriable: response.status === 429 || response.status >= 500,
          error: `Scrappa upstream error (${response.status})`,
          details: errorText.slice(0, 400),
        };
      }

      const rawJson = await response.json();
      const canonical = normalizeScrappaToCanonical(rawJson, normalized);
      return {
        ok: true,
        httpStatus: 200,
        retriable: false,
        ...canonical,
      };
    }

    // IGNAV
    const apiKey = getIgnavApiKey();
    const response = await fetch(normalized.endpoint, {
      method: 'POST',
      headers: {
        'X-Api-Key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(normalized.payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutHandle);

    if (!response.ok) {
      const errorText = await response.text();
      return {
        ok: false,
        httpStatus: response.status,
        retriable: response.status === 429 || response.status >= 500,
        error: `Ignav upstream error (${response.status})`,
        details: errorText.slice(0, 400),
      };
    }

    const liveData = await response.json();
    return {
      ok: true,
      httpStatus: 200,
      retriable: false,
      data: liveData,
      diagnostics: {
        topLevelKeys: liveData && typeof liveData === 'object' ? Object.keys(liveData).slice(0, 20) : [],
        parsedCount: Array.isArray(liveData?.itineraries) ? liveData.itineraries.length : 0,
      },
    };
  } catch (err: any) {
    clearTimeout(timeoutHandle);
    const isTimeout = err?.name === 'AbortError';
    return {
      ok: false,
      httpStatus: isTimeout ? 504 : 502,
      retriable: true,
      error: isTimeout
        ? `${provider} API timed out after 15 seconds (0 credits burned).`
        : `Network failure communicating with ${provider} API (0 credits burned).`,
      details: err?.message,
    };
  }
}

function resolveWaterfallPlan(
  preferredProvider: ProviderPreference,
  skipProviders: ApiProviderId[],
  allowIgnavReserve: boolean
): {
  order: ApiProviderId[];
  mode: 'live' | 'fixture';
  blockedByIgnavGuard?: boolean;
} {
  const skipSet = new Set(skipProviders);

  if (preferredProvider !== 'auto') {
    const live = isProviderConfigured(preferredProvider);
    if (preferredProvider === 'ignav' && live && !allowIgnavReserve) {
      return { order: ['ignav'], mode: 'live', blockedByIgnavGuard: true };
    }
    return {
      order: [preferredProvider],
      mode: live ? 'live' : 'fixture',
    };
  }

  // Auto waterfall: SerpApi -> Scrappa -> (Ignav only if explicitly approved)
  const liveCandidates: ApiProviderId[] = [];
  if (isProviderConfigured('serpapi') && !skipSet.has('serpapi')) liveCandidates.push('serpapi');
  if (isProviderConfigured('scrappa') && !skipSet.has('scrappa')) liveCandidates.push('scrappa');
  if (isProviderConfigured('ignav') && !skipSet.has('ignav')) {
    if (allowIgnavReserve) {
      liveCandidates.push('ignav');
    } else if (liveCandidates.length === 0) {
      return { order: ['ignav'], mode: 'live', blockedByIgnavGuard: true };
    }
  }

  if (liveCandidates.length > 0) {
    return { order: liveCandidates, mode: 'live' };
  }

  // Zero keys configured -> 0-credit Sandbox Fixture mode on first non-skipped tier
  const sandboxFallback: ApiProviderId = !skipSet.has('serpapi')
    ? 'serpapi'
    : !skipSet.has('scrappa')
      ? 'scrappa'
      : 'ignav';
  return { order: [sandboxFallback], mode: 'fixture' };
}

// ============================================================================
// WATERFALL & LEGACY IGNAV API ENDPOINTS
// ============================================================================
app.get('/api/waterfall/status', async (req: Request, res: Response) => {
  purgeExpiredCache();
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

  const [ignavHealth, serpHealth] = await Promise.all([
    checkIgnavHealth(forceRefresh),
    checkSerpApiAccount(forceRefresh),
  ]);

  const serpConfigured = isProviderConfigured('serpapi');
  const scrappaConfigured = isProviderConfigured('scrappa');
  const ignavConfigured = isProviderConfigured('ignav');

  const activeBackupProvider: ApiProviderId = serpConfigured
    ? 'serpapi'
    : scrappaConfigured
      ? 'scrappa'
      : ignavConfigured
        ? 'ignav'
        : 'serpapi';

  return res.json({
    activeBackupProvider,
    anyLiveConfigured: serpConfigured || scrappaConfigured || ignavConfigured,
    cacheTtlSeconds: Math.floor(CACHE_TTL_MS / 1000),
    activeCacheEntries: searchCache.size,
    providers: {
      serpapi: {
        configured: serpConfigured,
        mode: serpConfigured ? 'live' : 'fixture',
        monthlyLimit: 250,
        resetCadence: 'monthly',
        upstreamOnline: serpHealth.upstreamOnline,
        latencyMs: serpHealth.latencyMs,
        checkedAt: serpHealth.checkedAt,
        ...(serpHealth.meta ? { accountMeta: serpHealth.meta } : {}),
        ...(serpHealth.error ? { error: serpHealth.error } : {}),
      },
      scrappa: {
        configured: scrappaConfigured,
        mode: scrappaConfigured ? 'live' : 'fixture',
        monthlyLimit: 500,
        resetCadence: 'monthly',
        upstreamOnline: true,
        latencyMs: null,
        checkedAt: new Date().toISOString(),
      },
      ignav: {
        configured: ignavConfigured,
        mode: ignavConfigured ? 'live' : 'fixture',
        monthlyLimit: 1000,
        resetCadence: 'one_time',
        upstreamOnline: ignavHealth.upstreamOnline,
        upstreamStatus: ignavHealth.upstreamStatus,
        httpStatus: ignavHealth.httpStatus,
        latencyMs: ignavHealth.latencyMs,
        checkedAt: ignavHealth.checkedAt,
        ...(ignavHealth.error ? { error: ignavHealth.error } : {}),
      },
    },
  });
});

app.post('/api/waterfall/cache/check', (req: Request, res: Response) => {
  purgeExpiredCache();
  const preferred: ProviderPreference = (['auto', 'serpapi', 'scrappa', 'ignav'].includes(
    req.body?.preferredProvider
  )
    ? req.body.preferredProvider
    : 'auto') as ProviderPreference;
  const skipProviders: ApiProviderId[] = Array.isArray(req.body?.skipProviders)
    ? req.body.skipProviders.filter((p: any) => ['serpapi', 'scrappa', 'ignav'].includes(p))
    : [];
  const allowIgnavReserve = req.body?.allowIgnavReserve === true;

  const plan = resolveWaterfallPlan(preferred, skipProviders, allowIgnavReserve);
  const targetProvider = plan.order[0];

  if (!req.body?.origin || !req.body?.dest || !req.body?.depDate) {
    return res.json({
      hit: false,
      provider: targetProvider,
      mode: plan.mode,
      requiresIgnavApproval: Boolean(plan.blockedByIgnavGuard),
    });
  }

  const normalized = buildNormalizedSearchRequest(req.body);
  const cacheKey = buildCacheKey(targetProvider, plan.mode, normalized);
  const existing = searchCache.get(cacheKey);
  if (existing) {
    const ageMs = Date.now() - existing.cachedAt;
    if (ageMs < CACHE_TTL_MS) {
      return res.json({
        hit: true,
        provider: existing.provider,
        mode: existing.mode,
        cachedAt: existing.cachedAtIso,
        ageSeconds: Math.floor(ageMs / 1000),
        expiresInSeconds: Math.max(1, Math.ceil((CACHE_TTL_MS - ageMs) / 1000)),
        requiresIgnavApproval: false,
      });
    }
    searchCache.delete(cacheKey);
  }

  return res.json({
    hit: false,
    provider: targetProvider,
    mode: plan.mode,
    requiresIgnavApproval: Boolean(plan.blockedByIgnavGuard),
  });
});

async function handleWaterfallSearch(req: Request, res: Response, forcedProvider?: ApiProviderId) {
  const { origin, dest, depDate, forceRefresh } = req.body || {};

  if (!origin || !dest || !depDate) {
    return res.status(400).json({
      error: 'Missing required search parameters: origin, dest, and depDate are mandatory.',
    });
  }

  const normalized = buildNormalizedSearchRequest(req.body);
  if (normalized.origin.length !== 3 || normalized.destination.length !== 3) {
    return res.status(400).json({
      error: 'Origin and destination must be valid 3-letter IATA airport codes.',
    });
  }

  const preferred: ProviderPreference = forcedProvider
    ? forcedProvider
    : (['auto', 'serpapi', 'scrappa', 'ignav'].includes(req.body?.preferredProvider)
        ? req.body.preferredProvider
        : 'auto') as ProviderPreference;

  const skipProviders: ApiProviderId[] = Array.isArray(req.body?.skipProviders)
    ? req.body.skipProviders.filter((p: any) => ['serpapi', 'scrappa', 'ignav'].includes(p))
    : [];
  const allowIgnavReserve = req.body?.allowIgnavReserve === true;

  const plan = resolveWaterfallPlan(preferred, skipProviders, allowIgnavReserve);

  if (plan.blockedByIgnavGuard) {
    return res.status(403).json({
      error:
        'Ignav Rainy-Day Reserve Guard active: explicit approval is required before spending a one-time Ignav credit.',
      requiresIgnavApproval: true,
      provider: 'ignav',
      mode: 'live',
      cached: false,
    });
  }

  purgeExpiredCache();

  const primaryProvider = plan.order[0];
  const primaryCacheKey = buildCacheKey(primaryProvider, plan.mode, normalized);

  if (!forceRefresh) {
    const cached = searchCache.get(primaryCacheKey);
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
      const expiresInSeconds = Math.max(
        1,
        Math.ceil((CACHE_TTL_MS - (Date.now() - cached.cachedAt)) / 1000)
      );
      return res.json({
        provider: cached.provider,
        mode: cached.mode,
        cached: true,
        cachedAt: cached.cachedAtIso,
        expiresInSeconds,
        ...(cached.priceInsights ? { priceInsights: cached.priceInsights } : {}),
        ...(cached.diagnostics ? { diagnostics: cached.diagnostics } : {}),
        data: cached.data,
      });
    }
  }

  const inflightKey = `${primaryCacheKey}:${forceRefresh ? 'force' : 'std'}`;
  const existingInFlight = inFlightRequests.get(inflightKey);
  if (existingInFlight) {
    const sharedResult = await existingInFlight;
    return res.status(sharedResult.status).json(sharedResult.body);
  }

  const executionPromise: Promise<SearchExecutionResult> = (async () => {
    if (plan.mode === 'live') {
      let rolloverFrom: ApiProviderId | undefined;

      for (let i = 0; i < plan.order.length; i++) {
        const currentProvider = plan.order[i];
        const result = await executeLiveProviderSearch(currentProvider, normalized);

        if (result.ok && result.data) {
          const now = Date.now();
          const cachedAtIso = new Date(now).toISOString();
          const entryKey = buildCacheKey(currentProvider, 'live', normalized);
          searchCache.set(entryKey, {
            provider: currentProvider,
            mode: 'live',
            data: result.data,
            priceInsights: result.priceInsights,
            diagnostics: result.diagnostics,
            cachedAt: now,
            cachedAtIso,
          });

          return {
            status: 200,
            body: {
              provider: currentProvider,
              mode: 'live',
              cached: false,
              cachedAt: cachedAtIso,
              expiresInSeconds: Math.floor(CACHE_TTL_MS / 1000),
              ...(rolloverFrom ? { rolloverFrom } : {}),
              ...(result.priceInsights ? { priceInsights: result.priceInsights } : {}),
              ...(result.diagnostics ? { diagnostics: result.diagnostics } : {}),
              data: result.data,
            },
          };
        }

        // Auto-rollover to next provider in plan on retriable upstream errors (429/5xx/timeout)
        const hasNext = i + 1 < plan.order.length;
        if (result.retriable && hasNext) {
          console.warn(
            `[Waterfall Rollover] ${currentProvider} failed (${result.httpStatus}: ${result.error}). Rolling over to ${plan.order[i + 1]}...`
          );
          rolloverFrom = currentProvider;
          continue;
        }

        return {
          status: result.httpStatus || 502,
          body: {
            provider: currentProvider,
            mode: 'live',
            cached: false,
            error: result.error || `${currentProvider} upstream failure`,
            ...(result.details ? { details: result.details } : {}),
          },
        };
      }
    }

    // FIXTURE SANDBOX MODE (0 Credits Burned)
    try {
      const fixtureProvider = plan.order[0];
      const { data: contextualizedData, priceInsights } = buildContextualizedFixture(
        normalized,
        fixtureProvider
      );
      const now = Date.now();
      const cachedAtIso = new Date(now).toISOString();
      const fixtureKey = buildCacheKey(fixtureProvider, 'fixture', normalized);
      searchCache.set(fixtureKey, {
        provider: fixtureProvider,
        mode: 'fixture',
        data: contextualizedData,
        priceInsights,
        cachedAt: now,
        cachedAtIso,
      });

      return {
        status: 200,
        body: {
          provider: fixtureProvider,
          mode: 'fixture',
          cached: false,
          cachedAt: cachedAtIso,
          expiresInSeconds: Math.floor(CACHE_TTL_MS / 1000),
          ...(priceInsights ? { priceInsights } : {}),
          data: contextualizedData,
          notice: `Operating in 0-credit ${fixtureProvider.toUpperCase()} Sandbox Mode. Set SERPAPI_API_KEY, SCRAPPA_API_KEY, or IGNAV_API_KEY in secrets for live API spot-checks.`,
        },
      };
    } catch (err: any) {
      console.error('[Fixture Read Error]:', err);
      return {
        status: 500,
        body: { error: 'Failed to load local flight snapshot fixture' },
      };
    }
  })();

  inFlightRequests.set(inflightKey, executionPromise);
  try {
    const result = await executionPromise;
    return res.status(result.status).json(result.body);
  } finally {
    inFlightRequests.delete(inflightKey);
  }
}

app.post('/api/waterfall/search', (req, res) => handleWaterfallSearch(req, res));

// Backward-compatible legacy /api/ignav/* endpoints
app.get('/api/ignav/status', async (req: Request, res: Response) => {
  purgeExpiredCache();
  const configured = isProviderConfigured('ignav');
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  const health = await checkIgnavHealth(forceRefresh);

  return res.json({
    mode: configured ? 'live' : 'fixture',
    configured,
    upstreamOnline: health.upstreamOnline,
    upstreamStatus: health.upstreamStatus,
    httpStatus: health.httpStatus,
    latencyMs: health.latencyMs,
    checkedAt: health.checkedAt,
    ...(health.error ? { error: health.error } : {}),
    cacheTtlSeconds: Math.floor(CACHE_TTL_MS / 1000),
    activeCacheEntries: searchCache.size,
  });
});

app.post('/api/ignav/cache/check', (req: Request, res: Response) => {
  req.body = { ...req.body, preferredProvider: 'ignav' };
  const preferred: ProviderPreference = 'ignav';
  const plan = resolveWaterfallPlan(preferred, [], req.body?.allowIgnavReserve === true);
  if (!req.body?.origin || !req.body?.dest || !req.body?.depDate) {
    return res.json({ hit: false, mode: plan.mode });
  }
  const normalized = buildNormalizedSearchRequest(req.body);
  const existing = searchCache.get(buildCacheKey('ignav', plan.mode, normalized));
  if (existing && Date.now() - existing.cachedAt < CACHE_TTL_MS) {
    const ageMs = Date.now() - existing.cachedAt;
    return res.json({
      hit: true,
      mode: existing.mode,
      cachedAt: existing.cachedAtIso,
      ageSeconds: Math.floor(ageMs / 1000),
      expiresInSeconds: Math.max(1, Math.ceil((CACHE_TTL_MS - ageMs) / 1000)),
    });
  }
  return res.json({ hit: false, mode: plan.mode });
});

app.post('/api/ignav/search', (req, res) => handleWaterfallSearch(req, res, 'ignav'));

// Vite Middleware mounting (Dev) vs Static Serving (Prod)
async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist/index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const activeKeys = [
      isProviderConfigured('serpapi') ? 'SerpApi' : null,
      isProviderConfigured('scrappa') ? 'Scrappa' : null,
      isProviderConfigured('ignav') ? 'Ignav' : null,
    ].filter(Boolean);
    console.log(
      `[FARETASMIC! v6 Server] Running on http://0.0.0.0:${PORT} | G-Agent CSV Proxy: READY | 3-API Waterfall Live Keys: ${
        activeKeys.length > 0 ? activeKeys.join(' -> ') : 'SANDBOX FIXTURE MODE'
      }`
    );
  });
}

startServer();
