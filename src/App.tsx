import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Route,
  ThemeId,
  ToastMessage,
  VerifiedSpot,
  CabinClass,
  ToastStyle,
  OfferSummary,
  MarketStats,
  CacheCheckInfo,
  CurrencyType,
  ProviderPreference,
  ApiBackupProvider,
  WaterfallStatusInfo,
  GAgentHealthInfo,
  BagPricingConfig,
  CheckedBagOption,
  FareTierFilter,
} from './types';
import { APP_CONFIG, THEMES_LIST, TOAST_STYLES_LIST } from './config';
import { Header } from './components/Header';
import { OraclePanel } from './components/OraclePanel';
import { PriceChart } from './components/PriceChart';
import { TargetSurveillanceBox } from './components/TargetSurveillanceBox';
import { ItineraryDetails } from './components/ItineraryDetails';
import { Toast } from './components/Toast';
import { useOutsideClick } from './hooks/useOutsideClick';

import { ThemeModal } from './components/Modals/ThemeModal';
import { SettingsModal, SettingsSavePayload } from './components/Modals/SettingsModal';
import { ManualTrueUpModal, ManualPoohPayload } from './components/Modals/ManualTrueUpModal';
import { FetchOverrideModal } from './components/Modals/FetchOverrideModal';
import { UntrackConfirmModal } from './components/Modals/UntrackConfirmModal';
import { ValidationErrorModal } from './components/Modals/ValidationErrorModal';
import { FlightRouterModal } from './components/Modals/FlightRouterModal';
import { AddFlightModal } from './components/Modals/AddFlightModal';
import { FlightHistoryModal, buildPoohTraxLog } from './components/Modals/FlightHistoryModal';
import { LivePullConfirmModal } from './components/Modals/LivePullConfirmModal';
import { FlightSpecsModal } from './components/Modals/FlightSpecsModal';
import { BrunophesyInputsModal } from './components/Modals/BrunophesyInputsModal';
import { GAgentSyncModal, GAgentCommitPayload } from './components/Modals/GAgentSyncModal';
import { FareLaddersModal } from './components/Modals/FareLaddersModal';
import {
  MarketObservation,
  saveMarketObservation,
  upsertGAgentObservation,
  loadCloudVaultObservations,
  getLocalObservations,
  loadCloudRoutes,
  saveCloudRoute,
  deleteCloudRoute,
  loadCloudTelemetrySettings,
  saveCloudTelemetrySettings,
  getCurrentYearMonth,
} from './services/marketVault';
import {
  ArchiveReconcilePlan,
  buildGAgentObservationId,
  buildPoohtraxSyncPlan,
  createRouteFromDiscoveredPooh,
} from './engine/gAgentSync';
import {
  computeObservationBagAdjustedFare,
  loadBagPricingConfig,
  pickBestCandidateForDate,
  saveBagPricingConfig,
} from './engine/bagPricing';
import { CABIN_LABELS, getAvailableCabinsForRoute } from './engine/cabins';
import { WORKSPACE_ID, testFirestoreConnection } from './lib/firebase';

import {
  SEED_ROUTE,
  SEED_ROUTE_ID,
  isSeedRoute,
  generateCabinSpecificTrajectory,
  generateMarketArchetypeScenario,
} from './engine/aeroflux';

const DISNEY_THEMES = new Set<string>([
  'fantasmic-sorcerer',
  'tomorrowland-tron',
  'haunted-mansion',
  'forbidden-mountain',
  'main-street-sunshine',
  'cinderella-castle',
  'neverland-skies',
  'epcot-spaceship-earth',
  'maleficent-domain',
  'pixie-hollow-spring',
]);

