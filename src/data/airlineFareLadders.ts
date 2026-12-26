import { CabinClass, FareTier } from '../types';

export interface PrimaryCabinProfile {
  cabin: CabinClass;
  emoji: string;
  canonicalLabel: string;
  brandedName: string;
  offered: boolean;
  routeScope: string;
  includedBags: string;
  notes: string;
}

export interface FareLadderEntry {
  tier: FareTier;
  brandedName: string;
  aliases: string[];
  carryOnIncluded: boolean;
  carryOnLabel: string;
  checkedBags: string;
  seatSelection: string;
  changesAndRefund: string;
  note?: string;
}

export interface AirlineFareLadder {
  code: 'UA' | 'AC' | 'DL' | 'AA' | 'AS';
  name: string;
  shortName: string;
  alliance: string;
  homeCurrency: 'USD' | 'CAD';
  standard1stBagFee: string;
  standard2ndBagFee: string;
  quickNote: string;
  primaryCabins: PrimaryCabinProfile[];
  economyLadder: FareLadderEntry[];
}

export const AIRLINE_FARE_LADDERS: AirlineFareLadder[] = [
  {
    code: 'UA',
    name: 'United Airlines',
    shortName: 'United',
    alliance: 'Star Alliance',
    homeCurrency: 'USD',
    standard1stBagFee: '$40 USD ($35 prepay)',
    standard2ndBagFee: '$50 USD ($45 prepay)',
    quickNote:
      'North America Basic Economy excludes full-size overhead carry-on bags (personal item only). United Club Card waives up to 2 checked bags on UA-operated flights.',
    primaryCabins: [
      {
        cabin: 'economy',
        emoji: '💺',
        canonicalLabel: 'Economy',
        brandedName: 'United Economy',
        offered: true,
        routeScope: 'All routes',
        includedBags: '0 free (Basic/Std)',
        notes: 'Full sub-class ladder below; Economy Plus is an extra-legroom seat option.',
      },
      {
        cabin: 'premium',
        emoji: '🛋️',
        canonicalLabel: 'Premium Economy',
        brandedName: 'United Premium Plus',
        offered: true,
        routeScope: 'Long-haul & select transcon',
        includedBags: '2 free checked',
        notes: 'Dedicated wider recliner cabin, priority boarding, upgraded dining.',
      },
      {
        cabin: 'business',
        emoji: '🥂',
        canonicalLabel: 'Business',
        brandedName: 'United Polaris',
        offered: true,
        routeScope: 'Long-haul international',
        includedBags: '2 free checked (70 lb)',
        notes: 'Lie-flat pods, Polaris Lounge access, Saks Fifth Avenue bedding.',
      },
      {
        cabin: 'first',
        emoji: '👑',
        canonicalLabel: 'First',
        brandedName: 'United First',
        offered: true,
        routeScope: 'US / Canada / Short-haul',
        includedBags: '2 free checked (70 lb)',
        notes: 'Domestic/transborder recliner cabin (marketed as Business on some transcon/intl).',
      },
    ],
    economyLadder: [
      {
        tier: 'Basic',
        brandedName: 'Basic Economy',
        aliases: ['basic', 'basic economy', 'economy basic'],
        carryOnIncluded: false,
        carryOnLabel: 'Personal item only (NA)',
        checkedBags: '0 free ($40 1st)',
        seatSelection: 'Paid or auto-assigned',
        changesAndRefund: 'No free changes; fee to convert to credit',
        note: 'Transatlantic/Transpacific Basic Economy may include a carry-on.',
      },
      {
        tier: 'Standard',
        brandedName: 'Economy',
        aliases: ['standard', 'economy', 'main', 'regular economy'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '0 free ($40 1st)',
        seatSelection: 'Standard seat free',
        changesAndRefund: 'No change fee; future flight credit on cancel',
      },
      {
        tier: 'Extra',
        brandedName: 'Economy Plus (Bundle)',
        aliases: ['economy plus', 'extra', 'preferred', 'economy extra'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '0 free ($40 1st)',
        seatSelection: 'Extra-legroom seat included',
        changesAndRefund: 'No change fee; future flight credit on cancel',
        note: 'Often sold as a seat add-on or bundled option on top of Standard Economy.',
      },
      {
        tier: 'Refundable',
        brandedName: 'Economy (Fully Refundable)',
        aliases: ['refundable', 'fully refundable', 'economy refundable', 'economy (fully refundable)', 'flexible'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '0 free ($40 1st)',
        seatSelection: 'Standard seat free',
        changesAndRefund: 'Free changes & full cash refund to original payment',
      },
    ],
  },
  {
    code: 'AC',
    name: 'Air Canada',
    shortName: 'Air Canada',
    alliance: 'Star Alliance',
    homeCurrency: 'CAD',
    standard1stBagFee: 'CA$35–$49.50 (incl. tax)',
    standard2ndBagFee: 'CA$50–$65',
    quickNote:
      'AC Flex is non-refundable (maps to Extra), whereas Comfort and Latitude are refundable (map to Refundable). NA Basic excludes overhead carry-on (effective Jan 2025).',
    primaryCabins: [
      {
        cabin: 'economy',
        emoji: '💺',
        canonicalLabel: 'Economy',
        brandedName: 'Economy Class',
        offered: true,
        routeScope: 'All routes',
        includedBags: '0–2 free (by tier)',
        notes: '5-rung branded ladder: Basic → Standard → Flex → Comfort → Latitude.',
      },
      {
        cabin: 'premium',
        emoji: '🛋️',
        canonicalLabel: 'Premium Economy',
        brandedName: 'Premium Economy',
        offered: true,
        routeScope: 'Widebody & select transcon',
        includedBags: '2 free checked',
        notes: 'Lowest & Flexible sub-tiers; wider seats, priority check-in/boarding.',
      },
      {
        cabin: 'business',
        emoji: '🥂',
        canonicalLabel: 'Business',
        brandedName: 'Signature / Business Class',
        offered: true,
        routeScope: 'All mainline & Rouge (Premium Rouge)',
        includedBags: '2 free checked (70 lb)',
        notes: 'Lie-flat Signature Class on widebodies; recliner Business Class on narrowbodies.',
      },
      {
        cabin: 'first',
        emoji: '👑',
        canonicalLabel: 'First',
        brandedName: 'Not Offered',
        offered: false,
        routeScope: 'N/A',
        includedBags: '—',
        notes: 'Air Canada caps its cabin ladder at Signature / Business Class (no First cabin).',
      },
    ],
    economyLadder: [
      {
        tier: 'Basic',
        brandedName: 'Economy Basic',
        aliases: ['basic', 'economy basic', 'basic economy'],
        carryOnIncluded: false,
        carryOnLabel: 'Personal item only (NA/Sun)',
        checkedBags: '0 free (~CA$35–$49.50)',
        seatSelection: 'Paid only',
        changesAndRefund: 'No changes, no cancellations, no refunds',
      },
      {
        tier: 'Standard',
        brandedName: 'Economy Standard',
        aliases: ['standard', 'economy standard', 'economy'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '0 free (~CA$35–$49.50)',
        seatSelection: 'Paid',
        changesAndRefund: 'Changes & cancel-to-credit for a fee',
      },
      {
        tier: 'Extra',
        brandedName: 'Economy Flex',
        aliases: ['flex', 'economy flex', 'extra'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '1 free checked',
        seatSelection: 'Standard seat free',
        changesAndRefund: 'Reduced change fee; non-refundable (credit only)',
        note: 'Non-refundable—mapped to Extra so it stays distinct from refundable Comfort/Latitude.',
      },
      {
        tier: 'Refundable',
        brandedName: 'Economy Comfort',
        aliases: ['comfort', 'economy comfort'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '1 free checked',
        seatSelection: 'Preferred & standard seats free',
        changesAndRefund: 'Free changes; fully refundable to original payment',
      },
      {
        tier: 'Refundable',
        brandedName: 'Economy Latitude',
        aliases: ['latitude', 'economy latitude', 'refundable'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '2 free checked',
        seatSelection: 'Preferred & standard seats free',
        changesAndRefund: 'Free same-day standby/changes; fully refundable',
        note: 'Top Economy fare—bundled 2 free bags mean $0 extra bag cost in FARETASMIC!.',
      },
    ],
  },
  {
    code: 'DL',
    name: 'Delta Air Lines',
    shortName: 'Delta',
    alliance: 'SkyTeam',
    homeCurrency: 'USD',
    standard1stBagFee: '$35 USD',
    standard2ndBagFee: '$45 USD',
    quickNote:
      'Delta Main Basic STILL includes a full-size overhead carry-on bag. Delta refreshed its fare names in 2025 to Basic / Classic / Extra across cabins.',
    primaryCabins: [
      {
        cabin: 'economy',
        emoji: '💺',
        canonicalLabel: 'Economy',
        brandedName: 'Delta Main',
        offered: true,
        routeScope: 'All routes',
        includedBags: '0 free (Basic/Classic)',
        notes: 'Includes overhead carry-on even on Main Basic; Comfort sits above Main.',
      },
      {
        cabin: 'premium',
        emoji: '🛋️',
        canonicalLabel: 'Premium Economy',
        brandedName: 'Delta Premium Select',
        offered: true,
        routeScope: 'Long-haul & select transcon',
        includedBags: '2 free checked',
        notes: 'Dedicated recliner cabin (distinct from extra-legroom Delta Comfort).',
      },
      {
        cabin: 'business',
        emoji: '🥂',
        canonicalLabel: 'Business',
        brandedName: 'Delta One',
        offered: true,
        routeScope: 'Long-haul & flagship transcon',
        includedBags: '2 free checked (70 lb)',
        notes: 'Lie-flat suites, Delta One Lounge & Sky Club access.',
      },
      {
        cabin: 'first',
        emoji: '👑',
        canonicalLabel: 'First',
        brandedName: 'Delta First',
        offered: true,
        routeScope: 'US / Canada / Short-haul',
        includedBags: '2 free checked (70 lb)',
        notes: 'Domestic & transborder narrowbody front cabin.',
      },
    ],
    economyLadder: [
      {
        tier: 'Basic',
        brandedName: 'Main Basic (Basic Economy)',
        aliases: ['basic', 'basic economy', 'main basic', 'delta main basic'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item ✓',
        checkedBags: '0 free ($35 1st)',
        seatSelection: 'Assigned after check-in',
        changesAndRefund: 'Cancellation fee deducted for partial eCredit',
        note: 'Unlike UA/AC, Delta Basic still includes an overhead carry-on bag.',
      },
      {
        tier: 'Standard',
        brandedName: 'Main Classic (Main Cabin)',
        aliases: ['standard', 'main cabin', 'main classic', 'delta main classic', 'economy'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '0 free ($35 1st)',
        seatSelection: 'Standard seat free',
        changesAndRefund: 'No change fee; full eCredit on cancel',
      },
      {
        tier: 'Extra',
        brandedName: 'Delta Comfort (Comfort+)',
        aliases: ['comfort', 'comfort+', 'comfort plus', 'delta comfort', 'extra'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '0 free ($35 1st)',
        seatSelection: 'Extra-legroom seat + dedicated bin',
        changesAndRefund: 'Free changes; eCredit (or refundable if Comfort Extra)',
      },
      {
        tier: 'Refundable',
        brandedName: 'Main Extra (Refundable)',
        aliases: ['main extra', 'delta main extra', 'refundable', 'main cabin refundable', 'fully refundable'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '0 free ($35 1st)',
        seatSelection: 'Standard seat free + Zone 5 boarding',
        changesAndRefund: 'Free changes & full cash refund to original payment',
      },
    ],
  },
  {
    code: 'AA',
    name: 'American Airlines',
    shortName: 'American',
    alliance: 'oneworld',
    homeCurrency: 'USD',
    standard1stBagFee: '$40 USD ($35 online)',
    standard2ndBagFee: '$45 USD',
    quickNote:
      'AA Basic Economy still includes a full-size overhead carry-on bag. Main Plus bundles Main Cabin Extra legroom + 1 free checked bag.',
    primaryCabins: [
      {
        cabin: 'economy',
        emoji: '💺',
        canonicalLabel: 'Economy',
        brandedName: 'Main Cabin',
        offered: true,
        routeScope: 'All routes',
        includedBags: '0 free (1 free on Main Plus)',
        notes: 'Carry-on included on all tiers including Basic Economy.',
      },
      {
        cabin: 'premium',
        emoji: '🛋️',
        canonicalLabel: 'Premium Economy',
        brandedName: 'Premium Economy',
        offered: true,
        routeScope: 'Long-haul widebody',
        includedBags: '2 free checked',
        notes: 'Wider leather seats, priority boarding, enhanced meal service.',
      },
      {
        cabin: 'business',
        emoji: '🥂',
        canonicalLabel: 'Business',
        brandedName: 'Flagship Business',
        offered: true,
        routeScope: 'Long-haul & flagship transcon',
        includedBags: '2 free checked (70 lb)',
        notes: 'Lie-flat seats & Flagship Lounge access (Domestic First on narrowbodies).',
      },
      {
        cabin: 'first',
        emoji: '👑',
        canonicalLabel: 'First',
        brandedName: 'Domestic / Flagship First',
        offered: true,
        routeScope: 'Domestic & select 777-300ER / A321T',
        includedBags: '2–3 free checked (70 lb)',
        notes: 'Domestic First on narrowbodies; Flagship First phasing out on widebodies.',
      },
    ],
    economyLadder: [
      {
        tier: 'Basic',
        brandedName: 'Basic Economy',
        aliases: ['basic', 'basic economy'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item ✓',
        checkedBags: '0 free ($35–$40 1st)',
        seatSelection: 'Paid or auto-assigned',
        changesAndRefund: 'No changes; AAdvantage members can cancel domestic for $99 fee credit',
        note: 'Includes a standard overhead carry-on bag.',
      },
      {
        tier: 'Standard',
        brandedName: 'Main Cabin',
        aliases: ['standard', 'main cabin', 'main', 'economy'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '0 free ($35–$40 1st)',
        seatSelection: 'Standard seat free',
        changesAndRefund: 'No change fee; travel credit on cancel',
      },
      {
        tier: 'Extra',
        brandedName: 'Main Plus / Main Cabin Extra',
        aliases: ['main plus', 'main cabin extra', 'extra'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '1 free checked (Main Plus)',
        seatSelection: 'Extra-legroom seat + Group 5 boarding',
        changesAndRefund: 'No change fee; travel credit on cancel',
      },
      {
        tier: 'Refundable',
        brandedName: 'Main Select / Refundable Main',
        aliases: ['main select', 'refundable', 'refundable main', 'main cabin refundable', 'fully refundable'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '0 free ($35–$40 1st)',
        seatSelection: 'Preferred / MCE (on Main Select)',
        changesAndRefund: 'Free same-day change & full cash refund to original payment',
      },
    ],
  },
  {
    code: 'AS',
    name: 'Alaska Airlines',
    shortName: 'Alaska',
    alliance: 'oneworld',
    homeCurrency: 'USD',
    standard1stBagFee: '$35 USD',
    standard2ndBagFee: '$45 USD',
    quickNote:
      'Alaska Saver (Basic) includes an overhead carry-on bag. Mainline narrowbody fleet runs Main → Premium Class → First Class (no separate Business cabin).',
    primaryCabins: [
      {
        cabin: 'economy',
        emoji: '💺',
        canonicalLabel: 'Economy',
        brandedName: 'Main Cabin',
        offered: true,
        routeScope: 'All routes',
        includedBags: '0 free ($35 1st)',
        notes: 'Saver, Main, Premium Class, and Refundable Main all sit within Economy/Main.',
      },
      {
        cabin: 'premium',
        emoji: '🛋️',
        canonicalLabel: 'Premium Economy',
        brandedName: 'Premium Class (Extra Legroom)',
        offered: true,
        routeScope: 'All mainline & regional jets',
        includedBags: '0 free ($35 1st)',
        notes: 'Extra-legroom section of Main Cabin with complimentary beer/wine/cocktails.',
      },
      {
        cabin: 'business',
        emoji: '🥂',
        canonicalLabel: 'Business',
        brandedName: 'Not Offered (Mainline AS)',
        offered: false,
        routeScope: 'N/A (Hawaiian widebodies separate)',
        includedBags: '—',
        notes: 'Alaska narrowbodies go directly from Main/Premium Class to First Class.',
      },
      {
        cabin: 'first',
        emoji: '👑',
        canonicalLabel: 'First',
        brandedName: 'First Class',
        offered: true,
        routeScope: 'All mainline & E175 routes',
        includedBags: '2 free checked',
        notes: 'Spacious domestic/transborder recliners, hot meals, lounge access on 2,000+ mi flights.',
      },
    ],
    economyLadder: [
      {
        tier: 'Basic',
        brandedName: 'Saver',
        aliases: ['saver', 'basic', 'basic economy', 'economy saver'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item ✓',
        checkedBags: '0 free ($35 1st)',
        seatSelection: 'Limited rear seats or auto-assigned',
        changesAndRefund: 'No changes; 50% credit if canceled 14+ days prior',
        note: 'Includes a full-size overhead carry-on bag.',
      },
      {
        tier: 'Standard',
        brandedName: 'Main',
        aliases: ['main', 'standard', 'main cabin', 'economy'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '0 free ($35 1st)',
        seatSelection: 'Standard seat free',
        changesAndRefund: 'No change fee; full wallet credit on cancel',
      },
      {
        tier: 'Extra',
        brandedName: 'Premium Class',
        aliases: ['premium class', 'premium', 'extra'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '0 free ($35 1st)',
        seatSelection: 'Extra-legroom seat + early boarding + drinks',
        changesAndRefund: 'No change fee; full wallet credit on cancel',
      },
      {
        tier: 'Refundable',
        brandedName: 'Refundable Main',
        aliases: ['refundable', 'refundable main', 'main refundable', 'fully refundable'],
        carryOnIncluded: true,
        carryOnLabel: 'Carry-on + personal item',
        checkedBags: '0 free ($35 1st)',
        seatSelection: 'Standard seat free',
        changesAndRefund: 'Free changes & full cash refund to original payment',
      },
    ],
  },
];

const LADDER_BY_CODE = new Map<string, AirlineFareLadder>(
  AIRLINE_FARE_LADDERS.map((a) => [a.code, a])
);

export function getAirlineFareLadder(carrierCode?: string): AirlineFareLadder | null {
  if (!carrierCode) return null;
  const norm = carrierCode.trim().toUpperCase().slice(0, 2);
  return LADDER_BY_CODE.get(norm) ?? null;
}

export function lookupFareLadderEntry(
  carrierCode?: string,
  fareClass?: string,
  fareTier?: FareTier
): { airline: AirlineFareLadder; entry: FareLadderEntry } | null {
  const airline = getAirlineFareLadder(carrierCode);
  if (!airline) return null;

  const fc = String(fareClass || '').trim().toLowerCase();
  if (fc) {
    // 1. Exact alias or branded name match
    const exact = airline.economyLadder.find(
      (e) =>
        e.brandedName.toLowerCase() === fc ||
        e.aliases.some((alias) => alias === fc)
    );
    if (exact) return { airline, entry: exact };

    // 2. Substring match on branded name / aliases
    const partial = airline.economyLadder.find(
      (e) =>
        fc.includes(e.brandedName.toLowerCase()) ||
        e.brandedName.toLowerCase().includes(fc) ||
        e.aliases.some((alias) => alias.length >= 4 && fc.includes(alias))
    );
    if (partial) return { airline, entry: partial };
  }

  // 3. Fallback to canonical FareTier match
  if (fareTier) {
    const byTier = airline.economyLadder.find((e) => e.tier === fareTier);
    if (byTier) return { airline, entry: byTier };
  }

  return null;
}

export function formatFareLadderTooltip(
  carrierCode?: string,
  fareClass?: string,
  fareTier?: FareTier
): string {
  const match = lookupFareLadderEntry(carrierCode, fareClass, fareTier);
  if (match) {
    const { airline, entry } = match;
    const lines = [
      `${airline.name} (${airline.code}) • ${entry.brandedName} [${entry.tier}]`,
      `Carry-on: ${entry.carryOnLabel}`,
      `Checked Bags: ${entry.checkedBags}`,
      `Seats: ${entry.seatSelection}`,
      `Changes/Refund: ${entry.changesAndRefund}`,
    ];
    if (entry.note) lines.push(`Note: ${entry.note}`);
    return lines.join('\n');
  }

  const label = fareClass || fareTier || 'Fare Class';
  const tierSuffix = fareTier && fareClass && fareClass.toLowerCase() !== fareTier.toLowerCase()
    ? ` [${fareTier}]`
    : '';
  return `${carrierCode ? `${carrierCode.toUpperCase()} • ` : ''}${label}${tierSuffix} — Open 🏷️ Fare Ladders in the header to compare airline rules.`;
}
