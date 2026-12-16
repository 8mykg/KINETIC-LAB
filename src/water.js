// 2D Particle Fluid (Water) System using Clavet et al. Double Density Relaxation (DDR)
// Runs cleanly inside the 120Hz fixed physics step with full two-way Matter.js rigid-body coupling:
// - Collects in containers/walls/ground with flat rippling surfaces
// - Buoyancy & drag (wood floats, iron/steel sinks)
// - Transfers momentum & torque to dynamic bodies (waterwheels spin!)
// - Responds to gravity X/Y, explosions, bouncers, conveyors, and black holes

import { FIXED_DT, FIXED_HZ, STEP_SCALE } from './entities.js';

const { Body, Composite } = window.Matter;

const H = 26; // Interaction smoothing radius (px)
const INV_H = 1 / H;
const H_SQ = H * H;
const REST_DENSITY = 2.0;
const STIFFNESS = 140;
const STIFFNESS_NEAR = 240;
const VISCOSITY_SIGMA = 0.16;
const VISCOSITY_BETA = 0.08;
const GRAV_SCALE_PX = 1000; // Matches Matter.js 1.0G acceleration in px/s^2
const WATER_REF_DENSITY = 0.0024; // Wood (0.0014) floats, glass (0.0016) hovers/floats, metal (0.0045+) sinks
const MAX_SPEED = 1400; // px/s safety clamp

export class WaterSystem {
  constructor(engine, vfx) {
    this.engine = engine;
    this.vfx = vfx;
    this.particles = [];
    this.maxParticles = 560;
    this.grid = new Map();
    this.cellLists = [];
  }

  clear() {
    this.particles.length = 0;
  }

  get count() {
    return this.particles.length;
  }

  spawnDrop(x, y, vx = 0, vy = 0, radius = 7) {
    if (this.particles.length >= this.maxParticles) {
      // Recycle oldest particle so continuous faucets stay silky 60fps forever
      const p = this.particles.shift();
      p.x = x;
      p.y = y;
      p.px = x - vx * FIXED_DT;
      p.py = y - vy * FIXED_DT;
      p.vx = vx;
      p.vy = vy;
      p.r = radius;
      this.particles.push(p);
      return p;
    }
    const p = {
      x,
      y,
      px: x - vx * FIXED_DT,
      py: y - vy * FIXED_DT,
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
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.random() * spread;
      this.spawnDrop(
        x + Math.cos(ang) * dist,
        y + Math.sin(ang) * dist,
        vx + (Math.random() - 0.5) * 45,
        vy + (Math.random() - 0.5) * 45,
        radius
      );
    }
  }

