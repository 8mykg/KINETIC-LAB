// Deterministic fixed-timestep (120Hz) physics simulation extensions
// All velocities/impulses are normalized to 60Hz-equivalent units or rad/sec so
// damage, explosions, bounces, and motors behave identically at ANY playback speed!

import {
  FIXED_DT,
  FIXED_HZ,
  STEP_SCALE,
  restoreCollisionPairIfUnpinned,
  createSuperBall,
  createWoodBox,
  createTNT,
  createRagdoll,
  createGlassPane,
  createHeavyBall,
} from './entities.js';

const { Body, Composite, Constraint, Events } = window.Matter;

const MAX_DYNAMIC_BODIES = 220;
const VEL_TO_60HZ = FIXED_HZ / 60; // 2.0 at 120Hz

export class SandboxSimulation {
  constructor(engine, vfx, sound, water = null) {
    this.engine = engine;
    this.world = engine.world;
    this.vfx = vfx;
    this.sound = sound;
    this.water = water;
    this.activeKeys = new Set();
    this.justPressedKeys = new Set();
    this.laserBeams = [];
    this.boundaries = [];
    this.stats = {
      explosions: 0,
      shattered: 0,
    };

    this._bindCollisions();
  }

  resetStats() {
    this.laserBeams.length = 0;
    this.stats.explosions = 0;
    this.stats.shattered = 0;
  }

  _getRootBody(body) {
    return body?.sbParent || body?.parent || body;
  }

  _bindCollisions() {
    Events.on(this.engine, 'collisionStart', (event) => {
      for (const pair of event.pairs) {
        this._handleCollisionStart(pair);
      }
    });

    Events.on(this.engine, 'collisionActive', (event) => {
      for (const pair of event.pairs) {
        this._handleCollisionActive(pair);
      }
    });
  }

  _handleCollisionStart(pair) {
    const bodyA = this._getRootBody(pair.bodyA);
    const bodyB = this._getRootBody(pair.bodyB);
    if (!bodyA?.sb || !bodyB?.sb) return;
    if (bodyA.isSensor || bodyB.isSensor) return;

    // Normalize step velocity to 60Hz-equivalent units (independent of playback speed!)
    const relVx = (bodyA.velocity.x - bodyB.velocity.x) * VEL_TO_60HZ;
    const relVy = (bodyA.velocity.y - bodyB.velocity.y) * VEL_TO_60HZ;
    const impactSpeed = Math.hypot(relVx, relVy);

    // Use normal component of relative velocity for true impact energy (gliding shouldn't break crates!)
    const normal = pair.collision.normal;
    const normalSpeed = Math.abs(relVx * normal.x + relVy * normal.y);

    const contact = pair.collision.supports?.[0] || {
      x: (bodyA.position.x + bodyB.position.x) * 0.5,
      y: (bodyA.position.y + bodyB.position.y) * 0.5,
    };

    // Void / Drain block: cleanly erases touching dynamic bodies when filterMode allows
    if (bodyA.sb.kind === 'void' && !bodyB.isStatic && bodyA.sb.filterMode !== 'water') {
      this._consumeByVoid(bodyA, bodyB);
      return;
    }
    if (bodyB.sb.kind === 'void' && !bodyA.isStatic && bodyB.sb.filterMode !== 'water') {
      this._consumeByVoid(bodyB, bodyA);
      return;
    }

    // Bouncer pad launches dynamic objects along its local "up" vector
    if (bodyA.sb.kind === 'bouncer' && !bodyB.isStatic) {
      this._triggerBouncer(bodyA, bodyB, contact);
    } else if (bodyB.sb.kind === 'bouncer' && !bodyA.isStatic) {
      this._triggerBouncer(bodyB, bodyA, contact);
    }

    // Mine triggers immediately when armed and touched
    if (bodyA.sb.isMine && bodyA.sb.armDelay <= 0 && !bodyB.sb.isBoundary && impactSpeed > 0.6) {
      this.igniteExplosive(bodyA, 0.04);
    }
    if (bodyB.sb.isMine && bodyB.sb.armDelay <= 0 && !bodyA.sb.isBoundary && impactSpeed > 0.6) {
      this.igniteExplosive(bodyB, 0.04);
    }

    // Tactile sound & spark feedback
    if (impactSpeed > 2.2) {
      const intensity = Math.min(1, (impactSpeed - 1.5) / 14);
      const mat = bodyA.isStatic ? bodyB.sb.material : bodyA.sb.material;
      this.sound.playImpact(mat, intensity);

      if (normalSpeed > 6.2) {
        const sparkColor =
          mat === 'metal' || mat === 'gear' ? '#fde047' : mat === 'glass' ? '#bae6fd' : '#fdba74';
        this.vfx.spawnImpactSparks(contact.x, contact.y, intensity, sparkColor, 7);
      }
    }

    // Deterministic impact damage using normalSpeed (completely invariant across timeScale!)
    if (normalSpeed > 5.5) {
      const massA = bodyA.isStatic ? 12 : Math.min(16, bodyA.mass);
      const massB = bodyB.isStatic ? 12 : Math.min(16, bodyB.mass);
      const energy = normalSpeed * normalSpeed * 0.14;

      if (bodyA.sb.destructible) {
        const dmg = energy * Math.min(2.4, massB / Math.max(0.5, massA * 0.4));
        this.damageBody(bodyA, dmg, contact);
      }
      if (bodyB.sb.destructible) {
        const dmg = energy * Math.min(2.4, massA / Math.max(0.5, massB * 0.4));
        this.damageBody(bodyB, dmg, contact);
      }
    }
  }

