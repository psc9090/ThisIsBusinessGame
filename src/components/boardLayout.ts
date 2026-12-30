/**
 * Verified percentage-based coordinate map for the official uploaded
 * THIS IS BUSINESS board image (/assets/aistudio/image_578a634a.png, 4961 x 3508).
 *
 * Every boundary was measured directly from the image's gold/white divider lines.
 * All names, prices, and categories still come strictly from AUTHORITATIVE_BOARD_SPACES.
 */

export const BOARD_IMAGE_SRC = '/assets/aistudio/image_578a634a.png';
export const BOARD_IMAGE_WIDTH = 4961;
export const BOARD_IMAGE_HEIGHT = 3508;
export const BOARD_ASPECT_RATIO = `${BOARD_IMAGE_WIDTH} / ${BOARD_IMAGE_HEIGHT}`;

export type BoardSide = 'CORNER' | 'TOP' | 'RIGHT' | 'BOTTOM' | 'LEFT';

export interface SpaceRect {
  spaceNumber: number;
  side: BoardSide;
  /** Left edge in % of image width */
  left: number;
  /** Top edge in % of image height */
  top: number;
  /** Width in % of image width */
  width: number;
  /** Height in % of image height */
  height: number;
  /** Preferred token anchor X in % of image width (positioned clear of company names/prices) */
  tokenX: number;
  /** Preferred token anchor Y in % of image height (positioned clear of company names/prices) */
  tokenY: number;
  /** Axis to fan out multiple tokens when several players occupy the same space */
  stackAxis: 'horizontal' | 'vertical' | 'grid';
}

const OUTER = {
  left: 1.37,
  right: 98.95,
  top: 4.28,
  bottom: 95.04,
};

// Top row (Spaces 2..13, left → right): 13 measured vertical edges
const TOP_INNER_BOTTOM = 21.75;
const TOP_X_EDGES = [
  15.65, 21.29, 27.18, 32.90, 38.63, 44.52, 50.16, 55.89, 61.69, 67.58, 73.39, 79.19, 84.92,
];

// Right column (Spaces 15..24, top → bottom): 11 measured horizontal edges
const RIGHT_INNER_LEFT = 84.92;
const RIGHT_Y_EDGES = [
  21.66, 27.71, 33.64, 39.68, 45.50, 50.97, 56.67, 62.03, 67.27, 72.63, 77.65,
];

// Bottom row (Spaces 26..37, right → left): 13 measured vertical edges (stored left → right)
const BOT_INNER_TOP = 77.65;
const BOT_X_EDGES = [
  15.65, 21.29, 27.10, 32.82, 38.63, 44.52, 50.32, 56.05, 61.85, 67.66, 73.39, 79.19, 84.92,
];

// Left column (Spaces 39..48, bottom → top): 11 measured horizontal edges (stored top → bottom)
const LEFT_INNER_RIGHT = 15.65;
const LEFT_Y_EDGES = [
  21.66, 28.16, 34.32, 39.91, 45.50, 51.20, 56.67, 62.14, 67.27, 72.29, 77.65,
];

