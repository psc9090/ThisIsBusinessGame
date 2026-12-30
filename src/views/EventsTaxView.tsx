import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Shuffle, Edit2, Search, Sparkles, Receipt, CheckCircle2 } from 'lucide-react';
import { api, newIdempotencyKey } from '../lib/api.ts';
import { formatMoney } from '../shared/money.ts';
import { computeCardRangePreview } from '../shared/rules.ts';
import type { CardTemplate, DeckType, GameRecord, PendingCardDraw } from '../shared/types.ts';
import { Button, Card, Field, Input, Modal, Notice, SectionHeader, Select, Textarea, useDebouncedValue } from '../components/ui.tsx';

export function EventsTaxView({
  game,
  initialTab = 'BUSINESS_EVENT',
  initialSpace,
  onGameUpdated,
  onToast,
}: {
  game: GameRecord;
  initialTab?: 'BUSINESS_EVENT' | 'TAX' | 'CATALOG' | 'HISTORY';
  initialSpace?: number | null;
  onGameUpdated: (g: GameRecord) => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const activePlayers = useMemo(() => game.players.filter((p) => p.status === 'ACTIVE'), [game.players]);

  const [tab, setTab] = useState<'BUSINESS_EVENT' | 'TAX' | 'CATALOG' | 'HISTORY'>(initialTab);
  const [playerId, setPlayerId] = useState(activePlayers[0]?.id ?? '');
  const [eventSpace, setEventSpace] = useState(
    initialSpace && [14, 25, 36, 37].includes(initialSpace) ? String(initialSpace) : '14'
  );
  const [taxSpace, setTaxSpace] = useState(
    initialSpace && [22, 23, 38].includes(initialSpace) ? String(initialSpace) : '22'
  );
  const [busy, setBusy] = useState(false);

  const [overrideTaxAmount, setOverrideTaxAmount] = useState('');

  const [catalogDeck, setCatalogDeck] = useState<DeckType>('BUSINESS_EVENT');
  const [cardSearch, setCardSearch] = useState('');
  const debouncedCardSearch = useDebouncedValue(cardSearch, 150);
  const [editingCard, setEditingCard] = useState<CardTemplate | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editMode, setEditMode] = useState<'FIXED' | 'RANDOM_RANGE'>('FIXED');
  const [editFixed, setEditFixed] = useState('25');
  const [editMin, setEditMin] = useState('10');
  const [editMax, setEditMax] = useState('40');
  const [editEnabled, setEditEnabled] = useState(true);

  const pendingEvent =
    game.pendingCardDraws.find((d) => d.deckType === 'BUSINESS_EVENT' && d.status === 'PENDING_CONFIRMATION') ?? null;
  const pendingTax =
    game.pendingCardDraws.find((d) => d.deckType === 'TAX' && d.status === 'PENDING_CONFIRMATION') ?? null;

  const eventRemaining = Math.max(0, game.eventDeckState.order.length - game.eventDeckState.nextIndex);
  const taxRemaining = Math.max(0, game.taxDeckState.order.length - game.taxDeckState.nextIndex);

  const handleDraw = async (deckType: DeckType) => {
    if (!playerId) return;
    setBusy(true);
    try {
      const space = deckType === 'BUSINESS_EVENT' ? Number(eventSpace) : Number(taxSpace);
      const res = await api.drawCard(game.id, {
        deckType,
        playerId,
        boardSpace: space,
        idempotencyKey: newIdempotencyKey('drw'),
      });
      onGameUpdated(res.game);
      if (res.reshuffled) {
        onToast('info', `Deck exhausted and automatically reshuffled (Cycle ${res.pendingDraw.cycle}).`);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Draw failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDraw = async (
    pending: PendingCardDraw,
    overrideAmountRaw?: string,
    insufficientFundsAction?: string
  ) => {
    setBusy(true);
    try {
      const res = await api.confirmCardDraw(game.id, {
        pendingDrawId: pending.id,
        overrideAmountRaw,
        insufficientFundsAction,
        idempotencyKey: newIdempotencyKey('cfm'),
      });
      onGameUpdated(res.game);
      setOverrideTaxAmount('');
      onToast('success', `${pending.deckType === 'BUSINESS_EVENT' ? 'Reward paid' : 'Tax collected'}: ${pending.cardTitle}`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to apply card effect.');
    } finally {
      setBusy(false);
    }
  };

  const handleReshuffle = async (deckType: DeckType) => {
    setBusy(true);
    try {
      const res = await api.reshuffleDeck(game.id, { deckType, reason: 'Manual banker reshuffle' });
      onGameUpdated(res.game);
      onToast('success', `${deckType === 'BUSINESS_EVENT' ? 'Event' : 'Tax'} deck reshuffled.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Reshuffle failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveDeck = async (deckType: DeckType) => {
    setBusy(true);
    try {
      const key = deckType === 'BUSINESS_EVENT' ? 'eventDeckConfirmed' : 'taxDeckConfirmed';
      const res = await api.updateRules(game.id, {
        checklist: { [key]: true },
        note: `${deckType} deck confirmed`,
      });
      onGameUpdated(res.game);
      onToast('success', `${deckType === 'BUSINESS_EVENT' ? 'Business Event' : 'Tax/Penalty'} deck confirmed.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed.');
    } finally {
      setBusy(false);
    }
  };

  const openEditCard = (card: CardTemplate) => {
    setEditingCard(card);
    setEditTitle(card.title);
    setEditDesc(card.description);
    setEditMode(card.mode);
    setEditFixed(String(card.fixedAmountM ?? 25));
    setEditMin(String(card.minAmountM ?? 10));
    setEditMax(String(card.maxAmountM ?? 40));
    setEditEnabled(card.enabled);
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCard) return;
    setBusy(true);
    try {
      const patch: Partial<CardTemplate> = {
        title: editTitle.trim(),
        description: editDesc.trim(),
        mode: editMode,
        enabled: editEnabled,
        fixedAmountM: editMode === 'FIXED' ? Number(editFixed) : undefined,
        minAmountM: editMode === 'RANDOM_RANGE' ? Number(editMin) : undefined,
        maxAmountM: editMode === 'RANDOM_RANGE' ? Number(editMax) : undefined,
      };
      const res = await api.editCard(game.id, {
        deckType: editingCard.deckType,
        cardId: editingCard.id,
        patch,
      });
      onGameUpdated(res.game);
      setEditingCard(null);
      onToast('success', `Saved card #${editingCard.cardNumber} (v${res.card.version}).`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save card.');
    } finally {
      setBusy(false);
    }
  };

  const catalogList = useMemo(() => {
    const src = catalogDeck === 'BUSINESS_EVENT' ? game.eventCards : game.taxCards;
    const q = debouncedCardSearch.trim().toLowerCase();
    if (!q) return src;
    return src.filter(
      (c) => c.title.toLowerCase().includes(q) || c.description.toLowerCase().includes(q) || String(c.cardNumber).includes(q)
    );
  }, [catalogDeck, game.eventCards, game.taxCards, debouncedCardSearch]);

  const renderPendingCard = (pending: PendingCardDraw) => {
    const isEvent = pending.deckType === 'BUSINESS_EVENT';
    const player = game.players.find((p) => p.id === pending.playerId);
    const shortFunds = !isEvent && player && player.cashUnits < pending.resolvedAmountUnits;

    return (
      <div className="perspective-1000">
        <AnimatePresence mode="wait">
          <motion.div
            key={pending.id}
            initial={{ opacity: 0, rotateY: -78, scale: 0.94 }}
            animate={{ opacity: 1, rotateY: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
            className={`transform-style-3d rounded-2xl p-6 sm:p-7 space-y-5 ${
              isEvent
                ? 'glass-profit text-emerald-950 dark:text-emerald-50'
                : 'glass-loss text-rose-950 dark:text-rose-50'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium opacity-80">
                  {isEvent ? 'Business Event Reward' : 'Tax / Penalty Card'} #{pending.cardNumber} · Cycle {pending.cycle} · Space #{pending.boardSpace}
                </p>
                <h3 className="font-display text-2xl sm:text-3xl font-bold mt-1 text-slate-900 dark:text-white">
                  {pending.cardTitle}
                </h3>
                <p className="text-sm mt-1.5 text-slate-700 dark:text-slate-200/90 max-w-2xl">{pending.cardDescription}</p>
              </div>
              <div className="sm:text-right shrink-0">
                <p className="text-xs text-slate-600 dark:text-slate-300/80">
                  {pending.mode === 'FIXED' ? 'Fixed Amount' : `Range ${pending.configuredMinM}–${pending.configuredMaxM} M`}
                </p>
                <p
                  className={`num text-3xl font-bold mt-0.5 ${
                    isEvent ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {isEvent ? '+' : '−'}
                  {formatMoney(pending.resolvedAmountUnits)}
                </p>
              </div>
            </div>

            <div className="text-xs border-t border-black/10 dark:border-white/12 pt-3.5 flex flex-wrap justify-between gap-2 text-slate-700 dark:text-slate-200/90">
              <span>
                Target Player: <strong className="text-slate-900 dark:text-white">{pending.playerName}</strong> · Current Cash:{' '}
                <span className="num font-semibold text-slate-900 dark:text-white">{formatMoney(player?.cashUnits ?? 0)}</span>
              </span>
              {!shortFunds && (
                <span>
                  Balance After:{' '}
                  <span className="num font-semibold text-amber-800 dark:text-[#E6C068]">
                    {formatMoney(
                      (player?.cashUnits ?? 0) + (isEvent ? pending.resolvedAmountUnits : -pending.resolvedAmountUnits)
                    )}
                  </span>
                </span>
              )}
            </div>

            {shortFunds ? (
              <div className="glass-subtle border-rose-500/35 rounded-xl p-4 space-y-3">
                <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">
                  Insufficient funds — negative cash is blocked
                </p>
                <p className="text-xs text-slate-700 dark:text-slate-300">
                  {pending.playerName} holds {formatMoney(player?.cashUnits ?? 0)}, short of {formatMoney(pending.resolvedAmountUnits)}.
                  Choose an explicit banker decision:
                </p>
                <div className="flex flex-wrap gap-2 items-end">
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      handleConfirmDraw(
                        pending,
                        String((player?.cashUnits ?? 0) / 10_000),
                        'Partial payment capped at available cash (banker approved)'
                      )
                    }
                  >
                    Collect Available Cash Only ({formatMoney(player?.cashUnits ?? 0, { compact: true })})
                  </Button>
                  <div className="flex items-end gap-2">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Custom M USD"
                      value={overrideTaxAmount}
                      onChange={(e) => setOverrideTaxAmount(e.target.value)}
                      className="w-32 num text-xs"
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy || !overrideTaxAmount}
                      onClick={() =>
                        handleConfirmDraw(pending, overrideTaxAmount, 'Banker-adjusted penalty amount')
                      }
                    >
                      Apply Custom Amount
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex justify-end">
                <Button
                  variant={isEvent ? 'emerald' : 'danger'}
                  size="lg"
                  onClick={() => handleConfirmDraw(pending)}
                  disabled={busy}
                >
                  {busy
                    ? 'Applying...'
                    : isEvent
                    ? `Confirm & Pay +${formatMoney(pending.resolvedAmountUnits, { compact: true })}`
                    : `Confirm & Collect −${formatMoney(pending.resolvedAmountUnits, { compact: true })}`}
                </Button>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Business Events & Tax Simulator"
        subtitle="Integrated shared decks: 50 Business Event reward cards and 40 Tax/Penalty cards. Reshuffles automatically after exhaustion."
      />

      <div className="flex items-center gap-1 p-1 glass-subtle rounded-xl w-fit flex-wrap">
        {[
          { id: 'BUSINESS_EVENT' as const, label: `Business Events (${eventRemaining} left)` },
          { id: 'TAX' as const, label: `Tax & Penalties (${taxRemaining} left)` },
          { id: 'CATALOG' as const, label: 'Card Catalogue Editor (50 + 40)' },
          { id: 'HISTORY' as const, label: `Draw History (${game.cardDrawHistory.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-all cursor-pointer whitespace-nowrap min-h-[38px] border ${
              tab === t.id
                ? 'bg-blue-600/14 dark:bg-blue-500/22 text-blue-800 dark:text-white border-blue-500/35 dark:border-blue-400/40 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100 border-transparent'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'BUSINESS_EVENT' && (
        <div className="space-y-5">
          <Card>
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
                <Field label="Player">
                  <Select value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
                    {activePlayers.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({formatMoney(p.cashUnits, { compact: true })})</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Event Board Space">
                  <Select value={eventSpace} onChange={(e) => setEventSpace(e.target.value)}>
                    <option value="14">Space #14 — Business Event</option>
                    <option value="25">Space #25 — Business Event</option>
                    <option value="36">Space #36 — Business Event</option>
                    <option value="37">Space #37 — Business Event</option>
                  </Select>
                </Field>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {!game.checklist.eventDeckConfirmed && (
                  <Button variant="secondary" size="sm" onClick={() => handleApproveDeck('BUSINESS_EVENT')}>
                    <CheckCircle2 className="w-4 h-4" />
                    Approve Deck
                  </Button>
                )}
                <Button variant="secondary" onClick={() => handleReshuffle('BUSINESS_EVENT')} disabled={busy}>
                  <Shuffle className="w-4 h-4" />
                  Reshuffle
                </Button>
                <Button variant="emerald" onClick={() => handleDraw('BUSINESS_EVENT')} disabled={busy || Boolean(pendingEvent)}>
                  <Sparkles className="w-4 h-4" />
                  Draw Business Event
                </Button>
              </div>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-3">
              Cycle {game.eventDeckState.cycle} · {eventRemaining} / {game.eventDeckState.order.length} cards remaining · Equal probability per card.
            </p>
          </Card>

          {pendingEvent ? (
            renderPendingCard(pendingEvent)
          ) : (
            <Notice tone="info" title="Proposed card content & amounts">
              All 50 Business Event cards use editable proposed starting rewards (mixed fixed and random-range). Review or edit them in the Card Catalogue Editor tab anytime before starting.
            </Notice>
          )}
        </div>
      )}

      {tab === 'TAX' && (
        <div className="space-y-5">
          <Card>
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
                <Field label="Player">
                  <Select value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
                    {activePlayers.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({formatMoney(p.cashUnits, { compact: true })})</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Tax Board Space">
                  <Select value={taxSpace} onChange={(e) => setTaxSpace(e.target.value)}>
                    <option value="22">Space #22 — Tax</option>
                    <option value="23">Space #23 — Tax</option>
                    <option value="38">Space #38 — Tax</option>
                  </Select>
                </Field>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {!game.checklist.taxDeckConfirmed && (
                  <Button variant="secondary" size="sm" onClick={() => handleApproveDeck('TAX')}>
                    <CheckCircle2 className="w-4 h-4" />
                    Approve Deck
                  </Button>
                )}
                <Button variant="secondary" onClick={() => handleReshuffle('TAX')} disabled={busy}>
                  <Shuffle className="w-4 h-4" />
                  Reshuffle
                </Button>
                <Button variant="danger" onClick={() => handleDraw('TAX')} disabled={busy || Boolean(pendingTax)}>
                  <Receipt className="w-4 h-4" />
                  Generate Tax / Penalty
                </Button>
              </div>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-3">
              Cycle {game.taxDeckState.cycle} · {taxRemaining} / {game.taxDeckState.order.length} cards remaining · Player cash can never go negative.
            </p>
          </Card>

          {pendingTax ? (
            renderPendingCard(pendingTax)
          ) : (
            <Notice tone="info" title="Proposed card content & amounts">
              All 40 Tax/Penalty cards use editable proposed starting penalties (mixed fixed and random-range). Review or edit them in the Card Catalogue Editor tab.
            </Notice>
          )}
        </div>
      )}

      {tab === 'CATALOG' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex items-center gap-1 p-1 glass-subtle rounded-xl w-fit">
              <button
                onClick={() => setCatalogDeck('BUSINESS_EVENT')}
                className={`px-3 py-2 text-xs font-medium rounded-lg cursor-pointer min-h-[38px] border ${
                  catalogDeck === 'BUSINESS_EVENT'
                    ? 'bg-emerald-600/14 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 border-emerald-600/35 dark:border-emerald-400/35'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100 border-transparent'
                }`}
              >
                Business Events ({game.eventCards.filter((c) => c.enabled).length}/50 active)
              </button>
              <button
                onClick={() => setCatalogDeck('TAX')}
                className={`px-3 py-2 text-xs font-medium rounded-lg cursor-pointer min-h-[38px] border ${
                  catalogDeck === 'TAX'
                    ? 'bg-rose-600/14 dark:bg-rose-500/20 text-rose-800 dark:text-rose-200 border-rose-600/35 dark:border-rose-400/35'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100 border-transparent'
                }`}
              >
                Tax / Penalties ({game.taxCards.filter((c) => c.enabled).length}/40 active)
              </button>
            </div>
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={cardSearch}
                onChange={(e) => setCardSearch(e.target.value)}
                placeholder="Search cards..."
                className="pl-9"
              />
            </div>
          </div>

          <Card padding="p-0" className="overflow-hidden">
            <div className="overflow-x-auto max-h-[540px]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 glass-table-head border-b border-blue-900/10 dark:border-blue-200/14 text-slate-600 dark:text-slate-400 z-10">
                  <tr className="text-left">
                    <th className="py-2.5 px-4 font-medium">#</th>
                    <th className="py-2.5 px-3 font-medium">Title &amp; Description</th>
                    <th className="py-2.5 px-3 font-medium">Mode</th>
                    <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Edit</th>
                  </tr>
                </thead>
                <tbody>
                  {catalogList.map((c) => (
                    <tr
                      key={c.id}
                      className={`border-b border-blue-900/8 dark:border-blue-200/10 last:border-0 hover:bg-blue-600/4 dark:hover:bg-white/4 ${
                        !c.enabled ? 'opacity-45' : ''
                      }`}
                    >
                      <td className="py-2.5 px-4 num text-slate-500 dark:text-slate-400">{c.cardNumber}</td>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-slate-900 dark:text-white">{c.title}</p>
                        <p className="text-slate-500 dark:text-slate-400">{c.description}</p>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {c.mode === 'FIXED' ? 'Fixed' : 'Random Range'}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right num font-semibold whitespace-nowrap ${
                          c.deckType === 'BUSINESS_EVENT'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {c.deckType === 'BUSINESS_EVENT' ? '+' : '−'}
                        {computeCardRangePreview(c.minAmountM, c.maxAmountM, c.fixedAmountM, c.mode)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {c.enabled ? (c.isProposed ? 'Proposed' : `Edited v${c.version}`) : 'Disabled'}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          onClick={() => openEditCard(c)}
                          className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-300 hover:bg-blue-950/6 dark:hover:bg-white/8 cursor-pointer"
                          title="Edit card"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'HISTORY' && (
        <Card padding="p-0" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-600 dark:text-slate-400 border-b border-blue-900/10 dark:border-blue-200/12 glass-table-head">
                  <th className="py-2.5 px-4 font-medium">Deck</th>
                  <th className="py-2.5 px-3 font-medium">Card</th>
                  <th className="py-2.5 px-3 font-medium">Player</th>
                  <th className="py-2.5 px-3 font-medium text-center">Space</th>
                  <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-4 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody>
                {game.cardDrawHistory.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-slate-400">No cards drawn yet.</td>
                  </tr>
                ) : (
                  game.cardDrawHistory.map((d) => (
                    <tr
                      key={d.id}
                      className={`border-b border-blue-900/8 dark:border-blue-200/10 last:border-0 ${
                        d.status === 'REVERSED' ? 'opacity-45 line-through' : ''
                      }`}
                    >
                      <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                        {d.deckType === 'BUSINESS_EVENT' ? 'Event' : 'Tax'} · C{d.cycle}
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="font-semibold text-slate-900 dark:text-white">#{d.cardNumber} {d.cardTitle}</p>
                        <p className="text-slate-500 dark:text-slate-400">{d.mode}</p>
                      </td>
                      <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200">{d.playerName}</td>
                      <td className="py-2.5 px-3 text-center num text-blue-700 dark:text-blue-300">#{d.boardSpace}</td>
                      <td
                        className={`py-2.5 px-3 text-right num font-semibold ${
                          d.deckType === 'BUSINESS_EVENT'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {d.deckType === 'BUSINESS_EVENT' ? '+' : '−'}
                        {formatMoney(d.resolvedAmountUnits)}
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-500 dark:text-slate-400">
                        {new Date(d.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(editingCard)}
        onClose={() => setEditingCard(null)}
        title={editingCard ? `Edit Card #${editingCard.cardNumber}` : ''}
        subtitle="Changes are versioned and mark the card as banker-reviewed."
      >
        <form onSubmit={handleSaveCard} className="space-y-4">
          <Field label="Title">
            <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required />
          </Field>
          <Field label="Description">
            <Textarea rows={2} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Amount Mode">
              <Select value={editMode} onChange={(e) => setEditMode(e.target.value as 'FIXED' | 'RANDOM_RANGE')}>
                <option value="FIXED">Fixed Amount</option>
                <option value="RANDOM_RANGE">Random Range</option>
              </Select>
            </Field>
            {editMode === 'FIXED' ? (
              <Field label="Fixed Amount (M USD)">
                <Input type="number" min="0" step="1" value={editFixed} onChange={(e) => setEditFixed(e.target.value)} className="num" required />
              </Field>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Field label="Min (M)">
                  <Input type="number" min="0" step="1" value={editMin} onChange={(e) => setEditMin(e.target.value)} className="num" required />
                </Field>
                <Field label="Max (M)">
                  <Input type="number" min="0" step="1" value={editMax} onChange={(e) => setEditMax(e.target.value)} className="num" required />
                </Field>
              </div>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-800 dark:text-slate-200 cursor-pointer min-h-[36px]">
            <input type="checkbox" checked={editEnabled} onChange={(e) => setEditEnabled(e.target.checked)} />
            Card enabled in deck
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditingCard(null)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>Save Card</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
