import React, { useState, useEffect, useMemo } from 'react';
import { CabinClass, Route } from '../types';
import { formatRouteForGAgentCopy } from '../engine/gAgentSync';
import { isSeedRoute } from '../engine/aeroflux';
import { formatCabinDisplay } from '../engine/cabins';
import { useOutsideClick } from '../hooks/useOutsideClick';

interface ItineraryDetailsProps {
  route: Route;
  activeCabin?: CabinClass;
  availableCabins?: CabinClass[];
  displayHorizon?: number;
  windowIsoDates?: string[];
  onCabinChange?: (cabin: CabinClass) => void;
  onUpdatePlannedDates?: (
    plannedDepDate: string | undefined,
    plannedRetDate: string | undefined
  ) => void;
  onOpenFlightHistory?: () => void;
  flightHistoryCount?: number;
  onTriggerLivePull?: () => void;
  onOpenManualTrueUp?: () => void;
  onOpenFlightSpecs?: () => void;
  onRenameRoute?: (routeId: string, newTag: string) => void;
  onCopySuccess?: (msg: string) => void;
}

const WEEKDAY_HEADERS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function parseLocalIso(iso: string): Date {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortMonthDay(iso: string): string {
  return parseLocalIso(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function getDaysUntil(iso: string): number {
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const target = parseLocalIso(iso);
  return Math.round((target.getTime() - todayMidnight.getTime()) / 86_400_000);
}

function getTripLengthDays(depIso: string, retIso: string): number {
  const dep = parseLocalIso(depIso);
  const ret = parseLocalIso(retIso);
  return Math.round((ret.getTime() - dep.getTime()) / 86_400_000);
}

export const ItineraryDetails: React.FC<ItineraryDetailsProps> = ({
  route,
  activeCabin,
  availableCabins,
  displayHorizon,
  windowIsoDates,
  onCabinChange,
  onUpdatePlannedDates,
  onOpenFlightHistory,
  flightHistoryCount = 0,
  onTriggerLivePull,
  onOpenManualTrueUp,
  onOpenFlightSpecs,
  onRenameRoute,
  onCopySuccess,
}) => {
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftTag, setDraftTag] = useState(route.tag);
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const [openCalendarKind, setOpenCalendarKind] = useState<'dep' | 'ret' | null>(null);
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; month: number }>(() => {
    const base = parseLocalIso(route.plannedDepDate || route.depDate || toIsoDate(new Date()));
    return { year: base.getFullYear(), month: base.getMonth() };
  });

  const actionsMenuRef = useOutsideClick<HTMLDivElement>(isActionsMenuOpen, () =>
    setIsActionsMenuOpen(false)
  );
  const calendarPopoverRef = useOutsideClick<HTMLDivElement>(openCalendarKind !== null, () =>
    setOpenCalendarKind(null)
  );

  useEffect(() => {
    setDraftTag(route.tag);
    setIsRenaming(false);
    setIsActionsMenuOpen(false);
    setOpenCalendarKind(null);
  }, [route.id, route.tag]);

  useEffect(() => {
    if (!isActionsMenuOpen && openCalendarKind === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsActionsMenuOpen(false);
        setOpenCalendarKind(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActionsMenuOpen, openCalendarKind]);

  const commitRename = () => {
    const cleaned = draftTag.trim();
    if (cleaned && cleaned !== route.tag && onRenameRoute) {
      onRenameRoute(route.id, cleaned);
    }
    setIsRenaming(false);
  };

  const handleCopyForGAgent = async () => {
    const spec = formatRouteForGAgentCopy(route);
    try {
      await navigator.clipboard.writeText(spec);
      onCopySuccess?.(`📋 Copied G-Agent spec for "${route.tag}"!`);
    } catch {
      onCopySuccess?.('📋 Clipboard blocked — copy spec inside G-Agent Sync modal.');
    }
  };

  const d1 = route.depDate
    ? parseLocalIso(route.depDate).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      })
    : 'TBD';

  const d2 = route.retDate
    ? parseLocalIso(route.retDate).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      })
    : 'TBD';

  const isOneWay = route.tripType === 'one-way';
  const isOpenJaw =
    route.tripType === 'open-jaw' || (route.returnOrigin && route.returnOrigin !== route.dest);
  const isAgentSynced = route.trackingSource === 'agent';

  const datesSummary = route.travelWindow
    ? route.travelWindow
    : isOneWay
      ? d1
      : `${d1} – ${d2}`;
  const routeSummary = isOneWay
    ? `${route.origin} ➔ ${route.dest}`
    : isOpenJaw
      ? `${route.origin} ➔ ${route.dest} (🔀)`
      : `${route.origin} ⇄ ${route.dest}`;

  const trackedCabins: CabinClass[] =
    availableCabins && availableCabins.length > 0
      ? availableCabins
      : [route.cabin || 'economy'];

  const hasPopoverActions = Boolean(onOpenFlightHistory || onOpenManualTrueUp);

  // Compute Sweep Window ISO date set (prefers live Hunny windowDateMatrix dates, falls back to depDate + horizon)
  const sweepWindowIsoList = useMemo(() => {
    if (Array.isArray(windowIsoDates) && windowIsoDates.length > 0) {
      return [...windowIsoDates].sort();
    }
    if (!route.depDate) return [];
    const list: string[] = [];
    const start = parseLocalIso(route.depDate);
    const span = Math.max(1, Math.min(31, displayHorizon ?? route.horizon ?? 14));
    for (let i = 0; i < span; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      list.push(toIsoDate(d));
    }
    return list;
  }, [windowIsoDates, route.depDate, displayHorizon, route.horizon]);

  const sweepWindowIsoSet = useMemo(() => new Set(sweepWindowIsoList), [sweepWindowIsoList]);
  const minWindowIso = sweepWindowIsoList[0] || route.depDate || null;

  const openCalendarFor = (kind: 'dep' | 'ret') => {
    if (openCalendarKind === kind) {
      setOpenCalendarKind(null);
      return;
    }
    const seedIso =
      kind === 'dep'
        ? route.plannedDepDate || minWindowIso || toIsoDate(new Date())
        : route.plannedRetDate ||
          route.plannedDepDate ||
          route.retDate ||
          minWindowIso ||
          toIsoDate(new Date());
    const seed = parseLocalIso(seedIso);
    setCalendarMonth({ year: seed.getFullYear(), month: seed.getMonth() });
    setOpenCalendarKind(kind);
  };

  const shiftCalendarMonth = (delta: number) => {
    setCalendarMonth((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1, 12, 0, 0);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const handlePickCalendarDate = (iso: string) => {
    if (!onUpdatePlannedDates || !openCalendarKind) return;
    if (openCalendarKind === 'dep') {
      const nextRet =
        route.plannedRetDate && route.plannedRetDate <= iso ? undefined : route.plannedRetDate;
      onUpdatePlannedDates(iso, nextRet);
    } else {
      onUpdatePlannedDates(route.plannedDepDate, iso);
    }
    setOpenCalendarKind(null);
  };

  const handleClearCalendarDate = () => {
    if (!onUpdatePlannedDates || !openCalendarKind) return;
    if (openCalendarKind === 'dep') {
      onUpdatePlannedDates(undefined, route.plannedRetDate);
    } else {
      onUpdatePlannedDates(route.plannedDepDate, undefined);
    }
    setOpenCalendarKind(null);
  };

  const calendarCells = useMemo(() => {
    const { year, month } = calendarMonth;
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ iso: string; day: number } | null> = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      cells.push({ iso, day });
    }
    return cells;
  }, [calendarMonth]);

  const calendarMonthLabel = new Date(
    calendarMonth.year,
    calendarMonth.month,
    1,
    12,
    0,
    0
  ).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const todayIso = toIsoDate(new Date());

  // Departure countdown badge text + urgency state (only shown when plannedDepDate is set)
  const depCountdown = useMemo(() => {
    if (!route.plannedDepDate) return null;
    const days = getDaysUntil(route.plannedDepDate);
    if (days < 0) return { label: 'Past', state: 'is-past' };
    if (days === 0) return { label: 'Today!', state: 'is-today' };
    if (days <= 14) return { label: `⚡ ${days}d`, state: 'is-soon' };
    return { label: `⏳ ${days}d`, state: 'is-calm' };
  }, [route.plannedDepDate]);

  const tripDurationDays =
    route.plannedDepDate && route.plannedRetDate
      ? getTripLengthDays(route.plannedDepDate, route.plannedRetDate)
      : null;

  return (
    <div className="panel details-panel-passport" id="panel-poohtrax-trax">
      <div className="passport-header-row">
        <div
          className="panel-title"
          style={{
            marginBottom: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            gap: '8px',
          }}
        >
          <span>🧚</span>
          <span>PeterPlanifest</span>
          <span style={{ display: 'inline-block', transform: 'scaleX(-1)' }}>🧚</span>
        </div>

        {hasPopoverActions && (
          <div className="passport-menu-wrapper" ref={actionsMenuRef}>
            <button
              type="button"
              className="secondary-btn passport-menu-trigger"
              id="ui-btn-passport-actions"
              aria-haspopup="menu"
              aria-expanded={isActionsMenuOpen}
              onClick={() => setIsActionsMenuOpen((prev) => !prev)}
              title="DuckPOOHnomics & Manual TRAX"
            >
              ⋯
            </button>

            {isActionsMenuOpen && (
              <div className="passport-menu-popover" role="menu">
                {onOpenFlightHistory && (
                  <button
                    type="button"
                    role="menuitem"
                    className="passport-menu-item"
                    id="ui-btn-flight-history"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      onOpenFlightHistory();
                    }}
                  >
                    <div>
                      <div className="passport-menu-item-title">
                        <span>🦆</span>
                        <span>DuckPOOHnomics</span>
                      </div>
                      <div className="passport-menu-item-sub">TRAX History & McDUCKALYTICS</div>
                    </div>
                    {flightHistoryCount > 0 && (
                      <span className="passport-log-count-badge">{flightHistoryCount}</span>
                    )}
                  </button>
                )}

                {onOpenManualTrueUp && (
                  <button
                    type="button"
                    role="menuitem"
                    className="passport-menu-item"
                    id="ui-btn-manual-spot"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      onOpenManualTrueUp();
                    }}
                  >
                    <div>
                      <div className="passport-menu-item-title">
                        <span>✍️</span>
                        <span>MANUAL TRAX</span>
                      </div>
                      <div className="passport-menu-item-sub">Log a TRAX manually!</div>
                    </div>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Flight Passport Strip: 3-Row Badge Stack (Identity • Specs • Timing/Target Dates) */}
      <div className="flight-passport-strip">
        <div className="passport-badge-cluster">
          {/* Row 1: POOH-ID / Source Pill (Clickable Trigger with ↗ cue) -> Flight Name -> Edit Pencil -> Tracking Mode */}
          <div className="passport-badge-row passport-badge-row-primary">
            {isSeedRoute(route) ? (
              <button
                type="button"
                className="passport-pooh-id-btn is-dev"
                onClick={onOpenFlightSpecs}
                title="Click to inspect POOH-DEV QA Sandbox dossier (Fauxrecast enabled, never archived)"
              >
                <span>🐻 POOH-DEV</span>
                <span className="passport-pooh-arrow" aria-hidden="true">↗</span>
              </button>
            ) : isAgentSynced ? (
              <button
                type="button"
                className="passport-pooh-id-btn is-live"
                onClick={onOpenFlightSpecs}
                title={`Click to inspect ${route.poohtraxId || 'G-Agent POOH'} flight dossier`}
              >
                <span>{route.poohtraxId ? `🐻 ${route.poohtraxId}` : '🐻 G-Agent'}</span>
                <span className="passport-pooh-arrow" aria-hidden="true">↗</span>
              </button>
            ) : (
              <button
                type="button"
                className="passport-pooh-id-btn is-pending"
                onClick={onOpenFlightSpecs || handleCopyForGAgent}
                title="Click to inspect flight dossier & copy G-Agent spec"
              >
                <span>📋 Pending G-Agent</span>
                <span className="passport-pooh-arrow" aria-hidden="true">↗</span>
              </button>
            )}

            {isRenaming ? (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <input
                  type="text"
                  value={draftTag}
                  maxLength={120}
                  autoFocus
                  onChange={(e) => setDraftTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') {
                      setDraftTag(route.tag);
                      setIsRenaming(false);
                    }
                  }}
                  style={{
                    background: 'var(--bg-input)',
                    border: '1px solid var(--accent)',
                    color: 'var(--text-main)',
                    borderRadius: '6px',
                    padding: '2px 8px',
                    fontSize: '12px',
                    fontWeight: 700,
                    width: '185px',
                    outline: 'none',
                  }}
                />
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={commitRename}
                  style={{ padding: '2px 6px', fontSize: '10px' }}
                >
                  ✓
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    setDraftTag(route.tag);
                    setIsRenaming(false);
                  }}
                  style={{ padding: '2px 6px', fontSize: '10px' }}
                >
                  ✕
                </button>
              </div>
            ) : (
              <div
                className="passport-tag-badge"
                title={route.tag}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              >
                <span>
                  🏷️ <strong>{route.tag}</strong>
                </span>
                {onRenameRoute && (
                  <button
                    type="button"
                    onClick={() => setIsRenaming(true)}
                    title="Rename this Pooh flight"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '0 2px',
                      fontSize: '11px',
                      opacity: 0.75,
                      color: 'var(--text-muted)',
                    }}
                  >
                    ✏️
                  </button>
                )}
              </div>
            )}

            {isAgentSynced && !isSeedRoute(route) && route.trackingMode && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  fontSize: '13px',
                  fontWeight: 800,
                  lineHeight: 1.2,
                  padding: '3px 8px',
                  borderRadius: '7px',
                  background:
                    route.trackingMode === 'Lightning Lane'
                      ? 'rgba(245, 158, 11, 0.16)'
                      : 'rgba(56, 189, 248, 0.16)',
                  color:
                    route.trackingMode === 'Lightning Lane' ? 'var(--warning)' : 'var(--accent)',
                  border:
                    route.trackingMode === 'Lightning Lane'
                      ? '1px solid rgba(245, 158, 11, 0.4)'
                      : '1px solid rgba(56, 189, 248, 0.4)',
                  whiteSpace: 'nowrap',
                }}
                title={
                  route.trackingMode === 'Lightning Lane'
                    ? 'Lightning Lane: G-Agent pins and tracks 1–2 specific target flights'
                    : 'Park Hopper: G-Agent browses and ranks the Top 5 best flights'
                }
              >
                {route.trackingMode === 'Lightning Lane' ? '⚡ Lightning Lane' : '🎟️ Park Hopper'}
              </span>
            )}
          </div>

          {/* Row 2: Route -> Clickable Tracked Cabin(s) -> PAX */}
          <div className="passport-badge-row passport-badge-row-secondary">
            <span className="passport-meta-pill passport-route-badge">
              ✈️ <strong>{routeSummary}</strong>
            </span>
            {trackedCabins.map((cabin) => {
              const isCurrent = activeCabin === cabin;
              const isInteractive = Boolean(onCabinChange);
              return isInteractive ? (
                <button
                  key={cabin}
                  type="button"
                  className={`passport-meta-pill passport-cabin-badge passport-cabin-btn${
                    isCurrent ? ' is-active' : ''
                  }`}
                  onClick={() => onCabinChange?.(cabin)}
                  aria-pressed={isCurrent}
                  title={
                    isCurrent
                      ? `Active cabin: ${formatCabinDisplay(cabin)}`
                      : `Switch Zurgulate & Tikimetry to ${formatCabinDisplay(cabin)}`
                  }
                >
                  {formatCabinDisplay(cabin)}
                </button>
              ) : (
                <span
                  key={cabin}
                  className="passport-meta-pill passport-cabin-badge"
                  title={`Tracked cabin: ${formatCabinDisplay(cabin)}`}
                >
                  {formatCabinDisplay(cabin)}
                </span>
              );
            })}
            <span className="passport-meta-pill passport-pax-badge">
              👤 {route.pax} PAX
            </span>
          </div>

          {/* Row 3: Sweep Window -> Target Departure (🛫) -> Target Return (🛬, round-trip/open-jaw only) */}
          <div
            className="passport-badge-row passport-badge-row-timing"
            ref={calendarPopoverRef}
          >
            <span
              className="passport-meta-pill passport-dates-badge"
              title="Monitored Sweep Window"
            >
              📅 {datesSummary}
            </span>

            {onUpdatePlannedDates && (
              <button
                type="button"
                id="btn-planifest-dep-date"
                className={`passport-meta-pill passport-date-target-btn${
                  route.plannedDepDate ? ' is-set' : ' is-unset'
                }${openCalendarKind === 'dep' ? ' is-open' : ''}`}
                onClick={() => openCalendarFor('dep')}
                aria-expanded={openCalendarKind === 'dep'}
                title={
                  route.plannedDepDate
                    ? `Target Departure: ${formatShortMonthDay(route.plannedDepDate)} — click to change or clear`
                    : 'Click to set your Target Departure date'
                }
              >
                <span>
                  🛫 {route.plannedDepDate ? formatShortMonthDay(route.plannedDepDate) : '+ Dep Date'}
                </span>
                {depCountdown && (
                  <span className={`passport-countdown-chip ${depCountdown.state}`}>
                    {depCountdown.label}
                  </span>
                )}
              </button>
            )}

            {onUpdatePlannedDates && !isOneWay && (
              <button
                type="button"
                id="btn-planifest-ret-date"
                className={`passport-meta-pill passport-date-target-btn${
                  route.plannedRetDate ? ' is-set' : ' is-unset'
                }${openCalendarKind === 'ret' ? ' is-open' : ''}`}
                onClick={() => openCalendarFor('ret')}
                aria-expanded={openCalendarKind === 'ret'}
                title={
                  route.plannedRetDate
                    ? `Target Return: ${formatShortMonthDay(route.plannedRetDate)}${
                        tripDurationDays !== null && tripDurationDays > 0
                          ? ` (${tripDurationDays}-day trip)`
                          : ''
                      } — click to change or clear`
                    : 'Click to set your Target Return date'
                }
              >
                <span>
                  🛬 {route.plannedRetDate ? formatShortMonthDay(route.plannedRetDate) : '+ Ret Date'}
                </span>
                {tripDurationDays !== null && tripDurationDays > 0 && (
                  <span className="passport-duration-chip">{tripDurationDays}d</span>
                )}
              </button>
            )}

            {/* Theme-Aware Inline Mini-Calendar Popover */}
            {openCalendarKind && (
              <div
                className="passport-cal-popover"
                role="dialog"
                aria-label={
                  openCalendarKind === 'dep'
                    ? 'Select Target Departure Date'
                    : 'Select Target Return Date'
                }
              >
                <div className="passport-cal-top">
                  <span className="passport-cal-kind-label">
                    {openCalendarKind === 'dep' ? '🛫 Target Departure' : '🛬 Target Return'}
                  </span>
                  {((openCalendarKind === 'dep' && route.plannedDepDate) ||
                    (openCalendarKind === 'ret' && route.plannedRetDate)) && (
                    <button
                      type="button"
                      className="passport-cal-clear-btn"
                      onClick={handleClearCalendarDate}
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="passport-cal-nav">
                  <button
                    type="button"
                    className="passport-cal-nav-btn"
                    onClick={() => shiftCalendarMonth(-1)}
                    aria-label="Previous month"
                  >
                    ‹
                  </button>
                  <span className="passport-cal-month">{calendarMonthLabel}</span>
                  <button
                    type="button"
                    className="passport-cal-nav-btn"
                    onClick={() => shiftCalendarMonth(1)}
                    aria-label="Next month"
                  >
                    ›
                  </button>
                </div>

                <div className="passport-cal-weekdays">
                  {WEEKDAY_HEADERS.map((w) => (
                    <span key={w} className="passport-cal-weekday">
                      {w}
                    </span>
                  ))}
                </div>

                <div className="passport-cal-grid">
                  {calendarCells.map((cell, idx) => {
                    if (!cell) {
                      return <span key={`empty-${idx}`} className="passport-cal-empty" />;
                    }
                    const isDep = route.plannedDepDate === cell.iso;
                    const isRet = !isOneWay && route.plannedRetDate === cell.iso;
                    const isActivePick =
                      (openCalendarKind === 'dep' && isDep) ||
                      (openCalendarKind === 'ret' && isRet);
                    const isOtherPick =
                      (openCalendarKind === 'dep' && isRet) ||
                      (openCalendarKind === 'ret' && isDep);
                    const isInTripRange = Boolean(
                      !isOneWay &&
                        route.plannedDepDate &&
                        route.plannedRetDate &&
                        cell.iso > route.plannedDepDate &&
                        cell.iso < route.plannedRetDate
                    );
                    const isInWindow = sweepWindowIsoSet.has(cell.iso);
                    const isDisabled =
                      openCalendarKind === 'dep'
                        ? sweepWindowIsoSet.size > 0 && !isInWindow
                        : Boolean(
                            route.plannedDepDate
                              ? cell.iso <= route.plannedDepDate
                              : minWindowIso && cell.iso <= minWindowIso
                          );
                    const isToday = cell.iso === todayIso;

                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        disabled={isDisabled}
                        className={`passport-cal-day${isInWindow ? ' is-in-window' : ''}${
                          isInTripRange ? ' is-in-range' : ''
                        }${isActivePick ? ' is-selected' : ''}${
                          isOtherPick ? ' is-other-pick' : ''
                        }${isToday ? ' is-today' : ''}`}
                        onClick={() => handlePickCalendarDate(cell.iso)}
                        title={
                          isDisabled
                            ? openCalendarKind === 'dep'
                              ? 'Outside monitored Sweep Window'
                              : route.plannedDepDate
                                ? `Return must be after Target Departure (${formatShortMonthDay(route.plannedDepDate)})`
                                : 'Return must be after Sweep Window start'
                            : isDep
                              ? `Target Departure (${formatShortMonthDay(cell.iso)})`
                              : isRet
                                ? `Target Return (${formatShortMonthDay(cell.iso)})`
                                : isInWindow
                                  ? `${formatShortMonthDay(cell.iso)} (Inside Sweep Window)`
                                  : formatShortMonthDay(cell.iso)
                        }
                      >
                        {cell.day}
                      </button>
                    );
                  })}
                </div>

                <div className="passport-cal-footer">
                  <span className="passport-cal-legend">
                    <span className="passport-cal-legend-dot" />
                    {openCalendarKind === 'dep' ? 'Sweep Window Only' : 'Sweep Window'}
                  </span>
                  {minWindowIso && (
                    <button
                      type="button"
                      className="passport-cal-jump-btn"
                      onClick={() => {
                        const d = parseLocalIso(minWindowIso);
                        setCalendarMonth({ year: d.getFullYear(), month: d.getMonth() });
                      }}
                    >
                      Jump to Window
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Dynamic 3-API Action (Only shown when 3-API waterfall / QA Sandbox / Dev Mode is active) */}
        {onTriggerLivePull && (
          <div className="passport-actions-cluster">
            {isAgentSynced ? (
              <button
                type="button"
                className="secondary-btn btn-passport-action"
                id="ui-btn-pull-live-fare"
                onClick={onTriggerLivePull}
                title="On-Demand 3-API Waterfall Spot-Check (SerpApi / Scrappa / Ignav Reserve)"
                style={{ opacity: 0.85 }}
              >
                <span>⚡ Spot Check</span>
              </button>
            ) : (
              <button
                type="button"
                className="secondary-btn btn-passport-action btn-pull-live"
                id="ui-btn-pull-live-fare"
                onClick={onTriggerLivePull}
                title={
                  isSeedRoute(route)
                    ? 'Test Market Fare Pull via 3-API Waterfall (Seed — not archived to Scrooge Grotto)'
                    : 'Pull Live Market Fare via 3-API Waterfall & Archive to Scrooge Grotto'
                }
              >
                <span>⚡ Pull Live Fare</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
