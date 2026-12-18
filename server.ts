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
app.use(express.json());

// ============================================================================
// IGNAV PROXY CONFIGURATION, 15-MIN COOLDOWN CACHE & IN-FLIGHT DEDUP
// ============================================================================
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const UPSTREAM_TIMEOUT_MS = 15 * 1000; // 15 seconds
const HEALTH_CACHE_TTL_MS = 30 * 1000; // 30 seconds
const HEALTH_TIMEOUT_MS = 5 * 1000; // 5 seconds
const IGNAV_HEALTH_URL = 'https://ignav.com/api/health';

interface CacheEntry {
  mode: 'live' | 'fixture';
  data: any;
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
}

interface SearchExecutionResult {
  status: number;
  body: Record<string, any>;
}

const searchCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<SearchExecutionResult>>();
let cachedHealth: HealthCheckResult | null = null;
let inFlightHealth: Promise<HealthCheckResult> | null = null;

async function checkIgnavHealth(forceRefresh = false): Promise<HealthCheckResult> {
  const now = Date.now();
  if (!forceRefresh && cachedHealth && now - cachedHealth.checkedAtMs < HEALTH_CACHE_TTL_MS) {
    return cachedHealth;
  }

  if (inFlightHealth) {
    return inFlightHealth;
  }

  inFlightHealth = (async () => {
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
      cachedHealth = result;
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
      cachedHealth = result;
      return result;
    } finally {
      inFlightHealth = null;
    }
  })();

  return inFlightHealth;
}

function isLiveApiConfigured(): boolean {
  return Boolean(process.env.IGNAV_API_KEY && process.env.IGNAV_API_KEY.trim().length > 0);
}

function purgeExpiredCache(): void {
  const now = Date.now();
  for (const [key, entry] of searchCache.entries()) {
    if (now - entry.cachedAt >= CACHE_TTL_MS) {
      searchCache.delete(key);
    }
  }
}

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

function buildNormalizedIgnavRequest(body: any) {
  const origin = String(body.origin || '').trim().toUpperCase().slice(0, 3);
  const destination = String(body.dest || '').trim().toUpperCase().slice(0, 3);
  const departure_date = String(body.depDate || '').trim().slice(0, 10);
  const return_date = body.retDate ? String(body.retDate).trim().slice(0, 10) : undefined;
  const isRoundTrip = Boolean(return_date && body.tripType !== 'one-way');

  // Proposal #4: Default ON to Full-Market Capture (omits airlines_include & max_stops upstream so 1 credit returns full market stats)
  const fullMarketCapture = body.fullMarketCapture !== false;

  // Enforce Ignav passenger limits: total seated <= 9, lap infants <= adults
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

  if (isRoundTrip && return_date) {
    payload.return_date = return_date;
  }

  // Only forward strict max_stops & airlines_include upstream when user opts OUT of Full-Market Capture
  if (!fullMarketCapture) {
    if (body.stopFilter === 'nonstop') {
      payload.max_stops = 0;
    } else if (body.stopFilter === '1stop') {
      payload.max_stops = 1;
    }

    if (Array.isArray(body.airlines) && body.airlines.length > 0) {
      const cleanedAirlines = Array.from(
        new Set(
          body.airlines
            .map((code: any) => String(code || '').trim().toUpperCase())
            .filter((code: string) => /^[A-Z0-9]{2}$/.test(code))
        )
      ).sort();
      if (cleanedAirlines.length > 0) {
        payload.airlines_include = cleanedAirlines;
      }
    }
  }

  // Excluded airlines (optional Ignav filter — always safe to honor unless fullMarketCapture wants raw market)
  if (!fullMarketCapture && Array.isArray(body.excludedAirlines) && body.excludedAirlines.length > 0) {
    const cleanedExcluded = Array.from(
      new Set(
        body.excludedAirlines
          .map((code: any) => String(code || '').trim().toUpperCase())
          .filter((code: string) => /^[A-Z0-9]{2}$/.test(code))
      )
    ).sort();
    if (cleanedExcluded.length > 0) {
      payload.airlines_exclude = cleanedExcluded;
    }
  }

  if (body.excludeBasicEconomy === true) {
    payload.carry_on_bags = Math.min(9, seatedTravelers);
  }

  const parsedCheckedBags = Math.min(
    Math.min(9, seatedTravelers),
    Math.max(0, parseInt(String(body.checkedBags || 0), 10) || 0)
  );
  if (parsedCheckedBags > 0) {
    payload.checked_bags = parsedCheckedBags;
  }

  const depRange = mapTimeOfDayToRange(body.timeOfDay);
  if (depRange) {
    payload.departure_time_range = depRange;
  }

  if (isRoundTrip) {
    const retRange = mapTimeOfDayToRange(body.returnTimeOfDay);
    if (retRange) {
      payload.return_time_range = retRange;
    }
  }

  const endpoint = isRoundTrip
    ? 'https://ignav.com/api/fares/round-trip'
    : 'https://ignav.com/api/fares/one-way';

  const mode: 'live' | 'fixture' = isLiveApiConfigured() ? 'live' : 'fixture';
  const cacheKey = JSON.stringify({ mode, isRoundTrip, payload });

  return {
    origin,
    destination,
    departure_date,
    return_date,
    isRoundTrip,
    fullMarketCapture,
    payload,
    endpoint,
    mode,
    cacheKey,
  };
}

