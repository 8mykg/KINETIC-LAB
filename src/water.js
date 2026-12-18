// High-performance 2D Particle Fluid (Water) System
// - Clavet et al. Double Density Relaxation (DDR) running at deterministic fixed 60Hz (every 2x 120Hz steps)
// - Zero-allocation Int32Array spatial hash + typed neighbor buffers -> stays fast with thousands of drops
// - Existing water drops NEVER vanish or recycle when pouring more water!

import { FIXED_HZ, STEP_SCALE } from './entities.js';

const { Body, Composite } = window.Matter;

const H = 26; // Interaction smoothing radius (px)
const INV_H = 1 / H;
const H_SQ = H * H;
const REST_DENSITY = 2.0;
const STIFFNESS = 95;
const STIFFNESS_NEAR = 165;
const VISCOSITY_SIGMA = 0.14;
const VISCOSITY_BETA = 0.06;
const GRAV_SCALE_PX = 1000; // Matches Matter.js 1.0G in px/s^2
const WATER_REF_DENSITY = 0.0024;
const MAX_SPEED = 1450;

// Fixed-size open-chained spatial hash (power of 2 for bitmasking, zero GC allocations)
const HASH_SIZE = 8192;
const HASH_MASK = HASH_SIZE - 1;
const MAX_NEIGHBORS_PER_DROP = 64;
const HARD_SAFETY_CAP = 6000; // Prevents tab freeze while never deleting existing water

export class WaterSystem {
  constructor(engine, vfx, sound = null) {
    this.engine = engine;
    this.vfx = vfx;
    this.sound = sound;
    this.particles = [];
    this.maxParticles = HARD_SAFETY_CAP;

    // Reusable typed buffers for zero-GC spatial hashing & DDR
    this.hashHead = new Int32Array(HASH_SIZE);
    this.hashNext = new Int32Array(HARD_SAFETY_CAP);
    this.nbIdx = new Int32Array(MAX_NEIGHBORS_PER_DROP);
    this.nbNx = new Float32Array(MAX_NEIGHBORS_PER_DROP);
    this.nbNy = new Float32Array(MAX_NEIGHBORS_PER_DROP);
    this.nbQ = new Float32Array(MAX_NEIGHBORS_PER_DROP);

    // Deterministic step divider (updates once per 2x 120Hz steps = exact fixed 60Hz)
    this._stepToggle = 0;
  }

  clear() {
    this.particles.length = 0;
    this._stepToggle = 0;
  }

  get count() {
    return this.particles.length;
  }

  spawnDrop(x, y, vx = 0, vy = 0, radius = 7) {
    // Never delete or recycle already-existing water!
    if (this.particles.length >= this.maxParticles) {
      return null;
    }
    const dt60 = 1 / 60;
    const p = {
      x,
      y,
      px: x - vx * dt60,
      py: y - vy * dt60,
      vx,
      vy,
      r: radius,
      rho: 0,
      rhoNear: 0,
    };
    this.particles.push(p);
    return p;
  }

