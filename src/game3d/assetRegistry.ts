/**
 * Centralized Asset Registry for THIS IS BUSINESS.
 * Single source of truth for all 37 authentic company logos, 9 official
 * national SVG flags, per-company rich color identities, preloading, and
 * clean wordmark fallbacks.
 *
 * All assets are locally hosted under /public/assets/{logos,flags}/ — zero
 * external runtime requests or CORS taint on Three.js Canvas textures.
 */

export interface CompanyAssetEntry {
  id: string;
  name: string;
  logoPath: string;
  logoFormat: 'svg' | 'png';
  country: string;
  flagCode: string;
  flagPath: string;
  brandColor: string;
  fallbackWordmark: string;
  /** Rich top->bottom tile background gradient pair for deep, colorful tiles. */
  tileGradient: [string, string];
  /** Vivid coordinated glow color used for edge accents & landing spotlight rings. */
  accentGlow: string;
  /**
   * Logo medallion backing finish:
   *  - 'platinum': warm champagne-platinum plate (sharp contrast for dark/black logos, zero stark paper glare)
   *  - 'obsidian': deep satin midnight plate (makes bright colored marks glow cleanly)
   */
  plateTone: 'platinum' | 'obsidian';
  /** Computed backing hex for UI medallions. */
  plateBg: string;
}

export const FLAG_ASSET_PATHS: Record<string, string> = {
  US: '/assets/flags/us.svg',
  IN: '/assets/flags/in.svg',
  DE: '/assets/flags/de.svg',
  IT: '/assets/flags/it.svg',
  GB: '/assets/flags/gb.svg',
  CH: '/assets/flags/ch.svg',
  JP: '/assets/flags/jp.svg',
  KR: '/assets/flags/kr.svg',
  CN: '/assets/flags/cn.svg',
};

