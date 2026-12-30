import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard,
  FolderKanban,
  Users,
  Map,
  Building2,
  Landmark,
  Sliders,
  ArrowUpCircle,
  TrendingUp,
  Sparkles,
  ScrollText,
  Undo2,
  Trophy,
  BookOpen,
  Settings,
  Menu,
  X,
  RefreshCw,
  PanelLeftClose,
  PanelLeftOpen,
  Lock,
  Radio,
} from 'lucide-react';
import { api, subscribeApiSyncEvents, type ReconciliationReport } from './lib/api.ts';
import { subscribeToGameRealtime, subscribeToLobbyRealtime } from './lib/realtime.ts';
import type { AccessStatus, GameRecord, GameSummary } from './shared/types.ts';
import { HomeGames } from './views/HomeGames.tsx';
import { Dashboard } from './views/Dashboard.tsx';
import {
  AmbientBackground,
  Button,
  Notice,
  ThemeSwitcher,
  ToastContainer,
  ViewSkeleton,
  useTheme,
  type ToastItem,
} from './components/ui.tsx';

// Code-split secondary modules for fast initial load & mobile responsiveness
const PlayersView = lazy(() => import('./views/PlayersView.tsx').then((m) => ({ default: m.PlayersView })));
const BoardView = lazy(() => import('./views/BoardView.tsx').then((m) => ({ default: m.BoardView })));
const PropertiesView = lazy(() => import('./views/PropertiesView.tsx').then((m) => ({ default: m.PropertiesView })));
const RentRulesView = lazy(() => import('./views/RulesConfigViews.tsx').then((m) => ({ default: m.RentRulesView })));
const UpgradeRulesView = lazy(() => import('./views/RulesConfigViews.tsx').then((m) => ({ default: m.UpgradeRulesView })));
const BankingView = lazy(() => import('./views/BankingView.tsx').then((m) => ({ default: m.BankingView })));
const StockView = lazy(() => import('./views/StockView.tsx').then((m) => ({ default: m.StockView })));
const EventsTaxView = lazy(() => import('./views/EventsTaxView.tsx').then((m) => ({ default: m.EventsTaxView })));
const LedgerUndoView = lazy(() => import('./views/LedgerUndoView.tsx').then((m) => ({ default: m.LedgerUndoView })));
const LeaderboardReportsView = lazy(() =>
  import('./views/ReportsRulebookView.tsx').then((m) => ({ default: m.LeaderboardReportsView }))
);
const RulebookView = lazy(() => import('./views/ReportsRulebookView.tsx').then((m) => ({ default: m.RulebookView })));
const SettingsSyncView = lazy(() => import('./views/SettingsSyncView.tsx').then((m) => ({ default: m.SettingsSyncView })));

type NavView =
  | 'games'
  | 'dashboard'
  | 'players'
  | 'board'
  | 'properties'
  | 'rent'
  | 'upgrades'
  | 'banking'
  | 'stock'
  | 'events'
  | 'ledger'
  | 'undo'
  | 'leaderboard'
  | 'rulebook'
  | 'settings';