export const App: React.FC = () => {
  // Theme state (Default to Fantasmic Sorcerer)
  const [activeTheme, setActiveTheme] = useState<ThemeId>(() => {
    const saved = localStorage.getItem('app_theme');
    if (saved && DISNEY_THEMES.has(saved)) {
      return saved as ThemeId;
    }
    return 'fantasmic-sorcerer';
  });

  useEffect(() => {
    document.body.setAttribute('data-theme', activeTheme);
    localStorage.setItem('app_theme', activeTheme);

    const style = getComputedStyle(document.body);
    const bg = style.getPropertyValue('--bg-base').trim();
    if (bg) {
      let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'theme-color';
        document.head.appendChild(meta);
      }
      meta.content = bg;
    }
  }, [activeTheme]);

  // ============================================================================
  // v6 3-API WATERFALL COUNTERS + G-AGENT GOOGLE SHEET IDs + SHIELD STATE
  // ============================================================================
  const [serpapiFetches, setSerpapiFetches] = useState<number>(() => {
    const parsed = parseInt(localStorage.getItem('faretasmic_serpapi_fetches') || '0', 10);
    return isNaN(parsed) ? 0 : Math.max(0, parsed);
  });
  const [scrappaFetches, setScrappaFetches] = useState<number>(() => {
    const parsed = parseInt(localStorage.getItem('faretasmic_scrappa_fetches') || '0', 10);
    return isNaN(parsed) ? 0 : Math.max(0, parsed);
  });
  const [ignavFetches, setIgnavFetches] = useState<number>(() => {
    const parsed = parseInt(localStorage.getItem('faretasmic_ignav_fetches') || '0', 10);
    return isNaN(parsed) ? 0 : Math.max(0, parsed);
  });
  const [lastMonthlyResetYm, setLastMonthlyResetYm] = useState<string>(() => {
    return localStorage.getItem('faretasmic_last_reset_ym') || getCurrentYearMonth();
  });

  const [isShieldEnabled, setIsShieldEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('faretasmic_shield_enabled');
    return saved !== null ? saved === 'true' : true;
  });
  const [lockThreshold, setLockThreshold] = useState<number>(() => {
    const saved = localStorage.getItem('faretasmic_lock_threshold');
    const parsed = saved !== null ? parseInt(saved, 10) : APP_CONFIG.DEFAULT_FAILSAFE_LOCKOUT_CALLS;
    return isNaN(parsed) || parsed < 1 ? APP_CONFIG.DEFAULT_FAILSAFE_LOCKOUT_CALLS : parsed;
  });

  // Pre-wired verified live G-Agent Google Sheet IDs (persisted in localStorage + Firestore tronminal)
  const [gAgentPoohtraxId, setGAgentPoohtraxId] = useState<string>(() => {
    return (
      localStorage.getItem('faretasmic_gagent_poohtrax_id') ||
      APP_CONFIG.DEFAULT_G_AGENT_POOHTRAX_ID
    );
  });
  const [gAgentGrottoId, setGAgentGrottoId] = useState<string>(() => {
    return (
      localStorage.getItem('faretasmic_gagent_grotto_id') ||
      APP_CONFIG.DEFAULT_G_AGENT_GROTTO_ID
    );
  });
  const [lastGAgentSyncAt, setLastGAgentSyncAt] = useState<string | null>(() =>
    localStorage.getItem('faretasmic_last_gagent_sync')
  );
  const [lastArchiveAuditAt, setLastArchiveAuditAt] = useState<string | null>(() =>
    localStorage.getItem('faretasmic_last_archive_audit')
  );

  // Dynamic Checked Baggage & Airline Credit Card Perks pricing config (local UI layer)
  const [bagPricingConfig, setBagPricingConfig] = useState<BagPricingConfig>(() =>
    loadBagPricingConfig()
  );

  useEffect(() => {
    saveBagPricingConfig(bagPricingConfig);
  }, [bagPricingConfig]);

  const handleChangeCheckedBags = (bags: CheckedBagOption) => {
    setBagPricingConfig((prev) => ({ ...prev, checkedBags: bags }));
  };

  const handleToggleCardPerks = () => {
    setBagPricingConfig((prev) => ({ ...prev, applyCardPerks: !prev.applyCardPerks }));
  };

  const handleChangeFareTierFilter = (fareTierFilter: FareTierFilter) => {
    setBagPricingConfig((prev) => ({ ...prev, fareTierFilter }));
  };

  // Recurring monthly backup pool usage = SerpApi + Scrappa
  const apiFetches = serpapiFetches + scrappaFetches;

  useEffect(() => {
    localStorage.setItem('faretasmic_serpapi_fetches', String(serpapiFetches));
    localStorage.setItem('faretasmic_scrappa_fetches', String(scrappaFetches));
    localStorage.setItem('faretasmic_ignav_fetches', String(ignavFetches));
    localStorage.setItem('faretasmic_last_reset_ym', lastMonthlyResetYm);
  }, [serpapiFetches, scrappaFetches, ignavFetches, lastMonthlyResetYm]);

  useEffect(() => {
    localStorage.setItem('faretasmic_shield_enabled', String(isShieldEnabled));
    localStorage.setItem('faretasmic_lock_threshold', String(lockThreshold));
  }, [isShieldEnabled, lockThreshold]);

  useEffect(() => {
    localStorage.setItem('faretasmic_gagent_poohtrax_id', gAgentPoohtraxId);
    localStorage.setItem('faretasmic_gagent_grotto_id', gAgentGrottoId);
  }, [gAgentPoohtraxId, gAgentGrottoId]);

  // Developer's Mode toggle (controls 🌱 Seed route & 🌀 Fauxrecast button)
  const [isDeveloperMode, setIsDeveloperMode] = useState<boolean>(() => {
    return localStorage.getItem('faretasmic_developer_mode') === 'true';
  });
  const developerModeRef = useRef<boolean>(isDeveloperMode);
  useEffect(() => {
    developerModeRef.current = isDeveloperMode;
    localStorage.setItem('faretasmic_developer_mode', String(isDeveloperMode));
  }, [isDeveloperMode]);

  // Monitored routes state (only includes 🌱 Seed when Developer's Mode is enabled)
  const [routes, setRoutes] = useState<Route[]>(() => {
    const devOn = localStorage.getItem('faretasmic_developer_mode') === 'true';
    try {
      const saved = localStorage.getItem('faretasmic_routes');
      if (saved) {
        const parsed: Route[] = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const filtered = devOn ? parsed : parsed.filter((r) => r.id !== SEED_ROUTE_ID);
          if (devOn && !filtered.some((r) => r.id === SEED_ROUTE_ID)) {
            return [...filtered, SEED_ROUTE];
          }
          return filtered;
        }
      }
    } catch (e) {
      console.warn('Failed to parse saved routes:', e);
    }
    return devOn ? [SEED_ROUTE] : [];
  });

  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(() => {
    const devOn = localStorage.getItem('faretasmic_developer_mode') === 'true';
    try {
      const saved = localStorage.getItem('faretasmic_routes');
      if (saved) {
        const parsed: Route[] = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const filtered = devOn ? parsed : parsed.filter((r) => r.id !== SEED_ROUTE_ID);
          if (filtered.length > 0) return filtered[0].id;
        }
      }
    } catch {}
    return devOn ? SEED_ROUTE.id : null;
  });

  const activeRoute = routes.find((r) => r.id === selectedRouteId) || null;

  const [activeCabin, setActiveCabin] = useState<CabinClass>(() => {
    return activeRoute?.cabin || 'economy';
  });

  useEffect(() => {
    if (activeRoute?.cabin) {
      setActiveCabin(activeRoute.cabin);
    }
  }, [selectedRouteId]);

  useEffect(() => {
    localStorage.setItem('faretasmic_routes', JSON.stringify(routes));
    if (routes.length === 0) {
      setSelectedRouteId(null);
    } else if (!selectedRouteId || !routes.some((r) => r.id === selectedRouteId)) {
      setSelectedRouteId(routes[0].id);
    }
  }, [routes, selectedRouteId]);

  // Toast notifications & Disney Toast FX state
  const [activeToastStyle, setActiveToastStyle] = useState<ToastStyle>(() => {
    const saved = localStorage.getItem('faretasmic_toast_style') as ToastStyle | null;
    return saved || 'pixie-dust';
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [activeDashboardFx, setActiveDashboardFx] = useState<string>('');
  const [activeThemeTransition, setActiveThemeTransition] = useState<string>('');
  const fxTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const themeTransitionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (text: string, isCelebration?: boolean, style?: ToastStyle) => {
    const effectiveStyle = style || activeToastStyle;
    const id = 'toast_' + Date.now() + Math.random().toString(36).substring(2, 6);
    setToasts((prev) => [...prev, { id, text, isCelebration, style: effectiveStyle }]);

    let fxName = '';
    if (effectiveStyle === 'pixie-dust') fxName = 'fx-pixie-ripple';
    else if (effectiveStyle === 'bippity-boppity') fxName = 'fx-bippity-cascade';
    else if (effectiveStyle === 'space-mountain') fxName = 'fx-space-shaking';
    else if (effectiveStyle === 'genie-lamp') fxName = 'fx-genie-vapor';

    if (fxName) {
      if (fxTimeoutRef.current) clearTimeout(fxTimeoutRef.current);
      setActiveDashboardFx(fxName);
      fxTimeoutRef.current = setTimeout(() => {
        setActiveDashboardFx('');
      }, 650);
    }

    setTimeout(() => {
      setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, collapsing: true } : t)));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 480);
    }, 5000);
  };

  const handleSelectToastStyle = (style: ToastStyle) => {
    setActiveToastStyle(style);
    localStorage.setItem('faretasmic_toast_style', style);
    const meta = TOAST_STYLES_LIST.find((s) => s.id === style);
    showToast(
      `${meta ? meta.emoji : '✨'} ${meta ? meta.label : style} FX Activated!`,
      false,
      style
    );
  };

  // Celestial Target Hit Celebration
  useEffect(() => {
    if (!activeRoute) return;
    const target = activeRoute.targetFares?.[activeCabin];
    if (target !== undefined) {
      const effPoints = generateCabinSpecificTrajectory(activeRoute, activeCabin);
      const effectiveCurrentPrice = effPoints[0] || activeRoute.currentPrice;
      if (effectiveCurrentPrice <= target) {
        const isCelebrated =
          typeof activeRoute.isTargetHitCelebrated === 'object' &&
          activeRoute.isTargetHitCelebrated !== null
            ? (activeRoute.isTargetHitCelebrated as Partial<Record<CabinClass, boolean>>)[activeCabin]
            : false;

        if (!isCelebrated) {
          showToast(
            `🎉 CELESTIAL TARGET HIT! ${activeRoute.tag} (${activeCabin.toUpperCase()}) reached $${effectiveCurrentPrice} (Target: $${target})! 🚀`,
            true
          );
          setRoutes((prev) =>
            prev.map((r) =>
              r.id === activeRoute.id
                ? {
                    ...r,
                    isTargetHitCelebrated: {
                      ...(typeof r.isTargetHitCelebrated === 'object' &&
                      r.isTargetHitCelebrated !== null
                        ? r.isTargetHitCelebrated
                        : {}),
                      [activeCabin]: true,
                    },
                  }
                : r
            )
          );
        }
      }
    }
  }, [activeRoute?.id, activeRoute?.currentPrice, activeCabin, activeRoute?.targetFares]);

  // Modals state
  const [isThemeModalOpen, setIsThemeModalOpen] = useState(false);
  const [isFareLaddersModalOpen, setIsFareLaddersModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsSheetsOnly, setSettingsSheetsOnly] = useState(false);
  const [isFetchOverrideModalOpen, setIsFetchOverrideModalOpen] = useState(false);
  const [isManualTrueUpModalOpen, setIsManualTrueUpModalOpen] = useState(false);
  const [isUntrackModalOpen, setIsUntrackModalOpen] = useState(false);
  const [isValidationModalOpen, setIsValidationModalOpen] = useState(false);
  const [isFlightRouterModalOpen, setIsFlightRouterModalOpen] = useState(false);
  const [isAddFlightModalOpen, setIsAddFlightModalOpen] = useState(false);
  const [isFlightHistoryModalOpen, setIsFlightHistoryModalOpen] = useState(false);
  const [historyModalInitialTab, setHistoryModalInitialTab] = useState<'audit' | 'vault'>('audit');
  const [isLivePullModalOpen, setIsLivePullModalOpen] = useState(false);
  const [isFlightSpecsModalOpen, setIsFlightSpecsModalOpen] = useState(false);
  const [isBrunophesyInputsModalOpen, setIsBrunophesyInputsModalOpen] = useState(false);
  const [isGAgentSyncModalOpen, setIsGAgentSyncModalOpen] = useState(false);
  const [gAgentModalInitialTab, setGAgentModalInitialTab] = useState<'poohtrax' | 'archive'>('poohtrax');
  const [isPullingLiveFare, setIsPullingLiveFare] = useState(false);

  // 3-API Waterfall & Cache State
  const [waterfallStatus, setWaterfallStatus] = useState<WaterfallStatusInfo | null>(null);
  const [preferredProvider, setPreferredProvider] = useState<ProviderPreference>('auto');
  const [allowIgnavReserve, setAllowIgnavReserve] = useState<boolean>(false);
  const [livePullCacheInfo, setLivePullCacheInfo] = useState<CacheCheckInfo | null>(null);
  const [forceRefreshPull, setForceRefreshPull] = useState<boolean>(false);
  const [fullMarketCapture, setFullMarketCapture] = useState<boolean>(true);

  // Single-Read Scrooge Grotto Observations Cache
  const [vaultObservations, setVaultObservations] = useState<MarketObservation[]>(() =>
    getLocalObservations()
  );

  const availableCabins = useMemo(
    () => getAvailableCabinsForRoute(activeRoute, vaultObservations),
    [activeRoute, vaultObservations]
  );

  const activeEffectiveHorizon = useMemo(() => {
    if (!activeRoute) return 14;
    if ((activeRoute.poohtraxId || activeRoute.agentRouteId) && vaultObservations.length > 0) {
      const matches = vaultObservations.filter(
        (o) =>
          o.windowDateMatrix &&
          o.windowDateMatrix.length >= 2 &&
          ((activeRoute.poohtraxId && o.poohtraxId === activeRoute.poohtraxId) ||
            (activeRoute.agentRouteId && o.agentRouteId === activeRoute.agentRouteId))
      );
      if (matches.length > 0) {
        matches.sort((a, b) =>
          (b.observedAt || b.createdAt || '').localeCompare(a.observedAt || a.createdAt || '')
        );
        return Math.min(90, Math.max(2, matches[0].windowDateMatrix!.length));
      }
    }
    return activeRoute.horizon;
  }, [activeRoute, vaultObservations]);

  useEffect(() => {
    if (activeRoute && !availableCabins.includes(activeCabin)) {
      setActiveCabin(availableCabins[0] || activeRoute.cabin || 'economy');
    }
  }, [activeRoute?.id, availableCabins, activeCabin]);

  // G-Agent Health State (Light #1)
  const [gAgentHealth, setGAgentHealth] = useState<GAgentHealthInfo>(() => ({
    status: gAgentPoohtraxId ? 'checking' : 'unlinked',
    sheetId: gAgentPoohtraxId,
    latencyMs: null,
    checkedAt: null,
    latestPullAt: null,
    pendingNewPulls: 0,
    rowCount: 0,
  }));

  // Star Command (Firebase Firestore) State (Light #4)
  const [dbStatus, setDbStatus] = useState<'connected' | 'checking' | 'disconnected'>('checking');

  const formatMilitaryTimestamp = (d = new Date()): string => {
    try {
      const datePart = d.toLocaleDateString('en-US', {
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
      return `${datePart} @ ${timePart}`;
    } catch {
      return d.toISOString();
    }
  };

  const [lastDbSync, setLastDbSync] = useState<string>('Connecting to Star Command...');
  const [archiveCount, setArchiveCount] = useState<number | null>(null);
  const [tronminalSynced, setTronminalSynced] = useState<boolean>(false);

  const markCloudSyncSuccess = () => {
    const nowFormatted = formatMilitaryTimestamp(new Date());
    setDbStatus('connected');
    setLastDbSync(nowFormatted);
    localStorage.setItem('faretasmic_last_db_sync', nowFormatted);
  };

  // Helper to sync complete v6 telemetry state to Firestore tronminal/telemetry
  const syncTelemetryToCloud = async (overrides?: {
    serpapiFetches?: number;
    scrappaFetches?: number;
    ignavFetches?: number;
    lastMonthlyResetYm?: string;
    isShieldEnabled?: boolean;
    lockThreshold?: number;
    gAgentPoohtraxId?: string;
    gAgentGrottoId?: string;
    lastGAgentSyncAt?: string;
    lastArchiveAuditAt?: string;
  }) => {
    const nextSerp = overrides?.serpapiFetches ?? serpapiFetches;
    const nextScrappa = overrides?.scrappaFetches ?? scrappaFetches;
    const nextIgnav = overrides?.ignavFetches ?? ignavFetches;
    const nextYm = overrides?.lastMonthlyResetYm ?? lastMonthlyResetYm;
    const nextShield = overrides?.isShieldEnabled ?? isShieldEnabled;
    const nextThreshold = overrides?.lockThreshold ?? lockThreshold;
    const nextPoohtraxId = overrides?.gAgentPoohtraxId ?? gAgentPoohtraxId;
    const nextGrottoId = overrides?.gAgentGrottoId ?? gAgentGrottoId;
    const nextGAgentSyncAt = overrides?.lastGAgentSyncAt ?? lastGAgentSyncAt ?? undefined;
    const nextArchiveAuditAt = overrides?.lastArchiveAuditAt ?? lastArchiveAuditAt ?? undefined;

    const ok = await saveCloudTelemetrySettings({
      apiFetches: nextSerp + nextScrappa,
      serpapiFetches: nextSerp,
      scrappaFetches: nextScrappa,
      ignavFetches: nextIgnav,
      lastMonthlyResetYm: nextYm,
      isShieldEnabled: nextShield,
      lockThreshold: nextThreshold,
      gAgentPoohtraxId: nextPoohtraxId,
      gAgentGrottoId: nextGrottoId,
      lastGAgentSyncAt: nextGAgentSyncAt,
      lastArchiveAuditAt: nextArchiveAuditAt,
    });
    if (ok) {
      setTronminalSynced(true);
      markCloudSyncSuccess();
    } else {
      setTronminalSynced(false);
      setDbStatus('disconnected');
      setLastDbSync('Settings sync failed — Local Backup');
    }
  };

  // ============================================================================
  // 1. G-AGENT LIGHTWEIGHT PING (BOOT + AFTER COMMIT + SHEET CHANGE)
  // ============================================================================
  const pingGAgentSheet = async (
    sheetIdToPing: string,
    currentObs: MarketObservation[],
    forceRefresh = false,
    currentRoutes: Route[] = routes
  ) => {
    const cleanId = sheetIdToPing.trim();
    if (!cleanId) {
      setGAgentHealth({
        status: 'unlinked',
        sheetId: '',
        latencyMs: null,
        checkedAt: null,
        latestPullAt: null,
        pendingNewPulls: 0,
        rowCount: 0,
      });
      return;
    }

    setGAgentHealth((prev) => ({ ...prev, status: 'checking', sheetId: cleanId }));

    try {
      const resp = await fetch('/api/g-agent/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId: cleanId, forceRefresh }),
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }

      let pendingDiffs = 0;
      let currentTraxCount = 0;
      let sheetTraxCount = 0;
      let pendingNewTrax = 0;

      if (typeof json.csvText === 'string' && json.csvText.trim().length > 0) {
        const plan = buildPoohtraxSyncPlan(json.csvText, currentRoutes, currentObs, WORKSPACE_ID);
        const staleCardCount = plan.linkedActiveRouteIds.filter((routeId) => {
          const existing = currentRoutes.find((r) => r.id === routeId);
          if (!existing) return false;
          const trackKey = existing.poohtraxId || existing.agentRouteId;
          if (!trackKey) return false;
          const latestObs =
            plan.latestObservationByAgentRoute[trackKey] ||
            (existing.agentRouteId
              ? plan.latestObservationByAgentRoute[existing.agentRouteId]
              : undefined);
          if (!latestObs) return false;
          const cardLastAt = existing.lastAgentPullAt || existing.latestPullAt || '';
          const obsAt = latestObs.observedAt || '';
          return (
            Boolean(obsAt && obsAt > cardLastAt) ||
            (Boolean(obsAt && obsAt === cardLastAt) &&
              (latestObs.marketStats?.offerCount !== existing.latestMarketStats?.offerCount ||
                Math.round(latestObs.observedLowestFare) !== existing.currentPrice))
          );
        }).length;
        pendingDiffs =
          plan.newObservations.length + plan.updatedObservations.length + staleCardCount;

        const existingById = new Map<string, MarketObservation>();
        const existingByLegacySig = new Map<string, MarketObservation>();
        for (const o of currentObs) {
          existingById.set(o.id, o);
          if (o.timestampNominal && o.agentRouteId) {
            existingByLegacySig.set(`${o.timestampNominal}|${o.agentRouteId}`, o);
          }
        }
        const countTrax = (o: MarketObservation) =>
          o.marketStats?.offerCount || o.windowDateMatrix?.length || o.topOffers?.length || 1;

        for (const obs of plan.allGroupedObservations) {
          sheetTraxCount += countTrax(obs);
          const existing =
            existingById.get(obs.id) ||
            (obs.timestampNominal && obs.agentRouteId
              ? existingByLegacySig.get(`${obs.timestampNominal}|${obs.agentRouteId}`)
              : undefined);
          if (existing) {
            currentTraxCount += countTrax(existing);
          }
        }
        pendingNewTrax = Math.max(0, sheetTraxCount - currentTraxCount);
      } else {
        const existingIds = new Set(currentObs.map((o) => o.id));
        const existingSigs = new Set<string>();
        for (const o of currentObs) {
          if (o.timestampNominal) {
            if (o.poohtraxId) existingSigs.add(`${o.timestampNominal}|${o.poohtraxId}`);
            if (o.agentRouteId) existingSigs.add(`${o.timestampNominal}|${o.agentRouteId}`);
          }
        }
        const signatures: string[] = Array.isArray(json.runSignatures) ? json.runSignatures : [];
        for (const sig of signatures) {
          const [tsNom, trackKey] = sig.split('|');
          if (tsNom && trackKey) {
            const expectedId = buildGAgentObservationId(trackKey, tsNom);
            if (!existingIds.has(expectedId) && !existingSigs.has(sig)) {
              pendingDiffs++;
            }
          }
        }
        sheetTraxCount = Number(json.rowCount) || 0;
        currentTraxCount = Math.max(0, sheetTraxCount - pendingDiffs);
        pendingNewTrax = Math.max(0, sheetTraxCount - currentTraxCount);
      }

      setGAgentHealth({
        status: pendingDiffs > 0 ? 'updates_ready' : 'synced',
        sheetId: cleanId,
        latencyMs: typeof json.latencyMs === 'number' ? json.latencyMs : null,
        checkedAt: new Date().toISOString(),
        latestPullAt: json.latestTimestamp || null,
        pendingNewPulls: pendingDiffs,
        pendingNewTrax,
        currentTraxCount,
        sheetTraxCount,
        rowCount: Number(json.rowCount) || 0,
      });
    } catch (err: any) {
      setGAgentHealth({
        status: 'offline',
        sheetId: cleanId,
        latencyMs: null,
        checkedAt: new Date().toISOString(),
        latestPullAt: null,
        pendingNewPulls: 0,
        pendingNewTrax: 0,
        currentTraxCount: 0,
        sheetTraxCount: 0,
        rowCount: 0,
        error: err?.message || 'Sheet unreachable',
      });
    }
  };

  // ============================================================================
  // 2. 3-API WATERFALL STATUS POLL (0-CREDIT)
  // ============================================================================
  const checkWaterfallStatus = async (forceRefresh = false) => {
    try {
      const url = forceRefresh ? '/api/waterfall/status?refresh=1' : '/api/waterfall/status';
      const res = await fetch(url);
      if (!res.ok) return;
      const info: WaterfallStatusInfo = await res.json();
      setWaterfallStatus(info);
    } catch (err) {
      console.warn('[Waterfall Status Check Failed]:', err);
    }
  };

  useEffect(() => {
    checkWaterfallStatus(false);
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        checkWaterfallStatus(false);
      }
    }, 300_000);
    return () => clearInterval(interval);
  }, []);

  // ============================================================================
  // 3. STAR COMMAND FIRESTORE HYDRATION + 1ST-OF-MONTH AUTO-RESET + G-AGENT PING
  // ============================================================================
  const hydrateFromFirestore = async (showFeedback = false) => {
    setDbStatus('checking');
    setLastDbSync('Syncing Star Command...');

    try {
      const isReachable = await testFirestoreConnection();
      if (!isReachable) {
        setDbStatus('disconnected');
        setTronminalSynced(false);
        setLastDbSync('Firestore Offline — Local Mirror');
        pingGAgentSheet(gAgentPoohtraxId, vaultObservations, false);
        if (showFeedback) {
          showToast('🔴 Star Command unreachable — operating on local mirror.');
        }
        return;
      }

      const currentYm = getCurrentYearMonth();
      let resolvedPoohtraxId = gAgentPoohtraxId;

      // 1. Hydrate Tronminal (3-API counters, Sheet IDs, Shield, 1st-of-month auto-reset)
      const telemetryRes = await loadCloudTelemetrySettings();
      let isTronminalOk = false;
      if (telemetryRes.ok) {
        if (telemetryRes.settings) {
          const s = telemetryRes.settings;
          const storedYm = s.lastMonthlyResetYm || currentYm;
          const needsMonthlyReset = storedYm !== currentYm;

          const nextSerp = needsMonthlyReset ? 0 : (s.serpapiFetches ?? 0);
          const nextScrappa = needsMonthlyReset ? 0 : (s.scrappaFetches ?? 0);
          // Ignav NEVER resets (one-time rainy-day reserve)
          const nextIgnav = s.ignavFetches ?? s.apiFetches ?? 0;
          const nextPoohtraxId = s.gAgentPoohtraxId || APP_CONFIG.DEFAULT_G_AGENT_POOHTRAX_ID;
          const nextGrottoId = s.gAgentGrottoId || APP_CONFIG.DEFAULT_G_AGENT_GROTTO_ID;
          const nextThreshold =
            s.lockThreshold > APP_CONFIG.MONTHLY_RECURRING_BACKUP_POOL
              ? APP_CONFIG.DEFAULT_FAILSAFE_LOCKOUT_CALLS
              : s.lockThreshold;

          resolvedPoohtraxId = nextPoohtraxId;

          setSerpapiFetches(nextSerp);
          setScrappaFetches(nextScrappa);
          setIgnavFetches(nextIgnav);
          setLastMonthlyResetYm(currentYm);
          setIsShieldEnabled(s.isShieldEnabled);
          setLockThreshold(nextThreshold);
          setGAgentPoohtraxId(nextPoohtraxId);
          setGAgentGrottoId(nextGrottoId);
          if (s.lastGAgentSyncAt) {
            setLastGAgentSyncAt(s.lastGAgentSyncAt);
            localStorage.setItem('faretasmic_last_gagent_sync', s.lastGAgentSyncAt);
          }
          if (s.lastArchiveAuditAt) {
            setLastArchiveAuditAt(s.lastArchiveAuditAt);
            localStorage.setItem('faretasmic_last_archive_audit', s.lastArchiveAuditAt);
          }

          // Persist v6 defaults / monthly reset back to Tronminal if needed
          if (needsMonthlyReset || !s.gAgentPoohtraxId || !s.gAgentGrottoId) {
            await saveCloudTelemetrySettings({
              apiFetches: nextSerp + nextScrappa,
              serpapiFetches: nextSerp,
              scrappaFetches: nextScrappa,
              ignavFetches: nextIgnav,
              lastMonthlyResetYm: currentYm,
              isShieldEnabled: s.isShieldEnabled,
              lockThreshold: nextThreshold,
              gAgentPoohtraxId: nextPoohtraxId,
              gAgentGrottoId: nextGrottoId,
              lastGAgentSyncAt: s.lastGAgentSyncAt,
              lastArchiveAuditAt: s.lastArchiveAuditAt,
            });
          }
          isTronminalOk = true;
        } else {
          isTronminalOk = await saveCloudTelemetrySettings({
            apiFetches: serpapiFetches + scrappaFetches,
            serpapiFetches,
            scrappaFetches,
            ignavFetches,
            lastMonthlyResetYm: currentYm,
            isShieldEnabled,
            lockThreshold,
            gAgentPoohtraxId,
            gAgentGrottoId,
          });
        }
      }
      setTronminalSynced(isTronminalOk);

      // 2. Hydrate POOHTRAX Active Routes (never pull/push Seed route into Firestore)
      const routesRes = await loadCloudRoutes();
      let activeCount = routes.filter((r) => !isSeedRoute(r)).length;
      let hydratedRealRoutes: Route[] = [];
      if (routesRes.ok) {
        const hadLegacySeedInCloud = routesRes.routes.some((r) => isSeedRoute(r));
        const cloudRealRoutes = routesRes.routes.filter((r) => !isSeedRoute(r));
        hydratedRealRoutes = cloudRealRoutes;
        if (hadLegacySeedInCloud) {
          deleteCloudRoute(SEED_ROUTE_ID).catch(() => {});
        }

        if (cloudRealRoutes.length > 0) {
          activeCount = cloudRealRoutes.length;
          setRoutes((prev) => {
            if (developerModeRef.current) {
              const existingSeed = prev.find((r) => isSeedRoute(r)) || SEED_ROUTE;
              return [...cloudRealRoutes, existingSeed];
            }
            return cloudRealRoutes;
          });
          setSelectedRouteId((prevId) => {
            const devOn = developerModeRef.current;
            if (prevId && (cloudRealRoutes.some((r) => r.id === prevId) || (devOn && prevId === SEED_ROUTE_ID))) {
              return prevId;
            }
            return cloudRealRoutes[0].id;
          });
        } else {
          const localRealRoutes = routes.filter((r) => !isSeedRoute(r));
          if (localRealRoutes.length > 0) {
            await Promise.all(localRealRoutes.map((r) => saveCloudRoute(r)));
            activeCount = localRealRoutes.length;
          } else {
            activeCount = 0;
            setRoutes(developerModeRef.current ? [SEED_ROUTE] : []);
          }
        }
      }

      // 3. Single-Read Scrooge Grotto Hydration
      const vaultRes = await loadCloudVaultObservations(500);
      setVaultObservations(vaultRes.observations);
      setArchiveCount(vaultRes.observations.length);

      // 3b. Stale-Card Self-Heal: if any linked POOHTRAX card lags behind its latest Scrooge Grotto Hunny,
      // refresh the card summary and persist cleanly to Firestore so card + ledger never drift apart.
      let reconciledRoutesForPing = routesRes.routes;
      if (
        routesRes.ok &&
        vaultRes.ok &&
        hydratedRealRoutes.length > 0 &&
        vaultRes.observations.length > 0
      ) {
        const nowIso = new Date().toISOString();
        const staleRoutesToSave: Route[] = [];
        const reconciledRealRoutes = hydratedRealRoutes.map((r) => {
          if (!(r.trackingSource === 'agent' || r.poohtraxId || r.agentRouteId)) return r;
          const matchingObs = vaultRes.observations
            .filter(
              (o) =>
                !o.archivedAt &&
                ((r.poohtraxId && o.poohtraxId === r.poohtraxId) ||
                  (r.agentRouteId && o.agentRouteId === r.agentRouteId))
            )
            .sort((a, b) =>
              (b.observedAt || b.createdAt || '').localeCompare(a.observedAt || a.createdAt || '')
            );
          const latestObs = matchingObs[0];
          if (!latestObs) return r;

          const cardLastAt = r.lastAgentPullAt || r.latestPullAt || '';
          const obsAt = latestObs.observedAt || '';
          const latestFare = Math.round(latestObs.observedLowestFare);
          const isStaleTimestamp = Boolean(obsAt && obsAt > cardLastAt);
          const isStaleStats =
            Boolean(obsAt && obsAt === cardLastAt) &&
            (latestObs.marketStats?.offerCount !== r.latestMarketStats?.offerCount ||
              latestFare !== r.currentPrice);

          if (!isStaleTimestamp && !isStaleStats) return r;

          const resolvedHorizon =
            latestObs.windowDateMatrix && latestObs.windowDateMatrix.length >= 2
              ? Math.min(90, Math.max(2, latestObs.windowDateMatrix.length))
              : r.horizon;
          const routeWithHorizon =
            resolvedHorizon !== r.horizon ? { ...r, horizon: resolvedHorizon } : r;
          const baseCurve = generateCabinSpecificTrajectory(
            { ...routeWithHorizon, horizon: resolvedHorizon, currentPrice: latestFare },
            r.cabin || 'economy'
          );
          if (baseCurve.length > 0) baseCurve[0] = latestFare;

          const filteredSpots = (r.verifiedSpots || []).filter(
            (s) => !(s.dayIndex === 0 && (s.cabin || r.cabin) === latestObs.cabin)
          );
          const healed: Route = {
            ...r,
            horizon: resolvedHorizon,
            trackingMode: latestObs.trackingMode || r.trackingMode,
            poohtraxId: latestObs.poohtraxId || r.poohtraxId,
            agentRouteId: latestObs.agentRouteId || r.agentRouteId,
            travelWindow: latestObs.travelWindow || r.travelWindow,
            currentPrice: latestFare,
            dataPoints: baseCurve,
            verifiedSpots: [
              {
                dayIndex: 0,
                price: latestFare,
                date: latestObs.depDate || r.depDate || nowIso.slice(0, 10),
                carrier: latestObs.operatingCarrier || latestObs.carrierCode || 'G-Agent',
                note: `🤖 G-Agent Sheet (${latestObs.flightNumber || 'Verified'})`,
                cabin: latestObs.cabin,
              },
              ...filteredSpots,
            ],
            cabinAnchors: {
              ...(r.cabinAnchors || {}),
              [latestObs.cabin]: latestFare,
            },
            latestTopOffers: latestObs.topOffers,
            latestMarketStats: latestObs.marketStats,
            latestPullAt: obsAt,
            lastAgentPullAt: obsAt,
            latestNote: latestObs.googleFlightInsight
              ? `🤖 G-Agent: ${latestObs.googleFlightInsight.slice(0, 240)}`
              : `🤖 G-Agent: $${latestFare} ${latestObs.currency} (${latestObs.carrierCode} ${latestObs.flightNumber})`,
            updatedAt: nowIso,
          };
          staleRoutesToSave.push(healed);
          return healed;
        });

        if (staleRoutesToSave.length > 0) {
          const healResults = await Promise.all(staleRoutesToSave.map((r) => saveCloudRoute(r)));
          const failedHealIds = new Set(
            staleRoutesToSave.filter((_, idx) => !healResults[idx]).map((r) => r.id)
          );
          const confirmedRoutes = reconciledRealRoutes.map((r) =>
            failedHealIds.has(r.id) ? hydratedRealRoutes.find((orig) => orig.id === r.id) || r : r
          );
          reconciledRoutesForPing = confirmedRoutes;
          setRoutes((prev) => {
            if (developerModeRef.current) {
              const existingSeed = prev.find((r) => isSeedRoute(r)) || SEED_ROUTE;
              return [...confirmedRoutes, existingSeed];
            }
            return confirmedRoutes;
          });
        }
      }

      // 4. Full-diff G-Agent Sheet check right after Vault hydrates so Light #1 catches both new pulls and edited rows!
      pingGAgentSheet(resolvedPoohtraxId, vaultRes.observations, false, reconciledRoutesForPing);

      if (routesRes.ok && isTronminalOk && vaultRes.ok) {
        markCloudSyncSuccess();
        if (showFeedback) {
          showToast(
            `🟢 Star Command Synced • Archive: ${vaultRes.observations.length} ${
              vaultRes.observations.length === 1 ? 'Hunny' : 'Hunnys'
            } • Active: ${activeCount} ${activeCount === 1 ? 'trip' : 'trips'} • Tronminal: OK`
          );
        }
      } else {
        setDbStatus('disconnected');
        setLastDbSync('Partial Sync — Local Mirror');
        if (showFeedback) {
          showToast('🔴 Star Command partial sync — check Firestore rules or connection.');
        }
      }
    } catch (err) {
      console.warn('[Firestore Hydration Error]:', err);
      setDbStatus('disconnected');
      setTronminalSynced(false);
      setLastDbSync('Sync Failed — Local Mirror');
      if (showFeedback) {
        showToast('🔴 Star Command sync failed — operating on local mirror.');
      }
    }
  };

  useEffect(() => {
    let active = true;
    hydrateFromFirestore(false);

    const handleOnline = async () => {
      const ok = await testFirestoreConnection();
      if (!active) return;
      if (ok) {
        setDbStatus('connected');
      } else {
        setDbStatus('disconnected');
        setLastDbSync('Firestore Offline — Local Mirror');
      }
    };

    const handleOffline = () => {
      if (!active) return;
      setDbStatus('disconnected');
      setLastDbSync('Offline — Local Mirror');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const syncRouteToCloud = async (routeToSave: Route) => {
    if (isSeedRoute(routeToSave)) return;
    const ok = await saveCloudRoute(routeToSave);
    if (ok) {
      markCloudSyncSuccess();
    } else {
      setDbStatus('disconnected');
      setLastDbSync('Route sync failed — Local Backup');
    }
  };

  // ============================================================================
  // v6 POOH RENAME HANDLER (Saves to Firestore poohtrax & protects from G-Agent overwrite)
  // ============================================================================
  const handleRenameRoute = (routeId: string, newTag: string) => {
    const cleaned = newTag.trim().slice(0, 120);
    if (!cleaned) return;
    const target = routes.find((r) => r.id === routeId);
    if (!target) return;

    const updatedRoute: Route = {
      ...target,
      tag: cleaned,
      customNamed: true,
      updatedAt: new Date().toISOString(),
    };
    setRoutes((prev) => prev.map((r) => (r.id === routeId ? updatedRoute : r)));
    syncRouteToCloud(updatedRoute);
    showToast(`✏️ Renamed Pooh to "${cleaned}"`);
  };

  // ============================================================================
  // v6 G-AGENT POOHTRAX COMMIT HANDLER (Preview-Before-Commit -> Firestore)
  // ============================================================================
  const handleCommitPoohtraxSync = async (payload: GAgentCommitPayload) => {
    const {
      plan,
      selectedNewAgentRouteIds,
      customNamesByAgentRouteId,
      selectedAutoLinkRouteIds,
      selectedTripNameUpdateRouteIds,
      selectedRetireRouteIds,
    } = payload;

    const nowIso = new Date().toISOString();

    // 1. Upsert all new & updated daily observations into Scrooge Grotto (concurrent batches of 8)
    const obsToWrite = [...plan.newObservations, ...plan.updatedObservations];
    const writtenRecords: MarketObservation[] = [];
    let cloudFailures = 0;

    const BATCH_SIZE = 8;
    for (let i = 0; i < obsToWrite.length; i += BATCH_SIZE) {
      const chunk = obsToWrite.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(chunk.map((obs) => upsertGAgentObservation(obs)));
      for (const res of results) {
        if (res.syncedToCloud) {
          writtenRecords.push(res.record);
        } else {
          cloudFailures++;
        }
      }
    }

    // Merge into local vaultObservations cache immediately
    const mergedMap = new Map<string, MarketObservation>();
    for (const o of vaultObservations) mergedMap.set(o.id, o);
    for (const r of writtenRecords) mergedMap.set(r.id, r);
    const nextVaultObs = Array.from(mergedMap.values()).sort((a, b) =>
      (b.observedAt || b.createdAt || '').localeCompare(a.observedAt || a.createdAt || '')
    );
    setVaultObservations(nextVaultObs);
    setArchiveCount(nextVaultObs.length);

    // Helper: keep full horizon-length forecast curve anchored at day 0 = latest observed fare
    const buildAnchoredForecastPoints = (route: Route, latestFare: number): number[] => {
      const targetHorizon = Math.min(90, Math.max(2, route.horizon || 14));
      const baseCurve = generateCabinSpecificTrajectory(
        { ...route, horizon: targetHorizon, currentPrice: latestFare },
        route.cabin || 'economy'
      );
      if (baseCurve.length > 0) {
        baseCurve[0] = latestFare;
      }
      return baseCurve;
    };

    const upsertAgentDayZeroSpot = (
      route: Route,
      latestFare: number,
      obs: MarketObservation
    ): VerifiedSpot[] => {
      const filtered = (route.verifiedSpots || []).filter(
        (s) => !(s.dayIndex === 0 && (s.cabin || route.cabin) === obs.cabin)
      );
      return [
        {
          dayIndex: 0,
          price: latestFare,
          date: obs.depDate || route.depDate || nowIso.slice(0, 10),
          carrier: obs.operatingCarrier || obs.carrierCode || 'G-Agent',
          note: `🤖 G-Agent Sheet (${obs.flightNumber || 'Verified'})`,
          cabin: obs.cabin,
        },
        ...filtered,
      ];
    };

    // 2. Apply Two-Way Pooh Lifecycle Updates (Create new, Auto-Link, Refresh linked + trip_name updates, Retire checked)
    const selectedNewSet = new Set(selectedNewAgentRouteIds);
    const selectedLinkSet = new Set(selectedAutoLinkRouteIds);
    const selectedNameUpdateSet = new Set(selectedTripNameUpdateRouteIds || []);
    const selectedRetireSet = new Set(selectedRetireRouteIds);
    const nameUpdateByRouteId = new Map(
      plan.tripNameUpdates.map((u) => [u.existingRoute.id, u])
    );

    let nextRoutes = [...routes];
    const routesToSaveCloud: Route[] = [];

    // 2a. Auto-link manual Poohs (NEVER overwrite custom tag, targets, notes, airlines!)
    for (const al of plan.autoLinkRoutes) {
      if (!selectedLinkSet.has(al.existingRoute.id)) continue;
      const latestObs =
        plan.latestObservationByAgentRoute[al.primaryKey] ||
        plan.latestObservationByAgentRoute[al.agentRouteId];

      nextRoutes = nextRoutes.map((r) => {
        if (r.id !== al.existingRoute.id) return r;
        const latestFare = latestObs ? Math.round(latestObs.observedLowestFare) : r.currentPrice;
        const resolvedHorizon =
          latestObs?.windowDateMatrix && latestObs.windowDateMatrix.length >= 2
            ? Math.min(90, Math.max(2, latestObs.windowDateMatrix.length))
            : r.horizon;
        const routeWithHorizon = resolvedHorizon !== r.horizon ? { ...r, horizon: resolvedHorizon } : r;
        const updated: Route = {
          ...r,
          horizon: resolvedHorizon,
          trackingSource: 'agent',
          trackingMode: al.trackingMode || latestObs?.trackingMode || r.trackingMode,
          poohtraxId: al.poohtraxId || r.poohtraxId,
          agentRouteId: al.agentRouteId,
          lastSheetTripName: al.sheetTripName || r.lastSheetTripName,
          travelWindow: al.travelWindow || r.travelWindow,
          lastAgentPullAt: latestObs?.observedAt || nowIso,
          ...(latestObs
            ? {
                currentPrice: latestFare,
                latestTopOffers: latestObs.topOffers,
                latestMarketStats: latestObs.marketStats,
                latestPullAt: latestObs.observedAt,
                dataPoints: buildAnchoredForecastPoints(routeWithHorizon, latestFare),
                verifiedSpots: upsertAgentDayZeroSpot(routeWithHorizon, latestFare, latestObs),
                latestNote: latestObs.googleFlightInsight
                  ? `🤖 G-Agent: ${latestObs.googleFlightInsight.slice(0, 240)}`
                  : `🤖 G-Agent Synced: $${latestFare} ${latestObs.currency} (${latestObs.carrierCode} ${latestObs.flightNumber})`,
              }
            : {}),
          updatedAt: nowIso,
        };
        routesToSaveCloud.push(updated);
        return updated;
      });
    }

    // 2b. Refresh already-linked G-Agent Poohs (and apply approved sheet trip_name updates!)
    let renamedCount = 0;
    for (const linkedId of plan.linkedActiveRouteIds) {
      const existing = nextRoutes.find((r) => r.id === linkedId);
      if (!existing) continue;
      const trackKey = existing.poohtraxId || existing.agentRouteId;
      if (!trackKey) continue;
      const latestObs =
        plan.latestObservationByAgentRoute[trackKey] ||
        (existing.agentRouteId ? plan.latestObservationByAgentRoute[existing.agentRouteId] : undefined);
      if (!latestObs) continue;

      const nameUpdate = nameUpdateByRouteId.get(linkedId);
      const shouldApplySheetName = Boolean(nameUpdate && selectedNameUpdateSet.has(linkedId));
      if (shouldApplySheetName) renamedCount++;

      nextRoutes = nextRoutes.map((r) => {
        if (r.id !== linkedId) return r;
        const latestFare = Math.round(latestObs.observedLowestFare);
        const resolvedHorizon =
          latestObs.windowDateMatrix && latestObs.windowDateMatrix.length >= 2
            ? Math.min(90, Math.max(2, latestObs.windowDateMatrix.length))
            : r.horizon;
        const routeWithHorizon = resolvedHorizon !== r.horizon ? { ...r, horizon: resolvedHorizon } : r;
        const updated: Route = {
          ...r,
          horizon: resolvedHorizon,
          tag: shouldApplySheetName && nameUpdate ? nameUpdate.newSheetName : r.tag,
          customNamed: shouldApplySheetName ? false : r.customNamed,
          trackingMode: latestObs.trackingMode || r.trackingMode,
          poohtraxId: latestObs.poohtraxId || r.poohtraxId,
          agentRouteId: latestObs.agentRouteId || r.agentRouteId,
          lastSheetTripName: nameUpdate
            ? nameUpdate.newSheetName
            : latestObs.tripName || r.lastSheetTripName,
          travelWindow: latestObs.travelWindow || r.travelWindow,
          currentPrice: latestFare,
          dataPoints: buildAnchoredForecastPoints(routeWithHorizon, latestFare),
          verifiedSpots: upsertAgentDayZeroSpot(routeWithHorizon, latestFare, latestObs),
          cabinAnchors: {
            ...(r.cabinAnchors || {}),
            [latestObs.cabin]: latestFare,
          },
          latestTopOffers: latestObs.topOffers,
          latestMarketStats: latestObs.marketStats,
          latestPullAt: latestObs.observedAt,
          lastAgentPullAt: latestObs.observedAt,
          latestNote: latestObs.googleFlightInsight
            ? `🤖 G-Agent: ${latestObs.googleFlightInsight.slice(0, 240)}`
            : `🤖 G-Agent: $${latestFare} ${latestObs.currency} (${latestObs.carrierCode} ${latestObs.flightNumber})`,
          updatedAt: nowIso,
        };
        routesToSaveCloud.push(updated);
        return updated;
      });
    }

    // 2c. Create selected ✨ New Poohs with sheet trip_name or user-edited names!
    let firstCreatedId: string | null = null;
    for (const nr of plan.newRoutes) {
      if (!selectedNewSet.has(nr.primaryKey)) continue;
      const chosenName = customNamesByAgentRouteId[nr.primaryKey] || nr.suggestedTag;
      const obsForRoute = plan.allGroupedObservations.filter(
        (o) => (o.poohtraxId || o.agentRouteId) === nr.primaryKey
      );
      const newRoute = createRouteFromDiscoveredPooh(nr, chosenName, obsForRoute);
      nextRoutes = [newRoute, ...nextRoutes.filter((r) => r.id !== newRoute.id)];
      routesToSaveCloud.push(newRoute);
      if (!firstCreatedId) firstCreatedId = newRoute.id;
    }

    // 2d. Untrack any explicitly checked retired Poohs
    if (selectedRetireSet.size > 0) {
      nextRoutes = nextRoutes.filter((r) => !selectedRetireSet.has(r.id));
      await Promise.all(Array.from(selectedRetireSet).map((id) => deleteCloudRoute(id)));
    }

    setRoutes(nextRoutes);
    if (firstCreatedId) {
      setSelectedRouteId(firstCreatedId);
    }

    // Persist route updates + lastGAgentSyncAt to Firestore
    const routeSaveResults = await Promise.all(routesToSaveCloud.map((r) => saveCloudRoute(r)));
    const failedRouteIds = new Set(
      routesToSaveCloud.filter((_, idx) => !routeSaveResults[idx]).map((r) => r.id)
    );
    const routeSaveFailures = failedRouteIds.size;
    const routesForPing =
      routeSaveFailures > 0
        ? nextRoutes.map((r) =>
            failedRouteIds.has(r.id) ? routes.find((orig) => orig.id === r.id) || r : r
          )
        : nextRoutes;
    setLastGAgentSyncAt(nowIso);
    localStorage.setItem('faretasmic_last_gagent_sync', nowIso);
    await syncTelemetryToCloud({ lastGAgentSyncAt: nowIso });

    // Update Star Command + G-Agent Light #1 immediately
    if (cloudFailures === 0 && routeSaveFailures === 0) {
      markCloudSyncSuccess();
    }
    await pingGAgentSheet(gAgentPoohtraxId, nextVaultObs, false, routesForPing);

    if (cloudFailures > 0 || routeSaveFailures > 0) {
      showToast(
        `⚠️ ${
          cloudFailures > 0
            ? `${cloudFailures} daily ${cloudFailures === 1 ? 'Hunny' : 'Hunnys'}`
            : `${routeSaveFailures} POOH ${routeSaveFailures === 1 ? 'card' : 'cards'}`
        } couldn't save to Star Command — retry Sync G-Agent to finish syncing.`
      );
    } else {
      showToast(
        `🤖 G-Agent Synced! +${plan.newObservations.length} daily ${plan.newObservations.length === 1 ? 'Hunny' : 'Hunnys'}${
          selectedNewSet.size > 0 ? ` • +${selectedNewSet.size} new Pooh` : ''
        }${selectedLinkSet.size > 0 ? ` • ${selectedLinkSet.size} paired` : ''}${
          renamedCount > 0 ? ` • ${renamedCount} renamed from sheet` : ''
        }`
      );
    }
  };

  // ============================================================================
  // v6 SCROOGE GROTTO ARCHIVE RECONCILIATION HANDLER (ADDITIVE ONLY)
  // ============================================================================
  const handleCommitArchiveReconcile = async (plan: ArchiveReconcilePlan) => {
    const nowIso = new Date().toISOString();
    const toWrite: MarketObservation[] = [
      ...plan.missingObservations,
      ...plan.editedObservations.map((e) => e.incoming),
    ];

    const writtenRecords: MarketObservation[] = [];
    let archiveFailures = 0;
    const BATCH_SIZE = 8;
    for (let i = 0; i < toWrite.length; i += BATCH_SIZE) {
      const chunk = toWrite.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(chunk.map((obs) => upsertGAgentObservation(obs)));
      for (const res of results) {
        if (res.syncedToCloud) {
          writtenRecords.push(res.record);
        } else {
          archiveFailures++;
        }
      }
    }

    const mergedMap = new Map<string, MarketObservation>();
    for (const o of vaultObservations) mergedMap.set(o.id, o);
    for (const r of writtenRecords) mergedMap.set(r.id, r);
    const nextVaultObs = Array.from(mergedMap.values()).sort((a, b) =>
      (b.observedAt || b.createdAt || '').localeCompare(a.observedAt || a.createdAt || '')
    );

    setVaultObservations(nextVaultObs);
    setArchiveCount(nextVaultObs.length);
    setLastArchiveAuditAt(nowIso);
    localStorage.setItem('faretasmic_last_archive_audit', nowIso);
    await syncTelemetryToCloud({ lastArchiveAuditAt: nowIso });
    if (archiveFailures === 0) {
      markCloudSyncSuccess();
      showToast(
        `🔍 Scrooge Grotto Reconciled! +${plan.missingObservations.length} restored • ${plan.editedObservations.length} updated (0 API rows deleted)`
      );
    } else {
      showToast(
        `⚠️ ${archiveFailures} archive row(s) couldn't save to Scrooge Grotto — retry reconciliation.`
      );
    }
  };

  // ============================================================================
  // 3-API WATERFALL LIVE SPOT-CHECK PAYLOAD & CACHE CHECK
  // ============================================================================
  const getShieldSkippedProviders = (): ApiBackupProvider[] => {
    const skips: ApiBackupProvider[] = [];
    if (serpapiFetches >= APP_CONFIG.SERPAPI_MONTHLY_LIMIT) skips.push('serpapi');
    if (scrappaFetches >= APP_CONFIG.SCRAPPA_MONTHLY_LIMIT) skips.push('scrappa');
    return skips;
  };

  const buildWaterfallPayload = (
    route: Route,
    cabin: CabinClass,
    fullMarket: boolean,
    providerPref: ProviderPreference,
    ignavApproved: boolean,
    forceRefresh?: boolean
  ) => ({
    origin: route.origin,
    dest: route.dest,
    depDate: route.depDate,
    retDate: route.retDate,
    tripType: route.tripType,
    currency: route.currency,
    cabin,
    pax: route.pax,
    children: route.children || 0,
    infantsInSeat: route.infantsInSeat || 0,
    infantsOnLap: route.infantsOnLap || 0,
    checkedBags: route.checkedBags || 0,
    stopFilter: route.stopFilter,
    airlines: route.airlines,
    excludedAirlines: route.excludedAirlines || [],
    excludeBasicEconomy: route.excludeBasicEconomy,
    timeOfDay: route.timeOfDay,
    returnTimeOfDay: route.returnTimeOfDay,
    fullMarketCapture: fullMarket,
    preferredProvider: providerPref,
    skipProviders: getShieldSkippedProviders(),
    allowIgnavReserve: ignavApproved,
    ...(forceRefresh !== undefined ? { forceRefresh } : {}),
  });

  const runLivePullCacheCheck = async (
    route: Route,
    cabin: CabinClass,
    fullMarket: boolean,
    providerPref: ProviderPreference,
    ignavApproved: boolean
  ) => {
    setLivePullCacheInfo(null);
    try {
      const res = await fetch('/api/waterfall/cache/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          buildWaterfallPayload(route, cabin, fullMarket, providerPref, ignavApproved)
        ),
      });
      if (res.ok) {
        const info: CacheCheckInfo = await res.json();
        setLivePullCacheInfo(info);
      }
    } catch {
      // Non-blocking pre-check
    }
  };

  const handleOpenLivePullModal = async () => {
    if (!activeRoute) return;
    setForceRefreshPull(false);
    setPreferredProvider('auto');
    setAllowIgnavReserve(false); // Always reset Ignav Guard to unchecked!
    setIsLivePullModalOpen(true);
    await runLivePullCacheCheck(activeRoute, activeCabin, fullMarketCapture, 'auto', false);
  };

  const handleToggleFullMarketCapture = (nextVal: boolean) => {
    setFullMarketCapture(nextVal);
    if (isLivePullModalOpen && activeRoute) {
      runLivePullCacheCheck(activeRoute, activeCabin, nextVal, preferredProvider, allowIgnavReserve);
    }
  };

  const handleChangePreferredProvider = (nextProv: ProviderPreference) => {
    setPreferredProvider(nextProv);
    setAllowIgnavReserve(false);
    if (isLivePullModalOpen && activeRoute) {
      runLivePullCacheCheck(activeRoute, activeCabin, fullMarketCapture, nextProv, false);
    }
  };

  const handleToggleAllowIgnavReserve = (nextVal: boolean) => {
    setAllowIgnavReserve(nextVal);
    if (isLivePullModalOpen && activeRoute) {
      runLivePullCacheCheck(activeRoute, activeCabin, fullMarketCapture, preferredProvider, nextVal);
    }
  };

  // Route selector dropdown open state
  const [isRouteSelectorOpen, setIsRouteSelectorOpen] = useState(false);
  const routeSelectorRef = useOutsideClick<HTMLDivElement>(isRouteSelectorOpen, () =>
    setIsRouteSelectorOpen(false)
  );

  useEffect(() => {
    if (!isRouteSelectorOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsRouteSelectorOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isRouteSelectorOpen]);

  // Quick-glance fare & target-hit summary per POOH for the POOHTRAX selector Row 2 pills
  const routeGlanceMap = useMemo(() => {
    const map = new Map<string, { fare: number | null; isTargetHit: boolean; hitCabin?: CabinClass }>();
    const defaultGlanceCfg: BagPricingConfig = {
      checkedBags: 1,
      applyCardPerks: true,
      perks: bagPricingConfig.perks,
      fareTierFilter: 'all',
    };

    const getLatestLowForCabin = (r: Route, cabin: CabinClass): number | null => {
      if (isSeedRoute(r)) {
        return Number.isFinite(r.currentPrice) && r.currentPrice > 0 ? Math.round(r.currentPrice) : null;
      }
      const baseCabin = r.cabin || 'economy';
      const matching = vaultObservations
        .filter((obs) => {
          if (obs.mode !== 'live') return false;
          const matchesPooh =
            (r.poohtraxId && obs.poohtraxId === r.poohtraxId) ||
            (r.agentRouteId && obs.agentRouteId === r.agentRouteId) ||
            (!r.poohtraxId && !r.agentRouteId && obs.routeId === r.id);
          if (!matchesPooh) return false;
          return (obs.cabin || baseCabin) === cabin;
        })
        .sort((a, b) =>
          (a.observedAt || a.createdAt || '').localeCompare(b.observedAt || b.createdAt || '')
        );

      const latest = matching[matching.length - 1];
      if (!latest) return null;

      if (Array.isArray(latest.windowDateMatrix) && latest.windowDateMatrix.length > 0) {
        const fallbackFx = latest.fxToUsd ?? 0.7;
        const prices = latest.windowDateMatrix
          .map((e) => pickBestCandidateForDate(e, defaultGlanceCfg, r.currency, fallbackFx).pricing.totalPrice)
          .filter((v) => Number.isFinite(v) && v > 0);
        if (prices.length > 0) return Math.round(Math.min(...prices));
      }
      const adj = computeObservationBagAdjustedFare(latest, defaultGlanceCfg, r.currency);
      return Number.isFinite(adj.price) && adj.price > 0 ? Math.round(adj.price) : null;
    };

    for (const r of routes) {
      const targetEntries = Object.entries(r.targetFares || {}).filter(
        ([, val]) => typeof val === 'number' && Number.isFinite(val) && val > 0
      ) as [CabinClass, number][];

      // Check if any cabin with a saved target has hit target
      let hitCabin: CabinClass | undefined;
      let hitFare: number | null = null;
      for (const [cab, targetVal] of targetEntries) {
        const low = getLatestLowForCabin(r, cab);
        if (low !== null && low <= targetVal) {
          hitCabin = cab;
          hitFare = low;
          break;
        }
      }

      if (hitCabin && hitFare !== null) {
        map.set(r.id, { fare: hitFare, isTargetHit: true, hitCabin });
      } else {
        const primaryLow =
          getLatestLowForCabin(r, r.cabin || 'economy') ??
          (Number.isFinite(r.currentPrice) && r.currentPrice > 0 ? Math.round(r.currentPrice) : null);
        map.set(r.id, { fare: primaryLow, isTargetHit: false });
      }
    }
    return map;
  }, [routes, vaultObservations, bagPricingConfig.perks]);

  // Manage body scroll lock
  const isAnyModalOpen =
    isThemeModalOpen ||
    isSettingsModalOpen ||
    isFetchOverrideModalOpen ||
    isManualTrueUpModalOpen ||
    isUntrackModalOpen ||
    isValidationModalOpen ||
    isFlightRouterModalOpen ||
    isAddFlightModalOpen ||
    isFlightHistoryModalOpen ||
    isLivePullModalOpen ||
    isFlightSpecsModalOpen ||
    isBrunophesyInputsModalOpen ||
    isGAgentSyncModalOpen;

  useEffect(() => {
    document.body.classList.toggle('modal-open', isAnyModalOpen);
  }, [isAnyModalOpen]);

  // Light #2 Calculations: Exclude 🤖 G-Agent Poohs and 🌱 Seed from monthly 750-credit backup API capacity!
  const agentTripsCount = routes.filter((r) => r.trackingSource === 'agent').length;
  const apiTripsCount = routes.filter((r) => r.trackingSource !== 'agent' && !isSeedRoute(r)).length;
  const callsRemaining = Math.max(0, APP_CONFIG.MONTHLY_RECURRING_BACKUP_POOL - apiFetches);
  const maxMonitors = Math.max(1, Math.floor(callsRemaining / (2 * 30 + 14)));

  // Actions
  const handleSelectTheme = (themeId: ThemeId | 'random') => {
    let chosen: ThemeId;
    if (themeId === 'random') {
      const themesOnly = THEMES_LIST.filter((t) => !t.isRandom).map((t) => t.id as ThemeId);
      chosen = themesOnly[Math.floor(Math.random() * themesOnly.length)];
    } else {
      chosen = themeId;
    }
    setActiveTheme(chosen);

    if (themeTransitionTimeoutRef.current) {
      clearTimeout(themeTransitionTimeoutRef.current);
    }
    setActiveThemeTransition(`theme-swapping-${chosen}`);
    themeTransitionTimeoutRef.current = setTimeout(() => {
      setActiveThemeTransition('');
    }, 550);
  };

  const handleSaveSettings = (payload: SettingsSavePayload) => {
    setLockThreshold(payload.lockThreshold);
    setIsShieldEnabled(payload.isShieldEnabled);
    setSerpapiFetches(payload.serpapiFetches);
    setScrappaFetches(payload.scrappaFetches);
    setIgnavFetches(payload.ignavFetches);
    setGAgentPoohtraxId(payload.gAgentPoohtraxId);
    setGAgentGrottoId(payload.gAgentGrottoId);
    setBagPricingConfig((prev) => ({
      ...prev,
      perks: payload.airlineBagPerks,
    }));
    setIsSettingsModalOpen(false);
    setSettingsSheetsOnly(false);

    syncTelemetryToCloud({
      serpapiFetches: payload.serpapiFetches,
      scrappaFetches: payload.scrappaFetches,
      ignavFetches: payload.ignavFetches,
      isShieldEnabled: payload.isShieldEnabled,
      lockThreshold: payload.lockThreshold,
      gAgentPoohtraxId: payload.gAgentPoohtraxId,
      gAgentGrottoId: payload.gAgentGrottoId,
    });

    if (payload.gAgentPoohtraxId !== gAgentPoohtraxId) {
      pingGAgentSheet(payload.gAgentPoohtraxId, vaultObservations, true);
    }

    showToast(APP_CONFIG.TOAST_SETTINGS_SAVED);
  };

  const handleToggleDeveloperMode = (enabled: boolean) => {
    setIsDeveloperMode(enabled);
    if (enabled) {
      setRoutes((prev) => (prev.some((r) => isSeedRoute(r)) ? prev : [...prev, SEED_ROUTE]));
      setSelectedRouteId((prevId) => prevId || SEED_ROUTE.id);
      showToast("🛠️ Developer's Mode enabled — 🌱 Seed route & 🌀 Fauxrecast added");
    } else {
      const remaining = routes.filter((r) => !isSeedRoute(r));
      setRoutes(remaining);
      if (selectedRouteId === SEED_ROUTE_ID) {
        setSelectedRouteId(remaining.length > 0 ? remaining[0].id : null);
      }
      showToast("🛠️ Developer's Mode disabled — 🌱 Seed & 🌀 Fauxrecast removed");
    }
  };

  const handleUpdateFetches = (newCount: number) => {
    const clamped = Math.min(APP_CONFIG.SERPAPI_MONTHLY_LIMIT, Math.max(0, newCount));
    setSerpapiFetches(clamped);
    setIsFetchOverrideModalOpen(false);
    syncTelemetryToCloud({ serpapiFetches: clamped });
  };

  const handleLogManualFare = (spot: ManualPoohPayload) => {
    if (!activeRoute) return;

    const spotCabin = spot.cabin || activeCabin;
    const nowIso = new Date().toISOString();

    const newDataPoints = [...activeRoute.dataPoints];
    if (spotCabin === activeRoute.cabin && newDataPoints.length > 0) {
      newDataPoints[0] = spot.fare;
    }

    const observedDepDate = spot.observedDate || nowIso.split('T')[0];
    const newSpot: VerifiedSpot = {
      dayIndex: 0,
      price: spot.fare,
      date: observedDepDate,
      carrier: spot.carrier,
      note: spot.note,
      cabin: spotCabin,
    };

    const updatedSpots = [
      ...(activeRoute.verifiedSpots || []).filter(
        (s) => !(s.dayIndex === 0 && (s.cabin || activeRoute.cabin) === spotCabin)
      ),
      newSpot,
    ];

    const sanitizedNote = (spot.note || '').replace(/\|/g, '/').trim();
    const newLogItem = [
      '✍️ Manual TRAX',
      nowIso,
      spotCabin,
      spot.carrier.replace(/\|/g, '/').trim(),
      `$${spot.fare.toFixed(2)}`,
      observedDepDate,
      ...(sanitizedNote ? [sanitizedNote] : []),
    ]
      .join(' | ')
      .slice(0, 160);
    const nextLogs = [newLogItem, ...activeRoute.historyLog].slice(0, 20);

    const updatedRoute: Route = {
      ...activeRoute,
      currentPrice: spotCabin === activeRoute.cabin ? spot.fare : activeRoute.currentPrice,
      dataPoints: spotCabin === activeRoute.cabin ? newDataPoints : activeRoute.dataPoints,
      cabinAnchors: {
        ...(activeRoute.cabinAnchors || {}),
        [spotCabin]: Math.round(spot.fare),
      },
      historyLog: nextLogs,
      latestNote: spot.note
        ? `✍️ Manual TRAX (${spot.carrier}, $${Math.round(spot.fare)} ${activeRoute.currency}): ${spot.note}`
        : activeRoute.latestNote,
      verifiedSpots: updatedSpots,
      updatedAt: new Date().toISOString(),
    };

    setRoutes((prev) => prev.map((r) => (r.id === activeRoute.id ? updatedRoute : r)));
    if (spotCabin !== activeCabin) {
      setActiveCabin(spotCabin);
    }
    syncRouteToCloud(updatedRoute);
    setIsManualTrueUpModalOpen(false);
    showToast(`📌 Manual TRAX Logged (${spotCabin.toUpperCase()}): $${spot.fare.toFixed(2)} ${activeRoute.currency}`);
  };

  const handleUntrackRoute = () => {
    if (!selectedRouteId) return;
    const targetId = selectedRouteId;
    const untrackingSeed = targetId === SEED_ROUTE_ID;
    const remaining = routes.filter((r) => r.id !== targetId);
    setRoutes(remaining);
    setSelectedRouteId(remaining.length > 0 ? remaining[0].id : null);
    setIsUntrackModalOpen(false);
    if (untrackingSeed) {
      setIsDeveloperMode(false);
      showToast("🌱 Seed removed — Developer's Mode disabled.");
      return;
    }
    deleteCloudRoute(targetId).then((ok) => {
      if (ok) {
        markCloudSyncSuccess();
      } else {
        setDbStatus('disconnected');
        setLastDbSync('Untrack sync failed — Local Backup');
      }
    });
    showToast('🗑️ Route untracked and records purged.');
  };

  const handleAddRoute = (newRoute: Route) => {
    const stampedRoute: Route = {
      ...newRoute,
      trackingSource: 'api',
      customNamed: Boolean(newRoute.tag),
      updatedAt: new Date().toISOString(),
    };
    setRoutes((prev) => [...prev, stampedRoute]);
    setSelectedRouteId(stampedRoute.id);
    setActiveCabin(stampedRoute.cabin || 'economy');
    setIsAddFlightModalOpen(false);
    syncRouteToCloud(stampedRoute);
    showToast(
      `${APP_CONFIG.TOAST_FLIGHT_ADDED} (${stampedRoute.origin} ➔ ${stampedRoute.dest}) • Click "📋 Pending G-Agent" to copy spec!`
    );
  };

  const handleUpdateTargetFare = (cabin: CabinClass, fare: number | undefined) => {
    if (!activeRoute) return;
    const updatedTargets = { ...(activeRoute.targetFares || {}) };
    const updatedCelebrations: Partial<Record<CabinClass, boolean>> =
      typeof activeRoute.isTargetHitCelebrated === 'object' &&
      activeRoute.isTargetHitCelebrated !== null
        ? { ...activeRoute.isTargetHitCelebrated }
        : {};

    if (fare !== undefined) {
      updatedTargets[cabin] = fare;
      delete updatedCelebrations[cabin];
    } else {
      delete updatedTargets[cabin];
      delete updatedCelebrations[cabin];
    }

    const updatedRoute: Route = {
      ...activeRoute,
      targetFares: updatedTargets,
      isTargetHitCelebrated: updatedCelebrations,
      updatedAt: new Date().toISOString(),
    };

    setRoutes((prev) => prev.map((r) => (r.id === activeRoute.id ? updatedRoute : r)));
    syncRouteToCloud(updatedRoute);
    if (fare !== undefined) {
      showToast(`🎯 Target fare for ${cabin.toUpperCase()} set to $${fare} ${activeRoute.currency}`);
    }
  };

  const targetDatesSyncTimerRef = useRef<number | null>(null);

  const handleUpdateTargetDates = (dates: string[]) => {
    if (!activeRoute) return;
    const cleaned = Array.from(
      new Set(dates.map((d) => d.trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))
    ).sort();

    const updatedRoute: Route = {
      ...activeRoute,
      targetDates: cleaned.length > 0 ? cleaned : undefined,
      updatedAt: new Date().toISOString(),
    };

    setRoutes((prev) => prev.map((r) => (r.id === activeRoute.id ? updatedRoute : r)));

    if (targetDatesSyncTimerRef.current !== null) {
      window.clearTimeout(targetDatesSyncTimerRef.current);
    }
    targetDatesSyncTimerRef.current = window.setTimeout(() => {
      syncRouteToCloud(updatedRoute);
      targetDatesSyncTimerRef.current = null;
    }, 600);
  };

  const handleUpdatePlannedDates = (
    plannedDepDate: string | undefined,
    plannedRetDate: string | undefined
  ) => {
    if (!activeRoute) return;
    const isoRx = /^\d{4}-\d{2}-\d{2}$/;
    const cleanDep = plannedDepDate && isoRx.test(plannedDepDate) ? plannedDepDate : undefined;
    let cleanRet =
      activeRoute.tripType !== 'one-way' && plannedRetDate && isoRx.test(plannedRetDate)
        ? plannedRetDate
        : undefined;

    if (cleanDep && cleanRet && cleanRet <= cleanDep) {
      cleanRet = undefined;
    }

    const depChanged = cleanDep !== activeRoute.plannedDepDate;
    const retChanged = cleanRet !== activeRoute.plannedRetDate;
    if (!depChanged && !retChanged) return;

    const updatedRoute: Route = {
      ...activeRoute,
      plannedDepDate: cleanDep,
      plannedRetDate: cleanRet,
      updatedAt: new Date().toISOString(),
    };

    setRoutes((prev) => prev.map((r) => (r.id === activeRoute.id ? updatedRoute : r)));
    syncRouteToCloud(updatedRoute);

    const fmtShort = (iso: string) => {
      const [y, m, d] = iso.split('-').map(Number);
      return new Date(y, m - 1, d, 12, 0, 0).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });
    };

    if (depChanged) {
      showToast(
        cleanDep ? `🛫 Target departure set to ${fmtShort(cleanDep)}` : '🛫 Target departure cleared'
      );
    } else if (retChanged) {
      showToast(
        cleanRet ? `🛬 Target return set to ${fmtShort(cleanRet)}` : '🛬 Target return cleared'
      );
    }
  };

  const handleAutoAnchorTarget = (
    cabin: CabinClass,
    customFare?: number,
    percentile: number = 25
  ) => {
    if (!activeRoute) return;
    let targetVal = customFare;
    if (targetVal === undefined || !Number.isFinite(targetVal) || targetVal <= 0) {
      const effectivePrices = generateCabinSpecificTrajectory(activeRoute, cabin);
      const sorted = [...effectivePrices].sort((a, b) => a - b);
      targetVal = sorted[Math.floor(sorted.length * (percentile / 100))] || effectivePrices[0];
    }

    handleUpdateTargetFare(cabin, Math.round(targetVal));
    showToast(
      `🎯 Auto-anchored ${cabin.toUpperCase()} target to ${percentile}th percentile: $${Math.round(targetVal)} ${activeRoute.currency}`
    );
  };

  const handleResetZurgulate = (defaultCabin: CabinClass) => {
    if (!activeRoute) return;
    if (targetDatesSyncTimerRef.current !== null) {
      window.clearTimeout(targetDatesSyncTimerRef.current);
      targetDatesSyncTimerRef.current = null;
    }

    const updatedTargets = { ...(activeRoute.targetFares || {}) };
    const updatedCelebrations: Partial<Record<CabinClass, boolean>> =
      typeof activeRoute.isTargetHitCelebrated === 'object' &&
      activeRoute.isTargetHitCelebrated !== null
        ? { ...activeRoute.isTargetHitCelebrated }
        : {};

    const hadTarget =
      updatedTargets[activeCabin] !== undefined || updatedTargets[defaultCabin] !== undefined;
    const hadDates = Array.isArray(activeRoute.targetDates) && activeRoute.targetDates.length > 0;

    delete updatedTargets[activeCabin];
    delete updatedTargets[defaultCabin];
    delete updatedCelebrations[activeCabin];
    delete updatedCelebrations[defaultCabin];

    setActiveCabin(defaultCabin);

    if (hadTarget || hadDates) {
      const updatedRoute: Route = {
        ...activeRoute,
        targetFares: updatedTargets,
        isTargetHitCelebrated: updatedCelebrations,
        targetDates: undefined,
        updatedAt: new Date().toISOString(),
      };
      setRoutes((prev) => prev.map((r) => (r.id === activeRoute.id ? updatedRoute : r)));
      syncRouteToCloud(updatedRoute);
    }

    showToast(
      `🔫 Zurgulate reset to defaults (${CABIN_LABELS[defaultCabin]} • All Tiers • Window • 1 Bag • Card Perks ON)`
    );
  };

  const handleFauxrecast = () => {
    if (!activeRoute || !isSeedRoute(activeRoute)) {
      showToast('🌱 Fauxrecast only works on the Seed route.');
      return;
    }
    const scenario = generateMarketArchetypeScenario(activeRoute);
    const todayStr = new Date().toLocaleDateString('en-US', {
      month: '2-digit',
      day: '2-digit',
      year: '2-digit',
    });

    const carriers =
      activeRoute.airlines && activeRoute.airlines.length > 0
        ? activeRoute.airlines
        : ['DL', 'AC', 'UA', 'AA', 'JL'];
    const rndCarrier = carriers[Math.floor(Math.random() * carriers.length)];
    const rndFlight = Math.floor(Math.random() * 900) + 100;
    const eventSuffix = scenario.marketEventDescription
      ? ` [${scenario.marketEventDescription}]`
      : '';
    const newLogItem = `${todayStr} : ${rndCarrier} ${rndFlight} ($${scenario.currentPrice}.00 ${scenario.archetypeType.toUpperCase()})${eventSuffix}`;

    const updatedRoutes = routes.map((r) => {
      if (r.id === activeRoute.id) {
        const nextLogs = [newLogItem, ...r.historyLog];
        if (nextLogs.length > 6) nextLogs.pop();
        return {
          ...r,
          currentPrice: scenario.currentPrice,
          dataPoints: scenario.dataPoints,
          holidayDays: scenario.holidayDays,
          depDate: scenario.depDate,
          retDate: scenario.retDate,
          historyLog: nextLogs,
          latestNote: scenario.marketEventDescription || r.latestNote,
        };
      }
      return r;
    });

    setRoutes(updatedRoutes);
    showToast(`🌀 ${scenario.archetypeLabel} ($${scenario.currentPrice} ${activeRoute.currency})`);
  };

  // ============================================================================
  // ⚡ 3-API WATERFALL LIVE SPOT-CHECK EXECUTION (SerpApi -> Scrappa -> Ignav)
  // ============================================================================
  const handleExecuteLivePull = async () => {
    if (!activeRoute) return;
    setIsPullingLiveFare(true);

    try {
      const response = await fetch('/api/waterfall/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          buildWaterfallPayload(
            activeRoute,
            activeCabin,
            fullMarketCapture,
            preferredProvider,
            allowIgnavReserve,
            forceRefreshPull
          )
        ),
      });

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || `Server responded with ${response.status}`);
      }

      const result = await response.json();
      const rawItineraries: any[] = Array.isArray(result.data?.itineraries)
        ? result.data.itineraries
        : [];
      const resultMode: 'live' | 'fixture' = result.mode === 'live' ? 'live' : 'fixture';
      const usedProvider: ApiBackupProvider =
        result.provider === 'serpapi' || result.provider === 'scrappa' || result.provider === 'ignav'
          ? result.provider
          : 'serpapi';
      const wasCached = Boolean(result.cached);
      const rolloverFrom: string | undefined = result.rolloverFrom;
      const priceInsights = result.priceInsights;

      const priced = rawItineraries.filter(
        (itn) => typeof itn?.price?.amount === 'number' && itn.price.amount > 0
      );

      if (priced.length === 0) {
        showToast(
          `⚠️ No priced flights returned by ${usedProvider.toUpperCase()} for this route and date.`
        );
        return;
      }

      const getStops = (leg: any) => Math.max(0, (leg?.segments?.length || 1) - 1);

      const sortOffersAsc = (list: any[]) =>
        [...list].sort((a, b) => {
          const diff = Number(a.price.amount) - Number(b.price.amount);
          if (diff !== 0) return diff;
          const aVer = a.price?.status === 'verified' ? 0 : 1;
          const bVer = b.price?.status === 'verified' ? 0 : 1;
          return aVer - bVer;
        });

      const extractSummariesAndStats = (sortedPool: any[]) => {
        const topOffers: OfferSummary[] = sortedPool.slice(0, 5).map((itn, idx) => {
          const firstSeg = itn.outbound?.segments?.[0] || {};
          const offerCurrency: CurrencyType =
            itn.price?.currency === 'CAD' ? 'CAD' : activeRoute.currency;
          return {
            rank: idx + 1,
            ignavId: String(itn.ignav_id || `itn_${Date.now()}_${idx}`),
            amount: Number(itn.price.amount),
            currency: offerCurrency,
            carrierCode: String(firstSeg.marketing_carrier_code || activeRoute.airlines?.[0] || 'XX'),
            flightNumber: String(firstSeg.flight_number || '0'),
            operatingCarrier: String(
              itn.outbound?.carrier || firstSeg.operating_carrier_name || 'Commercial Airline'
            ),
            stops: getStops(itn.outbound),
            durationMinutes: Number(itn.outbound?.duration_minutes) || 0,
            departureTimeLocal: String(
              firstSeg.departure_time_local || `${activeRoute.depDate}T08:00:00`
            ),
            ...(itn.return
              ? {
                  returnCarrier: String(itn.return.carrier || ''),
                  returnStops: getStops(itn.return),
                  returnDurationMinutes: Number(itn.return.duration_minutes) || 0,
                }
              : {}),
            hasMixedCarriers: Boolean(itn.has_mixed_carriers),
          };
        });

        const allAmounts = sortedPool.map((itn) => Number(itn.price.amount));
        const midIdx = Math.floor(allAmounts.length / 2);
        const medianFare =
          allAmounts.length % 2 === 1
            ? allAmounts[midIdx]
            : Math.round(((allAmounts[midIdx - 1] + allAmounts[midIdx]) / 2) * 100) / 100;
        const nonstopOffers = sortedPool.filter((itn) => getStops(itn.outbound) === 0);
        const carriersObserved = Array.from(
          new Set(
            sortedPool
              .map((itn) =>
                String(itn.outbound?.segments?.[0]?.marketing_carrier_code || '').toUpperCase()
              )
              .filter(Boolean)
          )
        ).slice(0, 15);

        const marketStats: MarketStats = {
          offerCount: sortedPool.length,
          minFare: allAmounts[0],
          medianFare,
          maxFare: allAmounts[allAmounts.length - 1],
          nonstopMinFare: nonstopOffers.length > 0 ? Number(nonstopOffers[0].price.amount) : null,
          carriersObserved,
        };

        return { topOffers, marketStats, bestOffer: topOffers[0] };
      };

      const fullSorted = sortOffersAsc(priced);
      const fullMarketExtract = extractSummariesAndStats(fullSorted);

      const maxStopsAllowed =
        activeRoute.stopFilter === 'nonstop'
          ? 0
          : activeRoute.stopFilter === '1stop'
          ? 1
          : Number.POSITIVE_INFINITY;

      const stopMatched = priced.filter((itn) => {
        const outStops = getStops(itn.outbound);
        const retStops = itn.return ? getStops(itn.return) : 0;
        return outStops <= maxStopsAllowed && retStops <= maxStopsAllowed;
      });
      let basePool = stopMatched.length > 0 ? stopMatched : priced;

      let filterFallbackNotice = '';
      if (stopMatched.length === 0 && maxStopsAllowed < Number.POSITIVE_INFINITY) {
        filterFallbackNotice = ' (no stop-filter match — showing lowest available)';
      }

      if (activeRoute.excludedAirlines && activeRoute.excludedAirlines.length > 0) {
        const exclSet = new Set(activeRoute.excludedAirlines.map((a) => a.toUpperCase()));
        const nonExcluded = basePool.filter((itn) => {
          const code = String(
            itn.outbound?.segments?.[0]?.marketing_carrier_code || ''
          ).toUpperCase();
          return !exclSet.has(code);
        });
        if (nonExcluded.length > 0) basePool = nonExcluded;
      }

      let candidatePool = basePool;
      if (activeRoute.airlines && activeRoute.airlines.length > 0) {
        const prefSet = new Set(activeRoute.airlines.map((a) => a.toUpperCase()));
        const airlineMatched = basePool.filter((itn) => {
          const code = String(
            itn.outbound?.segments?.[0]?.marketing_carrier_code || ''
          ).toUpperCase();
          return prefSet.has(code);
        });
        if (airlineMatched.length > 0) candidatePool = airlineMatched;
        else filterFallbackNotice = ' (no preferred carrier match — showing lowest available)';
      }

      const lensSorted = sortOffersAsc(candidatePool);
      const lensExtract = extractSummariesAndStats(lensSorted);

      const archiveExtract = fullMarketCapture ? fullMarketExtract : lensExtract;
      const archiveBest = archiveExtract.bestOffer;
      const lensBest = lensExtract.bestOffer;
      const observedFare = lensBest.amount;

      const effPoints = generateCabinSpecificTrajectory(activeRoute, activeCabin);
      const predictedFare = effPoints[0] || activeRoute.currentPrice;
      const archiveDelta = Math.round((archiveBest.amount - predictedFare) * 100) / 100;
      const lensDelta = Math.round((observedFare - predictedFare) * 100) / 100;

      const depDateObj = new Date(activeRoute.depDate);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const daysToDep = Math.max(0, Math.ceil((depDateObj.getTime() - today.getTime()) / 86400000));
      const dayOfWeek = isNaN(depDateObj.getDay()) ? 3 : depDateObj.getDay();
      const observedAtIso = String(result.data?.observed_at || new Date().toISOString());

      const typicalLowUsd = Array.isArray(priceInsights?.typical_price_range)
        ? Number(priceInsights.typical_price_range[0]) || undefined
        : undefined;
      const typicalHighUsd = Array.isArray(priceInsights?.typical_price_range)
        ? Number(priceInsights.typical_price_range[1]) || undefined
        : undefined;

      const activeIsSeed = isSeedRoute(activeRoute);
      let saveResult: { syncedToCloud: boolean } | null = null;

      if (!activeIsSeed) {
        const res = await saveMarketObservation({
          routeId: activeRoute.id,
          origin: activeRoute.origin,
          dest: activeRoute.dest,
          depDate: activeRoute.depDate,
          retDate: activeRoute.retDate || undefined,
          cabin: activeCabin,
          pax: parseInt(String(activeRoute.pax), 10) || 1,
          stopFilter: fullMarketCapture ? 'any' : activeRoute.stopFilter,
          observedLowestFare: archiveBest.amount,
          currency: activeRoute.currency,
          carrierCode: archiveBest.carrierCode,
          flightNumber: archiveBest.flightNumber,
          operatingCarrier: archiveBest.operatingCarrier,
          stops: archiveBest.stops,
          durationMinutes: archiveBest.durationMinutes,
          departureTimeLocal: archiveBest.departureTimeLocal,
          ignavId: archiveBest.ignavId,
          enginePredictedFare: predictedFare,
          predictionDelta: archiveDelta,
          daysToDeparture: daysToDep,
          dayOfWeek,
          isHoliday: activeRoute.holidayDays ? activeRoute.holidayDays.length > 0 : false,
          observedAt: observedAtIso,
          mode: resultMode,
          provider: usedProvider,
          cached: wasCached,
          topOffers: archiveExtract.topOffers,
          marketStats: archiveExtract.marketStats,
          ...(typicalLowUsd ? { typicalLowUsd } : {}),
          ...(typicalHighUsd ? { typicalHighUsd } : {}),
          ...(priceInsights?.price_level ? { priceLevel: String(priceInsights.price_level) } : {}),
        });
        saveResult = res;

        setVaultObservations((prev) => [
          res.record,
          ...prev.filter((o) => o.id !== res.record.id),
        ]);
      }

      const todayStr = new Date().toLocaleDateString('en-US', {
        month: '2-digit',
        day: '2-digit',
        year: '2-digit',
      });
      const provTag = usedProvider.toUpperCase();
      const modeBadge =
        resultMode === 'live'
          ? wasCached
            ? `${provTag} Cached`
            : `${provTag} Live`
          : wasCached
            ? `${provTag} Sandbox Cached`
            : `${provTag} Sandbox`;
      const newLogItem = `${todayStr} : ${lensBest.carrierCode} ${lensBest.flightNumber} ($${observedFare.toFixed(2)} ${activeCabin.toUpperCase()} ${modeBadge})`;

      const isPrimaryCabin = activeCabin === activeRoute.cabin;
      const updatedDataPoints = [...activeRoute.dataPoints];
      if (isPrimaryCabin) {
        updatedDataPoints[0] = Math.round(observedFare);
      }

      const newSpot: VerifiedSpot = {
        dayIndex: 0,
        price: observedFare,
        date: activeRoute.depDate,
        carrier: `${lensBest.carrierCode} ${lensBest.flightNumber}`,
        note: `${modeBadge} (Δ ${lensDelta > 0 ? '+' : ''}$${lensDelta})`,
        leg: 'outbound',
        cabin: activeCabin,
      };
      const updatedSpots = [
        ...(activeRoute.verifiedSpots || []).filter(
          (s) => !(s.dayIndex === 0 && (s.cabin || activeRoute.cabin) === activeCabin)
        ),
        newSpot,
      ];

      const nextLogs = [newLogItem, ...(activeRoute.historyLog || [])];
      if (nextLogs.length > 6) nextLogs.pop();

      const updatedRoute: Route = {
        ...activeRoute,
        currentPrice: isPrimaryCabin ? Math.round(observedFare) : activeRoute.currentPrice,
        dataPoints: updatedDataPoints,
        cabinAnchors: {
          ...(activeRoute.cabinAnchors || {}),
          [activeCabin]: Math.round(observedFare),
        },
        historyLog: nextLogs,
        verifiedSpots: updatedSpots,
        latestTopOffers: lensExtract.topOffers,
        latestMarketStats: fullMarketCapture ? fullMarketExtract.marketStats : lensExtract.marketStats,
        latestPullAt: observedAtIso,
        latestNote: `Verified ${activeCabin} fare $${observedFare} via ${lensBest.carrierCode} ${lensBest.flightNumber} [${modeBadge}]`,
        updatedAt: new Date().toISOString(),
      };

      setRoutes((prev) => prev.map((r) => (r.id === activeRoute.id ? updatedRoute : r)));
      await syncRouteToCloud(updatedRoute);

      // Increment ONLY the executed provider's counter on uncached live HTTP 200 calls
      if (resultMode === 'live' && !wasCached) {
        if (usedProvider === 'serpapi') {
          const next = serpapiFetches + 1;
          setSerpapiFetches(next);
          await syncTelemetryToCloud({ serpapiFetches: next });
        } else if (usedProvider === 'scrappa') {
          const next = scrappaFetches + 1;
          setScrappaFetches(next);
          await syncTelemetryToCloud({ scrappaFetches: next });
        } else if (usedProvider === 'ignav') {
          const next = ignavFetches + 1;
          setIgnavFetches(next);
          await syncTelemetryToCloud({ ignavFetches: next });
        }
      }

      if (!activeIsSeed) {
        if (saveResult?.syncedToCloud) {
          setArchiveCount((prev) => (prev !== null ? prev + 1 : 1));
          markCloudSyncSuccess();
        } else {
          setDbStatus('disconnected');
          setLastDbSync('Cloud write failed — Local Backup');
        }
      }

      const creditNote =
        resultMode === 'live' && !wasCached ? `1 ${provTag} Credit` : '0 Credits';
      const rolloverNote = rolloverFrom
        ? ` (Rolled over from ${rolloverFrom.toUpperCase()})`
        : '';
      const vaultNote = activeIsSeed
        ? '🌱 Seed test (not archived to Scrooge Grotto)'
        : saveResult?.syncedToCloud
          ? `Archived to Scrooge Grotto!`
          : '⚠️ Local backup only';

      showToast(
        `⚡ ${modeBadge}: $${observedFare.toFixed(2)} (${lensBest.carrierCode} ${lensBest.flightNumber}) • ${creditNote}${rolloverNote} • ${vaultNote}${filterFallbackNotice}`
      );
    } catch (err: any) {
      console.error('[Live Pull Error]:', err);
      showToast(`❌ Pull Error: ${err.message || 'Could not retrieve market fare'}`);
    } finally {
      setIsPullingLiveFare(false);
      setIsLivePullModalOpen(false);
    }
  };

  // CSV Export with Verified Spots & Notes
  const handleExportCSV = () => {
    if (!activeRoute) return;
    const headers = [
      'Day',
      'Date',
      'Price',
      'Currency',
      'Origin',
      'Destination',
      'TripType',
      'Passengers',
      'Cabin',
      'StopFilter',
      'VerifiedSpot',
      'ObservationNotes',
    ];

    const baseDate = new Date();
    const rows = activeRoute.dataPoints.map((price, idx) => {
      const d = new Date(baseDate);
      d.setDate(d.getDate() + idx);
      const dateStr = d.toISOString().split('T')[0];

      const matchingSpot = activeRoute.verifiedSpots?.find((s) => s.dayIndex === idx);
      const isVerified = matchingSpot ? `Yes (${matchingSpot.carrier || 'Verified'})` : 'Synthetic Flux';
      const cleanNote = matchingSpot?.note
        ? matchingSpot.note.replace(/"/g, '""')
        : idx === 0 && activeRoute.latestNote
        ? activeRoute.latestNote.replace(/"/g, '""')
        : '';

      return [
        idx + 1,
        dateStr,
        price.toFixed(2),
        activeRoute.currency,
        activeRoute.origin,
        activeRoute.dest,
        activeRoute.tripType,
        activeRoute.pax,
        activeRoute.cabin,
        activeRoute.stopFilter,
        `"${isVerified}"`,
        `"${cleanNote}"`,
      ].join(',');
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `faretasmic_${activeRoute.origin}_${activeRoute.dest}_trajectory.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    showToast('📥 EXPORT CSV: Verified Trajectory downloaded');
  };

  const handleFireRouterStub = (targetName: string) => {
    showToast(`🔗 Link routing to ${targetName} staged for API Phase`);
  };

  return (
    <>
      <Toast toasts={toasts} activeToastStyle={activeToastStyle} />

      {activeThemeTransition && (
        <div
          className={`theme-transition-stage ${activeThemeTransition}`}
          aria-hidden="true"
        />
      )}

      <div className={`app-container ${activeDashboardFx}`}>
        {/* Mission Control 2-Row Frozen Header System */}
        <Header
          apiFetches={apiFetches}
          serpapiFetches={serpapiFetches}
          scrappaFetches={scrappaFetches}
          ignavFetches={ignavFetches}
          maxFetches={APP_CONFIG.MONTHLY_RECURRING_BACKUP_POOL}
          isShieldEnabled={isShieldEnabled}
          lockThreshold={lockThreshold}
          onOpenVault={() => {
            setHistoryModalInitialTab('vault');
            setIsFlightHistoryModalOpen(true);
          }}
          onOpenFareLadders={() => setIsFareLaddersModalOpen(true)}
          onOpenGAgentSync={() => {
            setGAgentModalInitialTab('poohtrax');
            setIsGAgentSyncModalOpen(true);
          }}
          onOpenTheme={() => setIsThemeModalOpen(true)}
          onOpenSettings={() => {
            setSettingsSheetsOnly(false);
            setIsSettingsModalOpen(true);
          }}
          onShuffleQA={handleFauxrecast}
          onAddFlight={() => setIsAddFlightModalOpen(true)}
          hasActiveRoute={!!activeRoute}
          isDeveloperMode={isDeveloperMode}
          isActiveRouteSeed={isSeedRoute(activeRoute)}
          activeTripsCount={routes.filter((r) => !isSeedRoute(r)).length}
          {...(() => {
            const activeNonSeed = routes.filter((r) => !isSeedRoute(r));
            const activeKeys = new Set<string>();
            activeNonSeed.forEach((r) => {
              if (r.poohtraxId) activeKeys.add(r.poohtraxId);
              if (r.agentRouteId) activeKeys.add(r.agentRouteId);
              if (r.id) activeKeys.add(r.id);
            });
            const countQuotes = (o: (typeof vaultObservations)[number]) =>
              o.marketStats?.offerCount || o.windowDateMatrix?.length || o.topOffers?.length || 1;
            const activeObs = vaultObservations.filter(
              (o) =>
                !o.archivedAt &&
                o.sourceSheet !== 'scrooge_grotto' &&
                ((o.poohtraxId && activeKeys.has(o.poohtraxId)) ||
                  (o.agentRouteId && activeKeys.has(o.agentRouteId)) ||
                  (o.routeId && activeKeys.has(o.routeId)))
            );
            const scroogedObs = vaultObservations.filter((o) =>
              Boolean(o.archivedAt || o.sourceSheet === 'scrooge_grotto')
            );
            const scroogedTripsCount = new Set(
              scroogedObs.map((o) => o.poohtraxId || o.routeId || o.agentRouteId || o.id)
            ).size;
            return {
              activePoohPullsCount: activeObs.length,
              activePoohQuotesCount: activeObs.reduce((sum, o) => sum + countQuotes(o), 0),
              scroogedTripsCount,
              scroogedPullsCount: scroogedObs.length,
              scroogedQuotesCount: scroogedObs.reduce((sum, o) => sum + countQuotes(o), 0),
            };
          })()}
          agentTripsCount={agentTripsCount}
          apiTripsCount={apiTripsCount}
          maxMonitors={maxMonitors}
          dbStatus={dbStatus}
          lastDbSync={lastDbSync}
          archiveCount={archiveCount}
          tronminalSynced={tronminalSynced}
          onSyncCloud={() => hydrateFromFirestore(true)}
          gAgentHealth={gAgentHealth}
          waterfallStatus={waterfallStatus}
        />

        {/* Main Split Architecture */}
        <div className="main-grid">
          {/* Left Column: Controls, Target Box & Oracle */}
          <div className="left-col" style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
            <div className="panel" id="ui-panel-poohtrax">
              <div
                className="panel-title"
                style={{
                  textAlign: 'center',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                <span>✈️</span>
                <span>POOHTRAX</span>
                <span style={{ display: 'inline-block', transform: 'scaleX(-1)' }}>✈️</span>
              </div>

              {/* Custom Select: Active Monitors */}
              {(() => {
                const formatWindow = (r: Route) => {
                  if (r.travelWindow) return r.travelWindow;
                  const fmt = (iso?: string) =>
                    iso
                      ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : '';
                  const d1 = fmt(r.depDate);
                  const d2 = fmt(r.retDate);
                  if (r.tripType !== 'one-way' && d1 && d2) return `${d1} – ${d2}`;
                  return d1 || 'Flexible Window';
                };
                const renderRouteLines = (r: Route) => {
                  const isDevSeed = isSeedRoute(r);
                  const glance = routeGlanceMap.get(r.id);
                  return (
                    <span className="poohtrax-select-lines">
                      <span className="poohtrax-select-line1">
                        {isDevSeed ? (
                          <span className="poohtrax-id-badge poohtrax-id-badge-dev">
                            🐻 POOH-DEV
                          </span>
                        ) : (
                          (r.poohtraxId || r.trackingSource === 'agent') && (
                            <span className="poohtrax-id-badge">
                              🐻 {r.poohtraxId || 'G-Agent'}
                            </span>
                          )
                        )}
                        <span className="poohtrax-trip-name">{r.tag}</span>
                      </span>
                      <span className="poohtrax-select-line2">
                        {glance?.isTargetHit && glance.fare !== null ? (
                          <span
                            className="poohtrax-glance-pill is-hit"
                            title={`Target Hit${glance.hitCabin ? ` (${CABIN_LABELS[glance.hitCabin]})` : ''}: $${glance.fare} ${r.currency}`}
                          >
                            🎯 ${glance.fare} HIT
                          </span>
                        ) : glance?.fare !== null && glance?.fare !== undefined ? (
                          <span
                            className="poohtrax-glance-pill"
                            title={`Latest low (1 bag + perks): $${glance.fare} ${r.currency}`}
                          >
                            ${glance.fare}
                          </span>
                        ) : null}
                        <span className="poohtrax-window-pill">📅 {formatWindow(r)}</span>
                      </span>
                    </span>
                  );
                };
                return (
                  <div
                    ref={routeSelectorRef}
                    className={`custom-select ${isRouteSelectorOpen ? 'open' : ''}`}
                    id="cs-active-monitor"
                  >
                    <div
                      className="custom-select-trigger custom-select-trigger-centered"
                      onClick={() => setIsRouteSelectorOpen(!isRouteSelectorOpen)}
                    >
                      <span className="c-text">
                        {activeRoute
                          ? renderRouteLines(activeRoute)
                          : APP_CONFIG.PLACEHOLDER_SELECT_ROUTE}
                      </span>
                      <span className="c-arrow">▼</span>
                    </div>

                    {isRouteSelectorOpen && (
                      <div className="custom-select-options" style={{ display: 'block' }}>
                        <div
                          className="custom-option poohtrax-placeholder-option"
                          aria-disabled="true"
                          style={{ textAlign: 'center' }}
                        >
                          {APP_CONFIG.PLACEHOLDER_SELECT_ROUTE}
                        </div>
                        {routes.map((r) => (
                          <div
                            key={r.id}
                            className={`custom-option ${selectedRouteId === r.id ? 'selected' : ''}`}
                            style={{ textAlign: 'center' }}
                            onClick={() => {
                              setSelectedRouteId(r.id);
                              setIsRouteSelectorOpen(false);
                            }}
                          >
                            {renderRouteLines(r)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {activeRoute && (
              <div className="details-wrapper flight-info-window-container" id="flight-info-container">
                <ItineraryDetails
                  route={activeRoute}
                  activeCabin={activeCabin}
                  availableCabins={availableCabins}
                  displayHorizon={activeEffectiveHorizon}
                  windowIsoDates={(() => {
                    if (isSeedRoute(activeRoute)) return undefined;
                    const baseCabin = activeRoute.cabin || 'economy';
                    const matching = vaultObservations
                      .filter((obs) => {
                        if (obs.mode !== 'live') return false;
                        const matchesPooh =
                          (activeRoute.poohtraxId && obs.poohtraxId === activeRoute.poohtraxId) ||
                          (activeRoute.agentRouteId && obs.agentRouteId === activeRoute.agentRouteId) ||
                          (!activeRoute.poohtraxId &&
                            !activeRoute.agentRouteId &&
                            obs.routeId === activeRoute.id);
                        return matchesPooh && (obs.cabin || baseCabin) === activeCabin;
                      })
                      .sort((a, b) =>
                        (a.observedAt || a.createdAt || '').localeCompare(b.observedAt || b.createdAt || '')
                      );
                    const latestWithMatrix = [...matching]
                      .reverse()
                      .find((o) => Array.isArray(o.windowDateMatrix) && o.windowDateMatrix.length > 0);
                    if (!latestWithMatrix?.windowDateMatrix) return undefined;
                    return Array.from(
                      new Set(latestWithMatrix.windowDateMatrix.map((e) => e.depDate).filter(Boolean))
                    ).sort();
                  })()}
                  onCabinChange={setActiveCabin}
                  onUpdatePlannedDates={handleUpdatePlannedDates}
                  onOpenFlightHistory={() => {
                    setHistoryModalInitialTab('audit');
                    setIsFlightHistoryModalOpen(true);
                  }}
                  flightHistoryCount={buildPoohTraxLog(activeRoute, vaultObservations).length}
                  onTriggerLivePull={
                    isDeveloperMode ||
                    isSeedRoute(activeRoute) ||
                    activeRoute.trackingSource !== 'agent' ||
                    !(
                      gAgentHealth &&
                      gAgentHealth.sheetId &&
                      gAgentHealth.status !== 'unlinked' &&
                      gAgentHealth.status !== 'offline'
                    )
                      ? handleOpenLivePullModal
                      : undefined
                  }
                  onOpenManualTrueUp={() => setIsManualTrueUpModalOpen(true)}
                  onOpenFlightSpecs={() => setIsFlightSpecsModalOpen(true)}
                  onRenameRoute={handleRenameRoute}
                  onCopySuccess={(msg) => showToast(msg)}
                />
              </div>
            )}

            {activeRoute && (
              <TargetSurveillanceBox
                route={activeRoute}
                activeCabin={activeCabin}
                availableCabins={availableCabins}
                displayHorizon={activeEffectiveHorizon}
                vaultObservations={vaultObservations}
                bagPricingConfig={bagPricingConfig}
                onCabinChange={setActiveCabin}
                onUpdateTargetFare={handleUpdateTargetFare}
                onUpdateTargetDates={handleUpdateTargetDates}
                onAutoAnchorTarget={handleAutoAnchorTarget}
                onResetAll={handleResetZurgulate}
              />
            )}
          </div>

          {/* Right Column: Oracle & Trajectory */}
          <div className="right-col" style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
            {!activeRoute ? (
              <div id="empty-state-canvas">
                <h1 id="ui-empty-title">{APP_CONFIG.EMPTY_STATE_TITLE}</h1>
                <p id="ui-empty-subtitle">{APP_CONFIG.EMPTY_STATE_SUBTITLE}</p>
                <button
                  className="primary-btn"
                  id="ui-btn-add-flight-empty"
                  onClick={() => setIsAddFlightModalOpen(true)}
                >
                  {APP_CONFIG.BTN_ADD_FLIGHT_EMPTY}
                </button>
              </div>
            ) : (
              <div id="active-dashboard-canvas" style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                {/* 1. Brunophesy Predictive Oracle (Horizontal 50/50 on Wide Screens) */}
                <OraclePanel
                  route={activeRoute}
                  activeCabin={activeCabin}
                  vaultObservations={vaultObservations}
                  onOpenInputsModal={() => setIsBrunophesyInputsModalOpen(true)}
                />

                {/* 2. Tikimetry Price Chart (Tikiality + Grottolytics) */}
                <div className="tikimetry-chart-container" id="tikimetry-container">
                  <PriceChart
                    route={activeRoute}
                    selectedCabin={activeCabin}
                    availableCabins={availableCabins}
                    onSelectCabin={setActiveCabin}
                    vaultObservations={vaultObservations}
                    bagPricingConfig={bagPricingConfig}
                    onChangeCheckedBags={handleChangeCheckedBags}
                    onToggleCardPerks={handleToggleCardPerks}
                    onChangeFareTierFilter={handleChangeFareTierFilter}
                    activeTheme={activeTheme}
                  />
                </div>

                <div className="action-btn-row">
                  <button
                    className="secondary-btn"
                    id="ui-btn-book-search"
                    style={{ background: 'var(--success)', color: 'var(--bg-base)' }}
                    onClick={() => setIsFlightRouterModalOpen(true)}
                  >
                    {APP_CONFIG.BTN_BOOK_SEARCH}
                  </button>
                  <button
                    className="secondary-btn"
                    id="ui-btn-export-csv"
                    onClick={handleExportCSV}
                  >
                    {APP_CONFIG.BTN_EXPORT_CSV}
                  </button>
                  <button
                    className="secondary-btn"
                    id="ui-btn-untrack"
                    style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
                    onClick={() => setIsUntrackModalOpen(true)}
                  >
                    {APP_CONFIG.BTN_UNTRACK}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modals */}
      <GAgentSyncModal
        isOpen={isGAgentSyncModalOpen}
        initialTab={gAgentModalInitialTab}
        poohtraxSheetId={gAgentPoohtraxId}
        grottoSheetId={gAgentGrottoId}
        routes={routes}
        vaultObservations={vaultObservations}
        lastGAgentSyncAt={lastGAgentSyncAt}
        lastArchiveAuditAt={lastArchiveAuditAt}
        onClose={() => setIsGAgentSyncModalOpen(false)}
        onOpenSettings={() => {
          setSettingsSheetsOnly(true);
          setIsSettingsModalOpen(true);
        }}
        onCommitPoohtraxSync={handleCommitPoohtraxSync}
        onCommitArchiveReconcile={handleCommitArchiveReconcile}
        onCopySuccess={(msg) => showToast(msg)}
      />

      <ThemeModal
        isOpen={isThemeModalOpen}
        activeTheme={activeTheme}
        activeToastStyle={activeToastStyle}
        onSelectTheme={handleSelectTheme}
        onSelectToastStyle={handleSelectToastStyle}
        onClose={() => setIsThemeModalOpen(false)}
      />

      <FareLaddersModal
        isOpen={isFareLaddersModalOpen}
        preferredCarrierCode={
          activeRoute?.airlines?.[0]?.trim().slice(0, 2) ||
          vaultObservations.find(
            (o) =>
              activeRoute &&
              ((activeRoute.poohtraxId && o.poohtraxId === activeRoute.poohtraxId) ||
                o.routeId === activeRoute.id)
          )?.carrierCode
        }
        activeTheme={activeTheme}
        onClose={() => setIsFareLaddersModalOpen(false)}
      />

      <SettingsModal
        isOpen={isSettingsModalOpen}
        sheetsOnly={settingsSheetsOnly}
        serpapiFetches={serpapiFetches}
        scrappaFetches={scrappaFetches}
        ignavFetches={ignavFetches}
        lastMonthlyResetYm={lastMonthlyResetYm}
        maxFetches={APP_CONFIG.MONTHLY_RECURRING_BACKUP_POOL}
        isShieldEnabled={isShieldEnabled}
        lockThreshold={lockThreshold}
        gAgentPoohtraxId={gAgentPoohtraxId}
        gAgentGrottoId={gAgentGrottoId}
        airlineBagPerks={bagPricingConfig.perks}
        isDeveloperMode={isDeveloperMode}
        onToggleDeveloperMode={handleToggleDeveloperMode}
        waterfallStatus={waterfallStatus}
        onSave={handleSaveSettings}
        onOpenOverride={() => setIsFetchOverrideModalOpen(true)}
        onClose={() => {
          setIsSettingsModalOpen(false);
          setSettingsSheetsOnly(false);
        }}
        onCopySuccess={(msg) => showToast(msg)}
      />

      <FetchOverrideModal
        isOpen={isFetchOverrideModalOpen}
        currentFetches={serpapiFetches}
        onUpdate={handleUpdateFetches}
        onClose={() => setIsFetchOverrideModalOpen(false)}
      />

      <ManualTrueUpModal
        isOpen={isManualTrueUpModalOpen}
        route={activeRoute}
        activeCabin={activeCabin}
        vaultObservations={vaultObservations}
        onLogManualFare={handleLogManualFare}
        onClose={() => setIsManualTrueUpModalOpen(false)}
      />

      <UntrackConfirmModal
        isOpen={isUntrackModalOpen}
        onConfirm={handleUntrackRoute}
        onClose={() => setIsUntrackModalOpen(false)}
      />

      <ValidationErrorModal
        isOpen={isValidationModalOpen}
        onClose={() => setIsValidationModalOpen(false)}
      />

      <FlightRouterModal
        isOpen={isFlightRouterModalOpen}
        route={activeRoute}
        onFireRouterStub={handleFireRouterStub}
        onClose={() => setIsFlightRouterModalOpen(false)}
      />

      <AddFlightModal
        isOpen={isAddFlightModalOpen}
        onAddRoute={handleAddRoute}
        onValidationError={() => setIsValidationModalOpen(true)}
        onClose={() => setIsAddFlightModalOpen(false)}
      />

      <FlightHistoryModal
        isOpen={isFlightHistoryModalOpen}
        route={activeRoute}
        activeCabin={activeCabin}
        initialTab={historyModalInitialTab}
        vaultObservations={vaultObservations}
        onRefreshVault={() => hydrateFromFirestore(false)}
        onOpenArchiveReconcile={() => {
          setGAgentModalInitialTab('archive');
          setIsGAgentSyncModalOpen(true);
        }}
        onClose={() => setIsFlightHistoryModalOpen(false)}
      />

      {activeRoute && isFlightSpecsModalOpen && (
        <FlightSpecsModal
          route={activeRoute}
          activeCabin={activeCabin}
          availableCabins={availableCabins}
          displayHorizon={activeEffectiveHorizon}
          vaultObservations={vaultObservations}
          bagPricingConfig={bagPricingConfig}
          onRenameRoute={handleRenameRoute}
          onCopySuccess={(msg) => showToast(msg)}
          onClose={() => setIsFlightSpecsModalOpen(false)}
        />
      )}

      {activeRoute && isBrunophesyInputsModalOpen && (
        <BrunophesyInputsModal
          route={activeRoute}
          activeCabin={activeCabin}
          vaultObservations={vaultObservations}
          onClose={() => setIsBrunophesyInputsModalOpen(false)}
        />
      )}

      {activeRoute && (
        <LivePullConfirmModal
          isOpen={isLivePullModalOpen}
          route={activeRoute}
          activeCabin={activeCabin}
          serpapiFetches={serpapiFetches}
          scrappaFetches={scrappaFetches}
          ignavFetches={ignavFetches}
          maxFetches={APP_CONFIG.MONTHLY_RECURRING_BACKUP_POOL}
          isShieldEnabled={isShieldEnabled}
          lockThreshold={lockThreshold}
          isLoading={isPullingLiveFare}
          waterfallStatus={waterfallStatus}
          preferredProvider={preferredProvider}
          onChangePreferredProvider={handleChangePreferredProvider}
          allowIgnavReserve={allowIgnavReserve}
          onToggleAllowIgnavReserve={handleToggleAllowIgnavReserve}
          cacheInfo={livePullCacheInfo}
          forceRefresh={forceRefreshPull}
          onToggleForceRefresh={setForceRefreshPull}
          fullMarketCapture={fullMarketCapture}
          onToggleFullMarketCapture={handleToggleFullMarketCapture}
          onConfirm={handleExecuteLivePull}
          onClose={() => setIsLivePullModalOpen(false)}
        />
      )}
    </>
  );
};
