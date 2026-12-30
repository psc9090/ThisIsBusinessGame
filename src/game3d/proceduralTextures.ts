/**
 * High-DPI CanvasTexture Generators for the 3D THIS IS BUSINESS Board.
 *
 * Uses the centralized assetRegistry to composite ALL 37 authentic local
 * company logos (SVG/PNG, normalized to 512px max raster dims) and ALL 9
 * official SVG national flags onto rich, colorful 512x512 PBR tile textures
 * plus dedicated raised 3D logo medallion textures for dynamic landing spotlighting.
 */
import * as THREE from 'three';
import { AUTHORITATIVE_BOARD_SPACES } from '../shared/catalog.ts';
import type { BoardSpaceCatalogItem, RegionKey } from '../shared/types.ts';
import type { AppTheme } from '../components/ui.tsx';
import {
  getCachedAssetImage,
  getCompanyAsset,
  getFlagAssetPath,
} from './assetRegistry.ts';

export const REGION_ACCENT: Record<RegionKey | 'START' | 'BUSINESS_EVENT' | 'TAX' | 'STOCK_EXCHANGE', {
  bar: string;
  barDark: string;
  glow: string;
  badgeText: string;
}> = {
  USA: { bar: '#2563EB', barDark: '#172554', glow: '#60A5FA', badgeText: 'USA' },
  INDIA: { bar: '#EA580C', barDark: '#7C2D12', glow: '#FB923C', badgeText: 'INDIA' },
  EUROPE_UK: { bar: '#059669', barDark: '#064E3B', glow: '#34D399', badgeText: 'EUROPE & UK' },
  ASIA_EX_INDIA: { bar: '#7C3AED', barDark: '#3B0764', glow: '#C084FC', badgeText: 'ASIA' },
  START: { bar: '#EAB308', barDark: '#713F12', glow: '#FDE047', badgeText: 'START' },
  BUSINESS_EVENT: { bar: '#9333EA', barDark: '#4C1D95', glow: '#FB923C', badgeText: 'EVENT' },
  TAX: { bar: '#E11D48', barDark: '#881337', glow: '#FB7185', badgeText: 'TAX' },
  STOCK_EXCHANGE: { bar: '#10B981', barDark: '#064E3B', glow: '#6EE7B7', badgeText: 'STOCK' },
};

export function getSpaceAccent(space: BoardSpaceCatalogItem) {
  if (space.type === 'PROPERTY') {
    const asset = getCompanyAsset(space.name);
    if (asset) {
      return {
        bar: asset.tileGradient[0],
        barDark: asset.tileGradient[1],
        glow: asset.accentGlow,
        badgeText: REGION_ACCENT[space.region ?? 'USA'].badgeText,
      };
    }
    return REGION_ACCENT[space.region ?? 'USA'];
  }
  return REGION_ACCENT[space.type];
}

/** Draw an image inside a target box preserving exact aspect ratio (object-fit: contain). */
function drawImageContain(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  boxW: number,
  boxH: number
): void {
  const natW = img.naturalWidth || img.width || 100;
  const natH = img.naturalHeight || img.height || 100;
  const scale = Math.min(boxW / natW, boxH / natH);
  const drawW = natW * scale;
  const drawH = natH * scale;
  const dx = x + (boxW - drawW) / 2;
  const dy = y + (boxH - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);
}

/** Draw an image covering a rounded flag box cleanly with balanced proportions. */
function drawFlagCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  boxW: number,
  boxH: number
): void {
  const natW = img.naturalWidth || img.width || 4;
  const natH = img.naturalHeight || img.height || 3;
  const scale = Math.max(boxW / natW, boxH / natH);
  const drawW = natW * scale;
  const drawH = natH * scale;
  const dx = x + (boxW - drawW) / 2;
  const dy = y + (boxH - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 2): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current) lines.push(current);
  const usedWords = lines.join(' ').split(/\s+/).length;
  if (usedWords < words.length && lines.length > 0) {
    let last = lines[lines.length - 1];
    while (ctx.measureText(`${last}…`).width > maxWidth && last.length > 2) {
      last = last.slice(0, -1);
    }
    lines[lines.length - 1] = `${last}…`;
  }
  return lines.slice(0, maxLines);
}

