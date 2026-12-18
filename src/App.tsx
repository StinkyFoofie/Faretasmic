import React, { useState, useEffect, useRef } from 'react';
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
import { SettingsModal } from './components/Modals/SettingsModal';
import { ManualTrueUpModal } from './components/Modals/ManualTrueUpModal';
import { FetchOverrideModal } from './components/Modals/FetchOverrideModal';
import { UntrackConfirmModal } from './components/Modals/UntrackConfirmModal';
import { ValidationErrorModal } from './components/Modals/ValidationErrorModal';
import { FlightRouterModal } from './components/Modals/FlightRouterModal';
import { AddFlightModal } from './components/Modals/AddFlightModal';
import { FlightHistoryModal } from './components/Modals/FlightHistoryModal';
import { LivePullConfirmModal } from './components/Modals/LivePullConfirmModal';
import { FlightSpecsModal } from './components/Modals/FlightSpecsModal';
import { BrunophesyInputsModal } from './components/Modals/BrunophesyInputsModal';
import {
  MarketObservation,
  saveMarketObservation,
  loadCloudVaultObservations,
  getLocalObservations,
  loadCloudRoutes,
  saveCloudRoute,
  deleteCloudRoute,
  loadCloudTelemetrySettings,
  saveCloudTelemetrySettings,
} from './services/marketVault';
import { testFirestoreConnection } from './lib/firebase';

