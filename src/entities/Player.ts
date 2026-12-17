import Phaser from 'phaser';
import { ARENA, FONT_FAMILY, PlayerSnapshot, SupplyType, TeamId } from '../types';

export interface PlayerInput {
  moveX: number;
  moveY: number;
  bombJustPressed: boolean;
  knifeJustPressed: boolean;
  parryJustPressed: boolean;
  dashJustPressed: boolean;
}

export class Player {
  public readonly id: TeamId;
  public readonly name: string;
  public readonly abilityName: string;
  public readonly teamColor: number;
  public readonly teamHex: string;

  public scene: Phaser.Scene;
  public sprite: Phaser.GameObjects.Sprite;
  public shadow: Phaser.GameObjects.Ellipse;
  public aimArrow: Phaser.GameObjects.Graphics;
  public auraGfx: Phaser.GameObjects.Graphics;
  public hpBarBg: Phaser.GameObjects.Rectangle;
  public hpBarFill: Phaser.GameObjects.Rectangle;
  public badgeText: Phaser.GameObjects.Text;
  public parryArc: Phaser.GameObjects.Graphics;

  public x: number;
  public y: number;
  public vx = 0;
  public vy = 0;
  public knockVx = 0;
  public knockVy = 0;
  public readonly radius = ARENA.PLAYER_RADIUS;

  // Tunable speed multipliers (used by AI difficulty presets; 1.0 for human players)
  public speedMultiplier = 1;
  public carrySpeedMultiplier = 1;

  public hp: number = ARENA.PLAYER_MAX_HP;
  public maxHp: number = ARENA.PLAYER_MAX_HP;
  public alive = true;
  public respawnTimer = 0;
  public invulnTimer = 0;

  // Directional lock: attacks always fire along this locked facing angle
  public facingAngle: number;
  public facingRight: boolean;
  public attackLockTimer = 0;

  // Bomb economy: start with 1 bomb, pick up more from map & crates!
  public bombs: number = ARENA.START_BOMBS;
  public maxBombs: number = ARENA.MAX_BOMBS;
  public bombRegenTimer = 0;
  public bombCooldown = 0;
  public blastLevel = 0;

  public knifeCooldown = 0;
  public slashAnimTimer = 0;

  public parryTimer = 0;
  public parryCooldown = 0;
  public stunTimer = 0;

  public dashTimer = 0;
  public dashCooldown = 0;
  public dashDirX = 0;
  public dashDirY = 0;
  public dashAfterimageTimer = 0;

  // Buffs & state
  public carryingCore = false;
  public speedBuffTimer = 0;
  public bladeBuffTimer = 0;
  public boostLaneTimer = 0;
  public portalCooldown = 0;
  public shieldActive = false;
  public hurtFlashTimer = 0;
  public bounceAirTimer = 0;
  public footstepTimer = 0;
  public score = 0;

  public badgeLabel: string;

  private readonly baseKey: string;
  private readonly slashAnimKey: string;
  private readonly baseTint: number | null;
  private readonly baseScale = ARENA.PLAYER_SCALE;

