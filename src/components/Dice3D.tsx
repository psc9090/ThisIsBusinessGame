import React from 'react';

const PIP_POSITIONS: Record<number, Array<[number, number]>> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

function DieFace({
  value,
  rolling,
  goldAccent,
  delayMs = 0,
}: {
  value: number;
  rolling: boolean;
  goldAccent?: boolean;
  delayMs?: number;
}) {
  const safeVal = Math.min(6, Math.max(1, Math.trunc(value || 1)));
  const pips = PIP_POSITIONS[safeVal];

  return (
    <div
      className={`die-3d-shell ${rolling ? 'die-3d-rolling' : ''}`}
      style={rolling ? { animationDelay: `${delayMs}ms` } : undefined}
    >
      <div
        className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border select-none flex items-center justify-center transition-all duration-300 ${
          goldAccent
            ? 'bg-gradient-to-br from-[#FFF7DF] via-[#F7E5AE] to-[#CFA648] border-[#FFE49B]/90 shadow-[0_10px_24px_-6px_rgba(230,192,104,0.55),inset_0_2px_4px_rgba(255,255,255,0.85),inset_0_-4px_8px_rgba(120,82,12,0.35)]'
            : 'bg-gradient-to-br from-white via-[#EBF2FF] to-[#B7CDF5] border-blue-200/95 shadow-[0_10px_24px_-6px_rgba(37,99,235,0.55),inset_0_2px_4px_rgba(255,255,255,0.92),inset_0_-4px_8px_rgba(29,78,216,0.32)]'
        }`}
      >
        {/* Subtle specular gloss line */}
        <span
          aria-hidden="true"
          className="absolute inset-x-2 top-1 h-2 rounded-full bg-white/65 blur-[1px] pointer-events-none"
        />
        <svg viewBox="0 0 100 100" className="w-full h-full relative z-10" aria-hidden="true">
          {pips.map(([cx, cy], idx) => (
            <g key={idx}>
              <circle
                cx={cx}
                cy={cy + 1.5}
                r="9.5"
                fill={goldAccent ? 'rgba(120, 74, 8, 0.25)' : 'rgba(15, 23, 42, 0.2)'}
              />
              <circle
                cx={cx}
                cy={cy}
                r="9"
                fill={goldAccent ? '#3B2504' : '#0B1736'}
              />
              <circle
                cx={cx - 2.3}
                cy={cy - 2.3}
                r="2.4"
                fill={goldAccent ? 'rgba(255, 235, 175, 0.45)' : 'rgba(191, 219, 254, 0.45)'}
              />
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

export function Dice3D({
  die1,
  die2,
  rolling,
}: {
  die1: number;
  die2: number;
  rolling: boolean;
}) {
  const total = die1 + die2;
  return (
    <div className="flex items-center justify-center gap-4 py-2">
      <DieFace value={die1} rolling={rolling} />
      <DieFace value={die2} rolling={rolling} goldAccent delayMs={70} />
      <div className="pl-2 border-l border-blue-900/12 dark:border-blue-200/16 text-left">
        <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {rolling ? 'Rolling' : 'Total'}
        </p>
        <p className="num font-display text-2xl sm:text-3xl font-bold text-amber-700 dark:text-[#F3D88E] leading-tight">
          {rolling ? '••' : total}
        </p>
      </div>
    </div>
  );
}
