// Deterministic fixed-timestep (120Hz) physics simulation extensions
// All velocities/impulses are normalized to 60Hz-equivalent units or rad/sec so
// damage, explosions, bounces, and motors behave identically at ANY playback speed!

import {
  FIXED_DT,
  FIXED_HZ,
  STEP_SCALE,
  AMBIENT_TEMP,
  getBodyTempAtWorld,
  addHeatAtWorld,
  syncBodyTempStats,
  thermalCellToWorld,
  stabilizePhaseSpawnedBody,
  restoreCollisionPairIfUnpinned,
  clearCustomNoCollideForBody,
  createSuperBall,
  createWoodBox,
  createIceBlock,
  createTNT,
  createRagdoll,
  createGlassPane,
  createHeavyBall,
  LASER_COLOR_PRESETS,
  SPECTRUM_BANDS,
} from './entities.js';

const { Body, Composite, Constraint, Events, Vertices } = window.Matter;

const MAX_DYNAMIC_BODIES = 220;
const VEL_TO_60HZ = FIXED_HZ / 60; // 2.0 at 120Hz

export class SandboxSimulation {
  constructor(engine, vfx, sound, water = null, electric = null, wind = null) {
    this.engine = engine;
    this.world = engine.world;
    this.vfx = vfx;
    this.sound = sound;
    this.water = water;
    if (this.water) {
      this.water.onBodyDissolved = (b) => this.removeBodySafely(b);
    }
    this.electric = electric;
    this.wind = wind;
    this.activeKeys = new Set();
    this.justPressedKeys = new Set();
    this.laserBeams = [];
    this.boundaries = [];
    this.worldBounds = {
      floor: true,
      ceiling: false,
      leftWall: false,
      rightWall: false,
      boxWidth: 1360,
      boxHeight: 740,
      floorY: 792,
      ceilingY: 52,
      leftX: 20,
      rightX: 1380,
      centerX: 700,
    };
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
      this.sound.playImpact(mat, intensity, contact.x, contact.y);

      if (normalSpeed > 6.2) {
        const sparkColor =
          mat === 'metal' || mat === 'gear' ? '#fde047' : mat === 'glass' ? '#bae6fd' : '#fdba74';
        this.vfx.spawnImpactSparks(contact.x, contact.y, intensity, sparkColor, 7);
      }
    }

    // Electrical impact hooks (toggle switch impact flipping & live conductive collision sparks)
    this.electric?.handleCollisionImpact(bodyA, bodyB, normalSpeed, contact);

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