  _handleCollisionActive(pair) {
    const bodyA = this._getRootBody(pair.bodyA);
    const bodyB = this._getRootBody(pair.bodyB);
    if (!bodyA?.sb || !bodyB?.sb) return;

    if (bodyA.sb.kind === 'void' && !bodyB.isStatic && bodyA.sb.filterMode !== 'water') {
      this._consumeByVoid(bodyA, bodyB);
      return;
    }
    if (bodyB.sb.kind === 'void' && !bodyA.isStatic && bodyB.sb.filterMode !== 'water') {
      this._consumeByVoid(bodyB, bodyA);
      return;
    }

    if (bodyA.sb.kind === 'conveyor' && !bodyB.isStatic) {
      this._applyConveyor(bodyA, bodyB);
    } else if (bodyB.sb.kind === 'conveyor' && !bodyA.isStatic) {
      this._applyConveyor(bodyB, bodyA);
    }
  }

  _consumeByVoid(voidBlock, target) {
    if (!target?.sb || target.sb._removed || target.sb.isBoundary) return;
    const pos = target.position;
    this.vfx.spawnImpactSparks(pos.x, pos.y, 0.55, '#fb7185', 5);
    this.vfx.spawnRing(pos.x, pos.y, '#f43f5e', 26);
    voidBlock.sb.pulse = 1.0;
    this.removeBodySafely(target);
  }

  _triggerBouncer(bouncer, target, contact) {
    const nx = Math.sin(bouncer.angle);
    const ny = -Math.cos(bouncer.angle);
    const strength = (bouncer.sb.bounceStrength || 18) * STEP_SCALE;
    Body.setVelocity(target, {
      x: target.velocity.x * 0.55 + nx * strength,
      y: target.velocity.y * 0.25 + ny * strength,
    });
    bouncer.sb.pulse = 1.0;
    this.sound.playBounce();
    this.vfx.spawnRing(contact.x, contact.y, '#34d399', 48);
    this.vfx.spawnImpactSparks(contact.x, contact.y, 0.8, '#6ee7b7', 10);
  }

  setKeyState(code, isDown) {
    if (!code) return;
    if (isDown) {
      if (!this.activeKeys.has(code)) {
        this.justPressedKeys.add(code);
      }
      this.activeKeys.add(code);
    } else {
      this.activeKeys.delete(code);
    }
  }