export default function App() {
  const { theme, setTheme } = useTheme();
  const [accessStatus, setAccessStatus] = useState<AccessStatus | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootLoading, setBootLoading] = useState(true);
  const [games, setGames] = useState<GameSummary[]>([]);
  const [activeGame, setActiveGame] = useState<GameRecord | null>(null);
  const [reconciliation, setReconciliation] = useState<ReconciliationReport | null>(null);

  const [view, setView] = useState<NavView>('games');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [focusedSpace, setFocusedSpace] = useState<number | null>(null);
  const [eventsInitialTab, setEventsInitialTab] = useState<'BUSINESS_EVENT' | 'TAX' | 'CATALOG' | 'HISTORY'>('BUSINESS_EVENT');
  const [ledgerInitialTab, setLedgerInitialTab] = useState<'LEDGER' | 'UNDO' | 'AUDIT'>('LEDGER');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [syncState, setSyncState] = useState<'Saved' | 'Syncing' | 'Error'>('Saved');
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const activeGameVersionRef = React.useRef<number>(0);

  useEffect(() => {
    activeGameVersionRef.current = activeGame?.version ?? 0;
  }, [activeGame?.version]);

  const STORAGE_GAME_KEY = 'tib_active_game_id';

  const addToast = useCallback((tone: ToastItem['tone'], message: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, tone, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadGamesList = useCallback(async () => {
    const res = await api.listGames();
    setGames(res.games);
    return res.games;
  }, []);

  const navigate = useCallback((target: string, space?: number) => {
    setMobileMenuOpen(false);
    if (space !== undefined) setFocusedSpace(space);
    if (target.startsWith('players:')) {
      setSelectedPlayerId(target.split(':')[1] || null);
      setView('players');
      return;
    }
    if (target === 'events:tax') {
      setEventsInitialTab('TAX');
      setView('events');
      return;
    }
    if (target === 'events') {
      setEventsInitialTab('BUSINESS_EVENT');
      setView('events');
      return;
    }
    if (target === 'undo') {
      setLedgerInitialTab('UNDO');
      setView('ledger');
      return;
    }
    if (target === 'ledger') {
      setLedgerInitialTab('LEDGER');
      setView('ledger');
      return;
    }
    if (target === 'reports') {
      setView('leaderboard');
      return;
    }
    if (target !== 'players') setSelectedPlayerId(null);
    setView(target as NavView);
  }, []);

  const refreshAccessStatus = useCallback(async (gameId?: string | null) => {
    try {
      const st = await api.accessStatus(gameId);
      setAccessStatus(st);
    } catch {
      // Keep last known access status
    }
  }, []);

  const openGame = useCallback(
    async (gameId: string, navTo?: string, silent = false) => {
      if (!silent) setSyncState('Syncing');
      try {
        const [res, st] = await Promise.all([api.getGame(gameId), api.accessStatus(gameId)]);
        setActiveGame(res.game);
        setReconciliation(res.reconciliation);
        setAccessStatus(st);
        setSyncState('Saved');
        try {
          localStorage.setItem(STORAGE_GAME_KEY, res.game.id);
        } catch {
          // Ignore storage errors
        }
        if (navTo) navigate(navTo);
      } catch (err) {
        setSyncState('Error');
        if (!silent) {
          addToast('error', err instanceof Error ? err.message : 'Failed to load game.');
        }
      }
    },
    [addToast, navigate]
  );

  const loadWorkspace = useCallback(async () => {
    setBootLoading(true);
    setBootError(null);
    try {
      const list = await loadGamesList();
      let savedId: string | null = null;
      try {
        savedId = localStorage.getItem(STORAGE_GAME_KEY);
      } catch {
        savedId = null;
      }
      const preferred =
        (savedId && list.find((g) => g.id === savedId)) ||
        list.find((g) => g.status === 'ACTIVE') ||
        list[0];
      const st = await api.accessStatus(preferred?.id ?? null);
      setAccessStatus(st);
      setSyncState('Saved');
      if (preferred) {
        const gRes = await api.getGame(preferred.id);
        setActiveGame(gRes.game);
        setReconciliation(gRes.reconciliation);
        setView(st.role === 'PLAYER' ? 'board' : 'dashboard');
      }
    } catch (err) {
      setSyncState('Error');
      const message = err instanceof Error ? err.message : 'Unable to connect to the server.';
      setBootError(message);
    } finally {
      setBootLoading(false);
    }
  }, [loadGamesList]);

  useEffect(() => {
    loadWorkspace();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Track global API sync/error events so failed writes never show a stale green "Saved" badge
  useEffect(() => {
    return subscribeApiSyncEvents((ev) => {
      if (ev.status === 'syncing') {
        setSyncState('Syncing');
      } else if (ev.status === 'saved') {
        setSyncState('Saved');
      } else if (ev.status === 'error') {
        setSyncState('Error');
        if (ev.code === 'VERSION_CONFLICT' && ev.gameId) {
          openGame(ev.gameId, undefined, true);
        }
      }
    });
  }, [openGame]);

  // Subscribe to Supabase Realtime Lobby updates (only for Banker sessions; Player sessions are strictly scoped)
  useEffect(() => {
    if (!accessStatus?.realtimeEnabled || accessStatus.role === 'PLAYER') return;
    return subscribeToLobbyRealtime((payload) => {
      loadGamesList().catch(() => {});
      if (payload.event === 'game_deleted' && payload.gameId && payload.gameId === activeGame?.id) {
        setActiveGame(null);
        setReconciliation(null);
        try {
          localStorage.removeItem(STORAGE_GAME_KEY);
        } catch {
          // Ignore
        }
        setView('games');
        addToast('info', 'The active game session was deleted by the Banker.');
      }
    });
  }, [accessStatus?.realtimeEnabled, accessStatus?.role, activeGame?.id, addToast, loadGamesList]);

  // Subscribe cleanly to active game Supabase Realtime updates without reconnecting on every turn bump
  const activeGameId = activeGame?.id ?? null;

  useEffect(() => {
    if (!activeGameId) {
      setRealtimeLive(false);
      return;
    }

    let unsub = () => {};
    if (accessStatus?.realtimeEnabled) {
      unsub = subscribeToGameRealtime(
        activeGameId,
        (payload) => {
          if (payload.event === 'game_deleted') {
            setActiveGame(null);
            setReconciliation(null);
            try {
              localStorage.removeItem(STORAGE_GAME_KEY);
            } catch {
              // Ignore
            }
            setView('games');
            addToast('info', 'This game session was ended and removed by the Banker.');
            return;
          }
          if (payload.version && payload.version <= activeGameVersionRef.current) return;
          openGame(activeGameId, undefined, true);
          loadGamesList().catch(() => {});
        },
        (status) => {
          setRealtimeLive(status === 'SUBSCRIBED');
        }
      );
    }

    const handleResync = () => {
      openGame(activeGameId, undefined, true);
      loadGamesList().catch(() => {});
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleResync();
      }
    };

    window.addEventListener('online', handleResync);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      unsub();
      window.removeEventListener('online', handleResync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [accessStatus?.realtimeEnabled, activeGameId, addToast, loadGamesList, openGame]);

  const handleGameUpdated = useCallback(
    (next: GameRecord) => {
      setActiveGame(next);
      setSyncState('Saved');
      loadGamesList().catch(() => {});
    },
    [loadGamesList]
  );

  const handleGameJoined = useCallback(
    async (res: { game: GameRecord; reconciliation: ReconciliationReport; role: 'BANKER' | 'PLAYER' }) => {
      setActiveGame(res.game);
      setReconciliation(res.reconciliation);
      setSyncState('Saved');
      try {
        localStorage.setItem(STORAGE_GAME_KEY, res.game.id);
      } catch {
        // Ignore
      }
      await refreshAccessStatus(res.game.id);
      await loadGamesList().catch(() => {});
      setView(res.role === 'PLAYER' ? 'board' : 'dashboard');
    },
    [loadGamesList, refreshAccessStatus]
  );

  const handleGameDeleted = useCallback(
    async (deletedId: string) => {
      if (activeGame?.id === deletedId) {
        setActiveGame(null);
        setReconciliation(null);
        try {
          localStorage.removeItem(STORAGE_GAME_KEY);
        } catch {
          // Ignore
        }
        setView('games');
      }
      await loadGamesList();
    },
    [activeGame?.id, loadGamesList]
  );

  const handlePinUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) return;
    setPinBusy(true);
    try {
      await api.verifyBankerPin(pinInput.trim(), activeGame?.id ?? null);
      setPinInput('');
      setPinModalOpen(false);
      await refreshAccessStatus(activeGame?.id ?? null);
      addToast('success', 'Banker access unlocked.');
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Incorrect Banker PIN.');
    } finally {
      setPinBusy(false);
    }
  };

  if (!accessStatus && bootError) {
    return (
      <div className={`min-h-screen flex items-center justify-center p-6 ${reducedMotion ? 'reduced-motion' : ''}`}>
        <AmbientBackground />
        <div className="w-full max-w-sm glass-panel rounded-2xl p-7 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="font-display text-lg font-bold text-slate-900 dark:text-white">THIS IS BUSINESS</p>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Could not reach the server to check banker access status.
              </p>
            </div>
            <ThemeSwitcher theme={theme} onChange={setTheme} compact />
          </div>
          <Notice tone="danger" title="Connection failed">
            <p className="text-xs">{bootError}</p>
          </Notice>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Reload the preview, or if a browser extension interferes with page requests, try disabling it or using a private window.
          </p>
          <Button type="button" variant="primary" size="lg" className="w-full" onClick={loadWorkspace} disabled={bootLoading}>
            <RefreshCw className={`w-4 h-4 ${bootLoading ? 'animate-spin' : ''}`} />
            {bootLoading ? 'Connecting...' : 'Retry Connection'}
          </Button>
        </div>
      </div>
    );
  }

  if (!accessStatus) {
    return (
      <div className={`min-h-screen flex items-center justify-center p-6 ${reducedMotion ? 'reduced-motion' : ''}`}>
        <AmbientBackground />
        <div className="w-full max-w-xs glass-panel rounded-2xl p-7 text-center space-y-3">
          <p className="font-display text-lg font-bold text-slate-900 dark:text-white">THIS IS BUSINESS</p>
          <div className="skeleton h-2 w-40 mx-auto" />
          <p className="text-xs text-slate-600 dark:text-slate-400">Preparing banker console...</p>
        </div>
      </div>
    );
  }

  const navGroups: Array<{
    label: string;
    items: Array<{
      id: NavView;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      requiresGame?: boolean;
    }>;
  }> = [
    {
      label: 'Workspace',
      items: [
        { id: 'games', label: 'Games & Sessions', icon: FolderKanban },
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, requiresGame: true },
        { id: 'players', label: 'Players', icon: Users, requiresGame: true },
        { id: 'board', label: '48-Space Board', icon: Map, requiresGame: true },
      ],
    },
    {
      label: 'Economy',
      items: [
        { id: 'properties', label: 'Properties', icon: Building2, requiresGame: true },
        { id: 'banking', label: 'Bank & Reserve', icon: Landmark, requiresGame: true },
        { id: 'rent', label: 'Rent Rules', icon: Sliders, requiresGame: true },
        { id: 'upgrades', label: 'Upgrade Rules', icon: ArrowUpCircle, requiresGame: true },
      ],
    },
    {
      label: 'Simulators',
      items: [
        { id: 'stock', label: 'Stock Exchange', icon: TrendingUp, requiresGame: true },
        { id: 'events', label: 'Events & Tax', icon: Sparkles, requiresGame: true },
      ],
    },
    {
      label: 'Records',
      items: [
        { id: 'ledger', label: 'Ledger & History', icon: ScrollText, requiresGame: true },
        { id: 'undo', label: 'Undo / Redo', icon: Undo2, requiresGame: true },
        { id: 'leaderboard', label: 'Leaderboard', icon: Trophy, requiresGame: true },
        { id: 'rulebook', label: 'Rulebook', icon: BookOpen, requiresGame: true },
        { id: 'settings', label: 'Settings & Access', icon: Settings },
      ],
    },
  ];

  const renderSidebarContent = (collapsed = false) => (
    <div className="flex flex-col h-full glass-nav text-slate-700 dark:text-slate-300">
      <div
        className={`py-4 border-b border-blue-900/10 dark:border-blue-200/12 flex items-center ${
          collapsed ? 'px-3 justify-center' : 'px-4 justify-between gap-2'
        }`}
      >
        <button
          onClick={() => navigate('games')}
          className={`text-left cursor-pointer min-w-0 ${collapsed ? 'flex justify-center' : ''}`}
          title="THIS IS BUSINESS"
        >
          {collapsed ? (
            <span className="font-display text-sm font-bold text-blue-700 dark:text-[#F3D88E]">TB</span>
          ) : (
            <>
              <div className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
                THIS IS BUSINESS
              </div>
              <p className="text-[11px] font-medium text-amber-700 dark:text-[#E6C068] mt-0.5 truncate">
                {activeGame ? activeGame.name : 'Banker Console'}
              </p>
            </>
          )}
        </button>
        {!collapsed && (
          <button
            onClick={() => setSidebarCollapsed(true)}
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
            className="hidden lg:flex p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-blue-950/6 dark:hover:bg-white/8 cursor-pointer shrink-0 transition-colors"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {collapsed && (
        <div className="pt-3 flex justify-center">
          <button
            onClick={() => setSidebarCollapsed(false)}
            title="Expand sidebar"
            aria-label="Expand sidebar"
            className="hidden lg:flex p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-300 hover:bg-blue-950/6 dark:hover:bg-white/8 cursor-pointer transition-colors"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.label}>
            {!collapsed && (
              <p className="px-3 text-[11px] font-medium text-slate-500 dark:text-slate-400/80 mb-1.5">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const disabled = item.requiresGame && !activeGame;
                const active =
                  (item.id === 'undo' && view === 'ledger' && ledgerInitialTab === 'UNDO') ||
                  (item.id === 'ledger' && view === 'ledger' && ledgerInitialTab !== 'UNDO') ||
                  (item.id === view && item.id !== 'ledger' && item.id !== 'undo');

                return (
                  <button
                    key={item.id}
                    disabled={disabled}
                    onClick={() => navigate(item.id)}
                    title={collapsed ? item.label : undefined}
                    className={`group w-full flex items-center ${
                      collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                    } min-h-[42px] lg:min-h-[38px] rounded-xl text-sm font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                      active
                        ? 'bg-gradient-to-r from-blue-600/14 to-indigo-500/10 dark:from-blue-500/22 dark:to-indigo-500/14 text-blue-800 dark:text-white border border-blue-500/30 dark:border-blue-400/40 shadow-[0_6px_18px_-10px_rgba(37,99,235,0.45)]'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-blue-950/5 dark:hover:bg-white/7 hover:text-slate-950 dark:hover:text-white border border-transparent'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 transition-transform duration-150 group-hover:scale-105 ${
                        active
                          ? 'text-blue-600 dark:text-blue-300'
                          : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200'
                      }`}
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div
        className={`px-3.5 py-3 border-t border-blue-900/10 dark:border-blue-200/12 flex items-center ${
          collapsed ? 'justify-center' : 'justify-between gap-2'
        } text-xs`}
      >
        {!collapsed && (
          <div className="min-w-0">
            <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
              {accessStatus.role === 'PLAYER' ? 'Player Session View' : 'Banker Console'}
            </p>
            <p className="text-slate-500 dark:text-slate-400 truncate">
              {accessStatus.supabasePrimary ? 'Supabase PostgreSQL' : 'Local Store'}
              {activeGame?.gameCode ? ` · ${activeGame.gameCode}` : ''}
            </p>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className={`min-h-screen flex ${reducedMotion ? 'reduced-motion' : ''}`}>
      <AmbientBackground />

      {/* Desktop Sidebar (smooth collapse) */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[258px]'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-slate-900/45 dark:bg-[#010510]/78 backdrop-blur-sm"
            />
            <motion.aside
              initial={{ x: -272 }}
              animate={{ x: 0 }}
              exit={{ x: -272 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-[272px] h-full shadow-2xl"
            >
              <button
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="absolute top-3 right-3 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-blue-950/8 dark:hover:bg-white/10 cursor-pointer z-20"
              >
                <X className="w-5 h-5" />
              </button>
              {renderSidebarContent(false)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Floating Translucent Glass Header */}
        <header className="sticky top-0 z-30 glass-header px-3 sm:px-6 h-14 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-blue-950/6 dark:hover:bg-white/8 cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 dark:text-slate-400 truncate">
              <span className="font-display font-semibold text-slate-900 dark:text-white">
                {activeGame ? activeGame.name : 'THIS IS BUSINESS'}
              </span>
              {activeGame && (
                <>
                  {' / '}
                  <span className="capitalize text-blue-700 dark:text-blue-300">{view}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs shrink-0">
            {accessStatus.bankerPinRequired && !accessStatus.bankerAuthenticated && (
              <button
                onClick={() => setPinModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 min-h-[34px] rounded-xl border border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-amber-200 hover:bg-amber-500/20 cursor-pointer whitespace-nowrap"
                title="Unlock Banker privileges with PIN"
              >
                <Lock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Unlock Banker</span>
              </button>
            )}
            <span
              className="text-slate-500 dark:text-slate-400 hidden xl:inline-flex items-center gap-1.5 whitespace-nowrap mr-1"
              title={realtimeLive ? 'Live Supabase Realtime connected' : 'Cloud persistence status'}
            >
              {realtimeLive && <Radio className="w-3.5 h-3.5 text-emerald-500" />}
              {syncState === 'Saved'
                ? activeGame?.lastSavedAt
                  ? `Cloud Saved · ${new Date(activeGame.lastSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : 'Cloud Saved'
                : syncState === 'Syncing'
                ? 'Saving...'
                : 'Sync Error'}
            </span>
            <div className="hidden sm:block">
              <ThemeSwitcher theme={theme} onChange={setTheme} />
            </div>
            <div className="sm:hidden">
              <ThemeSwitcher theme={theme} onChange={setTheme} compact />
            </div>
            {activeGame && (
              <button
                onClick={() => openGame(activeGame.id)}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] rounded-xl border border-blue-900/12 dark:border-blue-200/18 bg-white/75 dark:bg-slate-800/50 text-slate-700 dark:text-slate-200 hover:border-blue-500/45 hover:text-slate-950 dark:hover:text-white cursor-pointer transition-colors whitespace-nowrap"
                title="Refresh game state from server"
                aria-label="Refresh game state"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncState === 'Syncing' ? 'animate-spin' : ''}`} />
                <span className="hidden md:inline">{syncState === 'Error' ? 'Retry' : 'Refresh'}</span>
              </button>
            )}
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <Suspense fallback={<ViewSkeleton />}>
            <AnimatePresence mode="wait">
              <motion.div
                key={`${view}-${activeGame?.id ?? 'none'}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {(view === 'games' || (!activeGame && view !== 'settings')) && (
                  <HomeGames
                    games={games}
                    activeGameId={activeGame?.id ?? null}
                    onSelectGame={openGame}
                    onJoinedGame={handleGameJoined}
                    onGameDeleted={handleGameDeleted}
                    onRefreshList={async () => {
                      await loadGamesList();
                    }}
                    onToast={addToast}
                  />
                )}

                {activeGame && view === 'dashboard' && (
                  <Dashboard
                    game={activeGame}
                    reconciliation={reconciliation}
                    theme={theme}
                    onNavigate={navigate}
                    onGameUpdated={handleGameUpdated}
                    onToast={addToast}
                  />
                )}

                {activeGame && view === 'players' && (
                  <PlayersView
                    game={activeGame}
                    selectedPlayerId={selectedPlayerId}
                    theme={theme}
                    onSelectPlayer={setSelectedPlayerId}
                    onGameUpdated={handleGameUpdated}
                    onToast={addToast}
                  />
                )}

                {activeGame && view === 'board' && (
                  <BoardView
                    game={activeGame}
                    theme={theme}
                    reducedMotion={reducedMotion}
                    onGameUpdated={handleGameUpdated}
                    onOpenProperty={(space) => {
                      setFocusedSpace(space);
                      setView('properties');
                    }}
                    onNavigate={navigate}
                    onToast={addToast}
                  />
                )}

                {activeGame && view === 'properties' && (
                  <PropertiesView
                    game={activeGame}
                    focusedSpace={focusedSpace}
                    onClearFocus={() => setFocusedSpace(null)}
                    onGameUpdated={handleGameUpdated}
                    onNavigate={navigate}
                    onToast={addToast}
                  />
                )}

                {activeGame && view === 'rent' && (
                  <RentRulesView game={activeGame} onGameUpdated={handleGameUpdated} onToast={addToast} />
                )}

                {activeGame && view === 'upgrades' && (
                  <UpgradeRulesView game={activeGame} onGameUpdated={handleGameUpdated} onToast={addToast} />
                )}

                {activeGame && view === 'banking' && (
                  <BankingView
                    game={activeGame}
                    reconciliation={reconciliation}
                    onGameUpdated={handleGameUpdated}
                    onReconciled={setReconciliation}
                    onToast={addToast}
                  />
                )}

                {activeGame && view === 'stock' && (
                  <StockView
                    game={activeGame}
                    initialSpace={focusedSpace}
                    onGameUpdated={handleGameUpdated}
                    onToast={addToast}
                  />
                )}

                {activeGame && view === 'events' && (
                  <EventsTaxView
                    game={activeGame}
                    initialTab={eventsInitialTab}
                    initialSpace={focusedSpace}
                    onGameUpdated={handleGameUpdated}
                    onToast={addToast}
                  />
                )}

                {activeGame && view === 'ledger' && (
                  <LedgerUndoView
                    game={activeGame}
                    initialTab={ledgerInitialTab}
                    onGameUpdated={handleGameUpdated}
                    onReconciled={setReconciliation}
                    onToast={addToast}
                  />
                )}

                {activeGame && view === 'leaderboard' && <LeaderboardReportsView game={activeGame} />}

                {activeGame && view === 'rulebook' && <RulebookView game={activeGame} />}

                {view === 'settings' && (
                  <SettingsSyncView
                    game={activeGame}
                    accessStatus={accessStatus}
                    theme={theme}
                    onChangeTheme={setTheme}
                    reducedMotion={reducedMotion}
                    onToggleReducedMotion={setReducedMotion}
                    onGameUpdated={handleGameUpdated}
                    onRefreshAccess={() => refreshAccessStatus(activeGame?.id ?? null)}
                    onToast={addToast}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </Suspense>
        </main>
      </div>

      {/* Optional Banker PIN Unlock Modal */}
      {pinModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-sm">
          <form
            onSubmit={handlePinUnlock}
            className="w-full max-w-sm glass-panel rounded-2xl p-6 space-y-4 border border-blue-200/20"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-500" />
                Unlock Banker Access
              </h3>
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Enter the Banker PIN to authorize rules changes, undo/redo, bank reserve funding, and deletion.
            </p>
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="Enter Banker PIN"
              autoFocus
              required
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-blue-900/15 dark:border-blue-200/20 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-500"
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setPinModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="gold" disabled={pinBusy}>
                {pinBusy ? 'Verifying...' : 'Unlock'}
              </Button>
            </div>
          </form>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </div>
  );
}