    // Contact Heat Conduction & Direct Fire Spread between touching solid bodies
    if (!bodyA.sb.isBoundary && !bodyB.sb.isBoundary && !bodyA.isSensor && !bodyB.isSensor) {
      this._conductHeatPair(bodyA, bodyB, pair.collision.supports?.[0]);
    }
  }

  _conductHeatPair(bodyA, bodyB, contactPt = null) {
    const sbA = bodyA.sb;
    const sbB = bodyB.sb;
    const pt = contactPt || {
      x: (bodyA.position.x + bodyB.position.x) * 0.5,
      y: (bodyA.position.y + bodyB.position.y) * 0.5,
    };

    const tA = getBodyTempAtWorld(bodyA, pt.x, pt.y);
    const tB = getBodyTempAtWorld(bodyB, pt.x, pt.y);
    const dT = tA - tB;

    if (Math.abs(dT) > 0.3) {
      const kEff = Math.sqrt((sbA.conductivity || 0.2) * (sbB.conductivity || 0.2));
      const mA = sbA.tCellThermalMass || sbA.thermalMass || 3.0;
      const mB = sbB.tCellThermalMass || sbB.thermalMass || 3.0;
      const minMass = Math.min(mA, mB);
      const maxQ = Math.abs(dT) * minMass * 0.36;
      const Q = Math.sign(dT) * Math.min(maxQ, Math.abs(dT) * kEff * Math.sqrt(mA * mB) * 3.4 * FIXED_DT);

      addHeatAtWorld(bodyA, pt.x, pt.y, -Q);
      addHeatAtWorld(bodyB, pt.x, pt.y, Q);

      // Steam hiss when hot surface (>130°C) contacts ice!
      const hotVsIce = (tA > 130 && sbB.kind === 'ice') || (tB > 130 && sbA.kind === 'ice');
      if (hotVsIce && Math.random() < 0.14) {
        this.vfx.spawnSteam(pt.x, pt.y, Math.min(1.5, Math.max(tA, tB) / 500));
        this.sound.playSizzle(Math.min(1.0, Math.max(tA, tB) / 650), pt.x, pt.y);
      }
    }

    // Direct burning flame contact accelerates local fire spread (延焼) at contact point!
    if (sbA.burning && !sbB.burning && tA > 200) {
      addHeatAtWorld(bodyB, pt.x, pt.y, 460 * FIXED_DT, -220, 900);
    }
    if (sbB.burning && !sbA.burning && tB > 200) {
      addHeatAtWorld(bodyA, pt.x, pt.y, 460 * FIXED_DT, -220, 900);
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
    this.sound.playBounce(contact.x, contact.y);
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
            : sb.kind === 'thermal'
            ? sb.thermalMode === 'cooler'
              ? '冷却'
              : 'バーナー'
            : sb.explosive
            ? '遠隔起爆'
            : sb.kind === 'blackhole'
            ? '重力場'
            : sb.kind === 'battery'
            ? sb.powerMode === 'storage'
              ? '蓄電池'
              : '電源'
            : sb.kind === 'switch'
            ? 'スイッチ'
            : sb.kind === 'fan'
            ? sb.fanMode === 'suck'
              ? '吸引ファン'
              : '送風機'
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
    this.sound.playShatter(body.sb.material, pos.x, pos.y);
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

      // Blast damage & localized thermal shock on facing side of nearby bodies
      if (body.sb.tGrid) {
        const faceRad = body.sb.radius || Math.min(body.sb.w || 40, body.sb.h || 40) * 0.45;
        const fx = body.position.x - nx * faceRad;
        const fy = body.position.y - ny * faceRad;
        const blastHeat = 950 * power * falloff * Math.min(3.5, Math.sqrt(body.sb.tCellThermalMass || 2));
        addHeatAtWorld(body, fx, fy, blastHeat, -220, 1450);
      }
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

  getAxleMountInfo(body) {
    if (!body) return null;
    for (const c of Composite.allConstraints(this.world)) {
      if (c._sbRemoved) continue;
      const k = c.sb?.kind;
      if (
        (k === 'pin' || k === 'motorPin' || k === 'suspension') &&
        (c.bodyA === body || c.bodyB === body)
      ) {
        const host = c.bodyA === body ? c.bodyB || null : c.bodyA || null;
        return { constraint: c, host };
      }
    }
    return null;
  }

  getBoltMountInfo(body) {
    if (!body) return null;
    for (const c of Composite.allConstraints(this.world)) {
      if (c._sbRemoved) continue;
      if (c.sb?.kind === 'bolt' && (c.bodyA === body || c.bodyB === body)) {
        const host = c.bodyA === body ? c.bodyB || null : c.bodyA || null;
        return { constraint: c, host };
      }
    }
    return null;
  }

  hasActiveAxleConstraint(body) {
    return Boolean(this.getAxleMountInfo(body));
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

    this.electric?.removeWiresForBody(body);
    clearCustomNoCollideForBody(this.world, body);

    const pairedToRemove = [];
    const constraints = Composite.allConstraints(this.world);
    for (let i = constraints.length - 1; i >= 0; i--) {
      const c = constraints[i];
      if (c.bodyA === body || c.bodyB === body) {
        if (c.sb?.kind === 'pistonRod') {
          const other = c.bodyA === body ? c.bodyB : c.bodyA;
          if (other && !other.sb?._removed) pairedToRemove.push(other);
        }
        this.removeConstraintSafely(c);
      }
    }
    Composite.remove(this.world, body);
    for (const p of pairedToRemove) {
      this.removeBodySafely(p);
    }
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
        this.sound.playSnap(midX, midY);
        this.vfx.spawnImpactSparks(midX, midY, 0.8, '#fde047', 9);
        this.vfx.spawnRing(midX, midY, '#fbbf24', 24);
      }
    }
  }

  // Called once per fixed 120Hz physics step
  update(dt = FIXED_DT) {
    this.laserBeams.length = 0;
    const bodies = Composite.allBodies(this.world);

    // Pre-step optical reset so photoSensors & prisms are order-independent across all laser emitters
    for (let i = 0; i < bodies.length; i++) {
      const sb = bodies[i].sb;
      if (!sb || sb._removed) continue;
      if (sb.kind === 'photoSensor') {
        sb.sensorHitIntensity = 0;
        sb.sensorHitColor = '';
        if (!sb.sensorHitColors) sb.sensorHitColors = new Set();
        else sb.sensorHitColors.clear();
      } else if (sb.kind === 'prism') {
        sb.prismGlow = 0;
      }
    }

    for (let i = bodies.length - 1; i >= 0; i--) {
      const body = bodies[i];
      const sb = body.sb;
      if (!sb || sb._removed) continue;

      // Phase-transition spawn grace window: caps any residual solver impulse right after solidification!
      if (sb.spawnGraceSteps > 0) {
        sb.spawnGraceSteps--;
        if (!body.isStatic) {
          const maxGraceSpd = 2.0; // 240 px/s at 120Hz
          const spd = Math.hypot(body.velocity.x, body.velocity.y);
          if (spd > maxGraceSpd) {
            const s = maxGraceSpd / spd;
            Body.setVelocity(body, { x: body.velocity.x * s, y: body.velocity.y * s });
          }
          if (Math.abs(body.angularVelocity) > 0.07) {
            Body.setAngularVelocity(body, Math.sign(body.angularVelocity) * 0.07);
          }
        }
      }

      // Independent spatial axis locks (X / Y / Rotation) on dynamic bodies
      if (!body.isStatic && !sb._beingDragged && (sb.lockX || sb.lockY || sb.lockAngle)) {
        if (sb.lockX || sb.lockY) {
          const tx = sb.lockX ? (sb.lockAnchorX ?? body.position.x) : body.position.x;
          const ty = sb.lockY ? (sb.lockAnchorY ?? body.position.y) : body.position.y;
          if (sb.lockX && sb.lockAnchorX === undefined) sb.lockAnchorX = body.position.x;
          if (sb.lockY && sb.lockAnchorY === undefined) sb.lockAnchorY = body.position.y;
          Body.setPosition(body, { x: tx, y: ty });
          Body.setVelocity(body, {
            x: sb.lockX ? 0 : body.velocity.x,
            y: sb.lockY ? 0 : body.velocity.y,
          });
        }
        if (sb.lockAngle) {
          if (sb.lockAnchorAngle === undefined) sb.lockAnchorAngle = body.angle;
          if (Number.isFinite(body.inertia)) {
            sb._savedFiniteInertia = body.inertia;
            Body.setInertia(body, Infinity);
          }
          if (Math.abs(body.angle - sb.lockAnchorAngle) > 1e-5) {
            Body.setAngle(body, sb.lockAnchorAngle);
          }
          if (body.angularVelocity !== 0) {
            Body.setAngularVelocity(body, 0);
          }
        }
      }

      if (sb.isMine && sb.armDelay > 0) {
        sb.armDelay = Math.max(0, sb.armDelay - dt);
      }

      if ((sb.kind === 'bouncer' || sb.kind === 'void') && sb.pulse > 0) {
        sb.pulse = Math.max(0, sb.pulse - dt * 3.5);
      }

      if (sb.kind === 'conveyor') {
        const hasKeys = Boolean(sb.keyForward || sb.keyReverse);
        const elecPower = (sb.voltage || 0) >= 3.0;
        let effSpeed = sb.conveyorSpeed;
        if (sb.electricControlled && !elecPower) {
          effSpeed = 0;
        } else if (hasKeys) {
          const fwd = sb.keyForward && this.activeKeys.has(sb.keyForward);
          const rev = sb.keyReverse && this.activeKeys.has(sb.keyReverse);
          const mag = Math.abs(sb.conveyorSpeed) || 5.0;
          effSpeed = fwd && !rev ? mag : rev && !fwd ? -mag : 0;
        } else if (sb.electricControlled && elecPower) {
          effSpeed = sb.conveyorSpeed * Math.min(2.0, Math.max(0.55, (sb.voltage || 12) / 12));
        }
        sb.activeSpeed = effSpeed;
        sb.beltOffset = (sb.beltOffset + effSpeed * dt * 26) % 28;
      }

      // Motorized axles & rotational brakes (supports key-bound Forward / Reverse / Brake,
      // electric power control, and relative angular drive when mounted onto a moving/rotating host body!)
      const hasMotorKeys = Boolean(sb.keyForward || sb.keyReverse || sb.keyBrake);
      if ((sb.motorRadPerSec || sb.motorBrake || hasMotorKeys) && !body.isStatic) {
        const axle = this.getAxleMountInfo(body);
        if (axle) {
          const hostOmega = axle.host && !axle.host.isStatic ? axle.host.angularVelocity : 0;
          const keyBraking = Boolean(sb.keyBrake && this.activeKeys.has(sb.keyBrake));
          // Electric motor axle accepts power from insulated axle-pin terminal (non-heating!), spinning body, OR host frame!
          const axleV = Math.max(sb.axleVoltage || 0, sb.voltage || 0, axle.host?.sb?.voltage || 0);
          const elecPower = axleV >= 3.0;
          const elecScale = sb.electricControlled
            ? elecPower
              ? Math.min(2.2, Math.max(0.5, axleV / 12))
              : 0
            : 1;
          const torque = Math.max(0.1, Math.min(5.0, sb.motorTorque ?? 1.0));
          // Scale motor torque proportionally to supplied electrical voltage so dying generator trickles can't spin heavy loads!
          const elecTorqueScale = sb.electricControlled
            ? elecPower
              ? Math.min(1.4, Math.max(0.18, axleV / 12))
              : 0
            : 1.0;
          const inertiaLoad = Math.max(0.4, Math.pow(Math.max(100, body.inertia || 2000) / 2200, 0.42));
          const maxStepDelta = (0.048 * torque * elecTorqueScale) / inertiaLoad;
          const applyMotorOmega = (targetOmega, baseGain) => {
            const gain = Math.min(0.92, baseGain * torque);
            const rawDelta = (targetOmega - body.angularVelocity) * gain;
            const clampedDelta = Math.max(-maxStepDelta, Math.min(maxStepDelta, rawDelta));
            Body.setAngularVelocity(body, body.angularVelocity + clampedDelta);
          };

          if (sb.motorBrake || keyBraking) {
            if (sb.separateBrakeTorque) {
              const bTorque = Math.max(0.1, Math.min(5.0, sb.brakeTorque ?? 1.0));
              const brakeGain = Math.min(0.98, 0.03 + 0.25 * bTorque);
              const maxBrakeDelta = (0.065 * bTorque) / inertiaLoad;
              const rawDelta = (hostOmega - body.angularVelocity) * brakeGain;
              const clamped = Math.max(-maxBrakeDelta, Math.min(maxBrakeDelta, rawDelta));
              Body.setAngularVelocity(body, body.angularVelocity + clamped);
            } else {
              const brakeGain = Math.min(0.94, 0.28 * Math.max(0.5, torque));
              Body.setAngularVelocity(
                body,
                body.angularVelocity + (hostOmega - body.angularVelocity) * brakeGain
              );
            }
          } else if (elecScale > 0 && (sb.keyForward || sb.keyReverse)) {
            const fwd = sb.keyForward && this.activeKeys.has(sb.keyForward);
            const rev = sb.keyReverse && this.activeKeys.has(sb.keyReverse);
            const mag = (Math.abs(sb.motorRadPerSec) || 8.0) * elecScale;
            if (fwd && !rev) {
              applyMotorOmega(hostOmega + mag * dt, 0.24);
            } else if (rev && !fwd) {
              applyMotorOmega(hostOmega - mag * dt, 0.24);
            }
          } else if (elecScale > 0 && sb.motorRadPerSec) {
            applyMotorOmega(hostOmega + sb.motorRadPerSec * elecScale * dt, 0.22);
          }
        } else {
          sb.motorRadPerSec = 0;
          sb.motorBrake = false;
        }
      }

      // Rocket Thruster propulsion & optional self-heating!
      if (sb.kind === 'thruster') {
        const elecPower = (sb.voltage || 0) >= 3.0;
        const firing = sb.electricControlled
          ? elecPower
          : sb.keyActivate
          ? this.activeKeys.has(sb.keyActivate)
          : Boolean(sb.alwaysOn);
        sb.isFiring = firing;
        if (firing) {
          const dirX = Math.cos(body.angle);
          const dirY = Math.sin(body.angle);
          const thrustMag = sb.thrust ?? 900;
          const tScale = sb.thrusterScale || 1.0;
          if (!body.isStatic) {
            // Apply physical force at thruster center -> accelerates attached bodies AND applies realistic torque!
            const forceScale = thrustMag * 0.000015;
            Body.applyForce(body, body.position, {
              x: dirX * forceScale,
              y: dirY * forceScale,
            });
          }
          // Visual exhaust flame & jet sound (scaled proportionally with thruster size!)
          const nozX = body.position.x - dirX * (sb.w * 0.5 + 4 * tScale);
          const nozY = body.position.y - dirY * (sb.w * 0.5 + 4 * tScale);
          if (Math.random() < 0.7) {
            this.vfx.spawnThrusterExhaust(nozX, nozY, dirX, dirY, (thrustMag / 900) * Math.sqrt(tScale));
          }
          this.sound.playThrusterTick(thrustMag / 900, nozX, nozY);
          // Optional rocket-chamber self-heating (heats thruster body itself -> glows red, heats bolted parts & water!)
          if (sb.selfHeat && sb.tGrid) {
            const heatRatio = Math.max(0.35, thrustMag / 1000);
            const chamberCap = Math.min(1380, 420 + heatRatio * 390);
            const heatJ = 720 * heatRatio * Math.max(0.7, tScale) * dt;
            addHeatAtWorld(body, body.position.x, body.position.y, heatJ, -220, chamberCap);
          }
          // Jet wash gently pushes nearby water behind the nozzle & heats close objects
          if (this.water && this.water.count > 0) {
            this._applyJetWashToWater(nozX, nozY, -dirX, -dirY, thrustMag);
          }
          this._applyConeThermal(
            body,
            bodies,
            nozX,
            nozY,
            -dirX,
            -dirY,
            110 * Math.max(0.75, tScale),
            34 * Math.max(0.75, tScale),
            240 * dt,
            650,
            false
          );
        }
      }

      if (sb.kind === 'thermal') {
        const elecPower = (sb.voltage || 0) >= 3.0;
        const active = sb.electricControlled
          ? elecPower
          : sb.keyActivate
          ? this.activeKeys.has(sb.keyActivate)
          : Boolean(sb.active);
        sb.isFiring = active;
        if (active) {
          this._updateThermalEmitter(body, bodies, dt);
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
            this.sound.playFuseBeep(sb.fuseTimer < 1.1, body.position.x, body.position.y);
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
        const elecPower = (sb.voltage || 0) >= 3.0;
        if (sb.electricControlled) {
          sb.timer = Math.max(0, sb.timer - dt);
          if (elecPower && sb.timer <= 0) {
            sb.timer = Math.max(0.03, sb.interval);
            if (sb.spawnType === 'water' || this.getDynamicBodyCount() < MAX_DYNAMIC_BODIES) {
              this._spawnFromEmitter(body);
            }
          }
        } else if (sb.keyActivate) {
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
        const elecPower = (sb.voltage || 0) >= 3.0;
        const active = sb.electricControlled
          ? elecPower
          : sb.keyActivate
          ? this.activeKeys.has(sb.keyActivate)
          : true;
        sb.isFiring = active;
        if (active) {
          sb.spinPhase += dt * 4.5;
          this._updateBlackHole(body, bodies, dt);
        }
      }

      if (sb.kind === 'laser') {
        const elecPower = (sb.voltage || 0) >= 3.0;
        const active = sb.electricControlled
          ? elecPower
          : sb.keyActivate
          ? this.activeKeys.has(sb.keyActivate)
          : Boolean(sb.laserActive);
        sb.isFiring = active;
        if (active) {
          this._updateLaser(body, bodies, dt);
        }
      }

      // Per-body Thermal Simulation: ambient cooling, combustion/fire spread, ice melting, glass thermal shock
      if (!sb.isBoundary && !sb._removed) {
        this._updateBodyThermal(body, bodies, dt);
        if (sb._removed) continue;
      }

      // Clean up stray dynamic objects only if they fall/drift very far off the arena
      if (!body.isStatic && (body.position.y > 6000 || body.position.y < -6000 || Math.abs(body.position.x) > 98000)) {
        this.removeBodySafely(body);
      }
    }

    // Finalize photoSensor states from all reflected/refracted laser beams BEFORE electrical solver runs!
    for (let i = 0; i < bodies.length; i++) {
      const sb = bodies[i].sb;
      if (!sb || sb._removed || sb.kind !== 'photoSensor') continue;
      const filter = sb.sensorFilter || 'any';
      const matched =
        (sb.sensorHitIntensity || 0) >= 0.05 &&
        (filter === 'any' || (sb.sensorHitColors && sb.sensorHitColors.has(filter)));
      sb.sensorLit = matched;
      sb.sensorActiveOut = sb.sensorTrigger === 'blocked' ? !matched : matched;
    }

    // Step Electrical & Circuit solver BEFORE clearing edge-triggered keys (so toggle switches see justPressedKeys!)
    this.electric?.stepFrom120Hz(this, dt);

    // Consume edge-triggered key presses after step
    this.justPressedKeys.clear();

    // Check tension-snapping on breakable ropes & timing belts
    this._updateBreakableConstraints();

    // Update 2D SPH water particles deterministically at fixed 60Hz (every 2x 120Hz steps)
    if (this.water && this.water.count > 0) {
      this.water.stepFrom120Hz(this.worldBounds || 792);
    }

    // Update Wind, Aerodynamic Drag/Lift, Windmill Torque & Electric Fans (60Hz deterministic + 120Hz blades)
    this.wind?.stepFrom120Hz(this, dt);

    // Post-fluid grace velocity clamp so newly solidified bodies stay calm leaving the step
    const postBodies = Composite.allBodies(this.world);
    for (let i = 0; i < postBodies.length; i++) {
      const b = postBodies[i];
      if (!b.isStatic && b.sb?.spawnGraceSteps > 0) {
        const spd = Math.hypot(b.velocity.x, b.velocity.y);
        if (spd > 2.0) {
          const s = 2.0 / spd;
          Body.setVelocity(b, { x: b.velocity.x * s, y: b.velocity.y * s });
        }
        if (Math.abs(b.angularVelocity) > 0.07) {
          Body.setAngularVelocity(b, Math.sign(b.angularVelocity) * 0.07);
        }
      }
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

  // Used while paused to keep laser beam preview (reflections, refractions, dispersion & sensor aim) accurate
  computeLaserPreview() {
    this.laserBeams.length = 0;
    const bodies = Composite.allBodies(this.world);
    for (let i = 0; i < bodies.length; i++) {
      const sb = bodies[i].sb;
      if (!sb || sb._removed) continue;
      if (sb.kind === 'photoSensor') {
        sb.sensorHitIntensity = 0;
        sb.sensorHitColor = '';
        if (!sb.sensorHitColors) sb.sensorHitColors = new Set();
        else sb.sensorHitColors.clear();
      } else if (sb.kind === 'prism') {
        sb.prismGlow = 0;
      }
    }
    for (const emitter of bodies) {
      if (
        emitter.sb?.kind === 'laser' &&
        (emitter.sb.electricControlled
          ? (emitter.sb.voltage || 0) >= 3.0
          : emitter.sb.laserActive && !emitter.sb.keyActivate)
      ) {
        this._traceLaserEmitter(emitter, bodies, 0, false);
      }
    }
    for (let i = 0; i < bodies.length; i++) {
      const sb = bodies[i].sb;
      if (!sb || sb._removed || sb.kind !== 'photoSensor') continue;
      const filter = sb.sensorFilter || 'any';
      const matched =
        (sb.sensorHitIntensity || 0) >= 0.05 &&
        (filter === 'any' || (sb.sensorHitColors && sb.sensorHitColors.has(filter)));
      sb.sensorLit = matched;
      sb.sensorActiveOut = sb.sensorTrigger === 'blocked' ? !matched : matched;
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

    if ((sb.spawnType === 'water' || sb.spawnType === 'oil' || sb.spawnType === 'magma' || sb.spawnType === 'acid') && this.water) {
      const amount = Math.max(1, Math.round(sb.waterAmount ?? 3));
      const spread = 4 + amount * 1.4;
      const carryVx = spawner.isStatic ? 0 : spawner.velocity.x * FIXED_HZ;
      const carryVy = spawner.isStatic ? 0 : spawner.velocity.y * FIXED_HZ;
      this.water.spawnStream(
        sx,
        sy,
        amount,
        spread,
        carryVx + dirX * launchPxPerSec,
        carryVy + dirY * launchPxPerSec,
        sb.waterRadius ?? 6,
        { type: sb.spawnType }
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
    } else if (sb.spawnType === 'ice') {
      const b = createIceBlock(sx, sy, 40, 40);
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
      // Convert px/s launch speed into 120Hz Matter.js step velocity + inherit carrier velocity
      const carryVx = spawner.isStatic ? 0 : spawner.velocity.x;
      const carryVy = spawner.isStatic ? 0 : spawner.velocity.y;
      const vx = carryVx + dirX * (launchPxPerSec / 60) * STEP_SCALE;
      const vy = carryVy + dirY * (launchPxPerSec / 60) * STEP_SCALE;
      for (const b of spawnedBodies) {
        Body.setVelocity(b, { x: vx, y: vy });
      }
      sb.pulse = 1;
      this.vfx.spawnRing(sx, sy, '#818cf8', 28);
      this.sound.playSpawn(sx, sy);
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

  // Live Hold-to-Attract / Hold-to-Repel cursor force field (affects rigid bodies AND SPH water smoothly!)
  applyCursorForceField(worldPt, mode = 'attract', radius = 230, power = 1.2, dt = FIXED_DT) {
    if (!worldPt) return;
    const cx = worldPt.x;
    const cy = worldPt.y;
    const isRepel = mode === 'repel';
    const sign = isRepel ? 1 : -1;
    const bodies = Composite.allBodies(this.world);

    if (Math.random() < 0.26) {
      if (isRepel) {
        this.vfx.spawnImpactSparks(cx, cy, 0.35, '#38bdf8', 2);
      } else {
        this.vfx.spawnVortexParticle(cx, cy, radius * 0.78);
      }
    }

    for (let i = 0; i < bodies.length; i++) {
      const body = bodies[i];
      if (body.isStatic || body.isSensor || !body.sb || body.sb._removed || body.sb.isBoundary) continue;
      const dx = body.position.x - cx;
      const dy = body.position.y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > radius) continue;

      if (!isRepel && dist < 24) {
        // Soft core capture damping so attracted objects gather cleanly at the cursor instead of slingshotting!
        Body.setVelocity(body, {
          x: body.velocity.x * 0.92 - dx * 0.015,
          y: body.velocity.y * 0.92 - dy * 0.015,
        });
        continue;
      }

      const safeDist = Math.max(8, dist);
      const nx = dx / safeDist;
      const ny = dy / safeDist;
      const falloff = Math.pow(Math.max(0, 1 - dist / radius), 0.72);
      const massFactor = 1 / Math.pow(Math.max(0.45, body.mass), 0.3);
      const accelPx = 1750 * power * falloff * massFactor;
      const dv = (accelPx * dt) / 60;
      const damp = !isRepel && dist < 72 ? 0.978 : 1.0;

      let nvx = body.velocity.x * damp + nx * sign * dv;
      let nvy = body.velocity.y * damp + ny * sign * dv;
      const maxSpd = 34;
      const spd = Math.hypot(nvx, nvy);
      if (spd > maxSpd) {
        const s = maxSpd / spd;
        nvx *= s;
        nvy *= s;
      }
      Body.setVelocity(body, { x: nvx, y: nvy });
    }

    // Pull or push SPH fluid particles smoothly inside the cursor field as well!
    if (this.water && this.water.count > 0) {
      const particles = this.water.particles;
      const rSq = radius * radius;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const dx = p.x - cx;
        const dy = p.y - cy;
        const dSq = dx * dx + dy * dy;
        if (dSq > rSq) continue;
        const dist = Math.sqrt(dSq);
        if (!isRepel && dist < 26) {
          p.vx = p.vx * 0.82 - dx * 1.4;
          p.vy = p.vy * 0.82 - dy * 1.4;
          continue;
        }
        const safeDist = Math.max(8, dist);
        const falloff = Math.pow(Math.max(0, 1 - dist / radius), 0.72);
        const wDv = 1950 * power * falloff * dt;
        const wDamp = !isRepel && dist < 88 ? 0.945 : 1.0;
        p.vx = p.vx * wDamp + (dx / safeDist) * sign * wDv;
        p.vy = p.vy * wDamp + (dy / safeDist) * sign * wDv;
      }
    }
  }

  _getOpticalProps(body) {
    const sb = body?.sb;
    if (!sb) return { type: 'opaque' };
    if (sb.kind === 'mirror') {
      const mode = sb.mirrorMode === 'splitter' ? 'splitter' : 'mirror';
      return {
        type: 'mirror',
        mode,
        reflectivity: Math.max(0.1, Math.min(1.0, sb.reflectivity ?? (mode === 'splitter' ? 0.5 : 0.98))),
      };
    }
    if (sb.kind === 'prism') {
      return {
        type: 'refractive',
        isPrism: true,
        ior: Math.max(1.1, Math.min(2.4, sb.refractiveIndex ?? 1.52)),
        dispersion: Math.max(0, Math.min(2.0, sb.dispersion ?? 1.0)),
        loss: 0.02,
      };
    }
    if (sb.kind === 'glass' || (sb.kind === 'polygon' && sb.polyMaterial === 'glass')) {
      return {
        type: 'refractive',
        isPrism: false,
        ior: 1.5,
        dispersion: 0,
        loss: 0.05,
      };
    }
    if (sb.kind === 'ice' || (sb.kind === 'polygon' && sb.polyMaterial === 'ice')) {
      return {
        type: 'refractive',
        isPrism: false,
        ior: 1.31,
        dispersion: 0,
        loss: 0.08,
      };
    }
    return { type: 'opaque' };
  }

  _castRaySegment(ox, oy, dx, dy, maxDist, bodies, opts) {
    const endX = ox + dx * maxDist;
    const endY = oy + dy * maxDist;
    const minX = ox < endX ? ox : endX;
    const maxX = ox > endX ? ox : endX;
    const minY = oy < endY ? oy : endY;
    const maxY = oy > endY ? oy : endY;

    const { emitter, ignoreBody, insideBody, depth } = opts;
    const emitterIgnore = depth === 0 ? emitter?.collisionFilter?.sbIgnore : null;
    const emitterGroup = depth === 0 ? emitter?.collisionFilter?.group : 0;

    let closestT = 1.000001;
    let hitBody = null;
    let hitX = endX;
    let hitY = endY;
    let hitNx = -dx;
    let hitNy = -dy;

    for (let bi = 0; bi < bodies.length; bi++) {
      const body = bodies[bi];
      if (body.isSensor || body.sb?._removed) continue;
      if (depth === 0 && body === emitter) continue;
      if (body === ignoreBody) continue;
      if (emitterIgnore && body.sb?.id && emitterIgnore.has(body.sb.id)) continue;
      if (emitterGroup < 0 && body.collisionFilter?.group === emitterGroup) continue;

      const b = body.bounds;
      if (b.max.x < minX || b.min.x > maxX || b.max.y < minY || b.min.y > maxY) continue;

      const parts = body.parts.length > 1 ? body.parts.slice(1) : [body];
      const isCompoundInside = body === insideBody && parts.length > 1;

      for (let pi = 0; pi < parts.length; pi++) {
        const part = parts[pi];
        const verts = part.vertices;
        const len = verts.length;
        for (let i = 0; i < len; i++) {
          const v1 = verts[i];
          const v2 = verts[(i + 1) % len];
          const t = raySegmentIntersect(
            ox,
            oy,
            endX - ox,
            endY - oy,
            v1.x,
            v1.y,
            v2.x,
            v2.y
          );
          if (t === null || t <= 1e-6 || t >= closestT) continue;

          const hx = ox + (endX - ox) * t;
          const hy = oy + (endY - oy) * t;

          // Ignore internal shared triangulation seams when traveling inside a compound concave glass polygon!
          if (isCompoundInside) {
            const probe = { x: hx + dx * 1.6, y: hy + dy * 1.6 };
            let stillInside = false;
            for (let oi = 0; oi < parts.length; oi++) {
              if (oi === pi) continue;
              if (Vertices.contains(parts[oi].vertices, probe)) {
                stillInside = true;
                break;
              }
            }
            if (stillInside) continue;
          }

          const ex = v2.x - v1.x;
          const ey = v2.y - v1.y;
          const elen = Math.hypot(ex, ey);
          if (elen < 1e-6) continue;
          let nx = -ey / elen;
          let ny = ex / elen;
          const midX = (v1.x + v2.x) * 0.5;
          const midY = (v1.y + v2.y) * 0.5;
          if (nx * (midX - part.position.x) + ny * (midY - part.position.y) < 0) {
            nx = -nx;
            ny = -ny;
          }

          closestT = t;
          hitBody = body;
          hitX = hx;
          hitY = hy;
          hitNx = nx;
          hitNy = ny;
        }
      }
    }

    if (!hitBody) return null;
    return {
      body: hitBody,
      x: hitX,
      y: hitY,
      nx: hitNx,
      ny: hitNy,
      dist: closestT * maxDist,
    };
  }

  _traceLaserEmitter(emitter, bodies, dt, applyEffects) {
    const sb = emitter.sb;
    const dirX = Math.cos(emitter.angle);
    const dirY = Math.sin(emitter.angle);
    const startX = emitter.position.x + dirX * 26;
    const startY = emitter.position.y + dirY * 26;
    const maxRange = sb.laserRange || 2400;
    const colorKey = LASER_COLOR_PRESETS[sb.laserColor] ? sb.laserColor : 'red';
    const preset = LASER_COLOR_PRESETS[colorKey];
    const power = Math.max(0.2, Math.min(3.0, sb.laserPower ?? 1.0));

    const MAX_BOUNCES = 14;
    const MAX_SEGMENTS = 96;
    const MIN_INTENSITY = 0.06;
    const EPS = 0.65;

    const queue = [
      {
        x: startX,
        y: startY,
        dx: dirX,
        dy: dirY,
        rangeLeft: maxRange,
        intensity: 1.0,
        power,
        colorKey,
        colorHex: preset.hex,
        dn: preset.dn || 0,
        isWhite: Boolean(preset.spectral),
        depth: 0,
        insideBody: null,
        ignoreBody: null,
      },
    ];

    let emitted = 0;
    let head = 0;

    while (head < queue.length && emitted < MAX_SEGMENTS) {
      const ray = queue[head++];
      if (ray.rangeLeft < 2 || ray.intensity < MIN_INTENSITY) continue;

      const hit = this._castRaySegment(ray.x, ray.y, ray.dx, ray.dy, ray.rangeLeft, bodies, {
        emitter,
        ignoreBody: ray.ignoreBody,
        insideBody: ray.insideBody,
        depth: ray.depth,
      });

      if (!hit) {
        this.laserBeams.push({
          x1: ray.x,
          y1: ray.y,
          x2: ray.x + ray.dx * ray.rangeLeft,
          y2: ray.y + ray.dy * ray.rangeLeft,
          color: ray.colorHex,
          intensity: ray.intensity,
          power: ray.power,
          hit: false,
          hitType: 'none',
        });
        emitted++;
        continue;
      }

      const hitBody = hit.body;
      const hx = hit.x;
      const hy = hit.y;
      const nx = hit.nx;
      const ny = hit.ny;
      const remRange = ray.rangeLeft - hit.dist;
      const opt = this._getOpticalProps(hitBody);

      if (opt.type === 'mirror') {
        this.laserBeams.push({
          x1: ray.x,
          y1: ray.y,
          x2: hx,
          y2: hy,
          color: ray.colorHex,
          intensity: ray.intensity,
          power: ray.power,
          hit: true,
          hitType: 'reflect',
        });
        emitted++;

        if (ray.depth < MAX_BOUNCES && remRange > 6) {
          const dDotN = ray.dx * nx + ray.dy * ny;
          const fnx = dDotN > 0 ? -nx : nx;
          const fny = dDotN > 0 ? -ny : ny;
          const dn = ray.dx * fnx + ray.dy * fny;
          let rx = ray.dx - 2 * dn * fnx;
          let ry = ray.dy - 2 * dn * fny;
          const rLen = Math.hypot(rx, ry) || 1;
          rx /= rLen;
          ry /= rLen;

          const reflI = ray.intensity * opt.reflectivity;
          if (reflI >= MIN_INTENSITY) {
            queue.push({
              x: hx + rx * EPS + fnx * 0.4,
              y: hy + ry * EPS + fny * 0.4,
              dx: rx,
              dy: ry,
              rangeLeft: remRange,
              intensity: reflI,
              power: ray.power,
              colorKey: ray.colorKey,
              colorHex: ray.colorHex,
              dn: ray.dn,
              isWhite: ray.isWhite,
              depth: ray.depth + 1,
              insideBody: null,
              ignoreBody: null,
            });
          }

          if (opt.mode === 'splitter') {
            const transI = ray.intensity * (1 - opt.reflectivity) * 0.96;
            if (transI >= MIN_INTENSITY) {
              queue.push({
                x: hx + ray.dx * EPS,
                y: hy + ray.dy * EPS,
                dx: ray.dx,
                dy: ray.dy,
                rangeLeft: remRange,
                intensity: transI,
                power: ray.power,
                colorKey: ray.colorKey,
                colorHex: ray.colorHex,
                dn: ray.dn,
                isWhite: ray.isWhite,
                depth: ray.depth + 1,
                insideBody: null,
                ignoreBody: hitBody,
              });
            }
          }
        }
        continue;
      }

      if (opt.type === 'refractive') {
        this.laserBeams.push({
          x1: ray.x,
          y1: ray.y,
          x2: hx,
          y2: hy,
          color: ray.colorHex,
          intensity: ray.intensity,
          power: ray.power,
          hit: true,
          hitType: 'refract',
        });
        emitted++;

        if (opt.isPrism && hitBody.sb) {
          hitBody.sb.prismGlow = Math.min(1, (hitBody.sb.prismGlow || 0) + ray.intensity * 0.7);
        }

        // Only very high-power (>1.7x) lasers slightly warm regular glass/ice; prisms stay crisp optical crystal
        if (applyEffects && !opt.isPrism && ray.power > 1.7 && hitBody.sb?.tGrid) {
          const eff = ray.intensity * (ray.power - 1.5);
          addHeatAtWorld(hitBody, hx, hy, 210 * eff * dt, -220, 1200);
        }

        if (ray.depth < MAX_BOUNCES && remRange > 6) {
          const dDotOut = ray.dx * nx + ray.dy * ny;
          const entering = dDotOut < 0;
          const fnx = entering ? nx : -nx;
          const fny = entering ? ny : -ny;
          const cosI = Math.max(0, Math.min(1, -(ray.dx * fnx + ray.dy * fny)));

          if (entering && opt.isPrism && ray.isWhite && opt.dispersion > 0.05) {
            // Split white light into 7 vivid spectral rainbow rays via wavelength-dependent Snell's Law!
            const bandInt = Math.max(0.32, ray.intensity * 0.56);
            for (let bi = 0; bi < SPECTRUM_BANDS.length; bi++) {
              const band = SPECTRUM_BANDS[bi];
              const bandIOR = Math.max(1.06, Math.min(2.85, opt.ior + band.dn * opt.dispersion));
              const eta = 1.0 / bandIOR;
              const k = 1 - eta * eta * (1 - cosI * cosI);
              if (k < 0) continue;
              const c = eta * cosI - Math.sqrt(k);
              let tx = eta * ray.dx + c * fnx;
              let ty = eta * ray.dy + c * fny;
              const tLen = Math.hypot(tx, ty) || 1;
              tx /= tLen;
              ty /= tLen;
              queue.push({
                x: hx + tx * EPS - fnx * 0.3,
                y: hy + ty * EPS - fny * 0.3,
                dx: tx,
                dy: ty,
                rangeLeft: remRange,
                intensity: bandInt,
                power: ray.power,
                colorKey: band.key,
                colorHex: band.hex,
                dn: band.dn,
                isWhite: false,
                depth: ray.depth + 1,
                insideBody: hitBody,
                ignoreBody: null,
              });
            }
          } else {
            const matIOR = Math.max(1.05, Math.min(2.85, opt.ior + (opt.isPrism ? ray.dn * opt.dispersion : 0)));
            const eta = entering ? 1.0 / matIOR : matIOR;
            const k = 1 - eta * eta * (1 - cosI * cosI);
            const nextI = ray.intensity * (1 - opt.loss);
            if (nextI >= MIN_INTENSITY) {
              if (k < 0) {
                // True Total Internal Reflection (TIR) inside prism / glass / ice!
                let rx = ray.dx + 2 * cosI * fnx;
                let ry = ray.dy + 2 * cosI * fny;
                const rLen = Math.hypot(rx, ry) || 1;
                rx /= rLen;
                ry /= rLen;
                queue.push({
                  x: hx + rx * EPS + fnx * 0.35,
                  y: hy + ry * EPS + fny * 0.35,
                  dx: rx,
                  dy: ry,
                  rangeLeft: remRange,
                  intensity: nextI,
                  power: ray.power,
                  colorKey: ray.colorKey,
                  colorHex: ray.colorHex,
                  dn: ray.dn,
                  isWhite: ray.isWhite,
                  depth: ray.depth + 1,
                  insideBody: hitBody,
                  ignoreBody: null,
                });
              } else {
                const c = eta * cosI - Math.sqrt(k);
                let tx = eta * ray.dx + c * fnx;
                let ty = eta * ray.dy + c * fny;
                const tLen = Math.hypot(tx, ty) || 1;
                tx /= tLen;
                ty /= tLen;
                queue.push({
                  x: hx + tx * EPS - fnx * 0.3,
                  y: hy + ty * EPS - fny * 0.3,
                  dx: tx,
                  dy: ty,
                  rangeLeft: remRange,
                  intensity: nextI,
                  power: ray.power,
                  colorKey: ray.colorKey,
                  colorHex: ray.colorHex,
                  dn: ray.dn,
                  isWhite: ray.isWhite,
                  depth: ray.depth + 1,
                  insideBody: entering ? hitBody : null,
                  ignoreBody: null,
                });
              }
            }
          }
        }
        continue;
      }

      // Opaque target hit!
      this.laserBeams.push({
        x1: ray.x,
        y1: ray.y,
        x2: hx,
        y2: hy,
        color: ray.colorHex,
        intensity: ray.intensity,
        power: ray.power,
        hit: true,
        hitType: 'stop',
      });
      emitted++;

      const hitSb = hitBody.sb;
      if (!hitSb) continue;

      if (hitSb.kind === 'photoSensor') {
        const strength = ray.intensity * ray.power;
        if (strength > (hitSb.sensorHitIntensity || 0)) {
          hitSb.sensorHitIntensity = strength;
          hitSb.sensorHitColor = ray.colorHex;
        }
        if (!hitSb.sensorHitColors) hitSb.sensorHitColors = new Set();
        if (ray.isWhite) {
          hitSb.sensorHitColors.add('white');
          for (let bi = 0; bi < SPECTRUM_BANDS.length; bi++) {
            hitSb.sensorHitColors.add(SPECTRUM_BANDS[bi].key);
          }
        } else {
          hitSb.sensorHitColors.add(ray.colorKey);
        }
        continue;
      }

      if (!applyEffects) continue;

      const effPower = ray.intensity * ray.power;
      if (effPower >= 0.28 && Math.random() < Math.min(0.45, 0.35 * effPower)) {
        this.vfx.spawnLaserSparks(hx, hy, ray.colorHex);
      }
      if (!hitSb.isBoundary && effPower >= 0.3) {
        this.sound.playLaserTick(hx, hy);
      }
      // Intense focused laser heating right at hitPoint (can heat metal past 1280°C to melt!)
      if (!hitSb.isBoundary && hitSb.tGrid && effPower >= 0.28) {
        const cw = hitSb.tCellW || 24;
        const ch = hitSb.tCellH || 24;
        const megaSpotScale = Math.min(2.8, Math.max(1.0, Math.sqrt((cw * ch) / 576)));
        addHeatAtWorld(hitBody, hx, hy, 1650 * effPower * megaSpotScale * dt, -220, 1620);
      }
      if (effPower >= 0.28) {
        this.water?.igniteOilInRadius(hx, hy, 26, 260);
        if (hitSb.explosive) {
          this.igniteExplosive(hitBody, 0.06);
        } else if (hitSb.destructible) {
          this.damageBody(hitBody, 48 * effPower * dt, { x: hx, y: hy });
        }
      }
      if (!hitBody.isStatic && !hitSb._removed && effPower >= 0.28) {
        const push = 4.2 * effPower * dt * STEP_SCALE;
        Body.setVelocity(hitBody, {
          x: hitBody.velocity.x + ray.dx * push,
          y: hitBody.velocity.y + ray.dy * push,
        });
      }
    }
  }

  _updateLaser(emitter, bodies, dt) {
    this._traceLaserEmitter(emitter, bodies, dt, true);
  }

  _diffuseBodyGrid(body, dt) {
    const sb = body.sb;
    const g = sb.tGrid;
    if (!g) return;
    const nx = sb.tNx || 1;
    const ny = sb.tNy || 1;
    const len = g.length;

    if (len > 1) {
      const buf = sb.tBuf;
      // Physical anisotropic 2D Fourier heat diffusion scaled by (24px / cellW)^2 & (24px / cellH)^2
      // with strict 2D explicit CFL stability clamp (alphaX + alphaY <= 0.42 < 0.50).
      // Keeps physical thermal diffusion speed (px^2/s) invariant regardless of block dimensions!
      const cellW = sb.tCellW || Math.max(12, (sb.w || (sb.radius ? sb.radius * 2 : 40)) / nx);
      const cellH = sb.tCellH || Math.max(12, (sb.h || (sb.radius ? sb.radius * 2 : 40)) / ny);
      const baseAlpha = ((sb.conductivity || 0.2) * 3.8 * dt) / Math.max(0.5, sb.specificHeat || 1.0);
      const rx = 24 / Math.max(14, cellW);
      const ry = 24 / Math.max(14, cellH);
      const rawAx = Math.min(0.22, baseAlpha * Math.min(1.8, rx * rx));
      const rawAy = Math.min(0.22, baseAlpha * Math.min(1.8, ry * ry));
      const sumA = rawAx + rawAy;
      const cfl = sumA > 0.42 ? 0.42 / sumA : 1.0;
      const alphaX = rawAx * cfl;
      const alphaY = rawAy * cfl;

      for (let y = 0; y < ny; y++) {
        const row = y * nx;
        for (let x = 0; x < nx; x++) {
          const i = row + x;
          const c = g[i];
          let diffX = 0;
          let diffY = 0;
          if (x > 0) diffX += g[i - 1] - c;
          if (x < nx - 1) diffX += g[i + 1] - c;
          if (y > 0) diffY += g[i - nx] - c;
          if (y < ny - 1) diffY += g[i + nx] - c;
          buf[i] = c + diffX * alphaX + diffY * alphaY;
        }
      }
      g.set(buf);
    }

    syncBodyTempStats(body);
  }

  _radiateHeatFromBody(body, bodies, dt) {
    const sb = body.sb;
    const isHot = sb.maxTemp > 65;
    const isCold = sb.minTemp < -25;
    if (!isHot && !isCold) return;

    const srcTemp = isHot ? sb.maxTemp : sb.minTemp;
    const excess = srcTemp - AMBIENT_TEMP;
    const absEx = Math.abs(excess);
    const maxGap = Math.min(200, 44 + absEx * 0.14);
    const radA = sb.radius || Math.max(sb.w || 36, sb.h || 36) * 0.5;

    // Pick hottest (or coldest) cell as radiation source position for spatial accuracy!
    let srcX = body.position.x;
    let srcY = body.position.y;
    if (sb.tGrid && sb.tGrid.length > 1) {
      const g = sb.tGrid;
      let bestIdx = 0;
      let bestVal = g[0];
      for (let i = 1; i < g.length; i++) {
        if ((isHot && g[i] > bestVal) || (!isHot && g[i] < bestVal)) {
          bestVal = g[i];
          bestIdx = i;
        }
      }
      const nx = sb.tNx || 1;
      const pt = thermalCellToWorld(body, bestIdx % nx, Math.floor(bestIdx / nx));
      srcX = pt.x;
      srcY = pt.y;
    }

    let totalEmittedQ = 0;
    for (let j = 0; j < bodies.length; j++) {
      const other = bodies[j];
      if (other === body || !other.sb || other.sb._removed || other.sb.isBoundary || other.isSensor) continue;
      if (!other.sb.tGrid) continue;

      const dx = other.position.x - srcX;
      const dy = other.position.y - srcY;
      const radB = other.sb.radius || Math.max(other.sb.w || 36, other.sb.h || 36) * 0.5;
      const maxCenterDist = radA + radB + maxGap;
      const dSq = dx * dx + dy * dy;
      if (dSq > maxCenterDist * maxCenterDist || dSq < 1) continue;

      const dist = Math.sqrt(dSq);
      const gap = Math.max(1, dist - radA * 0.65 - radB * 0.75);
      if (gap > maxGap) continue;

      // Facing surface point on `other` receives the radiated / convected heat!
      const nxDir = dx / dist;
      const nyDir = dy / dist;
      const hitX = other.position.x - nxDir * Math.min(radB * 0.8, dist * 0.5);
      const hitY = other.position.y - nyDir * Math.min(radB * 0.8, dist * 0.5);

      const dstTemp = getBodyTempAtWorld(other, hitX, hitY);
      const dT = srcTemp - dstTemp;
      if (Math.abs(dT) < 8) continue;

      // Near-field inverse-square radiation + rising hot-air convection plume above hot objects!
      const att = 1 / ((1 + gap * 0.042) * (1 + gap * 0.042));
      const convectionBoost =
        dT > 0 && dy < 12 ? 1.0 + Math.min(1.5, (-dy / Math.max(12, dist)) * 1.65) : 1.0;
      const radStrength = sb.burning ? 1.5 : 1.05;
      const Q = dT * att * convectionBoost * radStrength * 2.1 * dt;

      addHeatAtWorld(other, hitX, hitY, Q, -220, Math.max(srcTemp, dstTemp));
      totalEmittedQ += Q;
    }

    // Small realistic radiative energy loss from emitter
    if (totalEmittedQ !== 0) {
      addHeatAtWorld(body, srcX, srcY, -totalEmittedQ * 0.18);
    }
  }

  _updateBodyThermal(body, bodies, dt) {
    const sb = body.sb;
    if (!sb.tGrid) return;

    // 1. Internal 2D heat diffusion along the body's spatial grid
    this._diffuseBodyGrid(body, dt);

    const g = sb.tGrid;
    const len = g.length;
    const nx = sb.tNx || 1;

    // 2. Auto-ignition & explosive cook-off based on HOTTEST local cell!
    if (sb.flammable && !sb.burning && sb.maxTemp >= (sb.ignitionTemp || 260)) {
      sb.burning = true;
      this.vfx.spawnFire(body.position.x, body.position.y, 1.1);
    }
    if (sb.explosive && !sb._ignited && sb.maxTemp >= (sb.ignitionTemp || 210)) {
      this.igniteExplosive(body, 0.16);
    }

    // 3. Ambient cooling / heating scaled by true surface-area-to-thermal-mass ratio!
    // (Big heavy metal blocks hold heat much longer than tiny pieces; off burners/coolers also relax to 20°C!)
    const coolRate = sb.surfaceCoolRate || 0.012;
    const isActiveThermal = sb.kind === 'thermal' && sb.isFiring;
    if (!isActiveThermal) {
      for (let i = 0; i < len; i++) {
        const t = g[i];
        if (sb.kind === 'ice' && t < 0) {
          // Sub-zero ice warms gently in room air so ice castles hold shape until heated
          g[i] = Math.min(0, t + Math.min(0.45, coolRate * 24) * dt);
        } else if (!sb.burning || t < 200) {
          g[i] = t + (AMBIENT_TEMP - t) * coolRate * dt;
        }
      }
    }

    // 4. Active combustion (wood / domino): heat & flames localized to HOT burning cells!
    if (sb.burning) {
      let burningCells = 0;
      for (let i = 0; i < len; i++) {
        if (g[i] >= 185) {
          burningCells++;
          g[i] += (540 - g[i]) * 1.45 * dt;
          if (Math.random() < 0.28 / Math.sqrt(len)) {
            const pt = thermalCellToWorld(body, i % nx, Math.floor(i / nx));
            this.vfx.spawnFire(pt.x, pt.y - 4, 0.85 + (sb.burnFuel ?? 1) * 0.35);
            if (Math.random() < 0.22) this.sound.playFireTick(false, pt.x, pt.y);
          }
        }
      }

      if (burningCells === 0) {
        sb.burning = false;
        this.vfx.spawnSteam(body.position.x, body.position.y, 0.9);
      } else {
        const burnFrac = burningCells / len;
        sb.burnFuel = Math.max(0, (sb.burnFuel ?? 1.0) - dt * (0.045 + 0.055 * burnFrac));
        if (sb.burnFuel <= 0) {
          const pos = body.position;
          const w = sb.w || 42;
          const h = sb.h || 42;
          this.vfx.spawnShatter(pos.x, pos.y, w, h, 'wood', '#1f2937');
          this.vfx.spawnFire(pos.x, pos.y, 1.3);
          this.sound.playShatter('wood', pos.x, pos.y);
          this.stats.shattered++;
          this.removeBodySafely(body);
          return;
        }
      }
    }

    syncBodyTempStats(body);

    // 5. Thermal Radiation & Rising Hot-Air Convection to nearby (NON-TOUCHING!) objects
    this._radiateHeatFromBody(body, bodies, dt);

    // 6. Ice Melting (> 0°C on any local cell -> drips cold 2°C real SPH water!)
    const isIceBody = sb.kind === 'ice' || (sb.kind === 'polygon' && sb.polyMaterial === 'ice');
    if (isIceBody && sb.maxTemp > 0) {
      let hotSum = 0;
      let hotCount = 0;
      let hottestIdx = 0;
      let hottestT = g[0];
      for (let i = 0; i < len; i++) {
        if (g[i] > 0) {
          hotSum += g[i];
          hotCount++;
          if (g[i] > hottestT) {
            hottestT = g[i];
            hottestIdx = i;
          }
        }
      }
      const avgExcess = hotSum / len;
      const meltRate = Math.min(1.15, (0.03 + avgExcess * 0.005) * (0.35 + (0.65 * hotCount) / len));
      const prevStep = Math.floor((sb.meltProgress || 0) * 8);
      sb.meltProgress = (sb.meltProgress || 0) + meltRate * dt;
      const nextStep = Math.floor(sb.meltProgress * 8);

      // Latent heat of fusion absorbs thermal energy from melting cells
      for (let i = 0; i < len; i++) {
        if (g[i] > 0) g[i] = Math.max(0.2, g[i] - meltRate * 95 * dt);
      }
      syncBodyTempStats(body);

      if (this.water) {
        const totalDrops = Math.max(5, Math.min(30, Math.round(((sb.initW || sb.w) * (sb.initH || sb.h)) / 210)));
        sb.meltDropAccum = (sb.meltDropAccum || 0) + meltRate * dt * totalDrops;
        while (sb.meltDropAccum >= 1) {
          sb.meltDropAccum -= 1;
          const pt = thermalCellToWorld(body, hottestIdx % nx, Math.floor(hottestIdx / nx));
          this.water.spawnDrop(
            pt.x + (Math.random() - 0.5) * 14,
            pt.y + (Math.random() - 0.5) * 14,
            (Math.random() - 0.5) * 40,
            20 + Math.random() * 35,
            6,
            { type: 'water', temp: 2 }
          );
        }
      }

      if (nextStep > prevStep && sb.meltProgress < 0.96 && !body.isStatic && (sb.w || 30) > 16 && (sb.h || 30) > 16) {
        const factor = 0.91;
        Body.scale(body, factor, factor);
        sb.w *= factor;
        sb.h *= factor;
        if (sb.localMinX !== undefined) sb.localMinX *= factor;
        if (sb.localMinY !== undefined) sb.localMinY *= factor;
        if (Array.isArray(sb.localOutline)) {
          for (let li = 0; li < sb.localOutline.length; li++) {
            sb.localOutline[li].x *= factor;
            sb.localOutline[li].y *= factor;
          }
        }
      }

      if (sb.meltProgress >= 1.0) {
        if (this.water) {
          for (let k = 0; k < 4; k++) {
            this.water.spawnDrop(
              body.position.x + (Math.random() - 0.5) * 16,
              body.position.y + (Math.random() - 0.5) * 16,
              (Math.random() - 0.5) * 55,
              -10 + Math.random() * 35,
              6,
              { type: 'water', temp: 2 }
            );
          }
        }
        this.vfx.spawnSteam(body.position.x, body.position.y, 0.7);
        this.removeBodySafely(body);
        return;
      }
    }

    // 7. Metal Melting (>= 1280°C -> melts into flowing glowing Molten Metal fluid!)
    const canMeltMetal =
      (sb.kind === 'metal' ||
        sb.kind === 'metalBall' ||
        sb.kind === 'gear' ||
        (sb.kind === 'polygon' && sb.polyMaterial === 'metal')) &&
      !body.isStatic &&
      sb.maxTemp >= 1280;
    if (canMeltMetal) {
      let hottestIdx = 0;
      let hottestT = g[0];
      let excessSum = 0;
      for (let i = 0; i < len; i++) {
        if (g[i] > hottestT) {
          hottestT = g[i];
          hottestIdx = i;
        }
        if (g[i] >= 1280) excessSum += g[i] - 1270;
      }
      const meltRate = Math.min(0.85, 0.08 + (excessSum / len) * 0.0045);
      const prevStep = Math.floor((sb.meltProgress || 0) * 6);
      sb.meltProgress = (sb.meltProgress || 0) + meltRate * dt;
      const nextStep = Math.floor(sb.meltProgress * 6);

      // Latent heat of fusion
      for (let i = 0; i < len; i++) {
        if (g[i] >= 1280) g[i] = Math.max(1275, g[i] - meltRate * 110 * dt);
      }
      syncBodyTempStats(body);

      if (this.water) {
        const area = sb.radius ? Math.PI * sb.radius * sb.radius : (sb.w || 48) * (sb.h || 48);
        const totalDrops = Math.max(10, Math.min(42, Math.round(area / 130)));
        sb.meltDropAccum = (sb.meltDropAccum || 0) + meltRate * dt * totalDrops;
        while (sb.meltDropAccum >= 1) {
          sb.meltDropAccum -= 1;
          const pt = thermalCellToWorld(body, hottestIdx % nx, Math.floor(hottestIdx / nx));
          this.water.spawnDrop(
            pt.x + (Math.random() - 0.5) * 14,
            pt.y + (Math.random() - 0.5) * 14,
            (Math.random() - 0.5) * 45,
            25 + Math.random() * 40,
            7.5,
            { type: 'moltenMetal', temp: Math.max(1330, hottestT) }
          );
        }
      }

      if (nextStep > prevStep && sb.meltProgress < 0.94) {
        const factor = 0.91;
        if (sb.radius && sb.radius > 11) {
          Body.scale(body, factor, factor);
          sb.radius *= factor;
          if (body.circleRadius) body.circleRadius = sb.radius;
        } else if (sb.w && sb.h && sb.w > 16 && sb.h > 16) {
          Body.scale(body, factor, factor);
          sb.w *= factor;
          sb.h *= factor;
          if (sb.localMinX !== undefined) sb.localMinX *= factor;
          if (sb.localMinY !== undefined) sb.localMinY *= factor;
          if (Array.isArray(sb.localOutline)) {
            for (let li = 0; li < sb.localOutline.length; li++) {
              sb.localOutline[li].x *= factor;
              sb.localOutline[li].y *= factor;
            }
          }
        }
      }

      if (sb.meltProgress >= 1.0) {
        if (this.water) {
          for (let k = 0; k < 5; k++) {
            this.water.spawnDrop(
              body.position.x + (Math.random() - 0.5) * 18,
              body.position.y + (Math.random() - 0.5) * 18,
              (Math.random() - 0.5) * 70,
              -15 + Math.random() * 45,
              7.5,
              { type: 'moltenMetal', temp: Math.max(1340, hottestT) }
            );
          }
        }
        this.vfx.spawnRing(body.position.x, body.position.y, '#fb923c', 36);
        this.removeBodySafely(body);
        return;
      }
    }

    // 8. Glass thermal shock shatter (>720°C or extreme thermal gradient inside single pane!)
    const isGlassBody = sb.kind === 'glass' || (sb.kind === 'polygon' && sb.polyMaterial === 'glass');
    if (isGlassBody && sb.destructible && (sb.maxTemp > 720 || sb.maxTemp - sb.minTemp > 420)) {
      this.shatterBody(body);
    }
  }

  _applyConeThermal(emitter, bodies, originX, originY, dirX, dirY, range, coneHalf, heatPowerJPerSec, clampLimit, isCooling) {
    const emitterIgnore = emitter.collisionFilter?.sbIgnore;
    const emitterGroup = emitter.collisionFilter?.group;

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b === emitter || !b.sb || b.sb._removed || b.sb.isBoundary || b.isSensor || !b.sb.tGrid) continue;
      if (emitterIgnore && b.sb.id && emitterIgnore.has(b.sb.id)) continue;
      if (emitterGroup < 0 && b.collisionFilter?.group === emitterGroup) continue;

      // Quick center-distance broadphase
      const dx0 = b.position.x - originX;
      const dy0 = b.position.y - originY;
      const bodyRad = b.sb.radius || Math.max(b.sb.w || 36, b.sb.h || 36) * 0.6;
      const along0 = dx0 * dirX + dy0 * dirY;
      if (along0 < -bodyRad || along0 > range + bodyRad) continue;
      const perp0 = Math.abs(dx0 * -dirY + dy0 * dirX);
      if (perp0 > coneHalf + bodyRad) continue;

      // Apply heat/cooling specifically to each local cell inside the cone!
      const sb = b.sb;
      const nx = sb.tNx || 1;
      const ny = sb.tNy || 1;
      const g = sb.tGrid;
      const cellMass = sb.tCellThermalMass || sb.thermalMass || 2.5;
      const cellW = sb.tCellW || Math.max(12, (sb.w || (sb.radius ? sb.radius * 2 : 40)) / nx);
      const cellH = sb.tCellH || Math.max(12, (sb.h || (sb.radius ? sb.radius * 2 : 40)) / ny);
      const cellPad = Math.min(28, Math.max(14, Math.max(cellW, cellH) * 0.45));
      // Physical flame footprint coupling: coarser cells on giant slabs intercept proportionally more flame area
      const areaCouple = Math.min(3.6, Math.max(0.75, (cellW * cellH) / 576));

      for (let cy = 0; cy < ny; cy++) {
        for (let cx = 0; cx < nx; cx++) {
          const idx = cy * nx + cx;
          const pt = thermalCellToWorld(b, cx, cy);
          const dx = pt.x - originX;
          const dy = pt.y - originY;
          const along = dx * dirX + dy * dirY;
          if (along < -cellPad || along > range + cellPad) continue;
          const perp = Math.abs(dx * -dirY + dy * dirX);
          const allowedHalf = coneHalf * (0.4 + 0.6 * Math.max(0, along) / range) + cellPad;
          if (perp > allowedHalf) continue;

          const falloff = Math.max(0.18, 1 - Math.max(0, along) / (range + 16));
          const cur = g[idx];
          const dT = (heatPowerJPerSec * areaCouple * falloff) / Math.max(0.8, cellMass);
          if (isCooling) {
            g[idx] = Math.max(clampLimit, cur - dT);
          } else {
            g[idx] = Math.min(clampLimit, cur + dT);
          }
        }
      }
      syncBodyTempStats(b);
      if (isCooling && sb.burning && sb.maxTemp < 175) {
        sb.burning = false;
        this.vfx.spawnSteam(b.position.x, b.position.y, 1.0);
        this.sound.playSizzle(0.75, b.position.x, b.position.y);
      }
    }
  }

  _updateThermalEmitter(emitter, bodies, dt) {
    const sb = emitter.sb;
    const isCooler = sb.thermalMode === 'cooler';
    const power = sb.thermalPower ?? 1.0;
    const range = sb.thermalRange ?? 240;
    const dirX = Math.cos(emitter.angle);
    const dirY = Math.sin(emitter.angle);
    const nozX = emitter.position.x + dirX * (sb.w * 0.5 + 4);
    const nozY = emitter.position.y + dirY * (sb.w * 0.5 + 4);

    if (Math.random() < 0.65) {
      this.vfx.spawnThermalJet(nozX, nozY, dirX, dirY, sb.thermalMode, power);
    }
    this.sound.playFireTick(isCooler, nozX, nozY);

    // Smoothly warm up / cool down emitter casing itself (relaxes back to 20°C when OFF!)
    const targetCasing = isCooler ? -90 : 340 + 180 * power;
    const g = sb.tGrid;
    if (g) {
      for (let i = 0; i < g.length; i++) {
        g[i] += (targetCasing - g[i]) * 1.4 * dt;
      }
      syncBodyTempStats(emitter);
    }

    if (isCooler) {
      this._applyConeThermal(emitter, bodies, nozX, nozY, dirX, dirY, range, 54, 1050 * power * dt, -200, true);
    } else {
      // High-output burner can reach up to 1560°C — hot enough to melt iron past 1280°C!
      const maxFlameTemp = 1120 + 240 * power;
      this._applyConeThermal(emitter, bodies, nozX, nozY, dirX, dirY, range, 48, 1380 * power * dt, maxFlameTemp, false);
    }

    // Fluid interaction inside burner/cooler cone (uses real per-drop p.temp!)
    if (this.water && this.water.count > 0) {
      const particles = this.water.particles;
      sb._freezeCooldown = Math.max(0, (sb._freezeCooldown || 0) - dt);
      let freezeSeedIdx = -1;
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        const dx = p.x - nozX;
        const dy = p.y - nozY;
        const along = dx * dirX + dy * dirY;
        if (along < 0 || along > range) continue;
        const perp = Math.abs(dx * -dirY + dy * dirX);
        if (perp > 48) continue;

        const falloff = Math.max(0.2, 1 - along / range);
        p.vx += dirX * 9 * power;
        p.vy += dirY * 9 * power;

        if (!isCooler) {
          // Burner heats all fluids (water boils >=100°C, oil ignites >=180°C, acid boils >=110°C, magma/molten stay blazing!)
          const maxFluidT =
            p.type === 'moltenMetal'
              ? 1550
              : p.type === 'magma'
              ? 1380
              : p.type === 'oil'
              ? 380
              : p.type === 'acid'
              ? 114
              : 108;
          p.temp = Math.min(maxFluidT, p.temp + 240 * power * falloff * dt);
          if (p.type === 'oil' && p.temp >= 180) p.burning = true;
        } else {
          // Cryo cooler chills all fluids (extinguishes burning oil, freezes water -> ice, quenches magma -> rock & molten -> iron!)
          p.temp = Math.max(-60, p.temp - 210 * power * falloff * dt);
          if (p.type === 'oil' && p.temp <= 20) p.burning = false;
          if (freezeSeedIdx === -1 && p.type === 'water' && p.temp <= -4 && sb._freezeCooldown <= 0) {
            freezeSeedIdx = i;
          }
        }
      }

      // Freeze a spatially LOCALIZED cluster (<= 26px radius) of supercooled water drops into a solid ice cube,
      // then depenetrate against rigid neighbors AND evacuate overlapping fluid particles cleanly!
      if (isCooler && freezeSeedIdx !== -1 && this.getDynamicBodyCount() < MAX_DYNAMIC_BODIES) {
        const seed = particles[freezeSeedIdx];
        const cluster = [freezeSeedIdx];
        const clusterRSq = 26 * 26;
        for (let i = 0; i < particles.length; i++) {
          if (i === freezeSeedIdx) continue;
          const o = particles[i];
          if (o.type === 'water' && o.temp <= 0) {
            const dx = o.x - seed.x;
            const dy = o.y - seed.y;
            if (dx * dx + dy * dy <= clusterRSq) {
              cluster.push(i);
              if (cluster.length >= 5) break;
            }
          }
        }

        if (cluster.length >= 4) {
          let avgX = 0;
          let avgY = 0;
          let avgVx = 0;
          let avgVy = 0;
          for (const idx of cluster) {
            avgX += particles[idx].x;
            avgY += particles[idx].y;
            avgVx += particles[idx].vx;
            avgVy += particles[idx].vy;
          }
          avgX /= cluster.length;
          avgY /= cluster.length;
          avgVx /= cluster.length;
          avgVy /= cluster.length;

          cluster.sort((a, b) => b - a);
          for (const idx of cluster) {
            particles.splice(idx, 1);
          }

          const activeFloorY = this.worldBounds?.floor ? this.worldBounds.floorY : null;
          const cube = createIceBlock(avgX, avgY, 24, 24, { temp: -28 });
          Composite.add(this.world, cube);
          stabilizePhaseSpawnedBody(
            this.world,
            cube,
            { x: avgVx / FIXED_HZ, y: avgVy / FIXED_HZ },
            24
          );
          this.water.evacuateParticlesFromBody(cube, 2.0, activeFloorY);
          this.vfx.spawnRing(cube.position.x, cube.position.y, '#67e8f9', 22);
          this.sound.playIceFreeze(cube.position.x, cube.position.y);
          sb._freezeCooldown = 0.28;
        }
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
