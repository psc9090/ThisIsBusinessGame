/**
 * Exact 3D world-space geometry and clockwise path math for the 48-space
 * THIS IS BUSINESS board. Single source of truth for tile placement,
 * token slots, camera focus targets, and clockwise hop interpolation.
 *
 * Layout (clockwise from top-left corner):
 *   Top row    (1..14)  : 14 tiles along -Z (left -> right)
 *   Right col  (15..24) : 10 tiles along +X (top -> bottom)
 *   Bottom row (25..38) : 14 tiles along +Z (right -> left)
 *   Left col   (39..48) : 10 tiles along -X (bottom -> top)
 *
 * Total = 14 + 10 + 14 + 10 = 48 spaces.
 */

export type BoardEdge = 'TOP' | 'RIGHT' | 'BOTTOM' | 'LEFT' | 'CORNER';

export interface SpaceTransform3D {
  spaceNumber: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  isCorner: boolean;
  edge: BoardEdge;
  /** Facing vector pointing toward the board center (useful for camera offsets / upgrade towers). */
  inwardX: number;
  inwardZ: number;
}

const SIDE_SIZE = 1.9;
const CORNER_SIZE = 2.34;
const TILE_GAP = 0.12;

const SIDE_STEP = SIDE_SIZE + TILE_GAP; // 2.02
const CORNER_TO_SIDE = CORNER_SIZE / 2 + TILE_GAP + SIDE_SIZE / 2; // 2.24

// 11 gaps between 12 inner side tiles on top/bottom rows
const HALF_SPAN_X = CORNER_TO_SIDE + (11 * SIDE_STEP) / 2; // 13.35
// 9 gaps between 10 inner side tiles on left/right cols
const HALF_SPAN_Z = CORNER_TO_SIDE + (9 * SIDE_STEP) / 2; // 11.33

export const BOARD_DIMENSIONS = {
  sideSize: SIDE_SIZE,
  cornerSize: CORNER_SIZE,
  tileGap: TILE_GAP,
  tileHeight: 0.34,
  plinthTopY: 0.0,
  tileTopY: 0.34,
  outerHalfX: HALF_SPAN_X + CORNER_SIZE / 2 + 0.85,
  outerHalfZ: HALF_SPAN_Z + CORNER_SIZE / 2 + 0.85,
  innerHalfX: HALF_SPAN_X - CORNER_SIZE / 2 - 0.24,
  innerHalfZ: HALF_SPAN_Z - CORNER_SIZE / 2 - 0.24,
  halfSpanX: HALF_SPAN_X,
  halfSpanZ: HALF_SPAN_Z,
} as const;

function buildAllSpaceTransforms(): Record<number, SpaceTransform3D> {
  const map: Record<number, SpaceTransform3D> = {};

  // 1: Top-left START corner
  map[1] = {
    spaceNumber: 1,
    x: -HALF_SPAN_X,
    z: -HALF_SPAN_Z,
    width: CORNER_SIZE,
    depth: CORNER_SIZE,
    isCorner: true,
    edge: 'CORNER',
    inwardX: 0.707,
    inwardZ: 0.707,
  };

  // 2..13: Top row left -> right (12 USA company tiles)
  for (let i = 0; i < 12; i++) {
    const spaceNumber = 2 + i;
    map[spaceNumber] = {
      spaceNumber,
      x: -HALF_SPAN_X + CORNER_TO_SIDE + i * SIDE_STEP,
      z: -HALF_SPAN_Z,
      width: SIDE_SIZE,
      depth: CORNER_SIZE,
      isCorner: false,
      edge: 'TOP',
      inwardX: 0,
      inwardZ: 1,
    };
  }

  // 14: Top-right BUSINESS_EVENT corner
  map[14] = {
    spaceNumber: 14,
    x: HALF_SPAN_X,
    z: -HALF_SPAN_Z,
    width: CORNER_SIZE,
    depth: CORNER_SIZE,
    isCorner: true,
    edge: 'CORNER',
    inwardX: -0.707,
    inwardZ: 0.707,
  };

  // 15..24: Right col top -> bottom (7 India + 2 Tax + 1 Stock)
  for (let i = 0; i < 10; i++) {
    const spaceNumber = 15 + i;
    map[spaceNumber] = {
      spaceNumber,
      x: HALF_SPAN_X,
      z: -HALF_SPAN_Z + CORNER_TO_SIDE + i * SIDE_STEP,
      width: CORNER_SIZE,
      depth: SIDE_SIZE,
      isCorner: false,
      edge: 'RIGHT',
      inwardX: -1,
      inwardZ: 0,
    };
  }

  // 25: Bottom-right BUSINESS_EVENT corner
  map[25] = {
    spaceNumber: 25,
    x: HALF_SPAN_X,
    z: HALF_SPAN_Z,
    width: CORNER_SIZE,
    depth: CORNER_SIZE,
    isCorner: true,
    edge: 'CORNER',
    inwardX: -0.707,
    inwardZ: -0.707,
  };

  // 26..37: Bottom row right -> left (10 Europe & UK + 2 Business Events)
  for (let i = 0; i < 12; i++) {
    const spaceNumber = 26 + i;
    map[spaceNumber] = {
      spaceNumber,
      x: HALF_SPAN_X - CORNER_TO_SIDE - i * SIDE_STEP,
      z: HALF_SPAN_Z,
      width: SIDE_SIZE,
      depth: CORNER_SIZE,
      isCorner: false,
      edge: 'BOTTOM',
      inwardX: 0,
      inwardZ: -1,
    };
  }

  // 38: Bottom-left TAX corner
  map[38] = {
    spaceNumber: 38,
    x: -HALF_SPAN_X,
    z: HALF_SPAN_Z,
    width: CORNER_SIZE,
    depth: CORNER_SIZE,
    isCorner: true,
    edge: 'CORNER',
    inwardX: 0.707,
    inwardZ: -0.707,
  };

  // 39..48: Left col bottom -> top (8 Asia ex-India + 2 Stock)
  for (let i = 0; i < 10; i++) {
    const spaceNumber = 39 + i;
    map[spaceNumber] = {
      spaceNumber,
      x: -HALF_SPAN_X,
      z: HALF_SPAN_Z - CORNER_TO_SIDE - i * SIDE_STEP,
      width: CORNER_SIZE,
      depth: SIDE_SIZE,
      isCorner: false,
      edge: 'LEFT',
      inwardX: 1,
      inwardZ: 0,
    };
  }

  return map;
}