function buildBoardRects(): Record<number, SpaceRect> {
  const map: Record<number, SpaceRect> = {};

  // Space 1: START (Top-Left Corner)
  map[1] = {
    spaceNumber: 1,
    side: 'CORNER',
    left: OUTER.left,
    top: OUTER.top,
    width: LEFT_INNER_RIGHT - OUTER.left,
    height: TOP_INNER_BOTTOM - OUTER.top,
    tokenX: LEFT_INNER_RIGHT + 1.55,
    tokenY: TOP_INNER_BOTTOM + 1.85,
    stackAxis: 'grid',
  };

  // Spaces 2..13: USA row (Top, left → right)
  // Place tokens along the inner bottom rim facing the center globe so logos/prices stay visible
  for (let i = 0; i < 12; i++) {
    const spaceNumber = 2 + i;
    const x1 = TOP_X_EDGES[i];
    const x2 = TOP_X_EDGES[i + 1];
    map[spaceNumber] = {
      spaceNumber,
      side: 'TOP',
      left: x1,
      top: OUTER.top,
      width: x2 - x1,
      height: TOP_INNER_BOTTOM - OUTER.top,
      tokenX: (x1 + x2) / 2,
      tokenY: TOP_INNER_BOTTOM + 1.85,
      stackAxis: 'horizontal',
    };
  }

  // Space 14: BUSINESS EVENT (Top-Right Corner)
  map[14] = {
    spaceNumber: 14,
    side: 'CORNER',
    left: RIGHT_INNER_LEFT,
    top: OUTER.top,
    width: OUTER.right - RIGHT_INNER_LEFT,
    height: TOP_INNER_BOTTOM - OUTER.top,
    tokenX: RIGHT_INNER_LEFT - 1.55,
    tokenY: TOP_INNER_BOTTOM + 1.85,
    stackAxis: 'grid',
  };

  // Spaces 15..24: India + Tax + Stock Exchange (Right column, top → bottom)
  // Place tokens just inside the inner left edge facing the center globe
  for (let i = 0; i < 10; i++) {
    const spaceNumber = 15 + i;
    const y1 = RIGHT_Y_EDGES[i];
    const y2 = RIGHT_Y_EDGES[i + 1];
    map[spaceNumber] = {
      spaceNumber,
      side: 'RIGHT',
      left: RIGHT_INNER_LEFT,
      top: y1,
      width: OUTER.right - RIGHT_INNER_LEFT,
      height: y2 - y1,
      tokenX: RIGHT_INNER_LEFT - 1.55,
      tokenY: (y1 + y2) / 2,
      stackAxis: 'vertical',
    };
  }

  // Space 25: BUSINESS EVENT (Bottom-Right Corner)
  map[25] = {
    spaceNumber: 25,
    side: 'CORNER',
    left: RIGHT_INNER_LEFT,
    top: BOT_INNER_TOP,
    width: OUTER.right - RIGHT_INNER_LEFT,
    height: OUTER.bottom - BOT_INNER_TOP,
    tokenX: RIGHT_INNER_LEFT - 1.55,
    tokenY: BOT_INNER_TOP - 1.85,
    stackAxis: 'grid',
  };

  // Spaces 26..37: Europe & UK + Events (Bottom row, right → left)
  // Place tokens just inside the inner top rim facing the center globe
  for (let i = 0; i < 12; i++) {
    const spaceNumber = 26 + i;
    const rightEdgeIdx = 12 - i;
    const x1 = BOT_X_EDGES[rightEdgeIdx - 1];
    const x2 = BOT_X_EDGES[rightEdgeIdx];
    map[spaceNumber] = {
      spaceNumber,
      side: 'BOTTOM',
      left: x1,
      top: BOT_INNER_TOP,
      width: x2 - x1,
      height: OUTER.bottom - BOT_INNER_TOP,
      tokenX: (x1 + x2) / 2,
      tokenY: BOT_INNER_TOP - 1.85,
      stackAxis: 'horizontal',
    };
  }

  // Space 38: TAX (Bottom-Left Corner)
  map[38] = {
    spaceNumber: 38,
    side: 'CORNER',
    left: OUTER.left,
    top: BOT_INNER_TOP,
    width: LEFT_INNER_RIGHT - OUTER.left,
    height: OUTER.bottom - BOT_INNER_TOP,
    tokenX: LEFT_INNER_RIGHT + 1.55,
    tokenY: BOT_INNER_TOP - 1.85,
    stackAxis: 'grid',
  };

  // Spaces 39..48: Asia ex-India + Stock Exchanges (Left column, bottom → top)
  // Place tokens just inside the inner right edge facing the center globe
  for (let i = 0; i < 10; i++) {
    const spaceNumber = 39 + i;
    const botEdgeIdx = 10 - i;
    const y1 = LEFT_Y_EDGES[botEdgeIdx - 1];
    const y2 = LEFT_Y_EDGES[botEdgeIdx];
    map[spaceNumber] = {
      spaceNumber,
      side: 'LEFT',
      left: OUTER.left,
      top: y1,
      width: LEFT_INNER_RIGHT - OUTER.left,
      height: y2 - y1,
      tokenX: LEFT_INNER_RIGHT + 1.55,
      tokenY: (y1 + y2) / 2,
      stackAxis: 'vertical',
    };
  }

  return map;
}

export const BOARD_SPACE_RECTS: Record<number, SpaceRect> = buildBoardRects();

/**
 * Computes non-overlapping percentage offset for token index `idx` out of `total`
 * sharing the same board space so multiple players remain clearly distinguishable.
 */
export function getTokenSlotOffset(
  rect: SpaceRect,
  idx: number,
  total: number
): { dx: number; dy: number } {
  if (total <= 1) return { dx: 0, dy: 0 };

  if (rect.stackAxis === 'horizontal') {
    const spread = Math.min(3.8, total * 1.15);
    const step = total > 1 ? spread / (total - 1) : 0;
    const x = -spread / 2 + idx * step;
    const y = total > 3 ? (idx % 2 === 0 ? -0.95 : 0.95) : 0;
    return { dx: x, dy: y };
  }

  if (rect.stackAxis === 'vertical') {
    const spread = Math.min(3.6, total * 1.1);
    const step = total > 1 ? spread / (total - 1) : 0;
    const y = -spread / 2 + idx * step;
    const x = total > 3 ? (idx % 2 === 0 ? -0.9 : 0.9) : 0;
    return { dx: x, dy: y };
  }

  // Corner 2xN grid cluster
  const cols = Math.min(4, Math.ceil(Math.sqrt(total)));
  const col = idx % cols;
  const row = Math.floor(idx / cols);
  const dx = (col - (cols - 1) / 2) * 2.15;
  const dy = (row - 0.5) * 2.25;
  return { dx, dy };
}

/**
 * Generates exact clockwise sequence of spaces visited from `from` to `to` (1..48).
 */
export function getClockwisePath(from: number, to: number): number[] {
  const start = ((Math.trunc(from) - 1) % 48 + 48) % 48 + 1;
  const end = ((Math.trunc(to) - 1) % 48 + 48) % 48 + 1;
  if (start === end) return [];
  const path: number[] = [];
  let cur = start;
  let guard = 0;
  while (cur !== end && guard < 48) {
    cur = cur === 48 ? 1 : cur + 1;
    path.push(cur);
    guard += 1;
  }
  return path;
}