function finalizeTexture(canvas: HTMLCanvasElement, anisotropy: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Paint the crisp dedicated logo medallion plaque used as a raised 3D mesh on company tiles. */
function paintLogoMedallionCanvas(
  canvas: HTMLCanvasElement,
  space: BoardSpaceCatalogItem
): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const asset = getCompanyAsset(space.name);
  const isObsidian = asset?.plateTone === 'obsidian';

  // Rich metallic plaque gradient (warm champagne-platinum OR deep satin obsidian — zero stark paper glare)
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  if (isObsidian) {
    bg.addColorStop(0, '#162952');
    bg.addColorStop(0.5, '#0D1A38');
    bg.addColorStop(1, '#071024');
  } else {
    bg.addColorStop(0, '#FAF5EA');
    bg.addColorStop(0.55, '#EFE6D2');
    bg.addColorStop(1, '#DCD0B6');
  }
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 30);
  ctx.fill();

  // Subtle top specular sheen
  const sheen = ctx.createLinearGradient(0, 4, 0, h * 0.45);
  sheen.addColorStop(0, isObsidian ? 'rgba(147, 197, 253, 0.16)' : 'rgba(255, 255, 255, 0.52)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.roundRect(10, 8, w - 20, h * 0.42, 22);
  ctx.fill();

  // Crisp inner colored + gold bevel border
  ctx.strokeStyle = isObsidian
    ? (asset?.accentGlow ?? '#60A5FA')
    : 'rgba(180, 128, 28, 0.85)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(8, 8, w - 16, h - 16, 26);
  ctx.stroke();

  const logoImg = asset ? getCachedAssetImage(asset.logoPath) : null;
  if (logoImg) {
    drawImageContain(ctx, logoImg, 30, 22, w - 60, h - 44);
  } else {
    // Clean spelled-out wordmark fallback (never single alphabet initials)
    ctx.fillStyle = isObsidian ? '#F8FAFC' : (asset?.brandColor ?? '#0F172A');
    ctx.font = `bold 56px "Outfit", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const wLines = wrapText(ctx, space.name, w - 64, 2);
    const wy = wLines.length === 1 ? h / 2 : h / 2 - 28;
    wLines.forEach((wl, i) => ctx.fillText(wl, w / 2, wy + i * 56));
  }
}

export function createLogoMedallionTexture(
  space: BoardSpaceCatalogItem,
  anisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  paintLogoMedallionCanvas(canvas, space);
  return finalizeTexture(canvas, anisotropy);
}

export function refreshLogoMedallionTexture(
  tex: THREE.CanvasTexture,
  space: BoardSpaceCatalogItem
): void {
  const canvas = tex.image as HTMLCanvasElement | undefined;
  if (!canvas || typeof canvas.getContext !== 'function') return;
  paintLogoMedallionCanvas(canvas, space);
  tex.needsUpdate = true;
}

/**
 * Draw rich 512x512 tile canvas (used both to initialize and refresh after asset preload).
 * When `embedLogo === false`, the center medallion slot is rendered as a recessed gold tray
 * so the raised 3D medallion mesh sits crisply inside it without z-fighting or doubling!
 */
function paintTileCanvas(
  canvas: HTMLCanvasElement,
  space: BoardSpaceCatalogItem,
  theme: AppTheme,
  embedLogo = false
): void {
  const size = canvas.width;
  const s = size / 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const accent = getSpaceAccent(space);
  const regionMeta = REGION_ACCENT[space.type === 'PROPERTY' ? (space.region ?? 'USA') : space.type];
  const isLight = theme === 'light';

  if (space.type === 'PROPERTY') {
    const asset = getCompanyAsset(space.name);
    const flagPath = asset?.flagPath ?? getFlagAssetPath(space.flagCode);
    const [gradTop, gradBot] = asset?.tileGradient ?? [accent.bar, accent.barDark];

    // Rich, colorful jewel-toned enamel background (never flat white!)
    const bg = ctx.createLinearGradient(0, 0, size * 0.4, size);
    if (isLight) {
      // Satin jewel-tinted palette in light mode: vivid, bright, NOT washed-out white
      bg.addColorStop(0, gradTop);
      bg.addColorStop(0.55, gradBot);
      bg.addColorStop(1, '#09152E');
    } else {
      bg.addColorStop(0, gradTop);
      bg.addColorStop(0.58, gradBot);
      bg.addColorStop(1, '#050B1C');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Subtle colored diagonal glow corner for luxury sheen
    const cornerGlow = ctx.createRadialGradient(size * 0.85, size * 0.15, 8 * s, size * 0.85, size * 0.15, size * 0.72);
    cornerGlow.addColorStop(0, `${accent.glow}44`);
    cornerGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = cornerGlow;
    ctx.fillRect(0, 0, size, size);

    // Metallic gold outer bezel trim
    ctx.strokeStyle = '#E6C068';
    ctx.lineWidth = 4.5 * s;
    ctx.strokeRect(4 * s, 4 * s, size - 8 * s, size - 8 * s);

    // Subtle inner colored neon hairline accent
    ctx.strokeStyle = `${accent.glow}AA`;
    ctx.lineWidth = 1.6 * s;
    ctx.strokeRect(8.5 * s, 8.5 * s, size - 17 * s, size - 17 * s);

    // ── TOP BAND: Space # + Region Pill + Official National Flag ────────────
    const headerGrad = ctx.createLinearGradient(0, 0, size, 0);
    headerGrad.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
    headerGrad.addColorStop(0.55, regionMeta.barDark);
    headerGrad.addColorStop(1, 'rgba(0, 0, 0, 0.56)');
    ctx.fillStyle = headerGrad;
    ctx.fillRect(9 * s, 9 * s, size - 18 * s, 42 * s);

    // Gold divider under top band
    ctx.fillStyle = 'rgba(243, 216, 142, 0.55)';
    ctx.fillRect(9 * s, 50.5 * s, size - 18 * s, 1.5 * s);

    // Space number badge
    ctx.fillStyle = 'rgba(6, 14, 34, 0.86)';
    ctx.strokeStyle = `${accent.glow}CC`;
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.roundRect(14 * s, 14.5 * s, 38 * s, 30 * s, 7 * s);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FEF08A';
    ctx.font = `bold ${19 * s}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(space.spaceNumber), 33 * s, 30 * s);

    // Crisp country short code center label in header
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.font = `700 ${11 * s}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(space.flagCode ?? '', size / 2 - 4 * s, 30 * s);

    // Official National Flag SVG image (sharp, accurate proportions & symbols)
    const fx = size - 68 * s;
    const fy = 13.5 * s;
    const fw = 54 * s;
    const fh = 33 * s;
    const flagImg = flagPath ? getCachedAssetImage(flagPath) : null;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(fx, fy, fw, fh, 4 * s);
    ctx.clip();
    if (flagImg) {
      drawFlagCover(ctx, flagImg, fx, fy, fw, fh);
    } else {
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(fx, fy, fw, fh);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold ${12 * s}px "Outfit", sans-serif`;
      ctx.fillText(space.flagCode ?? '', fx + fw / 2, fy + fh / 2);
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.roundRect(fx, fy, fw, fh, 4 * s);
    ctx.stroke();

    // ── CENTER: Logo Medallion Socket (or embedded logo for fallback) ──────
    const plateX = 16 * s;
    const plateY = 58 * s;
    const plateW = size - 32 * s;
    const plateH = 82 * s;

    // Illuminated recess beneath raised 3D medallion
    ctx.fillStyle = 'rgba(3, 8, 22, 0.58)';
    ctx.beginPath();
    ctx.roundRect(plateX - 2 * s, plateY - 2 * s, plateW + 4 * s, plateH + 4 * s, 12 * s);
    ctx.fill();
    ctx.strokeStyle = `${accent.glow}99`;
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.roundRect(plateX - 2 * s, plateY - 2 * s, plateW + 4 * s, plateH + 4 * s, 12 * s);
    ctx.stroke();

    if (embedLogo) {
      const isObs = asset?.plateTone === 'obsidian';
      const pGrad = ctx.createLinearGradient(plateX, plateY, plateX, plateY + plateH);
      if (isObs) {
        pGrad.addColorStop(0, '#162952');
        pGrad.addColorStop(1, '#071024');
      } else {
        pGrad.addColorStop(0, '#FAF5EA');
        pGrad.addColorStop(1, '#DCD0B6');
      }
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.roundRect(plateX, plateY, plateW, plateH, 10 * s);
      ctx.fill();

      const logoImg = asset ? getCachedAssetImage(asset.logoPath) : null;
      if (logoImg) {
        drawImageContain(ctx, logoImg, plateX + 10 * s, plateY + 7 * s, plateW - 20 * s, plateH - 14 * s);
      } else {
        ctx.fillStyle = isObs ? '#F8FAFC' : (asset?.brandColor ?? '#0F172A');
        ctx.font = `bold ${22 * s}px "Outfit", sans-serif`;
        ctx.fillText(space.name, size / 2, plateY + plateH / 2);
      }
    }

    // ── BELOW: Complete Company Name on Crisp Dark Backing Band ────────────
    ctx.fillStyle = 'rgba(4, 10, 26, 0.72)';
    ctx.beginPath();
    ctx.roundRect(12 * s, 146 * s, size - 24 * s, 44 * s, 8 * s);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 4 * s;
    ctx.font =
      space.name.length > 15
        ? `800 ${17.5 * s}px "Outfit", sans-serif`
        : space.name.length > 11
        ? `800 ${20 * s}px "Outfit", sans-serif`
        : `800 ${22.5 * s}px "Outfit", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = wrapText(ctx, space.name, size - 32 * s, 2);
    const startY = lines.length === 1 ? 168.5 * s : 159.5 * s;
    lines.forEach((line, i) => {
      ctx.fillText(line, size / 2, startY + i * 19.5 * s);
    });
    ctx.shadowBlur = 0;

    // ── BOTTOM: Metallic Gold BUY PRICE Bar ────────────────────────────────
    const priceGrad = ctx.createLinearGradient(14 * s, 196 * s, size - 14 * s, 242 * s);
    priceGrad.addColorStop(0, '#FDE68A');
    priceGrad.addColorStop(0.5, '#D4A024');
    priceGrad.addColorStop(1, '#92600A');
    ctx.fillStyle = priceGrad;
    ctx.beginPath();
    ctx.roundRect(14 * s, 196 * s, size - 28 * s, 46 * s, 10 * s);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 250, 220, 0.72)';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.roundRect(14 * s, 196 * s, size - 28 * s, 46 * s, 10 * s);
    ctx.stroke();

    ctx.fillStyle = 'rgba(30, 16, 2, 0.85)';
    ctx.font = `800 ${10 * s}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('BUY PRICE', size / 2, 208 * s);

    ctx.fillStyle = '#0B1120';
    ctx.font = `800 ${21.5 * s}px "JetBrains Mono", monospace`;
    ctx.fillText(`${space.purchasePriceM ?? 0}M USD`, size / 2, 227.5 * s);
  } else {
    // ── ENHANCED LUXURY SPECIAL SPACES ─────────────────────────────────────
    const rad = ctx.createRadialGradient(size / 2, size * 0.44, 10 * s, size / 2, size / 2, size * 0.68);
    if (space.type === 'START') {
      rad.addColorStop(0, '#F59E0B');
      rad.addColorStop(0.45, '#059669');
      rad.addColorStop(1, '#022C22');
    } else if (space.type === 'BUSINESS_EVENT') {
      rad.addColorStop(0, '#EA580C');
      rad.addColorStop(0.48, '#6B21A8');
      rad.addColorStop(1, '#1E083E');
    } else if (space.type === 'TAX') {
      rad.addColorStop(0, '#E11D48');
      rad.addColorStop(0.48, '#881337');
      rad.addColorStop(1, '#2D0612');
    } else {
      rad.addColorStop(0, '#10B981');
      rad.addColorStop(0.5, '#065F46');
      rad.addColorStop(1, '#02241E');
    }
    ctx.fillStyle = rad;
    ctx.fillRect(4 * s, 4 * s, size - 8 * s, size - 8 * s);

    ctx.strokeStyle = '#E6C068';
    ctx.lineWidth = 4.5 * s;
    ctx.strokeRect(4 * s, 4 * s, size - 8 * s, size - 8 * s);

    ctx.strokeStyle = accent.glow;
    ctx.lineWidth = 3 * s;
    ctx.strokeRect(10 * s, 10 * s, size - 20 * s, size - 20 * s);

    // Space number badge
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.roundRect(14 * s, 14 * s, 42 * s, 32 * s, 8 * s);
    ctx.fill();
    ctx.strokeStyle = accent.glow;
    ctx.lineWidth = 1.5 * s;
    ctx.stroke();
    ctx.fillStyle = '#FEF08A';
    ctx.font = `bold ${19 * s}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(space.spaceNumber), 35 * s, 30 * s);

    // Detailed bespoke illustration per special space
    ctx.save();
    ctx.translate(size / 2, 108 * s);
    if (space.type === 'START') {
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = 4 * s;
      ctx.beginPath();
      ctx.arc(0, 0, 52 * s, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.moveTo(-26 * s, -24 * s);
      ctx.lineTo(26 * s, -24 * s);
      ctx.quadraticCurveTo(22 * s, 12 * s, 0, 16 * s);
      ctx.quadraticCurveTo(-22 * s, 12 * s, -26 * s, -24 * s);
      ctx.fill();
      ctx.fillRect(-6 * s, 16 * s, 12 * s, 14 * s);
      ctx.fillRect(-20 * s, 28 * s, 40 * s, 9 * s);
      ctx.fillStyle = '#FBBF24';
      ctx.beginPath(); ctx.arc(-40 * s, 22 * s, 10 * s, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(40 * s, 22 * s, 10 * s, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ECFDF5';
      ctx.lineWidth = 6 * s;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-36 * s, -12 * s); ctx.lineTo(-42 * s, -34 * s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(36 * s, -12 * s); ctx.lineTo(42 * s, -34 * s); ctx.stroke();
    } else if (space.type === 'BUSINESS_EVENT') {
      ctx.save();
      ctx.rotate(-0.24);
      ctx.fillStyle = '#C4B5FD';
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = 3 * s;
      ctx.beginPath(); ctx.roundRect(-50 * s, -34 * s, 32 * s, 44 * s, 5 * s); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#4C1D95';
      ctx.font = `bold ${22 * s}px "Outfit", sans-serif`;
      ctx.fillText('?', -34 * s, -12 * s);
      ctx.restore();

      ctx.save();
      ctx.rotate(0.24);
      ctx.fillStyle = '#FDBA74';
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = 3 * s;
      ctx.beginPath(); ctx.roundRect(18 * s, -34 * s, 32 * s, 44 * s, 5 * s); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7C2D12';
      ctx.font = `bold ${22 * s}px "Outfit", sans-serif`;
      ctx.fillText('?', 34 * s, -12 * s);
      ctx.restore();

      ctx.fillStyle = '#78350F';
      ctx.strokeStyle = '#FDE68A';
      ctx.lineWidth = 5 * s;
      ctx.beginPath(); ctx.roundRect(-40 * s, -10 * s, 80 * s, 48 * s, 8 * s); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(-40 * s, 6 * s, 80 * s, 8 * s);
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath(); ctx.roundRect(-11 * s, -1 * s, 22 * s, 22 * s, 4 * s); ctx.fill();
    } else if (space.type === 'TAX') {
      ctx.fillStyle = '#FEE2E2';
      ctx.beginPath(); ctx.moveTo(-46 * s, -14 * s); ctx.lineTo(0, -40 * s); ctx.lineTo(46 * s, -14 * s); ctx.closePath(); ctx.fill();
      ctx.fillRect(-42 * s, -12 * s, 84 * s, 6 * s);
      for (const cx of [-30, -10, 10, 30]) {
        ctx.fillRect((cx - 4) * s, -6 * s, 8 * s, 30 * s);
      }
      ctx.fillRect(-46 * s, 24 * s, 92 * s, 9 * s);
      ctx.fillStyle = '#FDE047';
      ctx.beginPath(); ctx.arc(36 * s, -28 * s, 15 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#9F1239';
      ctx.font = `bold ${21 * s}px "Outfit", sans-serif`;
      ctx.fillText('%', 36 * s, -27 * s);
    } else {
      ctx.fillStyle = '#041224';
      ctx.strokeStyle = '#6EE7B7';
      ctx.lineWidth = 4 * s;
      ctx.beginPath(); ctx.roundRect(-50 * s, -34 * s, 100 * s, 68 * s, 8 * s); ctx.fill(); ctx.stroke();

      const bars: Array<[number, number, number, string]> = [
        [-36, 4, 18, '#FB7185'],
        [-18, -8, 30, '#34D399'],
        [0, -16, 38, '#34D399'],
        [18, 0, 22, '#FB7185'],
        [34, -22, 44, '#34D399'],
      ];
      for (const [bx, by, bh, col] of bars) {
        ctx.fillStyle = col;
        ctx.fillRect((bx - 6) * s, by * s, 12 * s, bh * s);
      }
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = 4.5 * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-40 * s, 16 * s);
      ctx.lineTo(-10 * s, 2 * s);
      ctx.lineTo(12 * s, -6 * s);
      ctx.lineTo(40 * s, -22 * s);
      ctx.stroke();
    }
    ctx.restore();

    // Label banner
    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    ctx.beginPath();
    ctx.roundRect(18 * s, 164 * s, size - 36 * s, 72 * s, 10 * s);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 6 * s;
    ctx.font = `800 ${25 * s}px "Outfit", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const specialLines =
      space.type === 'BUSINESS_EVENT'
        ? ['BUSINESS', 'EVENT']
        : space.type === 'STOCK_EXCHANGE'
        ? ['STOCK', 'EXCHANGE']
        : space.type === 'TAX'
        ? ['TAX /', 'PENALTY']
        : ['START', 'BONUS'];
    ctx.fillText(specialLines[0], size / 2, 186 * s);
    ctx.fillStyle = space.type === 'START' ? '#FEF08A' : accent.glow;
    ctx.font = `800 ${20 * s}px "Outfit", sans-serif`;
    ctx.fillText(specialLines[1], size / 2, 215 * s);
    ctx.shadowBlur = 0;
  }
}