  spawnStream(x, y, count = 4, spread = 14, vx = 0, vy = 40, radius = 7) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.maxParticles) break;
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.random() * spread;
      this.spawnDrop(
        x + Math.cos(ang) * dist,
        y + Math.sin(ang) * dist,
        vx + (Math.random() - 0.5) * 42,
        vy + (Math.random() - 0.5) * 42,
        radius
      );
    }
  }

  eraseAt(x, y, radius = 40) {
    const rSq = radius * radius;
    let removed = 0;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      const dx = p.x - x;
      const dy = p.y - y;
      if (dx * dx + dy * dy <= rSq) {
        this.particles.splice(i, 1);
        removed++;
      }
    }
    return removed;
  }

  applyExplosion(x, y, radius = 220, impulseMag = 20) {
    const rSq = radius * radius;
    const boost = impulseMag * 38;
    const particles = this.particles;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const dx = p.x - x;
      const dy = p.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq > rSq || dSq < 0.01) continue;
      const dist = Math.sqrt(dSq);
      const falloff = 1 - dist / radius;
      const nx = dx / dist;
      const ny = dy / dist;
      p.vx += nx * boost * falloff;
      p.vy += (ny - 0.25) * boost * falloff;
    }
  }

  _hashCell(cx, cy) {
    return ((cx * 73856093) ^ (cy * 19349663)) & HASH_MASK;
  }

  // Called from 120Hz physics loop; executes deterministically at fixed 60Hz (dt = 1/60)
  stepFrom120Hz(floorY = 792) {
    this._stepToggle = (this._stepToggle + 1) & 1;
    if (this._stepToggle !== 0) return;
    this.update(1 / 60, floorY);
  }

  update(dt = 1 / 60, floorY = 792) {
    const particles = this.particles;
    const n = particles.length;
    if (n === 0) return;

    const gx = this.engine.gravity.x * GRAV_SCALE_PX;
    const gy = this.engine.gravity.y * GRAV_SCALE_PX;
    const bodies = Composite.allBodies(this.engine.world);

    // 1. External forces (gravity + black holes)
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      p.vx += gx * dt;
      p.vy += gy * dt;
    }

    for (let bi = 0; bi < bodies.length; bi++) {
      const b = bodies[bi];
      if (b.sb?.kind === 'blackhole' && b.sb.isFiring !== false) {
        const hx = b.position.x;
        const hy = b.position.y;
        const maxR = b.sb.pullRadius;
        const maxRSq = maxR * maxR;
        const accel = ((b.sb.gravityMode === 'repel' ? -1 : 1) * (b.sb.pullStrength ?? Math.abs(b.sb.pullAccel ?? 850))) * 1.45;
        for (let i = 0; i < n; i++) {
          const p = particles[i];
          const dx = hx - p.x;
          const dy = hy - p.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > maxRSq || dSq < 64) continue;
          const dist = Math.sqrt(dSq);
          const falloff = 1 - dist / maxR;
          const nx = dx / dist;
          const ny = dy / dist;
          const dv = accel * falloff * dt;
          p.vx += (nx - ny * 0.42) * dv;
          p.vy += (ny + nx * 0.42) * dv;
        }
      }
    }

    // 2. Build zero-allocation Int32Array spatial hash
    const hashHead = this.hashHead;
    const hashNext = this.hashNext;
    hashHead.fill(-1);
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      const h = this._hashCell(Math.floor(p.x * INV_H), Math.floor(p.y * INV_H));
      hashNext[i] = hashHead[h];
      hashHead[h] = i;
    }

    // 3. Viscosity impulses
    for (let i = 0; i < n; i++) {
      const pi = particles[i];
      const cx = Math.floor(pi.x * INV_H);
      const cy = Math.floor(pi.y * INV_H);

      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          let j = hashHead[this._hashCell(cx + ox, cy + oy)];
          while (j !== -1) {
            if (j > i) {
              const pj = particles[j];
              const dx = pj.x - pi.x;
              const dy = pj.y - pi.y;
              const dSq = dx * dx + dy * dy;
              if (dSq < H_SQ && dSq > 1e-6) {
                const dist = Math.sqrt(dSq);
                const q = 1 - dist * INV_H;
                const nx = dx / dist;
                const ny = dy / dist;
                const u = (pi.vx - pj.vx) * nx + (pi.vy - pj.vy) * ny;
                if (u > 0) {
                  const imp = Math.min(0.42 * u, dt * q * (VISCOSITY_SIGMA * u + VISCOSITY_BETA * u * u));
                  const ix = nx * imp * 0.5;
                  const iy = ny * imp * 0.5;
                  pi.vx -= ix;
                  pi.vy -= iy;
                  pj.vx += ix;
                  pj.vy += iy;
                }
              }
            }
            j = hashNext[j];
          }
        }
      }
    }

    // 4. Predict positions
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      p.px = p.x;
      p.py = p.y;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    // 5. Double Density Relaxation (zero-allocation typed neighbor buffers)
    const dtSq = dt * dt;
    const nbIdx = this.nbIdx;
    const nbNx = this.nbNx;
    const nbNy = this.nbNy;
    const nbQ = this.nbQ;

    for (let i = 0; i < n; i++) {
      const pi = particles[i];
      const cx = Math.floor(pi.x * INV_H);
      const cy = Math.floor(pi.y * INV_H);
      let rho = 0;
      let rhoNear = 0;
      let nbCount = 0;

      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          let j = hashHead[this._hashCell(cx + ox, cy + oy)];
          while (j !== -1) {
            if (j !== i) {
              const pj = particles[j];
              const dx = pj.x - pi.x;
              const dy = pj.y - pi.y;
              const dSq = dx * dx + dy * dy;
              if (dSq < H_SQ && dSq > 1e-6) {
                const dist = Math.sqrt(dSq);
                const q = 1 - dist * INV_H;
                rho += q * q;
                rhoNear += q * q * q;
                if (nbCount < MAX_NEIGHBORS_PER_DROP) {
                  nbIdx[nbCount] = j;
                  nbNx[nbCount] = dx / dist;
                  nbNy[nbCount] = dy / dist;
                  nbQ[nbCount] = q;
                  nbCount++;
                }
              }
            }
            j = hashNext[j];
          }
        }
      }

      pi.rho = rho;
      pi.rhoNear = rhoNear;

      const pressure = STIFFNESS * Math.max(-0.08, rho - REST_DENSITY);
      const pressureNear = STIFFNESS_NEAR * rhoNear;

      let dispX = 0;
      let dispY = 0;
      for (let m = 0; m < nbCount; m++) {
        const pj = particles[nbIdx[m]];
        const q = nbQ[m];
        const D = Math.min(4.2, Math.max(-0.75, dtSq * (pressure * q + pressureNear * q * q)));
        const dx = nbNx[m] * D * 0.5;
        const dy = nbNy[m] * D * 0.5;
        pj.x += dx;
        pj.y += dy;
        dispX -= dx;
        dispY -= dy;
      }
      pi.x += dispX;
      pi.y += dispY;
    }

    // 6. Rigid-body & ground collisions + buoyancy + waterwheel torque
    this._resolveRigidCollisions(bodies, floorY, dt);

    // 7. Derive updated velocities & prune only particles far off the infinite map
    const invDt = 1 / dt;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      let vx = (p.x - p.px) * invDt;
      let vy = (p.y - p.py) * invDt;
      const spdSq = vx * vx + vy * vy;
      if (spdSq > MAX_SPEED * MAX_SPEED) {
        const scale = MAX_SPEED / Math.sqrt(spdSq);
        vx *= scale;
        vy *= scale;
      }
      p.vx = vx * 0.999;
      p.vy = vy * 0.999;

      if (p.y > floorY + 2500 || Math.abs(p.x) > 98000) {
        particles.splice(i, 1);
      }
    }
  }

  _resolveRigidCollisions(bodies, floorY, dt) {
    const particles = this.particles;
    const n = particles.length;
    const gx = this.engine.gravity.x;
    const gy = this.engine.gravity.y;

    const solids = [];
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!b.sb || b.sb._removed || b.isSensor || b.sb.kind === 'ground' || b.sb.kind === 'boundary') {
        continue;
      }
      solids.push(b);
    }

    const contactCounts = new Map();
    const toRemove = new Set();

    // Ground collision
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      const limitY = floorY - p.r;
      if (p.y > limitY) {
        p.y = limitY;
        p.px += (p.x - p.px) * 0.04;
      }
    }

    // Solid body collisions
    for (let bi = 0; bi < solids.length; bi++) {
      const body = solids[bi];
      const sb = body.sb;
      const bnd = body.bounds;
      const isCircle =
        Boolean(sb.radius) &&
        (sb.kind === 'ball' ||
          sb.kind === 'metalBall' ||
          sb.kind === 'bomb' ||
          sb.kind === 'wheel' ||
          (sb.kind === 'ragdollPart' && sb.partName === 'head'));
      const parts = body.parts.length > 1 ? body.parts.slice(1) : [body];

      const bvx = body.velocity.x * FIXED_HZ;
      const bvy = body.velocity.y * FIXED_HZ;

      for (let i = 0; i < n; i++) {
        if (toRemove.has(i)) continue;
        const p = particles[i];
        const r = p.r;
        if (
          p.x + r < bnd.min.x ||
          p.x - r > bnd.max.x ||
          p.y + r < bnd.min.y ||
          p.y - r > bnd.max.y
        ) {
          continue;
        }

        let hit = null;
        if (isCircle) {
          const dx = p.x - body.position.x;
          const dy = p.y - body.position.y;
          const minDist = sb.radius + r;
          const dSq = dx * dx + dy * dy;
          if (dSq < minDist * minDist) {
            const dist = Math.sqrt(dSq) || 0.001;
            hit = { nx: dx / dist, ny: dy / dist, pen: minDist - dist };
          }
        } else {
          for (let pi = 0; pi < parts.length; pi++) {
            const res = circleConvexPenetration(p.x, p.y, r, parts[pi].vertices);
            if (res && (!hit || res.pen > hit.pen)) {
              hit = res;
            }
          }
        }

        if (!hit) continue;

        const { nx, ny, pen } = hit;

        // Void / Drain block consumes touching water drops when filterMode allows
        if (sb.kind === 'void' && sb.filterMode !== 'bodies') {
          toRemove.add(i);
          sb.pulse = Math.max(sb.pulse || 0, 0.55);
          continue;
        }

        if (sb.kind === 'bouncer') {
          const bnx = Math.sin(body.angle);
          const bny = -Math.cos(body.angle);
          const launch = (sb.bounceStrength || 18) * 52;
          p.x += nx * pen;
          p.y += ny * pen;
          p.px = p.x - (bnx * launch + (Math.random() - 0.5) * 70) * dt;
          p.py = p.y - bny * launch * dt;
          sb.pulse = Math.max(sb.pulse || 0, 0.45);
          continue;
        }

        if (sb.kind === 'conveyor') {
          p.x += nx * pen;
          p.y += ny * pen;
          const eff = sb.activeSpeed ?? sb.conveyorSpeed;
          if (Math.abs(eff) > 0.01) {
            const dirX = Math.cos(body.angle);
            const dirY = Math.sin(body.angle);
            const beltPxPerSec = eff * 60;
            p.px -= dirX * beltPxPerSec * dt * 0.14;
            p.py -= dirY * beltPxPerSec * dt * 0.14;
          }
          continue;
        }

        p.x += nx * pen;
        p.y += ny * pen;

        // Thermal water interaction: extinguish fire, quench red-hot metal with steam, gently warm ice
        if (sb.burning) {
          sb.burning = false;
          sb.temp = Math.max(35, (sb.temp || 200) - 90);
          this.vfx?.spawnSteam(p.x, p.y, 1.0);
          this.sound?.playSizzle(0.8);
        } else if (sb.temp > 95) {
          const excess = sb.temp - 20;
          sb.temp = Math.max(20, sb.temp - excess * 0.011);
          if (sb.temp > 150 && Math.random() < 0.085) {
            this.vfx?.spawnSteam(p.x, p.y, Math.min(1.4, excess / 450));
            this.sound?.playSizzle(Math.min(1, excess / 600));
          }
          // Flash-boil a fraction of drops touching incandescent metal (>460°C)
          if (sb.temp > 460 && Math.random() < 0.025) {
            toRemove.add(i);
            this.vfx?.spawnSteam(p.x, p.y, 1.3);
            continue;
          }
        } else if (sb.kind === 'ice' && sb.temp < 5) {
          sb.temp += 0.02;
        }

        if (!body.isStatic) {
          contactCounts.set(body, (contactCounts.get(body) || 0) + 1);

          const pvx = (p.x - p.px) / dt;
          const pvy = (p.y - p.py) / dt;
          const relVn = (pvx - bvx) * nx + (pvy - bvy) * ny;

          const waterMass = 0.09;
          const invBodyMass = body.inverseMass || 0;
          const impulseScalar = Math.max(0, -relVn * 0.015 + pen * 0.22) * waterMass;
          const impX = -nx * impulseScalar;
          const impY = -ny * impulseScalar;

          Body.setVelocity(body, {
            x: body.velocity.x + impX * invBodyMass * STEP_SCALE * 18,
            y: body.velocity.y + impY * invBodyMass * STEP_SCALE * 18,
          });

          const rx = p.x - body.position.x;
          const ry = p.y - body.position.y;
          const torque = rx * impY - ry * impX;
          if (body.inverseInertia) {
            Body.setAngularVelocity(
              body,
              body.angularVelocity + torque * body.inverseInertia * STEP_SCALE * 34
            );
          }

          p.px -= bvx * dt * 0.25;
          p.py -= bvy * dt * 0.25;
        }
      }
    }

    // Remove water particles consumed by Void / Drain blocks
    if (toRemove.size > 0) {
      for (let i = n - 1; i >= 0; i--) {
        if (toRemove.has(i)) {
          particles.splice(i, 1);
        }
      }
    }

    // Archimedes buoyancy & water drag (scaled for 60Hz water step)
    const stepGrav = 0.001 * (1000 / FIXED_HZ) * (1000 / FIXED_HZ) * 2;
    for (const [body, hits] of contactCounts.entries()) {
      if (body.isStatic) continue;
      const submerge = Math.min(1.0, hits / 8);
      const densityRatio = WATER_REF_DENSITY / Math.max(0.0005, body.density);
      const buoyFactor = submerge * Math.min(2.2, densityRatio * 0.94) * stepGrav;

      Body.setVelocity(body, {
        x: (body.velocity.x - gx * buoyFactor) * (1 - 0.036 * submerge),
        y: (body.velocity.y - gy * buoyFactor) * (1 - 0.036 * submerge),
      });
      Body.setAngularVelocity(body, body.angularVelocity * (1 - 0.045 * submerge));
    }
  }

  // Viewport-culled 3-pass liquid renderer (fast even with thousands of drops in the world!)
  draw(ctx, viewBounds = null, thermography = false) {
    const particles = this.particles;
    const n = particles.length;
    if (n === 0) return;

    const minX = viewBounds ? viewBounds.left - 30 : -Infinity;
    const maxX = viewBounds ? viewBounds.right + 30 : Infinity;
    const minY = viewBounds ? viewBounds.top - 30 : -Infinity;
    const maxY = viewBounds ? viewBounds.bottom + 30 : Infinity;

    ctx.save();

    // Pass 1: Soft merged liquid envelope
    ctx.fillStyle = thermography ? 'rgba(6, 182, 212, 0.38)' : 'rgba(14, 165, 233, 0.34)';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      const rad = p.r * 1.9;
      ctx.moveTo(p.x + rad, p.y);
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    }
    ctx.fill();

    // Pass 2: Rich translucent fluid body
    ctx.fillStyle = thermography ? 'rgba(34, 211, 238, 0.78)' : 'rgba(56, 189, 248, 0.72)';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      const rad = p.r * 1.2;
      ctx.moveTo(p.x + rad, p.y);
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    }
    ctx.fill();

    // Pass 3: Surface/splash highlights
    ctx.fillStyle = 'rgba(224, 242, 254, 0.52)';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      const spdSq = p.vx * p.vx + p.vy * p.vy;
      if (spdSq > 22000 || p.rho < 1.35) {
        const rad = p.r * 0.52;
        const hx = p.x - p.r * 0.25;
        const hy = p.y - p.r * 0.28;
        ctx.moveTo(hx + rad, hy);
        ctx.arc(hx, hy, rad, 0, Math.PI * 2);
      }
    }
    ctx.fill();

    ctx.restore();
  }
}

