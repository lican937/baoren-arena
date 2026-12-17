export type GameScreen = 'title' | 'playing' | 'gameover';
export type GameMode = '2p' | '1p' | '3p_ai';
export type AiDifficulty = 'easy' | 'normal' | 'hard';
export type TeamId = 1 | 2 | 3;
export type MapId = 'random' | 'neon_maze' | 'reactor_core' | 'twin_fortress' | 'void_nexus';
export type ConcreteMapId = Exclude<MapId, 'random'>;
export type SupplyType = 'bomb' | 'blast' | 'speed' | 'shield' | 'blade';

export interface PlayerSnapshot {
  id: TeamId;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  carryingCore: boolean;
  facingAngle: number;
  bombs: number;
  blastLevel: number;
  bladeBuffActive: boolean;
  score: number;
  shieldActive: boolean;
  parryActive: boolean;
  dashReady: boolean;
}

export interface GameStateSnapshot {
  screen: GameScreen;
  mode: GameMode;
  aiDifficulty: AiDifficulty;
  mapId: ConcreteMapId;
  mapName: string;
  score: number;
  p1Score: number;
  p2Score: number;
  p3Score: number;
  targetScore: number;
  lives: number;
  roundTime: number;
  winner: TeamId | 0;
  player: PlayerSnapshot;
  players: PlayerSnapshot[];
  activeCore: { x: number; y: number; carrier: TeamId | 0; pickupCooldown?: number } | null;
  activeBombs: number;
  activeHazards: number;
  activePickups: number;
  destructibleCrates: number;
}

export interface GameHandle {
  state: GameStateSnapshot;
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  startMatch(mode?: GameMode, difficulty?: AiDifficulty, mapId?: MapId): void;
  setTargetScore(n: number): void;
}

declare global {
  interface Window {
    game?: GameHandle;
    Phaser?: unknown;
    pillowfort?: {
      storage?: {
        get<T = unknown>(key: string, defaultValue?: T): Promise<T | null>;
        set<T>(key: string, value: T): Promise<T>;
        delete(key: string): Promise<void>;
        clear(): Promise<void>;
        keys(): Promise<string[]>;
        onAutoSave(
          callback: (reason: string) => unknown,
          options?: { intervalMs?: number; key?: string },
        ): () => void;
      };
      gamepad?: {
        setControls(controls: {
          dpad?: true | 'arrows' | 'wasd';
          a?: true | string | { label: string; key: string };
          b?: true | string | { label: string; key: string };
          y?: true | string | { label: string; key: string };
          x?: true | string | { label: string; key: string };
        } | null): void;
      };
    };
  }
}

export const FONT_FAMILY = "'Chakra Petch', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif";