  constructor(scene: Phaser.Scene, id: TeamId, startX: number, startY: number, badgeLabel?: string) {
    this.scene = scene;
    this.id = id;
    this.x = startX;
    this.y = startY;
    this.facingAngle = id === 1 ? 0 : id === 2 ? Math.PI : -Math.PI / 2;
    this.facingRight = id !== 2;
    this.name = id === 1 ? 'P1 炎刃' : id === 2 ? 'P2 霜锋' : '绿队 翠影';
    this.badgeLabel = badgeLabel ?? (id === 1 ? 'P1' : id === 2 ? 'P2' : 'AI2');
    this.abilityName = id === 1 ? '闪影冲刺' : id === 2 ? '霜盾冲锋' : '翠影疾冲';
    this.teamColor = id === 1 ? 0xff4757 : id === 2 ? 0x2ec4ff : 0x22e67a;
    this.teamHex = id === 1 ? '#ff5e6c' : id === 2 ? '#4ad4ff' : '#4dff9b';
    this.baseKey = id === 1 ? 'p1_hero' : 'p2_hero';
    this.slashAnimKey = id === 1 ? 'p1_slash_anim' : 'p2_slash_anim';
    this.baseTint = id === 3 ? 0x5eff9e : null;

    // Ground contact shadow (foreshortened 2.5D ellipse, scaled for nimble character)
    this.shadow = scene.add.ellipse(startX, startY + 2, 34, 15, 0x050814, 0.52).setDepth(42);
    this.auraGfx = scene.add.graphics().setDepth(43);
    this.aimArrow = scene.add.graphics().setDepth(44);

    // Upright 2.5D character sprite anchored near feet
    this.sprite = scene.add
      .sprite(startX, startY, this.baseKey)
      .setOrigin(0.5, 0.87)
      .setScale(this.baseScale)
      .setFlipX(!this.facingRight)
      .setDepth(100 + Math.round(startY));
    this.restoreBaseTint();

    this.parryArc = scene.add.graphics().setDepth(102 + Math.round(startY));

    this.hpBarBg = scene.add
      .rectangle(startX, startY - 64, 40, 6, 0x0c1122, 0.92)
      .setStrokeStyle(1.2, 0xffffff, 0.35)
      .setDepth(850);
    this.hpBarFill = scene.add
      .rectangle(startX - 18, startY - 64, 36, 4, this.teamColor, 1)
      .setOrigin(0, 0.5)
      .setDepth(851);

    this.badgeText = scene.add
      .text(startX, startY - 75, this.badgeLabel, {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#090d1a',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(852);

    this.sprite.on('animationcomplete', () => {
      if (this.alive) {
        this.sprite.setTexture(this.baseKey);
        this.sprite.setOrigin(0.5, 0.87);
        if (this.hurtFlashTimer <= 0) {
          this.restoreBaseTint();
        }
      }
    });

    this.syncVisuals(0);
  }

  private restoreBaseTint(): void {
    this.sprite.setTintMode(Phaser.TintModes.MULTIPLY);
    if (this.baseTint !== null) {
      this.sprite.setTint(this.baseTint);
    } else {
      this.sprite.clearTint();
    }
  }

  public get isParrying(): boolean {
    return this.alive && this.parryTimer > 0;
  }

  public get isDashing(): boolean {
    return this.alive && this.dashTimer > 0;
  }

  public get isStunned(): boolean {
    return this.alive && this.stunTimer > 0;
  }

  public get isInvulnerable(): boolean {
    return !this.alive || this.invulnTimer > 0 || (this.isDashing && this.id === 1);
  }

  public get isBladeBuffed(): boolean {
    return this.bladeBuffTimer > 0;
  }

  public get currentBlastRadius(): number {
    return ARENA.BOMB_BLAST_RADIUS + this.blastLevel * ARENA.BOMB_BLAST_BONUS_PER_LV;
  }

  public get currentBombDamage(): number {
    return ARENA.BOMB_DAMAGE + this.blastLevel * 6;
  }

  public updateTimers(dt: number): void {
    if (!this.alive) {
      this.respawnTimer = Math.max(0, this.respawnTimer - dt);
      return;
    }

    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.attackLockTimer = Math.max(0, this.attackLockTimer - dt);
    this.bombCooldown = Math.max(0, this.bombCooldown - dt);
    this.knifeCooldown = Math.max(0, this.knifeCooldown - dt);
    this.slashAnimTimer = Math.max(0, this.slashAnimTimer - dt);
    this.parryTimer = Math.max(0, this.parryTimer - dt);
    this.parryCooldown = Math.max(0, this.parryCooldown - dt);
    this.stunTimer = Math.max(0, this.stunTimer - dt);
    this.dashTimer = Math.max(0, this.dashTimer - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.speedBuffTimer = Math.max(0, this.speedBuffTimer - dt);
    this.bladeBuffTimer = Math.max(0, this.bladeBuffTimer - dt);
    this.boostLaneTimer = Math.max(0, this.boostLaneTimer - dt);
    this.portalCooldown = Math.max(0, this.portalCooldown - dt);
    this.bounceAirTimer = Math.max(0, this.bounceAirTimer - dt);

    if (this.hurtFlashTimer > 0) {
      this.hurtFlashTimer = Math.max(0, this.hurtFlashTimer - dt);
      if (this.hurtFlashTimer === 0) {
        this.restoreBaseTint();
      }
    }

    // Emergency bomb recharge ONLY when completely empty (0 bombs) so players must contest pickups!
    if (this.bombs === 0) {
      this.bombRegenTimer += dt;
      if (this.bombRegenTimer >= ARENA.EMERGENCY_BOMB_REGEN_SEC) {
        this.bombRegenTimer = 0;
        this.bombs = 1;
      }
    } else {
      this.bombRegenTimer = 0;
    }
  }

  public applyMovement(input: PlayerInput, dt: number): void {
    if (!this.alive) return;

    // Decay knockback smoothly
    const knockDrag = Math.exp(-6.5 * dt);
    this.knockVx *= knockDrag;
    this.knockVy *= knockDrag;
    if (Math.hypot(this.knockVx, this.knockVy) < 8) {
      this.knockVx = 0;
      this.knockVy = 0;
    }

    // Dash motion
    if (this.dashTimer > 0) {
      const baseDashSpeed = this.id === 1 ? 680 : this.id === 2 ? 540 : 635;
      const dashSpeed = baseDashSpeed * Math.max(0.84, this.speedMultiplier);
      this.vx = this.dashDirX * dashSpeed;
      this.vy = this.dashDirY * dashSpeed;

      this.dashAfterimageTimer -= dt;
      if (this.dashAfterimageTimer <= 0) {
        this.dashAfterimageTimer = 0.035;
        this.spawnAfterimage();
      }
    } else if (this.stunTimer > 0) {
      this.vx = 0;
      this.vy = 0;
    } else {
      let mx = input.moveX;
      let my = input.moveY;
      const mag = Math.hypot(mx, my);
      if (mag > 0.01) {
        mx /= mag;
        my /= mag;
        // Snap facing direction to 8-way angle when not attack-locked
        if (this.attackLockTimer <= 0 && this.parryTimer <= 0) {
          const rawAngle = Math.atan2(my, mx);
          const step = Math.PI / 4;
          this.facingAngle = Math.round(rawAngle / step) * step;
          if (Math.cos(this.facingAngle) > 0.15) this.facingRight = true;
          else if (Math.cos(this.facingAngle) < -0.15) this.facingRight = false;
        }
      }

      let speed: number = ARENA.PLAYER_SPEED * this.speedMultiplier;
      if (this.carryingCore) speed *= ARENA.CARRY_SPEED_MULT * this.carrySpeedMultiplier;
      if (this.speedBuffTimer > 0) speed *= ARENA.SPEED_BUFF_MULT;
      if (this.boostLaneTimer > 0) speed *= 1.42;
      if (this.parryTimer > 0) speed *= 0.35;

      this.vx = mx * speed;
      this.vy = my * speed;

      // Footstep puffs when running
      if (mag > 0.2) {
        this.footstepTimer -= dt;
        if (this.footstepTimer <= 0) {
          this.footstepTimer = this.speedBuffTimer > 0 ? 0.1 : 0.16;
          this.spawnFootstepDust();
        }
      }
    }

    this.x += (this.vx + this.knockVx) * dt;
    this.y += (this.vy + this.knockVy) * dt;

    // Clamp to 19x11 arena deck bounds
    const minX = ARENA.PLAY_LEFT + this.radius;
    const maxX = ARENA.PLAY_RIGHT - this.radius;
    const minY = ARENA.PLAY_TOP + this.radius * 0.8;
    const maxY = ARENA.PLAY_BOTTOM - this.radius * 0.7;

    if (this.x < minX) {
      this.x = minX;
      this.knockVx = Math.abs(this.knockVx) * 0.4;
    } else if (this.x > maxX) {
      this.x = maxX;
      this.knockVx = -Math.abs(this.knockVx) * 0.4;
    }

    if (this.y < minY) {
      this.y = minY;
      this.knockVy = Math.abs(this.knockVy) * 0.4;
    } else if (this.y > maxY) {
      this.y = maxY;
      this.knockVy = -Math.abs(this.knockVy) * 0.4;
    }
  }

  public startSlash(): boolean {
    if (!this.alive || this.stunTimer > 0 || this.knifeCooldown > 0 || this.parryTimer > 0) {
      return false;
    }
    this.knifeCooldown = this.isBladeBuffed
      ? ARENA.KNIFE_COOLDOWN * ARENA.BLADE_COOLDOWN_MULT
      : ARENA.KNIFE_COOLDOWN;
    this.attackLockTimer = 0.2;
    this.slashAnimTimer = 0.26;
    // Slight forward lunge in locked facing direction
    this.knockVx += Math.cos(this.facingAngle) * 115;
    this.knockVy += Math.sin(this.facingAngle) * 115;

    if (Math.cos(this.facingAngle) > 0.15) this.facingRight = true;
    else if (Math.cos(this.facingAngle) < -0.15) this.facingRight = false;

    if (this.scene.anims.exists(this.slashAnimKey)) {
      this.sprite.play(this.slashAnimKey, true);
      this.sprite.setOrigin(0.5, 0.87);
    }
    return true;
  }

  public startParry(): boolean {
    if (!this.alive || this.stunTimer > 0 || this.parryCooldown > 0 || this.dashTimer > 0) {
      return false;
    }
    this.parryTimer = ARENA.PARRY_DURATION;
    this.parryCooldown = ARENA.PARRY_COOLDOWN;
    this.attackLockTimer = ARENA.PARRY_DURATION;
    return true;
  }

  public startDash(): boolean {
    if (!this.alive || this.stunTimer > 0 || this.dashCooldown > 0) {
      return false;
    }
    this.dashCooldown = ARENA.DASH_COOLDOWN;
    this.dashTimer = this.id === 1 ? 0.16 : this.id === 2 ? 0.21 : 0.18;
    if (this.id === 3) {
      this.speedBuffTimer = Math.max(this.speedBuffTimer, 0.9);
    }
    this.dashDirX = Math.cos(this.facingAngle);
    this.dashDirY = Math.sin(this.facingAngle);
    if (this.dashDirX > 0.15) this.facingRight = true;
    else if (this.dashDirX < -0.15) this.facingRight = false;
    this.attackLockTimer = this.dashTimer;
    this.dashAfterimageTimer = 0;
    return true;
  }

  public applyKnockback(dirX: number, dirY: number, force: number): void {
    const mag = Math.hypot(dirX, dirY) || 1;
    this.knockVx += (dirX / mag) * force;
    this.knockVy += (dirY / mag) * force;
  }

  public takeDamage(
    amount: number,
    knockX: number,
    knockY: number,
    knockForce: number,
  ): { damaged: boolean; killed: boolean; blockedByShield: boolean } {
    if (!this.alive || this.isInvulnerable) {
      return { damaged: false, killed: false, blockedByShield: false };
    }

    // P2 Shield Dash absorbs damage while dashing
    if (this.id === 2 && this.isDashing) {
      this.applyKnockback(knockX, knockY, knockForce * 0.25);
      return { damaged: false, killed: false, blockedByShield: true };
    }

    if (this.shieldActive) {
      this.shieldActive = false;
      this.invulnTimer = 0.35;
      this.applyKnockback(knockX, knockY, knockForce * 0.35);
      this.flashTint(0x66f3ff, 0.14);
      return { damaged: false, killed: false, blockedByShield: true };
    }

    this.hp = Math.max(0, this.hp - amount);
    this.applyKnockback(knockX, knockY, knockForce);
    this.flashTint(0xffffff, 0.12);

    if (this.hp <= 0) {
      this.die();
      return { damaged: true, killed: true, blockedByShield: false };
    }
    return { damaged: true, killed: false, blockedByShield: false };
  }

  public applyStun(duration: number, knockX: number, knockY: number, knockForce: number): void {
    this.stunTimer = Math.max(this.stunTimer, duration);
    this.applyKnockback(knockX, knockY, knockForce);
    this.flashTint(0xffe44d, 0.18);
  }

  public applySupply(type: SupplyType): { label: string; color: string } {
    switch (type) {
      case 'bomb':
        this.bombs = Math.min(this.maxBombs, this.bombs + 1);
        this.bombRegenTimer = 0;
        return { label: '+1 炸弹!', color: '#ffb84d' };
      case 'blast':
        if (this.blastLevel < ARENA.BOMB_MAX_BLAST_LV) {
          this.blastLevel++;
          return { label: `爆裂范围+${this.blastLevel}!`, color: '#ff6e4a' };
        }
        this.bombs = Math.min(this.maxBombs, this.bombs + 1);
        return { label: '满级爆裂 +1弹!', color: '#ff6e4a' };
      case 'speed':
        this.speedBuffTimer = ARENA.SPEED_BUFF_DURATION;
        return { label: '疾风靴!', color: '#ffe44d' };
      case 'shield':
        this.shieldActive = true;
        return { label: '能量护盾!', color: '#62f6ff' };
      case 'blade':
        this.bladeBuffTimer = ARENA.BLADE_BUFF_DURATION;
        return { label: '狂暴之刃!', color: '#e280ff' };
    }
  }

  public die(): void {
    this.alive = false;
    this.carryingCore = false;
    this.respawnTimer = ARENA.RESPAWN_DELAY;
    this.vx = 0;
    this.vy = 0;
    this.knockVx = 0;
    this.knockVy = 0;
    this.parryTimer = 0;
    this.stunTimer = 0;
    this.dashTimer = 0;
    this.blastLevel = 0;
    this.bladeBuffTimer = 0;
    this.speedBuffTimer = 0;
    this.shieldActive = false;
    this.setVisible(false);
  }

  public respawn(rx: number, ry: number): void {
    this.x = rx;
    this.y = ry;
    this.hp = this.maxHp;
    this.alive = true;
    this.invulnTimer = 1.25;
    this.bombs = Math.max(this.bombs, ARENA.START_BOMBS);
    this.bombRegenTimer = 0;
    this.stunTimer = 0;
    this.parryTimer = 0;
    this.dashTimer = 0;
    this.portalCooldown = 0.6;
    this.knockVx = 0;
    this.knockVy = 0;
    this.facingAngle = this.id === 1 ? 0 : this.id === 2 ? Math.PI : -Math.PI / 2;
    this.facingRight = this.id !== 2;
    this.sprite.setTexture(this.baseKey).setOrigin(0.5, 0.87).setScale(this.baseScale);
    this.restoreBaseTint();
    this.setVisible(true);
    this.syncVisuals(0);
  }

  public flashTint(color: number, duration: number): void {
    this.hurtFlashTimer = duration;
    this.sprite.setTint(color).setTintMode(Phaser.TintModes.FILL);
  }

  public setVisible(visible: boolean): void {
    this.sprite.setVisible(visible);
    this.shadow.setVisible(visible);
    this.aimArrow.setVisible(visible);
    this.auraGfx.setVisible(visible);
    this.parryArc.setVisible(visible);
    this.hpBarBg.setVisible(visible);
    this.hpBarFill.setVisible(visible);
    this.badgeText.setVisible(visible);
  }

  public syncVisuals(timeSec: number): void {
    if (!this.alive) return;

    const bounceLift = this.bounceAirTimer > 0 ? Math.sin((this.bounceAirTimer / 0.45) * Math.PI) * 32 : 0;
    const speed = Math.hypot(this.vx, this.vy);
    const isMoving = speed > 30;
    const runHop = isMoving
      ? Math.abs(Math.sin(timeSec * 15 + this.id * 2)) * 3.8
      : Math.sin(timeSec * 4 + this.id) * 1.0;
    const squash = isMoving ? Math.sin(timeSec * 30 + this.id * 2) * 0.03 : 0;

    // Upright 2.5D character positioning & Y-sorting
    const yDepth = 100 + Math.round(this.y);
    this.sprite.setPosition(this.x, this.y - bounceLift - runHop);
    this.sprite.setFlipX(!this.facingRight);
    this.sprite.setRotation(Phaser.Math.Clamp(this.vx * 0.00025, -0.1, 0.1));
    this.sprite.setAlpha(this.invulnTimer > 0 ? (Math.floor(timeSec * 18) % 2 === 0 ? 0.45 : 1) : 1);
    this.sprite.setDepth(yDepth);

    const scaleBoost = 1 + bounceLift * 0.006;
    this.sprite.setScale(this.baseScale * scaleBoost * (1 + squash), this.baseScale * scaleBoost * (1 - squash));

    // Ground contact shadow shrinks as player bounces upward
    this.shadow.setPosition(this.x, this.y + 2);
    this.shadow.setScale(Math.max(0.55, 1 - bounceLift * 0.01));

    // 2.5D Foreshortened ground aura ellipse
    this.auraGfx.clear();
    let ringColor = this.teamColor;
    let ringAlpha = 0.8;
    let fillAlpha = 0.14;
    let rx = 20;
    let lineW = 2.2;
    if (this.shieldActive) {
      ringColor = 0x55f8ff;
      ringAlpha = 0.98;
      fillAlpha = 0.24;
      rx = 24;
      lineW = 3.2;
    } else if (this.id === 2 && this.isDashing) {
      ringColor = 0x8ef2ff;
      ringAlpha = 1;
      fillAlpha = 0.28;
      rx = 25;
      lineW = 3.5;
    } else if (this.bladeBuffTimer > 0) {
      ringColor = 0xd966ff;
      ringAlpha = 0.96;
      fillAlpha = 0.2;
      rx = 23;
      lineW = 3;
    } else if (this.speedBuffTimer > 0) {
      ringColor = 0xffe44d;
      ringAlpha = 0.95;
      fillAlpha = 0.18;
      rx = 22;
      lineW = 2.8;
    } else if (this.stunTimer > 0) {
      ringColor = 0xffd12e;
      ringAlpha = 0.95;
      fillAlpha = 0.22;
      rx = 22;
      lineW = 2.8;
    }
    const ry = rx * ARENA.PERSP_Y;
    this.auraGfx.fillStyle(ringColor, fillAlpha);
    this.auraGfx.fillEllipse(this.x, this.y + 1, rx * 2, ry * 2);
    this.auraGfx.lineStyle(lineW, ringColor, ringAlpha);
    this.auraGfx.strokeEllipse(this.x, this.y + 1, rx * 2, ry * 2);

    // 2.5D Locked facing direction chevron on the floor + distant bomb landing reticle
    this.aimArrow.clear();
    const fx = Math.cos(this.facingAngle);
    const fy = Math.sin(this.facingAngle);
    const perpX = -fy;
    const perpY = fx;
    const tipX = this.x + fx * 26;
    const tipY = this.y + 1 + fy * 26 * ARENA.PERSP_Y;

    this.aimArrow.fillStyle(this.teamColor, 0.95);
    this.aimArrow.lineStyle(1.6, 0x090d1a, 0.95);
    this.aimArrow.beginPath();
    this.aimArrow.moveTo(tipX + fx * 9, tipY + fy * 9 * ARENA.PERSP_Y);
    this.aimArrow.lineTo(tipX - fx * 2 + perpX * 6, tipY - fy * 2 * ARENA.PERSP_Y + perpY * 6 * ARENA.PERSP_Y);
    this.aimArrow.lineTo(tipX - fx * 2 - perpX * 6, tipY - fy * 2 * ARENA.PERSP_Y - perpY * 6 * ARENA.PERSP_Y);
    this.aimArrow.closePath();
    this.aimArrow.fillPath();
    this.aimArrow.strokePath();

    // Distant-only bomb target reticle (communicates bombs arc FAR over pillars!)
    if (this.bombs > 0 && this.stunTimer <= 0) {
      const targetX = Phaser.Math.Clamp(
        this.x + fx * ARENA.BOMB_THROW_DIST,
        ARENA.PLAY_LEFT + 24,
        ARENA.PLAY_RIGHT - 24,
      );
      const targetY = Phaser.Math.Clamp(
        this.y + fy * ARENA.BOMB_THROW_DIST,
        ARENA.PLAY_TOP + 22,
        ARENA.PLAY_BOTTOM - 22,
      );
      const pulse = 0.28 + 0.1 * Math.sin(timeSec * 8);
      const reticleSize = 26 + this.blastLevel * 6;
      this.aimArrow.lineStyle(1.8, this.teamColor, pulse);
      this.aimArrow.strokeEllipse(targetX, targetY, reticleSize, reticleSize * ARENA.PERSP_Y);
      this.aimArrow.lineStyle(1.4, 0xffffff, pulse * 0.85);
      this.aimArrow.lineBetween(targetX - 5, targetY, targetX + 5, targetY);
      this.aimArrow.lineBetween(targetX, targetY - 4, targetX, targetY + 4);
    }

    // 2.5D Parry golden shield barrier
    this.parryArc.clear();
    this.parryArc.setDepth(yDepth + 2);
    if (this.parryTimer > 0) {
      const a = this.facingAngle;
      const cy = this.y - 24 - bounceLift;
      this.parryArc.lineStyle(6, 0xffe44d, 0.92);
      this.parryArc.beginPath();
      this.parryArc.arc(this.x, cy, 28, a - 0.85, a + 0.85, false);
      this.parryArc.strokePath();
      this.parryArc.lineStyle(2.5, 0xffffff, 1);
      this.parryArc.beginPath();
      this.parryArc.arc(this.x, cy, 31, a - 0.72, a + 0.72, false);
      this.parryArc.strokePath();
    }

    // Floating HP bar & badge cleanly above head
    const headY = this.y - 66 - bounceLift;
    this.hpBarBg.setPosition(this.x, headY);
    this.hpBarFill.setPosition(this.x - 18, headY);
    const ratio = Phaser.Math.Clamp(this.hp / this.maxHp, 0, 1);
    this.hpBarFill.width = 36 * ratio;
    this.hpBarFill.fillColor = ratio > 0.35 ? this.teamColor : 0xffd12e;

    this.badgeText.setPosition(this.x, headY - 11);
    this.badgeText.setText(this.stunTimer > 0 ? '眩晕!' : this.badgeLabel);
    this.badgeText.setColor(this.stunTimer > 0 ? '#ffe44d' : '#ffffff');
  }

  private spawnAfterimage(): void {
    const ghost = this.scene.add
      .sprite(this.x, this.y, this.baseKey)
      .setOrigin(0.5, 0.87)
      .setScale(this.baseScale)
      .setFlipX(!this.facingRight)
      .setAlpha(0.52)
      .setDepth(99 + Math.round(this.y));
    ghost.setTint(this.teamColor).setTintMode(Phaser.TintModes.FILL);
    this.scene.tweens.add({
      targets: ghost,
      alpha: 0,
      scaleX: this.baseScale * 1.12,
      scaleY: this.baseScale * 1.12,
      duration: 160,
      onComplete: () => ghost.destroy(),
    });
  }

  private spawnFootstepDust(): void {
    const color = this.speedBuffTimer > 0 || this.boostLaneTimer > 0 ? 0xffe44d : 0xc8dcff;
    const dust = this.scene.add
      .ellipse(
        this.x + Phaser.Math.Between(-5, 5),
        this.y + 2 + Phaser.Math.Between(-2, 2),
        Phaser.Math.Between(6, 10),
        Phaser.Math.Between(3, 5),
        color,
        0.4,
      )
      .setDepth(41);
    this.scene.tweens.add({
      targets: dust,
      alpha: 0,
      scale: 1.7,
      duration: 210,
      onComplete: () => dust.destroy(),
    });
  }

  public getSnapshot(): PlayerSnapshot {
    return {
      id: this.id,
      x: Math.round(this.x),
      y: Math.round(this.y),
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      alive: this.alive,
      carryingCore: this.carryingCore,
      facingAngle: Number(this.facingAngle.toFixed(2)),
      bombs: this.bombs,
      blastLevel: this.blastLevel,
      bladeBuffActive: this.isBladeBuffed,
      score: this.score,
      shieldActive: this.shieldActive,
      parryActive: this.isParrying,
      dashReady: this.dashCooldown <= 0,
    };
  }
}