export function createTileTexture(
  space: BoardSpaceCatalogItem,
  anisotropy: number,
  theme: AppTheme,
  embedLogo = false
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  paintTileCanvas(canvas, space, theme, embedLogo);
  return finalizeTexture(canvas, anisotropy);
}

/** Repaint an existing CanvasTexture in-place after authentic logo/flag assets decode. */
export function refreshTileTexture(
  tex: THREE.CanvasTexture,
  space: BoardSpaceCatalogItem,
  theme: AppTheme,
  embedLogo = false
): void {
  const canvas = tex.image as HTMLCanvasElement | undefined;
  if (!canvas || typeof canvas.getContext !== 'function') return;
  paintTileCanvas(canvas, space, theme, embedLogo);
  tex.needsUpdate = true;
}

export function buildAllTileTextures(
  anisotropy: number,
  theme: AppTheme,
  embedLogo = false
): Record<number, THREE.CanvasTexture> {
  const out: Record<number, THREE.CanvasTexture> = {};
  for (const space of AUTHORITATIVE_BOARD_SPACES) {
    out[space.spaceNumber] = createTileTexture(space, anisotropy, theme, embedLogo);
  }
  return out;
}

export function createCenterPlazaTexture(anisotropy: number, theme: AppTheme): THREE.CanvasTexture {
  const w = 1024;
  const h = 850;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const isLight = theme === 'light';

  const bg = ctx.createRadialGradient(w / 2, h / 2, 60, w / 2, h / 2, w * 0.65);
  if (isLight) {
    bg.addColorStop(0, '#1D4ED8');
    bg.addColorStop(0.55, '#1E3A8A');
    bg.addColorStop(1, '#0F2557');
  } else {
    bg.addColorStop(0, '#163578');
    bg.addColorStop(0.45, '#091A42');
    bg.addColorStop(1, '#03091B');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = isLight ? 'rgba(191, 219, 254, 0.16)' : 'rgba(96, 165, 250, 0.14)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x <= w; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let y = 0; y <= h; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(230, 192, 104, 0.55)';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(w / 2, h / 2, 195, 0, Math.PI * 2); ctx.stroke();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.36)';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(w / 2, h / 2, 265, 0, Math.PI * 2); ctx.stroke();

  ctx.strokeStyle = 'rgba(230, 192, 104, 0.28)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w / 2, 24); ctx.lineTo(w / 2, h / 2 - 195);
  ctx.moveTo(w / 2, h / 2 + 195); ctx.lineTo(w / 2, h - 24);
  ctx.moveTo(24, h / 2); ctx.lineTo(w / 2 - 195, h / 2);
  ctx.moveTo(w / 2 + 195, h / 2); ctx.lineTo(w - 24, h / 2);
  ctx.stroke();

  ctx.strokeStyle = '#E6C068';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.52)';
  ctx.lineWidth = 3;
  ctx.strokeRect(32, 32, w - 64, h - 64);

  return finalizeTexture(canvas, anisotropy);
}

