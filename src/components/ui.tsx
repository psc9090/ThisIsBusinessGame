import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, AlertTriangle, CheckCircle2, Info, AlertCircle, Moon, Sun } from 'lucide-react';

export type AppTheme = 'midnight' | 'light';

const THEME_STORAGE_KEY = 'tib_theme';

export function useTheme(): {
  theme: AppTheme;
  setTheme: (next: AppTheme) => void;
  toggleTheme: () => void;
} {
  const [theme, setThemeState] = useState<AppTheme>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'light' ? 'light' : 'midnight';
    } catch {
      return 'midnight';
    }
  });

  const applyTheme = (next: AppTheme, animate: boolean) => {
    const root = document.documentElement;
    let timerId: number | undefined;
    if (animate) {
      root.classList.add('theme-transitioning');
      timerId = window.setTimeout(() => root.classList.remove('theme-transitioning'), 290);
    }
    root.setAttribute('data-theme', next);
    if (next === 'midnight') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage unavailable (private mode)
    }
    return timerId;
  };

  useEffect(() => {
    applyTheme(theme, false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setTheme = (next: AppTheme) => {
    if (next === theme) return;
    setThemeState(next);
    applyTheme(next, true);
  };

  const toggleTheme = () => {
    setTheme(theme === 'midnight' ? 'light' : 'midnight');
  };

  return { theme, setTheme, toggleTheme };
}

export function useChartTheme(theme: AppTheme) {
  if (theme === 'light') {
    return {
      grid: 'rgba(37, 99, 235, 0.12)',
      axis: '#52678d',
      tooltipBg: 'rgba(255, 255, 255, 0.96)',
      tooltipBorder: 'rgba(37, 99, 235, 0.25)',
      tooltipText: '#0b1736',
      tooltipItem: '#2a3e63',
      cursor: 'rgba(37, 99, 235, 0.08)',
      barAccent: '#2563eb',
    };
  }
  return {
    grid: 'rgba(147, 197, 253, 0.12)',
    axis: '#92a6c7',
    tooltipBg: 'rgba(6, 17, 42, 0.95)',
    tooltipBorder: 'rgba(96, 165, 250, 0.35)',
    tooltipText: '#f8fafc',
    tooltipItem: '#d2dcf0',
    cursor: 'rgba(59, 130, 246, 0.12)',
    barAccent: '#60a5fa',
  };
}

/**
 * Animated two-option theme switcher: Midnight Blue (Default) | Light Glass.
 */
export function ThemeSwitcher({
  theme,
  onChange,
  compact = false,
}: {
  theme: AppTheme;
  onChange: (next: AppTheme) => void;
  compact?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label="Theme switcher"
      className="relative inline-flex items-center p-1 rounded-xl glass-subtle select-none shrink-0"
    >
      {(
        [
          { id: 'midnight' as const, label: 'Midnight', icon: Moon },
          { id: 'light' as const, label: 'Light', icon: Sun },
        ] as const
      ).map((opt) => {
        const Icon = opt.icon;
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            aria-pressed={active}
            title={opt.id === 'midnight' ? 'Midnight Blue Glass (Default)' : 'Light Glass'}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 ${
              compact ? 'px-2.5 min-h-[34px] min-w-[34px]' : 'px-3 min-h-[34px]'
            } rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 ${
              active
                ? 'text-white dark:text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {active && (
              <motion.span
                layoutId={compact ? 'theme-pill-compact' : 'theme-pill-full'}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className="absolute inset-0 -z-10 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 dark:from-blue-500/85 dark:to-indigo-500/85 shadow-[0_4px_14px_-4px_rgba(37,99,235,0.65)] border border-blue-400/50"
              />
            )}
            <Icon className="w-3.5 h-3.5 shrink-0" />
            {!compact && <span>{opt.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

const AMBIENT_PARTICLES = [
  { left: '8%', top: '18%', size: 3, delay: '0s', duration: '14s' },
  { left: '21%', top: '64%', size: 2, delay: '2s', duration: '17s' },
  { left: '34%', top: '28%', size: 2.5, delay: '4s', duration: '15s' },
  { left: '47%', top: '82%', size: 3, delay: '1s', duration: '19s' },
  { left: '58%', top: '16%', size: 2, delay: '3s', duration: '16s' },
  { left: '72%', top: '42%', size: 3, delay: '5s', duration: '18s' },
  { left: '84%', top: '22%', size: 2.5, delay: '0.5s', duration: '13s' },
  { left: '91%', top: '71%', size: 2, delay: '2.5s', duration: '17s' },
  { left: '15%', top: '88%', size: 2.5, delay: '3.5s', duration: '21s' },
  { left: '66%', top: '78%', size: 2, delay: '6s', duration: '16s' },
];

/**
 * Lightweight GPU-only animated background inspired by deep navy royal-blue
 * ambient lighting with subtle purple and warm amber-orange bottom reflection.
 */
export function AmbientBackground() {
  return (
    <div
      aria-hidden="true"
      className="ambient-backdrop fixed inset-0 -z-10 pointer-events-none overflow-hidden"
    >
      {/* Base canvas gradient */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 90% 70% at 15% 0%, var(--bg-canvas-deep) 0%, var(--bg-canvas) 65%)',
        }}
      />

      {/* Luminous royal-blue ambient orb (upper-left) */}
      <div className="ambient-orb-royal absolute -top-[18%] -left-[12%] w-[68vw] h-[68vw] max-w-[920px] max-h-[920px] rounded-full blur-3xl opacity-85" />

      {/* Subtle violet / indigo orb (upper-right) */}
      <div className="ambient-orb-violet absolute -top-[12%] -right-[14%] w-[56vw] h-[56vw] max-w-[780px] max-h-[780px] rounded-full blur-3xl opacity-75" />

      {/* Soft sky-cyan depth orb (mid-right) */}
      <div className="ambient-orb-cyan absolute top-[40%] right-[8%] w-[40vw] h-[40vw] max-w-[540px] max-h-[540px] rounded-full blur-3xl opacity-55" />

      {/* Subtle warm coral-orange reflection along bottom center */}
      <div className="ambient-orb-warm absolute -bottom-[18%] left-[18%] w-[62vw] h-[34vw] max-w-[820px] max-h-[380px] rounded-full blur-3xl" />

      {/* Delicate glass horizon reflection line */}
      <div
        className="absolute inset-x-0 top-0 h-px opacity-40"
        style={{
          background:
            'linear-gradient(90deg, transparent 5%, rgba(96,165,250,0.45) 35%, rgba(165,180,252,0.35) 65%, transparent 95%)',
        }}
      />

      {/* Subtle floating ambient particles */}
      <div className="hidden sm:block absolute inset-0">
        {AMBIENT_PARTICLES.map((p, i) => (
          <span
            key={i}
            className="ambient-particle absolute rounded-full"
            style={{
              left: p.left,
              top: p.top,
              width: p.size,
              height: p.size,
              animationDelay: p.delay,
              animationDuration: p.duration,
            }}
          />
        ))}
      </div>
    </div>
  );
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'gold' | 'secondary' | 'danger' | 'emerald' | 'ghost' | 'cyan';
  size?: 'sm' | 'md' | 'lg';
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap shrink-0 rounded-xl transition-all duration-150 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#020817] focus-visible:ring-blue-500 disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100 cursor-pointer select-none';
  const sizes = {
    sm: 'px-3.5 py-1.5 text-xs min-h-[38px] sm:min-h-[36px]',
    md: 'px-4 py-2 text-sm min-h-[44px] sm:min-h-[40px]',
    lg: 'px-5 py-2.5 text-sm min-h-[46px]',
  };
  const variants = {
    primary:
      'bg-gradient-to-b from-blue-500 to-blue-600 dark:from-blue-400/95 dark:to-blue-600/95 text-white font-semibold border border-blue-400/60 dark:border-blue-300/50 shadow-[0_6px_18px_-8px_rgba(37,99,235,0.65)] hover:from-blue-600 hover:to-blue-700 dark:hover:from-blue-300 dark:hover:to-blue-500 hover:shadow-[0_0_24px_-4px_rgba(59,130,246,0.55)]',
    cyan:
      'bg-blue-500/10 dark:bg-sky-500/16 text-blue-700 dark:text-sky-200 border border-blue-500/25 dark:border-sky-400/40 hover:bg-blue-500/18 dark:hover:bg-sky-500/26 hover:border-blue-500/45 dark:hover:border-sky-300/65',
    gold:
      'bg-gradient-to-b from-[#E6C068] to-[#C29530] text-[#0B1426] font-semibold border border-[#E6C068]/70 dark:border-[#F3D88E]/60 shadow-[0_6px_18px_-8px_rgba(194,149,48,0.55)] hover:from-[#F0D07F] hover:to-[#CFA648] hover:shadow-[0_0_24px_-5px_rgba(230,192,104,0.55)]',
    secondary:
      'bg-white/75 dark:bg-slate-800/55 text-slate-800 dark:text-slate-100 border border-blue-900/12 dark:border-blue-200/18 hover:bg-white dark:hover:bg-slate-700/65 hover:border-blue-500/35 dark:hover:border-blue-400/45 backdrop-blur-sm',
    danger:
      'bg-rose-600/12 dark:bg-rose-500/20 text-rose-700 dark:text-rose-100 border border-rose-500/30 dark:border-rose-400/45 hover:bg-rose-600/20 dark:hover:bg-rose-500/30 hover:border-rose-500/50 dark:hover:border-rose-300/70',
    emerald:
      'bg-emerald-600/12 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-100 border border-emerald-600/30 dark:border-emerald-400/45 hover:bg-emerald-600/20 dark:hover:bg-emerald-500/30 hover:border-emerald-600/50 dark:hover:border-emerald-300/70',
    ghost:
      'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-blue-950/5 dark:hover:bg-white/8 border border-transparent',
  };
  return (
    <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className = '',
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 tracking-wide">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
      ) : hint ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}

const inputBase =
  'w-full rounded-xl border border-blue-900/15 dark:border-blue-200/18 bg-white/85 dark:bg-[#040C20]/80 px-3 py-2.5 sm:py-2 min-h-[44px] sm:min-h-[40px] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors duration-150 focus:border-blue-500 dark:focus:border-blue-400/80 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-blue-400/25 disabled:opacity-50 disabled:cursor-not-allowed';

export function Input({ className = '', ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${inputBase} ${className}`} {...props} />;
}

export function Select({ className = '', ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${inputBase} cursor-pointer ${className}`} {...props} />;
}

export function Textarea({ className = '', ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={`w-full rounded-xl border border-blue-900/15 dark:border-blue-200/18 bg-white/85 dark:bg-[#040C20]/80 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors duration-150 focus:border-blue-500 dark:focus:border-blue-400/80 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-blue-400/25 ${className}`}
      {...props}
    />
  );
}

export function Card({
  children,
  className = '',
  padding = 'p-5',
  tone = 'default',
  interactive = false,
}: {
  children: React.ReactNode;
  className?: string;
  padding?: string;
  tone?: 'default' | 'gold' | 'profit' | 'loss';
  interactive?: boolean;
}) {
  const toneClass =
    tone === 'gold'
      ? 'glass-gold'
      : tone === 'profit'
      ? 'glass-profit'
      : tone === 'loss'
      ? 'glass-loss'
      : 'glass-panel';
  return (
    <div
      className={`${toneClass} ${interactive ? 'glass-panel-hover' : ''} rounded-2xl ${padding} ${className}`}
    >
      {children}
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-blue-900/10 dark:border-blue-200/12">
      <div className="min-w-0">
        <h2 className="font-display text-2xl sm:text-[26px] font-semibold text-slate-900 dark:text-white tracking-tight">
          {title}
        </h2>
        {subtitle && (
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-3xl">{subtitle}</p>
        )}
      </div>
      {action && <div className="flex items-center gap-2 shrink-0 flex-wrap">{action}</div>}
    </div>
  );
}

export function Notice({
  tone = 'info',
  title,
  children,
  action,
}: {
  tone?: 'info' | 'warning' | 'danger' | 'success';
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const styles = {
    info: 'bg-blue-500/8 dark:bg-blue-500/12 border-blue-500/22 dark:border-blue-400/28 text-slate-900 dark:text-slate-100',
    warning:
      'bg-amber-500/10 dark:bg-amber-500/12 border-amber-500/30 dark:border-amber-400/35 text-amber-950 dark:text-amber-100',
    danger:
      'bg-rose-500/10 dark:bg-rose-500/12 border-rose-500/30 dark:border-rose-400/35 text-rose-950 dark:text-rose-100',
    success:
      'bg-emerald-500/10 dark:bg-emerald-500/12 border-emerald-500/30 dark:border-emerald-400/35 text-emerald-950 dark:text-emerald-100',
  };
  const Icon =
    tone === 'danger'
      ? AlertCircle
      : tone === 'warning'
      ? AlertTriangle
      : tone === 'success'
      ? CheckCircle2
      : Info;
  const iconColor =
    tone === 'danger'
      ? 'text-rose-600 dark:text-rose-400'
      : tone === 'warning'
      ? 'text-amber-600 dark:text-amber-400'
      : tone === 'success'
      ? 'text-emerald-600 dark:text-emerald-400'
      : 'text-blue-600 dark:text-blue-400';

  return (
    <div
      className={`border rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 backdrop-blur-md ${styles[tone]}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />
        <div className="text-sm min-w-0">
          <p className="font-semibold">{title}</p>
          {children && (
            <div className="mt-0.5 text-slate-700 dark:text-slate-300/95">{children}</div>
          )}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-lg',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5" role="dialog" aria-modal="true">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/45 dark:bg-[#010510]/78 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className={`relative z-10 w-full ${maxWidth} max-h-[90vh] flex flex-col glass-panel rounded-2xl overflow-hidden`}
          >
            <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-blue-900/10 dark:border-blue-200/14 shrink-0">
              <div>
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">{title}</h3>
                {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
              </div>
              <button
                onClick={onClose}
                aria-label="Close modal"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-blue-950/6 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 sm:px-6 py-5 overflow-y-auto">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export interface ToastItem {
  id: string;
  tone: 'success' | 'error' | 'info';
  message: string;
}

export function ToastContainer({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: string) => void }) {
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] pointer-events-none no-print">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className={`pointer-events-auto flex items-start justify-between gap-3 px-4 py-3 rounded-xl border backdrop-blur-lg shadow-xl text-sm ${
              t.tone === 'error'
                ? 'bg-rose-50/95 dark:bg-[#2A0B14]/92 border-rose-500/35 dark:border-rose-400/45 text-rose-900 dark:text-rose-100'
                : t.tone === 'success'
                ? 'bg-emerald-50/95 dark:bg-[#06261E]/92 border-emerald-500/35 dark:border-emerald-400/45 text-emerald-900 dark:text-emerald-100'
                : 'bg-white/95 dark:bg-[#091636]/92 border-blue-500/30 dark:border-blue-400/35 text-slate-900 dark:text-slate-100'
            }`}
          >
            <span>{t.message}</span>
            <button
              onClick={() => onDismiss(t.id)}
              className="opacity-70 hover:opacity-100 cursor-pointer shrink-0 p-0.5"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="glass-subtle rounded-2xl border-dashed border-blue-900/20 dark:border-blue-200/20 px-6 py-12 text-center">
      <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">{title}</p>
      <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 max-w-md mx-auto">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function ViewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading module">
      <div className="space-y-2 pb-4 border-b border-blue-900/10 dark:border-blue-200/12">
        <div className="skeleton h-7 w-56" />
        <div className="skeleton h-4 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="skeleton h-3 w-28" />
            <div className="skeleton h-8 w-36" />
            <div className="skeleton h-3 w-24" />
          </div>
        ))}
      </div>
      <div className="glass-panel rounded-2xl p-5 h-64 skeleton" />
    </div>
  );
}

/**
 * Pure display-only numeric counter animation. Never modifies underlying authoritative values.
 */
export function AnimatedNumber({
  value,
  format,
  durationMs = 450,
}: {
  value: number;
  format: (v: number) => string;
  durationMs?: number;
}) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const start = prevRef.current;
    const end = value;
    prevRef.current = value;
    if (start === end) {
      setDisplay(end);
      return;
    }
    const reduced =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
        document.querySelector('.reduced-motion'));
    if (reduced) {
      setDisplay(end);
      return;
    }

    let rafId = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(start + (end - start) * eased);
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplay(end);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  return <>{format(display)}</>;
}

/**
 * Debounce hook for search inputs to prevent unnecessary table re-renders.
 */
export function useDebouncedValue<T>(value: T, delayMs = 150): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
) {
  const escape = (val: string | number | null | undefined) => {
    const s = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