export const BOARD_TRANSFORMS_3D: Record<number, SpaceTransform3D> = buildAllSpaceTransforms();

export function getSpaceTransform3D(spaceNumber: number): SpaceTransform3D {
  const clamped = ((Math.trunc(spaceNumber) - 1) % 48 + 48) % 48 + 1;
  return BOARD_TRANSFORMS_3D[clamped] ?? BOARD_TRANSFORMS_3D[1];
}

/**
 * Compute clockwise list of spaces visited after `fromSpace` up to and including `toSpace`.
 * Respects wrap-around from space 48 -> space 1.
 */
export function getClockwisePath(fromSpace: number, toSpace: number): number[] {
  const start = ((Math.trunc(fromSpace) - 1) % 48 + 48) % 48 + 1;
  const end = ((Math.trunc(toSpace) - 1) % 48 + 48) % 48 + 1;
  if (start === end) return [];
  const steps = ((end - start) % 48 + 48) % 48;
  const path: number[] = [];
  for (let i = 1; i <= steps; i++) {
    path.push(((start - 1 + i) % 48) + 1);
  }
  return path;
}

/**
 * Fan multiple player tokens cleanly across a tile surface so none overlap or hide titles.
 */
export function getTokenOffset3D(slotIndex: number, totalOnSpace: number): { dx: number; dz: number } {
  if (totalOnSpace <= 1) return { dx: 0, dz: 0 };
  if (totalOnSpace === 2) {
    return { dx: slotIndex === 0 ? -0.44 : 0.44, dz: slotIndex === 0 ? 0.16 : -0.16 };
  }
  const radius = totalOnSpace <= 4 ? 0.52 : 0.62;
  const angle = (slotIndex / totalOnSpace) * Math.PI * 2 - Math.PI / 4;
  return { dx: Math.cos(angle) * radius, dz: Math.sin(angle) * radius };
}

/**
 * Compute an angled hero camera focus target looking cleanly at a specific board space
 * from slightly outside/above so tile labels and token remain clearly framed.
 */
export function getCameraFocusForSpace(spaceNumber: number): {
  pos: [number, number, number];
  target: [number, number, number];
} {
  const t = getSpaceTransform3D(spaceNumber);
  // Frame from slightly above and south/outward so the raised logo medallion, name, flag, and price stay crisp & centered
  const len = Math.hypot(t.x, t.z) || 1;
  const outX = t.x / len;
  const outZ = t.z / len;
  const dist = 4.6;
  const height = 7.4;
  return {
    pos: [t.x + outX * dist * 0.65, height, t.z + Math.max(2.6, outZ * dist)],
    target: [t.x, BOARD_DIMENSIONS.tileTopY + 0.28, t.z - 0.05],
  };
}

export const DEFAULT_CAMERA_POSE = {
  pos: [0, 22.5, 29.5] as [number, number, number],
  target: [0, 0.3, 0.6] as [number, number, number],
};
