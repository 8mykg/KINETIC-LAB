// Core physics simulation extensions: explosions, chain reactions, lasers, gears, conveyors, destruction

import {
  createSuperBall,
  createWoodBox,
  createTNT,
  createRagdoll,
  createGlassPane,
  createHeavyBall,
} from './entities.js';

const { Body, Composite, Events, Vector } = window.Matter;

const MAX_DYNAMIC_BODIES = 220;

export class SandboxSimulation {
  constructor(engine, vfx, sound) {
    this.engine = engine;
    this.world = engine.world;
    this.vfx = vfx;
    this.sound = sound;
    this.pendingExplosions = [];
    this.laserBeams = []; // Active beams for custom renderer
    this.boundaries = [];
    this.stats = {
      explosions: 0,
      shattered: 0,
    };

    this._bindCollisions();
  }

  resetStats() {
    this.pendingExplosions.length = 0;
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

    const relVx = bodyA.velocity.x - bodyB.velocity.x;
    const relVy = bodyA.velocity.y - bodyB.velocity.y;
    const impactSpeed = Math.hypot(relVx, relVy);

    // Contact point estimate
    const contact = pair.collision.supports?.[0] || {
      x: (bodyA.position.x + bodyB.position.x) * 0.5,
      y: (bodyA.position.y + bodyB.position.y) * 0.5,
    };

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

      if (impactSpeed > 6.5) {
        const sparkColor = mat === 'metal' || mat === 'gear' ? '#fde047' : mat === 'glass' ? '#bae6fd' : '#fdba74';
        this.vfx.spawnImpactSparks(contact.x, contact.y, intensity, sparkColor, 7);
      }
    }

    // Impact damage for destructibles and TNT
    if (impactSpeed > 5.5) {
      const massA = bodyA.isStatic ? 12 : Math.min(16, bodyA.mass);
      const massB = bodyB.isStatic ? 12 : Math.min(16, bodyB.mass);
      const energy = impactSpeed * impactSpeed * 0.14;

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

    // Conveyor belt pushes dynamic objects tangentially
    if (bodyA.sb.kind === 'conveyor' && !bodyB.isStatic) {
      this._applyConveyor(bodyA, bodyB);
    } else if (bodyB.sb.kind === 'conveyor' && !bodyA.isStatic) {
      this._applyConveyor(bodyB, bodyA);
    }
  }

  _triggerBouncer(bouncer, target, contact) {
    const nx = Math.sin(bouncer.angle);
    const ny = -Math.cos(bouncer.angle);
    const strength = bouncer.sb.bounceStrength || 18;
    Body.setVelocity(target, {
      x: target.velocity.x * 0.55 + nx * strength,
      y: target.velocity.y * 0.25 + ny * strength,
    });
    bouncer.sb.pulse = 1.0;
    this.sound.playBounce();
    this.vfx.spawnRing(contact.x, contact.y, '#34d399', 48);
    this.vfx.spawnImpactSparks(contact.x, contact.y, 0.8, '#6ee7b7', 10);
  }

