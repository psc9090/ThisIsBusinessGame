import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Dices,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Crosshair,
  Volume2,
  VolumeX,
  ChevronDown,
  ChevronUp,
  MapPin,
  SlidersHorizontal,
  Info,
  Box,
  LayoutGrid,
  Sparkles,
} from 'lucide-react';
import { api, newIdempotencyKey } from '../lib/api.ts';
import { AUTHORITATIVE_BOARD_SPACES } from '../shared/catalog.ts';
import { formatMoney } from '../shared/money.ts';
import type { GameRecord } from '../shared/types.ts';
import { Button, Field, Input, Select, type AppTheme } from '../components/ui.tsx';
import { preloadBoardAssets } from '../game3d/assetRegistry.ts';
import { getClockwisePath } from '../game3d/boardMath.ts';
import { Board2DView } from '../game3d/Board2DView.tsx';
import { Board3DScene, type Board3DHandle } from '../game3d/Board3DScene.tsx';
import type { SpaceQualityMode } from '../game3d/spaceUniverse.ts';
import {
  CountryFlag,
  LandingAnimationModal,
  TransactionFX,
  type TransactionFXEvent,
} from '../game3d/LandingAnimations.tsx';
import { soundEngine, type AudioSettings } from '../game3d/soundEngine.ts';

type BoardMode = '2d' | '3d';
const BOARD_MODE_STORAGE_KEY = 'tib_board_mode';
const SPACE_QUALITY_STORAGE_KEY = 'tib_space_quality';

function readInitialBoardMode(): BoardMode {
  try {
    const saved = window.localStorage.getItem(BOARD_MODE_STORAGE_KEY);
    if (saved === '2d' || saved === '3d') return saved;
  } catch {
    // ignore storage errors
  }
  return '3d';
}

function readInitialSpaceQuality(): SpaceQualityMode {
  try {
    const saved = window.localStorage.getItem(SPACE_QUALITY_STORAGE_KEY);
    if (saved === 'high' || saved === 'simplified') return saved;
  } catch {
    // ignore storage errors
  }
  return 'high';
}

function rollDie(): number {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return (buf[0] % 6) + 1;
  }
  return Math.floor(Math.random() * 6) + 1;
}

