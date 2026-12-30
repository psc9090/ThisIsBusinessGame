/**
 * Browser-safe helper re-exporting computeGameStandings for HomeGames summary modal.
 */
import type { GameRecord } from './types.ts';
import { computePlayerMetrics } from './rules.ts';

export function computeGameStandings(game: GameRecord) {
  const active = game.players.filter((p) => p.status === 'ACTIVE');
  const standings = active
    .map((p) => {
      const m = computePlayerMetrics(game, p);
      return {
        playerId: p.id,
        name: p.name,
        color: p.color,
        cashUnits: p.cashUnits,
        netWorthUnits: m.netWorthUnits,
        propertyCount: m.propertyCount,
      };
    })
    .sort((a, b) => b.netWorthUnits - a.netWorthUnits || b.cashUnits - a.cashUnits);
  const winner =
    game.status === 'ENDED' && standings.length > 0
      ? {
          playerId: standings[0].playerId,
          name: standings[0].name,
          netWorthUnits: standings[0].netWorthUnits,
        }
      : null;
  return { standings, winner };
}