function circleConvexPenetration(cx, cy, r, verts) {
  const len = verts.length;
  let maxDist = -Infinity;
  let bestNx = 0;
  let bestNy = -1;

  for (let i = 0; i < len; i++) {
    const v1 = verts[i];
    const v2 = verts[(i + 1) % len];
    const ex = v2.x - v1.x;
    const ey = v2.y - v1.y;
    const eLen = Math.hypot(ex, ey);
    if (eLen < 1e-6) continue;
    const nx = ey / eLen;
    const ny = -ex / eLen;
    const d = (cx - v1.x) * nx + (cy - v1.y) * ny;
    if (d > r) return null;
    if (d > maxDist) {
      maxDist = d;
      bestNx = nx;
      bestNy = ny;
    }
  }

  if (maxDist > 0) {
    let minVertDistSq = Infinity;
    let vxBest = 0;
    let vyBest = 0;
    let clampedToCorner = false;
    for (let i = 0; i < len; i++) {
      const v1 = verts[i];
      const v2 = verts[(i + 1) % len];
      const ex = v2.x - v1.x;
      const ey = v2.y - v1.y;
      const eLenSq = ex * ex + ey * ey;
      const t = Math.max(0, Math.min(1, ((cx - v1.x) * ex + (cy - v1.y) * ey) / eLenSq));
      const px = v1.x + ex * t;
      const py = v1.y + ey * t;
      const dx = cx - px;
      const dy = cy - py;
      const dSq = dx * dx + dy * dy;
      if (dSq < minVertDistSq) {
        minVertDistSq = dSq;
        vxBest = dx;
        vyBest = dy;
        clampedToCorner = true;
      }
    }
    if (clampedToCorner) {
      if (minVertDistSq >= r * r) return null;
      const d = Math.sqrt(minVertDistSq) || 0.001;
      return { nx: vxBest / d, ny: vyBest / d, pen: r - d };
    }
  }

  return { nx: bestNx, ny: bestNy, pen: r - maxDist };
}