export function BoardView({
  game,
  theme = 'midnight',
  reducedMotion = false,
  onGameUpdated,
  onOpenProperty,
  onNavigate,
  onToast,
}: {
  game: GameRecord;
  theme?: AppTheme;
  reducedMotion?: boolean;
  onGameUpdated: (g: GameRecord) => void;
  onOpenProperty: (spaceNumber: number) => void;
  onNavigate: (view: string, space?: number) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const boardRef = useRef<Board3DHandle | null>(null);
  const hopTimersRef = useRef<number[]>([]);
  const spotlightTimerRef = useRef<number | null>(null);
  const [boardMode, setBoardMode] = useState<BoardMode>(readInitialBoardMode);
  const [spaceQuality, setSpaceQuality] = useState<SpaceQualityMode>(readInitialSpaceQuality);
  const [selectedSpace, setSelectedSpace] = useState<number>(1);
  const [spotlightSpace, setSpotlightSpace] = useState<number | null>(null);
  const [landingOpen, setLandingOpen] = useState(false);
  const [landingActorId, setLandingActorId] = useState<string | null>(null);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'NONE' | 'MANUAL' | 'HISTORY' | 'AUDIO'>('NONE');

  // Audio state persisted in soundEngine/localStorage
  const [audio, setAudio] = useState<AudioSettings>(() => soundEngine.getSettings());

  // Transient dice / animation locks
  const [lastDice, setLastDice] = useState<[number, number] | null>(null);
  const [busy, setBusy] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [moving, setMoving] = useState(false);
  const [fxEvent, setFxEvent] = useState<TransactionFXEvent | null>(null);

  // Synced token positions for 2D board (animated step-by-step during moves)
  const [displayPositions, setDisplayPositions] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    game.players.forEach((p) => {
      map[p.id] = p.position;
    });
    return map;
  });
  const [hoppingSpace, setHoppingSpace] = useState<number | null>(null);

  // Manual dice / correction inputs
  const [die1Input, setDie1Input] = useState('');
  const [die2Input, setDie2Input] = useState('');
  const [targetPosInput, setTargetPosInput] = useState('');
  const [corrPlayerId, setCorrPlayerId] = useState(game.players.find((p) => p.status === 'ACTIVE')?.id ?? '');
  const [corrPos, setCorrPos] = useState('1');
  const [corrReason, setCorrReason] = useState('');

  const activePlayers = useMemo(() => game.players.filter((p) => p.status === 'ACTIVE'), [game.players]);
  const currentPlayer =
    activePlayers.length > 0 ? activePlayers[game.currentTurnPlayerIndex % activePlayers.length] : null;
  const landingActor = useMemo(
    () => game.players.find((p) => p.id === (landingActorId ?? currentPlayer?.id ?? '')) ?? currentPlayer,
    [game.players, landingActorId, currentPlayer]
  );

  const selectedMeta = useMemo(
    () => AUTHORITATIVE_BOARD_SPACES.find((s) => s.spaceNumber === selectedSpace) ?? AUTHORITATIVE_BOARD_SPACES[0],
    [selectedSpace]
  );

  useEffect(() => {
    if (!corrPlayerId && activePlayers.length > 0) {
      setCorrPlayerId(activePlayers[0].id);
    }
  }, [activePlayers, corrPlayerId]);

  // Preload all 37 authentic logos & 9 official flags once for both 2D & 3D views
  useEffect(() => {
    void preloadBoardAssets();
  }, []);

  // Keep 2D display positions synchronized with authoritative state when idle
  useEffect(() => {
    if (moving) return;
    const next: Record<string, number> = {};
    game.players.forEach((p) => {
      next[p.id] = p.position;
    });
    setDisplayPositions(next);
  }, [game.players, moving]);

  // Clear pending hop / spotlight timers on unmount
  useEffect(() => {
    return () => {
      hopTimersRef.current.forEach((id) => window.clearTimeout(id));
      hopTimersRef.current = [];
      if (spotlightTimerRef.current !== null) {
        window.clearTimeout(spotlightTimerRef.current);
        spotlightTimerRef.current = null;
      }
    };
  }, []);

  // Keyboard shortcuts: H toggles bottom dock, R resets 3D camera
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || landingOpen) return;
      if (e.key === 'h' || e.key === 'H') setControlsCollapsed((v) => !v);
      if ((e.key === 'r' || e.key === 'R') && boardMode === '3d') boardRef.current?.resetCamera();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [landingOpen, boardMode]);

  const switchBoardMode = useCallback((next: BoardMode) => {
    setBoardMode(next);
    try {
      window.localStorage.setItem(BOARD_MODE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const switchSpaceQuality = useCallback((next: SpaceQualityMode) => {
    setSpaceQuality(next);
    try {
      window.localStorage.setItem(SPACE_QUALITY_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const isLocked = busy || rolling || moving;

  const triggerLandingSpotlight = useCallback(
    (landedSpace: number, actorId: string, summaryMessage?: string) => {
      setSelectedSpace(landedSpace);
      setSpotlightSpace(landedSpace);
      setLandingActorId(actorId);
      if (spotlightTimerRef.current !== null) {
        window.clearTimeout(spotlightTimerRef.current);
      }
      const holdMs = reducedMotion ? 0 : 720;
      spotlightTimerRef.current = window.setTimeout(() => {
        spotlightTimerRef.current = null;
        setLandingOpen(true);
        if (summaryMessage) {
          onToast('success', summaryMessage);
        }
      }, holdMs);
    },
    [reducedMotion, onToast]
  );

  const handleCloseLanding = useCallback(() => {
    if (spotlightTimerRef.current !== null) {
      window.clearTimeout(spotlightTimerRef.current);
      spotlightTimerRef.current = null;
    }
    setLandingOpen(false);
    setSpotlightSpace(null);
  }, []);

  const handleSelectSpace = useCallback((spaceNumber: number) => {
    setSelectedSpace(spaceNumber);
    setLandingActorId(null);
  }, []);

  const handleInspectSpace = useCallback((spaceNumber: number) => {
    setSelectedSpace(spaceNumber);
    setLandingActorId(currentPlayer?.id ?? null);
    setLandingOpen(true);
  }, [currentPlayer]);

  const animateTokenUnified = useCallback(
    (playerId: string, startPos: number, endPos: number, onComplete: () => void) => {
      hopTimersRef.current.forEach((id) => window.clearTimeout(id));
      hopTimersRef.current = [];

      const finish = () => {
        setHoppingSpace(null);
        setDisplayPositions((prev) => ({ ...prev, [playerId]: endPos }));
        onComplete();
      };

      if (boardMode === '3d' && boardRef.current) {
        boardRef.current.animateTokenMove(
          playerId,
          startPos,
          endPos,
          (stepSpace) => {
            setSelectedSpace(stepSpace);
            setHoppingSpace(stepSpace);
            setDisplayPositions((prev) => ({ ...prev, [playerId]: stepSpace }));
          },
          finish
        );
        return;
      }

      // Smooth step-by-step clockwise hopping in 2D mode
      const path = getClockwisePath(startPos, endPos);
      if (path.length === 0 || reducedMotion) {
        finish();
        return;
      }

      const stepMs = path.length > 14 ? 95 : 155;
      path.forEach((spaceNum, idx) => {
        const timerId = window.setTimeout(() => {
          soundEngine.playStepHop(idx);
          setSelectedSpace(spaceNum);
          setHoppingSpace(spaceNum);
          setDisplayPositions((prev) => ({ ...prev, [playerId]: spaceNum }));
          if (idx === path.length - 1) {
            const doneTimer = window.setTimeout(finish, 180);
            hopTimersRef.current.push(doneTimer);
          }
        }, idx * stepMs);
        hopTimersRef.current.push(timerId);
      });
    },
    [boardMode, reducedMotion]
  );

  const handleRollAndMove = async () => {
    if (isLocked || !currentPlayer) return;
    soundEngine.unlock();
    soundEngine.playDiceRoll();

    const movingPlayer = currentPlayer;
    const startPos = movingPlayer.position;
    const rolled1 = rollDie();
    const rolled2 = rollDie();

    setRolling(true);
    setBusy(true);
    setDrawerTab('NONE');
    setLastDice([rolled1, rolled2]);
    boardRef.current?.triggerDiceTumble(rolled1, rolled2, 760);

    try {
      const apiPromise = api.advanceTurn(game.id, {
        die1: rolled1,
        die2: rolled2,
        idempotencyKey: newIdempotencyKey('trn'),
      });
      await new Promise((r) => window.setTimeout(r, 780));
      const res = await apiPromise;

      setRolling(false);
      setMoving(true);
      setBusy(false);

      const last = res.game.turnHistory[0];
      const landed = last?.toPosition ?? (((startPos - 1 + rolled1 + rolled2) % 48) + 1);
      const landedMeta = AUTHORITATIVE_BOARD_SPACES.find((s) => s.spaceNumber === landed);
      const summaryText = `${movingPlayer.name} rolled ${rolled1} + ${rolled2} = ${rolled1 + rolled2} and landed on #${landed} ${landedMeta?.name ?? ''}.`;

      onGameUpdated(res.game);

      // Animate token smoothly clockwise (synced across both 2D & 3D), then spotlight & open landing overlay
      animateTokenUnified(movingPlayer.id, startPos, landed, () => {
        setMoving(false);
        triggerLandingSpotlight(landed, movingPlayer.id, summaryText);
      });
    } catch (err) {
      setRolling(false);
      setMoving(false);
      setBusy(false);
      onToast('error', err instanceof Error ? err.message : 'Failed to advance turn.');
    }
  };

  const handleManualAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked || !currentPlayer) return;
    const movingPlayer = currentPlayer;
    const startPos = movingPlayer.position;
    setBusy(true);
    try {
      const payload: { die1?: number; die2?: number; targetPosition?: number; idempotencyKey: string } = {
        idempotencyKey: newIdempotencyKey('trn'),
      };
      if (die1Input !== '' && die2Input !== '') {
        payload.die1 = Number(die1Input);
        payload.die2 = Number(die2Input);
      }
      if (targetPosInput !== '') payload.targetPosition = Number(targetPosInput);

      const res = await api.advanceTurn(game.id, payload);
      if (payload.die1 && payload.die2) {
        setLastDice([payload.die1, payload.die2]);
        boardRef.current?.triggerDiceTumble(payload.die1, payload.die2, 620);
      }
      setDie1Input('');
      setDie2Input('');
      setTargetPosInput('');
      const last = res.game.turnHistory[0];
      const landed = last?.toPosition ?? movingPlayer.position;
      const landedMeta = AUTHORITATIVE_BOARD_SPACES.find((s) => s.spaceNumber === landed);
      setBusy(false);
      setMoving(true);
      setDrawerTab('NONE');
      onGameUpdated(res.game);

      animateTokenUnified(movingPlayer.id, startPos, landed, () => {
        setMoving(false);
        triggerLandingSpotlight(
          landed,
          movingPlayer.id,
          `${movingPlayer.name} moved to #${landed} ${landedMeta?.name ?? ''}.`
        );
      });
    } catch (err) {
      setBusy(false);
      onToast('error', err instanceof Error ? err.message : 'Failed to advance turn.');
    }
  };

  const handleCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!corrPlayerId || isLocked) return;
    setBusy(true);
    try {
      const target = Number(corrPos);
      const res = await api.correctPosition(game.id, {
        playerId: corrPlayerId,
        toPosition: target,
        reason: corrReason.trim(),
        idempotencyKey: newIdempotencyKey('pos'),
      });
      onGameUpdated(res.game);
      setCorrReason('');
      setSelectedSpace(target);
      boardRef.current?.focusSpace(target);
      onToast('success', 'Player position corrected and logged.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Correction failed.');
    } finally {
      setBusy(false);
    }
  };

  const toggleSound = () => {
    const next = soundEngine.setEnabled(!audio.enabled);
    setAudio(next);
  };

  const changeVolume = (vol: number) => {
    const next = soundEngine.setVolume(vol);
    setAudio(next);
  };

  const surfaceStyle: React.CSSProperties =
    theme === 'light'
      ? { backgroundColor: 'rgba(248, 251, 255, 0.94)', borderColor: 'rgba(37, 99, 235, 0.28)' }
      : { backgroundColor: 'rgba(5, 14, 36, 0.94)', borderColor: 'rgba(147, 197, 253, 0.25)' };

  return (
    <div className="relative w-full h-[calc(100vh-7.25rem)] min-h-[540px] rounded-2xl overflow-hidden border border-blue-900/20 dark:border-[#E6C068]/35 shadow-2xl">
      {/* FULL-BLEED INTERACTIVE 3D THREE.JS BOARD STAGE (kept mounted for seamless 2D/3D morph) */}
      <div
        className={`absolute inset-0 transition-[opacity,transform,visibility] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          boardMode === '3d'
            ? 'opacity-100 scale-100 visible pointer-events-auto'
            : 'opacity-0 scale-[0.97] invisible pointer-events-none'
        }`}
        aria-hidden={boardMode !== '3d'}
      >
        <Board3DScene
          ref={boardRef}
          game={game}
          theme={theme}
          reducedMotion={reducedMotion}
          spaceQuality={spaceQuality}
          selectedSpace={selectedSpace}
          spotlightSpace={spotlightSpace}
          activePlayerId={currentPlayer?.id ?? null}
          onSelectSpace={handleSelectSpace}
        />
      </div>

      {/* HIGH-FIDELITY 2D PERIMETER BOARD (authentic logos, flags & smooth hop animations) */}
      <div
        className={`absolute inset-0 transition-[opacity,transform,visibility] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          boardMode === '2d'
            ? 'opacity-100 scale-100 visible pointer-events-auto'
            : 'opacity-0 scale-[1.03] invisible pointer-events-none'
        }`}
        aria-hidden={boardMode !== '2d'}
      >
        <Board2DView
          game={game}
          theme={theme}
          selectedSpace={selectedSpace}
          spotlightSpace={spotlightSpace}
          activePlayerId={currentPlayer?.id ?? null}
          displayPositions={displayPositions}
          hoppingSpace={hoppingSpace}
          onSelectSpace={handleSelectSpace}
          onInspectSpace={handleInspectSpace}
        />
      </div>

      {/* TOP MINIMAL BADGE BAR (Title + Active Turn + 2D/3D Toggle + Last Dice) */}
      <div className="pointer-events-none absolute top-3 inset-x-3 flex items-start justify-between gap-2 z-20">
        <div
          className="pointer-events-auto rounded-xl border px-3.5 py-2 shadow-lg flex items-center gap-3 max-w-[58%]"
          style={surfaceStyle}
        >
          <div className="min-w-0">
            <p className="font-display text-xs sm:text-sm font-bold text-slate-900 dark:text-[#F3D88E] leading-tight truncate">
              {boardMode === '3d' ? '3D' : '2D'} Empire Board · Round {game.currentRound}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate flex items-center gap-1.5 mt-0.5">
              {currentPlayer ? (
                <>
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-white/60"
                    style={{ backgroundColor: currentPlayer.color }}
                  />
                  <span className="font-semibold text-slate-900 dark:text-white">{currentPlayer.name}</span>
                  <span>·</span>
                  <span className="num font-medium">{formatMoney(currentPlayer.cashUnits, { compact: true })}</span>
                  <span className="hidden sm:inline">· Space #{currentPlayer.position}</span>
                </>
              ) : (
                <span>Add active players to begin</span>
              )}
            </p>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          {/* Smooth 2D / 3D Board Mode Switch */}
          <div
            className="rounded-xl border p-1 shadow-lg flex items-center gap-0.5"
            style={surfaceStyle}
            role="group"
            aria-label="Board view mode"
          >
            <button
              type="button"
              onClick={() => switchBoardMode('2d')}
              aria-pressed={boardMode === '2d'}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all duration-200 cursor-pointer ${
                boardMode === '2d'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-blue-500/15'
              }`}
              title="Switch to 2D Board view"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>2D</span>
            </button>
            <button
              type="button"
              onClick={() => switchBoardMode('3d')}
              aria-pressed={boardMode === '3d'}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-all duration-200 cursor-pointer ${
                boardMode === '3d'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-blue-500/15'
              }`}
              title="Switch to 3D Interactive Board view"
            >
              <Box className="w-3.5 h-3.5" />
              <span>3D</span>
            </button>
          </div>

          {lastDice && (
            <div
              className="hidden sm:flex rounded-xl border px-3 py-2 shadow-lg text-xs font-semibold text-slate-900 dark:text-white items-center gap-1.5"
              style={surfaceStyle}
            >
              <Dices className="w-3.5 h-3.5 text-amber-600 dark:text-[#F3D88E]" />
              <span className="num">
                {lastDice[0]} + {lastDice[1]} = {lastDice[0] + lastDice[1]}
              </span>
            </div>
          )}

          {/* Selected Space Quick Open Badge */}
          <button
            type="button"
            onClick={() => {
              setLandingActorId(currentPlayer?.id ?? null);
              setLandingOpen(true);
            }}
            className="rounded-xl border px-3 py-2 shadow-lg text-xs font-semibold text-slate-900 dark:text-white hover:border-amber-400 transition-colors cursor-pointer flex items-center gap-2"
            style={surfaceStyle}
            title="Inspect or act on selected space"
          >
            {selectedMeta.flagCode && <CountryFlag code={selectedMeta.flagCode} className="w-5 h-3.5" />}
            <span className="hidden md:inline truncate max-w-[140px]">
              #{selectedMeta.spaceNumber} {selectedMeta.name}
            </span>
            <Info className="w-3.5 h-3.5 text-blue-600 dark:text-sky-300 shrink-0" />
          </button>
        </div>
      </div>

      {/* BOTTOM COLLAPSIBLE CONTROL DOCK (Unobstructed 3D Center) */}
      <div className="absolute bottom-3 inset-x-3 z-20 flex flex-col items-center gap-2 pointer-events-none">
        {/* Optional Expandable Drawer Panels (Manual / History / Audio) */}
        <AnimatePresence>
          {!controlsCollapsed && drawerTab !== 'NONE' && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              transition={{ duration: 0.18 }}
              className="pointer-events-auto w-full max-w-2xl rounded-2xl border p-4 shadow-2xl text-xs"
              style={surfaceStyle}
            >
              {drawerTab === 'AUDIO' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold">
                      {audio.enabled ? <Volume2 className="w-4 h-4 text-emerald-500" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
                      <span>Procedural Board Sound Effects</span>
                    </div>
                    <div className="flex items-center gap-3 flex-1 min-w-[200px] max-w-xs">
                      <button
                        type="button"
                        onClick={toggleSound}
                        className="px-3 py-1.5 rounded-lg border border-blue-500/35 text-xs font-semibold text-slate-900 dark:text-white hover:bg-blue-500/15 cursor-pointer"
                      >
                        {audio.enabled ? 'Mute' : 'Unmute'}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={audio.volume}
                        onChange={(e) => changeVolume(Number(e.target.value))}
                        className="flex-1 accent-amber-400 cursor-pointer"
                        aria-label="Sound effects volume"
                      />
                      <span className="num w-9 text-right text-slate-600 dark:text-slate-300">
                        {Math.round(audio.volume * 100)}%
                      </span>
                    </div>
                  </div>
                  <div className="pt-2.5 border-t border-blue-900/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold">
                      <Sparkles className="w-4 h-4 text-sky-400" />
                      <span>3D Space Universe Detail</span>
                    </div>
                    <div className="flex items-center gap-1 rounded-lg border border-blue-500/25 p-0.5" role="group" aria-label="Space background quality">
                      <button
                        type="button"
                        onClick={() => switchSpaceQuality('high')}
                        aria-pressed={spaceQuality === 'high'}
                        className={`px-3 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                          spaceQuality === 'high'
                            ? 'bg-sky-500 text-slate-950'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-blue-500/15'
                        }`}
                      >
                        Full Galaxy
                      </button>
                      <button
                        type="button"
                        onClick={() => switchSpaceQuality('simplified')}
                        aria-pressed={spaceQuality === 'simplified'}
                        className={`px-3 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                          spaceQuality === 'simplified'
                            ? 'bg-sky-500 text-slate-950'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-blue-500/15'
                        }`}
                      >
                        Simplified
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {drawerTab === 'HISTORY' && (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  <p className="font-display font-semibold text-slate-900 dark:text-white">Recent Movement History</p>
                  {game.turnHistory.length === 0 ? (
                    <p className="text-slate-500 dark:text-slate-400">No moves recorded yet.</p>
                  ) : (
                    game.turnHistory.slice(0, 12).map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 py-1.5 border-b border-blue-900/10 dark:border-white/10"
                      >
                        <span className="font-medium text-slate-900 dark:text-white truncate">
                          R{t.roundNumber} · {t.playerName}
                        </span>
                        <span className="num text-slate-600 dark:text-slate-300 shrink-0">
                          {t.die1 && t.die2 ? `[${t.die1}+${t.die2}] ` : ''}#{t.fromPosition} → #{t.toPosition}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {drawerTab === 'MANUAL' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <form onSubmit={handleManualAdvance} className="space-y-2.5">
                    <p className="font-display font-semibold text-slate-900 dark:text-white">
                      Physical Dice / Move {currentPlayer ? currentPlayer.name : ''}
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      <Field label="Die 1">
                        <Input type="number" min={1} max={6} value={die1Input} onChange={(e) => setDie1Input(e.target.value)} placeholder="1–6" />
                      </Field>
                      <Field label="Die 2">
                        <Input type="number" min={1} max={6} value={die2Input} onChange={(e) => setDie2Input(e.target.value)} placeholder="1–6" />
                      </Field>
                      <Field label="Target">
                        <Input type="number" min={1} max={48} value={targetPosInput} onChange={(e) => setTargetPosInput(e.target.value)} placeholder="1–48" />
                      </Field>
                    </div>
                    <Button variant="primary" size="sm" type="submit" disabled={isLocked || !currentPlayer}>
                      Record Move
                    </Button>
                  </form>

                  <form onSubmit={handleCorrection} className="space-y-2.5">
                    <p className="font-display font-semibold text-slate-900 dark:text-white">Manual Position Correction</p>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Player">
                        <Select value={corrPlayerId} onChange={(e) => setCorrPlayerId(e.target.value)}>
                          {activePlayers.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Space (1–48)">
                        <Input type="number" min={1} max={48} value={corrPos} onChange={(e) => setCorrPos(e.target.value)} />
                      </Field>
                    </div>
                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <Input
                          value={corrReason}
                          onChange={(e) => setCorrReason(e.target.value)}
                          placeholder="Reason for correction..."
                        />
                      </div>
                      <Button variant="secondary" size="sm" type="submit" disabled={isLocked || !corrReason.trim()}>
                        Apply
                      </Button>
                    </div>
                  </form>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Compact Dock Bar */}
        <div
          className="pointer-events-auto rounded-2xl border shadow-2xl px-2.5 py-2 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2"
          style={surfaceStyle}
        >
          {!controlsCollapsed && (
            <>
              <Button
                variant="gold"
                size="md"
                onClick={handleRollAndMove}
                disabled={isLocked || !currentPlayer}
              >
                <Dices className="w-4 h-4" />
                {rolling
                  ? 'Rolling 3D Dice...'
                  : moving
                  ? 'Moving Token...'
                  : currentPlayer
                  ? `Roll & Move ${currentPlayer.name}`
                  : 'Add Players'}
              </Button>

              <div className="w-px h-6 bg-blue-900/15 dark:bg-white/15 mx-0.5 hidden sm:block" />

              {/* Camera Controls (3D mode) / Focus active player (both modes) */}
              {boardMode === '3d' && (
                <>
                  <button
                    type="button"
                    onClick={() => boardRef.current?.zoomStep(0.82)}
                    title="Zoom in"
                    aria-label="Zoom in"
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-blue-500/15 cursor-pointer"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => boardRef.current?.zoomStep(1.2)}
                    title="Zoom out"
                    aria-label="Zoom out"
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-blue-500/15 cursor-pointer"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  if (currentPlayer) {
                    setSelectedSpace(currentPlayer.position);
                  }
                  if (boardMode === '3d') {
                    boardRef.current?.focusActivePlayer();
                  }
                }}
                title="Focus active player"
                aria-label="Focus active player"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-blue-500/15 cursor-pointer"
              >
                <Crosshair className="w-4 h-4" />
              </button>
              {boardMode === '3d' && (
                <button
                  type="button"
                  onClick={() => boardRef.current?.resetCamera()}
                  title="Reset camera (R)"
                  aria-label="Reset camera"
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-blue-500/15 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}

              <div className="w-px h-6 bg-blue-900/15 dark:bg-white/15 mx-0.5 hidden sm:block" />

              {/* Drawer Toggles */}
              <button
                type="button"
                onClick={() => setDrawerTab((t) => (t === 'MANUAL' ? 'NONE' : 'MANUAL'))}
                title="Physical dice & position correction"
                aria-label="Manual dice and position"
                className={`px-2.5 min-h-[36px] rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  drawerTab === 'MANUAL'
                    ? 'bg-blue-600/20 text-blue-700 dark:text-sky-300'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-blue-500/15'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Manual</span>
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab((t) => (t === 'HISTORY' ? 'NONE' : 'HISTORY'))}
                title="Turn history"
                aria-label="Turn history"
                className={`px-2.5 min-h-[36px] rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  drawerTab === 'HISTORY'
                    ? 'bg-blue-600/20 text-blue-700 dark:text-sky-300'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-blue-500/15'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Moves</span>
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab((t) => (t === 'AUDIO' ? 'NONE' : 'AUDIO'))}
                title="Sound & 3D Space FX settings"
                aria-label="Sound and space effects settings"
                className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl cursor-pointer ${
                  drawerTab === 'AUDIO'
                    ? 'bg-blue-600/20 text-blue-700 dark:text-sky-300'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-blue-500/15'
                }`}
              >
                {audio.enabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setControlsCollapsed((v) => !v)}
            title={controlsCollapsed ? 'Show board controls (H)' : 'Hide board controls (H)'}
            aria-label={controlsCollapsed ? 'Show controls' : 'Hide controls'}
            className="px-2.5 min-h-[36px] rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-blue-500/15 inline-flex items-center gap-1 cursor-pointer"
          >
            {controlsCollapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            <span>{controlsCollapsed ? 'Controls' : 'Hide'}</span>
          </button>
        </div>
      </div>

      {/* EVENT-DRIVEN LANDING ANIMATION & REAL GAMEPLAY ACTION MODAL */}
      <LandingAnimationModal
        open={landingOpen}
        spaceNumber={selectedSpace}
        game={game}
        actorPlayer={landingActor}
        onClose={handleCloseLanding}
        onGameUpdated={onGameUpdated}
        onTriggerFX={(fx) => setFxEvent(fx)}
        onOpenProperty={onOpenProperty}
        onNavigate={onNavigate}
        onToast={onToast}
      />

      {/* TRANSIENT TRANSACTION CONFETTI / COIN FX */}
      <TransactionFX event={fxEvent} onDone={() => setFxEvent(null)} />
    </div>
  );
}
