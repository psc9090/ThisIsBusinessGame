/**
 * Event-Driven Landing Animation Engine & Global Transaction FX for
 * the 3D THIS IS BUSINESS Board.
 *
 * Guarantees:
 *  - Every financial readout comes directly from authoritative backend API responses.
 *  - Animations NEVER invent rewards, alter stock probabilities, or trigger duplicate txns.
 *  - Crisp rgba(...) surfaces (zero heavy backdrop-blur over active WebGL canvas).
 *  - Keyed by unique committed transaction IDs for confetti / coin bursts.
 */
import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Trophy,
  Sparkles,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  Building2,
  Coins,
  CheckCircle2,
  ArrowRight,
  ArrowUpCircle,
  Landmark,
} from 'lucide-react';
import { api, newIdempotencyKey } from '../lib/api.ts';
import { AUTHORITATIVE_BOARD_SPACES, REGION_LABELS } from '../shared/catalog.ts';
import { formatMoney, parseMoneyToUnits } from '../shared/money.ts';
import { computePropertyCurrentRentUnits, computeUpgradeCostUnits, getRentSourceLabel } from '../shared/rules.ts';
import type {
  CardDrawRecord,
  GameRecord,
  PendingCardDraw,
  Player,
  StockInvestmentRecord,
} from '../shared/types.ts';
import { AnimatedNumber, Button, Input } from '../components/ui.tsx';
import { getCompanyAsset, getFlagAssetPath } from './assetRegistry.ts';
import { soundEngine } from './soundEngine.ts';

