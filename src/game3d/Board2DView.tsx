/**
 * High-Fidelity Commercial 2D Perimeter Board (14x12 CSS Grid) for THIS IS BUSINESS.
 * Exact clockwise parity with Board3DScene & AUTHORITATIVE_BOARD_SPACES:
 *   Top row    (1..14)  : col 1..14,  row 1
 *   Right col  (15..24) : col 14,     row 2..11
 *   Bottom row (25..38) : col 14..1,  row 12
 *   Left col   (39..48) : col 1,      row 11..2
 */
import React, { useMemo, useState } from 'react';
import { AUTHORITATIVE_BOARD_SPACES } from '../shared/catalog.ts';
import { formatMoney } from '../shared/money.ts';
import { computePropertyCurrentRentUnits } from '../shared/rules.ts';
import type { GameRecord, Player, PropertyState } from '../shared/types.ts';
type BoardSpaceItem = (typeof AUTHORITATIVE_BOARD_SPACES)[number];
import type { AppTheme } from '../components/ui.tsx';
import { getCompanyAsset } from './assetRegistry.ts';
import { CountryFlag } from './LandingAnimations.tsx';

function getGridPlacement(spaceNumber: number): { gridColumn: number; gridRow: number } {
  if (spaceNumber >= 1 && spaceNumber <= 14) {
    return { gridColumn: spaceNumber, gridRow: 1 };
  }
  if (spaceNumber >= 15 && spaceNumber <= 24) {
    return { gridColumn: 14, gridRow: 2 + (spaceNumber - 15) };
  }
  if (spaceNumber >= 25 && spaceNumber <= 38) {
    return { gridColumn: 14 - (spaceNumber - 25), gridRow: 12 };
  }
  // 39..48 bottom -> top on left edge
  return { gridColumn: 1, gridRow: 11 - (spaceNumber - 39) };
}

function getRegionAccent(space: BoardSpaceItem): string {
  if (space.type === 'START') return '#FACC15';
  if (space.type === 'BUSINESS_EVENT') return '#A855F7';
  if (space.type === 'TAX') return '#FB7185';
  if (space.type === 'STOCK_EXCHANGE') return '#34D399';
  switch (space.region) {
    case 'USA':
      return '#3B82F6';
    case 'INDIA':
      return '#F97316';
    case 'EUROPE_UK':
      return '#A855F7';
    case 'ASIA_EX_INDIA':
      return '#14B8A6';
    default:
      return '#38BDF8';
  }
}