export const ARENA = {
  WIDTH: 1280,
  HEIGHT: 720,
  // 19x11 Grid-Based 2.5D Tactical Arena
  GRID_COLS: 19,
  GRID_ROWS: 11,
  TILE_W: 62,
  TILE_H: 52,
  PLAY_LEFT: 51,
  PLAY_RIGHT: 1229, // 51 + 19 * 62 = 1229
  PLAY_TOP: 98,
  PLAY_BOTTOM: 670, // 98 + 11 * 52 = 670
  WALL_THICKNESS: 46,
  // 2.5D vertical foreshortening ratio for ground ellipses/shadows/rings
  PERSP_Y: 0.64,
  BASE_WIDTH: 112,
  BASE_HEIGHT: 236,
  TARGET_SCORE: 3,
  // Bomb economy: start with 1, pick up more from map & crates!
  START_BOMBS: 1,
  MAX_BOMBS: 6,
  EMERGENCY_BOMB_REGEN_SEC: 8.5,
  // Bomb minimum throw distance (bombs can ONLY be thrown to distant zones, arcing over pillars!)
  BOMB_MIN_DIST: 180,
  BOMB_THROW_DIST: 248,
  BOMB_FLIGHT_TIME: 0.52,
  BOMB_FUSE_TIME: 0.34,
  BOMB_BLAST_RADIUS: 96,
  BOMB_BLAST_BONUS_PER_LV: 24,
  BOMB_MAX_BLAST_LV: 3,
  BOMB_KNOCKBACK: 680,
  BOMB_DAMAGE: 40,
  // Knife close-range combat (scaled for nimble characters)
  KNIFE_RANGE: 64,
  KNIFE_ARC_DEG: 84,
  KNIFE_DAMAGE: 30,
  KNIFE_KNOCKBACK: 310,
  KNIFE_COOLDOWN: 0.3,
  // Blade fury power-up bonuses
  BLADE_BUFF_DURATION: 8.5,
  BLADE_RANGE_MULT: 1.38,
  BLADE_ARC_BONUS_DEG: 28,
  BLADE_DAMAGE_BONUS: 12,
  BLADE_COOLDOWN_MULT: 0.68,
  // Parry
  PARRY_DURATION: 0.28,
  PARRY_COOLDOWN: 0.82,
  PARRY_STUN_DURATION: 0.85,
  PARRY_KNOCKBACK: 470,
  // Player movement & abilities (smaller, nimble characters)
  PLAYER_RADIUS: 15,
  PLAYER_SCALE: 0.125,
  PLAYER_SPEED: 235,
  CARRY_SPEED_MULT: 0.87,
  SPEED_BUFF_MULT: 1.35,
  SPEED_BUFF_DURATION: 7.5,
  PLAYER_MAX_HP: 100,
  DASH_COOLDOWN: 2.1,
  RESPAWN_DELAY: 0.65,
} as const;

export const MAP_LABELS: Record<MapId, string> = {
  random: '随机地图',
  neon_maze: '霓虹迷宫',
  reactor_core: '熔岩反应堆',
  twin_fortress: '冰霜要塞',
  void_nexus: '虚空枢纽',
};

export const AI_PRESETS: Record<
  AiDifficulty,
  {
    label: string;
    speedMult: number;
    carrySpeedMult: number;
    decisionInterval: number;
    startGraceSec: number;
    hesitationChance: number;
    hesitationDuration: number;
    knifeDelay: number;
    knifeCooldownBonus: number;
    parryChance: number;
    bombInterval: number;
    bombAimJitter: number;
    dashChance: number;
    dashCheckInterval: number;
  }
> = {
  easy: {
    label: '简单',
    speedMult: 0.74,
    carrySpeedMult: 0.7,
    decisionInterval: 0.45,
    startGraceSec: 1.2,
    hesitationChance: 0.26,
    hesitationDuration: 0.48,
    knifeDelay: 0.38,
    knifeCooldownBonus: 0.55,
    parryChance: 0.08,
    bombInterval: 3.4,
    bombAimJitter: 0.32,
    dashChance: 0.24,
    dashCheckInterval: 4.2,
  },
  normal: {
    label: '普通',
    speedMult: 0.86,
    carrySpeedMult: 0.8,
    decisionInterval: 0.26,
    startGraceSec: 0.75,
    hesitationChance: 0.14,
    hesitationDuration: 0.28,
    knifeDelay: 0.22,
    knifeCooldownBonus: 0.32,
    parryChance: 0.18,
    bombInterval: 2.2,
    bombAimJitter: 0.18,
    dashChance: 0.45,
    dashCheckInterval: 3.0,
  },
  hard: {
    label: '困难',
    speedMult: 0.96,
    carrySpeedMult: 0.9,
    decisionInterval: 0.14,
    startGraceSec: 0.3,
    hesitationChance: 0.04,
    hesitationDuration: 0.12,
    knifeDelay: 0.11,
    knifeCooldownBonus: 0.1,
    parryChance: 0.36,
    bombInterval: 1.5,
    bombAimJitter: 0.08,
    dashChance: 0.72,
    dashCheckInterval: 2.0,
  },
};