  clearKeys() {
    this.activeKeys.clear();
    this.justPressedKeys.clear();
  }

  getBoundKeySummary() {
    // Returns Map<keyCode, Set<actionLabel>> for the live controls HUD & shortcut guard
    const map = new Map();
    const add = (code, label) => {
      if (!code) return;
      if (!map.has(code)) map.set(code, new Set());
      map.get(code).add(label);
    };
    for (const b of Composite.allBodies(this.world)) {
      const sb = b.sb;
      if (!sb || sb._removed) continue;
      if (sb.keyForward) add(sb.keyForward, sb.kind === 'conveyor' ? 'コンベア順' : sb.kind === 'wheel' ? '前進' : '正転');
      if (sb.keyReverse) add(sb.keyReverse, sb.kind === 'conveyor' ? 'コンベア逆' : sb.kind === 'wheel' ? '後退' : '逆転');
      if (sb.keyBrake) add(sb.keyBrake, 'ブレーキ');
      if (sb.keyActivate) {
        const act =
          sb.kind === 'thruster'
            ? '噴射'
            : sb.kind === 'spawner'
            ? '発射'
            : sb.kind === 'laser'
            ? 'レーザー'
            : sb.explosive
            ? '遠隔起爆'
            : sb.kind === 'blackhole'
            ? '重力場'
            : '作動';
        add(sb.keyActivate, act);
      }
    }
    return map;
  }

  _applyConveyor(conveyor, target) {
    const speed = conveyor.sb.activeSpeed ?? conveyor.sb.conveyorSpeed;
    if (Math.abs(speed) < 0.01) return;
    const dirX = Math.cos(conveyor.angle);
    const dirY = Math.sin(conveyor.angle);
    const desired = speed * STEP_SCALE;
    const currentTang = target.velocity.x * dirX + target.velocity.y * dirY;
    const diff = desired - currentTang;
    Body.setVelocity(target, {
      x: target.velocity.x + dirX * diff * 0.16,
      y: target.velocity.y + dirY * diff * 0.16,
    });
  }

  damageBody(body, amount, hitPos = null) {
    if (!body?.sb || !body.sb.destructible || body.sb._removed) return;
    body.sb.hp -= amount;
    if (body.sb.hp <= 0) {
      if (body.sb.explosive) {
        this.igniteExplosive(body, 0.04);
      } else {
        this.shatterBody(body, hitPos);
      }
    }
  }

  shatterBody(body, hitPos = null) {
    if (!body?.sb || body.sb._removed) return;
    const pos = body.position;
    const w = body.sb.w || body.bounds.max.x - body.bounds.min.x;
    const h = body.sb.h || body.bounds.max.y - body.bounds.min.y;
    this.vfx.spawnShatter(pos.x, pos.y, w, h, body.sb.material, body.sb.color);
    this.sound.playShatter(body.sb.material);
    this.stats.shattered++;
    this.removeBodySafely(body);
  }

  igniteExplosive(body, delay = 0.08) {
    if (!body?.sb || body.sb._removed || body.sb._ignited) return;
    body.sb._ignited = true;
    body.sb.fuseTimer = Math.max(0.02, delay);
    if (!body.sb.maxFuse) body.sb.maxFuse = Math.max(0.25, delay);
  }