function SpecialArtwork({ type }: { type: BoardSpaceItem['type'] }) {
  if (type === 'START') {
    return (
      <svg viewBox="0 0 64 46" className="w-full h-full max-h-[38px] drop-shadow-sm" aria-hidden="true">
        <defs>
          <linearGradient id="startGold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="100%" stopColor="#D97706" />
          </linearGradient>
        </defs>
        <ellipse cx="32" cy="39" rx="22" ry="5" fill="rgba(16,185,129,0.45)" />
        <path d="M22 10h20v8c0 6-4.5 11-10 11s-10-5-10-11V10Z" fill="url(#startGold)" stroke="#78350F" strokeWidth="1.5" />
        <path d="M22 13h-5c0 6 2 9 6 9" fill="none" stroke="#FBBF24" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M42 13h5c0 6-2 9-6 9" fill="none" stroke="#FBBF24" strokeWidth="2.5" strokeLinecap="round" />
        <rect x="29" y="29" width="6" height="6" fill="#F59E0B" />
        <rect x="23" y="34" width="18" height="4" rx="1.5" fill="url(#startGold)" stroke="#78350F" strokeWidth="1" />
        <circle cx="14" cy="34" r="4" fill="#FDE047" stroke="#B45309" strokeWidth="1" />
        <circle cx="50" cy="34" r="4" fill="#FDE047" stroke="#B45309" strokeWidth="1" />
        <path d="M48 16l6-6m0 0h-5m5 0v5" fill="none" stroke="#34D399" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (type === 'BUSINESS_EVENT') {
    return (
      <svg viewBox="0 0 64 46" className="w-full h-full max-h-[38px]" aria-hidden="true">
        <rect x="8" y="6" width="14" height="19" rx="2.5" transform="rotate(-14 15 15)" fill="#7E22CE" stroke="#FDE047" strokeWidth="1.2" />
        <text x="14" y="19" textAnchor="middle" fill="#FEF08A" fontSize="11" fontWeight="800" transform="rotate(-14 15 15)">?</text>
        <rect x="42" y="5" width="14" height="19" rx="2.5" transform="rotate(14 49 14)" fill="#EA580C" stroke="#FDE047" strokeWidth="1.2" />
        <text x="49" y="18" textAnchor="middle" fill="#FEF08A" fontSize="11" fontWeight="800" transform="rotate(14 49 14)">?</text>
        <path d="M18 24q0-8 14-8t14 8v15a3 3 0 0 1-3 3H21a3 3 0 0 1-3-3Z" fill="#78350F" stroke="#FBBF24" strokeWidth="1.8" />
        <line x1="18" y1="27" x2="46" y2="27" stroke="#FDE047" strokeWidth="1.6" />
        <rect x="29" y="23" width="6" height="8" rx="1.5" fill="#FDE047" stroke="#78350F" strokeWidth="1" />
        <circle cx="54" cy="36" r="4" fill="#FDE047" stroke="#B45309" strokeWidth="1" />
      </svg>
    );
  }

  if (type === 'TAX') {
    return (
      <svg viewBox="0 0 64 46" className="w-full h-full max-h-[38px]" aria-hidden="true">
        <polygon points="32,6 10,17 54,17" fill="#E11D48" stroke="#FDE047" strokeWidth="1.4" />
        <rect x="13" y="17" width="38" height="3.5" fill="#FCA5A5" />
        {[17, 25, 34, 42].map((x) => (
          <rect key={x} x={x} y="20.5" width="4.5" height="14" rx="0.8" fill="#FEE2E2" />
        ))}
        <rect x="11" y="34.5" width="42" height="4.5" rx="1" fill="#FBBF24" />
        <circle cx="49" cy="14" r="8.5" fill="#9F1239" stroke="#FDE047" strokeWidth="1.4" />
        <text x="49" y="17.5" textAnchor="middle" fill="#FEF08A" fontSize="10" fontWeight="900">%</text>
      </svg>
    );
  }

  // STOCK_EXCHANGE
  return (
    <svg viewBox="0 0 64 46" className="w-full h-full max-h-[38px]" aria-hidden="true">
      <rect x="6" y="6" width="52" height="34" rx="4" fill="#052E16" stroke="#34D399" strokeWidth="1.6" />
      <line x1="10" y1="16" x2="54" y2="16" stroke="rgba(148,163,184,0.22)" strokeWidth="0.8" />
      <line x1="10" y1="26" x2="54" y2="26" stroke="rgba(148,163,184,0.22)" strokeWidth="0.8" />
      {/* Candlesticks */}
      <line x1="15" y1="22" x2="15" y2="34" stroke="#34D399" strokeWidth="1.2" />
      <rect x="12.5" y="25" width="5" height="7" fill="#34D399" />
      <line x1="25" y1="18" x2="25" y2="32" stroke="#FB7185" strokeWidth="1.2" />
      <rect x="22.5" y="21" width="5" height="8" fill="#FB7185" />
      <line x1="35" y1="14" x2="35" y2="29" stroke="#34D399" strokeWidth="1.2" />
      <rect x="32.5" y="16" width="5" height="10" fill="#34D399" />
      <line x1="45" y1="10" x2="45" y2="25" stroke="#34D399" strokeWidth="1.2" />
      <rect x="42.5" y="12" width="5" height="10" fill="#34D399" />
      <path d="M12 31 L24 23 L34 20 L51 11" fill="none" stroke="#FEF08A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M46 11h5v5" fill="none" stroke="#FEF08A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TileLogo({ name, isSpot }: { name: string; isSpot?: boolean }) {
  const asset = getCompanyAsset(name);
  const [failed, setFailed] = useState(false);
  const isObsidian = asset?.plateTone === 'obsidian';

  return (
    <div
      className={`w-full flex-1 min-h-[24px] max-h-[38px] rounded-md flex items-center justify-center px-1 py-0.5 border shadow-sm overflow-hidden transition-transform duration-300 ${
        isSpot ? 'scale-110 ring-2 ring-amber-300' : ''
      }`}
      style={{
        background: isObsidian
          ? 'linear-gradient(180deg, #162952 0%, #071024 100%)'
          : 'linear-gradient(180deg, #FAF5EA 0%, #DCD0B6 100%)',
        borderColor: isObsidian ? `${asset?.accentGlow ?? '#60A5FA'}CC` : 'rgba(202, 146, 32, 0.85)',
        boxShadow: isSpot ? `0 0 14px ${asset?.accentGlow ?? '#FDE047'}` : undefined,
      }}
    >
      {asset && !failed ? (
        <img
          src={asset.logoPath}
          alt={`${name} logo`}
          onError={() => setFailed(true)}
          draggable={false}
          className="w-full h-full object-contain select-none"
        />
      ) : (
        <span
          className="font-display font-bold text-center leading-none truncate px-0.5"
          style={{
            fontSize: '7.5px',
            color: isObsidian ? '#F8FAFC' : (asset?.brandColor ?? '#0F172A'),
          }}
        >
          {name}
        </span>
      )}
    </div>
  );
}

function shortPrice(units: number): string {
  return formatMoney(units, { compact: true }).replace(/\s*USD$/i, '');
}

export interface Board2DViewProps {
  game: GameRecord;
  theme: AppTheme;
  selectedSpace: number;
  spotlightSpace: number | null;
  activePlayerId: string | null;
  displayPositions: Record<string, number>;
  hoppingSpace: number | null;
  onSelectSpace: (spaceNumber: number) => void;
  onInspectSpace: (spaceNumber: number) => void;
}

export function Board2DView({
  game,
  theme,
  selectedSpace,
  spotlightSpace,
  activePlayerId,
  displayPositions,
  hoppingSpace,
  onSelectSpace,
  onInspectSpace,
}: Board2DViewProps) {
  const isLight = theme === 'light';

  const propBySpace = useMemo(() => {
    const map = new Map<number, PropertyState>();
    game.properties.forEach((p) => map.set(p.spaceNumber, p));
    return map;
  }, [game.properties]);

  const ownerById = useMemo(() => {
    const map = new Map<string, Player>();
    game.players.forEach((p) => map.set(p.id, p));
    return map;
  }, [game.players]);

  const tokensBySpace = useMemo(() => {
    const map = new Map<number, Player[]>();
    game.players
      .filter((p) => p.status === 'ACTIVE')
      .forEach((p) => {
        const pos = displayPositions[p.id] ?? p.position;
        const list = map.get(pos) ?? [];
        list.push(p);
        map.set(pos, list);
      });
    return map;
  }, [game.players, displayPositions]);

  const ownedCount = useMemo(
    () => game.properties.filter((p) => p.ownerPlayerId !== null).length,
    [game.properties]
  );

  const activePlayer = useMemo(
    () => game.players.find((p) => p.id === activePlayerId) ?? null,
    [game.players, activePlayerId]
  );

  const selectedMeta = useMemo(
    () => AUTHORITATIVE_BOARD_SPACES.find((s) => s.spaceNumber === selectedSpace) ?? AUTHORITATIVE_BOARD_SPACES[0],
    [selectedSpace]
  );
  const selectedProp = propBySpace.get(selectedSpace) ?? null;
  const selectedOwner = selectedProp?.ownerPlayerId ? ownerById.get(selectedProp.ownerPlayerId) ?? null : null;
  const selectedRent = selectedProp ? computePropertyCurrentRentUnits(selectedProp, game.rentRules) : null;

  return (
    <div
      className="w-full h-full overflow-auto px-2 sm:px-4 pt-16 pb-24 flex items-center justify-center"
      style={{
        background: isLight
          ? 'radial-gradient(circle at 50% 42%, #ffffff 0%, #e4effc 58%, #cfe0f7 100%)'
          : 'radial-gradient(circle at 50% 40%, #0d2557 0%, #061332 54%, #020817 100%)',
      }}
    >
      <div
        className="w-full max-w-[1260px] min-w-[820px] rounded-2xl p-2 border-2 shadow-2xl"
        style={{
          borderColor: isLight ? 'rgba(180, 130, 32, 0.65)' : 'rgba(230, 192, 104, 0.62)',
          background: isLight
            ? 'linear-gradient(155deg, rgba(232,241,255,0.96) 0%, rgba(210,226,249,0.98) 100%)'
            : 'linear-gradient(155deg, rgba(8,22,56,0.98) 0%, rgba(3,9,24,0.99) 100%)',
          boxShadow: isLight
            ? '0 24px 60px -20px rgba(15, 43, 102, 0.35)'
            : '0 24px 70px -18px rgba(0, 0, 0, 0.85), 0 0 40px -14px rgba(37, 99, 235, 0.45)',
        }}
      >
        <div
          className="grid gap-1"
          style={{
            gridTemplateColumns: 'repeat(14, minmax(0, 1fr))',
            gridTemplateRows: 'repeat(12, minmax(66px, 1fr))',
          }}
        >
          {AUTHORITATIVE_BOARD_SPACES.map((space) => {
            const { gridColumn, gridRow } = getGridPlacement(space.spaceNumber);
            const prop = propBySpace.get(space.spaceNumber) ?? null;
            const owner = prop?.ownerPlayerId ? ownerById.get(prop.ownerPlayerId) ?? null : null;
            const asset = space.type === 'PROPERTY' ? getCompanyAsset(space.name) : null;
            const accent = asset ? asset.accentGlow : getRegionAccent(space);
            const isSelected = selectedSpace === space.spaceNumber;
            const isSpot = spotlightSpace === space.spaceNumber;
            const isDimmed = spotlightSpace !== null && !isSpot;
            const isHop = hoppingSpace === space.spaceNumber;
            const tokens = tokensBySpace.get(space.spaceNumber) ?? [];
            const isCorner = space.spaceNumber === 1 || space.spaceNumber === 14 || space.spaceNumber === 25 || space.spaceNumber === 38;

            const specialBg =
              space.type === 'START'
                ? 'linear-gradient(155deg, #059669 0%, #854D0E 100%)'
                : space.type === 'BUSINESS_EVENT'
                ? 'linear-gradient(155deg, #6B21A8 0%, #9A3412 100%)'
                : space.type === 'TAX'
                ? 'linear-gradient(155deg, #BE123C 0%, #3B0714 100%)'
                : space.type === 'STOCK_EXCHANGE'
                ? 'linear-gradient(155deg, #047857 0%, #052E16 100%)'
                : asset
                ? `linear-gradient(160deg, ${asset.tileGradient[0]} 0%, ${asset.tileGradient[1]} 70%, #060D20 100%)`
                : 'linear-gradient(165deg, #1E3A8A 0%, #071026 100%)';

            return (
              <button
                key={space.spaceNumber}
                type="button"
                onClick={() => onSelectSpace(space.spaceNumber)}
                onDoubleClick={() => onInspectSpace(space.spaceNumber)}
                style={{
                  gridColumn,
                  gridRow,
                  background: specialBg,
                  opacity: isDimmed ? 0.48 : 1,
                  borderColor: isSpot
                    ? '#FDE047'
                    : isHop
                    ? '#FEF08A'
                    : isSelected
                    ? '#FDE047'
                    : owner
                    ? owner.color
                    : `${accent}AA`,
                  boxShadow: isSpot
                    ? `0 0 0 2px #FDE047, 0 0 28px ${accent}, inset 0 0 16px ${accent}55`
                    : isHop
                    ? '0 0 18px rgba(254, 240, 138, 0.9), inset 0 0 12px rgba(254, 240, 138, 0.4)'
                    : isSelected
                    ? '0 0 0 1.5px #FDE047, 0 0 18px rgba(56, 189, 248, 0.65)'
                    : owner
                    ? `inset 0 0 12px ${owner.color}55`
                    : undefined,
                }}
                title={`#${space.spaceNumber} ${space.name}${space.note ? ` — ${space.note}` : ''}`}
                className={`relative rounded-lg border flex flex-col justify-between p-1 text-left transition-all duration-300 hover:scale-[1.06] hover:z-20 focus:outline-none focus:ring-2 focus:ring-amber-300 cursor-pointer overflow-hidden ${
                  isSpot ? 'z-30 scale-[1.12]' : isSelected || isHop ? 'z-20 scale-[1.04]' : 'z-10'
                }`}
              >
                {/* Top accent bar */}
                <span
                  className="absolute inset-x-0 top-0 h-[3px]"
                  style={{ backgroundColor: owner ? owner.color : accent }}
                />

                {/* TOP: Space # + Flag (or Corner label) */}
                <div className="flex items-center justify-between gap-0.5 pt-0.5 leading-none w-full">
                  <span className="num font-bold text-[8.5px] text-amber-200 drop-shadow-sm">
                    #{space.spaceNumber}
                  </span>
                  {space.flagCode ? (
                    <CountryFlag
                      code={space.flagCode}
                      className="w-[16px] h-[11px] rounded-[2px] shadow-sm ring-1 ring-white/50"
                      wave={isSelected || isSpot}
                    />
                  ) : (
                    <span className="text-[6.5px] font-bold uppercase tracking-wider px-1 rounded bg-black/35 text-amber-200">
                      {isCorner ? 'CORNER' : 'EVENT'}
                    </span>
                  )}
                </div>

                {/* CENTER: Authentic Logo or Bespoke Special Space Art */}
                {space.type === 'PROPERTY' ? (
                  <>
                    <div className="my-0.5 flex-1 flex items-center justify-center w-full min-h-0">
                      <TileLogo name={space.name} isSpot={isSpot} />
                    </div>
                    {/* BELOW: Company Name */}
                    <p className="font-display font-bold text-[7.5px] leading-[1.05] text-center truncate w-full text-white drop-shadow-sm">
                      {space.name}
                    </p>
                    {/* BOTTOM: BUY PRICE */}
                    <div className="flex items-center justify-center gap-0.5 w-full mt-0.5 rounded-[3px] bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 py-[1px]">
                      <span className="num font-extrabold text-[6.8px] leading-none truncate text-slate-950">
                        {prop ? `${shortPrice(prop.purchasePriceUnits)}` : '—'}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="my-0.5 flex-1 flex items-center justify-center w-full min-h-0 px-0.5">
                      <SpecialArtwork type={space.type} />
                    </div>
                    <p className="font-display font-extrabold text-[7.5px] leading-[1.05] text-center uppercase tracking-tight w-full text-white drop-shadow-sm">
                      {space.type === 'START'
                        ? 'START'
                        : space.type === 'BUSINESS_EVENT'
                        ? 'EVENT'
                        : space.type === 'TAX'
                        ? 'TAX'
                        : 'STOCKS'}
                    </p>
                  </>
                )}

                {/* Upgrade Level Pips (for owned upgraded companies) */}
                {prop && prop.upgradeLevel > 0 && (
                  <div className="absolute top-[14px] right-0.5 flex flex-col gap-[1.5px]">
                    {Array.from({ length: Math.min(prop.upgradeLevel, 5) }).map((_, i) => (
                      <span
                        key={i}
                        className="w-1.5 h-1.5 rounded-full bg-amber-300 border border-amber-900/60"
                      />
                    ))}
                  </div>
                )}

                {/* Animated Player Tokens on this space (anchored bottom-right so logos stay 100% clear) */}
                {tokens.length > 0 && (
                  <div className="absolute bottom-3.5 right-0.5 flex items-center justify-end flex-wrap gap-0.5 max-w-[92%] pointer-events-none">
                    {tokens.map((p) => {
                      const isActive = p.id === activePlayerId;
                      return (
                        <span
                          key={p.id}
                          className={`w-3.5 h-3.5 rounded-full border shadow-md flex items-center justify-center text-[6.5px] font-black text-white ${
                            isActive ? 'ring-2 ring-amber-300 scale-110' : ''
                          } ${isHop && isActive ? 'token-hopping-2d' : ''}`}
                          style={{
                            backgroundColor: p.color,
                            borderColor: '#FFFFFF',
                          }}
                          title={p.name}
                        >
                          {p.name.slice(0, 1).toUpperCase()}
                        </span>
                      );
                    })}
                  </div>
                )}
              </button>
            );
          })}

          {/* CENTER EMPIRE COURTYARD (12 cols x 10 rows) */}
          <div
            style={{
              gridColumn: '2 / 14',
              gridRow: '2 / 12',
              background: isLight
                ? 'radial-gradient(circle at 50% 42%, #1D4ED8 0%, #1E3A8A 58%, #0F2557 100%)'
                : 'radial-gradient(circle at 50% 42%, rgba(23, 62, 138, 0.72) 0%, rgba(7, 21, 56, 0.92) 60%, rgba(3, 10, 28, 0.98) 100%)',
              borderColor: 'rgba(230, 192, 104, 0.48)',
            }}
            className="rounded-xl border m-1.5 relative overflow-hidden flex flex-col items-center justify-between p-5 text-center"
          >
            {/* Subtle decorative blueprint rings */}
            <div
              className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-25"
              aria-hidden="true"
            >
              <div className="w-[340px] h-[340px] rounded-full border border-blue-300/50" />
              <div className="absolute w-[230px] h-[230px] rounded-full border border-[#E6C068]/65" />
              <div className="absolute w-[120px] h-[120px] rounded-full border border-sky-300/65" />
            </div>

            {/* Top brand eyebrow */}
            <div className="relative z-10 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-[#F3D88E]">
              <span>Global Corporate Board</span>
              <span>·</span>
              <span>48 Spaces</span>
            </div>

            {/* Center Title + Live Selected Space Preview */}
            <div className="relative z-10 space-y-4 max-w-xl w-full">
              <div>
                <h2
                  className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white"
                  style={{
                    textShadow: '0 4px 28px rgba(56, 189, 248, 0.38)',
                  }}
                >
                  THIS IS <span className="text-[#F3D88E]">BUSINESS</span>
                </h2>
                <p className="text-xs sm:text-sm text-blue-100/85 mt-1">
                  Click any space to select · Double-click to open actions &amp; details
                </p>
              </div>

              {/* Selected space spotlight card inside center courtyard */}
              <div
                className="mx-auto max-w-md rounded-xl border p-3.5 flex items-center gap-3.5 text-left shadow-xl"
                style={{
                  backgroundColor: 'rgba(5, 16, 40, 0.88)',
                  borderColor: 'rgba(230, 192, 104, 0.42)',
                }}
              >
                {selectedMeta.type === 'PROPERTY' ? (
                  (() => {
                    const a = getCompanyAsset(selectedMeta.name);
                    const isObs = a?.plateTone === 'obsidian';
                    return (
                      <div
                        className="w-16 h-12 rounded-lg border-2 p-1.5 flex items-center justify-center shrink-0"
                        style={{
                          background: isObs
                            ? 'linear-gradient(160deg, #162952 0%, #071024 100%)'
                            : 'linear-gradient(160deg, #FAF5EA 0%, #DCD0B6 100%)',
                          borderColor: isObs ? (a?.accentGlow ?? '#60A5FA') : '#E6C068',
                        }}
                      >
                        {a ? (
                          <img src={a.logoPath} alt={selectedMeta.name} className="w-full h-full object-contain" />
                        ) : (
                          <span className="text-[10px] font-bold text-slate-900 text-center">{selectedMeta.name}</span>
                        )}
                      </div>
                    );
                  })()
                ) : (
                  <div className="w-16 h-12 rounded-lg bg-slate-900/80 border border-white/15 p-1 flex items-center justify-center shrink-0">
                    <SpecialArtwork type={selectedMeta.type} />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {selectedMeta.flagCode && <CountryFlag code={selectedMeta.flagCode} className="w-5 h-3.5" wave />}
                    <span className="num text-[10px] font-bold uppercase tracking-wider text-sky-300">
                      Space #{selectedMeta.spaceNumber}
                      {selectedMeta.country ? ` · ${selectedMeta.country}` : ''}
                    </span>
                  </div>
                  <p className="font-display text-base font-bold text-white truncate">
                    {selectedMeta.name}
                  </p>
                  <p className="text-[11px] text-blue-100/85 truncate">
                    {selectedProp ? (
                      <>
                        Buy{' '}
                        <span className="num font-bold text-[#FDE047]">
                          {formatMoney(selectedProp.purchasePriceUnits, { compact: true })}
                        </span>
                        {selectedRent && (
                          <>
                            {' · Rent '}
                            <span className="num font-semibold text-sky-300">
                              {formatMoney(selectedRent.rentUnits, { compact: true })} ({selectedRent.rentPercent}%)
                            </span>
                          </>
                        )}
                        {' · '}
                        {selectedOwner ? (
                          <span className="font-semibold" style={{ color: selectedOwner.color }}>
                            {selectedOwner.name}
                          </span>
                        ) : (
                          <span className="text-emerald-300 font-semibold">Available</span>
                        )}
                      </>
                    ) : (
                      <span>{selectedMeta.type.replace('_', ' ')}</span>
                    )}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onInspectSpace(selectedMeta.spaceNumber)}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-400 hover:bg-amber-300 text-slate-950 transition-colors cursor-pointer shrink-0"
                >
                  Open
                </button>
              </div>
            </div>

            {/* Bottom KPI strip + Region Legend */}
            <div className="relative z-10 w-full space-y-3">
              <div className="grid grid-cols-4 gap-2 max-w-2xl mx-auto">
                <div
                  className="rounded-lg border px-2.5 py-2"
                  style={{
                    backgroundColor: 'rgba(5, 16, 40, 0.78)',
                    borderColor: 'rgba(147, 197, 253, 0.24)',
                  }}
                >
                  <p className="text-[10px] uppercase tracking-wider text-blue-200/75">Round</p>
                  <p className="num text-base font-bold text-white">{game.currentRound}</p>
                </div>
                <div
                  className="rounded-lg border px-2.5 py-2"
                  style={{
                    backgroundColor: 'rgba(5, 16, 40, 0.78)',
                    borderColor: 'rgba(147, 197, 253, 0.24)',
                  }}
                >
                  <p className="text-[10px] uppercase tracking-wider text-blue-200/75">Bank Reserve</p>
                  <p className="num text-sm sm:text-base font-bold text-[#F3D88E] truncate">
                    {shortPrice(game.bankBalanceUnits)}
                  </p>
                </div>
                <div
                  className="rounded-lg border px-2.5 py-2"
                  style={{
                    backgroundColor: 'rgba(5, 16, 40, 0.78)',
                    borderColor: 'rgba(147, 197, 253, 0.24)',
                  }}
                >
                  <p className="text-[10px] uppercase tracking-wider text-blue-200/75">Owned</p>
                  <p className="num text-base font-bold text-emerald-300">{ownedCount}/37</p>
                </div>
                <div
                  className="rounded-lg border px-2.5 py-2"
                  style={{
                    backgroundColor: 'rgba(5, 16, 40, 0.78)',
                    borderColor: 'rgba(147, 197, 253, 0.24)',
                  }}
                >
                  <p className="text-[10px] uppercase tracking-wider text-blue-200/75">Active Turn</p>
                  <p className="text-sm font-bold text-white truncate">
                    {activePlayer ? activePlayer.name : '—'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[10px] font-medium text-blue-100/90">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#3B82F6]" /> USA (12)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#F97316]" /> India (7)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#A855F7]" /> Europe &amp; UK (10)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#14B8A6]" /> Asia (8)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#FACC15]" /> START
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#34D399]" /> Stocks
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#FB7185]" /> Tax
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