import {
  SEED_ROUTE,
  generateAeroFluxTrajectory,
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
  // Theme state (Default to Fantasmic Sorcerer, fallback for legacy themes)
  const [activeTheme, setActiveTheme] = useState<ThemeId>(() => {
    const saved = localStorage.getItem('app_theme');
    if (saved && DISNEY_THEMES.has(saved)) {
      return saved as ThemeId;
    }
    return 'fantasmic-sorcerer';
  });

  // Apply theme to body and synchronize document head meta theme-color (Proposal 2)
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

  // Quota and telemetry state (defaults cleanly to 0; persists across refreshes & syncs to Firestore)
  const [apiFetches, setApiFetches] = useState<number>(() => {
    const saved = localStorage.getItem('faretasmic_fetches');
    const parsed = saved !== null ? parseInt(saved, 10) : 0;
    return isNaN(parsed) ? 0 : Math.max(0, parsed);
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

  useEffect(() => {
    localStorage.setItem('faretasmic_fetches', apiFetches.toString());
  }, [apiFetches]);

  useEffect(() => {
    localStorage.setItem('faretasmic_shield_enabled', String(isShieldEnabled));
  }, [isShieldEnabled]);

  useEffect(() => {
    localStorage.setItem('faretasmic_lock_threshold', lockThreshold.toString());
  }, [lockThreshold]);

  // Monitored routes state (defaults to 🌱 Seed route if empty)
  const [routes, setRoutes] = useState<Route[]>(() => {
    try {
      const saved = localStorage.getItem('faretasmic_routes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.warn('Failed to parse saved routes:', e);
    }
    return [SEED_ROUTE];
  });

  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem('faretasmic_routes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.length > 0) return parsed[0].id;
      }
    } catch {}
    return SEED_ROUTE.id;
  });

  const activeRoute = routes.find((r) => r.id === selectedRouteId) || null;

  // Active cabin view selection (synchronized between chart, target box, and oracle)
  const [activeCabin, setActiveCabin] = useState<CabinClass>(() => {
    return activeRoute?.cabin || 'economy';
  });

  // Keep activeCabin in sync when route changes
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
    setToasts((prev) => [
      ...prev,
      { id, text, isCelebration, style: effectiveStyle },
    ]);

    // Map toast style to dashboard environmental FX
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
      setToasts((prev) =>
        prev.map((t) => (t.id === id ? { ...t, collapsing: true } : t))
      );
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

  // Celestial Target Hit Celebration (Proposal 3)
  useEffect(() => {
    if (!activeRoute) return;
    const target = activeRoute.targetFares?.[activeCabin];
    if (target !== undefined) {
      const effPoints = generateCabinSpecificTrajectory(activeRoute, activeCabin);
      const effectiveCurrentPrice = effPoints[0] || activeRoute.currentPrice;
      if (effectiveCurrentPrice <= target) {
        const isCelebrated =
          typeof activeRoute.isTargetHitCelebrated === 'object' && activeRoute.isTargetHitCelebrated !== null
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
                      ...(typeof r.isTargetHitCelebrated === 'object' && r.isTargetHitCelebrated !== null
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
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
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
  const [isPullingLiveFare, setIsPullingLiveFare] = useState(false);

  // Server Posture & Live Pull Cache State (Proposal #4: Full-Market Capture default ON)
  const [serverMode, setServerMode] = useState<'live' | 'fixture' | 'offline'>('fixture');
  const [livePullCacheInfo, setLivePullCacheInfo] = useState<CacheCheckInfo | null>(null);
  const [forceRefreshPull, setForceRefreshPull] = useState<boolean>(false);
  const [fullMarketCapture, setFullMarketCapture] = useState<boolean>(true);

  // Proposal #1: Single-Read Scrooge Grotto Observations Cache (feeds Star Command, Tikimetry, Vault, Brunophesy)
  const [vaultObservations, setVaultObservations] = useState<MarketObservation[]>(() =>
    getLocalObservations()
  );

  // Scrooge Grotto (Firebase) & IGDAV Telemetry State
  const [dbStatus, setDbStatus] = useState<'connected' | 'checking' | 'disconnected'>('checking');

  // Military timestamp helper: MMM DD, YYYY and HH:MM:SS [TZ]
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
      return `${datePart} and ${timePart}`;
    } catch {
      return d.toISOString();
    }
  };

  const [lastDbSync, setLastDbSync] = useState<string>('Connecting to Star Command...');
  const [archiveCount, setArchiveCount] = useState<number | null>(null);
  const [tronminalSynced, setTronminalSynced] = useState<boolean>(false);
  const [ignavHealth, setIgnavHealth] = useState<'checking' | 'online' | 'offline'>('checking');
  const [ignavLatencyMs, setIgnavLatencyMs] = useState<number | null>(null);
  const [ignavCheckedAt, setIgnavCheckedAt] = useState<string | null>(null);

  // Helper to stamp confirmed Firestore sync honestly
  const markCloudSyncSuccess = () => {
    const nowFormatted = formatMilitaryTimestamp(new Date());
    setDbStatus('connected');
    setLastDbSync(nowFormatted);
    localStorage.setItem('faretasmic_last_db_sync', nowFormatted);
  };

  // 1. Real 0-credit Ignav upstream /api/health ping + mode detection (boot + 60s heartbeat + click-to-reping)
  const checkIgnavStatus = async (forceRefresh = false, showFeedback = false) => {
    if (forceRefresh) {
      setIgnavHealth('checking');
    }
    try {
      const url = forceRefresh ? '/api/ignav/status?refresh=1' : '/api/ignav/status';
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Status ${res.status}`);
      const info = await res.json();

      const mode: 'live' | 'fixture' = info.mode === 'live' ? 'live' : 'fixture';
      const isOnline = Boolean(info.upstreamOnline);
      const latency = typeof info.latencyMs === 'number' ? info.latencyMs : null;
      const checkedLabel = formatMilitaryTimestamp(new Date());

      setServerMode(mode);
      setIgnavHealth(isOnline ? 'online' : 'offline');
      setIgnavLatencyMs(latency);
      setIgnavCheckedAt(checkedLabel);

      if (showFeedback) {
        const left = Math.max(0, APP_CONFIG.MAXIMUM_FREE_TIER_MONTHLY_CALLS - apiFetches);
        const modeTxt = mode === 'live' ? 'Live Armed' : 'Sandbox Mode';
        if (isOnline) {
          showToast(
            `🟢 Ignav Online${latency !== null ? ` (${latency}ms)` : ''} • ${modeTxt} • ${left}/${APP_CONFIG.MAXIMUM_FREE_TIER_MONTHLY_CALLS} Left (0 Credits)`
          );
        } else {
          showToast(
            `🔴 Ignav Unreachable${info.error ? ` (${info.error})` : ''} • ${left}/${APP_CONFIG.MAXIMUM_FREE_TIER_MONTHLY_CALLS} Left (0 Credits)`
          );
        }
      }
    } catch (err) {
      console.warn('[Ignav Status Check Failed]:', err);
      setServerMode('offline');
      setIgnavHealth('offline');
      setIgnavLatencyMs(null);
      setIgnavCheckedAt(formatMilitaryTimestamp(new Date()));
      if (showFeedback) {
        showToast('🔴 Ignav proxy unreachable — check server connection.');
      }
    }
  };

  useEffect(() => {
    checkIgnavStatus(false, false);
    const interval = setInterval(() => {
      checkIgnavStatus(false, false);
    }, 60_000);
    return () => clearInterval(interval);
  }, []);

  // 2. Star Command — Always-active Firestore hydration (boot + click-to-re-sync + passive 60s heartbeat)
  const hydrateFromFirestore = async (showFeedback = false) => {
    setDbStatus('checking');
    setLastDbSync('Syncing Star Command...');

    try {
      const isReachable = await testFirestoreConnection();
      if (!isReachable) {
        setDbStatus('disconnected');
        setTronminalSynced(false);
        setLastDbSync('Firestore Offline — Local Mirror');
        if (showFeedback) {
          showToast('🔴 Star Command unreachable — operating on local mirror.');
        }
        return;
      }

      // 1. Hydrate Tronminal (API counter + Fetch Shield)
      const telemetryRes = await loadCloudTelemetrySettings();
      let isTronminalOk = false;
      if (telemetryRes.ok) {
        if (telemetryRes.settings) {
          setApiFetches(telemetryRes.settings.apiFetches);
          setIsShieldEnabled(telemetryRes.settings.isShieldEnabled);
          setLockThreshold(telemetryRes.settings.lockThreshold);
          isTronminalOk = true;
        } else {
          isTronminalOk = await saveCloudTelemetrySettings({
            apiFetches,
            isShieldEnabled,
            lockThreshold,
          });
        }
      }
      setTronminalSynced(isTronminalOk);

      // 2. Hydrate POOHTRAX Active Routes
      const routesRes = await loadCloudRoutes();
      let activeCount = routes.length;
      if (routesRes.ok) {
        if (routesRes.routes.length > 0) {
          activeCount = routesRes.routes.length;
          setRoutes(routesRes.routes);
          setSelectedRouteId((prevId) =>
            prevId && routesRes.routes.some((r) => r.id === prevId)
              ? prevId
              : routesRes.routes[0].id
          );
        } else if (routes.length > 0) {
          await Promise.all(routes.map((r) => saveCloudRoute(r)));
          activeCount = routes.length;
        }
      }

      // 3. Single-Read Scrooge Grotto Hydration (powers Star Command count + Tikimetry + Vault + Brunophesy)
      const vaultRes = await loadCloudVaultObservations(500);
      setVaultObservations(vaultRes.observations);
      setArchiveCount(vaultRes.observations.length);

      if (routesRes.ok && isTronminalOk && vaultRes.ok) {
        markCloudSyncSuccess();
        if (showFeedback) {
          showToast(
            `🟢 Star Command Synced • Archive: ${vaultRes.observations.length} ${vaultRes.observations.length === 1 ? 'pull' : 'pulls'} • Active: ${activeCount} ${activeCount === 1 ? 'trip' : 'trips'} • Tronminal: OK`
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

    // Passive 60-second heartbeat to keep Star Command light honest without burning collection reads
    const heartbeat = setInterval(async () => {
      const ok = await testFirestoreConnection();
      if (!active) return;
      if (ok) {
        setDbStatus('connected');
      } else {
        setDbStatus('disconnected');
        setLastDbSync('Firestore Offline — Local Mirror');
      }
    }, 60_000);

    return () => {
      active = false;
      clearInterval(heartbeat);
    };
  }, []);

  // Helper to sync a route update to Firestore honestly
  const syncRouteToCloud = async (routeToSave: Route) => {
    const ok = await saveCloudRoute(routeToSave);
    if (ok) {
      markCloudSyncSuccess();
    } else {
      setDbStatus('disconnected');
      setLastDbSync('Route sync failed — Local Backup');
    }
  };

  // Helper to sync Shield & token counter to Firestore honestly
  const syncTelemetryToCloud = async (nextFetches: number, nextShield: boolean, nextThreshold: number) => {
    const ok = await saveCloudTelemetrySettings({
      apiFetches: nextFetches,
      isShieldEnabled: nextShield,
      lockThreshold: nextThreshold,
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

  // Helper to build consistent Ignav search/cache payload including all optional fields & Proposal #4 toggle
  const buildIgnavPayload = (
    route: Route,
    cabin: CabinClass,
    fullMarket: boolean,
    forceRefresh?: boolean
  ) => ({
    origin: route.origin,
    dest: route.dest,
    depDate: route.depDate,
    retDate: route.retDate,
    tripType: route.tripType,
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
    ...(forceRefresh !== undefined ? { forceRefresh } : {}),
  });

  const runLivePullCacheCheck = async (route: Route, cabin: CabinClass, fullMarket: boolean) => {
    setLivePullCacheInfo(null);
    try {
      const res = await fetch('/api/ignav/cache/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildIgnavPayload(route, cabin, fullMarket)),
      });
      if (res.ok) {
        const info: CacheCheckInfo = await res.json();
        setLivePullCacheInfo(info);
        if (info.mode === 'live' || info.mode === 'fixture') {
          setServerMode(info.mode);
        }
      }
    } catch {
      // Non-blocking pre-check
    }
  };

  // Open Live Pull Confirmation Modal with zero-credit 15-min cache pre-check
  const handleOpenLivePullModal = async () => {
    if (!activeRoute) return;
    setForceRefreshPull(false);
    setIsLivePullModalOpen(true);
    await runLivePullCacheCheck(activeRoute, activeCabin, fullMarketCapture);
  };

  const handleToggleFullMarketCapture = (nextVal: boolean) => {
    setFullMarketCapture(nextVal);
    if (isLivePullModalOpen && activeRoute) {
      runLivePullCacheCheck(activeRoute, activeCabin, nextVal);
    }
  };

  // Route selector dropdown open state
  const [isRouteSelectorOpen, setIsRouteSelectorOpen] = useState(false);
  const routeSelectorRef = useOutsideClick<HTMLDivElement>(isRouteSelectorOpen, () =>
    setIsRouteSelectorOpen(false)
  );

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
    isBrunophesyInputsModalOpen;

  useEffect(() => {
    document.body.classList.toggle('modal-open', isAnyModalOpen);
  }, [isAnyModalOpen]);

  // Calculations
  const callsRemaining = APP_CONFIG.MAXIMUM_FREE_TIER_MONTHLY_CALLS - apiFetches;
  const maxMonitors = Math.max(0, Math.floor(callsRemaining / (2 * 30 + 14)));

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

    // Trigger theatrical theme transition sweep
    if (themeTransitionTimeoutRef.current) {
      clearTimeout(themeTransitionTimeoutRef.current);
    }
    setActiveThemeTransition(`theme-swapping-${chosen}`);
    themeTransitionTimeoutRef.current = setTimeout(() => {
      setActiveThemeTransition('');
    }, 550);
  };

  const handleSaveSettings = (
    threshold: number,
    shieldEnabled: boolean,
    syncedFetches?: number
  ) => {
    const nextFetches =
      syncedFetches !== undefined
        ? Math.min(APP_CONFIG.MAXIMUM_FREE_TIER_MONTHLY_CALLS, Math.max(0, syncedFetches))
        : apiFetches;
    setLockThreshold(threshold);
    setIsShieldEnabled(shieldEnabled);
    if (syncedFetches !== undefined) {
      setApiFetches(nextFetches);
    }
    setIsSettingsModalOpen(false);
    syncTelemetryToCloud(nextFetches, shieldEnabled, threshold);
    showToast(APP_CONFIG.TOAST_SETTINGS_SAVED);
  };

  const handleUpdateFetches = (newCount: number) => {
    const clamped = Math.min(APP_CONFIG.MAXIMUM_FREE_TIER_MONTHLY_CALLS, Math.max(0, newCount));
    setApiFetches(clamped);
    setIsFetchOverrideModalOpen(false);
    syncTelemetryToCloud(clamped, isShieldEnabled, lockThreshold);
  };

  const handleLogManualFare = (spot: {
    fare: number;
    carrier: string;
    leg: 'outbound' | 'return' | 'both';
    note: string;
  }) => {
    if (!activeRoute) return;

    const todayStr = new Date().toLocaleDateString('en-US', {
      month: '2-digit',
      day: '2-digit',
      year: '2-digit',
    });

    const newDataPoints = [...activeRoute.dataPoints];
    if (spot.leg === 'outbound' || spot.leg === 'both') {
      newDataPoints[0] = spot.fare;
    }
    if (spot.leg === 'return' || spot.leg === 'both') {
      newDataPoints[activeRoute.horizon - 1] = spot.fare;
    }

    const dayTarget = spot.leg === 'return' ? activeRoute.horizon - 1 : 0;
    const newSpot: VerifiedSpot = {
      dayIndex: dayTarget,
      price: spot.fare,
      date: new Date().toISOString().split('T')[0],
      carrier: spot.carrier,
      note: spot.note,
      leg: spot.leg,
    };

    const updatedSpots = [
      ...(activeRoute.verifiedSpots || []).filter(
        (s) => !(s.dayIndex === dayTarget && (s.cabin || activeRoute.cabin) === activeCabin)
      ),
      { ...newSpot, cabin: activeCabin },
    ];

    const noteText = spot.note ? ` — ${spot.note}` : '';
    const newLogItem = `${todayStr} : ${spot.carrier} ($${spot.fare.toFixed(2)} Spot)${noteText}`;
    const nextLogs = [newLogItem, ...activeRoute.historyLog];
    if (nextLogs.length > 6) nextLogs.pop();

    const updatedRoute: Route = {
      ...activeRoute,
      currentPrice: activeCabin === activeRoute.cabin ? spot.fare : activeRoute.currentPrice,
      dataPoints: activeCabin === activeRoute.cabin ? newDataPoints : activeRoute.dataPoints,
      cabinAnchors: {
        ...(activeRoute.cabinAnchors || {}),
        [activeCabin]: Math.round(spot.fare),
      },
      historyLog: nextLogs,
      latestNote: spot.note || activeRoute.latestNote,
      verifiedSpots: updatedSpots,
      updatedAt: new Date().toISOString(),
    };

    setRoutes((prev) => prev.map((r) => (r.id === activeRoute.id ? updatedRoute : r)));
    syncRouteToCloud(updatedRoute);
    setIsManualTrueUpModalOpen(false);
    showToast(`📌 Verified Fare Logged: $${spot.fare.toFixed(2)} (0 API Calls)`);
  };

  const handleUntrackRoute = () => {
    if (!selectedRouteId) return;
    const targetId = selectedRouteId;
    const remaining = routes.filter((r) => r.id !== targetId);
    setRoutes(remaining);
    setSelectedRouteId(remaining.length > 0 ? remaining[0].id : null);
    setIsUntrackModalOpen(false);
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
    const stampedRoute: Route = { ...newRoute, updatedAt: new Date().toISOString() };
    setRoutes((prev) => [...prev, stampedRoute]);
    setSelectedRouteId(stampedRoute.id);
    setActiveCabin(stampedRoute.cabin || 'economy');
    setIsAddFlightModalOpen(false);
    syncRouteToCloud(stampedRoute);
    showToast(`${APP_CONFIG.TOAST_FLIGHT_ADDED} (${stampedRoute.origin} ➔ ${stampedRoute.dest})`);
  };

  // 🎯 Target Fare Management (Multi-Cabin Memory - Proposal 1)
  const handleUpdateTargetFare = (cabin: CabinClass, fare: number | undefined) => {
    if (!activeRoute) return;
    const updatedTargets = { ...(activeRoute.targetFares || {}) };
    const updatedCelebrations: Partial<Record<CabinClass, boolean>> =
      typeof activeRoute.isTargetHitCelebrated === 'object' && activeRoute.isTargetHitCelebrated !== null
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

  // 🎯 1-Click Smart Target Auto-Anchor (Proposal 2)
  const handleAutoAnchorTarget = (cabin: CabinClass) => {
    if (!activeRoute) return;
    const effectivePrices = generateCabinSpecificTrajectory(activeRoute, cabin);
    const sorted = [...effectivePrices].sort((a, b) => a - b);
    const p25 = sorted[Math.floor(sorted.length * 0.25)] || effectivePrices[0];

    handleUpdateTargetFare(cabin, p25);
    showToast(`🎯 Auto-anchored ${cabin.toUpperCase()} target to 25th percentile: $${p25} ${activeRoute.currency}`);
  };

  // 🌀 Fauxrecast Handler (AeroFlux Market Archetype Simulator)
  const handleFauxrecast = () => {
    if (!activeRoute) return;

    // Run dynamic archetype simulation (Walk-Up Panic, Holiday Surge, Sweet Spot, Standard Corridor)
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

  // ⚡ Live Market Pull via Ignav Engine (Full-Market Capture + Preferred Lens + 15-min Cache + Honest Cloud Vault)
  const handleExecuteLivePull = async () => {
    if (!activeRoute) return;
    setIsPullingLiveFare(true);

    try {
      const response = await fetch('/api/ignav/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          buildIgnavPayload(activeRoute, activeCabin, fullMarketCapture, forceRefreshPull)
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
      const wasCached = Boolean(result.cached);

      // Update live/fixture server posture
      setServerMode(resultMode);

      const priced = rawItineraries.filter(
        (itn) => typeof itn?.price?.amount === 'number' && itn.price.amount > 0
      );

      if (priced.length === 0) {
        showToast('⚠️ No priced flights returned for this route and date corridor.');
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

      // A. FULL-MARKET TRUTH (Archived into Scrooge Grotto when fullMarketCapture is ON!)
      const fullSorted = sortOffersAsc(priced);
      const fullMarketExtract = extractSummariesAndStats(fullSorted);

      // B. LOCAL PREFERRED LENS (Applied to Active POOHTRAX Trip display: stops + excluded + preferred carriers)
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

      // Apply local excludedAirlines filter
      if (activeRoute.excludedAirlines && activeRoute.excludedAirlines.length > 0) {
        const exclSet = new Set(activeRoute.excludedAirlines.map((a) => a.toUpperCase()));
        const nonExcluded = basePool.filter((itn) => {
          const code = String(
            itn.outbound?.segments?.[0]?.marketing_carrier_code || ''
          ).toUpperCase();
          return !exclSet.has(code);
        });
        if (nonExcluded.length > 0) {
          basePool = nonExcluded;
        }
      }

      // Apply local preferred airlines filter
      let candidatePool = basePool;
      if (activeRoute.airlines && activeRoute.airlines.length > 0) {
        const prefSet = new Set(activeRoute.airlines.map((a) => a.toUpperCase()));
        const airlineMatched = basePool.filter((itn) => {
          const code = String(
            itn.outbound?.segments?.[0]?.marketing_carrier_code || ''
          ).toUpperCase();
          return prefSet.has(code);
        });
        if (airlineMatched.length > 0) {
          candidatePool = airlineMatched;
        } else {
          filterFallbackNotice = ' (no preferred carrier match — showing lowest available)';
        }
      }

      const lensSorted = sortOffersAsc(candidatePool);
      const lensExtract = extractSummariesAndStats(lensSorted);

      // Archive Full-Market Truth to Scrooge Grotto when fullMarketCapture is ON; else archive strict filtered pool
      const archiveExtract = fullMarketCapture ? fullMarketExtract : lensExtract;
      const archiveBest = archiveExtract.bestOffer;
      const lensBest = lensExtract.bestOffer;
      const observedFare = lensBest.amount;

      // Benchmark against AeroFlux Prediction for the active cabin
      const effPoints = generateCabinSpecificTrajectory(activeRoute, activeCabin);
      const predictedFare = effPoints[0] || activeRoute.currentPrice;
      const archiveDelta = Math.round((archiveBest.amount - predictedFare) * 100) / 100;
      const lensDelta = Math.round((observedFare - predictedFare) * 100) / 100;

      // Temporal features
      const depDateObj = new Date(activeRoute.depDate);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const daysToDep = Math.max(0, Math.ceil((depDateObj.getTime() - today.getTime()) / 86400000));
      const dayOfWeek = isNaN(depDateObj.getDay()) ? 3 : depDateObj.getDay();
      const observedAtIso = String(result.data?.observed_at || new Date().toISOString());

      // 1. AWAIT Firestore archive write honestly (Scrooge Grotto gets FULL MARKET truth!)
      const saveResult = await saveMarketObservation({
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
        cached: wasCached,
        topOffers: archiveExtract.topOffers,
        marketStats: archiveExtract.marketStats,
      });

      // Proposal #1: Immediately append newly archived observation to in-memory vault cache (0 extra reads!)
      setVaultObservations((prev) => [
        saveResult.record,
        ...prev.filter((o) => o.id !== saveResult.record.id),
      ]);

      // 2. Update local POOHTRAX route state with user's Preferred Lens
      const todayStr = new Date().toLocaleDateString('en-US', {
        month: '2-digit',
        day: '2-digit',
        year: '2-digit',
      });
      const modeBadge =
        resultMode === 'live'
          ? wasCached
            ? 'Live Cached'
            : 'Live Pull'
          : wasCached
          ? 'Sandbox Cached'
          : 'Fixture Pull';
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

      // 3. Increment API Token Counter STRICTLY on uncached live HTTP 200 calls (0 burn in fixture or cache!)
      let nextFetches = apiFetches;
      if (resultMode === 'live' && !wasCached) {
        nextFetches = Math.min(apiFetches + 1, APP_CONFIG.MAXIMUM_FREE_TIER_MONTHLY_CALLS);
        setApiFetches(nextFetches);
        await syncTelemetryToCloud(nextFetches, isShieldEnabled, lockThreshold);
      }

      // 4. Honest Star Command & Ignav Telemetry Status Update
      if (saveResult.syncedToCloud) {
        setArchiveCount((prev) => (prev !== null ? prev + 1 : 1));
        markCloudSyncSuccess();
      } else {
        setDbStatus('disconnected');
        setLastDbSync('Cloud write failed — Local Backup');
      }

      if (resultMode === 'live') {
        setIgnavHealth('online');
      }

      // 5. Honest Feedback Toast
      const creditNote =
        resultMode === 'live' && !wasCached ? '1 Credit Used' : '0 Credits Used';
      const vaultNote = saveResult.syncedToCloud
        ? fullMarketCapture
          ? `Full-Market (${fullMarketExtract.marketStats.offerCount} offers) archived to Scrooge Grotto!`
          : 'Archived to Scrooge Grotto!'
        : '⚠️ Cloud write failed (saved to local backup)';

      showToast(
        `⚡ ${modeBadge}: $${observedFare.toFixed(2)} (${lensBest.carrierCode} ${lensBest.flightNumber}) • ${creditNote} • ${vaultNote}${filterFallbackNotice}`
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

      {/* Theatrical Theme Transition Fullscreen Stage */}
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
          maxFetches={APP_CONFIG.MAXIMUM_FREE_TIER_MONTHLY_CALLS}
          isShieldEnabled={isShieldEnabled}
          lockThreshold={lockThreshold}
          onOpenVault={() => {
            setHistoryModalInitialTab('vault');
            setIsFlightHistoryModalOpen(true);
          }}
          onOpenTheme={() => setIsThemeModalOpen(true)}
          onOpenSettings={() => setIsSettingsModalOpen(true)}
          onShuffleQA={handleFauxrecast}
          onAddFlight={() => setIsAddFlightModalOpen(true)}
          hasActiveRoute={!!activeRoute}
          activeTripsCount={routes.length}
          maxMonitors={maxMonitors}
          dbStatus={dbStatus}
          lastDbSync={lastDbSync}
          archiveCount={archiveCount}
          tronminalSynced={tronminalSynced}
          onSyncCloud={() => hydrateFromFirestore(true)}
          ignavHealth={ignavHealth}
          ignavMode={serverMode}
          ignavLatencyMs={ignavLatencyMs}
          ignavCheckedAt={ignavCheckedAt}
          onPingIgnav={() => checkIgnavStatus(true, true)}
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

              {/* Custom Select: Active Monitors with Centered Trigger End-to-End */}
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
                      ? `🏷️ ${activeRoute.tag} (${activeRoute.origin} ➔ ${activeRoute.dest}) [${activeRoute.currency}]`
                      : APP_CONFIG.PLACEHOLDER_SELECT_ROUTE}
                  </span>
                  <span className="c-arrow">▼</span>
                </div>

                {isRouteSelectorOpen && (
                  <div className="custom-select-options" style={{ display: 'block' }}>
                    <div
                      className={`custom-option ${!activeRoute ? 'selected' : ''}`}
                      style={{ textAlign: 'center' }}
                      onClick={() => {
                        setSelectedRouteId(null);
                        setIsRouteSelectorOpen(false);
                      }}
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
                        🏷️ {r.tag} ({r.origin} ➔ {r.dest}) [{r.currency}]
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Target Fare Surveillance Box */}
            {activeRoute && (
              <TargetSurveillanceBox
                route={activeRoute}
                activeCabin={activeCabin}
                onCabinChange={setActiveCabin}
                onUpdateTargetFare={handleUpdateTargetFare}
                onAutoAnchorTarget={handleAutoAnchorTarget}
              />
            )}

            {/* Oracle Panel with Speedometer Dial, 4 Pillars, Live Vault Grounding & 📐 Inputs Trigger */}
            {activeRoute && (
              <OraclePanel
                route={activeRoute}
                activeCabin={activeCabin}
                vaultObservations={vaultObservations}
                onOpenInputsModal={() => setIsBrunophesyInputsModalOpen(true)}
              />
            )}
          </div>

          {/* Right Column: Trajectory & Data */}
          <div className="right-col" style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
            {!activeRoute ? (
              /* Empty State Canvas */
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
              /* Active Dashboard Canvas */
              <div id="active-dashboard-canvas" style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                {/* 1. Flight Info Window (Passport Strip) */}
                <div className="details-wrapper flight-info-window-container" id="flight-info-container">
                  <ItineraryDetails
                    route={activeRoute}
                    onOpenFlightHistory={() => {
                      setHistoryModalInitialTab('audit');
                      setIsFlightHistoryModalOpen(true);
                    }}
                    flightHistoryCount={activeRoute?.historyLog?.length || 0}
                    onTriggerLivePull={handleOpenLivePullModal}
                    onOpenManualTrueUp={() => setIsManualTrueUpModalOpen(true)}
                    onOpenFlightSpecs={() => setIsFlightSpecsModalOpen(true)}
                  />
                </div>

                {/* 2. Tikimetry Price Chart (Forecast + Vault Trends) */}
                <div className="tikimetry-chart-container" id="tikimetry-container">
                  <PriceChart
                    route={activeRoute}
                    selectedCabin={activeCabin}
                    onSelectCabin={setActiveCabin}
                    vaultObservations={vaultObservations}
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
      <ThemeModal
        isOpen={isThemeModalOpen}
        activeTheme={activeTheme}
        activeToastStyle={activeToastStyle}
        onSelectTheme={handleSelectTheme}
        onSelectToastStyle={handleSelectToastStyle}
        onClose={() => setIsThemeModalOpen(false)}
      />

      <SettingsModal
        isOpen={isSettingsModalOpen}
        currentFetches={apiFetches}
        maxFetches={APP_CONFIG.MAXIMUM_FREE_TIER_MONTHLY_CALLS}
        isShieldEnabled={isShieldEnabled}
        lockThreshold={lockThreshold}
        onSave={handleSaveSettings}
        onOpenOverride={() => setIsFetchOverrideModalOpen(true)}
        onClose={() => setIsSettingsModalOpen(false)}
      />

      <FetchOverrideModal
        isOpen={isFetchOverrideModalOpen}
        currentFetches={apiFetches}
        onUpdate={handleUpdateFetches}
        onClose={() => setIsFetchOverrideModalOpen(false)}
      />

      <ManualTrueUpModal
        isOpen={isManualTrueUpModalOpen}
        route={activeRoute}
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
        onClose={() => setIsFlightHistoryModalOpen(false)}
      />

      {activeRoute && isFlightSpecsModalOpen && (
        <FlightSpecsModal
          route={activeRoute}
          activeCabin={activeCabin}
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
          apiFetches={apiFetches}
          maxFetches={APP_CONFIG.MAXIMUM_FREE_TIER_MONTHLY_CALLS}
          isShieldEnabled={isShieldEnabled}
          lockThreshold={lockThreshold}
          isLoading={isPullingLiveFare}
          serverMode={serverMode}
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
