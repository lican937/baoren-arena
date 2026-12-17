import Phaser from 'phaser';
import { AiDifficulty, ARENA, GameMode, GameStateSnapshot, MAP_LABELS, MapId } from './types';
import { BootScene } from './scenes/BootScene';
import { TitleScene } from './scenes/TitleScene';
import { GameScene } from './scenes/GameScene';

// Expose Phaser globally so preview 2D tooling can detect it even in standalone bundles
window.Phaser = Phaser;

const EMPTY_PLAYER = {
  id: 1 as const,
  x: 180,
  y: (ARENA.PLAY_TOP + ARENA.PLAY_BOTTOM) / 2,
  hp: ARENA.PLAYER_MAX_HP,
  maxHp: ARENA.PLAYER_MAX_HP,
  alive: true,
  carryingCore: false,
  facingAngle: 0,
  bombs: ARENA.START_BOMBS,
  blastLevel: 0,
  bladeBuffActive: false,
  score: 0,
  shieldActive: false,
  parryActive: false,
  dashReady: true,
};

const TITLE_STATE: GameStateSnapshot = {
  screen: 'title',
  mode: '2p',
  aiDifficulty: 'normal',
  mapId: 'neon_maze',
  mapName: MAP_LABELS.neon_maze,
  score: 0,
  p1Score: 0,
  p2Score: 0,
  p3Score: 0,
  targetScore: ARENA.TARGET_SCORE,
  lives: 4,
  roundTime: 0,
  winner: 0,
  player: EMPTY_PLAYER,
  players: [EMPTY_PLAYER, { ...EMPTY_PLAYER, id: 2 as const, x: ARENA.WIDTH - 180, facingAngle: Math.PI }],
  activeCore: { x: ARENA.WIDTH / 2, y: (ARENA.PLAY_TOP + ARENA.PLAY_BOTTOM) / 2, carrier: 0 },
  activeBombs: 0,
  activeHazards: 0,
  activePickups: 0,
  destructibleCrates: 0,
};

export function registerTitleGameHandle(
  _scene: TitleScene,
  startFn: (mode?: GameMode, difficulty?: AiDifficulty, mapId?: MapId) => void,
): void {
  window.game = {
    get state(): GameStateSnapshot {
      return { ...TITLE_STATE };
    },
    sim(_seconds: number): void {
      // Title screen animation advances with normal rAF
    },
    pause(): void {},
    resume(): void {},
    startMatch(mode?: GameMode, difficulty?: AiDifficulty, mapId?: MapId): void {
      startFn(mode ?? '2p', difficulty, mapId);
    },
    setTargetScore(_n: number): void {},
  };
}

export function registerActiveGameHandle(scene: GameScene): void {
  window.game = {
    get state(): GameStateSnapshot {
      return scene.getStateSnapshot();
    },
    sim(seconds: number): void {
      const steps = Math.max(1, Math.round(seconds * 60));
      const dt = seconds / steps;
      for (let i = 0; i < steps; i++) {
        scene.stepSimulation(dt);
      }
    },
    pause(): void {
      scene.setPaused(true);
    },
    resume(): void {
      scene.setPaused(false);
    },
    startMatch(mode?: GameMode, difficulty?: AiDifficulty, mapId?: MapId): void {
      scene.scene.restart({ mode: mode ?? '2p', aiDifficulty: difficulty, mapId });
    },
    setTargetScore(n: number): void {
      scene.setTargetScore(n);
    },
  };
}

function enableTileSpriteHardwareRepeat(game: Phaser.Game): void {
  const nodes = (game.renderer as unknown as { renderNodes?: { getNode?: (name: string) => any } })?.renderNodes;
  const submitter = nodes?.getNode?.('SubmitterTileSprite');
  const texturer = nodes?.getNode?.('TexturerTileSprite');
  if (!submitter || !texturer || texturer._hwRepeatPatched) return;
  texturer._hwRepeatPatched = true;
  const origRun = texturer.run;
  texturer.run = function (this: any, ctx: any, go: any, el: any) {
    origRun.call(this, ctx, go, el);
    const f = this.frame;
    const glTex = f?.source?.glTexture;
    const hwRepeat =
      !go.isCropped &&
      glTex?.wrapS === Phaser.Textures.WrapMode.REPEAT &&
      glTex?.wrapT === Phaser.Textures.WrapMode.REPEAT &&
      f.u0 === 0 &&
      f.v0 === 1 &&
      f.u1 === 1 &&
      f.v1 === 0;
    submitter._renderOptions.wrapFrame = !hwRepeat;
    if (hwRepeat) {
      const q = this.uvMatrix.quad;
      q[1] = 1 - q[1];
      q[3] = 1 - q[3];
      q[5] = 1 - q[5];
      q[7] = 1 - q[7];
    }
  };
}

async function boot(): Promise<void> {
  try {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 800))]);
  } catch {
    // Proceed even if fonts API is unavailable
  }

  const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO,
    parent: 'game-container',
    width: ARENA.WIDTH,
    height: ARENA.HEIGHT,
    backgroundColor: '#0c1020',
    pixelArt: false,
    antialias: true,
    render: {
      mipmapFilter: 'LINEAR_MIPMAP_LINEAR',
    },
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: ARENA.WIDTH,
      height: ARENA.HEIGHT,
    },
    scene: [BootScene, TitleScene, GameScene],
    callbacks: {
      postBoot: (game) => {
        enableTileSpriteHardwareRepeat(game);
        const canvas = game.canvas;
        if (canvas) {
          canvas.addEventListener('webglcontextlost', (ev) => {
            ev.preventDefault();
          });
        }
      },
    },
  };

  new Phaser.Game(config);
}

void boot();