const RAW_ASSETS: Array<{
  id: string;
  name: string;
  ext: 'svg' | 'png';
  country: string;
  flagCode: string;
  brandColor: string;
  tileGradient: [string, string];
  accentGlow: string;
  plateTone: 'platinum' | 'obsidian';
}> = [
  // USA (12) — Royal Blue, Midnight Cobalt, Deep Crimson, Emerald-Obsidian
  { id: 'apple', name: 'Apple', ext: 'svg', country: 'United States', flagCode: 'US', brandColor: '#334155', tileGradient: ['#1E293B', '#0F172A'], accentGlow: '#94A3B8', plateTone: 'platinum' },
  { id: 'microsoft', name: 'Microsoft', ext: 'svg', country: 'United States', flagCode: 'US', brandColor: '#00A4EF', tileGradient: ['#0C4A6E', '#082F49'], accentGlow: '#38BDF8', plateTone: 'obsidian' },
  { id: 'google', name: 'Google', ext: 'svg', country: 'United States', flagCode: 'US', brandColor: '#4285F4', tileGradient: ['#1D4ED8', '#172554'], accentGlow: '#60A5FA', plateTone: 'obsidian' },
  { id: 'amazon', name: 'Amazon', ext: 'svg', country: 'United States', flagCode: 'US', brandColor: '#F59E0B', tileGradient: ['#78350F', '#1C1917'], accentGlow: '#FBBF24', plateTone: 'platinum' },
  { id: 'nvidia', name: 'NVIDIA', ext: 'svg', country: 'United States', flagCode: 'US', brandColor: '#76B900', tileGradient: ['#1A3B08', '#0A1905'], accentGlow: '#84CC16', plateTone: 'platinum' },
  { id: 'disney', name: 'Disney', ext: 'svg', country: 'United States', flagCode: 'US', brandColor: '#2563EB', tileGradient: ['#312E81', '#1E1B4B'], accentGlow: '#818CF8', plateTone: 'platinum' },
  { id: 'netflix', name: 'Netflix', ext: 'svg', country: 'United States', flagCode: 'US', brandColor: '#E50914', tileGradient: ['#7F1D1D', '#270A0D'], accentGlow: '#F87171', plateTone: 'obsidian' },
  { id: 'tesla', name: 'Tesla', ext: 'png', country: 'United States', flagCode: 'US', brandColor: '#CC0000', tileGradient: ['#6B1222', '#1F0A10'], accentGlow: '#FB7185', plateTone: 'platinum' },
  { id: 'ford', name: 'Ford', ext: 'svg', country: 'United States', flagCode: 'US', brandColor: '#003478', tileGradient: ['#1E3A8A', '#0B1D4E'], accentGlow: '#60A5FA', plateTone: 'platinum' },
  { id: 'coca-cola', name: 'Coca-Cola', ext: 'svg', country: 'United States', flagCode: 'US', brandColor: '#E11D48', tileGradient: ['#881337', '#3B0714'], accentGlow: '#FB7185', plateTone: 'platinum' },
  { id: 'kfc', name: 'KFC', ext: 'svg', country: 'United States', flagCode: 'US', brandColor: '#DC2626', tileGradient: ['#991B1B', '#3E0B0B'], accentGlow: '#F87171', plateTone: 'platinum' },
  { id: 'nasa', name: 'NASA Space Ventures', ext: 'svg', country: 'United States', flagCode: 'US', brandColor: '#0B3D91', tileGradient: ['#0F3B82', '#071B3E'], accentGlow: '#38BDF8', plateTone: 'obsidian' },

  // India (7) — Saffron-Bronze, Royal Sapphire, Ruby-Burgundy, Electric Cyan
  { id: 'tata', name: 'Tata Group', ext: 'svg', country: 'India', flagCode: 'IN', brandColor: '#1D4ED8', tileGradient: ['#1E40AF', '#0D235C'], accentGlow: '#60A5FA', plateTone: 'platinum' },
  { id: 'reliance', name: 'Reliance Industries', ext: 'svg', country: 'India', flagCode: 'IN', brandColor: '#0F4C81', tileGradient: ['#7C2D12', '#2E1008'], accentGlow: '#FB923C', plateTone: 'platinum' },
  { id: 'royal-enfield', name: 'Royal Enfield', ext: 'svg', country: 'India', flagCode: 'IN', brandColor: '#B45309', tileGradient: ['#6B1D1D', '#290B0D'], accentGlow: '#F59E0B', plateTone: 'platinum' },
  { id: 't-series', name: 'T-Series', ext: 'svg', country: 'India', flagCode: 'IN', brandColor: '#DC2626', tileGradient: ['#881337', '#300A14'], accentGlow: '#FB7185', plateTone: 'platinum' },
  { id: 'paytm', name: 'Paytm', ext: 'svg', country: 'India', flagCode: 'IN', brandColor: '#0284C7', tileGradient: ['#0369A1', '#082F49'], accentGlow: '#38BDF8', plateTone: 'platinum' },
  { id: 'flipkart', name: 'Flipkart', ext: 'png', country: 'India', flagCode: 'IN', brandColor: '#2874F0', tileGradient: ['#1D4ED8', '#14296B'], accentGlow: '#FACC15', plateTone: 'platinum' },
  { id: 'airtel', name: 'Airtel', ext: 'svg', country: 'India', flagCode: 'IN', brandColor: '#E40000', tileGradient: ['#991B1B', '#38090D'], accentGlow: '#F87171', plateTone: 'platinum' },

  // Europe & UK (10) — Emerald, Deep Forest, Antique Gold, Burgundy, Royal Plum
  { id: 'mercedes-benz', name: 'Mercedes-Benz', ext: 'svg', country: 'Germany', flagCode: 'DE', brandColor: '#334155', tileGradient: ['#115E59', '#092F30'], accentGlow: '#5EEAD4', plateTone: 'platinum' },
  { id: 'bmw', name: 'BMW', ext: 'svg', country: 'Germany', flagCode: 'DE', brandColor: '#0066B1', tileGradient: ['#075985', '#0B2340'], accentGlow: '#38BDF8', plateTone: 'obsidian' },
  { id: 'lamborghini', name: 'Lamborghini', ext: 'png', country: 'Italy', flagCode: 'IT', brandColor: '#D97706', tileGradient: ['#5C3D0A', '#1A1305'], accentGlow: '#FACC15', plateTone: 'obsidian' },
  { id: 'adidas', name: 'Adidas', ext: 'svg', country: 'Germany', flagCode: 'DE', brandColor: '#1E293B', tileGradient: ['#065F46', '#06281F'], accentGlow: '#34D399', plateTone: 'platinum' },
  { id: 'audi', name: 'Audi', ext: 'svg', country: 'Germany', flagCode: 'DE', brandColor: '#1E293B', tileGradient: ['#4C1D3D', '#1E0A19'], accentGlow: '#F472B6', plateTone: 'platinum' },
  { id: 'gucci', name: 'Gucci', ext: 'svg', country: 'Italy', flagCode: 'IT', brandColor: '#14532D', tileGradient: ['#14532D', '#2D0A14'], accentGlow: '#F59E0B', plateTone: 'platinum' },
  { id: 'shell', name: 'Shell', ext: 'svg', country: 'United Kingdom', flagCode: 'GB', brandColor: '#DD1D21', tileGradient: ['#9A3412', '#450A0A'], accentGlow: '#FACC15', plateTone: 'platinum' },
  { id: 'rolls-royce', name: 'Rolls-Royce', ext: 'svg', country: 'United Kingdom', flagCode: 'GB', brandColor: '#4338CA', tileGradient: ['#3B0764', '#160B2E'], accentGlow: '#C084FC', plateTone: 'platinum' },
  { id: 'nestle', name: 'Nestlé', ext: 'svg', country: 'Switzerland', flagCode: 'CH', brandColor: '#0369A1', tileGradient: ['#065F46', '#0C3346'], accentGlow: '#34D399', plateTone: 'platinum' },
  { id: 'ferrari', name: 'Ferrari', ext: 'svg', country: 'Italy', flagCode: 'IT', brandColor: '#DC0000', tileGradient: ['#991B1B', '#3D0707'], accentGlow: '#FACC15', plateTone: 'platinum' },

  // Asia excl. India (8) — Imperial Plum, Ruby, Jade, Deep Navy, Amber-Copper
  { id: 'toyota', name: 'Toyota', ext: 'svg', country: 'Japan', flagCode: 'JP', brandColor: '#EB0A1E', tileGradient: ['#7F1D1D', '#2A0A12'], accentGlow: '#FB7185', plateTone: 'platinum' },
  { id: 'sony', name: 'Sony', ext: 'svg', country: 'Japan', flagCode: 'JP', brandColor: '#4F46E5', tileGradient: ['#3730A3', '#151242'], accentGlow: '#A78BFA', plateTone: 'platinum' },
  { id: 'pubg', name: 'PUBG', ext: 'svg', country: 'South Korea', flagCode: 'KR', brandColor: '#D97706', tileGradient: ['#713F12', '#261408'], accentGlow: '#FBBF24', plateTone: 'platinum' },
  { id: 'samsung', name: 'Samsung', ext: 'svg', country: 'South Korea', flagCode: 'KR', brandColor: '#1428A0', tileGradient: ['#1E3A8A', '#0E1947'], accentGlow: '#60A5FA', plateTone: 'platinum' },
  { id: 'hyundai', name: 'Hyundai', ext: 'svg', country: 'South Korea', flagCode: 'KR', brandColor: '#002C5F', tileGradient: ['#0F766E', '#0B2E38'], accentGlow: '#2DD4BF', plateTone: 'platinum' },
  { id: 'huawei', name: 'Huawei', ext: 'png', country: 'China', flagCode: 'CN', brandColor: '#CF0A2C', tileGradient: ['#881337', '#2D0A1A'], accentGlow: '#FB7185', plateTone: 'platinum' },
  { id: 'xiaomi', name: 'Xiaomi', ext: 'svg', country: 'China', flagCode: 'CN', brandColor: '#FF6900', tileGradient: ['#9A3412', '#3B1508'], accentGlow: '#FB923C', plateTone: 'obsidian' },
  { id: 'kawasaki', name: 'Kawasaki', ext: 'svg', country: 'Japan', flagCode: 'JP', brandColor: '#16A34A', tileGradient: ['#14532D', '#072214'], accentGlow: '#4ADE80', plateTone: 'platinum' },
];