  // Velocity-impulse detonation: completely independent of timestep delta
  detonate(x, y, radius = 220, impulseMag = 20, power = 1.1) {
    this.stats.explosions++;
    const prox = this.vfx.spawnExplosion(x, y, radius, power);
    if (prox > 0.04) {
      this.sound.playExplosion(power, prox);
    }
    this.water?.applyExplosion(x, y, radius, impulseMag);

    const bodies = Composite.allBodies(this.world);
    for (const body of bodies) {
      if (!body.sb || body.sb._removed || body.sb.isBoundary) continue;

      const dx = body.position.x - x;
      const dy = body.position.y - y;
      const dist = Math.hypot(dx, dy);
      if (dist > radius || dist < 0.001) continue;

      const falloff = 1 - dist / radius;
      const nx = dx / dist;
      const ny = dy / dist;

      // Chain-detonate nearby explosives with crisp stagger
      if (body.sb.explosive && !body.sb._ignited && falloff > 0.12) {
        const chainDelay = 0.05 + (dist / radius) * 0.14;
        this.igniteExplosive(body, chainDelay);
      }

      // Blast damage to destructibles
      if (body.sb.destructible && !body.sb.explosive) {
        const blastDmg = 95 * power * falloff * falloff;
        this.damageBody(body, blastDmg, body.position);
      }

      if (!body.isStatic && !body.sb._removed) {
        const massFactor = 1 / Math.pow(Math.max(0.5, body.mass), 0.35);
        const dv = impulseMag * falloff * massFactor * STEP_SCALE;
        Body.setVelocity(body, {
          x: body.velocity.x + nx * dv,
          y: body.velocity.y + (ny - 0.16) * dv,
        });
        Body.setAngularVelocity(
          body,
          body.angularVelocity + (Math.random() - 0.5) * 0.32 * falloff * STEP_SCALE
        );
      }
    }
  }

  hasActiveAxleConstraint(body) {
    if (!body) return false;
    for (const c of Composite.allConstraints(this.world)) {
      const k = c.sb?.kind;
      if (
        (k === 'pin' || k === 'motorPin' || k === 'suspension') &&
        (c.bodyA === body || c.bodyB === body)
      ) {
        return true;
      }
    }
    return false;
  }

  removeConstraintSafely(c) {
    if (!c || c._sbRemoved) return;
    c._sbRemoved = true;
    const { bodyA, bodyB, sb } = c;
    Composite.remove(this.world, c);

    // If this is part of a paired rigid bolt weld, remove its companion constraint together
    if (sb?.companion && !sb.companion._sbRemoved) {
      this.removeConstraintSafely(sb.companion);
    }

    if ((sb?.kind === 'pin' || sb?.kind === 'bolt' || sb?.kind === 'boltAux') && bodyA && bodyB) {
      restoreCollisionPairIfUnpinned(this.world, bodyA, bodyB);
    }
    // Clear motor drive on any body that no longer has an axle/pin attached
    for (const b of [bodyA, bodyB]) {
      if (b?.sb && b.sb.motorRadPerSec && !this.hasActiveAxleConstraint(b)) {
        b.sb.motorRadPerSec = 0;
      }
    }
  }

  removeBodySafely(body) {
    if (!body || body.sb?._removed) return;
    if (body.sb) body.sb._removed = true;

    const constraints = Composite.allConstraints(this.world);
    for (let i = constraints.length - 1; i >= 0; i--) {
      const c = constraints[i];
      if (c.bodyA === body || c.bodyB === body) {
        this.removeConstraintSafely(c);
      }
    }
    Composite.remove(this.world, body);
  }

  getDynamicBodyCount() {
    let count = 0;
    for (const b of Composite.allBodies(this.world)) {
      if (!b.isStatic && !b.sb?.isBoundary && b.sb?.kind !== 'ropeLink' && b.sb?.kind !== 'beltLink') {
        count++;
      }
    }
    return count;
  }

  _updateBreakableConstraints() {
    const constraints = Composite.allConstraints(this.world);
    for (let i = constraints.length - 1; i >= 0; i--) {
      const c = constraints[i];
      const sb = c.sb;
      if (!sb || !sb.breakable || c._sbRemoved) continue;
      if (sb.graceSteps > 0) {
        sb.graceSteps--;
        continue;
      }
      const pA = Constraint.pointAWorld(c);
      const pB = Constraint.pointBWorld(c);
      if (!pA || !pB) continue;
      const dist = Math.hypot(pB.x - pA.x, pB.y - pA.y);
      const stretch = Math.abs(dist - (c.length || 0));
      if (stretch > (sb.breakStretch ?? 16)) {
        const midX = (pA.x + pB.x) * 0.5;
        const midY = (pA.y + pB.y) * 0.5;
        this.removeConstraintSafely(c);
        this.sound.playSnap();
        this.vfx.spawnImpactSparks(midX, midY, 0.8, '#fde047', 9);
        this.vfx.spawnRing(midX, midY, '#fbbf24', 24);
      }
    }
  }

