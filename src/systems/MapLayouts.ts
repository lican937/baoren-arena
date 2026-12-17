import { ARENA, ConcreteMapId, MapId } from '../types';

/**
 * Tile Legend for 19x11 symmetrical arena grids:
 * '.' = open floor
 * '#' = indestructible cyber pillar (blocks movement; bombs can arc OVER!)
 * 'C' = destructible cover crate (breaks from bombs/knives -> drops bomb or power-up!)
 * 'B' = explosive oil barrel (chain-detonates when hit!)
 * 'P' = bounce pad (launches player toward arena center)
 * 'S' = retractable spike trap
 * '1' = portal pad pair A (teleports to other '1')
 * '2' = portal pad pair B (teleports to other '2')
 * '>' = boost pad pushing right
 * '<' = boost pad pushing left
 * 'M' = initial guaranteed +1 bomb pickup
 *
 * Bases occupy cols 0..1 (Red, rows 3..7) and cols 17..18 (Blue, rows 3..7).
 * Center Energy Core spawns at (col=9, row=5).
 * Spawn cells: P1 at (col=2, row=5), P2 at (col=16, row=5).
 */
export interface MapLayoutDef {
  id: ConcreteMapId;
  name: string;
  subtitle: string;
  abyssColor: number;
  wallColor: number;
  accentColor: number;
  gridLineColor: number;
  floorTint: number;
  signatureEvent: 'classic' | 'meteor_storm' | 'crossfire_laser' | 'portal_surge';
  rows: string[];
}

export const MAP_LAYOUTS: Record<ConcreteMapId, MapLayoutDef> = {
  neon_maze: {
    id: 'neon_maze',
    name: '霓虹迷宫',
    subtitle: '经典网格路障 · 弹射角阵 · 炸箱夺弹',
    abyssColor: 0x090d1a,
    wallColor: 0x161f36,
    accentColor: 0x38d9ff,
    gridLineColor: 0x7aa2e8,
    floorTint: 0xffffff,
    signatureEvent: 'classic',
    rows: [
      '..1..C.M...M.C..2..',
      '.P.#.C.#.S.#.C.#.P.',
      '..M.C..C.C.C..C.M..',
      '...#.C.#.B.#.C.#...',
      '.....C.......C.....',
      '.....#...O...#.....',
      '.....C.......C.....',
      '...#.C.#.B.#.C.#...',
      '..M.C..C.C.C..C.M..',
      '.P.#.C.#.S.#.C.#.P.',
      '..2..C.M...M.C..1..',
    ],
  },
  reactor_core: {
    id: 'reactor_core',
    name: '熔岩反应堆',
    subtitle: '极速滑道 · 陨石轰炸 · 油桶连爆',
    abyssColor: 0x1a0b08,
    wallColor: 0x2b1610,
    accentColor: 0xff822e,
    gridLineColor: 0xff9a52,
    floorTint: 0xffcfb3,
    signatureEvent: 'meteor_storm',
    rows: [
      '..1.>>>.M.M.<<<.2..',
      '...C...#.S.#...C...',
      '.P.C.B.C...C.B.C.P.',
      '..M..#.#.C.#.#..M..',
      '....C..C...C..C....',
      '....C....O....C....',
      '....C..C...C..C....',
      '..M..#.#.C.#.#..M..',
      '.P.C.B.C...C.B.C.P.',
      '...C...#.S.#...C...',
      '..2.>>>.M.M.<<<.1..',
    ],
  },
  twin_fortress: {
    id: 'twin_fortress',
    name: '冰霜要塞',
    subtitle: '三桥要塞 · 交叉激光 · 严密地刺',
    abyssColor: 0x071222,
    wallColor: 0x132842,
    accentColor: 0x6ef7ff,
    gridLineColor: 0x85e8ff,
    floorTint: 0xbceeff,
    signatureEvent: 'crossfire_laser',
    rows: [
      '..1..#.M...M.#..2..',
      '...C.C.C.S.C.C.C...',
      '.P.M.#.B...B.#.M.P.',
      '...C.#...C...#.C...',
      '.....C..#.#..C.....',
      '.....B...O...B.....',
      '.....C..#.#..C.....',
      '...C.#...C...#.C...',
      '.P.M.#.B...B.#.M.P.',
      '...C.C.C.S.C.C.C...',
      '..2..#.M...M.#..1..',
    ],
  },
  void_nexus: {
    id: 'void_nexus',
    name: '虚空枢纽',
    subtitle: '四向传送网 · 加速走廊 · 密集补给雨',
    abyssColor: 0x130820,
    wallColor: 0x24123b,
    accentColor: 0xe066ff,
    gridLineColor: 0xd08cff,
    floorTint: 0xe2c7ff,
    signatureEvent: 'portal_surge',
    rows: [
      '.M.C.1..>>>..2.C.M.',
      '...C.#...C...#.C...',
      '..M.#...C.C...#.M..',
      '...C..B..S..B..C...',
      '.......#...#.......',
      '...P.....O.....P...',
      '.......#...#.......',
      '...C..B..S..B..C...',
      '..M.#...C.C...#.M..',
      '...C.#...C...#.C...',
      '.M.C.2..<<<..1.C.M.',
    ],
  },
};

export const CONCRETE_MAP_IDS: ConcreteMapId[] = [
  'neon_maze',
  'reactor_core',
  'twin_fortress',
  'void_nexus',
];

export function resolveMapId(requested?: MapId, previous?: ConcreteMapId): ConcreteMapId {
  if (requested && requested !== 'random' && requested in MAP_LAYOUTS) {
    return requested;
  }
  const pool = previous ? CONCRETE_MAP_IDS.filter((id) => id !== previous) : CONCRETE_MAP_IDS;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function gridToWorld(col: number, row: number): { x: number; y: number } {
  return {
    x: ARENA.PLAY_LEFT + (col + 0.5) * ARENA.TILE_W,
    y: ARENA.PLAY_TOP + (row + 0.5) * ARENA.TILE_H,
  };
}

export function worldToGrid(x: number, y: number): { col: number; row: number } {
  const col = Math.max(0, Math.min(ARENA.GRID_COLS - 1, Math.floor((x - ARENA.PLAY_LEFT) / ARENA.TILE_W)));
  const row = Math.max(0, Math.min(ARENA.GRID_ROWS - 1, Math.floor((y - ARENA.PLAY_TOP) / ARENA.TILE_H)));
  return { col, row };
}