function buildContextualizedFixture(normalized: ReturnType<typeof buildNormalizedIgnavRequest>) {
  const { origin, destination, departure_date, return_date, payload } = normalized;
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
          ignav_id: `ign_${origin.toLowerCase()}_${destination.toLowerCase()}_fixture`,
          cabin_class: payload.cabin_class,
          has_mixed_carriers: false,
          price: { amount: 248.0, currency: 'USD', status: 'verified' },
          outbound: {
            carrier: 'Delta Air Lines',
            duration_minutes: 330,
            segments: [
              {
                marketing_carrier_code: 'DL',
                flight_number: '412',
                operating_carrier_name: 'Delta Air Lines',
                departure_airport: origin,
                departure_time_local: `${departure_date}T08:15:00`,
                arrival_airport: destination,
                arrival_time_local: `${departure_date}T16:45:00`,
                duration_minutes: 330,
                aircraft: 'Boeing 767-400',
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
  const totalSeated =
    (payload.adults || 1) + (payload.children || 0) + (payload.infants_in_seat || 0);
  const scale = (cabinPriceScale[payload.cabin_class] || 1.0) * totalSeated;
  const carryOnBump = payload.carry_on_bags ? 1.08 : 1.0;
  const checkedBagFee = (payload.checked_bags || 0) * (return_date ? 70 : 35);

  let itineraries = (fixtureData.itineraries || []).map((itn: any) => {
    const baseAmt = Number(itn.price?.amount) || 260;
    const scaledAmt = Math.round(baseAmt * scale * carryOnBump + checkedBagFee);
    const outSegments = (itn.outbound?.segments || []).map((seg: any) => ({
      ...seg,
      departure_airport: origin,
      arrival_airport: destination,
      departure_time_local: `${departure_date}T${(seg.departure_time_local || '08:15:00').split('T')[1] || '08:15:00'}`,
      arrival_time_local: `${departure_date}T${(seg.arrival_time_local || '16:45:00').split('T')[1] || '16:45:00'}`,
    }));

    const mapped: any = {
      ...itn,
      cabin_class: payload.cabin_class,
      price: {
        ...itn.price,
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

  // Respect preferred / excluded airline filters in fixture mode when explicitly requested
  if (Array.isArray(payload.airlines_include) && payload.airlines_include.length > 0) {
    const matched = itineraries.filter((itn: any) =>
      payload.airlines_include.includes(
        String(itn.outbound?.segments?.[0]?.marketing_carrier_code || '').toUpperCase()
      )
    );
    if (matched.length > 0) {
      itineraries = matched;
    }
  }
  if (Array.isArray(payload.airlines_exclude) && payload.airlines_exclude.length > 0) {
    const filtered = itineraries.filter(
      (itn: any) =>
        !payload.airlines_exclude.includes(
          String(itn.outbound?.segments?.[0]?.marketing_carrier_code || '').toUpperCase()
        )
    );
    if (filtered.length > 0) {
      itineraries = filtered;
    }
  }

  return {
    ...fixtureData,
    origin,
    destination,
    departure_date,
    ...(return_date ? { return_date } : {}),
    observed_at: new Date().toISOString(),
    itineraries,
  };
}

// ----------------------------------------------------------------------------
// GET /api/ignav/status — Real 0-credit Ignav /api/health ping + mode + cache
// ----------------------------------------------------------------------------
app.get('/api/ignav/status', async (req: Request, res: Response) => {
  purgeExpiredCache();
  const configured = isLiveApiConfigured();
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

// ----------------------------------------------------------------------------
// POST /api/ignav/cache/check — Zero-credit pre-pull cooldown check for modal
// ----------------------------------------------------------------------------
app.post('/api/ignav/cache/check', (req: Request, res: Response) => {
  purgeExpiredCache();
  if (!req.body?.origin || !req.body?.dest || !req.body?.depDate) {
    return res.json({
      hit: false,
      mode: isLiveApiConfigured() ? 'live' : 'fixture',
    });
  }

  const normalized = buildNormalizedIgnavRequest(req.body);
  const existing = searchCache.get(normalized.cacheKey);
  if (existing) {
    const ageMs = Date.now() - existing.cachedAt;
    if (ageMs < CACHE_TTL_MS) {
      return res.json({
        hit: true,
        mode: existing.mode,
        cachedAt: existing.cachedAtIso,
        ageSeconds: Math.floor(ageMs / 1000),
        expiresInSeconds: Math.max(1, Math.ceil((CACHE_TTL_MS - ageMs) / 1000)),
      });
    }
    searchCache.delete(normalized.cacheKey);
  }

  return res.json({
    hit: false,
    mode: normalized.mode,
  });
});

// ----------------------------------------------------------------------------
// POST /api/ignav/search — Live Ignav POST + X-Api-Key + 15-Min Cache + Dedup
// ----------------------------------------------------------------------------
app.post('/api/ignav/search', async (req: Request, res: Response) => {
  const { origin, dest, depDate, forceRefresh } = req.body || {};

  if (!origin || !dest || !depDate) {
    return res.status(400).json({
      error: 'Missing required search parameters: origin, dest, and depDate are mandatory.',
    });
  }

  const normalized = buildNormalizedIgnavRequest(req.body);
  if (normalized.origin.length !== 3 || normalized.destination.length !== 3) {
    return res.status(400).json({
      error: 'Origin and destination must be valid 3-letter IATA airport codes.',
    });
  }

  purgeExpiredCache();

  // 1. Check 15-minute cooldown cache unless forceRefresh is explicitly requested
  if (!forceRefresh) {
    const cached = searchCache.get(normalized.cacheKey);
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
      const expiresInSeconds = Math.max(
        1,
        Math.ceil((CACHE_TTL_MS - (Date.now() - cached.cachedAt)) / 1000)
      );
      return res.json({
        mode: cached.mode,
        cached: true,
        cachedAt: cached.cachedAtIso,
        expiresInSeconds,
        data: cached.data,
      });
    }
  }

  // 2. In-flight request deduplication (prevents accidental double-click double-burn)
  const inflightKey = `${normalized.cacheKey}:${forceRefresh ? 'force' : 'std'}`;
  const existingInFlight = inFlightRequests.get(inflightKey);
  if (existingInFlight) {
    const sharedResult = await existingInFlight;
    return res.status(sharedResult.status).json(sharedResult.body);
  }

  const executionPromise: Promise<SearchExecutionResult> = (async () => {
    const apiKey = process.env.IGNAV_API_KEY?.trim();

    // LIVE IGNAV API PATH (POST + X-Api-Key + JSON body + 15s timeout)
    if (apiKey && apiKey.length > 0) {
      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

      try {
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
          console.error(`[Ignav API Error ${response.status}]:`, errorText);
          return {
            status: response.status,
            body: {
              error: `Ignav upstream error (${response.status})`,
              details: errorText,
              mode: 'live',
              cached: false,
            },
          };
        }

        const liveData = await response.json();
        const now = Date.now();
        const cachedAtIso = new Date(now).toISOString();
        searchCache.set(normalized.cacheKey, {
          mode: 'live',
          data: liveData,
          cachedAt: now,
          cachedAtIso,
        });

        return {
          status: 200,
          body: {
            mode: 'live',
            cached: false,
            cachedAt: cachedAtIso,
            expiresInSeconds: Math.floor(CACHE_TTL_MS / 1000),
            data: liveData,
          },
        };
      } catch (err: any) {
        clearTimeout(timeoutHandle);
        const isTimeout = err?.name === 'AbortError';
        console.error(isTimeout ? '[Ignav Timeout]:' : '[Ignav Network Failure]:', err);
        return {
          status: isTimeout ? 504 : 502,
          body: {
            error: isTimeout
              ? 'Ignav API timed out after 15 seconds (0 credits burned).'
              : 'Network failure communicating with Ignav API (0 credits burned).',
            message: err?.message,
            mode: 'live',
            cached: false,
          },
        };
      }
    }

    // FIXTURE MODE SANDBOX FALLBACK (0 Credits Burned)
    try {
      const contextualizedData = buildContextualizedFixture(normalized);
      const now = Date.now();
      const cachedAtIso = new Date(now).toISOString();
      searchCache.set(normalized.cacheKey, {
        mode: 'fixture',
        data: contextualizedData,
        cachedAt: now,
        cachedAtIso,
      });

      return {
        status: 200,
        body: {
          mode: 'fixture',
          cached: false,
          cachedAt: cachedAtIso,
          expiresInSeconds: Math.floor(CACHE_TTL_MS / 1000),
          data: contextualizedData,
          notice:
            'Operating in 0-credit Fixture Test Mode. Set IGNAV_API_KEY in environment secrets for live network calls.',
        },
      };
    } catch (err: any) {
      console.error('[Fixture Read Error]:', err);
      return {
        status: 500,
        body: { error: 'Failed to load local Ignav snapshot fixture' },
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
});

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
    console.log(
      `[FARETASMIC! Server] Running on http://0.0.0.0:${PORT} | Ignav Mode: ${
        isLiveApiConfigured() ? 'LIVE' : 'FIXTURE SANDBOX'
      }`
    );
  });
}

startServer();
