import Phaser from 'phaser';
import { FONT_FAMILY } from '../types';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  public preload(): void {
    const w = this.scale.width;
    const h = this.scale.height;

    this.add.rectangle(w / 2, h / 2, w, h, 0x0c1020);
    const barBg = this.add.rectangle(w / 2, h / 2 + 24, 340, 16, 0x1a233d).setStrokeStyle(2, 0x38d9ff, 0.9);
    const barFill = this.add.rectangle(w / 2 - 166, h / 2 + 24, 0, 10, 0xffc83d).setOrigin(0, 0.5);
    this.add
      .text(w / 2, h / 2 - 20, '正在加载 2.5D 竞技场...', {
        fontFamily: FONT_FAMILY,
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#f2f7ff',
      })
      .setOrigin(0.5);

    this.load.on('progress', (val: number) => {
      barFill.width = 332 * val;
    });

    // 2.5D Stylized Backgrounds & Static Sprites
    this.load.image('arena_floor', 'assets/backgrounds/arena_floor_25d.png');
    this.load.image('p1_hero', 'assets/sprites/p1_hero_25d.png');
    this.load.image('p2_hero', 'assets/sprites/p2_hero_25d.png');
    this.load.image('bomb', 'assets/sprites/bomb_25d.png');
    this.load.image('energy_core', 'assets/sprites/energy_core_25d.png');
    this.load.image('oil_barrel', 'assets/sprites/oil_barrel_25d.png');
    this.load.image('cover_crate', 'assets/sprites/cover_crate_25d.png');
    this.load.image('supply_crate', 'assets/sprites/supply_crate_25d.png');
    this.load.image('bounce_pad', 'assets/sprites/bounce_pad_25d.png');
    this.load.image('falling_block', 'assets/sprites/falling_block_25d.png');
    this.load.image('cyber_pillar', 'assets/sprites/cyber_pillar_25d.png');
    this.load.image('portal_pad', 'assets/sprites/portal_pad_25d.png');

    // 2.5D Spritesheets (exact dimensions from generated metadata)
    this.load.spritesheet('spike_trap', 'assets/sprites/spike_trap_25d_2x1.png', {
      frameWidth: 512,
      frameHeight: 512,
    });
    this.load.spritesheet('p1_slash', 'assets/sprites/p1_slash_25d_8x4.png', {
      frameWidth: 512,
      frameHeight: 512,
    });
    this.load.spritesheet('p2_slash', 'assets/sprites/p2_slash_25d_8x4.png', {
      frameWidth: 512,
      frameHeight: 512,
    });

    // Audio is 100% synthesized via procedural Web Audio API in AudioManager
    void barBg;
  }

  public create(): void {
    if (!this.anims.exists('p1_slash_anim')) {
      this.anims.create({
        key: 'p1_slash_anim',
        frames: [0, 6, 7, 8, 9, 10].map((f) => ({ key: 'p1_slash', frame: f })),
        frameRate: 18,
        repeat: 0,
      });
    }
    if (!this.anims.exists('p2_slash_anim')) {
      this.anims.create({
        key: 'p2_slash_anim',
        frames: [0, 7, 8, 9, 10, 12].map((f) => ({ key: 'p2_slash', frame: f })),
        frameRate: 18,
        repeat: 0,
      });
    }

    this.scene.start('TitleScene');
  }
}