export const COMPANY_ASSETS: Record<string, CompanyAssetEntry> = Object.fromEntries(
  RAW_ASSETS.map((a) => [
    a.name,
    {
      id: a.id,
      name: a.name,
      logoPath: `/assets/logos/${a.id}.${a.ext}`,
      logoFormat: a.ext,
      country: a.country,
      flagCode: a.flagCode,
      flagPath: FLAG_ASSET_PATHS[a.flagCode] ?? '/assets/flags/us.svg',
      brandColor: a.brandColor,
      fallbackWordmark: a.name,
      tileGradient: a.tileGradient,
      accentGlow: a.accentGlow,
      plateTone: a.plateTone,
      plateBg: a.plateTone === 'obsidian' ? '#0B162C' : '#EFE8D8',
    },
  ])
);

export function getCompanyAsset(companyName: string): CompanyAssetEntry | null {
  return COMPANY_ASSETS[companyName] ?? null;
}

export function getFlagAssetPath(flagCode?: string): string | null {
  if (!flagCode) return null;
  return FLAG_ASSET_PATHS[flagCode.toUpperCase()] ?? null;
}

// ── In-memory decoded HTMLImageElement cache for instant Canvas & UI use ────
const imageCache = new Map<string, HTMLImageElement>();
const failedPaths = new Set<string>();
const pendingLoads = new Map<string, Promise<HTMLImageElement | null>>();
let preloadStarted = false;
let preloadPromise: Promise<void> | null = null;
const readyListeners = new Set<() => void>();

