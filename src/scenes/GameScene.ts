import Phaser from 'phaser';
import {
  AI_PRESETS,
  AiDifficulty,
  ARENA,
  ConcreteMapId,
  FONT_FAMILY,
  GameMode,
  GameScreen,
  GameStateSnapshot,
  MapId,
  TeamId,
} from '../types';
import { AudioManager } from '../audio';
import { Player, PlayerInput } from '../entities/Player';
import { ArenaSystem } from '../systems/ArenaSystem';
import { gridToWorld, resolveMapId } from '../systems/MapLayouts';
import { consumeTouchInput, isCoarsePointer, loadStats, saveStats, SavedStats, setTouchGamepad } from '../platform';
import { registerActiveGameHandle } from '../main';

interface GameSceneData {
  mode?: GameMode;
  aiDifficulty?: AiDifficulty;
  mapId?: MapId;
  lastConcreteMap?: ConcreteMapId;
  muted?: boolean;
}

interface AiBrainState {
  graceTimer: number;
  decisionTimer: number;
  hesitateTimer: number;
  knifeReactionTimer: number;
  knifeExtraCooldown: number;
  bombTimer: number;
  dashCheckTimer: number;
  parryCheckedForSlash: boolean;
  wasCarrying: boolean;
  moveX: number;
  moveY: number;
  blockedByCrate: boolean;
}

export class GameScene extends Phaser.Scene {
  private mode: GameMode = '2p';
  private aiDifficulty: AiDifficulty = 'normal';
  private requestedMapId: MapId = 'random';
  private activeMapId: ConcreteMapId = 'neon_maze';
  private screenState: GameScreen = 'playing';
  private targetScore: number = ARENA.TARGET_SCORE;
  private winner: TeamId | 0 = 0;
  private paused = false;
  private hitStopMs = 0;
  private elapsedSec = 0;
  private roundTime = 0;
  private stats: SavedStats = { p1Wins: 0, p2Wins: 0, p3Wins: 0, matchesPlayed: 0, muted: false };

  private audio!: AudioManager;
  private arena!: ArenaSystem;
  private p1!: Player;
  private p2!: Player;
  private p3: Player | null = null;
  private players: Player[] = [];

  // Keyboard bindings
  private keys!: {
    w: Phaser.Input.Keyboard.Key;
    a: Phaser.Input.Keyboard.Key;
    s: Phaser.Input.Keyboard.Key;
    d: Phaser.Input.Keyboard.Key;
    f: Phaser.Input.Keyboard.Key;
    g: Phaser.Input.Keyboard.Key;
    h: Phaser.Input.Keyboard.Key;
    space: Phaser.Input.Keyboard.Key;
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
    j: Phaser.Input.Keyboard.Key;
    k: Phaser.Input.Keyboard.Key;
    l: Phaser.Input.Keyboard.Key;
    enter: Phaser.Input.Keyboard.Key;
    shift: Phaser.Input.Keyboard.Key;
    num1: Phaser.Input.Keyboard.Key;
    num2: Phaser.Input.Keyboard.Key;
    num3: Phaser.Input.Keyboard.Key;
    num0: Phaser.Input.Keyboard.Key;
    m: Phaser.Input.Keyboard.Key;
    esc: Phaser.Input.Keyboard.Key;
  };

  // Previous hardware gamepad button states for edge detection
  private prevPadButtons: [boolean[], boolean[]] = [[], []];

  // HUD display objects
  private hudP1Score!: Phaser.GameObjects.Text;
  private hudP2Score!: Phaser.GameObjects.Text;
  private hudP3Score: Phaser.GameObjects.Text | null = null;
  private hudTimer!: Phaser.GameObjects.Text;
  private hudMapLabel!: Phaser.GameObjects.Text;
  private hudP1Info!: Phaser.GameObjects.Text;
  private hudP2Info!: Phaser.GameObjects.Text;
  private hudP3Info: Phaser.GameObjects.Text | null = null;
  private hudP1HpFill!: Phaser.GameObjects.Rectangle;
  private hudP2HpFill!: Phaser.GameObjects.Rectangle;
  private hudP3HpFill: Phaser.GameObjects.Rectangle | null = null;
  private hudHpBarWidth = 150;
  private muteBtnText!: Phaser.GameObjects.Text;
  private eventBannerBg!: Phaser.GameObjects.Rectangle;
  private eventBannerText!: Phaser.GameObjects.Text;
  private bannerHideTimer = 0;
  private gameOverContainer: Phaser.GameObjects.Container | null = null;

  // Per-AI brain state map (supports 1 AI in '1p' mode and 2 independent AIs in '3p_ai' mode)
  private aiBrains: Map<TeamId, AiBrainState> = new Map();

  constructor() {
    super('GameScene');
  }

  private createAiBrain(): AiBrainState {
    const preset = AI_PRESETS[this.aiDifficulty];
    return {
      graceTimer: preset.startGraceSec,
      decisionTimer: 0,
      hesitateTimer: 0,
      knifeReactionTimer: 0,
      knifeExtraCooldown: 0,
      bombTimer: preset.bombInterval * 0.85,
      dashCheckTimer: preset.dashCheckInterval * 0.7,
      parryCheckedForSlash: false,
      wasCarrying: false,
      moveX: 0,
      moveY: 0,
      blockedByCrate: false,
    };
  }

  public init(data?: GameSceneData): void {
    this.mode = data?.mode ?? (isCoarsePointer() ? '1p' : '2p');
    this.aiDifficulty = data?.aiDifficulty ?? 'normal';
    this.requestedMapId = data?.mapId ?? 'random';
    this.activeMapId = resolveMapId(this.requestedMapId, data?.lastConcreteMap);
    this.screenState = 'playing';
    this.targetScore = ARENA.TARGET_SCORE;
    this.winner = 0;
    this.paused = false;
    this.hitStopMs = 0;
    this.elapsedSec = 0;
    this.roundTime = 0;
    this.bannerHideTimer = 0;
    this.gameOverContainer = null;
    this.prevPadButtons = [[], []];
    this.stats.muted = data?.muted ?? false;
    this.p3 = null;
    this.hudP3Score = null;
    this.hudP3Info = null;
    this.hudP3HpFill = null;
    this.aiBrains = new Map();
    if (this.mode === '1p' || this.mode === '3p_ai') {
      this.aiBrains.set(2, this.createAiBrain());
    }
    if (this.mode === '3p_ai') {
      this.aiBrains.set(3, this.createAiBrain());
    }
  }