  eraseAt(x, y, radius = 38) {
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
    for (const p of this.particles) {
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

  _cellKey(cx, cy) {
    // Bijection safe for coordinates up to ±500,000px
    return (cx + 32768) * 65536 + (cy + 32768);
  }

  update(dt = FIXED_DT, floorY = 792) {
    const particles = this.particles;
    const n = particles.length;
    if (n === 0) return;

    const gx = this.engine.gravity.x * GRAV_SCALE_PX;
    const gy = this.engine.gravity.y * GRAV_SCALE_PX;
    const bodies = Composite.allBodies(this.engine.world);

    // 1. Apply external forces (gravity + black hole suction)
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      p.vx += gx * dt;
      p.vy += gy * dt;
    }

    for (const b of bodies) {
      if (b.sb?.kind === 'blackhole') {
        const hx = b.position.x;
        const hy = b.position.y;
        const maxR = b.sb.pullRadius;
        const maxRSq = maxR * maxR;
        const accel = (b.sb.pullAccel || 850) * 1.45;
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

    // 2. Build spatial hash grid
    const grid = this.grid;
    grid.clear();
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      const cx = Math.floor(p.x * INV_H);
      const cy = Math.floor(p.y * INV_H);
      const key = this._cellKey(cx, cy);
      let cell = grid.get(key);
      if (!cell) {
        cell = [];
        grid.set(key, cell);
      }
      cell.push(i);
    }

    // 3. Viscosity impulses (smooth relative approach speed among close neighbors)
    for (let i = 0; i < n; i++) {
      const pi = particles[i];
      const cx = Math.floor(pi.x * INV_H);
      const cy = Math.floor(pi.y * INV_H);

      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const cell = grid.get(this._cellKey(cx + ox, cy + oy));
          if (!cell) continue;
          for (let k = 0; k < cell.length; k++) {
            const j = cell[k];
            if (j <= i) continue;
            const pj = particles[j];
            const dx = pj.x - pi.x;
            const dy = pj.y - pi.y;
            const dSq = dx * dx + dy * dy;
            if (dSq >= H_SQ || dSq < 1e-6) continue;

            const dist = Math.sqrt(dSq);
            const q = 1 - dist * INV_H;
            const nx = dx / dist;
            const ny = dy / dist;
            const u = (pi.vx - pj.vx) * nx + (pi.vy - pj.vy) * ny;
            if (u > 0) {
              const imp = Math.min(0.45 * u, dt * q * (VISCOSITY_SIGMA * u + VISCOSITY_BETA * u * u));
              const ix = nx * imp * 0.5;
              const iy = ny * imp * 0.5;
              pi.vx -= ix;
              pi.vy -= iy;
              pj.vx += ix;
              pj.vy += iy;
            }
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

    // 5. Double Density Relaxation (position-based pressure keeps surfaces level & rock-solid)
    const dtSq = dt * dt;
    for (let i = 0; i < n; i++) {
      const pi = particles[i];
      const cx = Math.floor(pi.x * INV_H);
      const cy = Math.floor(pi.y * INV_H);
      let rho = 0;
      let rhoNear = 0;
      const neighbors = [];

      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const cell = grid.get(this._cellKey(cx + ox, cy + oy));
          if (!cell) continue;
          for (let k = 0; k < cell.length; k++) {
            const j = cell[k];
            if (j === i) continue;
            const pj = particles[j];
            const dx = pj.x - pi.x;
            const dy = pj.y - pi.y;
            const dSq = dx * dx + dy * dy;
            if (dSq >= H_SQ || dSq < 1e-6) continue;
            const dist = Math.sqrt(dSq);
            const q = 1 - dist * INV_H;
            rho += q * q;
            rhoNear += q * q * q;
            neighbors.push(pj, dx / dist, dy / dist, q);
          }
        }
      }

      pi.rho = rho;
      pi.rhoNear = rhoNear;

      // Subtle surface cohesion only when density is moderate; strong pressure when compressed
      const pressure = STIFFNESS * Math.max(-0.08, rho - REST_DENSITY);
      const pressureNear = STIFFNESS_NEAR * rhoNear;

      let dispX = 0;
      let dispY = 0;
      for (let m = 0; m < neighbors.length; m += 4) {
        const pj = neighbors[m];
        const nx = neighbors[m + 1];
        const ny = neighbors[m + 2];
        const q = neighbors[m + 3];
        const D = Math.min(3.2, Math.max(-0.6, dtSq * (pressure * q + pressureNear * q * q)));
        const dx = nx * D * 0.5;
        const dy = ny * D * 0.5;
        pj.x += dx;
        pj.y += dy;
        dispX -= dx;
        dispY -= dy;
      }
      pi.x += dispX;
      pi.y += dispY;
    }

    // 6. Rigid-body & ground collision + two-way coupling (waterwheel torque + buoyancy!)
    this._resolveRigidCollisions(bodies, floorY, dt);

    // 7. Derive updated velocities from relaxed positions & prune runaway particles
    const invDt = 1 / dt;
    for (let i = n - 1; i >= 0; i--) {
      const p = particles[i];
      let vx = (p.x - p.px) * invDt;
      let vy = (p.y - p.py) * invDt;
      const spdSq = vx * vx + vy * vy;
      if (spdSq > MAX_SPEED * MAX_SPEED) {
        const scale = MAX_SPEED / Math.sqrt(spdSq);
        vx *= scale;
        vy *= scale;
      }
      p.vx = vx * 0.9992;
      p.vy = vy * 0.9992;

      if (p.y > floorY + 1800 || Math.abs(p.x) > 98000) {
        particles.splice(i, 1);
      }
    }
  }

  _resolveRigidCollisions(bodies, floorY, dt) {
    const particles = this.particles;
    const n = particles.length;
    const gx = this.engine.gravity.x;
    const gy = this.engine.gravity.y;

    // Filter active solid bodies once per step
    const solids = [];
    for (const b of bodies) {
      if (!b.sb || b.sb._removed || b.isSensor || b.sb.kind === 'ground' || b.sb.kind === 'boundary') {
        continue;
      }
      solids.push(b);
    }

    // Track water contact count per dynamic body for clean buoyancy & water drag
    const contactCounts = new Map();

    // Ground plane resolution
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      const limitY = floorY - p.r;
      if (p.y > limitY) {
        p.y = limitY;
        // Mild ground friction on tangential drift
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

      // Body linear velocity in px/s for accurate relative motion
      const bvx = body.velocity.x * FIXED_HZ;
      const bvy = body.velocity.y * FIXED_HZ;

      for (let i = 0; i < n; i++) {
        const p = particles[i];
        const r = p.r;
        // Fast AABB rejection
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
            hit = {
              nx: dx / dist,
              ny: dy / dist,
              pen: minDist - dist,
            };
          }
        } else {
          // Exact convex polygon signed-distance test across all compound parts (gears, boxes, walls!)
          for (let pi = 0; pi < parts.length; pi++) {
            const res = circleConvexPenetration(p.x, p.y, r, parts[pi].vertices);
            if (res && (!hit || res.pen > hit.pen)) {
              hit = res;
            }
          }
        }

        if (!hit) continue;

        const { nx, ny, pen } = hit;

        // Special gizmo interactions with water!
        if (sb.kind === 'bouncer') {
          const bnx = Math.sin(body.angle);
          const bny = -Math.cos(body.angle);
          const launch = (sb.bounceStrength || 18) * 52;
          p.x += nx * pen;
          p.y += ny * pen;
          p.px = p.x - (bnx * launch + (Math.random() - 0.5) * 70) * dt;
          p.py = p.y - (bny * launch) * dt;
          sb.pulse = Math.max(sb.pulse || 0, 0.45);
          continue;
        }

        if (sb.kind === 'conveyor') {
          p.x += nx * pen;
          p.y += ny * pen;
          const dirX = Math.cos(body.angle);
          const dirY = Math.sin(body.angle);
          const beltPxPerSec = sb.conveyorSpeed * 60;
          p.px -= dirX * beltPxPerSec * dt * 0.12;
          p.py -= dirY * beltPxPerSec * dt * 0.12;
          continue;
        }

        // Push water particle outside solid
        p.x += nx * pen;
        p.y += ny * pen;

        if (!body.isStatic) {
          contactCounts.set(body, (contactCounts.get(body) || 0) + 1);

          // Relative velocity along contact normal (water into body -> pushes & spins body!)
          const pvx = (p.x - p.px) / dt;
          const pvy = (p.y - p.py) / dt;
          const relVn = (pvx - bvx) * nx + (pvy - bvy) * ny;

          // Couple water momentum into rigid body (turns waterwheels & pushes crates!)
          const waterMass = 0.085;
          const invBodyMass = body.inverseMass || 0;
          const impulseScalar = Math.max(0, -relVn * 0.012 + pen * 0.18) * waterMass;
          const impX = -nx * impulseScalar;
          const impY = -ny * impulseScalar;

          Body.setVelocity(body, {
            x: body.velocity.x + impX * invBodyMass * STEP_SCALE * 14,
            y: body.velocity.y + impY * invBodyMass * STEP_SCALE * 14,
          });

          // Rotational torque r x F -> spins gears / waterwheels realistically!
          const rx = p.x - body.position.x;
          const ry = p.y - body.position.y;
          const torque = rx * impY - ry * impX;
          if (body.inverseInertia) {
            Body.setAngularVelocity(
              body,
              body.angularVelocity + torque * body.inverseInertia * STEP_SCALE * 26
            );
          }

          // Impart a portion of body motion back to displaced water (creates splashes when heavy balls drop in!)
          p.px -= bvx * dt * 0.25;
          p.py -= bvy * dt * 0.25;
        }
      }
    }

    // Apply Archimedes buoyancy & smooth fluid drag to dynamic bodies immersed in water
    for (const [body, hits] of contactCounts.entries()) {
      if (body.isStatic) continue;
      // Estimate submerged fraction from contact particle count vs perimeter
      const submerge = Math.min(1.0, hits / 8);
      const densityRatio = WATER_REF_DENSITY / Math.max(0.0005, body.density);
      // Gravity per step in Matter.js units is g * 0.001 * FIXED_MS^2
      const stepGrav = 0.001 * (1000 / FIXED_HZ) * (1000 / FIXED_HZ);
      // Buoyancy opposes gravity vector proportionally to fluid/body density ratio
      const buoyFactor = submerge * Math.min(2.2, densityRatio * 0.92) * stepGrav;

      Body.setVelocity(body, {
        x: (body.velocity.x - gx * buoyFactor) * (1 - 0.022 * submerge),
        y: (body.velocity.y - gy * buoyFactor) * (1 - 0.022 * submerge),
      });
      Body.setAngularVelocity(body, body.angularVelocity * (1 - 0.028 * submerge));
    }
  }