  _applyConveyor(conveyor, target) {
    const dirX = Math.cos(conveyor.angle);
    const dirY = Math.sin(conveyor.angle);
    const desired = conveyor.sb.conveyorSpeed;
    const currentTang = target.velocity.x * dirX + target.velocity.y * dirY;
    const diff = desired - currentTang;
    Body.setVelocity(target, {
      x: target.velocity.x + dirX * diff * 0.28,
      y: target.velocity.y + dirY * diff * 0.28,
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
    const w = body.sb.w || (body.bounds.max.x - body.bounds.min.x);
    const h = body.sb.h || (body.bounds.max.y - body.bounds.min.y);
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

  detonate(x, y, radius = 220, forceMag = 0.26, power = 1.1) {
    this.stats.explosions++;
    this.vfx.spawnExplosion(x, y, radius, power);
    this.sound.playExplosion(power);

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

      // Chain-detonate nearby explosives with a crisp stagger for juicy cascades!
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
        // Apply impulse scaled cleanly with mass so both light and heavy objects fly dramatically
        const impulseScale = forceMag * falloff * Math.sqrt(Math.max(0.4, body.mass));
        Body.applyForce(body, body.position, {
          x: nx * impulseScale,
          y: (ny - 0.18) * impulseScale,
        });
        Body.setAngularVelocity(body, body.angularVelocity + (Math.random() - 0.5) * 0.45 * falloff);
      }
    }
  }

  removeBodySafely(body) {
    if (!body || body.sb?._removed) return;
    if (body.sb) body.sb._removed = true;

    // Remove constraints attached to this body
    const constraints = Composite.allConstraints(this.world);
    for (let i = constraints.length - 1; i >= 0; i--) {
      const c = constraints[i];
      if (c.bodyA === body || c.bodyB === body) {
        Composite.remove(this.world, c);
      }
    }
    Composite.remove(this.world, body);
  }

  getDynamicBodyCount() {
    let count = 0;
    for (const b of Composite.allBodies(this.world)) {
      if (!b.isStatic && !b.sb?.isBoundary) count++;
    }
    return count;
  }

  // Called once per physics step (only when not paused)
  update(dt) {
    this.laserBeams.length = 0;
    const bodies = Composite.allBodies(this.world);

    // 1. Update body gizmos
    for (let i = bodies.length - 1; i >= 0; i--) {
      const body = bodies[i];
      const sb = body.sb;
      if (!sb || sb._removed) continue;

      // Mine arming countdown
      if (sb.isMine && sb.armDelay > 0) {
        sb.armDelay = Math.max(0, sb.armDelay - dt);
      }

      // Bouncer pulse decay
      if (sb.kind === 'bouncer' && sb.pulse > 0) {
        sb.pulse = Math.max(0, sb.pulse - dt * 3.5);
      }

      // Conveyor visual scroll
      if (sb.kind === 'conveyor') {
        sb.beltOffset = (sb.beltOffset + sb.conveyorSpeed * dt * 26) % 28;
      }

      // Motorized gears & car wheels
      if ((sb.kind === 'gear' || sb.kind === 'wheel') && sb.motorSpeed) {
        const diff = sb.motorSpeed - body.angularVelocity;
        Body.setAngularVelocity(body, body.angularVelocity + diff * 0.25);
      }

      // Explosive fuses (TNT ignited / Timed Bombs / Mines)
      if (sb.explosive && sb.fuseTimer !== undefined && sb.fuseTimer >= 0) {
        sb.fuseTimer -= dt;

        // Beep on countdown for timed bombs
        if (sb.kind === 'bomb' && sb.fuseTimer > 0) {
          const sec = Math.ceil(sb.fuseTimer);
          if (sec !== sb.lastBeepSecond) {
            sb.lastBeepSecond = sec;
            this.sound.playFuseBeep(sb.fuseTimer < 1.1);
          }
        }

        if (sb.fuseTimer <= 0) {
          const pos = { x: body.position.x, y: body.position.y };
          const r = sb.blastRadius || 210;
          const f = sb.blastForce || 0.25;
          const p = sb.blastPower || 1.0;
          this.removeBodySafely(body);
          this.detonate(pos.x, pos.y, r, f, p);
          continue;
        }
      }

      // Spawner gizmo
      if (sb.kind === 'spawner') {
        sb.timer -= dt;
        sb.pulse = Math.max(0, sb.pulse - dt * 3);
        if (sb.timer <= 0) {
          sb.timer = sb.interval;
          if (this.getDynamicBodyCount() < MAX_DYNAMIC_BODIES) {
            this._spawnFromEmitter(body);
          }
        }
      }

      // Black hole vortex gravity
      if (sb.kind === 'blackhole') {
        sb.spinPhase += dt * 4.5;
        this._updateBlackHole(body, bodies);
      }

      // Laser emitter raycast
      if (sb.kind === 'laser' && sb.laserActive) {
        this._updateLaser(body, bodies, dt);
      }

      // Cleanup bodies fallen far out of bounds
      if (!body.isStatic && (body.position.y > 4000 || Math.abs(body.position.x) > 5000)) {
        this.removeBodySafely(body);
      }
    }
  }

  _spawnFromEmitter(spawner) {
    const sb = spawner.sb;
    const dirX = Math.cos(spawner.angle);
    const dirY = Math.sin(spawner.angle);
    const sx = spawner.position.x + dirX * 36;
    const sy = spawner.position.y + dirY * 36;

    let spawned = null;
    if (sb.spawnType === 'ball') {
      spawned = createSuperBall(sx, sy, 18);
      Composite.add(this.world, spawned);
    } else if (sb.spawnType === 'wood') {
      spawned = createWoodBox(sx, sy, 38, 38);
      Composite.add(this.world, spawned);
    } else if (sb.spawnType === 'tnt') {
      spawned = createTNT(sx, sy, 38);
      Composite.add(this.world, spawned);
    } else if (sb.spawnType === 'glass') {
      spawned = createGlassPane(sx, sy, 18, 56);
      Composite.add(this.world, spawned);
    } else if (sb.spawnType === 'metalBall') {
      spawned = createHeavyBall(sx, sy, 20);
      Composite.add(this.world, spawned);
    } else if (sb.spawnType === 'ragdoll') {
      const rd = createRagdoll(this.world, sx, sy, 0.85);
      spawned = rd.bodies[1];
    }

    if (spawned) {
      Body.setVelocity(spawned, { x: dirX * 7.5, y: dirY * 7.5 });
      sb.pulse = 1;
      this.vfx.spawnRing(sx, sy, '#818cf8', 28);
      this.sound.playSpawn();
    }
  }

  _updateBlackHole(hole, bodies) {
    const hx = hole.position.x;
    const hy = hole.position.y;
    const maxR = hole.sb.pullRadius;
    const strength = hole.sb.pullStrength;

    if (Math.random() < 0.45) {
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
      const factor = (1 - dist / maxR) * body.mass * strength;

      // Inward pull + subtle orbital swirl
      const swirl = factor * 0.45;
      Body.applyForce(body, body.position, {
        x: nx * factor - ny * swirl,
        y: ny * factor + nx * swirl,
      });
    }
  }

  _updateLaser(emitter, bodies, dt) {
    const dirX = Math.cos(emitter.angle);
    const dirY = Math.sin(emitter.angle);
    const startX = emitter.position.x + dirX * 26;
    const startY = emitter.position.y + dirY * 26;
    const maxRange = emitter.sb.laserRange || 1800;
    const endX = startX + dirX * maxRange;
    const endY = startY + dirY * maxRange;

    let closestT = 1.0;
    let hitBody = null;
    let hitPoint = { x: endX, y: endY };

    for (const body of bodies) {
      if (body === emitter || body.isSensor || body.sb?._removed) continue;

      // Quick AABB rejection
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
          const t = raySegmentIntersect(startX, startY, endX - startX, endY - startY, v1.x, v1.y, v2.x, v2.y);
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

    this.laserBeams.push({
      x1: startX,
      y1: startY,
      x2: hitPoint.x,
      y2: hitPoint.y,
      hit: Boolean(hitBody),
    });

    if (hitBody && hitBody.sb) {
      if (Math.random() < 0.7) {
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
        Body.applyForce(hitBody, hitPoint, {
          x: dirX * 0.0014 * hitBody.mass,
          y: dirY * 0.0014 * hitBody.mass,
        });
      }
    }
  }
}

// Ray (ox, oy) + t*(dx, dy) vs segment (x1,y1)-(x2,y2), returns t in [0,1] or null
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
