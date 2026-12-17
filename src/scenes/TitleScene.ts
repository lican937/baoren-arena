import Phaser from 'phaser';
import { AI_PRESETS, AiDifficulty, ARENA, FONT_FAMILY, GameMode, MAP_LABELS, MapId } from '../types';
import { isCoarsePointer, loadStats, SavedStats, setTouchGamepad } from '../platform';
import { registerTitleGameHandle } from '../main';

export class TitleScene extends Phaser.Scene {
  private _starting = false;
  private selectedDifficulty: AiDifficulty = 'normal';
  private selectedMap: MapId = 'random';
  private stats: SavedStats = { p1Wins: 0, p2Wins: 0, matchesPlayed: 0, muted: false };
  private p1Preview!: Phaser.GameObjects.Sprite;
  private p2Preview!: Phaser.GameObjects.Sprite;
  private corePreview!: Phaser.GameObjects.Sprite;
  private statsText!: Phaser.GameObjects.Text;
  private diffButtons: Map<
    AiDifficulty,
    { bg: Phaser.GameObjects.Rectangle; txt: Phaser.GameObjects.Text }
  > = new Map();
  private mapButtons: Map<
    MapId,
    { bg: Phaser.GameObjects.Rectangle; txt: Phaser.GameObjects.Text }
  > = new Map();
  private elapsed = 0;

  constructor() {
    super('TitleScene');
  }

  public init(data?: { aiDifficulty?: AiDifficulty; mapId?: MapId }): void {
    this._starting = false;
    this.elapsed = 0;
    this.diffButtons = new Map();
    this.mapButtons = new Map();
    if (data?.aiDifficulty) {
      this.selectedDifficulty = data.aiDifficulty;
    }
    if (data?.mapId) {
      this.selectedMap = data.mapId;
    }
  }

  public create(): void {
    const w = ARENA.WIDTH;
    const h = ARENA.HEIGHT;
    const cx = w / 2;

    setTouchGamepad(false);

    // 1. Live 2.5D Angled Colosseum Backdrop
    this.add.tileSprite(cx, h / 2 + 24, w, h, 'arena_floor').setTileScale(0.24, 0.17).setDepth(0);
    this.add.rectangle(cx, h / 2, w, h, 0x090d1b, 0.56).setDepth(1);

    // Decorative Back Wall + Team Spotlights + Center Pedestal
    const bgG = this.add.graphics().setDepth(2);
    bgG.fillStyle(0x161f38, 0.92);
    bgG.fillRect(0, 0, w, 34);
    bgG.fillStyle(0xff4757, 0.85);
    bgG.fillRect(40, 30, cx - 120, 4);
    bgG.fillStyle(0x2ec4ff, 0.85);
    bgG.fillRect(cx + 80, 30, cx - 120, 4);

    bgG.fillStyle(0xff4757, 0.14);
    bgG.fillEllipse(170, 310, 360, 460);
    bgG.fillStyle(0x2ec4ff, 0.14);
    bgG.fillEllipse(w - 170, 310, 360, 460);

    bgG.fillStyle(0x0c1326, 0.72);
    bgG.fillEllipse(cx, 236, 152, 152 * ARENA.PERSP_Y);
    bgG.lineStyle(3, 0xffd24c, 0.85);
    bgG.strokeEllipse(cx, 236, 138, 138 * ARENA.PERSP_Y);
    bgG.lineStyle(2, 0x45f3ff, 0.75);
    bgG.strokeEllipse(cx, 236, 96, 96 * ARENA.PERSP_Y);

    // Ground shadows for showcase characters & new grid blocks
    this.add.ellipse(134, 326, 94, 36, 0x040712, 0.56).setDepth(3);
    this.add.ellipse(w - 134, 326, 94, 36, 0x040712, 0.56).setDepth(3);
    this.add.ellipse(cx, 240, 58, 24, 0x040712, 0.5).setDepth(3);
    this.add.ellipse(72, 412, 54, 22, 0x040712, 0.48).setDepth(3);
    this.add.ellipse(w - 72, 412, 54, 22, 0x040712, 0.48).setDepth(3);

    // Upright 2.5D Heroes & New Grid Props showcase
    this.corePreview = this.add.sprite(cx, 212, 'energy_core').setScale(0.21).setDepth(6);
    this.p1Preview = this.add.sprite(134, 326, 'p1_hero').setOrigin(0.5, 0.87).setScale(0.33).setDepth(5);
    this.p2Preview = this.add
      .sprite(w - 134, 326, 'p2_hero')
      .setOrigin(0.5, 0.87)
      .setScale(0.33)
      .setFlipX(true)
      .setDepth(5);

    this.add.sprite(72, 412, 'cyber_pillar').setOrigin(0.5, 0.78).setScale(0.3).setDepth(4);
    this.add.sprite(w - 72, 412, 'cover_crate').setOrigin(0.5, 0.78).setScale(0.16).setDepth(4);
    this.add.sprite(108, 134, 'bomb').setScale(0.22).setRotation(-0.25).setDepth(4);
    this.add.sprite(w - 108, 134, 'bomb').setScale(0.22).setRotation(0.25).setDepth(4);

    // 2. Title Banner
    this.add
      .text(cx, 80, '爆刃竞技狂欢', {
        fontFamily: FONT_FAMILY,
        fontSize: '56px',
        fontStyle: 'bold',
        color: '#ffe052',
        stroke: '#11162b',
        strokeThickness: 11,
        shadow: { offsetX: 0, offsetY: 5, color: '#ff3b4f', blur: 0, fill: true },
      })
      .setOrigin(0.5)
      .setDepth(10);

    // Subtitle pill
    this.add
      .rectangle(cx, 138, 760, 34, 0x0e162b, 0.88)
      .setStrokeStyle(2, 0x45f3ff, 0.72)
      .setDepth(9);
    this.add
      .text(cx, 138, '19×11 网格路障大地图 · 双人/单人/三阵营混战 · 激昂战乐 + 远距抛弹近战弹反', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#e8f5ff',
      })
      .setOrigin(0.5)
      .setDepth(10);

