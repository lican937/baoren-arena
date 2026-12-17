import Phaser from 'phaser';
import { ARENA, ConcreteMapId, FONT_FAMILY, SupplyType, TeamId } from '../types';
import { Player } from '../entities/Player';
import { AudioManager } from '../audio';
import { gridToWorld, MAP_LAYOUTS, MapLayoutDef, worldToGrid } from './MapLayouts';

export interface ActiveBomb {
  owner: TeamId;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  x: number;
  y: number;
  blastRadius: number;
  damage: number;
  elapsed: number;
  flightTime: number;
  fuseTime: number;
  lastTickStep: number;
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
  ring: Phaser.GameObjects.Graphics;
}

export interface SolidPillar {
  col: number;
  row: number;
  x: number;
  y: number;
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
}

export interface DestructibleProp {
  kind: 'crate' | 'barrel';
  col: number;
  row: number;
  x: number;
  y: number;
  radius: number;
  hp: number;
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
}

export interface BouncePad {
  x: number;
  y: number;
  radius: number;
  dirX: number;
  dirY: number;
  cooldown: number;
  sprite: Phaser.GameObjects.Sprite;
}

export interface PortalPad {
  pairId: number;
  x: number;
  y: number;
  radius: number;
  sprite: Phaser.GameObjects.Sprite;
  ring: Phaser.GameObjects.Graphics;
}

export interface BoostTile {
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  halfW: number;
  halfH: number;
}

export interface SpikeTrap {
  x: number;
  y: number;
  radius: number;
  phaseTimer: number;
  state: 'safe' | 'warn' | 'active';
  sprite: Phaser.GameObjects.Sprite;
  warnGfx: Phaser.GameObjects.Graphics;
}

export interface SupplyPickup {
  x: number;
  y: number;
  type: SupplyType;
  life: number;
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
  glow: Phaser.GameObjects.Graphics;
  tag: Phaser.GameObjects.Text;
}

export interface FallingHazard {
  x: number;
  y: number;
  radius: number;
  warnTimer: number;
  maxWarnTimer: number;
  landed: boolean;
  stayTimer: number;
  warnGfx: Phaser.GameObjects.Graphics;
  sprite: Phaser.GameObjects.Sprite | null;
  shadow: Phaser.GameObjects.Ellipse | null;
}

export interface LaserHazard {
  axis: 'horizontal' | 'vertical';
  pos: number;
  speed: number;
  warnTimer: number;
  activeTimer: number;
  activated: boolean;
  graphics: Phaser.GameObjects.Graphics;
}

export interface EnergyCoreState {
  x: number;
  y: number;
  carrier: TeamId | 0;
  respawnTimer: number;
  pickupCooldown: number;
  dropBounceTimer: number;
  dropStartX: number;
  dropStartY: number;
  dropTargetX: number;
  dropTargetY: number;
  active: boolean;
  sprite: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Ellipse;
  halo: Phaser.GameObjects.Graphics;
  guideLine: Phaser.GameObjects.Graphics;
}

export interface ArenaCallbacks {
  onScore: (team: TeamId) => void;
  onEventBanner: (text: string, color: string) => void;
  onFloatingText: (x: number, y: number, text: string, color: string) => void;
  onHitStop: (ms: number) => void;
  onScreenShake: (intensity: number, duration: number) => void;
  onPlayerKo?: (player: Player) => void;
}

const PICKUP_META: Record<SupplyType, { tag: string; color: number; hex: string }> = {
  bomb: { tag: '+1弹', color: 0xffa834, hex: '#ffc966' },
  blast: { tag: '爆+', color: 0xff5247, hex: '#ff8a7a' },
  speed: { tag: '疾风', color: 0xffe44d, hex: '#fff080' },
  shield: { tag: '护盾', color: 0x45f3ff, hex: '#8ef9ff' },
  blade: { tag: '狂刃', color: 0xd966ff, hex: '#eb9eff' },
};

export class ArenaSystem {
  private scene: Phaser.Scene;
  private audio: AudioManager;
  private cb: ArenaCallbacks;

  public mapDef!: MapLayoutDef;
  public threeFaction = false;
  public readonly greenBaseWidth = 224;
  public readonly greenBaseHeight = 86;
  public pillars: SolidPillar[] = [];
  public bombs: ActiveBomb[] = [];
  public props: DestructibleProp[] = [];
  public bouncePads: BouncePad[] = [];
  public portals: PortalPad[] = [];
  public boostTiles: BoostTile[] = [];
  public spikeTraps: SpikeTrap[] = [];
  public supplies: SupplyPickup[] = [];
  public fallingHazards: FallingHazard[] = [];
  public lasers: LaserHazard[] = [];
  public core!: EnergyCoreState;

  // 0 = open, 1 = indestructible pillar, 2 = destructible crate/barrel
  private occupancy: number[][] = [];
  private boostAnimGfx!: Phaser.GameObjects.Graphics;

  public eventTimer = 9.0;
  public supplyTimer = 5.0;
  private eventIndex = 0;

  public readonly centerX = (ARENA.PLAY_LEFT + ARENA.PLAY_RIGHT) / 2;
  public readonly centerY = (ARENA.PLAY_TOP + ARENA.PLAY_BOTTOM) / 2;

  constructor(scene: Phaser.Scene, audio: AudioManager, cb: ArenaCallbacks) {
    this.scene = scene;
    this.audio = audio;
    this.cb = cb;
    this.resetOccupancy();
  }

  public getBaseHomePos(team: TeamId): { x: number; y: number } {
    if (team === 1) {
      return { x: ARENA.PLAY_LEFT + 6 + ARENA.BASE_WIDTH / 2, y: this.centerY };
    }
    if (team === 2) {
      return { x: ARENA.PLAY_RIGHT - 6 - ARENA.BASE_WIDTH / 2, y: this.centerY };
    }
    return { x: this.centerX, y: ARENA.PLAY_BOTTOM - 6 - this.greenBaseHeight / 2 };
  }

  private resetOccupancy(): void {
    this.occupancy = Array.from({ length: ARENA.GRID_ROWS }, () =>
      Array.from({ length: ARENA.GRID_COLS }, () => 0),
    );
  }