/** Authentic official SVG National Flag (local /assets/flags/*.svg) with optional waving motion. */
export function CountryFlag({
  code,
  className = 'w-12 h-8',
  wave = false,
}: {
  code: string;
  className?: string;
  wave?: boolean;
}) {
  const path = getFlagAssetPath(code);
  const [failed, setFailed] = useState(false);

  if (!path || failed) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-md bg-slate-800 border border-white/30 text-[10px] font-bold text-white shrink-0 ${className}`}
      >
        {code.toUpperCase()}
      </span>
    );
  }

  return (
    <img
      src={path}
      alt={`${code.toUpperCase()} national flag`}
      onError={() => setFailed(true)}
      draggable={false}
      className={`rounded-md shadow-md ring-1 ring-white/35 object-cover shrink-0 ${wave ? 'flag-waving' : ''} ${className}`}
    />
  );
}

/** Authentic original company logo medallion with smart platinum/obsidian contrast & clean wordmark fallback. */
export function CompanyEmblem({ name, size = 'lg' }: { name: string; size?: 'sm' | 'lg' }) {
  const asset = getCompanyAsset(name);
  const [failed, setFailed] = useState(false);
  const dim = size === 'lg' ? 'w-24 h-16 px-2.5 py-2' : 'w-14 h-10 px-1.5 py-1';
  const isObsidian = asset?.plateTone === 'obsidian';

  useEffect(() => {
    setFailed(false);
  }, [name]);

  return (
    <div
      className={`${dim} rounded-xl flex items-center justify-center shadow-lg border-2 shrink-0 select-none overflow-hidden`}
      style={{
        background: isObsidian
          ? 'linear-gradient(160deg, #162952 0%, #071024 100%)'
          : 'linear-gradient(160deg, #FAF5EA 0%, #DCD0B6 100%)',
        borderColor: isObsidian ? (asset?.accentGlow ?? '#60A5FA') : '#E6C068',
        boxShadow: `0 6px 20px -4px ${asset?.accentGlow ?? '#60A5FA'}55`,
      }}
    >
      {asset && !failed ? (
        <img
          src={asset.logoPath}
          alt={`${name} logo`}
          onError={() => setFailed(true)}
          draggable={false}
          className="w-full h-full object-contain"
        />
      ) : (
        <span
          className="font-display font-bold text-center leading-tight"
          style={{
            fontSize: size === 'lg' ? '12px' : '9px',
            color: isObsidian ? '#F8FAFC' : (asset?.brandColor ?? '#0F172A'),
          }}
        >
          {name}
        </span>
      )}
    </div>
  );
}

export interface TransactionFXEvent {
  id: string;
  kind: 'GAIN' | 'LOSS' | 'BUY' | 'RENT' | 'BANK' | 'WARNING';
  label: string;
  amountText?: string;
}

const CONFETTI_COLORS = ['#FDE047', '#34D399', '#60A5FA', '#FB923C', '#C084FC', '#F472B6'];

/** Lightweight transient coin/confetti burst keyed strictly to real committed transaction IDs. */
export function TransactionFX({ event, onDone }: { event: TransactionFXEvent | null; onDone: () => void }) {
  useEffect(() => {
    if (!event) return;
    const t = window.setTimeout(onDone, 2400);
    return () => window.clearTimeout(t);
  }, [event, onDone]);

  return (
    <AnimatePresence>
      {event && (
        <motion.div
          key={event.id}
          initial={{ opacity: 0, y: -16, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -24, scale: 0.95 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="fixed top-20 left-1/2 -translate-x-1/2 z-[70] pointer-events-none flex flex-col items-center"
        >
          {/* Confetti particles for celebratory events */}
          {(event.kind === 'GAIN' || event.kind === 'BUY') && (
            <div className="relative w-0 h-0">
              {Array.from({ length: 18 }).map((_, i) => {
                const angle = (i / 18) * Math.PI * 2;
                const dist = 55 + (i % 3) * 32;
                return (
                  <motion.span
                    key={i}
                    initial={{ x: 0, y: 0, opacity: 1, scale: 1, rotate: 0 }}
                    animate={{
                      x: Math.cos(angle) * dist,
                      y: Math.sin(angle) * dist * 0.7 - 20,
                      opacity: 0,
                      scale: 0.6,
                      rotate: 220,
                    }}
                    transition={{ duration: 1.05, ease: 'easeOut' }}
                    className="absolute w-2.5 h-2.5 rounded-sm"
                    style={{ backgroundColor: CONFETTI_COLORS[i % CONFETTI_COLORS.length] }}
                  />
                );
              })}
            </div>
          )}

          <div
            className="flex items-center gap-3 px-5 py-3 rounded-2xl border shadow-2xl"
            style={{
              backgroundColor:
                event.kind === 'LOSS' || event.kind === 'WARNING'
                  ? 'rgba(55, 10, 22, 0.96)'
                  : event.kind === 'BUY'
                  ? 'rgba(42, 30, 8, 0.96)'
                  : event.kind === 'GAIN'
                  ? 'rgba(6, 44, 34, 0.96)'
                  : 'rgba(10, 22, 50, 0.96)',
              borderColor:
                event.kind === 'LOSS' || event.kind === 'WARNING'
                  ? 'rgba(251, 113, 133, 0.75)'
                  : event.kind === 'BUY'
                  ? 'rgba(243, 216, 142, 0.85)'
                  : event.kind === 'GAIN'
                  ? 'rgba(52, 211, 153, 0.8)'
                  : 'rgba(96, 165, 250, 0.65)',
            }}
          >
            {event.kind === 'GAIN' && <Coins className="w-5 h-5 text-emerald-300" />}
            {event.kind === 'LOSS' && <Coins className="w-5 h-5 text-rose-300" />}
            {event.kind === 'BUY' && <Trophy className="w-5 h-5 text-[#FDE047]" />}
            {event.kind === 'RENT' && <Coins className="w-5 h-5 text-amber-300" />}
            {event.kind === 'BANK' && <Landmark className="w-5 h-5 text-sky-300" />}
            {event.kind === 'WARNING' && <AlertTriangle className="w-5 h-5 text-rose-400" />}
            <div className="text-sm font-semibold text-white whitespace-nowrap">
              {event.label}
              {event.amountText && (
                <span
                  className={`num ml-2 font-bold ${
                    event.kind === 'LOSS' || event.kind === 'WARNING'
                      ? 'text-rose-300'
                      : event.kind === 'BUY'
                      ? 'text-[#FDE047]'
                      : 'text-emerald-300'
                  }`}
                >
                  {event.amountText}
                </span>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Treasure chest visual for BUSINESS_EVENT landing animation */
function AnimatedTreasureChest({ opened }: { opened: boolean }) {
  return (
    <div className="relative mx-auto w-36 h-28 flex items-center justify-center select-none">
      {/* Radiant portal halo */}
      <motion.div
        animate={{ scale: opened ? [1, 1.35, 1.2] : [0.92, 1.05, 0.92], opacity: opened ? [0.5, 1, 0.85] : [0.35, 0.6, 0.35] }}
        transition={{ duration: opened ? 0.7 : 2.2, repeat: opened ? 0 : Infinity }}
        className="absolute inset-0 rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(253,224,71,0.55) 0%, rgba(168,85,247,0.45) 45%, rgba(249,115,22,0) 75%)',
        }}
      />

      {/* Flying coins on open */}
      {opened &&
        Array.from({ length: 10 }).map((_, i) => (
          <motion.span
            key={i}
            initial={{ y: 12, x: 0, opacity: 1, scale: 0.6 }}
            animate={{
              y: -58 - (i % 3) * 18,
              x: (i - 4.5) * 14,
              opacity: [1, 1, 0],
              scale: [0.6, 1.15, 0.8],
            }}
            transition={{ duration: 0.95, delay: i * 0.04, ease: 'easeOut' }}
            className="absolute w-4 h-4 rounded-full bg-gradient-to-br from-[#FFF6C2] to-[#CA8A04] border border-amber-900/40 shadow-md z-20"
          />
        ))}

      {/* Chest body */}
      <motion.svg
        viewBox="0 0 120 96"
        className="w-32 h-24 relative z-10 drop-shadow-[0_12px_20px_rgba(0,0,0,0.6)]"
        animate={opened ? { scale: [1, 1.08, 1] } : { rotate: [-2.5, 2.5, -2.5, 0] }}
        transition={opened ? { duration: 0.45 } : { duration: 0.65, repeat: Infinity, repeatDelay: 0.7 }}
      >
        {/* Inner golden glow visible when lid opens */}
        {opened && <ellipse cx="60" cy="40" rx="44" ry="16" fill="#FEF08A" opacity="0.9" />}
        {/* Lid */}
        <motion.g
          style={{ originX: '60px', originY: '42px' }}
          animate={opened ? { y: -14, rotateX: 48 } : { y: 0, rotateX: 0 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
        >
          <path d="M16 42 Q16 14 60 14 Q104 14 104 42 Z" fill="#92400E" stroke="#F59E0B" strokeWidth="4" />
          <rect x="34" y="16" width="8" height="26" fill="#FBBF24" />
          <rect x="78" y="16" width="8" height="26" fill="#FBBF24" />
        </motion.g>
        {/* Base */}
        <rect x="14" y="42" width="92" height="42" rx="6" fill="#78350F" stroke="#F59E0B" strokeWidth="4" />
        <rect x="34" y="42" width="8" height="42" fill="#FBBF24" />
        <rect x="78" y="42" width="8" height="42" fill="#FBBF24" />
        {/* Lock plate */}
        <rect x="50" y="38" width="20" height="22" rx="5" fill="#FDE047" stroke="#92400E" strokeWidth="2.5" />
        <circle cx="60" cy="48" r="3" fill="#451A03" />
      </motion.svg>
    </div>
  );
}

/** Cinematic SVG Market Chart for STOCK_EXCHANGE */
function StockMarketChart({ mode }: { mode: 'VOLATILE' | 'BULL' | 'BEAR' }) {
  const path =
    mode === 'BULL'
      ? 'M 10 85 L 45 72 L 80 76 L 125 46 L 165 52 L 210 22 L 250 12'
      : mode === 'BEAR'
      ? 'M 10 18 L 48 28 L 85 24 L 130 58 L 168 50 L 215 76 L 250 88'
      : 'M 10 52 L 50 32 L 90 70 L 130 28 L 175 68 L 215 36 L 250 50';
  const stroke = mode === 'BULL' ? '#34D399' : mode === 'BEAR' ? '#FB7185' : '#60A5FA';

  return (
    <div className="rounded-xl p-3 border border-white/10 bg-[#040c20]">
      <svg viewBox="0 0 260 100" className="w-full h-24 overflow-visible">
        {[20, 50, 80].map((y) => (
          <line key={y} x1="0" y1={y} x2="260" y2={y} stroke="rgba(148,163,184,0.16)" strokeDasharray="4 4" />
        ))}
        <motion.path
          key={mode}
          d={path}
          fill="none"
          stroke={stroke}
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: mode === 'VOLATILE' ? 0.6 : 0.85, ease: 'easeOut' }}
        />
      </svg>
    </div>
  );
}

export interface LandingModalProps {
  open: boolean;
  spaceNumber: number;
  game: GameRecord;
  actorPlayer: Player | null;
  onClose: () => void;
  onGameUpdated: (next: GameRecord) => void;
  onTriggerFX: (fx: TransactionFXEvent) => void;
  onOpenProperty: (spaceNumber: number) => void;
  onNavigate: (view: string, space?: number) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

export function LandingAnimationModal({
  open,
  spaceNumber,
  game,
  actorPlayer,
  onClose,
  onGameUpdated,
  onTriggerFX,
  onOpenProperty,
  onNavigate,
  onToast,
}: LandingModalProps) {
  const space = AUTHORITATIVE_BOARD_SPACES.find((s) => s.spaceNumber === spaceNumber) ?? AUTHORITATIVE_BOARD_SPACES[0];
  const prop = game.properties.find((p) => p.spaceNumber === spaceNumber) ?? null;
  const owner = prop?.ownerPlayerId ? game.players.find((p) => p.id === prop.ownerPlayerId) ?? null : null;
  const rentCalc = prop ? computePropertyCurrentRentUnits(prop, game.rentRules) : null;
  const upgradeCost = prop ? computeUpgradeCostUnits(prop, game.upgradeRules) : null;

  const [busy, setBusy] = useState(false);
  const [justBought, setJustBought] = useState(false);
  const [confirmingRent, setConfirmingRent] = useState(false);
  const [justPaidRent, setJustPaidRent] = useState<{
    txId: string;
    amountUnits: number;
    recipientName: string;
    balanceAfterUnits: number;
  } | null>(null);

  // Business Event / Tax card draw state
  const [chestOpened, setChestOpened] = useState(false);
  const [pendingDraw, setPendingDraw] = useState<PendingCardDraw | null>(null);
  const [confirmedDraw, setConfirmedDraw] = useState<CardDrawRecord | null>(null);
  const [insuffAction, setInsuffAction] = useState<string>('BLOCK');

  // Stock Exchange state
  const [stockAmount, setStockAmount] = useState('50');
  const [stockDie1, setStockDie1] = useState('3');
  const [stockDie2, setStockDie2] = useState('4');
  const [stockPhase, setStockPhase] = useState<'IDLE' | 'VOLATILE' | 'RESULT'>('IDLE');
  const [stockRecord, setStockRecord] = useState<StockInvestmentRecord | null>(null);

  // Reset modal internal state whenever a new space opens
  useEffect(() => {
    if (!open) return;
    setBusy(false);
    setJustBought(false);
    setConfirmingRent(false);
    setJustPaidRent(null);
    setChestOpened(false);
    setPendingDraw(null);
    setConfirmedDraw(null);
    setStockPhase('IDLE');
    setStockRecord(null);
    if (space.type === 'START') soundEngine.playStartBonus();
  }, [open, spaceNumber, space.type]);

  // Trigger keyboard Escape close
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  const handleDrawDeck = async (deckType: 'BUSINESS_EVENT' | 'TAX') => {
    if (!actorPlayer || busy) return;
    setBusy(true);
    try {
      if (deckType === 'BUSINESS_EVENT') {
        soundEngine.playChestOpen();
        setChestOpened(true);
      } else {
        soundEngine.playCoinLoss();
      }
      const res = await api.drawCard(game.id, {
        deckType,
        playerId: actorPlayer.id,
        boardSpace: spaceNumber,
        idempotencyKey: newIdempotencyKey('drw'),
      });
      onGameUpdated(res.game);
      setPendingDraw(res.pendingDraw);
      if (res.reshuffled) {
        onToast('info', `${deckType === 'BUSINESS_EVENT' ? 'Event' : 'Tax'} deck completed a cycle and reshuffled.`);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to draw card.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDraw = async () => {
    if (!pendingDraw || busy) return;
    setBusy(true);
    try {
      const res = await api.confirmCardDraw(game.id, {
        pendingDrawId: pendingDraw.id,
        insufficientFundsAction: pendingDraw.deckType === 'TAX' ? insuffAction : undefined,
        idempotencyKey: newIdempotencyKey('cfd'),
      });
      onGameUpdated(res.game);
      setConfirmedDraw(res.drawRecord);
      setPendingDraw(null);
      if (res.drawRecord.deckType === 'BUSINESS_EVENT') {
        soundEngine.playCoinGain();
        soundEngine.playConfetti();
        onTriggerFX({
          id: res.transaction.id,
          kind: 'GAIN',
          label: `${res.drawRecord.playerName} earned`,
          amountText: `+${formatMoney(res.drawRecord.resolvedAmountUnits, { compact: true })}`,
        });
      } else {
        soundEngine.playCoinLoss();
        onTriggerFX({
          id: res.transaction.id,
          kind: 'LOSS',
          label: `${res.drawRecord.playerName} paid tax`,
          amountText: `−${formatMoney(res.drawRecord.resolvedAmountUnits, { compact: true })}`,
        });
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not apply card.');
    } finally {
      setBusy(false);
    }
  };

  const handleBuyProperty = async () => {
    if (!actorPlayer || !prop || busy) return;
    setBusy(true);
    try {
      const res = await api.buyProperty(game.id, spaceNumber, {
        playerId: actorPlayer.id,
        idempotencyKey: newIdempotencyKey('buy'),
      });
      onGameUpdated(res.game);
      setJustBought(true);
      soundEngine.playPropertyBuy();
      soundEngine.playConfetti();
      onTriggerFX({
        id: res.transaction.id,
        kind: 'BUY',
        label: `${actorPlayer.name} acquired ${space.name}!`,
        amountText: formatMoney(prop.purchasePriceUnits, { compact: true }),
      });
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Purchase failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePayRent = async () => {
    if (!actorPlayer || !prop || !owner || busy || justPaidRent) return;
    setBusy(true);
    try {
      const res = await api.collectRent(game.id, spaceNumber, {
        payerPlayerId: actorPlayer.id,
        idempotencyKey: newIdempotencyKey('rnt'),
      });
      onGameUpdated(res.game);
      const updatedPayer = res.game.players.find((p) => p.id === actorPlayer.id);
      const recipientName = game.rentRules.payOwnerDirectly ? owner.name : 'Central Bank';
      setConfirmingRent(false);
      setJustPaidRent({
        txId: res.transaction.id,
        amountUnits: res.rentUnits,
        recipientName,
        balanceAfterUnits: updatedPayer?.cashUnits ?? Math.max(0, actorPlayer.cashUnits - res.rentUnits),
      });
      soundEngine.playBankTx();
      onTriggerFX({
        id: res.transaction.id,
        kind: 'RENT',
        label: `${actorPlayer.name} paid rent to ${recipientName}`,
        amountText: `−${formatMoney(res.rentUnits, { compact: true })}`,
      });
      onToast(
        'success',
        `Rent paid: ${actorPlayer.name} → ${recipientName} (${formatMoney(res.rentUnits, { compact: true })}).`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Rent payment failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpgradeProperty = async () => {
    if (!prop || busy) return;
    setBusy(true);
    try {
      const res = await api.upgradeProperty(game.id, spaceNumber, {
        idempotencyKey: newIdempotencyKey('upg'),
      });
      onGameUpdated(res.game);
      soundEngine.playCoinGain();
      onTriggerFX({
        id: res.transaction.id,
        kind: 'BUY',
        label: `${space.name} upgraded!`,
        amountText: `Lv ${prop.upgradeLevel + 1}`,
      });
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Upgrade failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleStockInvest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actorPlayer || busy) return;
    const parsed = parseMoneyToUnits(stockAmount, { maxDecimals: 2 });
    if (!parsed.ok) {
      onToast('error', parsed.error);
      return;
    }
    setBusy(true);
    setStockPhase('VOLATILE');
    try {
      const apiPromise = api.investStock(game.id, {
        playerId: actorPlayer.id,
        amountRaw: stockAmount,
        die1: Number(stockDie1) || 3,
        die2: Number(stockDie2) || 4,
        boardSpace: spaceNumber,
        idempotencyKey: newIdempotencyKey('stk'),
      });
      await new Promise((r) => window.setTimeout(r, 750));
      const res = await apiPromise;
      onGameUpdated(res.game);
      setStockRecord(res.record);
      setStockPhase('RESULT');
      if (res.record.category === 'PROFIT') {
        soundEngine.playStockBull();
        soundEngine.playConfetti();
        onTriggerFX({
          id: res.transaction.id,
          kind: 'GAIN',
          label: `Bull Market +${res.record.percentage}%`,
          amountText: `+${formatMoney(res.record.deltaUnits, { compact: true })}`,
        });
      } else {
        soundEngine.playStockBear();
        onTriggerFX({
          id: res.transaction.id,
          kind: 'LOSS',
          label: `Bear Market ${res.record.percentage}%`,
          amountText: formatMoney(res.record.deltaUnits, { compact: true }),
        });
      }
    } catch (err) {
      setStockPhase('IDLE');
      onToast('error', err instanceof Error ? err.message : 'Stock investment failed.');
    } finally {
      setBusy(false);
    }
  };

  const borderColor =
    space.type === 'START'
      ? 'rgba(253, 224, 71, 0.7)'
      : space.type === 'BUSINESS_EVENT'
      ? 'rgba(192, 132, 252, 0.7)'
      : space.type === 'TAX'
      ? 'rgba(251, 113, 133, 0.75)'
      : space.type === 'STOCK_EXCHANGE'
      ? 'rgba(52, 211, 153, 0.72)'
      : 'rgba(96, 165, 250, 0.65)';

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5" role="dialog" aria-modal="true">
          {/* Dark dim scrim without heavy backdrop-blur to keep WebGL crisp & fast */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !busy && onClose()}
            className="fixed inset-0"
            style={{ backgroundColor: 'rgba(2, 6, 20, 0.68)' }}
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl overflow-hidden text-slate-100 shadow-2xl border"
            style={{
              background: 'linear-gradient(155deg, rgba(10, 26, 62, 0.98) 0%, rgba(4, 11, 30, 0.99) 100%)',
              borderColor,
            }}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-white/10">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                  Space #{space.spaceNumber} · {actorPlayer ? actorPlayer.name : 'Board Inspector'}
                </p>
                <h3 className="font-display text-xl font-bold text-white leading-tight mt-0.5">{space.name}</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                aria-label="Close landing panel"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4">
              {/* ── START ─────────────────────────────────────────────────── */}
              {space.type === 'START' && (
                <div className="text-center space-y-4">
                  <div className="relative mx-auto w-28 h-28 flex items-center justify-center rounded-full border-2 border-[#FDE047]/80 bg-gradient-to-br from-amber-400/30 to-emerald-500/20 shadow-[0_0_40px_rgba(253,224,71,0.4)]">
                    <Trophy className="w-14 h-14 text-[#FDE047]" />
                  </div>
                  <div className="space-y-1">
                    <p className="font-display text-2xl font-bold text-[#FDE047]">Start Space Milestone</p>
                    <p className="text-sm text-slate-300">
                      Configured landing bonus:{' '}
                      <span className="num font-bold text-emerald-300">
                        {formatMoney(game.bankRules.startLandingRewardUnits, { compact: true })}
                      </span>
                    </p>
                    <p className="text-xs text-slate-400">
                      Passing START automatically rewards{' '}
                      <span className="num font-semibold text-slate-200">
                        {formatMoney(game.bankRules.startPassingRewardUnits, { compact: true })}
                      </span>{' '}
                      during turn commits (never double-awarded here).
                    </p>
                  </div>
                  <Button variant="gold" className="w-full" onClick={onClose}>
                    Continue Playing
                  </Button>
                </div>
              )}

              {/* ── BUSINESS EVENT ────────────────────────────────────────── */}
              {space.type === 'BUSINESS_EVENT' && (
                <div className="space-y-4 text-center">
                  <AnimatedTreasureChest opened={chestOpened || Boolean(pendingDraw || confirmedDraw)} />

                  {!pendingDraw && !confirmedDraw && (
                    <>
                      <p className="text-sm text-slate-300">
                        Open the golden chest to draw the next card from the 50-card Business Event deck.
                      </p>
                      <Button
                        variant="gold"
                        size="lg"
                        className="w-full"
                        disabled={!actorPlayer || busy}
                        onClick={() => handleDrawDeck('BUSINESS_EVENT')}
                      >
                        <Sparkles className="w-4 h-4" />
                        {busy ? 'Opening Chest...' : 'Open Treasure Chest & Draw Card'}
                      </Button>
                    </>
                  )}

                  {pendingDraw && (
                    <motion.div
                      initial={{ opacity: 0, rotateY: 75 }}
                      animate={{ opacity: 1, rotateY: 0 }}
                      transition={{ duration: 0.45 }}
                      className="rounded-xl p-4 border border-purple-400/50 bg-[#1a1040]/90 text-left space-y-2"
                    >
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-purple-300">
                        Event Card #{pendingDraw.cardNumber}
                      </p>
                      <p className="font-display text-lg font-bold text-white">{pendingDraw.cardTitle}</p>
                      <p className="text-sm text-slate-300">{pendingDraw.cardDescription}</p>
                      <div className="pt-2 flex items-center justify-between border-t border-white/10">
                        <span className="text-xs text-slate-400">Resolved Reward</span>
                        <span className="num text-xl font-bold text-emerald-300">
                          +{formatMoney(pendingDraw.resolvedAmountUnits, { compact: true })}
                        </span>
                      </div>
                      <Button
                        variant="emerald"
                        size="lg"
                        className="w-full mt-2"
                        disabled={busy}
                        onClick={handleConfirmDraw}
                      >
                        <Coins className="w-4 h-4" />
                        {busy ? 'Applying...' : 'Confirm & Collect Reward'}
                      </Button>
                    </motion.div>
                  )}

                  {confirmedDraw && (
                    <div className="rounded-xl p-4 border border-emerald-400/50 bg-emerald-950/50 space-y-2">
                      <CheckCircle2 className="w-8 h-8 text-emerald-300 mx-auto" />
                      <p className="font-display text-lg font-bold text-white">{confirmedDraw.cardTitle}</p>
                      <p className="num text-2xl font-bold text-emerald-300">
                        +<AnimatedNumber value={confirmedDraw.resolvedAmountUnits} format={(v) => formatMoney(Math.round(v), { compact: true })} />
                      </p>
                      <p className="text-xs text-slate-300">
                        Balance updated: {formatMoney(confirmedDraw.playerBalanceAfterUnits, { compact: true })}
                      </p>
                      <Button variant="gold" className="w-full mt-2" onClick={onClose}>
                        Done
                      </Button>
                    </div>
                  )}

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onNavigate('events', spaceNumber);
                    }}
                  >
                    Open Full Events Console <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              )}

              {/* ── TAX / PENALTY ─────────────────────────────────────────── */}
              {space.type === 'TAX' && (
                <div className="space-y-4 text-center">
                  <div className="mx-auto w-24 h-24 rounded-2xl border-2 border-rose-400/70 bg-rose-950/60 flex flex-col items-center justify-center shadow-[0_0_32px_rgba(244,63,94,0.45)]">
                    <AlertTriangle className="w-10 h-10 text-rose-400" />
                    <span className="text-[10px] font-bold tracking-widest text-rose-200 mt-1">TREASURY</span>
                  </div>

                  {!pendingDraw && !confirmedDraw && (
                    <>
                      <p className="text-sm text-slate-300">
                        Draw the next assessment from the 40-card Government Tax &amp; Penalty deck.
                      </p>
                      <Button
                        variant="danger"
                        size="lg"
                        className="w-full"
                        disabled={!actorPlayer || busy}
                        onClick={() => handleDrawDeck('TAX')}
                      >
                        {busy ? 'Drawing Notice...' : 'Draw Tax Assessment'}
                      </Button>
                    </>
                  )}

                  {pendingDraw && (
                    <div className="rounded-xl p-4 border border-rose-400/50 bg-[#2e0c18]/90 text-left space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-300">
                        Tax Notice #{pendingDraw.cardNumber}
                      </p>
                      <p className="font-display text-lg font-bold text-white">{pendingDraw.cardTitle}</p>
                      <p className="text-sm text-slate-300">{pendingDraw.cardDescription}</p>
                      <div className="pt-2 flex items-center justify-between border-t border-white/10">
                        <span className="text-xs text-slate-400">Amount Due</span>
                        <span className="num text-xl font-bold text-rose-300">
                          −{formatMoney(pendingDraw.resolvedAmountUnits, { compact: true })}
                        </span>
                      </div>
                      {actorPlayer && actorPlayer.cashUnits < pendingDraw.resolvedAmountUnits && (
                        <div className="pt-2 space-y-1.5">
                          <label className="text-[11px] text-amber-300 font-medium block">
                            Insufficient cash — choose banker handling:
                          </label>
                          <select
                            value={insuffAction}
                            onChange={(e) => setInsuffAction(e.target.value)}
                            className="w-full rounded-lg bg-[#0a1226] border border-white/20 px-3 py-2 text-xs text-white"
                          >
                            <option value="BLOCK">Block &amp; Wait for Funds</option>
                            <option value="PARTIAL">Pay Available Cash Only</option>
                            <option value="DEBT">Allow Negative Balance (Debt)</option>
                          </select>
                        </div>
                      )}
                      <Button
                        variant="danger"
                        size="lg"
                        className="w-full mt-2"
                        disabled={busy}
                        onClick={handleConfirmDraw}
                      >
                        {busy ? 'Processing...' : 'Confirm Payment to Treasury'}
                      </Button>
                    </div>
                  )}

                  {confirmedDraw && (
                    <div className="rounded-xl p-4 border border-rose-400/50 bg-rose-950/45 space-y-2">
                      <p className="font-display text-lg font-bold text-white">{confirmedDraw.cardTitle}</p>
                      <p className="num text-2xl font-bold text-rose-300">
                        −<AnimatedNumber value={confirmedDraw.resolvedAmountUnits} format={(v) => formatMoney(Math.round(v), { compact: true })} />
                      </p>
                      <p className="text-xs text-slate-300">
                        New Balance:{' '}
                        <span className="num font-semibold text-white">
                          <AnimatedNumber
                            value={confirmedDraw.playerBalanceAfterUnits}
                            format={(v) => formatMoney(Math.round(v), { compact: true })}
                          />
                        </span>
                      </p>
                      <Button variant="secondary" className="w-full mt-2" onClick={onClose}>
                        Done
                      </Button>
                    </div>
                  )}

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onNavigate('events:tax', spaceNumber);
                    }}
                  >
                    Open Full Tax Console <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              )}

              {/* ── STOCK EXCHANGE ────────────────────────────────────────── */}
              {space.type === 'STOCK_EXCHANGE' && (
                <div className="space-y-4">
                  <StockMarketChart
                    mode={
                      stockPhase === 'VOLATILE'
                        ? 'VOLATILE'
                        : stockRecord
                        ? stockRecord.category === 'PROFIT'
                          ? 'BULL'
                          : 'BEAR'
                        : 'BULL'
                    }
                  />

                  {stockPhase === 'IDLE' && (
                    <form onSubmit={handleStockInvest} className="space-y-3">
                      <p className="text-xs text-slate-300">
                        Fixed rule: 60% Profit (+20% to +300%) / 40% Loss (−20% to −100%). Outcome is server-side CSPRNG.
                      </p>
                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="col-span-3 sm:col-span-1">
                          <label className="block text-[11px] text-slate-300 mb-1">Amount (M USD)</label>
                          <Input
                            type="text"
                            inputMode="decimal"
                            value={stockAmount}
                            onChange={(e) => setStockAmount(e.target.value)}
                            className="num bg-[#051029] text-white border-white/20"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-300 mb-1">Die 1</label>
                          <Input
                            type="number"
                            min={1}
                            max={6}
                            value={stockDie1}
                            onChange={(e) => setStockDie1(e.target.value)}
                            className="num bg-[#051029] text-white border-white/20"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-300 mb-1">Die 2</label>
                          <Input
                            type="number"
                            min={1}
                            max={6}
                            value={stockDie2}
                            onChange={(e) => setStockDie2(e.target.value)}
                            className="num bg-[#051029] text-white border-white/20"
                          />
                        </div>
                      </div>
                      <Button variant="emerald" size="lg" type="submit" className="w-full" disabled={!actorPlayer || busy}>
                        <TrendingUp className="w-4 h-4" />
                        Invest {stockAmount || '0'}M USD on Exchange
                      </Button>
                    </form>
                  )}

                  {stockPhase === 'VOLATILE' && (
                    <p className="text-center text-sm font-semibold text-sky-300 py-3">
                      Executing trade on live market floor...
                    </p>
                  )}

                  {stockPhase === 'RESULT' && stockRecord && (
                    <div
                      className={`rounded-xl p-4 border space-y-2 text-center ${
                        stockRecord.category === 'PROFIT'
                          ? 'border-emerald-400/60 bg-emerald-950/55'
                          : 'border-rose-400/60 bg-rose-950/55'
                      }`}
                    >
                      <div className="flex items-center justify-center gap-2 font-display text-xl font-bold">
                        {stockRecord.category === 'PROFIT' ? (
                          <>
                            <TrendingUp className="w-6 h-6 text-emerald-300" />
                            <span className="text-emerald-300">BULL MARKET +{stockRecord.percentage}%</span>
                          </>
                        ) : (
                          <>
                            <TrendingDown className="w-6 h-6 text-rose-300" />
                            <span className="text-rose-300">BEAR MARKET {stockRecord.percentage}%</span>
                          </>
                        )}
                      </div>
                      <p className="num text-2xl font-bold text-white">
                        {stockRecord.deltaUnits >= 0 ? '+' : ''}
                        <AnimatedNumber value={stockRecord.deltaUnits} format={(v) => formatMoney(Math.round(v), { compact: true })} />
                      </p>
                      <p className="text-xs text-slate-300">
                        Returned: <span className="num font-semibold text-white">{formatMoney(stockRecord.returnUnits, { compact: true })}</span>
                        {' · '}New Balance:{' '}
                        <span className="num font-semibold text-white">{formatMoney(stockRecord.playerBalanceAfterUnits, { compact: true })}</span>
                      </p>
                      <Button variant="gold" className="w-full mt-2" onClick={onClose}>
                        Done
                      </Button>
                    </div>
                  )}

                  <div className="flex justify-center">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        onClose();
                        onNavigate('stock', spaceNumber);
                      }}
                    >
                      Open Full Stock Terminal <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              )}

              {/* ── COMPANY PROPERTY ──────────────────────────────────────── */}
              {space.type === 'PROPERTY' && prop && (
                <div className="space-y-4">
                  {/* Hero company crest + waving national flag with brand-matched gradient */}
                  {(() => {
                    const heroAsset = getCompanyAsset(space.name);
                    return (
                      <div
                        className="relative rounded-2xl p-4 border flex items-center gap-4"
                        style={{
                          background: heroAsset
                            ? `linear-gradient(145deg, ${heroAsset.tileGradient[0]} 0%, ${heroAsset.tileGradient[1]} 75%, #060D20 100%)`
                            : 'linear-gradient(145deg, #1E3A8A 0%, #09142B 100%)',
                          borderColor: `${heroAsset?.accentGlow ?? '#60A5FA'}99`,
                          boxShadow: `0 10px 30px -10px ${heroAsset?.accentGlow ?? '#3B82F6'}66`,
                        }}
                      >
                        <CompanyEmblem name={space.name} size="lg" />
                        <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {space.flagCode && <CountryFlag code={space.flagCode} className="w-8 h-5" wave />}
                        <span className="text-xs font-medium text-sky-300 truncate">
                          {space.country} · {space.region ? REGION_LABELS[space.region] : ''}
                        </span>
                      </div>
                      <p className="font-display text-2xl font-bold text-white leading-tight mt-1">{space.name}</p>
                      <p className="num text-base font-bold text-[#FDE047] mt-0.5">
                        BUY PRICE: {formatMoney(prop.purchasePriceUnits, { compact: true })}
                      </p>
                      {space.note && (
                        <p className="text-[11px] text-amber-200/85 mt-1 leading-snug">
                          {space.note}
                        </p>
                      )}
                    </div>

                    {/* Golden OWNED Stamp reveal */}
                    {(justBought || owner) && (
                      <motion.div
                        initial={justBought ? { scale: 2.2, rotate: -24, opacity: 0 } : false}
                        animate={{ scale: 1, rotate: -12, opacity: 1 }}
                        transition={{ type: 'spring', stiffness: 320, damping: 18 }}
                        className="absolute top-3 right-3 px-2.5 py-1 rounded-md border-2 border-[#FDE047] text-[#FDE047] text-[10px] font-bold tracking-widest uppercase shadow-md"
                        style={{ backgroundColor: 'rgba(15, 23, 42, 0.85)' }}
                      >
                        OWNED
                      </motion.div>
                    )}
                      </div>
                    );
                  })()}

                  {/* Ownership / Level / Rent stats */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-xl p-3 border border-white/10 bg-[#051029]/85 text-xs">
                    <div>
                      <p className="text-slate-400">Owner</p>
                      <p className="font-semibold text-white mt-0.5 truncate flex items-center gap-1.5">
                        {owner ? (
                          <>
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: owner.color }} />
                            <span className="truncate">{owner.name}</span>
                          </>
                        ) : (
                          <span className="text-emerald-300">Available</span>
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Upgrade Level</p>
                      <p className="num font-semibold text-sky-300 mt-0.5">Lv {prop.upgradeLevel}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Rent Rate</p>
                      <p className="num font-semibold text-sky-200 mt-0.5">
                        {rentCalc ? `${rentCalc.rentPercent}%` : '10%'}
                        {rentCalc && rentCalc.multiplier !== 1 ? ` × ${rentCalc.multiplier}x` : ''}
                      </p>
                      {rentCalc && (
                        <p className="text-[10px] text-slate-400 truncate">
                          {getRentSourceLabel(rentCalc.source, rentCalc.rentPercent)}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-slate-400">Rent Payable</p>
                      <p className="num font-bold text-[#FDE047] mt-0.5">
                        {rentCalc ? formatMoney(rentCalc.rentUnits, { compact: true }) : '—'}
                      </p>
                    </div>
                  </div>

                  {/* Ownership status notices */}
                  {!owner && (
                    <div className="rounded-xl px-3.5 py-2.5 border border-emerald-400/35 bg-emerald-950/40 text-xs text-emerald-200">
                      This company is available to purchase. <strong>No rent is charged.</strong>
                    </div>
                  )}

                  {owner && actorPlayer && owner.id === actorPlayer.id && (
                    <div className="rounded-xl px-3.5 py-2.5 border border-sky-400/40 bg-sky-950/45 text-xs text-sky-200 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-sky-300 shrink-0" />
                      <span>
                        <strong>{actorPlayer.name} owns {space.name}</strong> — no rent is due.
                      </span>
                    </div>
                  )}

                  {justPaidRent && (
                    <div className="rounded-xl p-3.5 border border-emerald-400/55 bg-emerald-950/55 space-y-1.5 text-center">
                      <CheckCircle2 className="w-7 h-7 text-emerald-300 mx-auto" />
                      <p className="font-display text-base font-bold text-white">Rent Payment Completed</p>
                      <p className="text-xs text-emerald-200">
                        Paid <span className="num font-bold text-[#FDE047]">{formatMoney(justPaidRent.amountUnits, { compact: true })}</span> to{' '}
                        <strong>{justPaidRent.recipientName}</strong>
                      </p>
                      <p className="text-[11px] text-slate-300">
                        Updated balance: <span className="num font-semibold text-white">{formatMoney(justPaidRent.balanceAfterUnits, { compact: true })}</span>
                      </p>
                    </div>
                  )}

                  {/* Real gameplay actions (never auto-buy or double-charge rent) */}
                  <div className="space-y-2">
                    {!owner && actorPlayer && (
                      <Button variant="gold" size="lg" className="w-full" disabled={busy} onClick={handleBuyProperty}>
                        <Building2 className="w-4 h-4" />
                        {busy
                          ? 'Purchasing...'
                          : `Buy for ${actorPlayer.name} (${formatMoney(prop.purchasePriceUnits, { compact: true })})`}
                      </Button>
                    )}

                    {owner && actorPlayer && owner.id !== actorPlayer.id && rentCalc && !justPaidRent && (
                      <>
                        {!confirmingRent ? (
                          <Button
                            variant="danger"
                            size="lg"
                            className="w-full"
                            disabled={busy}
                            onClick={() => setConfirmingRent(true)}
                          >
                            <Coins className="w-4 h-4" />
                            Pay Rent ({formatMoney(rentCalc.rentUnits, { compact: true })})
                          </Button>
                        ) : (
                          <div className="rounded-xl p-3.5 border border-rose-400/55 bg-[#2a0c18]/90 space-y-2.5 text-xs">
                            <p className="font-display text-sm font-bold text-white">Confirm Rent Payment</p>
                            <div className="space-y-1 text-slate-200">
                              <div className="flex justify-between">
                                <span className="text-slate-400">From → To</span>
                                <span className="font-semibold">
                                  {actorPlayer.name} → {game.rentRules.payOwnerDirectly ? owner.name : 'Central Bank'}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-slate-400">Purchase Price</span>
                                <span className="num">{formatMoney(prop.purchasePriceUnits, { compact: true })}</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-slate-400">Rent Rate</span>
                                <span className="num">
                                  {rentCalc.rentPercent}% ({getRentSourceLabel(rentCalc.source, rentCalc.rentPercent)})
                                  {rentCalc.multiplier !== 1 ? ` × ${rentCalc.multiplier}x` : ''}
                                </span>
                              </div>
                              <div className="flex justify-between pt-1.5 border-t border-white/10 text-sm">
                                <span className="font-semibold text-white">Exact Rent Due</span>
                                <span className="num font-bold text-[#FDE047]">
                                  {formatMoney(rentCalc.rentUnits, { compact: true })}
                                </span>
                              </div>
                              <div className="flex justify-between text-[11px] text-slate-300">
                                <span>{actorPlayer.name} Balance After</span>
                                <span className={`num font-semibold ${actorPlayer.cashUnits < rentCalc.rentUnits ? 'text-rose-300' : 'text-emerald-300'}`}>
                                  {formatMoney(actorPlayer.cashUnits - rentCalc.rentUnits, { compact: true })}
                                </span>
                              </div>
                            </div>
                            {actorPlayer.cashUnits < rentCalc.rentUnits && (
                              <p className="text-[11px] text-rose-300 font-medium">
                                Insufficient balance — needs {formatMoney(rentCalc.rentUnits - actorPlayer.cashUnits, { compact: true })} more cash.
                              </p>
                            )}
                            <div className="flex gap-2 pt-1">
                              <Button
                                variant="danger"
                                size="sm"
                                className="flex-1"
                                disabled={busy || actorPlayer.cashUnits < rentCalc.rentUnits}
                                onClick={handlePayRent}
                              >
                                {busy ? 'Processing...' : 'Confirm & Pay Rent'}
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={busy}
                                onClick={() => setConfirmingRent(false)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        )}
                      </>
                    )}

                    {owner && actorPlayer && owner.id === actorPlayer.id && game.upgradeRules.enabled && prop.upgradeLevel < game.upgradeRules.maxLevel && (
                      <Button variant="emerald" size="lg" className="w-full" disabled={busy} onClick={handleUpgradeProperty}>
                        <ArrowUpCircle className="w-4 h-4" />
                        {busy
                          ? 'Upgrading...'
                          : `Upgrade to Lv ${prop.upgradeLevel + 1} (${upgradeCost !== null ? formatMoney(upgradeCost, { compact: true }) : '—'})`}
                      </Button>
                    )}

                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        className="flex-1"
                        onClick={() => {
                          onClose();
                          onOpenProperty(spaceNumber);
                        }}
                      >
                        Manage Property
                      </Button>
                      <Button variant="ghost" onClick={onClose}>
                        {justPaidRent ? 'Done' : 'Skip'}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