    // 3. Primary Mode Buttons (2P / 1P vs AI / 3-Faction 1P vs 2 AI)
    const coarse = isCoarsePointer();
    const btnY = 304;

    this.createArcadeButton(cx - 266, btnY, 248, 56, '双人对战 (2P)', 0xff4757, 0xffe052, () =>
      this.launchGame('2p'),
    );

    this.createArcadeButton(cx, btnY, 248, 56, '单人挑战 (1P vs AI)', 0x1ea8f5, 0x62f6ff, () =>
      this.launchGame('1p'),
    );

    this.createArcadeButton(cx + 266, btnY, 256, 56, '三阵营混战 (1P vs 2AI)', 0x16b364, 0x7bffb5, () =>
      this.launchGame('3p_ai'),
    );

    // 4. AI Difficulty Selector Pill Bar (简单 / 普通 / 困难)
    const diffY = 368;
    this.add
      .rectangle(cx, diffY, 454, 40, 0x0e1529, 0.92)
      .setStrokeStyle(2, 0x3b5384, 0.9)
      .setDepth(9);
    this.add
      .text(cx - 166, diffY, 'AI 难度', {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#a8c2eb',
      })
      .setOrigin(0.5)
      .setDepth(10);

    const difficulties: AiDifficulty[] = ['easy', 'normal', 'hard'];
    difficulties.forEach((diff, idx) => {
      const bx = cx - 44 + idx * 102;
      const bg = this.add
        .rectangle(bx, diffY, 88, 28, 0x1d2947, 1)
        .setStrokeStyle(2, 0x4d689e, 0.8)
        .setInteractive({ useHandCursor: true })
        .setDepth(10);
      const txt = this.add
        .text(bx, diffY, AI_PRESETS[diff].label, {
          fontFamily: FONT_FAMILY,
          fontSize: '14px',
          fontStyle: 'bold',
          color: '#d4e4ff',
        })
        .setOrigin(0.5)
        .setDepth(11);
      bg.on('pointerdown', () => {
        this.selectedDifficulty = diff;
        this.refreshDifficultyButtons();
      });
      this.diffButtons.set(diff, { bg, txt });
    });
    this.refreshDifficultyButtons();

    // 5. Map Selector Pill Bar (随机地图 / 霓虹迷宫 / 熔岩反应堆 / 冰霜要塞 / 虚空枢纽)
    const mapY = 418;
    this.add
      .rectangle(cx, mapY, 736, 42, 0x0e1529, 0.92)
      .setStrokeStyle(2, 0x3b5384, 0.9)
      .setDepth(9);
    this.add
      .text(cx - 314, mapY, '战场地图', {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#ffe052',
      })
      .setOrigin(0.5)
      .setDepth(10);