  public buildArena(mapId: ConcreteMapId, threeFaction = false): void {
    this.mapDef = MAP_LAYOUTS[mapId];
    this.threeFaction = threeFaction;
    this.resetOccupancy();

    const cx = this.centerX;
    const cy = this.centerY;
    const pl = ARENA.PLAY_LEFT;
    const pr = ARENA.PLAY_RIGHT;
    const pt = ARENA.PLAY_TOP;
    const pb = ARENA.PLAY_BOTTOM;
    const pw = pr - pl;
    const ph = pb - pt;

    // 0. Deep atmospheric colosseum abyss background
    const bg = this.scene.add.graphics().setDepth(0);
    bg.fillStyle(0x090d1a, 1);
    bg.fillRect(0, 0, ARENA.WIDTH, ARENA.HEIGHT);
    bg.fillStyle(0xff384c, 0.08);
    bg.fillEllipse(160, cy, 380, 520);
    bg.fillStyle(0x26b7ff, 0.08);
    bg.fillEllipse(ARENA.WIDTH - 160, cy, 380, 520);
    if (threeFaction) {
      bg.fillStyle(0x22e67a, 0.09);
      bg.fillEllipse(cx, pb - 20, 440, 200);
    }

    // 1. Foreshortened 2.5D tiled metallic arena floor
    this.scene.add
      .tileSprite(cx, cy, pw, ph, 'arena_floor')
      .setTileScale(0.22, 0.17)
      .setTint(this.mapDef.floorTint)
      .setDepth(2);

    // 2. 2.5D Colosseum Walls, Extruded Front Slab, & Grid Floor Markings
    const arch = this.scene.add.graphics().setDepth(4);

    // --- 3D NORTH BACK WALL ---
    const wallTopY = 54;
    const wallRimH = 12;
    const wallFaceY = wallTopY + wallRimH;
    const wallFaceH = pt - wallFaceY; // 32px back wall facade

    arch.fillStyle(0x283554, 1);
    arch.fillRect(pl - 20, wallTopY, pw + 40, wallRimH);
    arch.lineStyle(2, this.mapDef.accentColor, 0.72);
    arch.strokeRect(pl - 20, wallTopY, pw + 40, wallRimH);

    arch.fillStyle(0x161f36, 1);
    arch.fillRect(pl, wallFaceY, pw, wallFaceH);

    for (let x = pl + 84; x < pr - 40; x += 124) {
      arch.fillStyle(0x202d4a, 1);
      arch.fillRect(x - 8, wallFaceY, 16, wallFaceH);
      arch.fillStyle(0x0d1324, 0.8);
      arch.fillRect(x + 8, wallFaceY, 3, wallFaceH);
    }

    arch.fillStyle(0xff4757, 0.85);
    arch.fillRect(pl + 12, wallFaceY + 8, pw / 2 - 80, 4);
    arch.fillStyle(0x2ec4ff, 0.85);
    arch.fillRect(cx + 68, wallFaceY + 8, pw / 2 - 80, 4);

    // Cast shadow from north wall
    arch.fillStyle(0x050814, 0.36);
    arch.fillRect(pl, pt, pw, 12);

    // --- 3D WEST & EAST SIDE PARAPET WALLS ---
    arch.fillStyle(0x222d48, 1);
    arch.fillRect(pl - 20, wallTopY + wallRimH, 20, ph + 40);
    arch.fillStyle(0x131a2e, 1);
    arch.fillRect(pl - 8, pt, 8, ph);
    arch.fillStyle(0xff4757, 0.8);
    arch.fillRect(pl - 14, pt + 16, 4, ph - 32);

    arch.fillStyle(0x222d48, 1);
    arch.fillRect(pr, wallTopY + wallRimH, 20, ph + 40);
    arch.fillStyle(0x131a2e, 1);
    arch.fillRect(pr, pt, 8, ph);
    arch.fillStyle(0x2ec4ff, 0.8);
    arch.fillRect(pr + 10, pt + 16, 4, ph - 32);

    // --- 3D SOUTH FRONT CUTAWAY SLAB ---
    arch.fillStyle(0x36486e, 1);
    arch.fillRect(pl - 20, pb, pw + 40, 6);
    arch.fillStyle(0x141c32, 1);
    arch.fillRect(pl - 20, pb + 6, pw + 40, 22);
    arch.fillStyle(0xff4757, 0.7);
    arch.fillRect(pl, pb + 14, 220, 3);
    arch.fillStyle(0x2ec4ff, 0.7);
    arch.fillRect(pr - 220, pb + 14, 220, 3);
    arch.fillStyle(threeFaction ? 0x22e67a : this.mapDef.accentColor, 0.85);
    arch.fillRect(cx - 120, pb + 14, 240, 3);

    arch.lineStyle(2, this.mapDef.accentColor, 0.5);
    arch.strokeRect(pl, pt, pw, ph);

    // --- TACTICAL 19x11 GRID LINES & TEAM ZONES ---
    const floorG = this.scene.add.graphics().setDepth(6);

    // Subtle team territory tints
    floorG.fillStyle(0xff384c, 0.06);
    floorG.fillRect(pl, pt, ARENA.TILE_W * 2.5, ph);
    floorG.fillStyle(0x26b7ff, 0.06);
    floorG.fillRect(pr - ARENA.TILE_W * 2.5, pt, ARENA.TILE_W * 2.5, ph);
    if (threeFaction) {
      floorG.fillStyle(0x22e67a, 0.07);
      floorG.fillRect(cx - this.greenBaseWidth / 2 - 24, pb - ARENA.TILE_H * 2.1, this.greenBaseWidth + 48, ARENA.TILE_H * 2.1);
    }

    // Crisp subtle checkerboard / grid lines for classic bomb-arena readability
    floorG.lineStyle(1, 0x7aa2e8, 0.13);
    for (let c = 1; c < ARENA.GRID_COLS; c++) {
      const gx = pl + c * ARENA.TILE_W;
      floorG.lineBetween(gx, pt, gx, pb);
    }
    for (let r = 1; r < ARENA.GRID_ROWS; r++) {
      const gy = pt + r * ARENA.TILE_H;
      floorG.lineBetween(pl, gy, pr, gy);
    }

    // Center foreshortened elliptical energy core pedestal
    const pedRx = 46;
    const pedRy = pedRx * ARENA.PERSP_Y;
    floorG.fillStyle(0x0b1224, 0.85);
    floorG.fillEllipse(cx, cy + 3, (pedRx + 5) * 2, (pedRy + 4) * 2);
    floorG.fillStyle(0x182542, 0.94);
    floorG.fillEllipse(cx, cy, pedRx * 2, pedRy * 2);
    floorG.lineStyle(3.2, 0xffd24c, 0.92);
    floorG.strokeEllipse(cx, cy, pedRx * 2, pedRy * 2);
    floorG.lineStyle(2, 0x45f3ff, 0.78);
    floorG.strokeEllipse(cx, cy, pedRx * 1.4, pedRy * 1.4);

    // Red Team Base (Left, cols 0..1)
    const baseY = cy - ARENA.BASE_HEIGHT / 2;
    const leftBaseX = pl + 6;
    floorG.fillStyle(0xff384c, 0.2);
    floorG.fillRoundedRect(leftBaseX, baseY, ARENA.BASE_WIDTH, ARENA.BASE_HEIGHT, 12);
    floorG.lineStyle(3, 0xff5263, 0.95);
    floorG.strokeRoundedRect(leftBaseX, baseY, ARENA.BASE_WIDTH, ARENA.BASE_HEIGHT, 12);
    floorG.lineStyle(1.2, 0xffb3ba, 0.5);
    floorG.strokeRoundedRect(leftBaseX + 6, baseY + 6, ARENA.BASE_WIDTH - 12, ARENA.BASE_HEIGHT - 12, 8);
    this.drawBasePylons(floorG, leftBaseX, baseY, ARENA.BASE_WIDTH, ARENA.BASE_HEIGHT, 0xff4757);

    // Blue Team Base (Right, cols 17..18)
    const rightBaseX = pr - ARENA.BASE_WIDTH - 6;
    floorG.fillStyle(0x2ec4ff, 0.2);
    floorG.fillRoundedRect(rightBaseX, baseY, ARENA.BASE_WIDTH, ARENA.BASE_HEIGHT, 12);
    floorG.lineStyle(3, 0x38d0ff, 0.95);
    floorG.strokeRoundedRect(rightBaseX, baseY, ARENA.BASE_WIDTH, ARENA.BASE_HEIGHT, 12);
    floorG.lineStyle(1.2, 0xb8f0ff, 0.5);
    floorG.strokeRoundedRect(rightBaseX + 6, baseY + 6, ARENA.BASE_WIDTH - 12, ARENA.BASE_HEIGHT - 12, 8);
    this.drawBasePylons(floorG, rightBaseX, baseY, ARENA.BASE_WIDTH, ARENA.BASE_HEIGHT, 0x2ec4ff);

    this.scene.add
      .text(leftBaseX + ARENA.BASE_WIDTH / 2, cy, '红队基地\n送回得分', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffb0b8',
        align: 'center',
        stroke: '#160a14',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(8);

    this.scene.add
      .text(rightBaseX + ARENA.BASE_WIDTH / 2, cy, '蓝队基地\n送回得分', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#9ee8ff',
        align: 'center',
        stroke: '#09182c',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(8);

    // Green Team Base (Bottom-Center, 3-Faction mode)
    if (threeFaction) {
      const gx = cx - this.greenBaseWidth / 2;
      const gy = pb - this.greenBaseHeight - 6;
      floorG.fillStyle(0x22e67a, 0.22);
      floorG.fillRoundedRect(gx, gy, this.greenBaseWidth, this.greenBaseHeight, 12);
      floorG.lineStyle(3, 0x3aff92, 0.95);
      floorG.strokeRoundedRect(gx, gy, this.greenBaseWidth, this.greenBaseHeight, 12);
      floorG.lineStyle(1.2, 0xb8ffd7, 0.55);
      floorG.strokeRoundedRect(gx + 6, gy + 6, this.greenBaseWidth - 12, this.greenBaseHeight - 12, 8);
      this.drawBasePylons(floorG, gx, gy, this.greenBaseWidth, this.greenBaseHeight, 0x22e67a);

      this.scene.add
        .text(cx, gy + this.greenBaseHeight / 2, '绿队基地 · 送回得分', {
          fontFamily: FONT_FAMILY,
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#a3ffc9',
          align: 'center',
          stroke: '#062012',
          strokeThickness: 4,
        })
        .setOrigin(0.5)
        .setDepth(8);
    }

    this.boostAnimGfx = this.scene.add.graphics().setDepth(28);

    // 3. Populate 19x11 Grid from MapLayoutDef
    this.populateFromLayout(floorG);

    // 4. Floating 2.5D Energy Core at center
    const coreHalo = this.scene.add.graphics().setDepth(45);
    const coreShadow = this.scene.add.ellipse(cx, cy + 3, 32, 14, 0x050814, 0.5).setDepth(44);
    const coreSprite = this.scene.add
      .sprite(cx, cy - 12, 'energy_core')
      .setOrigin(0.5, 0.55)
      .setScale(0.135)
      .setDepth(100 + Math.round(cy));
    const guideLine = this.scene.add.graphics().setDepth(46);
    this.core = {
      x: cx,
      y: cy,
      carrier: 0,
      respawnTimer: 0,
      pickupCooldown: 0,
      dropBounceTimer: 0,
      dropStartX: cx,
      dropStartY: cy,
      dropTargetX: cx,
      dropTargetY: cy,
      active: true,
      sprite: coreSprite,
      shadow: coreShadow,
      halo: coreHalo,
      guideLine,
    };
  }

  private isGreenBaseSafeCell(col: number, row: number): boolean {
    if (!this.threeFaction) return false;
    // Clear Green Base interior (cols 7..11, rows 9..10) and north exit (col 9, row 8)
    if (row >= 9 && col >= 7 && col <= 11) return true;
    if (row === 8 && col === 9) return true;
    return false;
  }

  private populateFromLayout(floorG: Phaser.GameObjects.Graphics): void {
    let spikeIdx = 0;
    for (let row = 0; row < ARENA.GRID_ROWS; row++) {
      const rowStr = this.mapDef.rows[row] ?? '';
      for (let col = 0; col < ARENA.GRID_COLS; col++) {
        if (this.isGreenBaseSafeCell(col, row)) continue;
        const ch = rowStr[col] ?? '.';
        const { x, y } = gridToWorld(col, row);

        if (ch === '#') {
          this.spawnPillar(col, row, x, y);
        } else if (ch === 'C') {
          this.spawnPropAtCell('crate', col, row);
        } else if (ch === 'B') {
          this.spawnPropAtCell('barrel', col, row);
        } else if (ch === 'P') {
          const dx = this.centerX - x;
          const dy = this.centerY - y;
          const mag = Math.hypot(dx, dy) || 1;
          this.spawnBouncePad(floorG, x, y, dx / mag, dy / mag);
        } else if (ch === 'S') {
          this.spawnSpikeTrap(x, y, spikeIdx * 2.5);
          spikeIdx++;
        } else if (ch === '1' || ch === '2') {
          this.spawnPortalPad(ch === '1' ? 1 : 2, x, y);
        } else if (ch === '>' || ch === '<') {
          const dirX = ch === '>' ? 1 : -1;
          this.boostTiles.push({
            x,
            y,
            dirX,
            dirY: 0,
            halfW: ARENA.TILE_W * 0.46,
            halfH: ARENA.TILE_H * 0.44,
          });
        } else if (ch === 'M') {
          this.spawnPickupAt(x, y, 'bomb', 999);
        }
      }
    }
  }

  private spawnPillar(col: number, row: number, x: number, y: number): void {
    this.occupancy[row][col] = 1;
    const shadow = this.scene.add.ellipse(x, y + 6, 54, 24, 0x040712, 0.55).setDepth(39);
    const sprite = this.scene.add
      .sprite(x, y + 10, 'cyber_pillar')
      .setOrigin(0.5, 0.72)
      .setScale(0.245)
      .setDepth(100 + Math.round(y));
    this.pillars.push({ col, row, x, y, sprite, shadow });
  }

  public spawnPropAtCell(kind: 'crate' | 'barrel', col: number, row: number): boolean {
    if (row < 0 || row >= ARENA.GRID_ROWS || col < 0 || col >= ARENA.GRID_COLS) return false;
    if (this.occupancy[row][col] !== 0) return false;
    const { x, y } = gridToWorld(col, row);
    this.occupancy[row][col] = 2;

    const shadow = this.scene.add
      .ellipse(x, y + 5, kind === 'crate' ? 48 : 36, kind === 'crate' ? 22 : 16, 0x050814, 0.48)
      .setDepth(40);
    const key = kind === 'crate' ? 'cover_crate' : 'oil_barrel';
    const scale = kind === 'crate' ? 0.122 : 0.132;
    const sprite = this.scene.add
      .sprite(x, y + 8, key)
      .setOrigin(0.5, 0.78)
      .setScale(scale)
      .setDepth(100 + Math.round(y));

    this.props.push({
      kind,
      col,
      row,
      x,
      y,
      radius: kind === 'crate' ? 24 : 20,
      hp: kind === 'crate' ? 40 : 20,
      sprite,
      shadow,
    });
    return true;
  }

  private spawnBouncePad(
    floorG: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    dirX: number,
    dirY: number,
  ): void {
    const ang = Math.atan2(dirY, dirX);
    const ax = x + dirX * 28;
    const ay = y + dirY * 28 * ARENA.PERSP_Y;
    floorG.lineStyle(2.5, 0xff62e0, 0.65);
    floorG.lineBetween(x + dirX * 14, y + dirY * 14 * ARENA.PERSP_Y, ax, ay);
    floorG.fillStyle(0xffe44d, 0.85);
    floorG.fillTriangle(
      ax + Math.cos(ang) * 7,
      ay + Math.sin(ang) * 7 * ARENA.PERSP_Y,
      ax + Math.cos(ang + 2.4) * 5,
      ay + Math.sin(ang + 2.4) * 5 * ARENA.PERSP_Y,
      ax + Math.cos(ang - 2.4) * 5,
      ay + Math.sin(ang - 2.4) * 5 * ARENA.PERSP_Y,
    );

    const sp = this.scene.add.sprite(x, y, 'bounce_pad').setOrigin(0.5, 0.56).setScale(0.125).setDepth(32);
    this.bouncePads.push({ x, y, radius: 22, dirX, dirY, cooldown: 0, sprite: sp });
  }

  private spawnSpikeTrap(x: number, y: number, phase: number): void {
    const warnGfx = this.scene.add.graphics().setDepth(30);
    const sp = this.scene.add.sprite(x, y, 'spike_trap', 0).setOrigin(0.5, 0.65).setScale(0.145).setDepth(34);
    this.spikeTraps.push({
      x,
      y,
      radius: 21,
      phaseTimer: phase,
      state: 'safe',
      sprite: sp,
      warnGfx,
    });
  }

  private spawnPortalPad(pairId: number, x: number, y: number): void {
    const ring = this.scene.add.graphics().setDepth(31);
    const sp = this.scene.add.sprite(x, y, 'portal_pad').setOrigin(0.5, 0.54).setScale(0.2).setDepth(33);
    this.portals.push({ pairId, x, y, radius: 21, sprite: sp, ring });
  }

  private drawBasePylons(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    w: number,
    h: number,
    color: number,
  ): void {
    const corners: Array<[number, number]> = [
      [x + 6, y + 6],
      [x + w - 6, y + 6],
      [x + 6, y + h - 6],
      [x + w - 6, y + h - 6],
    ];
    for (const [px, py] of corners) {
      g.fillStyle(0x0b1020, 0.7);
      g.fillEllipse(px, py + 2, 13, 7);
      g.fillStyle(0x283554, 1);
      g.fillRect(px - 3, py - 10, 6, 12);
      g.fillStyle(color, 1);
      g.fillCircle(px, py - 10, 3.8);
    }
  }

  // Throw a bomb — ALWAYS arcs to a distant zone (can fly OVER grid pillars!)
  public throwBomb(player: Player): boolean {
    if (!player.alive || player.isStunned || player.bombs <= 0 || player.bombCooldown > 0) {
      return false;
    }
    player.bombs--;
    player.bombCooldown = 0.38;
    player.attackLockTimer = 0.16;

    const fx = Math.cos(player.facingAngle);
    const fy = Math.sin(player.facingAngle);

    let targetX = Phaser.Math.Clamp(
      player.x + fx * ARENA.BOMB_THROW_DIST,
      ARENA.PLAY_LEFT + 26,
      ARENA.PLAY_RIGHT - 26,
    );
    let targetY = Phaser.Math.Clamp(
      player.y + fy * ARENA.BOMB_THROW_DIST,
      ARENA.PLAY_TOP + 22,
      ARENA.PLAY_BOTTOM - 22,
    );

    const dist = Math.hypot(targetX - player.x, targetY - player.y);
    if (dist < ARENA.BOMB_MIN_DIST) {
      const reflectX = targetX <= ARENA.PLAY_LEFT + 30 || targetX >= ARENA.PLAY_RIGHT - 30 ? -fx : fx;
      const reflectY = targetY <= ARENA.PLAY_TOP + 26 || targetY >= ARENA.PLAY_BOTTOM - 26 ? -fy : fy;
      const rem = ARENA.BOMB_THROW_DIST - dist;
      targetX = Phaser.Math.Clamp(targetX + reflectX * rem, ARENA.PLAY_LEFT + 26, ARENA.PLAY_RIGHT - 26);
      targetY = Phaser.Math.Clamp(targetY + reflectY * rem, ARENA.PLAY_TOP + 22, ARENA.PLAY_BOTTOM - 22);
    }

    const ring = this.scene.add.graphics().setDepth(45);
    const shadow = this.scene.add.ellipse(player.x, player.y + 3, 20, 10, 0x050814, 0.48).setDepth(46);
    const sprite = this.scene.add
      .sprite(player.x, player.y - 20, 'bomb')
      .setScale(0.12)
      .setDepth(100 + Math.round(player.y) + 8);

    this.bombs.push({
      owner: player.id,
      startX: player.x,
      startY: player.y,
      targetX,
      targetY,
      x: player.x,
      y: player.y,
      blastRadius: player.currentBlastRadius,
      damage: player.currentBombDamage,
      elapsed: 0,
      flightTime: ARENA.BOMB_FLIGHT_TIME,
      fuseTime: ARENA.BOMB_FUSE_TIME,
      lastTickStep: -1,
      sprite,
      shadow,
      ring,
    });

    this.audio.play('sfx_throw', 0.65);
    return true;
  }

  public update(dt: number, timeSec: number, players: Player[]): void {
    this.updateBombs(dt, timeSec, players);
    this.updateBouncePads(dt, players);
    this.updatePortals(timeSec, players);
    this.updateBoostLanes(timeSec, players);
    this.updateSpikeTraps(dt, timeSec, players);
    this.updateSupplies(dt, timeSec, players);
    this.updateFallingHazards(dt, players);
    this.updateLasers(dt, players);
    this.updateCore(dt, timeSec, players);
    this.resolveGridCollisions(players);

    // Periodic bomb & power-up pickup drops across open tiles
    this.supplyTimer -= dt;
    if (this.supplyTimer <= 0) {
      this.supplyTimer = 5.2;
      if (this.supplies.length < 5) {
        const someoneEmpty = players.some((p) => p.alive && p.bombs === 0);
        const type: SupplyType = someoneEmpty && Math.random() < 0.58 ? 'bomb' : this.rollPickupType();
        this.spawnRandomPickup(type);
      }
    }

    this.eventTimer -= dt;
    if (this.eventTimer <= 0) {
      this.eventTimer = 10.5;
      this.triggerStageEvent();
    }
  }

  private rollPickupType(): SupplyType {
    const r = Math.random();
    if (r < 0.44) return 'bomb';
    if (r < 0.6) return 'blast';
    if (r < 0.74) return 'speed';
    if (r < 0.87) return 'shield';
    return 'blade';
  }

  private updateBombs(dt: number, timeSec: number, players: Player[]): void {
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.elapsed += dt;
      b.ring.clear();
      const teamCol = b.owner === 1 ? 0xff4757 : b.owner === 2 ? 0x2ec4ff : 0x22e67a;

      if (b.elapsed < b.flightTime) {
        const t = b.elapsed / b.flightTime;
        b.x = Phaser.Math.Linear(b.startX, b.targetX, t);
        b.y = Phaser.Math.Linear(b.startY, b.targetY, t);
        const arcH = Math.sin(t * Math.PI) * 112 + 12;
        b.sprite.setPosition(b.x, b.y - arcH);
        b.sprite.setScale(0.115 + Math.sin(t * Math.PI) * 0.06);
        b.sprite.setRotation(b.elapsed * 9);
        b.sprite.setDepth(600 + Math.round(b.y)); // arcs visually above pillars!
        b.shadow.setPosition(b.x, b.y + 3);
        b.shadow.setScale(Math.max(0.45, 1 - Math.sin(t * Math.PI) * 0.45));

        const r = 16 + t * (b.blastRadius * 0.45);
        b.ring.fillStyle(teamCol, 0.14);
        b.ring.fillEllipse(b.targetX, b.targetY, r * 2, r * 2 * ARENA.PERSP_Y);
        b.ring.lineStyle(2.5, teamCol, 0.88);
        b.ring.strokeEllipse(b.targetX, b.targetY, r * 2, r * 2 * ARENA.PERSP_Y);
      } else {
        b.x = b.targetX;
        b.y = b.targetY;
        const fuseProgress = (b.elapsed - b.flightTime) / b.fuseTime;
        const tickStep = Math.floor(fuseProgress * 3);
        if (tickStep > b.lastTickStep && tickStep < 3) {
          b.lastTickStep = tickStep;
          this.audio.play('sfx_tick', 0.55, 1 + tickStep * 0.22);
        }

        const pulse = 1 + Math.sin(timeSec * 42) * 0.15;
        b.sprite.setPosition(b.x, b.y - 10);
        b.sprite.setScale(0.135 * pulse);
        b.sprite.setRotation(0);
        b.sprite.setDepth(100 + Math.round(b.y) + 4);
        b.shadow.setPosition(b.x, b.y + 3).setScale(1);

        const r = b.blastRadius * (0.48 + 0.52 * Math.min(1, fuseProgress));
        b.ring.fillStyle(0xff6b26, 0.18 + fuseProgress * 0.18);
        b.ring.fillEllipse(b.targetX, b.targetY, r * 2, r * 2 * ARENA.PERSP_Y);
        b.ring.lineStyle(3, 0xffe44d, 0.96);
        b.ring.strokeEllipse(b.targetX, b.targetY, r * 2, r * 2 * ARENA.PERSP_Y);

        if (fuseProgress >= 0.4 && Math.floor(timeSec * 22) % 2 === 0) {
          b.sprite.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
        } else {
          b.sprite.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
        }

        if (b.elapsed >= b.flightTime + b.fuseTime) {
          b.sprite.destroy();
          b.shadow.destroy();
          b.ring.destroy();
          this.bombs.splice(i, 1);
          this.detonateExplosion(b.targetX, b.targetY, b.blastRadius, b.damage, ARENA.BOMB_KNOCKBACK, players);
        }
      }
    }
  }

  public detonateExplosion(
    x: number,
    y: number,
    radius: number,
    damage: number,
    knockForce: number,
    players: Player[],
  ): void {
    this.audio.play('sfx_explosion', 0.85);
    this.cb.onScreenShake(0.012, 165);
    this.cb.onHitStop(32);

    const ring = this.scene.add
      .ellipse(x, y, 40, 40 * ARENA.PERSP_Y, 0xff6b26, 0.3)
      .setStrokeStyle(7, 0xffe44d, 1)
      .setDepth(52);
    this.scene.tweens.add({
      targets: ring,
      scaleX: (radius * 2.15) / 40,
      scaleY: (radius * 2.15) / 40,
      alpha: 0,
      duration: 260,
      ease: 'Quad.Out',
      onComplete: () => ring.destroy(),
    });

    const flash = this.scene.add.circle(x, y - 12, radius * 0.68, 0xfff8b5, 0.94).setDepth(760);
    this.scene.tweens.add({
      targets: flash,
      scale: 1.35,
      alpha: 0,
      duration: 200,
      ease: 'Cubic.Out',
      onComplete: () => flash.destroy(),
    });

    const colors = [0xff4d2e, 0xffae26, 0xfff078, 0xffffff, 0x455375];
    for (let k = 0; k < 16; k++) {
      const ang = (Math.PI * 2 * k) / 16 + Phaser.Math.FloatBetween(-0.2, 0.2);
      const spd = Phaser.Math.Between(80, 210);
      const sz = Phaser.Math.Between(5, 11);
      const p = this.scene.add.circle(x, y - 10, sz * 0.55, colors[k % colors.length], 1).setDepth(762);
      this.scene.tweens.add({
        targets: p,
        x: x + Math.cos(ang) * spd * 0.45,
        y: y - 18 + Math.sin(ang) * spd * 0.34 - Phaser.Math.Between(14, 42),
        alpha: 0,
        scale: 0.2,
        duration: Phaser.Math.Between(220, 390),
        ease: 'Quad.Out',
        onComplete: () => p.destroy(),
      });
    }

    // Affect players
    for (const pl of players) {
      if (!pl.alive) continue;
      const dx = pl.x - x;
      const dy = pl.y - y;
      const d = Math.hypot(dx, dy);
      if (d <= radius + pl.radius) {
        const falloff = Phaser.Math.Clamp(1 - d / (radius + pl.radius + 28), 0.45, 1);
        const dirX = d > 1 ? dx / d : Math.cos(pl.facingAngle + Math.PI);
        const dirY = d > 1 ? dy / d : Math.sin(pl.facingAngle + Math.PI);
        const dmg = Math.round(damage * falloff);
        const wasCarrying = pl.carryingCore;
        const res = pl.takeDamage(dmg, dirX, dirY, knockForce * falloff);
        if (res.damaged) {
          this.cb.onFloatingText(pl.x, pl.y - 68, `-${dmg}`, '#ff9447');
          if (wasCarrying) {
            this.dropCore(pl, res.killed ? 0 : dirX, res.killed ? 0 : dirY, res.killed);
          }
          if (res.killed) {
            this.cb.onPlayerKo?.(pl);
          }
        } else if (res.blockedByShield) {
          this.cb.onFloatingText(pl.x, pl.y - 68, '护盾抵挡!', '#62f6ff');
        }
      }
    }

    // Affect destructible crates & chain-detonate oil barrels!
    const chainBarrels: Array<{ x: number; y: number }> = [];
    for (let i = this.props.length - 1; i >= 0; i--) {
      const prop = this.props[i];
      const d = Math.hypot(prop.x - x, prop.y - y);
      if (d <= radius + prop.radius) {
        prop.hp -= damage;
        if (prop.hp <= 0) {
          this.destroyPropAtIndex(i, chainBarrels);
        }
      }
    }

    for (const cb of chainBarrels) {
      this.scene.time.delayedCall(90, () => {
        if (this.scene.sys.isActive()) {
          this.detonateExplosion(
            cb.x,
            cb.y,
            ARENA.BOMB_BLAST_RADIUS * 1.15,
            45,
            ARENA.BOMB_KNOCKBACK * 1.08,
            players,
          );
        }
      });
    }
  }

  private destroyPropAtIndex(index: number, chainBarrels: Array<{ x: number; y: number }>): void {
    const prop = this.props[index];
    const px = prop.x;
    const py = prop.y;
    const isBarrel = prop.kind === 'barrel';

    if (this.occupancy[prop.row]?.[prop.col] === 2) {
      this.occupancy[prop.row][prop.col] = 0;
    }

    prop.sprite.destroy();
    prop.shadow.destroy();
    this.props.splice(index, 1);
    this.spawnPropDebris(px, py, isBarrel ? 0xff4757 : 0xe8973e);

    if (isBarrel) {
      chainBarrels.push({ x: px, y: py });
    } else {
      this.audio.play('sfx_break', 0.65);
      // 68% chance a broken crate drops a Bomb or Power-Up right on that tile!
      if (Math.random() < 0.68 && this.supplies.length < 7) {
        this.spawnPickupAt(px, py, this.rollPickupType(), 18);
      }
    }
  }

  public damagePropsInArc(
    originX: number,
    originY: number,
    facingAngle: number,
    range: number,
    halfArcRad: number,
    damage: number,
    players: Player[],
  ): void {
    const chainBarrels: Array<{ x: number; y: number }> = [];
    for (let i = this.props.length - 1; i >= 0; i--) {
      const prop = this.props[i];
      const dx = prop.x - originX;
      const dy = prop.y - originY;
      const dist = Math.hypot(dx, dy);
      if (dist > range + prop.radius) continue;
      const diff = Math.abs(Phaser.Math.Angle.Wrap(Math.atan2(dy, dx) - facingAngle));
      if (diff <= halfArcRad + 0.35) {
        prop.hp -= damage;
        prop.sprite.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
        this.scene.time.delayedCall(80, () => {
          if (prop.sprite.active) {
            prop.sprite.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
          }
        });
        if (prop.hp <= 0) {
          this.destroyPropAtIndex(i, chainBarrels);
        }
      }
    }

    for (const cb of chainBarrels) {
      this.detonateExplosion(cb.x, cb.y, ARENA.BOMB_BLAST_RADIUS * 1.1, 45, ARENA.BOMB_KNOCKBACK * 1.05, players);
    }
  }

  private spawnPropDebris(x: number, y: number, color: number): void {
    for (let i = 0; i < 9; i++) {
      const ang = (Math.PI * 2 * i) / 9 + Phaser.Math.FloatBetween(-0.3, 0.3);
      const r = this.scene.add.rectangle(x, y - 12, 7, 7, color, 1).setDepth(755);
      this.scene.tweens.add({
        targets: r,
        x: x + Math.cos(ang) * Phaser.Math.Between(28, 65),
        y: y - 12 + Math.sin(ang) * Phaser.Math.Between(20, 52) - Phaser.Math.Between(10, 26),
        angle: Phaser.Math.Between(-180, 180),
        alpha: 0,
        duration: 300,
        onComplete: () => r.destroy(),
      });
    }
  }

  private updateBouncePads(dt: number, players: Player[]): void {
    for (const pad of this.bouncePads) {
      pad.cooldown = Math.max(0, pad.cooldown - dt);
      if (pad.cooldown > 0) continue;

      for (const pl of players) {
        if (!pl.alive) continue;
        if (Math.hypot(pl.x - pad.x, pl.y - pad.y) <= pad.radius + pl.radius * 0.65) {
          pad.cooldown = 0.45;
          pl.bounceAirTimer = 0.45;
          pl.knockVx = pad.dirX * 640;
          pl.knockVy = pad.dirY * 640;
          this.audio.play('sfx_bounce', 0.7);
          this.cb.onFloatingText(pad.x, pad.y - 36, '弹射!', '#ffe44d');
          this.scene.tweens.add({
            targets: pad.sprite,
            scaleX: 0.165,
            scaleY: 0.165,
            duration: 90,
            yoyo: true,
          });
          const ring = this.scene.add
            .ellipse(pad.x, pad.y, 30, 30 * ARENA.PERSP_Y, 0xffe44d, 0.18)
            .setStrokeStyle(3.5, 0xff52d9, 1)
            .setDepth(45);
          this.scene.tweens.add({
            targets: ring,
            scaleX: 2.5,
            scaleY: 2.5,
            alpha: 0,
            duration: 240,
            onComplete: () => ring.destroy(),
          });
          break;
        }
      }
    }
  }

  private updatePortals(timeSec: number, players: Player[]): void {
    for (const portal of this.portals) {
      portal.ring.clear();
      const pulse = 19 + Math.sin(timeSec * 6 + portal.pairId * 2) * 3;
      const col = portal.pairId === 1 ? 0xc266ff : 0x38e8ff;
      portal.ring.lineStyle(2.5, col, 0.85);
      portal.ring.strokeEllipse(portal.x, portal.y, pulse * 2, pulse * 2 * ARENA.PERSP_Y);

      for (const pl of players) {
        if (!pl.alive || pl.portalCooldown > 0) continue;
        if (Math.hypot(pl.x - portal.x, pl.y - portal.y) <= portal.radius + pl.radius * 0.45) {
          const twin = this.portals.find((p) => p !== portal && p.pairId === portal.pairId);
          if (!twin) continue;

          this.spawnWarpFlash(portal.x, portal.y, col);
          pl.x = twin.x;
          pl.y = twin.y;
          pl.portalCooldown = 1.6;
          this.spawnWarpFlash(twin.x, twin.y, col);
          this.audio.play('sfx_dash', 0.65, 1.35);
          this.cb.onFloatingText(twin.x, twin.y - 54, '传送!', '#e099ff');
        }
      }
    }
  }

  private spawnWarpFlash(x: number, y: number, color: number): void {
    const ring = this.scene.add
      .ellipse(x, y, 24, 24 * ARENA.PERSP_Y, color, 0.35)
      .setStrokeStyle(4, 0xffffff, 1)
      .setDepth(60);
    this.scene.tweens.add({
      targets: ring,
      scaleX: 2.6,
      scaleY: 2.6,
      alpha: 0,
      duration: 240,
      onComplete: () => ring.destroy(),
    });
  }

  private updateBoostLanes(timeSec: number, players: Player[]): void {
    this.boostAnimGfx.clear();
    if (this.boostTiles.length === 0) return;

    const shift = (timeSec * 48) % 18;
    for (const bt of this.boostTiles) {
      // Glowing lane plate
      this.boostAnimGfx.fillStyle(0x132744, 0.72);
      this.boostAnimGfx.fillRoundedRect(
        bt.x - bt.halfW,
        bt.y - bt.halfH * 0.75,
        bt.halfW * 2,
        bt.halfH * 1.5,
        6,
      );
      this.boostAnimGfx.lineStyle(1.8, 0x38f2ff, 0.72);
      this.boostAnimGfx.strokeRoundedRect(
        bt.x - bt.halfW,
        bt.y - bt.halfH * 0.75,
        bt.halfW * 2,
        bt.halfH * 1.5,
        6,
      );

      // Animated neon chevrons
      this.boostAnimGfx.lineStyle(2.5, 0xffe44d, 0.9);
      for (let k = -1; k <= 1; k++) {
        const cx = bt.x + k * 16 + bt.dirX * (shift - 9) * 0.55;
        this.boostAnimGfx.beginPath();
        this.boostAnimGfx.moveTo(cx - bt.dirX * 5, bt.y - 9);
        this.boostAnimGfx.lineTo(cx + bt.dirX * 5, bt.y);
        this.boostAnimGfx.lineTo(cx - bt.dirX * 5, bt.y + 9);
        this.boostAnimGfx.strokePath();
      }

      for (const pl of players) {
        if (!pl.alive) continue;
        if (Math.abs(pl.x - bt.x) <= bt.halfW && Math.abs(pl.y - bt.y) <= bt.halfH) {
          if (pl.boostLaneTimer <= 0.1) {
            pl.knockVx += bt.dirX * 165;
          }
          pl.boostLaneTimer = 0.55;
        }
      }
    }
  }

  private updateSpikeTraps(dt: number, timeSec: number, players: Player[]): void {
    for (const trap of this.spikeTraps) {
      trap.phaseTimer = (trap.phaseTimer + dt) % 5.0;
      trap.warnGfx.clear();

      if (trap.phaseTimer < 2.6) {
        trap.state = 'safe';
        trap.sprite.setFrame(0);
      } else if (trap.phaseTimer < 3.5) {
        trap.state = 'warn';
        trap.sprite.setFrame(0);
        const blink = Math.floor(timeSec * 14) % 2 === 0 ? 0.36 : 0.14;
        trap.warnGfx.fillStyle(0xff3b3b, blink);
        trap.warnGfx.fillEllipse(trap.x, trap.y + 2, 56, 56 * ARENA.PERSP_Y);
        trap.warnGfx.lineStyle(2.5, 0xffe44d, 0.92);
        trap.warnGfx.strokeEllipse(trap.x, trap.y + 2, 56, 56 * ARENA.PERSP_Y);
      } else {
        trap.state = 'active';
        trap.sprite.setFrame(1);
        trap.warnGfx.lineStyle(2.5, 0xff4757, 0.85);
        trap.warnGfx.strokeEllipse(trap.x, trap.y + 2, 54, 54 * ARENA.PERSP_Y);

        for (const pl of players) {
          if (!pl.alive || pl.isInvulnerable || pl.bounceAirTimer > 0) continue;
          if (Math.hypot(pl.x - trap.x, pl.y - trap.y) <= trap.radius + pl.radius * 0.5) {
            const dx = pl.x - trap.x || 1;
            const dy = pl.y - trap.y || 0;
            const wasCarrying = pl.carryingCore;
            const res = pl.takeDamage(22, dx, dy, 420);
            if (res.damaged) {
              pl.invulnTimer = 0.55;
              this.audio.play('sfx_hit', 0.65);
              this.cb.onFloatingText(pl.x, pl.y - 68, '地刺 -22', '#ff5e6c');
              if (wasCarrying) {
                this.dropCore(pl, res.killed ? 0 : dx, res.killed ? 0 : dy, res.killed);
              }
              if (res.killed) {
                this.cb.onPlayerKo?.(pl);
              }
            }
          }
        }
      }
    }
  }

  private spawnRandomPickup(type: SupplyType): void {
    const cell = this.findRandomOpenCell(2, ARENA.GRID_COLS - 3);
    if (!cell) return;
    const { x, y } = gridToWorld(cell.col, cell.row);
    this.spawnPickupAt(x, y, type, 16);
  }

  public spawnPickupAt(x: number, y: number, type: SupplyType, life: number): void {
    if (this.supplies.some((s) => Math.hypot(s.x - x, s.y - y) < 34)) return;
    const meta = PICKUP_META[type];
    const glow = this.scene.add.graphics().setDepth(42);
    const shadow = this.scene.add.ellipse(x, y + 4, 30, 14, 0x050814, 0.45).setDepth(43);

    const spriteKey = type === 'bomb' ? 'bomb' : 'supply_crate';
    const scale = type === 'bomb' ? 0.13 : 0.115;
    const sprite = this.scene.add
      .sprite(x, y - 60, spriteKey)
      .setOrigin(0.5, 0.72)
      .setScale(scale)
      .setDepth(100 + Math.round(y));

    if (type !== 'bomb') {
      sprite.setTint(meta.color);
    }

    this.scene.tweens.add({
      targets: sprite,
      y: y + 2,
      duration: 280,
      ease: 'Bounce.Out',
    });

    const tag = this.scene.add
      .text(x, y - 18, meta.tag, {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        fontStyle: 'bold',
        color: meta.hex,
        stroke: '#090d1a',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(840);

    this.supplies.push({ x, y, type, life, sprite, shadow, glow, tag });
  }

  private updateSupplies(dt: number, timeSec: number, players: Player[]): void {
    for (let i = this.supplies.length - 1; i >= 0; i--) {
      const s = this.supplies[i];
      s.life -= dt;
      const meta = PICKUP_META[s.type];
      s.glow.clear();
      const pulse = 19 + Math.sin(timeSec * 6.5 + i) * 3;
      s.glow.fillStyle(meta.color, 0.2);
      s.glow.fillEllipse(s.x, s.y + 3, pulse * 2, pulse * 2 * ARENA.PERSP_Y);
      s.glow.lineStyle(2.2, meta.color, 0.94);
      s.glow.strokeEllipse(s.x, s.y + 3, pulse * 2, pulse * 2 * ARENA.PERSP_Y);

      s.tag.setY(s.y - 18 + Math.sin(timeSec * 5 + i) * 2.0);

      let collected = false;
      for (const pl of players) {
        if (!pl.alive) continue;
        if (Math.hypot(pl.x - s.x, pl.y - s.y) <= 22 + pl.radius) {
          const res = pl.applySupply(s.type);
          this.audio.play('sfx_pickup', 0.72);
          this.cb.onFloatingText(pl.x, pl.y - 68, res.label, res.color);
          collected = true;
          break;
        }
      }

      if (collected || s.life <= 0) {
        s.sprite.destroy();
        s.shadow.destroy();
        s.glow.destroy();
        s.tag.destroy();
        this.supplies.splice(i, 1);
      }
    }
  }

  private triggerStageEvent(): void {
    const kind = this.eventIndex % 3;
    this.eventIndex++;
    const sig = this.mapDef.signatureEvent;

    if (kind === 0) {
      this.audio.play('sfx_warn', 0.72);
      const count = sig === 'meteor_storm' ? 6 : 4;
      this.cb.onEventBanner(
        sig === 'meteor_storm' ? '反应堆警报: 密集熔岩陨石雨!' : '警报: 陨石铁块坠落!',
        '#ff9447',
      );
      for (let i = 0; i < count; i++) {
        const cell = this.findRandomOpenCell(2, ARENA.GRID_COLS - 3);
        if (!cell) continue;
        const { x: fx, y: fy } = gridToWorld(cell.col, cell.row);
        const warnGfx = this.scene.add.graphics().setDepth(45);
        const maxWarnTimer = 1.15 + i * 0.18;
        this.fallingHazards.push({
          x: fx,
          y: fy,
          radius: 26,
          warnTimer: maxWarnTimer,
          maxWarnTimer,
          landed: false,
          stayTimer: 4.0,
          warnGfx,
          sprite: null,
          shadow: null,
        });
      }
    } else if (kind === 1) {
      this.audio.play('sfx_warn', 0.72);
      if (sig === 'crossfire_laser') {
        this.cb.onEventBanner('要塞警报: 十字交叉激光扫射!', '#70f4ff');
        const g1 = this.scene.add.graphics().setDepth(740);
        const g2 = this.scene.add.graphics().setDepth(740);
        const fromTop = Phaser.Math.Between(0, 1) === 0;
        const fromLeft = Phaser.Math.Between(0, 1) === 0;
        this.lasers.push({
          axis: 'horizontal',
          pos: fromTop ? ARENA.PLAY_TOP + 22 : ARENA.PLAY_BOTTOM - 22,
          speed: fromTop ? 185 : -185,
          warnTimer: 1.05,
          activeTimer: 3.3,
          activated: false,
          graphics: g1,
        });
        this.lasers.push({
          axis: 'vertical',
          pos: fromLeft ? ARENA.PLAY_LEFT + 130 : ARENA.PLAY_RIGHT - 130,
          speed: fromLeft ? 275 : -275,
          warnTimer: 1.05,
          activeTimer: 3.5,
          activated: false,
          graphics: g2,
        });
      } else {
        const horizontal = Math.random() < 0.6;
        this.cb.onEventBanner(horizontal ? '警报: 扫描激光横扫!' : '警报: 垂直激光扫射!', '#ff62e0');
        const g = this.scene.add.graphics().setDepth(740);
        if (horizontal) {
          const fromTop = Phaser.Math.Between(0, 1) === 0;
          this.lasers.push({
            axis: 'horizontal',
            pos: fromTop ? ARENA.PLAY_TOP + 22 : ARENA.PLAY_BOTTOM - 22,
            speed: fromTop ? 195 : -195,
            warnTimer: 1.0,
            activeTimer: 3.2,
            activated: false,
            graphics: g,
          });
        } else {
          const fromLeft = Phaser.Math.Between(0, 1) === 0;
          this.lasers.push({
            axis: 'vertical',
            pos: fromLeft ? ARENA.PLAY_LEFT + 130 : ARENA.PLAY_RIGHT - 130,
            speed: fromLeft ? 290 : -290,
            warnTimer: 1.0,
            activeTimer: 3.4,
            activated: false,
            graphics: g,
          });
        }
      }
    } else {
      this.audio.play('sfx_pickup', 0.65);
      const isSurge = sig === 'portal_surge';
      this.cb.onEventBanner(
        isSurge ? '虚空潮汐: 大量炸弹与强力道具空投!' : '空投炸弹补给与路障刷新!',
        isSurge ? '#e08aff' : '#6effa8',
      );
      this.spawnRandomPickup('bomb');
      this.spawnRandomPickup(this.rollPickupType());
      this.spawnRandomPickup(this.rollPickupType());
      if (isSurge) {
        this.spawnRandomPickup('bomb');
        this.spawnRandomPickup('blade');
      }
      for (let k = 0; k < 2; k++) {
        const c = this.findRandomOpenCell(3, ARENA.GRID_COLS - 4);
        if (c) this.spawnPropAtCell('crate', c.col, c.row);
      }
      const b = this.findRandomOpenCell(4, ARENA.GRID_COLS - 5);
      if (b) this.spawnPropAtCell('barrel', b.col, b.row);
    }
  }

  private updateFallingHazards(dt: number, players: Player[]): void {
    for (let i = this.fallingHazards.length - 1; i >= 0; i--) {
      const h = this.fallingHazards[i];
      if (!h.landed) {
        h.warnTimer -= dt;
        const p = Phaser.Math.Clamp(1 - h.warnTimer / h.maxWarnTimer, 0, 1);
        h.warnGfx.clear();
        h.warnGfx.fillStyle(0xff3b3b, 0.16);
        h.warnGfx.fillEllipse(h.x, h.y + 3, 62, 62 * ARENA.PERSP_Y);
        h.warnGfx.lineStyle(2.5, 0xff5263, 0.95);
        h.warnGfx.strokeEllipse(h.x, h.y + 3, 62, 62 * ARENA.PERSP_Y);
        const innerR = 8 + p * 24;
        h.warnGfx.fillStyle(0xffe44d, 0.65);
        h.warnGfx.fillEllipse(h.x, h.y + 3, innerR * 2, innerR * 2 * ARENA.PERSP_Y);

        if (h.warnTimer <= 0) {
          h.landed = true;
          h.warnGfx.destroy();
          h.shadow = this.scene.add.ellipse(h.x, h.y + 5, 50, 22, 0x050814, 0.52).setDepth(40);
          h.sprite = this.scene.add
            .sprite(h.x, h.y - 220, 'falling_block')
            .setOrigin(0.5, 0.78)
            .setScale(0.16)
            .setDepth(100 + Math.round(h.y));
          this.scene.tweens.add({
            targets: h.sprite,
            y: h.y + 6,
            duration: 140,
            ease: 'Quad.In',
            onComplete: () => {
              this.audio.play('sfx_meteor', 0.7);
              this.cb.onScreenShake(0.009, 130);
              for (const pl of players) {
                if (!pl.alive || pl.isInvulnerable) continue;
                const dx = pl.x - h.x;
                const dy = pl.y - h.y;
                const d = Math.hypot(dx, dy);
                if (d <= h.radius + pl.radius + 10) {
                  const wasCarrying = pl.carryingCore;
                  const res = pl.takeDamage(32, dx || 1, dy, 540);
                  if (res.damaged) {
                    this.cb.onFloatingText(pl.x, pl.y - 68, '砸中 -32', '#ff9447');
                    if (wasCarrying) {
                      this.dropCore(pl, res.killed ? 0 : dx || 1, res.killed ? 0 : dy, res.killed);
                    }
                    if (res.killed) {
                      this.cb.onPlayerKo?.(pl);
                    }
                  }
                }
              }
            },
          });
        }
      } else {
        h.stayTimer -= dt;
        for (const pl of players) {
          if (!pl.alive) continue;
          const dx = pl.x - h.x;
          const dy = pl.y - h.y;
          const d = Math.hypot(dx, dy);
          const minD = h.radius * 0.8 + pl.radius;
          if (d > 0.01 && d < minD) {
            const push = minD - d;
            pl.x += (dx / d) * push;
            pl.y += (dy / d) * push;
          }
        }
        if (h.stayTimer <= 0) {
          h.sprite?.destroy();
          h.shadow?.destroy();
          this.fallingHazards.splice(i, 1);
        }
      }
    }
  }

  private updateLasers(dt: number, players: Player[]): void {
    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const l = this.lasers[i];
      l.graphics.clear();

      if (l.warnTimer > 0) {
        l.warnTimer -= dt;
        l.graphics.lineStyle(3.5, 0xff52d9, 0.55);
        if (l.axis === 'horizontal') {
          l.graphics.lineBetween(ARENA.PLAY_LEFT, l.pos, ARENA.PLAY_RIGHT, l.pos);
        } else {
          l.graphics.lineBetween(l.pos, ARENA.PLAY_TOP, l.pos, ARENA.PLAY_BOTTOM);
        }
        continue;
      }

      if (!l.activated) {
        l.activated = true;
        this.audio.play('sfx_laser', 0.68);
      }

      l.activeTimer -= dt;
      l.pos += l.speed * dt;

      if (l.axis === 'horizontal') {
        l.graphics.lineStyle(10, 0xff2ec4, 0.22);
        l.graphics.lineBetween(ARENA.PLAY_LEFT, l.pos + 3, ARENA.PLAY_RIGHT, l.pos + 3);
        const beamY = l.pos - 10;
        l.graphics.lineStyle(14, 0xff2ec4, 0.38);
        l.graphics.lineBetween(ARENA.PLAY_LEFT, beamY, ARENA.PLAY_RIGHT, beamY);
        l.graphics.lineStyle(6, 0xff70e0, 0.96);
        l.graphics.lineBetween(ARENA.PLAY_LEFT, beamY, ARENA.PLAY_RIGHT, beamY);
        l.graphics.lineStyle(2.5, 0xffffff, 1);
        l.graphics.lineBetween(ARENA.PLAY_LEFT, beamY, ARENA.PLAY_RIGHT, beamY);
      } else {
        l.graphics.lineStyle(14, 0xff2ec4, 0.35);
        l.graphics.lineBetween(l.pos, ARENA.PLAY_TOP, l.pos, ARENA.PLAY_BOTTOM);
        l.graphics.lineStyle(6, 0xff70e0, 0.96);
        l.graphics.lineBetween(l.pos, ARENA.PLAY_TOP, l.pos, ARENA.PLAY_BOTTOM);
        l.graphics.lineStyle(2.5, 0xffffff, 1);
        l.graphics.lineBetween(l.pos, ARENA.PLAY_TOP, l.pos, ARENA.PLAY_BOTTOM);
      }

      for (const pl of players) {
        if (!pl.alive || pl.isInvulnerable || pl.bounceAirTimer > 0) continue;
        const hit =
          l.axis === 'horizontal'
            ? Math.abs(pl.y - l.pos) < pl.radius + 6
            : Math.abs(pl.x - l.pos) < pl.radius + 6;
        if (hit) {
          const kx = l.axis === 'vertical' ? (l.speed > 0 ? 1 : -1) : 0;
          const ky = l.axis === 'horizontal' ? (l.speed > 0 ? 1 : -1) : 0;
          const wasCarrying = pl.carryingCore;
          const res = pl.takeDamage(24, kx, ky, 460);
          if (res.damaged) {
            pl.invulnTimer = 0.6;
            this.audio.play('sfx_hit', 0.7);
            this.cb.onFloatingText(pl.x, pl.y - 68, '激光 -24', '#ff70e0');
            if (wasCarrying) {
              this.dropCore(pl, res.killed ? 0 : kx, res.killed ? 0 : ky, res.killed);
            }
            if (res.killed) {
              this.cb.onPlayerKo?.(pl);
            }
          }
        }
      }

      const outOfBounds =
        l.axis === 'horizontal'
          ? l.pos < ARENA.PLAY_TOP || l.pos > ARENA.PLAY_BOTTOM
          : l.pos < ARENA.PLAY_LEFT + 90 || l.pos > ARENA.PLAY_RIGHT - 90;

      if (l.activeTimer <= 0 || outOfBounds) {
        l.graphics.destroy();
        this.lasers.splice(i, 1);
      }
    }
  }

  private updateCore(dt: number, timeSec: number, players: Player[]): void {
    const c = this.core;
    c.guideLine.clear();
    c.halo.clear();

    if (!c.active) {
      c.respawnTimer -= dt;
      if (c.respawnTimer <= 0) {
        c.active = true;
        c.carrier = 0;
        c.pickupCooldown = 0;
        c.dropBounceTimer = 0;
        c.x = this.centerX;
        c.y = this.centerY;
        c.dropStartX = c.x;
        c.dropStartY = c.y;
        c.dropTargetX = c.x;
        c.dropTargetY = c.y;
        c.sprite.setVisible(true).setPosition(c.x, c.y - 16);
        c.shadow.setVisible(true).setPosition(c.x, c.y + 3);
        this.audio.play('sfx_pickup', 0.55, 0.9);
        this.cb.onFloatingText(c.x, c.y - 48, '能量核已刷新!', '#ffe44d');
      }
      return;
    }

    const pulse = 1 + Math.sin(timeSec * 6) * 0.12;
    c.sprite.setRotation(Math.sin(timeSec * 2.5) * 0.12);
    c.sprite.setScale(0.132 * (1 + Math.sin(timeSec * 5) * 0.04));

    if (c.carrier === 0) {
      c.pickupCooldown = Math.max(0, c.pickupCooldown - dt);
      c.dropBounceTimer = Math.max(0, c.dropBounceTimer - dt);

      if (c.dropBounceTimer > 0) {
        const t = 1 - c.dropBounceTimer / 0.45;
        const moveT = Math.min(1, t * 1.35);
        c.x = Phaser.Math.Linear(c.dropStartX, c.dropTargetX, moveT);
        c.y = Phaser.Math.Linear(c.dropStartY, c.dropTargetY, moveT);
        let bounceLift: number;
        if (t < 0.55) {
          const u = t / 0.55;
          bounceLift = (1 - u) * 42 + Math.sin(u * Math.PI) * 18;
        } else {
          const u = (t - 0.55) / 0.45;
          bounceLift = Math.sin(u * Math.PI) * 14;
        }
        c.sprite.setVisible(true).setPosition(c.x, c.y - 16 - bounceLift);
        c.sprite.setDepth(100 + Math.round(c.y));
        c.shadow
          .setVisible(true)
          .setPosition(c.x, c.y + 3)
          .setScale(Math.max(0.55, 1 - bounceLift * 0.008));
      } else {
        const hover = Math.sin(timeSec * 4.5) * 4.5;
        c.sprite.setVisible(true).setPosition(c.x, c.y - 16 + hover);
        c.sprite.setDepth(100 + Math.round(c.y));
        c.shadow.setVisible(true).setPosition(c.x, c.y + 3).setScale(1 - hover * 0.02);
      }

      const hr = 26 * pulse;
      if (c.pickupCooldown > 0) {
        const blink = Math.floor(timeSec * 18) % 2 === 0;
        c.halo.fillStyle(0xffe44d, blink ? 0.34 : 0.16);
        c.halo.fillEllipse(c.x, c.y + 3, hr * 2.1, hr * 2.1 * ARENA.PERSP_Y);
        c.halo.lineStyle(3, blink ? 0xffffff : 0xffe44d, 0.96);
        c.halo.strokeEllipse(c.x, c.y + 3, hr * 2.1, hr * 2.1 * ARENA.PERSP_Y);
      } else {
        c.halo.fillStyle(0xffe44d, 0.18);
        c.halo.fillEllipse(c.x, c.y + 3, hr * 2, hr * 2 * ARENA.PERSP_Y);
        c.halo.lineStyle(2.5, 0x62f6ff, 0.92);
        c.halo.strokeEllipse(c.x, c.y + 3, hr * 2, hr * 2 * ARENA.PERSP_Y);
      }

      if (c.pickupCooldown <= 0) {
        for (const pl of players) {
          if (!pl.alive || pl.isStunned) continue;
          if (Math.hypot(pl.x - c.x, pl.y - c.y) <= 24 + pl.radius) {
            c.carrier = pl.id;
            pl.carryingCore = true;
            this.audio.play('sfx_core_pickup', 0.85);
            this.cb.onFloatingText(pl.x, pl.y - 68, '夺取能量核!', '#ffe44d');
            break;
          }
        }
      }
    } else {
      const carrier = players.find((p) => p.id === c.carrier);
      if (!carrier || !carrier.alive || !carrier.carryingCore) {
        if (carrier) {
          this.dropCore(carrier, 0, 0, true);
        } else {
          c.carrier = 0;
        }
        return;
      }

      c.x = carrier.x;
      c.y = carrier.y;
      c.sprite.setPosition(carrier.x, carrier.y - 48 + Math.sin(timeSec * 7) * 3);
      c.sprite.setDepth(100 + Math.round(carrier.y) + 5);
      c.shadow.setVisible(false);

      const hr = 28 * pulse;
      c.halo.lineStyle(3, 0xffe44d, 0.9);
      c.halo.strokeEllipse(carrier.x, carrier.y + 2, hr * 2, hr * 2 * ARENA.PERSP_Y);

      const home = this.getBaseHomePos(carrier.id);
      c.guideLine.lineStyle(2.5, 0xffe44d, 0.45);
      c.guideLine.lineBetween(carrier.x, carrier.y, home.x, home.y);

      let inBase = false;
      if (carrier.id === 1) {
        const inY = Math.abs(carrier.y - this.centerY) <= ARENA.BASE_HEIGHT / 2 + 10;
        inBase = carrier.x <= ARENA.PLAY_LEFT + ARENA.BASE_WIDTH + 10 && inY;
      } else if (carrier.id === 2) {
        const inY = Math.abs(carrier.y - this.centerY) <= ARENA.BASE_HEIGHT / 2 + 10;
        inBase = carrier.x >= ARENA.PLAY_RIGHT - ARENA.BASE_WIDTH - 10 && inY;
      } else {
        const inX = Math.abs(carrier.x - this.centerX) <= this.greenBaseWidth / 2 + 10;
        inBase = carrier.y >= ARENA.PLAY_BOTTOM - this.greenBaseHeight - 10 && inX;
      }

      if (inBase) {
        carrier.carryingCore = false;
        c.carrier = 0;
        c.active = false;
        c.pickupCooldown = 0;
        c.dropBounceTimer = 0;
        c.respawnTimer = 2.0;
        c.sprite.setVisible(false);
        c.shadow.setVisible(false);
        this.audio.play('sfx_score', 0.9);
        this.cb.onScreenShake(0.011, 200);
        this.cb.onScore(carrier.id);
      }
    }
  }

  public dropCore(carrier: Player, dirX = 0, dirY = 0, onDeath = false): void {
    if (this.core.carrier !== carrier.id && !carrier.carryingCore) return;
    carrier.carryingCore = false;
    this.core.carrier = 0;
    this.core.active = true;

    const dropAtDeathPos = onDeath || !carrier.alive || (dirX === 0 && dirY === 0);
    let targetX: number;
    let targetY: number;
    if (dropAtDeathPos) {
      targetX = Phaser.Math.Clamp(carrier.x, ARENA.PLAY_LEFT + 34, ARENA.PLAY_RIGHT - 34);
      targetY = Phaser.Math.Clamp(carrier.y, ARENA.PLAY_TOP + 30, ARENA.PLAY_BOTTOM - 30);
    } else {
      const mag = Math.hypot(dirX, dirY) || 1;
      targetX = Phaser.Math.Clamp(
        carrier.x - (dirX / mag) * 38,
        ARENA.PLAY_LEFT + 40,
        ARENA.PLAY_RIGHT - 40,
      );
      targetY = Phaser.Math.Clamp(
        carrier.y - (dirY / mag) * 38,
        ARENA.PLAY_TOP + 36,
        ARENA.PLAY_BOTTOM - 36,
      );
    }

    // Ensure dropped core never lands inside a solid pillar or crate!
    const g = worldToGrid(targetX, targetY);
    if (this.occupancy[g.row]?.[g.col] !== 0) {
      const fallback = this.findNearestOpenWorldPos(targetX, targetY);
      targetX = fallback.x;
      targetY = fallback.y;
    }

    this.core.dropStartX = carrier.x;
    this.core.dropStartY = carrier.y;
    this.core.dropTargetX = targetX;
    this.core.dropTargetY = targetY;
    this.core.x = targetX;
    this.core.y = targetY;
    this.core.pickupCooldown = 0.48;
    this.core.dropBounceTimer = 0.45;

    this.core.sprite
      .setVisible(true)
      .setPosition(carrier.x, carrier.y - 48)
      .setDepth(100 + Math.round(targetY))
      .setTint(0xffffff)
      .setTintMode(Phaser.TintModes.FILL);
    this.core.shadow.setVisible(true).setPosition(targetX, targetY + 3);

    this.scene.time.delayedCall(140, () => {
      if (this.core.sprite.active) {
        this.core.sprite.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
      }
    });

    const dropRing = this.scene.add
      .ellipse(targetX, targetY + 3, 28, 28 * ARENA.PERSP_Y, 0xffe44d, 0.35)
      .setStrokeStyle(4, 0xffffff, 1)
      .setDepth(52);
    this.scene.tweens.add({
      targets: dropRing,
      scaleX: 2.6,
      scaleY: 2.6,
      alpha: 0,
      duration: 300,
      ease: 'Quad.Out',
      onComplete: () => dropRing.destroy(),
    });

    this.audio.play('sfx_bounce', 0.58, 1.3);
    this.cb.onFloatingText(targetX, targetY - 48, '能量核掉落!', '#ffe44d');
  }

  // Smooth circle-vs-AABB resolution for all solid grid pillars, crates, and barrels!
  private resolveGridCollisions(players: Player[]): void {
    const halfW = ARENA.TILE_W * 0.45;
    const halfH = ARENA.TILE_H * 0.44;

    for (const pl of players) {
      if (!pl.alive) continue;
      // 2 passes ensure clean corner sliding between adjacent blocks
      for (let pass = 0; pass < 2; pass++) {
        const g = worldToGrid(pl.x, pl.y);
        for (let dr = -1; dr <= 1; dr++) {
          const r = g.row + dr;
          if (r < 0 || r >= ARENA.GRID_ROWS) continue;
          for (let dc = -1; dc <= 1; dc++) {
            const c = g.col + dc;
            if (c < 0 || c >= ARENA.GRID_COLS) continue;
            if (this.occupancy[r][c] === 0) continue;

            const center = gridToWorld(c, r);
            const closestX = Phaser.Math.Clamp(pl.x, center.x - halfW, center.x + halfW);
            const closestY = Phaser.Math.Clamp(pl.y, center.y - halfH, center.y + halfH);
            const dx = pl.x - closestX;
            const dy = pl.y - closestY;
            const distSq = dx * dx + dy * dy;

            if (distSq < pl.radius * pl.radius) {
              const dist = Math.sqrt(distSq);
              if (dist > 0.001) {
                const push = pl.radius - dist;
                pl.x += (dx / dist) * push;
                pl.y += (dy / dist) * push;
              } else {
                // Fallback if center is somehow inside tile
                const ox = pl.x - center.x;
                const oy = pl.y - center.y;
                if (Math.abs(ox) > Math.abs(oy)) {
                  pl.x = center.x + Math.sign(ox || 1) * (halfW + pl.radius);
                } else {
                  pl.y = center.y + Math.sign(oy || 1) * (halfH + pl.radius);
                }
              }
            }
          }
        }
      }
    }
  }

  public isCellBlocked(col: number, row: number): boolean {
    if (row < 0 || row >= ARENA.GRID_ROWS || col < 0 || col >= ARENA.GRID_COLS) return true;
    return this.occupancy[row][col] !== 0;
  }

  public getCellOccupancy(col: number, row: number): number {
    if (row < 0 || row >= ARENA.GRID_ROWS || col < 0 || col >= ARENA.GRID_COLS) return 1;
    return this.occupancy[row][col];
  }

  /**
   * Fast BFS pathfinding on the 19x11 grid so AI smoothly navigates around pillars
   * and knows when a destructible crate is blocking a shortcut.
   */
  public findNextWaypoint(
    startX: number,
    startY: number,
    goalX: number,
    goalY: number,
    allowCrates = true,
  ): { x: number; y: number; blockedByCrate: boolean } {
    const start = worldToGrid(startX, startY);
    const goal = worldToGrid(goalX, goalY);
    if (start.col === goal.col && start.row === goal.row) {
      return { x: goalX, y: goalY, blockedByCrate: false };
    }

    const cols = ARENA.GRID_COLS;
    const rows = ARENA.GRID_ROWS;
    const total = cols * rows;
    const dist = new Int32Array(total).fill(99999);
    const parent = new Int32Array(total).fill(-1);

    const startIdx = start.row * cols + start.col;
    const goalIdx = goal.row * cols + goal.col;

    // Small priority queue (bucket / array) since grid is only 209 cells
    const open: number[] = [startIdx];
    dist[startIdx] = 0;

    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    while (open.length > 0) {
      let bestPos = 0;
      let bestDist = dist[open[0]];
      for (let i = 1; i < open.length; i++) {
        if (dist[open[i]] < bestDist) {
          bestDist = dist[open[i]];
          bestPos = i;
        }
      }
      const curr = open.splice(bestPos, 1)[0];
      if (curr === goalIdx) break;

      const cr = Math.floor(curr / cols);
      const cc = curr % cols;

      for (const [dc, dr] of dirs) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const occ = this.occupancy[nr][nc];
        if (occ === 1) continue; // indestructible pillar
        if (occ === 2 && !allowCrates) continue;

        const stepCost = occ === 2 ? 4 : 1;
        const nIdx = nr * cols + nc;
        const nd = dist[curr] + stepCost;
        if (nd < dist[nIdx]) {
          dist[nIdx] = nd;
          parent[nIdx] = curr;
          open.push(nIdx);
        }
      }
    }

    if (parent[goalIdx] === -1) {
      return { x: goalX, y: goalY, blockedByCrate: false };
    }

    // Backtrack to find the immediate next cell after start
    let step = goalIdx;
    while (parent[step] !== -1 && parent[step] !== startIdx) {
      step = parent[step];
    }

    const sr = Math.floor(step / cols);
    const sc = step % cols;
    const wp = gridToWorld(sc, sr);
    return {
      x: wp.x,
      y: wp.y,
      blockedByCrate: this.occupancy[sr][sc] === 2,
    };
  }

  private findRandomOpenCell(minCol: number, maxCol: number): { col: number; row: number } | null {
    for (let attempt = 0; attempt < 28; attempt++) {
      const col = Phaser.Math.Between(minCol, maxCol);
      const row = Phaser.Math.Between(0, ARENA.GRID_ROWS - 1);
      if (col === 9 && row === 5) continue; // reserve center pedestal
      if (this.isGreenBaseSafeCell(col, row)) continue; // keep Green Base clear
      if (this.occupancy[row][col] !== 0) continue;
      return { col, row };
    }
    return null;
  }

  private findNearestOpenWorldPos(x: number, y: number): { x: number; y: number } {
    const g = worldToGrid(x, y);
    for (let rad = 1; rad <= 4; rad++) {
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          const r = g.row + dr;
          const c = g.col + dc;
          if (r >= 0 && r < ARENA.GRID_ROWS && c >= 0 && c < ARENA.GRID_COLS && this.occupancy[r][c] === 0) {
            return gridToWorld(c, r);
          }
        }
      }
    }
    return { x: this.centerX, y: this.centerY };
  }

  public getSafeSpawnPosition(team: TeamId, opponents: Player[]): { x: number; y: number } {
    const candidateCells: Array<[number, number]> =
      team === 1
        ? [
            [1, 1],
            [1, 9],
            [2, 5],
            [0, 3],
            [0, 7],
          ]
        : team === 2
          ? [
              [17, 1],
              [17, 9],
              [16, 5],
              [18, 3],
              [18, 7],
            ]
          : [
              [9, 9],
              [8, 10],
              [10, 10],
              [7, 10],
              [11, 10],
            ];

    const openCandidates = candidateCells
      .filter(([c, r]) => this.occupancy[r]?.[c] === 0)
      .map(([c, r]) => gridToWorld(c, r));

    const fallbackCell: [number, number] = team === 1 ? [2, 5] : team === 2 ? [16, 5] : [9, 9];
    const list = openCandidates.length > 0 ? openCandidates : [gridToWorld(fallbackCell[0], fallbackCell[1])];

    const scored = list
      .map((pt) => {
        const oppDist = opponents.reduce(
          (min, opp) => (opp.alive ? Math.min(min, Math.hypot(pt.x - opp.x, pt.y - opp.y)) : min),
          600,
        );
        const bombDist = this.bombs.reduce(
          (min, b) => Math.min(min, Math.hypot(pt.x - b.targetX, pt.y - b.targetY)),
          600,
        );
        return { pt, safety: Math.min(oppDist, bombDist) };
      })
      .sort((a, b) => b.safety - a.safety);

    const top = scored.slice(0, Math.min(3, scored.length));
    return top[Phaser.Math.Between(0, top.length - 1)].pt;
  }
}