export function getCachedAssetImage(path: string): HTMLImageElement | null {
  return imageCache.get(path) ?? null;
}

export function loadAssetImage(path: string): Promise<HTMLImageElement | null> {
  const existing = imageCache.get(path);
  if (existing) return Promise.resolve(existing);
  if (failedPaths.has(path)) return Promise.resolve(null);
  const inflight = pendingLoads.get(path);
  if (inflight) return inflight;

  const p = new Promise<HTMLImageElement | null>((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      imageCache.set(path, img);
      pendingLoads.delete(path);
      resolve(img);
    };
    img.onerror = () => {
      failedPaths.add(path);
      pendingLoads.delete(path);
      resolve(null);
    };
    img.src = path;
  });
  pendingLoads.set(path, p);
  return p;
}

/** Preload all 37 authentic company logos and 9 official flags once. */
export function preloadBoardAssets(): Promise<void> {
  if (preloadStarted && preloadPromise) return preloadPromise;
  preloadStarted = true;
  const allPaths = Array.from(
    new Set([
      ...Object.values(FLAG_ASSET_PATHS),
      ...Object.values(COMPANY_ASSETS).map((a) => a.logoPath),
    ])
  );
  preloadPromise = Promise.all(allPaths.map((path) => loadAssetImage(path))).then(() => {
    readyListeners.forEach((fn) => fn());
  });
  return preloadPromise;
}

export function onBoardAssetsReady(listener: () => void): () => void {
  readyListeners.add(listener);
  if (preloadStarted && pendingLoads.size === 0 && imageCache.size > 0) {
    window.setTimeout(listener, 0);
  }
  return () => {
    readyListeners.delete(listener);
  };
}

export function getAllRegisteredAssetPaths(): string[] {
  return [
    ...Object.values(FLAG_ASSET_PATHS),
    ...Object.values(COMPANY_ASSETS).map((a) => a.logoPath),
  ];
}
