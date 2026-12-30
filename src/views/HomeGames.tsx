import React, { useState, useRef } from 'react';
import {
  Plus,
  Play,
  Archive,
  RotateCcw,
  Upload,
  Download,
  Flag,
  Trash2,
  Edit2,
  Search,
  KeyRound,
  Copy,
  Trophy,
  Eye,
  AlertTriangle,
} from 'lucide-react';
import { api, type ReconciliationReport } from '../lib/api.ts';
import type { GameRecord, GameSummary } from '../shared/types.ts';
import { PLAYER_COLORS } from '../shared/catalog.ts';
import { formatMoney } from '../shared/money.ts';
import { computeGameStandings } from '../shared/rules_helpers.ts';
import { Button, Card, EmptyState, Field, Input, Modal, Notice, SectionHeader } from '../components/ui.tsx';

export function HomeGames({
  games,
  activeGameId,
  onSelectGame,
  onJoinedGame,
  onGameDeleted,
  onRefreshList,
  onToast,
}: {
  games: GameSummary[];
  activeGameId: string | null;
  onSelectGame: (gameId: string, navigateTo?: string) => void;
  onJoinedGame: (res: { game: GameRecord; reconciliation: ReconciliationReport; role: 'BANKER' | 'PLAYER' }) => Promise<void>;
  onGameDeleted: (gameId: string) => Promise<void>;
  onRefreshList: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [tab, setTab] = useState<'ACTIVE' | 'COMPLETED' | 'ARCHIVED'>('ACTIVE');
  const [searchQuery, setSearchQuery] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [renameTarget, setRenameTarget] = useState<GameSummary | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<GameSummary | null>(null);
  const [summaryGame, setSummaryGame] = useState<GameRecord | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [gameName, setGameName] = useState('');
  const [openingReserveM, setOpeningReserveM] = useState('10000');
  const [minReserveWarningM, setMinReserveWarningM] = useState('1500');
  const [turnTrackingEnabled, setTurnTrackingEnabled] = useState(true);
  const [players, setPlayers] = useState<Array<{ name: string; startingBalanceM: string }>>([
    { name: 'Player 1', startingBalanceM: '300' },
    { name: 'Player 2', startingBalanceM: '300' },
  ]);

  const activeGames = games.filter((g) => g.status === 'SETUP' || g.status === 'ACTIVE');
  const completedGames = games.filter((g) => g.status === 'ENDED');
  const archivedGames = games.filter((g) => g.status === 'ARCHIVED');

  const baseList = tab === 'COMPLETED' ? completedGames : tab === 'ARCHIVED' ? archivedGames : activeGames;
  const q = searchQuery.trim().toLowerCase();
  const filtered = q
    ? baseList.filter((g) => {
        const dateStr = new Date(g.updatedAt).toLocaleDateString().toLowerCase();
        const createdStr = new Date(g.createdAt).toLocaleDateString().toLowerCase();
        const playerNames = (g.players || []).map((p) => p.name.toLowerCase()).join(' ');
        return (
          g.name.toLowerCase().includes(q) ||
          g.gameCode.toLowerCase().includes(q) ||
          g.id.toLowerCase().includes(q) ||
          dateStr.includes(q) ||
          createdStr.includes(q) ||
          playerNames.includes(q)
        );
      })
    : baseList;

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (!cleaned) return;
    setJoining(true);
    try {
      const res = await api.joinGameByCode(cleaned);
      setJoinCode('');
      await onJoinedGame(res);
      onToast('success', `Joined "${res.game.name}" (${res.game.gameCode || cleaned}) in ${res.role === 'PLAYER' ? 'Player View' : 'Banker Console'}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to join game code.');
    } finally {
      setJoining(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gameName.trim()) return;
    setBusy(true);
    try {
      const cleanPlayers = players
        .filter((p) => p.name.trim())
        .map((p, i) => ({
          name: p.name.trim(),
          startingBalanceM: Number(p.startingBalanceM) || 300,
          color: PLAYER_COLORS[i % PLAYER_COLORS.length],
        }));
      const res = await api.createGame({
        name: gameName.trim(),
        openingReserveM: Number(openingReserveM) || 10000,
        minReserveWarningM: Number(minReserveWarningM) || 1500,
        turnTrackingEnabled,
        players: cleanPlayers,
      });
      await onRefreshList();
      setShowCreate(false);
      setGameName('');
      onToast('success', `Created "${res.game.name}" (Code: ${res.game.gameCode}). Complete setup or start playing.`);
      onSelectGame(res.game.id, 'dashboard');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to create game.');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (g: GameSummary, status: GameRecord['status'], label: string) => {
    setBusy(true);
    try {
      await api.updateGameMeta(g.id, { status });
      await onRefreshList();
      onToast('success', `${label}: ${g.name}`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    setBusy(true);
    try {
      await api.updateGameMeta(renameTarget.id, { name: renameValue.trim() });
      await onRefreshList();
      setRenameTarget(null);
      onToast('success', 'Game renamed.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to rename.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await api.deleteGame(deleteTarget.id);
      const deletedName = deleteTarget.name;
      const deletedId = deleteTarget.id;
      setDeleteTarget(null);
      await onGameDeleted(deletedId);
      onToast('info', `Deleted game "${deletedName}".`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete game.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSummary = async (g: GameSummary) => {
    setSummaryLoading(true);
    try {
      const res = await api.getGame(g.id);
      setSummaryGame(res.game);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load game summary.');
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      onToast('success', `Copied session code ${code}`);
    } catch {
      onToast('info', `Session code: ${code}`);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await api.importGame(parsed);
      await onRefreshList();
      onToast('success', `Imported backup "${res.game.name}".`);
      onSelectGame(res.game.id, 'dashboard');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Invalid backup JSON file.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Games & Previous Sessions"
        subtitle="Resume live cloud games, join across devices with a 6-character code, or review completed games and winners."
        action={
          <>
            <input ref={fileRef} type="file" accept=".json,application/json" onChange={handleImport} className="hidden" />
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              <Upload className="w-4 h-4" />
              Import Backup
            </Button>
            <Button variant="gold" onClick={() => setShowCreate(true)}>
              <Plus className="w-4 h-4" />
              New Game
            </Button>
          </>
        }
      />

      {/* Join by Session Code + Search Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <form onSubmit={handleJoinByCode} className="lg:col-span-5 glass-subtle rounded-2xl p-3 flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-amber-600 dark:text-[#E6C068] shrink-0 ml-1" />
          <Input
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="Join with 6-char Game Code (e.g. 231EB9)"
            maxLength={12}
            className="uppercase tracking-wider font-mono text-xs sm:text-sm"
          />
          <Button type="submit" variant="primary" size="sm" disabled={joining || !joinCode.trim()}>
            {joining ? 'Joining...' : 'Join Game'}
          </Button>
        </form>

        <div className="lg:col-span-7 glass-subtle rounded-2xl p-3 flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search games by name, session code, player, ID, or date..."
          />
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex items-center gap-1 p-1 glass-subtle rounded-xl w-fit flex-wrap">
        <button
          onClick={() => setTab('ACTIVE')}
          className={`px-4 py-2 text-xs font-medium rounded-lg transition-all cursor-pointer min-h-[38px] border ${
            tab === 'ACTIVE'
              ? 'bg-blue-600/14 dark:bg-blue-500/22 text-blue-800 dark:text-white border-blue-500/35 dark:border-blue-400/40 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100 border-transparent'
          }`}
        >
          Active &amp; Setup ({activeGames.length})
        </button>
        <button
          onClick={() => setTab('COMPLETED')}
          className={`px-4 py-2 text-xs font-medium rounded-lg transition-all cursor-pointer min-h-[38px] border ${
            tab === 'COMPLETED'
              ? 'bg-blue-600/14 dark:bg-blue-500/22 text-blue-800 dark:text-white border-blue-500/35 dark:border-blue-400/40 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100 border-transparent'
          }`}
        >
          Previous Games ({completedGames.length})
        </button>
        <button
          onClick={() => setTab('ARCHIVED')}
          className={`px-4 py-2 text-xs font-medium rounded-lg transition-all cursor-pointer min-h-[38px] border ${
            tab === 'ARCHIVED'
              ? 'bg-blue-600/14 dark:bg-blue-500/22 text-blue-800 dark:text-white border-blue-500/35 dark:border-blue-400/40 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100 border-transparent'
          }`}
        >
          Archived ({archivedGames.length})
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={
            q
              ? 'No matching games found'
              : tab === 'COMPLETED'
              ? 'No completed games yet'
              : tab === 'ARCHIVED'
              ? 'No archived games'
              : 'No saved games yet'
          }
          description={
            q
              ? 'Try clearing your search filter or check another tab.'
              : tab === 'COMPLETED'
              ? 'When a game finishes, click End to save its final standings, winner, and complete audit history here.'
              : tab === 'ARCHIVED'
              ? 'Games you archive remain safely stored in PostgreSQL with full transaction history.'
              : 'Create your first THIS IS BUSINESS session or join a live game using its 6-character code.'
          }
          action={
            tab === 'ACTIVE' && !q ? (
              <Button variant="gold" onClick={() => setShowCreate(true)}>
                <Plus className="w-4 h-4" />
                Create First Game
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((g) => {
            const isSelected = g.id === activeGameId;
            return (
              <Card key={g.id} interactive tone={isSelected ? 'gold' : 'default'}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {g.status === 'SETUP'
                          ? 'Setup'
                          : g.status === 'ACTIVE'
                          ? 'In Progress'
                          : g.status === 'ENDED'
                          ? 'Completed'
                          : 'Archived'}
                        {' · '}Round <span className="num text-slate-800 dark:text-slate-200">{g.currentRound}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyCode(g.gameCode)}
                        title="Copy session code to share with players"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/12 dark:bg-blue-400/15 border border-blue-500/25 text-[11px] font-mono font-semibold text-blue-700 dark:text-sky-300 hover:bg-blue-500/20 cursor-pointer"
                      >
                        {g.gameCode}
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white truncate mt-1">
                      {g.name}
                    </h3>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => {
                        setRenameTarget(g);
                        setRenameValue(g.name);
                      }}
                      title="Rename game"
                      className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-300 hover:bg-blue-950/6 dark:hover:bg-white/8 cursor-pointer transition-colors"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setDeleteTarget(g)}
                      title="Delete game permanently"
                      className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Winner banner for completed games */}
                {g.status === 'ENDED' && g.winner && (
                  <div className="mt-3 px-3 py-2 rounded-xl bg-amber-500/12 border border-amber-500/30 flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-200 truncate">
                      <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      Winner: {g.winner.name}
                    </span>
                    <span className="num font-semibold text-amber-700 dark:text-[#F3D88E] shrink-0">
                      {formatMoney(g.winner.netWorthUnits, { compact: true })}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 mt-4 pt-3 border-t border-blue-900/10 dark:border-blue-200/12 text-xs">
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Bank Reserve</p>
                    <p className="num font-semibold text-amber-700 dark:text-[#E6C068] text-sm mt-0.5">
                      {formatMoney(g.bankBalanceUnits, { compact: true })}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Players · Owned</p>
                    <p className="num font-semibold text-slate-900 dark:text-slate-100 text-sm mt-0.5">
                      {g.playerCount} · {g.propertiesOwned}/37
                    </p>
                  </div>
                </div>

                {/* Player balance chips */}
                {g.players && g.players.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    {g.players.map((p) => (
                      <span
                        key={p.id}
                        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] glass-subtle border border-blue-900/10 dark:border-blue-200/12"
                      >
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                        <span className="text-slate-700 dark:text-slate-200 font-medium">{p.name}:</span>
                        <span className="num text-slate-900 dark:text-white font-semibold">
                          {formatMoney(p.cashUnits, { compact: true })}
                        </span>
                      </span>
                    ))}
                  </div>
                )}

                <div className="text-xs text-slate-500 dark:text-slate-400 mt-3 space-y-0.5">
                  <div>
                    <span className="num text-slate-800 dark:text-slate-200">{g.transactionCount}</span> transactions · Saved{' '}
                    {new Date(g.lastSavedAt || g.updatedAt).toLocaleString()}
                  </div>
                </div>

                <div className="flex items-center gap-2 mt-4 pt-3 border-t border-blue-900/10 dark:border-blue-200/12 flex-wrap">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onSelectGame(g.id, g.status === 'ENDED' ? 'reports' : 'dashboard')}
                  >
                    <Play className="w-3.5 h-3.5" />
                    {g.status === 'ENDED' ? 'Open Report' : 'Resume'}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => handleOpenSummary(g)} disabled={summaryLoading}>
                    <Eye className="w-3.5 h-3.5" />
                    Summary
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      try {
                        await api.exportGame(g.id);
                      } catch (err) {
                        onToast('error', err instanceof Error ? err.message : 'Failed to export backup.');
                      }
                    }}
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export
                  </Button>
                  {g.status !== 'ARCHIVED' ? (
                    <>
                      {(g.status === 'ACTIVE' || g.status === 'SETUP') && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => handleStatusChange(g, 'ENDED', 'Game completed')}
                        >
                          <Flag className="w-3.5 h-3.5" />
                          End
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => handleStatusChange(g, 'ARCHIVED', 'Game archived')}
                      >
                        <Archive className="w-3.5 h-3.5" />
                        Archive
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => handleStatusChange(g, 'ACTIVE', 'Game restored')}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restore
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Game Modal */}
      <Modal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title="Create New Game"
        subtitle="Creates an isolated PostgreSQL session with its own shareable 6-character code."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreate} className="space-y-5">
          <Field label="Game Name">
            <Input
              value={gameName}
              onChange={(e) => setGameName(e.target.value)}
              placeholder="Friday Night Championship"
              required
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Opening Bank Reserve (M USD)" hint="Configurable by banker. Adjust later via funding.">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={openingReserveM}
                onChange={(e) => setOpeningReserveM(e.target.value)}
                className="num"
                required
              />
            </Field>
            <Field label="Low Reserve Warning Threshold (M USD)">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={minReserveWarningM}
                onChange={(e) => setMinReserveWarningM(e.target.value)}
                className="num"
                required
              />
            </Field>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200 cursor-pointer min-h-[36px]">
            <input
              type="checkbox"
              checked={turnTrackingEnabled}
              onChange={(e) => setTurnTrackingEnabled(e.target.checked)}
            />
            Enable banker-managed round &amp; turn tracking
          </label>

          <div className="space-y-2.5 pt-3 border-t border-blue-900/10 dark:border-blue-200/14">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Players &amp; Individual Starting Balances (M USD)
              </p>
              <Button
                type="button"
                variant="cyan"
                size="sm"
                onClick={() =>
                  setPlayers((prev) => [...prev, { name: `Player ${prev.length + 1}`, startingBalanceM: '300' }])
                }
              >
                <Plus className="w-3.5 h-3.5" />
                Add Player
              </Button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Stock baseline reference is 300 M USD per player, though each player can start with a custom balance.
            </p>
            <div className="space-y-2">
              {players.map((p, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: PLAYER_COLORS[idx % PLAYER_COLORS.length] }}
                  />
                  <Input
                    value={p.name}
                    onChange={(e) =>
                      setPlayers((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                    }
                    placeholder="Player name"
                    required
                  />
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    className="w-28 sm:w-32 num shrink-0"
                    value={p.startingBalanceM}
                    onChange={(e) =>
                      setPlayers((prev) => prev.map((x, i) => (i === idx ? { ...x, startingBalanceM: e.target.value } : x)))
                    }
                    required
                  />
                  {players.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPlayers((prev) => prev.filter((_, i) => i !== idx))}
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer shrink-0"
                      aria-label="Remove player"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-blue-900/10 dark:border-blue-200/14">
            <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="gold" disabled={busy}>
              {busy ? 'Creating...' : 'Create Game Session'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Rename Modal */}
      <Modal open={Boolean(renameTarget)} onClose={() => setRenameTarget(null)} title="Rename Game">
        <form onSubmit={handleRename} className="space-y-4">
          <Field label="New Game Name">
            <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} required />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              Save Name
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Game Permanently?"
        subtitle={deleteTarget ? `Session ${deleteTarget.gameCode} · ${deleteTarget.name}` : ''}
      >
        <div className="space-y-4">
          <Notice tone="danger" title="This action cannot be undone">
            Deleting "{deleteTarget?.name}" removes all players, property ownership, stock trades, and{' '}
            {deleteTarget?.transactionCount ?? 0} transactions from Supabase PostgreSQL. Export a JSON backup first if you want a local copy.
          </Notice>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="danger" onClick={handleDeleteConfirmed} disabled={busy}>
              <AlertTriangle className="w-4 h-4" />
              {busy ? 'Deleting...' : 'Delete Permanently'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Game Summary & History Modal */}
      <Modal
        open={Boolean(summaryGame)}
        onClose={() => setSummaryGame(null)}
        title={summaryGame ? `${summaryGame.name} (${summaryGame.gameCode || summaryGame.id})` : 'Game Summary'}
        subtitle={
          summaryGame
            ? `${summaryGame.status} · Round ${summaryGame.currentRound} · ${summaryGame.transactions.length} transactions`
            : ''
        }
        maxWidth="max-w-2xl"
      >
        {summaryGame && (
          <div className="space-y-4">
            {(() => {
              const { standings, winner } = computeGameStandings(summaryGame);
              return (
                <>
                  {winner && (
                    <Notice tone="warning" title={`Winner: ${winner.name}`}>
                      Final net worth: {formatMoney(winner.netWorthUnits)}
                    </Notice>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="glass-subtle rounded-xl p-3">
                      <p className="text-slate-500 dark:text-slate-400">Bank Reserve</p>
                      <p className="num font-semibold text-amber-600 dark:text-[#E6C068] mt-0.5">
                        {formatMoney(summaryGame.bankBalanceUnits, { compact: true })}
                      </p>
                    </div>
                    <div className="glass-subtle rounded-xl p-3">
                      <p className="text-slate-500 dark:text-slate-400">Owned Companies</p>
                      <p className="num font-semibold text-slate-900 dark:text-white mt-0.5">
                        {summaryGame.properties.filter((p) => p.ownerPlayerId).length} / 37
                      </p>
                    </div>
                    <div className="glass-subtle rounded-xl p-3">
                      <p className="text-slate-500 dark:text-slate-400">Transactions</p>
                      <p className="num font-semibold text-slate-900 dark:text-white mt-0.5">
                        {summaryGame.transactions.length}
                      </p>
                    </div>
                    <div className="glass-subtle rounded-xl p-3">
                      <p className="text-slate-500 dark:text-slate-400">Created</p>
                      <p className="font-medium text-slate-900 dark:text-white mt-0.5">
                        {new Date(summaryGame.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-2">
                      Player Standings
                    </h4>
                    <div className="space-y-1.5">
                      {standings.map((s, idx) => (
                        <div
                          key={s.playerId}
                          className="flex items-center justify-between px-3 py-2 rounded-xl glass-subtle text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="num text-slate-400 w-4">#{idx + 1}</span>
                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                            <span className="font-semibold text-slate-900 dark:text-white">{s.name}</span>
                            <span className="text-slate-500 dark:text-slate-400">({s.propertyCount} props)</span>
                          </div>
                          <div className="flex items-center gap-4 num">
                            <span className="text-slate-600 dark:text-slate-300">
                              Cash: {formatMoney(s.cashUnits, { compact: true })}
                            </span>
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                              Net: {formatMoney(s.netWorthUnits, { compact: true })}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-2">
                      Recent Transactions
                    </h4>
                    <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                      {[...summaryGame.transactions].reverse().slice(0, 12).map((t) => (
                        <div key={t.id} className="px-3 py-2 rounded-lg glass-subtle text-xs flex justify-between gap-2">
                          <span className="text-slate-800 dark:text-slate-200 truncate">{t.summary}</span>
                          <span className="text-slate-400 shrink-0 num">#{t.seq}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <Button variant="secondary" onClick={() => setSummaryGame(null)}>
                      Close
                    </Button>
                    <Button
                      variant="primary"
                      onClick={() => {
                        const id = summaryGame.id;
                        const target = summaryGame.status === 'ENDED' ? 'reports' : 'dashboard';
                        setSummaryGame(null);
                        onSelectGame(id, target);
                      }}
                    >
                      <Play className="w-3.5 h-3.5" />
                      Open Full Game
                    </Button>
                  </div>
                </>
              );
            })()}
          </div>
        )}
      </Modal>
    </div>
  );
}