    const mapIds: MapId[] = ['random', 'neon_maze', 'reactor_core', 'twin_fortress', 'void_nexus'];
    mapIds.forEach((mid, idx) => {
      const bx = cx - 204 + idx * 124;
      const bg = this.add
        .rectangle(bx, mapY, 114, 28, 0x1d2947, 1)
        .setStrokeStyle(2, 0x4d689e, 0.8)
        .setInteractive({ useHandCursor: true })
        .setDepth(10);
      const txt = this.add
        .text(bx, mapY, MAP_LABELS[mid], {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#d4e4ff',
        })
        .setOrigin(0.5)
        .setDepth(11);
      bg.on('pointerdown', () => {
        this.selectedMap = mid;
        this.refreshMapButtons();
      });
      this.mapButtons.set(mid, { bg, txt });
    });
    this.refreshMapButtons();

    // 6. Controls Reference Panels
    const panelY = 564;
    const panelH = 180;

    if (coarse) {
      this.add
        .rectangle(cx, panelY, 760, 140, 0x0f172c, 0.92)
        .setStrokeStyle(2.5, 0x45f3ff, 0.8)
        .setDepth(8);
      this.add
        .text(cx, panelY - 28, '触屏操作说明（单人挑战模式）', {
          fontFamily: FONT_FAMILY,
          fontSize: '19px',
          fontStyle: 'bold',
          color: '#ffe052',
        })
        .setOrigin(0.5)
        .setDepth(10);
      this.add
        .text(cx, panelY + 18, '左侧摇杆移动锁定朝向 · 右侧按钮：挥刀 / 远距炸弹 / 格挡弹反 / 闪影冲刺', {
          fontFamily: FONT_FAMILY,
          fontSize: '15px',
          color: '#ffffff',
        })
        .setOrigin(0.5)
        .setDepth(10);
    } else {
      // P1 Card (Left)
      this.add
        .rectangle(cx - 285, panelY, 530, panelH, 0x161124, 0.92)
        .setStrokeStyle(2.5, 0xff4757, 0.9)
        .setDepth(8);
      this.add
        .text(cx - 285, panelY - 62, 'P1 红队 · 炎刃（特技：闪影冲刺）', {
          fontFamily: FONT_FAMILY,
          fontSize: '18px',
          fontStyle: 'bold',
          color: '#ff6e7b',
          stroke: '#0b0812',
          strokeThickness: 4,
        })
        .setOrigin(0.5)
        .setDepth(10);
      this.add
        .text(
          cx - 285,
          panelY + 14,
          '移动 / 锁向：W A S D\n远距炸弹：F（自带1弹，炸箱/拾取补充，可越过路障）\n近战挥刀：G    格挡弹反：H\n专属冲刺：空格键 (Space)',
          {
            fontFamily: FONT_FAMILY,
            fontSize: '14px',
            color: '#f2f6ff',
            lineSpacing: 7,
            align: 'center',
          },
        )
        .setOrigin(0.5)
        .setDepth(10);

      // P2 Card (Right)
      this.add
        .rectangle(cx + 285, panelY, 530, panelH, 0x0e192c, 0.92)
        .setStrokeStyle(2.5, 0x2ec4ff, 0.9)
        .setDepth(8);
      this.add
        .text(cx + 285, panelY - 62, 'P2 蓝队 · 霜锋（特技：霜盾冲锋）', {
          fontFamily: FONT_FAMILY,
          fontSize: '18px',
          fontStyle: 'bold',
          color: '#63d8ff',
          stroke: '#081120',
          strokeThickness: 4,
        })
        .setOrigin(0.5)
        .setDepth(10);
      this.add
        .text(
          cx + 285,
          panelY + 14,
          '移动 / 锁向：方向键 ↑ ↓ ← →\n远距炸弹：J 或 小键盘 1\n近战挥刀：K 或 小键盘 2    弹反：L 或 3\n专属冲锋：回车 (Enter) 或 右Shift',
          {
            fontFamily: FONT_FAMILY,
            fontSize: '14px',
            color: '#f2f6ff',
            lineSpacing: 7,
            align: 'center',
          },
        )
        .setOrigin(0.5)
        .setDepth(10);
    }

    // Bottom lifetime record bar
    this.statsText = this.add
      .text(cx, h - 24, '按 回车 / 空格 快速开始对战 · 摧毁木箱掉落炸弹与强力道具', {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: '#b8c8e8',
      })
      .setOrigin(0.5)
      .setDepth(10);

