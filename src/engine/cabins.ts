import { CabinClass, Route } from '../types';
import { MarketObservation } from '../services/marketVault';
import { isSeedRoute } from './aeroflux';

export const CABIN_ORDER: CabinClass[] = ['economy', 'premium', 'business', 'first'];

export const CABIN_LABELS: Record<CabinClass, string> = {
  economy: 'Economy',
  premium: 'Premium Economy',
  business: 'Business',
  first: 'First',
};

export const CABIN_EMOJIS: Record<CabinClass, string> = {
  economy: '💺',
  premium: '🛋️',
  business: '🥂',
  first: '👑',
};

export function getUnavailableCabinTooltip(cabin: CabinClass): string {
  return `No TRAX for ${CABIN_LABELS[cabin]}!`;
}

export function formatCabinDisplay(cabin: CabinClass): string {
  return `${CABIN_EMOJIS[cabin]} ${CABIN_LABELS[cabin]}`;
}

export function getAvailableCabinsForRoute(
  route: Route | null | undefined,
  vaultObservations: MarketObservation[] = []
): CabinClass[] {
  if (!route) return ['economy'];
  if (isSeedRoute(route)) {
    return [...CABIN_ORDER];
  }

  const available = new Set<CabinClass>();

  // 1. Primary configured cabin on the POOH is always available
  if (route.cabin && CABIN_ORDER.includes(route.cabin)) {
    available.add(route.cabin);
  } else {
    available.add('economy');
  }

  // 2. Any verified live cabin anchors with positive fares
  if (route.cabinAnchors) {
    for (const cabin of CABIN_ORDER) {
      const anchor = route.cabinAnchors[cabin];
      if (typeof anchor === 'number' && Number.isFinite(anchor) && anchor > 0) {
        available.add(cabin);
      }
    }
  }

  // 3. Any manually verified spots tied to a cabin
  if (route.verifiedSpots) {
    for (const spot of route.verifiedSpots) {
      if (spot.cabin && CABIN_ORDER.includes(spot.cabin)) {
        available.add(spot.cabin);
      }
    }
  }

  // 4. Any vault observations belonging to this POOH
  for (const obs of vaultObservations) {
    const matchesPooh =
      (route.poohtraxId && obs.poohtraxId === route.poohtraxId) ||
      (route.agentRouteId && obs.agentRouteId === route.agentRouteId) ||
      obs.routeId === route.id;
    if (matchesPooh && obs.cabin && CABIN_ORDER.includes(obs.cabin)) {
      available.add(obs.cabin);
    }
  }

  return CABIN_ORDER.filter((c) => available.has(c));
}