  // Called once per fixed 120Hz physics step
  update(dt = FIXED_DT) {
    this.laserBeams.length = 0;
    const bodies = Composite.allBodies(this.world);

    for (let i = bodies.length - 1; i >= 0; i--) {
      const body = bodies[i];
      const sb = body.sb;
      if (!sb || sb._removed) continue;

      if (sb.isMine && sb.armDelay > 0) {
        sb.armDelay = Math.max(0, sb.armDelay - dt);
      }

      if ((sb.kind === 'bouncer' || sb.kind === 'void') && sb.pulse > 0) {
        sb.pulse = Math.max(0, sb.pulse - dt * 3.5);
      }

      if (sb.kind === 'conveyor') {
        const hasKeys = Boolean(sb.keyForward || sb.keyReverse);
        let effSpeed = sb.conveyorSpeed;
        if (hasKeys) {
          const fwd = sb.keyForward && this.activeKeys.has(sb.keyForward);
          const rev = sb.keyReverse && this.activeKeys.has(sb.keyReverse);
          const mag = Math.abs(sb.conveyorSpeed) || 5.0;
          effSpeed = fwd && !rev ? mag : rev && !fwd ? -mag : 0;
        }
        sb.activeSpeed = effSpeed;
        sb.beltOffset = (sb.beltOffset + effSpeed * dt * 26) % 28;
      }

      // Motorized axles & rotational brakes (supports key-bound Forward / Reverse / Brake!)
      const hasMotorKeys = Boolean(sb.keyForward || sb.keyReverse || sb.keyBrake);
      if ((sb.motorRadPerSec || sb.motorBrake || hasMotorKeys) && !body.isStatic) {
        if (this.hasActiveAxleConstraint(body)) {
          const keyBraking = Boolean(sb.keyBrake && this.activeKeys.has(sb.keyBrake));
          if (sb.motorBrake || keyBraking) {
            Body.setAngularVelocity(body, body.angularVelocity * 0.72);
          } else if (sb.keyForward || sb.keyReverse) {
            const fwd = sb.keyForward && this.activeKeys.has(sb.keyForward);
            const rev = sb.keyReverse && this.activeKeys.has(sb.keyReverse);
            const mag = Math.abs(sb.motorRadPerSec) || 8.0;
            if (fwd && !rev) {
              const targetOmega = mag * dt;
              Body.setAngularVelocity(body, body.angularVelocity + (targetOmega - body.angularVelocity) * 0.24);
            } else if (rev && !fwd) {
              const targetOmega = -mag * dt;
              Body.setAngularVelocity(body, body.angularVelocity + (targetOmega - body.angularVelocity) * 0.24);
            }
          } else if (sb.motorRadPerSec) {
            const targetOmega = sb.motorRadPerSec * dt;
            const diff = targetOmega - body.angularVelocity;
            Body.setAngularVelocity(body, body.angularVelocity + diff * 0.22);
          }
        } else {
          sb.motorRadPerSec = 0;
          sb.motorBrake = false;
        }
      }

      // Rocket Thruster propulsion!
      if (sb.kind === 'thruster') {
        const firing = sb.keyActivate
          ? this.activeKeys.has(sb.keyActivate)
          : Boolean(sb.alwaysOn);
        sb.isFiring = firing;
        if (firing && !body.isStatic) {
          const dirX = Math.cos(body.angle);
          const dirY = Math.sin(body.angle);
          const thrustMag = sb.thrust ?? 900;
          // Apply physical force at thruster center -> accelerates attached bodies AND applies realistic torque!
          const forceScale = thrustMag * 0.000015;
          Body.applyForce(body, body.position, {
            x: dirX * forceScale,
            y: dirY * forceScale,
          });
          // Visual exhaust flame & jet sound
          const nozX = body.position.x - dirX * (sb.w * 0.5 + 4);
          const nozY = body.position.y - dirY * (sb.w * 0.5 + 4);
          if (Math.random() < 0.7) {
            this.vfx.spawnThrusterExhaust(nozX, nozY, dirX, dirY, thrustMag / 900);
          }
          this.sound.playThrusterTick(thrustMag / 900);
          // Jet wash gently pushes nearby water behind the nozzle
          if (this.water && this.water.count > 0) {
            this._applyJetWashToWater(nozX, nozY, -dirX, -dirY, thrustMag);
          }
        }
      }

      // Remote-detonatable explosives via keyActivate!
      if (sb.explosive && sb.keyActivate && this.justPressedKeys.has(sb.keyActivate)) {
        this.igniteExplosive(body, 0.03);
      }

      // Explosive fuses
      if (sb.explosive && sb.fuseTimer !== undefined && sb.fuseTimer >= 0) {
        sb.fuseTimer -= dt;

        if (sb.kind === 'bomb' && sb.fuseTimer > 0) {
          const sec = Math.ceil(sb.fuseTimer);
          if (sec !== sb.lastBeepSecond) {
            sb.lastBeepSecond = sec;
            this.sound.playFuseBeep(sb.fuseTimer < 1.1);
          }
        }

        if (sb.fuseTimer <= 0) {
          const pos = { x: body.position.x, y: body.position.y };
          const r = sb.blastRadius || 215;
          const imp = sb.blastImpulse || 18;
          const p = sb.blastPower || 1.05;
          this.removeBodySafely(body);
          this.detonate(pos.x, pos.y, r, imp, p);
          continue;
        }
      }

      if (sb.kind === 'spawner') {
        sb.pulse = Math.max(0, sb.pulse - dt * 3);
        if (sb.keyActivate) {
          // Key-controlled cannon / faucet!
          sb.timer = Math.max(0, sb.timer - dt);
          const held = this.activeKeys.has(sb.keyActivate);
          const pressed = this.justPressedKeys.has(sb.keyActivate);
          if (pressed || (held && sb.timer <= 0)) {
            sb.timer = Math.max(0.03, sb.interval);
            if (sb.spawnType === 'water' || this.getDynamicBodyCount() < MAX_DYNAMIC_BODIES) {
              this._spawnFromEmitter(body);
            }
          }
        } else {
          sb.timer -= dt;
          if (sb.timer <= 0) {
            sb.timer = Math.max(0.03, sb.interval);
            if (sb.spawnType === 'water' || this.getDynamicBodyCount() < MAX_DYNAMIC_BODIES) {
              this._spawnFromEmitter(body);
            }
          }
        }
      }

      if (sb.kind === 'blackhole') {
        const active = sb.keyActivate ? this.activeKeys.has(sb.keyActivate) : true;
        sb.isFiring = active;
        if (active) {
          sb.spinPhase += dt * 4.5;
          this._updateBlackHole(body, bodies, dt);
        }
      }

      if (sb.kind === 'laser') {
        const active = sb.keyActivate
          ? this.activeKeys.has(sb.keyActivate)
          : Boolean(sb.laserActive);
        sb.isFiring = active;
        if (active) {
          this._updateLaser(body, bodies, dt);
        }
      }

      // Clean up objects only if they fall far beneath the ground or past the huge ground edges
      if (!body.isStatic && (body.position.y > 4000 || Math.abs(body.position.x) > 98000)) {
        this.removeBodySafely(body);
      }
    }

    // Consume edge-triggered key presses after step
    this.justPressedKeys.clear();

    // Check tension-snapping on breakable ropes & timing belts
    this._updateBreakableConstraints();

    // Update 2D SPH water particles deterministically at fixed 60Hz (every 2x 120Hz steps)
    if (this.water && this.water.count > 0) {
      const floorY = this.boundaries?.[0]?.sb?.floorY ?? 792;
      this.water.stepFrom120Hz(floorY);
    }
  }