  public create(): void {
    this.audio = new AudioManager(this, this.stats.muted);
    this.audio.unlockAndStartBgm();

    this.input.once('pointerdown', () => this.audio.unlockAndStartBgm());
    this.input.keyboard?.once('keydown', () => this.audio.unlockAndStartBgm());

    setTouchGamepad(true);

    const isThreeFaction = this.mode === '3p_ai';

    // Build 19x11 Grid-Based 2.5D Tactical Arena
    this.arena = new ArenaSystem(this, this.audio, {
      onScore: (team) => this.handleTeamScore(team),
      onEventBanner: (text, color) => this.showBanner(text, color),
      onFloatingText: (x, y, text, color) => this.spawnFloatingText(x, y, text, color),
      onHitStop: (ms) => {
        this.hitStopMs = Math.max(this.hitStopMs, ms);
      },
      onScreenShake: (intensity, duration) => {
        this.cameras.main.shake(duration, intensity);
      },
      onPlayerKo: (player) => {
        this.spawnKoBurst(player.x, player.y - 20, player.teamColor);
      },
    });
    this.arena.buildArena(this.activeMapId, isThreeFaction);

    // Spawn Players cleanly on open grid cells near their bases
    const p1Pos = gridToWorld(2, 5);
    const p2Pos = gridToWorld(16, 5);
    this.p1 = new Player(this, 1, p1Pos.x, p1Pos.y, 'P1');
    this.p2 = new Player(
      this,
      2,
      p2Pos.x,
      p2Pos.y,
      this.mode === '3p_ai' ? 'AI1' : this.mode === '1p' ? 'AI' : 'P2',
    );
    if (this.mode === '1p' || this.mode === '3p_ai') {
      const preset = AI_PRESETS[this.aiDifficulty];
      this.p2.speedMultiplier = preset.speedMult;
      this.p2.carrySpeedMultiplier = preset.carrySpeedMult;
    }

    if (isThreeFaction) {
      const p3Pos = gridToWorld(9, 9);
      this.p3 = new Player(this, 3, p3Pos.x, p3Pos.y, 'AI2');
      const preset = AI_PRESETS[this.aiDifficulty];
      this.p3.speedMultiplier = preset.speedMult;
      this.p3.carrySpeedMultiplier = preset.carrySpeedMult;
      this.players = [this.p1, this.p2, this.p3];
    } else {
      this.players = [this.p1, this.p2];
    }

    // Setup Keyboard
    const kb = this.input.keyboard!;
    this.keys = {
      w: kb.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      a: kb.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      s: kb.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      d: kb.addKey(Phaser.Input.Keyboard.KeyCodes.D),
      f: kb.addKey(Phaser.Input.Keyboard.KeyCodes.F),
      g: kb.addKey(Phaser.Input.Keyboard.KeyCodes.G),
      h: kb.addKey(Phaser.Input.Keyboard.KeyCodes.H),
      space: kb.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE),
      up: kb.addKey(Phaser.Input.Keyboard.KeyCodes.UP),
      down: kb.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN),
      left: kb.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT),
      right: kb.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT),
      j: kb.addKey(Phaser.Input.Keyboard.KeyCodes.J),
      k: kb.addKey(Phaser.Input.Keyboard.KeyCodes.K),
      l: kb.addKey(Phaser.Input.Keyboard.KeyCodes.L),
      enter: kb.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER),
      shift: kb.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT),
      num1: kb.addKey(Phaser.Input.Keyboard.KeyCodes.NUMPAD_ONE),
      num2: kb.addKey(Phaser.Input.Keyboard.KeyCodes.NUMPAD_TWO),
      num3: kb.addKey(Phaser.Input.Keyboard.KeyCodes.NUMPAD_THREE),
      num0: kb.addKey(Phaser.Input.Keyboard.KeyCodes.NUMPAD_ZERO),
      m: kb.addKey(Phaser.Input.Keyboard.KeyCodes.M),
      esc: kb.addKey(Phaser.Input.Keyboard.KeyCodes.ESC),
    };

    this.createHud();
    const modeTag = isThreeFaction ? '三阵营混战 · ' : '';
    this.showBanner(`【${modeTag}${this.arena.mapDef.name}】${this.arena.mapDef.subtitle}`, '#ffe052');

    void loadStats().then((s) => {
      this.stats = s;
    });

    this.events.once('shutdown', () => {
      this.audio.stopBgm();
      setTouchGamepad(false);
    });

    registerActiveGameHandle(this);
  }

  private createHud(): void {
    const cx = ARENA.WIDTH / 2;
    const isThreeFaction = this.mode === '3p_ai';

    if (isThreeFaction) {
      // 3-Faction Top HUD Bar (clear of top-left host menu x: 0..64, zero overlap)
      this.hudHpBarWidth = 128;

      // Slot 1: P1 Red Team (x: 68..336, cx=202, w=268)
      this.add.rectangle(202, 26, 268, 44, 0x0d1324, 0.94).setStrokeStyle(2, 0xff4757, 0.92).setDepth(900);
      this.add
        .text(78, 16, 'P1 红队', {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#ff6e7b',
        })
        .setOrigin(0, 0.5)
        .setDepth(901);
      this.add.rectangle(256, 16, this.hudHpBarWidth, 9, 0x222c46).setDepth(901);
      this.hudP1HpFill = this.add
        .rectangle(256 - this.hudHpBarWidth / 2, 16, this.hudHpBarWidth, 7, 0xff4757)
        .setOrigin(0, 0.5)
        .setDepth(902);
      this.hudP1Info = this.add
        .text(78, 35, '弹:1 闪影:就绪', {
          fontFamily: FONT_FAMILY,
          fontSize: '11px',
          color: '#e6effe',
        })
        .setOrigin(0, 0.5)
        .setDepth(901);

      // Slot 2: 3-Way Scoreboard (x: 346..614, cx=480, w=268)
      this.add.rectangle(480, 26, 268, 46, 0x0b1122, 0.96).setStrokeStyle(2.5, 0xffe052, 0.95).setDepth(900);
      this.hudP1Score = this.add
        .text(392, 19, '0', {
          fontFamily: FONT_FAMILY,
          fontSize: '23px',
          fontStyle: 'bold',
          color: '#ff5c6c',
        })
        .setOrigin(0.5)
        .setDepth(901);
      this.add
        .text(436, 19, ':', {
          fontFamily: FONT_FAMILY,
          fontSize: '19px',
          fontStyle: 'bold',
          color: '#8899bb',
        })
        .setOrigin(0.5)
        .setDepth(901);
      this.hudP2Score = this.add
        .text(480, 19, '0', {
          fontFamily: FONT_FAMILY,
          fontSize: '23px',
          fontStyle: 'bold',
          color: '#42ccff',
        })
        .setOrigin(0.5)
        .setDepth(901);
      this.add
        .text(524, 19, ':', {
          fontFamily: FONT_FAMILY,
          fontSize: '19px',
          fontStyle: 'bold',
          color: '#8899bb',
        })
        .setOrigin(0.5)
        .setDepth(901);
      this.hudP3Score = this.add
        .text(568, 19, '0', {
          fontFamily: FONT_FAMILY,
          fontSize: '23px',
          fontStyle: 'bold',
          color: '#4dff9b',
        })
        .setOrigin(0.5)
        .setDepth(901);
      this.hudTimer = this.add
        .text(480, 39, `先得${this.targetScore}分 · ${this.arena.mapDef.name}`, {
          fontFamily: FONT_FAMILY,
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#ffe052',
        })
        .setOrigin(0.5)
        .setDepth(901);
      this.hudMapLabel = this.hudTimer;

      // Slot 3: Blue AI1 (x: 624..892, cx=758, w=268)
      this.add.rectangle(758, 26, 268, 44, 0x0d1324, 0.94).setStrokeStyle(2, 0x2ec4ff, 0.92).setDepth(900);
      this.add
        .text(634, 16, `蓝队 AI1`, {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#63d8ff',
        })
        .setOrigin(0, 0.5)
        .setDepth(901);
      this.add.rectangle(812, 16, this.hudHpBarWidth, 9, 0x222c46).setDepth(901);
      this.hudP2HpFill = this.add
        .rectangle(812 - this.hudHpBarWidth / 2, 16, this.hudHpBarWidth, 7, 0x2ec4ff)
        .setOrigin(0, 0.5)
        .setDepth(902);
      this.hudP2Info = this.add
        .text(634, 35, '弹:1 霜盾:就绪', {
          fontFamily: FONT_FAMILY,
          fontSize: '11px',
          color: '#e6effe',
        })
        .setOrigin(0, 0.5)
        .setDepth(901);

      // Slot 4: Green AI2 (x: 902..1170, cx=1036, w=268)
      this.add.rectangle(1036, 26, 268, 44, 0x0d1324, 0.94).setStrokeStyle(2, 0x22e67a, 0.92).setDepth(900);
      this.add
        .text(912, 16, `绿队 AI2`, {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#4dff9b',
        })
        .setOrigin(0, 0.5)
        .setDepth(901);
      this.add.rectangle(1090, 16, this.hudHpBarWidth, 9, 0x222c46).setDepth(901);
      this.hudP3HpFill = this.add
        .rectangle(1090 - this.hudHpBarWidth / 2, 16, this.hudHpBarWidth, 7, 0x22e67a)
        .setOrigin(0, 0.5)
        .setDepth(902);
      this.hudP3Info = this.add
        .text(912, 35, '弹:1 翠影:就绪', {
          fontFamily: FONT_FAMILY,
          fontSize: '11px',
          color: '#e6effe',
        })
        .setOrigin(0, 0.5)
        .setDepth(901);
    } else {
      // Classic 2-Team Top HUD Bar
      this.hudHpBarWidth = 150;

      // Top-Left: P1 Red Team Panel (y: 4..48, safely above playfield & clear of top-left host menu)
      this.add
        .rectangle(228, 26, 316, 44, 0x0d1324, 0.94)
        .setStrokeStyle(2, 0xff4757, 0.92)
        .setDepth(900);
      this.add
        .text(82, 16, 'P1 红队', {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#ff6e7b',
        })
        .setOrigin(0, 0.5)
        .setDepth(901);
      this.add.rectangle(262, 16, 150, 9, 0x222c46).setDepth(901);
      this.hudP1HpFill = this.add.rectangle(187, 16, 150, 7, 0xff4757).setOrigin(0, 0.5).setDepth(902);
      this.hudP1Info = this.add
        .text(82, 35, '弹:1  闪影:就绪', {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: '#e6effe',
        })
        .setOrigin(0, 0.5)
        .setDepth(901);

      // Top-Center: Scoreboard + Map Name
      this.add
        .rectangle(cx, 26, 310, 46, 0x0b1122, 0.96)
        .setStrokeStyle(2.5, 0xffe052, 0.95)
        .setDepth(900);
      this.hudP1Score = this.add
        .text(cx - 102, 26, '0', {
          fontFamily: FONT_FAMILY,
          fontSize: '28px',
          fontStyle: 'bold',
          color: '#ff5c6c',
        })
        .setOrigin(0.5)
        .setDepth(901);
      this.hudP2Score = this.add
        .text(cx + 102, 26, '0', {
          fontFamily: FONT_FAMILY,
          fontSize: '28px',
          fontStyle: 'bold',
          color: '#42ccff',
        })
        .setOrigin(0.5)
        .setDepth(901);
      this.hudTimer = this.add
        .text(cx, 17, `先得 ${this.targetScore} 分`, {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#ffe052',
        })
        .setOrigin(0.5)
        .setDepth(901);
      this.hudMapLabel = this.add
        .text(cx, 35, this.arena.mapDef.name, {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#9ee8ff',
        })
        .setOrigin(0.5)
        .setDepth(901);

      // Top-Right: P2 / AI Blue Team Panel
      const p2Label =
        this.mode === '1p' ? `AI (${AI_PRESETS[this.aiDifficulty].label})` : 'P2 蓝队';
      this.add
        .rectangle(ARENA.WIDTH - 252, 26, 316, 44, 0x0d1324, 0.94)
        .setStrokeStyle(2, 0x2ec4ff, 0.92)
        .setDepth(900);
      this.add
        .text(ARENA.WIDTH - 398, 16, p2Label, {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#63d8ff',
        })
        .setOrigin(0, 0.5)
        .setDepth(901);
      this.add.rectangle(ARENA.WIDTH - 208, 16, 150, 9, 0x222c46).setDepth(901);
      this.hudP2HpFill = this.add
        .rectangle(ARENA.WIDTH - 283, 16, 150, 7, 0x2ec4ff)
        .setOrigin(0, 0.5)
        .setDepth(902);
      this.hudP2Info = this.add
        .text(ARENA.WIDTH - 398, 35, '弹:1  霜盾:就绪', {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: '#e6effe',
        })
        .setOrigin(0, 0.5)
        .setDepth(901);
    }

    // Mute Button (top-right corner, controls both procedural BGM & SFX)
    const muteX = isThreeFaction ? 1222 : ARENA.WIDTH - 48;
    const muteW = isThreeFaction ? 76 : 66;
    const muteBg = this.add
      .rectangle(muteX, 26, muteW, 42, 0x15203a, 0.94)
      .setStrokeStyle(2, 0x52e5ff, 0.78)
      .setInteractive({ useHandCursor: true })
      .setDepth(900);
    this.muteBtnText = this.add
      .text(muteX, 26, this.audio.muted ? '静音' : '音效', {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5)
      .setDepth(901);
    muteBg.on('pointerdown', () => {
      const m = this.audio.toggleMute();
      this.muteBtnText.setText(m ? '静音' : '音效');
      this.stats.muted = m;
      saveStats(this.stats);
    });

    // Dynamic Stage Event Banner (sits cleanly over north wall, never blocks gameplay)
    this.eventBannerBg = this.add
      .rectangle(cx, 76, 510, 30, 0x0d152a, 0.94)
      .setStrokeStyle(2, 0xffe052, 0.92)
      .setDepth(910)
      .setVisible(false);
    this.eventBannerText = this.add
      .text(cx, 76, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffe052',
      })
      .setOrigin(0.5)
      .setDepth(911)
      .setVisible(false);

    // Subtle bottom control hint beneath the 3D south rim (desktop only)
    if (!isCoarsePointer()) {
      this.add
        .text(
          cx,
          ARENA.HEIGHT - 11,
          this.mode === '2p'
            ? 'P1: WASD+F弹/G刀/H反/空格冲   |   P2: 方向键+J弹/K刀/L反/回车冲   |   M 静音 · ESC 返回'
            : this.mode === '3p_ai'
              ? '三阵营混战 · P1 红队: WASD移动 · F抛弹 · G挥刀 · H弹反 · 空格冲刺   |   M 静音 · ESC 返回'
              : 'P1: WASD移动 · F远距抛弹(炸箱捡弹) · G挥刀 · H弹反 · 空格冲刺   |   M 静音 · ESC 返回',
          {
            fontFamily: FONT_FAMILY,
            fontSize: '12px',
            color: '#a8bce0',
          },
        )
        .setOrigin(0.5)
        .setDepth(901);
    }
  }

  public update(_time: number, delta: number): void {
    if (this.paused) return;

    if (Phaser.Input.Keyboard.JustDown(this.keys.m)) {
      const m = this.audio.toggleMute();
      this.muteBtnText.setText(m ? '静音' : '音效');
    }
    if (Phaser.Input.Keyboard.JustDown(this.keys.esc)) {
      this.scene.start('TitleScene', { aiDifficulty: this.aiDifficulty, mapId: this.requestedMapId });
      return;
    }

    if (this.hitStopMs > 0) {
      this.hitStopMs = Math.max(0, this.hitStopMs - delta);
      return;
    }

    const dt = Math.min(delta / 1000, 0.05);
    this.stepSimulation(dt);
  }

  public stepSimulation(dt: number): void {
    if (this.screenState !== 'playing') return;

    this.elapsedSec += dt;
    this.roundTime += dt;

    if (this.bannerHideTimer > 0) {
      this.bannerHideTimer -= dt;
      if (this.bannerHideTimer <= 0) {
        this.eventBannerBg.setVisible(false);
        this.eventBannerText.setVisible(false);
      }
    }

    const inputs = new Map<TeamId, PlayerInput>();
    inputs.set(1, this.readP1Input());
    if (this.mode === '2p') {
      inputs.set(2, this.readP2Input());
    } else {
      const b2 = this.aiBrains.get(2);
      if (b2) {
        inputs.set(
          2,
          this.computeAiInput(
            this.p2,
            this.players.filter((p) => p !== this.p2),
            b2,
            dt,
          ),
        );
      }
      if (this.p3) {
        const b3 = this.aiBrains.get(3);
        if (b3) {
          inputs.set(
            3,
            this.computeAiInput(
              this.p3,
              this.players.filter((p) => p !== this.p3),
              b3,
              dt,
            ),
          );
        }
      }
    }

    for (const pl of this.players) {
      const inp = inputs.get(pl.id) ?? {
        moveX: 0,
        moveY: 0,
        bombJustPressed: false,
        knifeJustPressed: false,
        parryJustPressed: false,
        dashJustPressed: false,
      };
      this.updatePlayerStep(
        pl,
        this.players.filter((p) => p !== pl),
        inp,
        dt,
      );
    }

    // Player-vs-Player pairwise body separation + P2 Shield Dash bash!
    this.resolvePlayerCollisions();

    // Update arena hazards, bombs, portals, boost lanes, core, grid collisions
    this.arena.update(dt, this.elapsedSec, this.players);

    // Sync visuals & HUD
    for (const pl of this.players) {
      pl.syncVisuals(this.elapsedSec);
    }
    this.updateHud();
  }

  private updatePlayerStep(pl: Player, opponents: Player[], input: PlayerInput, dt: number): void {
    const wasAlive = pl.alive;
    pl.updateTimers(dt);

    if (!pl.alive) {
      if (pl.respawnTimer <= 0) {
        const spawn = this.arena.getSafeSpawnPosition(pl.id, opponents);
        pl.respawn(spawn.x, spawn.y);
        this.spawnRespawnEffect(spawn.x, spawn.y, pl.teamColor);
        this.spawnFloatingText(spawn.x, spawn.y - 68, '快速复活!', pl.teamHex);
        const brain = this.aiBrains.get(pl.id);
        if (brain) {
          brain.hesitateTimer = Math.max(brain.hesitateTimer, AI_PRESETS[this.aiDifficulty].hesitationDuration);
        }
      }
      return;
    }

    if (wasAlive) {
      if (input.dashJustPressed && pl.startDash()) {
        this.audio.play('sfx_dash', 0.68, pl.id === 3 ? 1.18 : 1.0);
        this.spawnFloatingText(pl.x, pl.y - 68, pl.abilityName, pl.teamHex);
      }
      if (input.parryJustPressed && pl.startParry()) {
        this.audio.play('sfx_click', 0.5, 1.3);
      }
      if (input.knifeJustPressed && pl.startSlash()) {
        this.performKnifeSlash(pl, opponents);
      }
      if (input.bombJustPressed) {
        this.arena.throwBomb(pl);
      }

      pl.applyMovement(input, dt);
    }
  }

  private performKnifeSlash(attacker: Player, defenders: Player[]): void {
    this.audio.play('sfx_slash', 0.72, attacker.isBladeBuffed ? 1.18 : 1.0);

    const range = attacker.isBladeBuffed ? ARENA.KNIFE_RANGE * ARENA.BLADE_RANGE_MULT : ARENA.KNIFE_RANGE;
    const arcDeg = attacker.isBladeBuffed ? ARENA.KNIFE_ARC_DEG + ARENA.BLADE_ARC_BONUS_DEG : ARENA.KNIFE_ARC_DEG;
    const damage = attacker.isBladeBuffed ? ARENA.KNIFE_DAMAGE + ARENA.BLADE_DAMAGE_BONUS : ARENA.KNIFE_DAMAGE;
    const halfArc = Phaser.Math.DegToRad(arcDeg / 2);

    // Punchy 2.5D slash arc VFX
    const slashGfx = this.add.graphics().setDepth(100 + Math.round(attacker.y) + 4);
    const a = attacker.facingAngle;
    const sy = attacker.y - 22;
    const accent = attacker.isBladeBuffed ? 0xd966ff : attacker.teamColor;

    slashGfx.lineStyle(attacker.isBladeBuffed ? 11 : 8, 0xffffff, 0.92);
    slashGfx.beginPath();
    slashGfx.arc(attacker.x, sy, range * 0.72, a - halfArc, a + halfArc, false);
    slashGfx.strokePath();
    slashGfx.lineStyle(attacker.isBladeBuffed ? 6 : 4, accent, 0.95);
    slashGfx.beginPath();
    slashGfx.arc(attacker.x, sy, range * 0.86, a - halfArc * 0.92, a + halfArc * 0.92, false);
    slashGfx.strokePath();

    this.tweens.add({
      targets: slashGfx,
      alpha: 0,
      duration: 145,
      onComplete: () => slashGfx.destroy(),
    });

    // Damage destructible crates & oil barrels in slash arc
    this.arena.damagePropsInArc(attacker.x, attacker.y, attacker.facingAngle, range, halfArc, damage, this.players);

    // Check hits against all enemy players (supports 1v1 and 3-faction melee!)
    for (const defender of defenders) {
      if (!defender.alive) continue;
      const dx = defender.x - attacker.x;
      const dy = defender.y - attacker.y;
      const dist = Math.hypot(dx, dy);
      if (dist > range + defender.radius) continue;

      const angToTarget = Math.atan2(dy, dx);
      const angDiff = Math.abs(Phaser.Math.Angle.Wrap(angToTarget - attacker.facingAngle));
      if (angDiff > halfArc + 0.28) continue;

      // Check TIMED PARRY!
      if (defender.isParrying) {
        this.audio.play('sfx_parry', 0.92);
        this.hitStopMs = 68;
        this.cameras.main.shake(160, 0.011);
        attacker.applyStun(ARENA.PARRY_STUN_DURATION, -dx || -1, -dy, ARENA.PARRY_KNOCKBACK);
        if (attacker.carryingCore) {
          this.arena.dropCore(attacker, -dx || -1, -dy);
        }
        defender.parryCooldown = 0.25;
        this.spawnParrySpark((attacker.x + defender.x) / 2, (attacker.y + defender.y) / 2 - 22);
        this.spawnFloatingText(defender.x, defender.y - 72, '完美弹反!', '#ffe052');
        return;
      }

      const wasCarrying = defender.carryingCore;
      const res = defender.takeDamage(damage, dx || 1, dy, ARENA.KNIFE_KNOCKBACK);
      if (res.damaged) {
        this.audio.play('sfx_hit', 0.8);
        this.hitStopMs = 36;
        this.cameras.main.shake(105, 0.0065);
        this.spawnHitFlash(defender.x, defender.y - 22, accent);
        this.spawnFloatingText(
          defender.x,
          defender.y - 68,
          `-${damage}`,
          attacker.isBladeBuffed ? '#eb9eff' : '#ffffff',
        );
        const defBrain = this.aiBrains.get(defender.id);
        if (defBrain) {
          defBrain.hesitateTimer = Math.max(
            defBrain.hesitateTimer,
            AI_PRESETS[this.aiDifficulty].hesitationDuration * 0.7,
          );
        }
        if (res.killed) {
          if (wasCarrying) {
            this.arena.dropCore(defender, 0, 0, true);
          }
          this.spawnKoBurst(defender.x, defender.y - 20, defender.teamColor);
        }
      } else if (res.blockedByShield) {
        this.audio.play('sfx_parry', 0.6, 1.2);
        this.spawnFloatingText(defender.x, defender.y - 68, '护盾格挡!', '#62f6ff');
      }
    }
  }

  private resolvePlayerCollisions(): void {
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (!b.alive) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const minD = a.radius + b.radius;

        if (d > 0.01 && d < minD) {
          const nx = dx / d;
          const ny = dy / d;
          const overlap = (minD - d) * 0.5;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          // Team 2 unique ability: Shield Dash bashes opponents back!
          if (b.id === 2 && b.isDashing && !a.isInvulnerable) {
            this.applyShieldBash(a, -nx, -ny);
          } else if (a.id === 2 && a.isDashing && !b.isInvulnerable) {
            this.applyShieldBash(b, nx, ny);
          }
        }
      }
    }
  }

  private applyShieldBash(victim: Player, dirX: number, dirY: number): void {
    const wasCarrying = victim.carryingCore;
    const res = victim.takeDamage(15, dirX, dirY, 420);
    if (res.damaged) {
      this.audio.play('sfx_hit', 0.78);
      this.spawnFloatingText(victim.x, victim.y - 68, '霜盾撞击!', '#63d8ff');
      if (res.killed) {
        if (wasCarrying) {
          this.arena.dropCore(victim, 0, 0, true);
        }
        this.spawnKoBurst(victim.x, victim.y - 20, victim.teamColor);
      } else if (wasCarrying) {
        this.arena.dropCore(victim, dirX, dirY, false);
      }
    }
  }

  private handleTeamScore(team: TeamId): void {
    const scorer = this.players.find((p) => p.id === team);
    if (!scorer) return;
    scorer.score++;
    this.updateHud();

    const label = team === 1 ? '红队得分 +1!' : team === 2 ? '蓝队得分 +1!' : '绿队得分 +1!';
    const color = team === 1 ? '#ff5c6c' : team === 2 ? '#42ccff' : '#4dff9b';
    this.showBanner(label, color);
    this.spawnScoreCelebration(scorer.x, scorer.y - 22, scorer.teamColor);

    this.aiBrains.forEach((brain) => {
      brain.graceTimer = AI_PRESETS[this.aiDifficulty].startGraceSec;
    });

    if (scorer.score >= this.targetScore) {
      this.finishMatch(team);
    }
  }

  private finishMatch(winner: TeamId): void {
    this.screenState = 'gameover';
    this.winner = winner;
    setTouchGamepad(false);
    this.audio.stopBgm();

    // Play victory or defeat settlement fanfare
    const playerWon = winner === 1 || this.mode === '2p';
    this.audio.play(playerWon ? 'sfx_victory' : 'sfx_defeat', 0.85);

    this.stats.matchesPlayed++;
    if (winner === 1) this.stats.p1Wins++;
    else if (winner === 2) this.stats.p2Wins++;
    else this.stats.p3Wins = (this.stats.p3Wins ?? 0) + 1;
    saveStats(this.stats);

    const cx = ARENA.WIDTH / 2;
    const cy = ARENA.HEIGHT / 2;
    const diffLabel = AI_PRESETS[this.aiDifficulty].label;
    const winTitle =
      winner === 1
        ? '红队 · 炎刃 获胜!'
        : winner === 2
          ? this.mode === '3p_ai'
            ? `蓝队 · AI1 (${diffLabel}) 获胜!`
            : this.mode === '1p'
              ? `蓝队 · AI (${diffLabel}) 获胜!`
              : '蓝队 · 霜锋 获胜!'
          : `绿队 · AI2 (${diffLabel}) 获胜!`;
    const accent = winner === 1 ? 0xff4757 : winner === 2 ? 0x2ec4ff : 0x22e67a;
    const accentHex = winner === 1 ? '#ff6472' : winner === 2 ? '#5ed8ff' : '#4dff9b';

    const scoreSummary =
      this.mode === '3p_ai'
        ? `最终比分  红 ${this.p1.score} : 蓝 ${this.p2.score} : 绿 ${this.p3?.score ?? 0}`
        : `最终比分  红队 ${this.p1.score} : ${this.p2.score} 蓝队`;

    const items: Phaser.GameObjects.GameObject[] = [];
    items.push(this.add.rectangle(cx, cy, ARENA.WIDTH, ARENA.HEIGHT, 0x070b17, 0.74));
    items.push(this.add.rectangle(cx, cy, 580, 340, 0x10182d, 0.97).setStrokeStyle(3.5, accent, 1));
    items.push(
      this.add
        .text(cx, cy - 96, winTitle, {
          fontFamily: FONT_FAMILY,
          fontSize: '36px',
          fontStyle: 'bold',
          color: accentHex,
          stroke: '#090d1a',
          strokeThickness: 8,
        })
        .setOrigin(0.5),
    );
    items.push(
      this.add
        .text(cx, cy - 26, scoreSummary, {
          fontFamily: FONT_FAMILY,
          fontSize: '24px',
          fontStyle: 'bold',
          color: '#ffe052',
        })
        .setOrigin(0.5),
    );
    items.push(
      this.add
        .text(cx, cy + 20, `地图：${this.arena.mapDef.name}  ·  本局用时 ${Math.floor(this.roundTime)} 秒`, {
          fontFamily: FONT_FAMILY,
          fontSize: '15px',
          color: '#c8d7f5',
        })
        .setOrigin(0.5),
    );

    const replayBtn = this.add
      .rectangle(cx - 128, cy + 100, 214, 54, accent, 0.95)
      .setStrokeStyle(3, 0xffe052, 1)
      .setInteractive({ useHandCursor: true });
    const replayTxt = this.add
      .text(cx - 128, cy + 100, this.requestedMapId === 'random' ? '换图再来一局' : '再来一局', {
        fontFamily: FONT_FAMILY,
        fontSize: '20px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#0b1020',
        strokeThickness: 4,
      })
      .setOrigin(0.5);
    replayBtn.on('pointerdown', () => {
      this.scene.restart({
        mode: this.mode,
        aiDifficulty: this.aiDifficulty,
        mapId: this.requestedMapId,
        lastConcreteMap: this.activeMapId,
        muted: this.audio.muted,
      });
    });

    const menuBtn = this.add
      .rectangle(cx + 128, cy + 100, 214, 54, 0x223050, 0.95)
      .setStrokeStyle(2.5, 0x8ea9dc, 1)
      .setInteractive({ useHandCursor: true });
    const menuTxt = this.add
      .text(cx + 128, cy + 100, '返回主菜单', {
        fontFamily: FONT_FAMILY,
        fontSize: '20px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#0b1020',
        strokeThickness: 4,
      })
      .setOrigin(0.5);
    menuBtn.on('pointerdown', () => {
      this.scene.start('TitleScene', { aiDifficulty: this.aiDifficulty, mapId: this.requestedMapId });
    });

    items.push(replayBtn, replayTxt, menuBtn, menuTxt);
    this.gameOverContainer = this.add.container(0, 0, items).setDepth(950);
  }

  private readP1Input(): PlayerInput {
    let moveX = (this.keys.d.isDown ? 1 : 0) - (this.keys.a.isDown ? 1 : 0);
    let moveY = (this.keys.s.isDown ? 1 : 0) - (this.keys.w.isDown ? 1 : 0);
    let bombJustPressed = Phaser.Input.Keyboard.JustDown(this.keys.f);
    let knifeJustPressed = Phaser.Input.Keyboard.JustDown(this.keys.g);
    let parryJustPressed = Phaser.Input.Keyboard.JustDown(this.keys.h);
    let dashJustPressed = Phaser.Input.Keyboard.JustDown(this.keys.space);

    const pad = this.readHardwareGamepad(0);
    if (pad) {
      if (Math.abs(pad.moveX) > 0.25) moveX = pad.moveX;
      if (Math.abs(pad.moveY) > 0.25) moveY = pad.moveY;
      bombJustPressed = bombJustPressed || pad.bombJustPressed;
      knifeJustPressed = knifeJustPressed || pad.knifeJustPressed;
      parryJustPressed = parryJustPressed || pad.parryJustPressed;
      dashJustPressed = dashJustPressed || pad.dashJustPressed;
    }

    const touch = consumeTouchInput();
    if (touch) {
      if (Math.abs(touch.moveX) > 0.15) moveX = touch.moveX;
      if (Math.abs(touch.moveY) > 0.15) moveY = touch.moveY;
      bombJustPressed = bombJustPressed || touch.bombJustPressed;
      knifeJustPressed = knifeJustPressed || touch.knifeJustPressed;
      parryJustPressed = parryJustPressed || touch.parryJustPressed;
      dashJustPressed = dashJustPressed || touch.dashJustPressed;
    }

    return { moveX, moveY, bombJustPressed, knifeJustPressed, parryJustPressed, dashJustPressed };
  }

  private readP2Input(): PlayerInput {
    let moveX = (this.keys.right.isDown ? 1 : 0) - (this.keys.left.isDown ? 1 : 0);
    let moveY = (this.keys.down.isDown ? 1 : 0) - (this.keys.up.isDown ? 1 : 0);
    let bombJustPressed =
      Phaser.Input.Keyboard.JustDown(this.keys.j) || Phaser.Input.Keyboard.JustDown(this.keys.num1);
    let knifeJustPressed =
      Phaser.Input.Keyboard.JustDown(this.keys.k) || Phaser.Input.Keyboard.JustDown(this.keys.num2);
    let parryJustPressed =
      Phaser.Input.Keyboard.JustDown(this.keys.l) || Phaser.Input.Keyboard.JustDown(this.keys.num3);
    let dashJustPressed =
      Phaser.Input.Keyboard.JustDown(this.keys.enter) ||
      Phaser.Input.Keyboard.JustDown(this.keys.shift) ||
      Phaser.Input.Keyboard.JustDown(this.keys.num0);

    const pad = this.readHardwareGamepad(1);
    if (pad) {
      if (Math.abs(pad.moveX) > 0.25) moveX = pad.moveX;
      if (Math.abs(pad.moveY) > 0.25) moveY = pad.moveY;
      bombJustPressed = bombJustPressed || pad.bombJustPressed;
      knifeJustPressed = knifeJustPressed || pad.knifeJustPressed;
      parryJustPressed = parryJustPressed || pad.parryJustPressed;
      dashJustPressed = dashJustPressed || pad.dashJustPressed;
    }

    return { moveX, moveY, bombJustPressed, knifeJustPressed, parryJustPressed, dashJustPressed };
  }

  private readHardwareGamepad(index: 0 | 1): PlayerInput | null {
    try {
      const pads = navigator.getGamepads?.();
      const pad = pads?.[index];
      if (!pad) return null;
      const prev = this.prevPadButtons[index];
      const pressed = (idx: number): boolean => {
        const cur = Boolean(pad.buttons[idx]?.pressed);
        const was = Boolean(prev[idx]);
        prev[idx] = cur;
        return cur && !was;
      };
      return {
        moveX: pad.axes[0] ?? 0,
        moveY: pad.axes[1] ?? 0,
        knifeJustPressed: pressed(0),
        bombJustPressed: pressed(1),
        parryJustPressed: pressed(2),
        dashJustPressed: pressed(3) || pressed(5),
      };
    } catch {
      return null;
    }
  }

  private computeAiInput(ai: Player, enemies: Player[], brain: AiBrainState, dt: number): PlayerInput {
    const preset = AI_PRESETS[this.aiDifficulty];

    const out: PlayerInput = {
      moveX: 0,
      moveY: 0,
      bombJustPressed: false,
      knifeJustPressed: false,
      parryJustPressed: false,
      dashJustPressed: false,
    };
    if (!ai.alive) return out;

    if (ai.carryingCore && !brain.wasCarrying) {
      if (Math.random() < preset.hesitationChance + 0.2) {
        brain.hesitateTimer = Math.max(brain.hesitateTimer, preset.hesitationDuration);
      }
    }
    brain.wasCarrying = ai.carryingCore;

    brain.graceTimer = Math.max(0, brain.graceTimer - dt);
    brain.hesitateTimer = Math.max(0, brain.hesitateTimer - dt);
    brain.knifeExtraCooldown = Math.max(0, brain.knifeExtraCooldown - dt);
    brain.bombTimer = Math.max(0, brain.bombTimer - dt);
    brain.dashCheckTimer = Math.max(0, brain.dashCheckTimer - dt);

    if (brain.graceTimer > 0) {
      out.moveX = ai.id === 3 ? Math.sin(this.elapsedSec * 3) * 0.45 : 0;
      out.moveY = ai.id === 3 ? 0 : Math.sin(this.elapsedSec * 3 + ai.id) * 0.45;
      return out;
    }

    if (brain.hesitateTimer > 0) {
      return out;
    }

    // Pick primary enemy target: prioritize core carrier, else nearest alive enemy (so AI1 & AI2 also fight each other!)
    const aliveEnemies = enemies.filter((e) => e.alive);
    let primaryOpp: Player | null = aliveEnemies.find((e) => e.carryingCore) ?? null;
    if (!primaryOpp && aliveEnemies.length > 0) {
      let bestDist = Infinity;
      for (const e of aliveEnemies) {
        const d = Math.hypot(e.x - ai.x, e.y - ai.y);
        if (d < bestDist) {
          bestDist = d;
          primaryOpp = e;
        }
      }
    }

    // Check if standing inside an incoming bomb blast zone -> evade!
    let dangerX = 0;
    let dangerY = 0;
    for (const b of this.arena.bombs) {
      const dx = ai.x - b.targetX;
      const dy = ai.y - b.targetY;
      const d = Math.hypot(dx, dy);
      if (d < b.blastRadius + 24) {
        dangerX += d > 1 ? dx / d : 1;
        dangerY += d > 1 ? dy / d : 0;
      }
    }

    brain.decisionTimer -= dt;
    if (brain.decisionTimer <= 0) {
      brain.decisionTimer = preset.decisionInterval * Phaser.Math.FloatBetween(0.85, 1.15);

      if (Math.hypot(dangerX, dangerY) > 0.1) {
        const mag = Math.hypot(dangerX, dangerY);
        brain.moveX = dangerX / mag;
        brain.moveY = dangerY / mag;
        brain.blockedByCrate = false;
      } else if (!ai.carryingCore && Math.random() < preset.hesitationChance * 0.35) {
        brain.hesitateTimer = preset.hesitationDuration * 0.6;
        brain.moveX = 0;
        brain.moveY = 0;
      } else {
        let tx = this.arena.centerX;
        let ty = this.arena.centerY;

        if (ai.carryingCore) {
          const home = this.arena.getBaseHomePos(ai.id);
          tx = home.x;
          ty = home.y;
        } else {
          // Contest nearby bomb or power-up pickups when low on bombs or right next to one!
          let bestPickup: { x: number; y: number; dist: number } | null = null;
          const pickupSearchRange = ai.bombs === 0 ? 320 : 190;
          for (const s of this.arena.supplies) {
            const sd = Math.hypot(s.x - ai.x, s.y - ai.y);
            if (sd < pickupSearchRange && (!bestPickup || sd < bestPickup.dist)) {
              bestPickup = { x: s.x, y: s.y, dist: sd };
            }
          }

          if (bestPickup) {
            tx = bestPickup.x;
            ty = bestPickup.y;
          } else if (this.arena.core.active) {
            tx = this.arena.core.x;
            ty = this.arena.core.y;
          } else if (primaryOpp) {
            tx = primaryOpp.x;
            ty = primaryOpp.y;
          }
        }

        // Grid BFS pathfinding around pillars & barricades!
        const wp = this.arena.findNextWaypoint(ai.x, ai.y, tx, ty, true);
        const dx = wp.x - ai.x;
        const dy = wp.y - ai.y;
        const d = Math.hypot(dx, dy) || 1;
        brain.moveX = dx / d;
        brain.moveY = dy / d;
        brain.blockedByCrate = wp.blockedByCrate;
      }
    }

    out.moveX = brain.moveX;
    out.moveY = brain.moveY;

    // Actively slash destructible crates blocking AI's grid lane!
    if (brain.blockedByCrate && ai.knifeCooldown <= 0 && brain.knifeExtraCooldown <= 0) {
      out.knifeJustPressed = true;
      brain.knifeExtraCooldown = 0.25;
    }

    // Combat checks against nearest alive enemy (works for both P1 and the other AI!)
    let nearestOpp: Player | null = null;
    let nearestDist = Infinity;
    for (const e of aliveEnemies) {
      const d = Math.hypot(e.x - ai.x, e.y - ai.y);
      if (d < nearestDist) {
        nearestDist = d;
        nearestOpp = e;
      }
    }

    if (nearestOpp) {
      const odx = nearestOpp.x - ai.x;
      const ody = nearestOpp.y - ai.y;
      const od = nearestDist;
      const angToOpp = Math.atan2(ody, odx);
      const angDiff = Math.abs(Phaser.Math.Angle.Wrap(angToOpp - ai.facingAngle));

      if (nearestOpp.slashAnimTimer <= 0.02) {
        brain.parryCheckedForSlash = false;
      }

      const knifeReach = ai.isBladeBuffed ? ARENA.KNIFE_RANGE * ARENA.BLADE_RANGE_MULT : ARENA.KNIFE_RANGE;

      if (od < knifeReach + 12 && angDiff < 0.9) {
        if (nearestOpp.slashAnimTimer > 0.08 && !brain.parryCheckedForSlash) {
          brain.parryCheckedForSlash = true;
          if (ai.parryCooldown <= 0 && Math.random() < preset.parryChance) {
            out.parryJustPressed = true;
          }
        }

        if (!out.parryJustPressed) {
          brain.knifeReactionTimer += dt;
          if (
            brain.knifeReactionTimer >= preset.knifeDelay &&
            ai.knifeCooldown <= 0 &&
            brain.knifeExtraCooldown <= 0
          ) {
            out.knifeJustPressed = true;
            brain.knifeReactionTimer = 0;
            brain.knifeExtraCooldown = preset.knifeCooldownBonus * Phaser.Math.FloatBetween(0.8, 1.25);
          }
        }
      } else {
        brain.knifeReactionTimer = Math.max(0, brain.knifeReactionTimer - dt * 1.5);
      }

      // Throw distant bombs over pillars at enemy!
      if (
        brain.bombTimer <= 0 &&
        od >= ARENA.BOMB_MIN_DIST - 20 &&
        od <= ARENA.BOMB_THROW_DIST + 75 &&
        angDiff < 0.52 + preset.bombAimJitter &&
        ai.bombs > 0 &&
        ai.bombCooldown <= 0
      ) {
        out.bombJustPressed = true;
        brain.bombTimer = preset.bombInterval * Phaser.Math.FloatBetween(0.85, 1.3);
      }

      if (brain.dashCheckTimer <= 0 && ai.carryingCore && ai.dashCooldown <= 0 && od < 140) {
        brain.dashCheckTimer = preset.dashCheckInterval;
        if (Math.random() < preset.dashChance) {
          out.dashJustPressed = true;
        }
      }
    }

    return out;
  }

  private formatPlayerHudInfo(pl: Player, dashName: string): string {
    const bombStr =
      pl.bombs > 0
        ? `弹:${pl.bombs}`
        : `弹:0(${Math.ceil(ARENA.EMERGENCY_BOMB_REGEN_SEC - pl.bombRegenTimer)}s)`;
    const dashStr = pl.dashCooldown <= 0 ? '就绪' : `${pl.dashCooldown.toFixed(1)}s`;
    const buffs: string[] = [];
    if (pl.blastLevel > 0) buffs.push(`爆+${pl.blastLevel}`);
    if (pl.shieldActive) buffs.push('盾');
    if (pl.bladeBuffTimer > 0) buffs.push('狂刃');
    if (pl.speedBuffTimer > 0) buffs.push('疾风');
    const buffStr = buffs.length > 0 ? ` [${buffs.join(' ')}]` : '';
    return `${bombStr} ${dashName}:${dashStr}${buffStr}`;
  }

  private updateHud(): void {
    this.hudP1Score.setText(String(this.p1.score));
    this.hudP2Score.setText(String(this.p2.score));
    if (this.mode === '3p_ai' && this.p3) {
      this.hudP3Score?.setText(String(this.p3.score));
      this.hudTimer.setText(`先得${this.targetScore}分 · ${this.arena.mapDef.name}`);
      if (this.hudP3HpFill) {
        this.hudP3HpFill.width = this.hudHpBarWidth * Phaser.Math.Clamp(this.p3.hp / this.p3.maxHp, 0, 1);
      }
      this.hudP3Info?.setText(this.formatPlayerHudInfo(this.p3, '翠影'));
    } else {
      this.hudTimer.setText(`先得 ${this.targetScore} 分`);
      this.hudMapLabel.setText(this.arena.mapDef.name);
    }

    this.hudP1HpFill.width = this.hudHpBarWidth * Phaser.Math.Clamp(this.p1.hp / this.p1.maxHp, 0, 1);
    this.hudP2HpFill.width = this.hudHpBarWidth * Phaser.Math.Clamp(this.p2.hp / this.p2.maxHp, 0, 1);

    this.hudP1Info.setText(this.formatPlayerHudInfo(this.p1, '闪影'));
    this.hudP2Info.setText(this.formatPlayerHudInfo(this.p2, '霜盾'));
  }

  private showBanner(text: string, color: string): void {
    this.eventBannerBg.setVisible(true);
    this.eventBannerText.setText(text).setColor(color).setVisible(true);
    this.bannerHideTimer = 2.6;
  }

  private spawnFloatingText(x: number, y: number, text: string, color: string): void {
    const t = this.add
      .text(x, y, text, {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        fontStyle: 'bold',
        color,
        stroke: '#090d1a',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(880);
    this.tweens.add({
      targets: t,
      y: y - 28,
      alpha: 0,
      duration: 680,
      ease: 'Cubic.Out',
      onComplete: () => t.destroy(),
    });
  }

  private spawnHitFlash(x: number, y: number, color: number): void {
    const burst = this.add.circle(x, y, 16, 0xffffff, 0.9).setDepth(760);
    this.tweens.add({
      targets: burst,
      scale: 2.0,
      alpha: 0,
      duration: 140,
      onComplete: () => burst.destroy(),
    });
    for (let i = 0; i < 8; i++) {
      const ang = (Math.PI * 2 * i) / 8 + Phaser.Math.FloatBetween(-0.2, 0.2);
      const sp = this.add.circle(x, y, 3.8, i % 2 === 0 ? color : 0xffe052, 1).setDepth(761);
      this.tweens.add({
        targets: sp,
        x: x + Math.cos(ang) * 34,
        y: y + Math.sin(ang) * 28,
        alpha: 0,
        duration: 190,
        onComplete: () => sp.destroy(),
      });
    }
  }

  private spawnParrySpark(x: number, y: number): void {
    const ring = this.add
      .circle(x, y, 12, 0xffe052, 0.28)
      .setStrokeStyle(4, 0xffffff, 1)
      .setDepth(762);
    this.tweens.add({
      targets: ring,
      radius: 48,
      alpha: 0,
      duration: 240,
      onComplete: () => ring.destroy(),
    });
    for (let i = 0; i < 10; i++) {
      const ang = (Math.PI * 2 * i) / 10;
      const p = this.add.rectangle(x, y, 7, 3, 0xffe052, 1).setRotation(ang).setDepth(763);
      this.tweens.add({
        targets: p,
        x: x + Math.cos(ang) * 48,
        y: y + Math.sin(ang) * 48,
        alpha: 0,
        duration: 230,
        onComplete: () => p.destroy(),
      });
    }
  }

  private spawnKoBurst(x: number, y: number, color: number): void {
    const ring = this.add
      .ellipse(x, y + 18, 36, 36 * ARENA.PERSP_Y, color, 0.22)
      .setStrokeStyle(5, 0xffffff, 1)
      .setDepth(760);
    this.tweens.add({
      targets: ring,
      scaleX: 3.1,
      scaleY: 3.1,
      alpha: 0,
      duration: 320,
      onComplete: () => ring.destroy(),
    });
    for (let i = 0; i < 14; i++) {
      const ang = (Math.PI * 2 * i) / 14;
      const p = this.add.circle(x, y, Phaser.Math.Between(4, 7), i % 2 === 0 ? color : 0xffffff, 1).setDepth(762);
      this.tweens.add({
        targets: p,
        x: x + Math.cos(ang) * Phaser.Math.Between(45, 90),
        y: y + Math.sin(ang) * Phaser.Math.Between(30, 68) - 16,
        alpha: 0,
        duration: 340,
        onComplete: () => p.destroy(),
      });
    }
  }

  private spawnRespawnEffect(x: number, y: number, color: number): void {
    const ring = this.add
      .ellipse(x, y + 3, 52, 52 * ARENA.PERSP_Y, color, 0.2)
      .setStrokeStyle(3.5, 0xffffff, 0.9)
      .setDepth(50);
    this.tweens.add({
      targets: ring,
      scaleX: 0.2,
      scaleY: 0.2,
      alpha: 0,
      duration: 300,
      onComplete: () => ring.destroy(),
    });
  }

  private spawnScoreCelebration(x: number, y: number, color: number): void {
    for (let i = 0; i < 20; i++) {
      const ang = (Math.PI * 2 * i) / 20;
      const p = this.add.rectangle(x, y, 8, 8, i % 2 === 0 ? 0xffe052 : color, 1).setDepth(765);
      this.tweens.add({
        targets: p,
        x: x + Math.cos(ang) * Phaser.Math.Between(55, 130),
        y: y + Math.sin(ang) * Phaser.Math.Between(40, 95) - 28,
        angle: Phaser.Math.Between(-240, 240),
        alpha: 0,
        duration: 500,
        onComplete: () => p.destroy(),
      });
    }
  }

  public setPaused(val: boolean): void {
    this.paused = val;
  }

  public setTargetScore(n: number): void {
    this.targetScore = Math.max(1, n);
    this.updateHud();
  }

  public getStateSnapshot(): GameStateSnapshot {
    const maxEnemyScore = Math.max(this.p2.score, this.p3?.score ?? 0);
    return {
      screen: this.screenState,
      mode: this.mode,
      aiDifficulty: this.aiDifficulty,
      mapId: this.activeMapId,
      mapName: this.arena.mapDef.name,
      score: this.p1.score,
      p1Score: this.p1.score,
      p2Score: this.p2.score,
      p3Score: this.p3?.score ?? 0,
      targetScore: this.targetScore,
      lives: Math.max(1, this.targetScore - maxEnemyScore),
      roundTime: Number(this.roundTime.toFixed(2)),
      winner: this.winner,
      player: this.p1.getSnapshot(),
      players: this.players.map((p) => p.getSnapshot()),
      activeCore: this.arena.core.active
        ? {
            x: Math.round(this.arena.core.x),
            y: Math.round(this.arena.core.y),
            carrier: this.arena.core.carrier,
            pickupCooldown: Number(this.arena.core.pickupCooldown.toFixed(2)),
          }
        : null,
      activeBombs: this.arena.bombs.length,
      activeHazards: this.arena.fallingHazards.length + this.arena.lasers.length,
      activePickups: this.arena.supplies.length,
      destructibleCrates: this.arena.props.filter((p) => p.kind === 'crate').length,
    };
  }
}