export function createTitleBannerTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 220;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#071636');
  bg.addColorStop(0.5, '#113375');
  bg.addColorStop(1, '#071636');
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.roundRect(6, 6, w - 12, h - 12, 26); ctx.fill();

  ctx.strokeStyle = '#F3D88E';
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.roundRect(10, 10, w - 20, h - 20, 22); ctx.stroke();

  const textGrad = ctx.createLinearGradient(0, 48, 0, 152);
  textGrad.addColorStop(0, '#FFF6D6');
  textGrad.addColorStop(0.5, '#E6C068');
  textGrad.addColorStop(1, '#B8860B');
  ctx.fillStyle = textGrad;
  ctx.shadowColor = 'rgba(230, 192, 104, 0.55)';
  ctx.shadowBlur = 18;
  ctx.font = 'bold 84px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('THIS IS BUSINESS', w / 2, 98);
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#93C5FD';
  ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('GLOBAL EMPIRE  •  48-SPACE 3D EDITION', w / 2, 166);

  return finalizeTexture(canvas, anisotropy);
}

export function createGlobeTextures(): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;
  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = w;
  mapCanvas.height = h;
  const ctx = mapCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const ectx = emCanvas.getContext('2d')!;

  const ocean = ctx.createLinearGradient(0, 0, 0, h);
  ocean.addColorStop(0, '#0E3170');
  ocean.addColorStop(0.5, '#0B2559');
  ocean.addColorStop(1, '#071636');
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, w, h);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(96, 165, 250, 0.25)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 32) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let y = 0; y < h; y += 32) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }

  const landmasses: Array<Array<[number, number]>> = [
    [[65, 58], [132, 42], [160, 72], [140, 108], [116, 130], [92, 118], [76, 86]],
    [[128, 140], [164, 150], [178, 184], [156, 224], [138, 212], [126, 168]],
    [[238, 52], [292, 44], [308, 72], [286, 86], [244, 88]],
    [[246, 98], [298, 98], [318, 134], [296, 198], [268, 188], [250, 136]],
    [[302, 46], [420, 48], [446, 88], [412, 128], [382, 116], [358, 146], [338, 114], [308, 94]],
    [[416, 168], [462, 168], [470, 200], [430, 206], [412, 190]],
  ];

  ctx.fillStyle = '#1E5CC2';
  ctx.strokeStyle = '#60A5FA';
  ctx.lineWidth = 2;
  for (const poly of landmasses) {
    ctx.beginPath();
    poly.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  const hubs: Array<[number, number]> = [
    [108, 86], [146, 86], [152, 174], [262, 68], [286, 72], [292, 138],
    [354, 118], [392, 92], [422, 86], [440, 184],
  ];
  for (const [hx, hy] of hubs) {
    const glow = ectx.createRadialGradient(hx, hy, 1, hx, hy, 14);
    glow.addColorStop(0, '#FEF08A');
    glow.addColorStop(0.4, '#38BDF8');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ectx.fillStyle = glow;
    ectx.beginPath(); ectx.arc(hx, hy, 14, 0, Math.PI * 2); ectx.fill();
  }

  const map = new THREE.CanvasTexture(mapCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

export function createBrushedGoldRoughness(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#484848';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    const v = 50 + Math.floor(Math.sin(y * 0.7) * 18 + Math.random() * 26);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, size, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createWindowFacadeTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0B1A36';
  ctx.fillRect(0, 0, w, h);

  const cols = 6;
  const rows = 14;
  const pw = w / cols;
  const ph = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lit = ((r * 7 + c * 13) % 5) !== 0;
      const warm = ((r + c * 3) % 7) === 0;
      ctx.fillStyle = lit
        ? warm
          ? 'rgba(253, 224, 130, 0.85)'
          : 'rgba(125, 211, 252, 0.78)'
        : 'rgba(30, 58, 138, 0.35)';
      ctx.fillRect(c * pw + 3, r * ph + 3, pw - 6, ph - 6);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createDieFaceTexture(pips: number, goldAccent: boolean): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  if (goldAccent) {
    grad.addColorStop(0, '#FDE68A');
    grad.addColorStop(1, '#B47E14');
  } else {
    grad.addColorStop(0, '#EFF6FF');
    grad.addColorStop(1, '#93C5FD');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = goldAccent ? '#713F12' : '#1E40AF';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, size - 10, size - 10);

  const map: Record<number, Array<[number, number]>> = {
    1: [[0.5, 0.5]],
    2: [[0.28, 0.28], [0.72, 0.72]],
    3: [[0.28, 0.28], [0.5, 0.5], [0.72, 0.72]],
    4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
    5: [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]],
    6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]],
  };
  const coords = map[Math.min(6, Math.max(1, pips))];
  ctx.fillStyle = goldAccent ? '#3B2504' : '#0B1736';
  for (const [nx, ny] of coords) {
    ctx.beginPath(); ctx.arc(nx * size, ny * size, 24, 0, Math.PI * 2); ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createTokenCapTexture(initials: string, colorHex: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.35, size * 0.3, 8, size / 2, size / 2, size * 0.55);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.28, colorHex);
  grad.addColorStop(1, '#09142B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#F3D88E';
  ctx.lineWidth = 8;
  ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - 6, 0, Math.PI * 2); ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 54px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initials.slice(0, 2).toUpperCase(), size / 2, size / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(253,224,130,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