  _applyJetWashToWater(nozX, nozY, exX, exY, thrustMag) {
    const reach = 120;
    const coneHalf = 36;
    const push = thrustMag * 0.018;
    const particles = this.water.particles;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const dx = p.x - nozX;
      const dy = p.y - nozY;
      const along = dx * exX + dy * exY;
      if (along < 0 || along > reach) continue;
      const perp = Math.abs(dx * -exY + dy * exX);
      if (perp > coneHalf) continue;
      const falloff = (1 - along / reach) * (1 - perp / coneHalf);
      p.vx += exX * push * falloff;
      p.vy += exY * push * falloff;
    }
  }

  // Used while paused to keep laser beam preview accurate
  computeLaserPreview() {
    this.laserBeams.length = 0;
    const bodies = Composite.allBodies(this.world);
    for (const emitter of bodies) {
      if (emitter.sb?.kind === 'laser' && (emitter.sb.laserActive && !emitter.sb.keyActivate)) {
        const res = this._castLaser(emitter, bodies);
        this.laserBeams.push(res.beam);
      }
    }
  }

  _spawnFromEmitter(spawner) {
    const sb = spawner.sb;
    const dirX = Math.cos(spawner.angle);
    const dirY = Math.sin(spawner.angle);
    const offsetDist = spawner.isSensor ? 36 : 48;
    const sx = spawner.position.x + dirX * offsetDist;
    const sy = spawner.position.y + dirY * offsetDist;
    const launchPxPerSec = sb.launchSpeed ?? 350;

    if (sb.spawnType === 'water' && this.water) {
      const amount = Math.max(1, Math.round(sb.waterAmount ?? 3));
      const spread = 4 + amount * 1.4;
      this.water.spawnStream(
        sx,
        sy,
        amount,
        spread,
        dirX * launchPxPerSec,
        dirY * launchPxPerSec,
        sb.waterRadius ?? 7
      );
      sb.pulse = 0.65;
      return;
    }

    let spawnedBodies = [];
    if (sb.spawnType === 'ball') {
      const b = createSuperBall(sx, sy, 18);
      Composite.add(this.world, b);
      spawnedBodies = [b];
    } else if (sb.spawnType === 'wood') {
      const b = createWoodBox(sx, sy, 38, 38);
      Composite.add(this.world, b);
      spawnedBodies = [b];
    } else if (sb.spawnType === 'tnt') {
      const b = createTNT(sx, sy, 38);
      Composite.add(this.world, b);
      spawnedBodies = [b];
    } else if (sb.spawnType === 'glass') {
      const b = createGlassPane(sx, sy, 18, 56);
      Composite.add(this.world, b);
      spawnedBodies = [b];
    } else if (sb.spawnType === 'metalBall') {
      const b = createHeavyBall(sx, sy, 20);
      Composite.add(this.world, b);
      spawnedBodies = [b];
    } else if (sb.spawnType === 'ragdoll') {
      const rd = createRagdoll(this.world, sx, sy, 0.85);
      spawnedBodies = rd.bodies;
    }

    if (spawnedBodies.length > 0) {
      // Convert px/s launch speed into 120Hz Matter.js step velocity cleanly
      const vx = dirX * (launchPxPerSec / 60) * STEP_SCALE;
      const vy = dirY * (launchPxPerSec / 60) * STEP_SCALE;
      for (const b of spawnedBodies) {
        Body.setVelocity(b, { x: vx, y: vy });
      }
      sb.pulse = 1;
      this.vfx.spawnRing(sx, sy, '#818cf8', 28);
      this.sound.playSpawn();
    }
  }

  _updateBlackHole(hole, bodies, dt) {
    const hx = hole.position.x;
    const hy = hole.position.y;
    const maxR = hole.sb.pullRadius;
    const mag = hole.sb.pullStrength ?? Math.abs(hole.sb.pullAccel ?? 850);
    const sign = hole.sb.gravityMode === 'repel' ? -1 : 1;
    const accel = sign * mag;
    hole.sb.pullAccel = accel;

    if (Math.random() < 0.25) {
      this.vfx.spawnVortexParticle(hx, hy, maxR * 0.72);
    }

    for (const body of bodies) {
      if (body === hole || body.isStatic || body.isSensor || body.sb?._removed) continue;
      const dx = hx - body.position.x;
      const dy = hy - body.position.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR || dist < 12) continue;

      const nx = dx / dist;
      const ny = dy / dist;
      const falloff = 1 - dist / maxR;
      const dv = accel * falloff * dt * dt * FIXED_HZ * 0.16;
      const swirl = dv * 0.42;

      Body.setVelocity(body, {
        x: body.velocity.x + nx * dv - ny * swirl,
        y: body.velocity.y + ny * dv + nx * swirl,
      });
    }
  }

  _castLaser(emitter, bodies) {
    const dirX = Math.cos(emitter.angle);
    const dirY = Math.sin(emitter.angle);
    const startX = emitter.position.x + dirX * 26;
    const startY = emitter.position.y + dirY * 26;
    const maxRange = emitter.sb.laserRange || 2200;
    const endX = startX + dirX * maxRange;
    const endY = startY + dirY * maxRange;

    let closestT = 1.0;
    let hitBody = null;
    let hitPoint = { x: endX, y: endY };

    for (const body of bodies) {
      if (body === emitter || body.isSensor || body.sb?._removed) continue;

      const b = body.bounds;
      const minX = Math.min(startX, endX);
      const maxX = Math.max(startX, endX);
      const minY = Math.min(startY, endY);
      const maxY = Math.max(startY, endY);
      if (b.max.x < minX || b.min.x > maxX || b.max.y < minY || b.min.y > maxY) continue;

      const parts = body.parts.length > 1 ? body.parts.slice(1) : [body];
      for (const part of parts) {
        const verts = part.vertices;
        const len = verts.length;
        for (let i = 0; i < len; i++) {
          const v1 = verts[i];
          const v2 = verts[(i + 1) % len];
          const t = raySegmentIntersect(
            startX,
            startY,
            endX - startX,
            endY - startY,
            v1.x,
            v1.y,
            v2.x,
            v2.y
          );
          if (t !== null && t < closestT) {
            closestT = t;
            hitBody = body;
            hitPoint = {
              x: startX + (endX - startX) * t,
              y: startY + (endY - startY) * t,
            };
          }
        }
      }
    }

    return {
      beam: {
        x1: startX,
        y1: startY,
        x2: hitPoint.x,
        y2: hitPoint.y,
        hit: Boolean(hitBody),
      },
      hitBody,
      hitPoint,
      dirX,
      dirY,
    };
  }

  _updateLaser(emitter, bodies, dt) {
    const { beam, hitBody, hitPoint, dirX, dirY } = this._castLaser(emitter, bodies);
    this.laserBeams.push(beam);

    if (hitBody && hitBody.sb) {
      if (Math.random() < 0.35) {
        this.vfx.spawnLaserSparks(hitPoint.x, hitPoint.y);
      }
      if (!hitBody.sb.isBoundary) {
        this.sound.playLaserTick();
      }
      if (hitBody.sb.explosive) {
        this.igniteExplosive(hitBody, 0.06);
      } else if (hitBody.sb.destructible) {
        this.damageBody(hitBody, 48 * dt, hitPoint);
      }
      if (!hitBody.isStatic && !hitBody.sb._removed) {
        const push = 4.2 * dt * STEP_SCALE;
        Body.setVelocity(hitBody, {
          x: hitBody.velocity.x + dirX * push,
          y: hitBody.velocity.y + dirY * push,
        });
      }
    }
  }
}

function raySegmentIntersect(ox, oy, dx, dy, x1, y1, x2, y2) {
  const sx = x2 - x1;
  const sy = y2 - y1;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-8) return null;
  const qpx = x1 - ox;
  const qpy = y1 - oy;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * dy - qpy * dx) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return t;
  }
  return null;
}