    // Quick keyboard start
    this.input.keyboard?.on('keydown-ENTER', () => this.launchGame(coarse ? '1p' : '2p'));
    this.input.keyboard?.on('keydown-SPACE', () => this.launchGame(coarse ? '1p' : '2p'));

    void loadStats().then((loaded) => {
      this.stats = loaded;
      if (this.scene.isActive() && this.statsText?.active && loaded.matchesPlayed > 0) {
        const p3Part = (loaded.p3Wins ?? 0) > 0 ? `  |  绿队 ${loaded.p3Wins ?? 0} 胜` : '';
        this.statsText.setText(
          `历史战绩：红队 ${loaded.p1Wins} 胜  |  蓝队 ${loaded.p2Wins} 胜${p3Part}  (共 ${loaded.matchesPlayed} 局)  ·  按回车快速开战`,
        );
      }
    });

    registerTitleGameHandle(this, (mode, difficulty, mapId) =>
      this.launchGame(mode ?? '2p', difficulty ?? this.selectedDifficulty, mapId ?? this.selectedMap),
    );
  }

  private refreshDifficultyButtons(): void {
    const colors: Record<AiDifficulty, number> = {
      easy: 0x22b573,
      normal: 0x1ea8f5,
      hard: 0xff4757,
    };
    this.diffButtons.forEach(({ bg, txt }, diff) => {
      const active = diff === this.selectedDifficulty;
      if (active) {
        bg.setFillStyle(colors[diff], 1).setStrokeStyle(2.5, 0xffe052, 1);
        txt.setColor('#ffffff');
      } else {
        bg.setFillStyle(0x1a2540, 0.9).setStrokeStyle(1.5, 0x3f5685, 0.75);
        txt.setColor('#9fb5d9');
      }
    });
  }

  private refreshMapButtons(): void {
    const colors: Record<MapId, number> = {
      random: 0x6c5ce7,
      neon_maze: 0x00a8cc,
      reactor_core: 0xe66722,
      twin_fortress: 0x1e90ff,
      void_nexus: 0xb339e6,
    };
    this.mapButtons.forEach(({ bg, txt }, mid) => {
      const active = mid === this.selectedMap;
      if (active) {
        bg.setFillStyle(colors[mid], 1).setStrokeStyle(2.5, 0xffe052, 1);
        txt.setColor('#ffffff');
      } else {
        bg.setFillStyle(0x1a2540, 0.9).setStrokeStyle(1.5, 0x3f5685, 0.75);
        txt.setColor('#9fb5d9');
      }
    });
  }

  public update(_time: number, delta: number): void {
    const dt = Math.min(delta / 1000, 0.05);
    this.elapsed += dt;

    this.corePreview.setY(210 + Math.sin(this.elapsed * 4) * 6);
    this.corePreview.setScale(0.21 + Math.sin(this.elapsed * 5) * 0.01);
    this.p1Preview.setY(326 + Math.sin(this.elapsed * 3.2) * 5);
    this.p2Preview.setY(326 + Math.cos(this.elapsed * 3.2) * 5);
  }

  private createArcadeButton(
    x: number,
    y: number,
    width: number,
    height: number,
    label: string,
    fillColor: number,
    borderColor: number,
    onClick: () => void,
  ): void {
    const bg = this.add
      .rectangle(x, y, width, height, fillColor, 0.95)
      .setStrokeStyle(3.5, borderColor, 1)
      .setInteractive({ useHandCursor: true })
      .setDepth(10);

    const txt = this.add
      .text(x, y, label, {
        fontFamily: FONT_FAMILY,
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#0c1224',
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setDepth(11);

    bg.on('pointerover', () => {
      bg.setScale(1.04);
      txt.setScale(1.04);
    });
    bg.on('pointerout', () => {
      bg.setScale(1);
      txt.setScale(1);
    });
    bg.on('pointerdown', () => {
      bg.setScale(0.96);
      txt.setScale(0.96);
      onClick();
    });
  }

  private launchGame(mode: GameMode, difficulty?: AiDifficulty, mapId?: MapId): void {
    if (this._starting) return;
    this._starting = true;
    this.scene.start('GameScene', {
      mode,
      aiDifficulty: difficulty ?? this.selectedDifficulty,
      mapId: mapId ?? this.selectedMap,
      muted: this.stats.muted,
    });
  }
}