  draw(ctx) {
    const particles = this.particles;
    const n = particles.length;
    if (n === 0) return;

    ctx.save();

    // Pass 1: Soft outer liquid envelope (merges nearby drops into a continuous water silhouette)
    ctx.fillStyle = 'rgba(14, 165, 233, 0.34)';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      const rad = p.r * 1.9;
      ctx.moveTo(p.x + rad, p.y);
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    }
    ctx.fill();

    // Pass 2: Rich translucent fluid core
    ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      const rad = p.r * 1.2;
      ctx.moveTo(p.x + rad, p.y);
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    }
    ctx.fill();

    // Pass 3: Crisp surface/splash specular sheen
    ctx.fillStyle = 'rgba(224, 242, 254, 0.52)';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      const spdSq = p.vx * p.vx + p.vy * p.vy;
      // Show brighter foam/sheen on fast splashes or surface drops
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

// Exact minimum penetration vector of circle (cx, cy, r) against a clockwise convex polygon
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
    // Matter.js vertices are clockwise in screen coordinates (Y-down), so outward normal is (ey, -ex)
    const nx = ey / eLen;
    const ny = -ex / eLen;
    const d = (cx - v1.x) * nx + (cy - v1.y) * ny;
    if (d > r) return null; // Outside this edge -> no collision
    if (d > maxDist) {
      maxDist = d;
      bestNx = nx;
      bestNy = ny;
    }
  }

  // Handle rounded corner separation when circle center is outside polygon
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
