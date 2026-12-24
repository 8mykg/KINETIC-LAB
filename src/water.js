// High-performance 2D Particle Fluid (Water) System
// - Clavet et al. Double Density Relaxation (DDR) running at deterministic fixed 60Hz (every 2x 120Hz steps)
// - Zero-allocation Int32Array spatial hash + typed neighbor buffers -> stays fast with thousands of drops
// - Existing water drops NEVER vanish or recycle when pouring more water!

import {
  FIXED_HZ,
  STEP_SCALE,
  AMBIENT_TEMP,
  getBodyTempAtWorld,
  addHeatAtWorld,
  createMetalBlock,
  stabilizePhaseSpawnedBody,
} from './entities.js';

const { Body, Composite } = window.Matter;

function fluidThermoColor(temp, alpha = 0.85) {
  const t = Number.isFinite(temp) ? temp : 20;
  if (t <= 0) return `rgba(2, 132, 199, ${alpha})`;
  if (t <= 35) return `rgba(14, 165, 233, ${alpha})`;
  if (t <= 75) return `rgba(234, 179, 8, ${alpha})`;
  if (t <= 150) return `rgba(249, 115, 22, ${alpha})`;
  if (t <= 950) return `rgba(239, 68, 68, ${alpha})`;
  if (t <= 1250) return `rgba(253, 224, 71, ${alpha})`;
  return `rgba(255, 255, 255, ${alpha})`;
}

function fluidVoltageColor(voltage, alpha = 0.86) {
  const v = Number.isFinite(voltage) ? voltage : 0;
  if (v < 2.5) return `rgba(51, 65, 85, ${alpha * 0.65})`;
  if (v < 14) return `rgba(56, 189, 248, ${alpha})`;
  if (v < 28) return `rgba(250, 204, 21, ${alpha})`;
  if (v < 50) return `rgba(249, 115, 22, ${alpha})`;
  return `rgba(240, 171, 252, ${alpha})`;
}

function unpackWorldBounds(boundsOrFloorY) {
  if (boundsOrFloorY && typeof boundsOrFloorY === 'object') {
    return {
      floorY: boundsOrFloorY.floor ? (boundsOrFloorY.floorY ?? 792) : null,
      ceilingY: boundsOrFloorY.ceiling ? (boundsOrFloorY.ceilingY ?? 52) : null,
      leftX: boundsOrFloorY.leftWall ? (boundsOrFloorY.leftX ?? 20) : null,
      rightX: boundsOrFloorY.rightWall ? (boundsOrFloorY.rightX ?? 1380) : null,
    };
  }
  return {
    floorY: Number.isFinite(boundsOrFloorY) ? boundsOrFloorY : null,
    ceilingY: null,
    leftX: null,
    rightX: null,
  };
}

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
const HARD_SAFETY_CAP = 12000; // Prevents tab freeze while never deleting existing water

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
    this._solidifyCooldown = 0;
  }

  clear() {
    this.particles.length = 0;
    this._stepToggle = 0;
    this._solidifyCooldown = 0;
  }

  get count() {
    return this.particles.length;
  }

  spawnDrop(x, y, vx = 0, vy = 0, radius = 6, opts = {}) {
    // Never delete or recycle already-existing fluid!
    if (this.particles.length >= this.maxParticles) {
      return null;
    }
    const type = opts.type === 'moltenMetal' ? 'moltenMetal' : 'water';
    const temp = opts.temp ?? (type === 'moltenMetal' ? 1360 : AMBIENT_TEMP);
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
      type,
      temp,
    };
    this.particles.push(p);
    return p;
  }

  spawnStream(x, y, count = 4, spread = 14, vx = 0, vy = 40, radius = 6, opts = {}) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.maxParticles) break;
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.random() * spread;
      this.spawnDrop(
        x + Math.cos(ang) * dist,
        y + Math.sin(ang) * dist,
        vx + (Math.random() - 0.5) * 42,
        vy + (Math.random() - 0.5) * 42,
        radius,
        opts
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
  stepFrom120Hz(boundsOrFloorY = 792) {
    this._stepToggle = (this._stepToggle + 1) & 1;
    if (this._stepToggle !== 0) return;
    this.update(1 / 60, boundsOrFloorY);
  }

  update(dt = 1 / 60, boundsOrFloorY = 792) {
    const particles = this.particles;
    const n = particles.length;
    if (n === 0) return;
    const bounds = unpackWorldBounds(boundsOrFloorY);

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

    // 3. Viscosity impulses & fluid-to-fluid heat conduction
    for (let i = 0; i < n; i++) {
      const pi = particles[i];
      const cx = Math.floor(pi.x * INV_H);
      const cy = Math.floor(pi.y * INV_H);
      const isMoltenI = pi.type === 'moltenMetal';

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
                const isMoltenJ = pj.type === 'moltenMetal';
                if (u > 0) {
                  const viscMul = isMoltenI && isMoltenJ ? 3.2 : isMoltenI || isMoltenJ ? 1.8 : 1.0;
                  const imp = Math.min(
                    0.46 * u,
                    dt * q * viscMul * (VISCOSITY_SIGMA * u + VISCOSITY_BETA * u * u)
                  );
                  const ix = nx * imp * 0.5;
                  const iy = ny * imp * 0.5;
                  pi.vx -= ix;
                  pi.vy -= iy;
                  pj.vx += ix;
                  pj.vy += iy;
                }

                // Conserved fluid-to-fluid thermal conduction (molten iron boils water on contact!)
                const dT = pi.temp - pj.temp;
                if (Math.abs(dT) > 0.5) {
                  const capI = isMoltenI ? 0.65 : 0.24;
                  const capJ = isMoltenJ ? 0.65 : 0.24;
                  const kFluid = isMoltenI || isMoltenJ ? 0.36 : 0.14;
                  const maxQ = Math.abs(dT) * Math.min(capI, capJ) * 0.35;
                  const Q = Math.sign(dT) * Math.min(maxQ, Math.abs(dT) * kFluid * q * dt * 6);
                  pi.temp -= Q / capI;
                  pj.temp += Q / capJ;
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

    // 6. Rigid-body & configurable world boundary collisions + buoyancy + waterwheel torque
    this._resolveRigidCollisions(bodies, bounds, dt);

    // 7. Derive updated velocities & prune only particles far off the infinite map
    const invDt = 1 / dt;
    const maxDropY = bounds.floorY !== null ? bounds.floorY + 2500 : 5800;
    const minDropY = bounds.ceilingY !== null ? bounds.ceilingY - 2500 : -5800;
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

      if (p.y > maxDropY || p.y < minDropY || Math.abs(p.x) > 98000) {
        particles.splice(i, 1);
        continue;
      }

      // Per-particle ambient heat dissipation, 100°C boiling, and molten metal cooling
      if (p.type === 'moltenMetal') {
        // Dense liquid iron cools slower when pooled (high rho), faster as isolated droplets
        const coolFactor = p.rho > 1.8 ? 0.016 : 0.042;
        p.temp += (AMBIENT_TEMP - p.temp) * coolFactor * dt;
      } else {
        p.temp += (AMBIENT_TEMP - p.temp) * 0.032 * dt;
        // Real water boiling point: ONLY boils into steam once the drop itself reaches >= 100°C!
        if (p.temp >= 100) {
          this.vfx?.spawnSteam(p.x, p.y, 1.05);
          this.sound?.playSizzle(0.65, p.x, p.y);
          particles.splice(i, 1);
          continue;
        }
      }
    }

    // 8. Re-solidify cooled molten metal (< 960°C) back into solid hot metal ingots!
    this._solidifyCooldown = Math.max(0, this._solidifyCooldown - dt);
    if (this._solidifyCooldown <= 0 && particles.length > 0) {
      let coolIdx = -1;
      for (let i = 0; i < particles.length; i++) {
        if (particles[i].type === 'moltenMetal' && particles[i].temp < 960) {
          coolIdx = i;
          break;
        }
      }
      if (coolIdx !== -1) {
        const seed = particles[coolIdx];
        const cluster = [coolIdx];
        const rSq = 32 * 32;
        for (let i = 0; i < particles.length; i++) {
          if (i === coolIdx) continue;
          const o = particles[i];
          if (o.type === 'moltenMetal' && o.temp < 1030) {
            const dx = o.x - seed.x;
            const dy = o.y - seed.y;
            if (dx * dx + dy * dy <= rSq) {
              cluster.push(i);
              if (cluster.length >= 6) break;
            }
          }
        }
        // Solidify cluster immediately (>=3 drops) or lone drop once it drops below 860°C
        if (cluster.length >= 3 || seed.temp < 860) {
          let sx = 0;
          let sy = 0;
          let svx = 0;
          let svy = 0;
          let sTemp = 0;
          for (const idx of cluster) {
            sx += particles[idx].x;
            sy += particles[idx].y;
            svx += particles[idx].vx;
            svy += particles[idx].vy;
            sTemp += particles[idx].temp;
          }
          sx /= cluster.length;
          sy /= cluster.length;
          svx /= cluster.length;
          svy /= cluster.length;
          sTemp /= cluster.length;

          // Remove clustered drops in descending index order
          cluster.sort((a, b) => b - a);
          for (const idx of cluster) {
            particles.splice(idx, 1);
          }

          const size = Math.min(44, Math.max(18, Math.round(13 + Math.sqrt(cluster.length) * 10)));
          const ingot = createMetalBlock(sx, sy, size, Math.round(size * 0.78), { temp: sTemp });
          Composite.add(this.engine.world, ingot);
          stabilizePhaseSpawnedBody(
            this.engine.world,
            ingot,
            { x: svx / FIXED_HZ, y: svy / FIXED_HZ },
            24
          );
          this.evacuateParticlesFromBody(ingot, 2.0, bounds.floorY);
          this.vfx?.spawnSteam(ingot.position.x, ingot.position.y, 0.55);
          this.sound?.playMetalSolidify(ingot.position.x, ingot.position.y);
          this._solidifyCooldown = 0.14;
        }
      }
    }
  }

  // Gently displace remaining fluid particles out of a newly solidified rigid body
  // while shifting BOTH (x,y) and (px,py) equally (zero artificial Verlet velocity!)
  // AND never tunneling displaced particles through thin static container walls!
  evacuateParticlesFromBody(body, margin = 2.0, floorY = null) {
    if (!body?.sb || this.particles.length === 0) return;
    const bnd = body.bounds;
    const parts = body.parts.length > 1 ? body.parts.slice(1) : [body];
    const particles = this.particles;
    const allBodies = Composite.allBodies(this.engine.world);
    const statics = [];
    let limY = floorY;
    for (let i = 0; i < allBodies.length; i++) {
      const sb = allBodies[i];
      if (sb.sb?.kind === 'ground' && limY === undefined) limY = sb.sb.floorY ?? 792;
      if (sb.isStatic && !sb.isSensor && !sb.sb?.isBoundary && !sb.sb?._removed) {
        statics.push(sb);
      }
    }
    if (limY === undefined) limY = null;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const r = p.r + margin;
      if (
        p.x + r < bnd.min.x ||
        p.x - r > bnd.max.x ||
        p.y + r < bnd.min.y ||
        p.y - r > bnd.max.y
      ) {
        continue;
      }
      let hit = null;
      for (let pi = 0; pi < parts.length; pi++) {
        const res = circleConvexPenetration(p.x, p.y, r, parts[pi].vertices);
        if (res && (!hit || res.pen > hit.pen)) {
          hit = res;
        }
      }
      if (!hit) continue;

      let sx = hit.nx * (hit.pen + 0.5);
      let sy = hit.ny * (hit.pen + 0.5);
      // Never push fluid below the solid ground plane when floor is active; deflect upward instead
      if (limY !== null && p.y + sy > limY - p.r) {
        sy = bnd.min.y - p.r - 0.5 - p.y;
        sx = 0;
      } else {
        // Check if horizontal push would tunnel into a static container wall; if so, lift above body instead!
        const candX = p.x + sx;
        const candY = p.y + sy;
        for (let si = 0; si < statics.length; si++) {
          const st = statics[si];
          const sbnd = st.bounds;
          if (
            candX + p.r < sbnd.min.x ||
            candX - p.r > sbnd.max.x ||
            candY + p.r < sbnd.min.y ||
            candY - p.r > sbnd.max.y
          ) {
            continue;
          }
          const stParts = st.parts.length > 1 ? st.parts.slice(1) : [st];
          let wallHit = false;
          for (let spi = 0; spi < stParts.length; spi++) {
            if (circleConvexPenetration(candX, candY, p.r, stParts[spi].vertices)) {
              wallHit = true;
              break;
            }
          }
          if (wallHit) {
            sx = 0;
            sy = bnd.min.y - p.r - 0.5 - p.y;
            break;
          }
        }
      }
      p.x += sx;
      p.y += sy;
      p.px += sx;
      p.py += sy;
    }
  }

  _resolveRigidCollisions(bodies, bounds, dt) {
    const particles = this.particles;
    const n = particles.length;
    const gx = this.engine.gravity.x;
    const gy = this.engine.gravity.y;
    const { floorY, ceilingY, leftX, rightX } = bounds;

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

    // Configurable world boundary collisions (leakproof analytical planes for active floor / ceiling / walls)
    if (floorY !== null || ceilingY !== null || leftX !== null || rightX !== null) {
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        const r = p.r;
        if (floorY !== null && p.y > floorY - r) {
          p.y = floorY - r;
          p.px += (p.x - p.px) * 0.04;
        }
        if (ceilingY !== null && p.y < ceilingY + r) {
          p.y = ceilingY + r;
          p.px += (p.x - p.px) * 0.04;
        }
        if (leftX !== null && p.x < leftX + r) {
          p.x = leftX + r;
          p.py += (p.y - p.py) * 0.04;
        }
        if (rightX !== null && p.x > rightX - r) {
          p.x = rightX - r;
          p.py += (p.y - p.py) * 0.04;
        }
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
      let bodyHits = 0;
      let sumDvX = 0;
      let sumDvY = 0;
      let sumDOmega = 0;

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

        const limitY = floorY !== null ? floorY - r : Infinity;
        const pinchedAgainstFloor = floorY !== null && ny > 0.35 && p.y + ny * pen > limitY + 0.5;
        if (pinchedAgainstFloor) {
          // Particle is squeezed between body underside & solid floor:
          // slide horizontally out from under the block instead of hydraulic-jacking the block skyward!
          const side = p.x >= body.position.x ? 1 : -1;
          const slide = Math.min(9, pen * 0.9 + 1.5);
          p.x += side * slide;
          p.px += side * slide * 0.88;
          p.y = limitY;
          if (p.py > limitY) p.py = limitY;
        } else {
          p.x += nx * pen;
          p.y += ny * pen;
          // Prevent deep penetration corrections from turning into supersonic SPH bullets!
          if (pen > 2.2) {
            const dampShift = (pen - 2.2) * 0.88;
            p.px += nx * dampShift;
            p.py += ny * dampShift;
          }
        }

        // Conserved thermal exchange between fluid particle (with real p.temp!) and local solid cell!
        const isMolten = p.type === 'moltenMetal';
        const dropThermalMass = isMolten ? 0.65 : 0.24;
        const cellTemp = getBodyTempAtWorld(body, p.x, p.y);
        const cellMass = sb.tCellThermalMass || sb.thermalMass || 3.0;
        const dT = cellTemp - p.temp;

        if (!isMolten && sb.burning && p.temp < 95) {
          // Liquid water cools & extinguishes burning wood cell while heating up toward boiling!
          const Q = Math.min(dropThermalMass * (100 - p.temp), Math.max(12, cellMass * 45));
          p.temp += Q / dropThermalMass;
          addHeatAtWorld(body, p.x, p.y, -Q);
          if (getBodyTempAtWorld(body, p.x, p.y) < 180) {
            sb.burning = false;
          }
          if (Math.random() < 0.35) {
            this.vfx?.spawnSteam(p.x, p.y, 0.9);
            this.sound?.playSizzle(0.75, p.x, p.y);
          }
        } else if (Math.abs(dT) > 0.4) {
          const kTouch = isMolten ? 0.55 : 0.32;
          const maxQ = Math.abs(dT) * Math.min(dropThermalMass, cellMass) * 0.42;
          const Q = Math.sign(dT) * Math.min(maxQ, Math.abs(dT) * kTouch * dt * 8.5);
          p.temp += Q / dropThermalMass;
          addHeatAtWorld(body, p.x, p.y, -Q);

          // Water boils ONLY once this drop reaches 100°C, absorbing finite latent heat of vaporization!
          if (!isMolten && p.temp >= 100) {
            const latentQ = 34; // Finite realistic latent heat per drop (1 drop barely cools a huge iron block!)
            addHeatAtWorld(body, p.x, p.y, -latentQ);
            this.vfx?.spawnSteam(p.x, p.y, 1.15);
            this.sound?.playSizzle(0.72, p.x, p.y);
            toRemove.add(i);
            continue;
          }
          // Sizzle when molten metal contacts ice!
          if (isMolten && sb.kind === 'ice' && Math.random() < 0.16) {
            this.vfx?.spawnSteam(p.x, p.y, 1.25);
            this.sound?.playSizzle(0.85, p.x, p.y);
          }
        }

        if (!body.isStatic) {
          bodyHits++;

          const pvx = (p.x - p.px) / dt;
          const pvy = (p.y - p.py) / dt;
          const relVn = (pvx - bvx) * nx + (pvy - bvy) * ny;

          const waterMass = 0.09;
          const invBodyMass = Math.min(0.42, body.inverseMass || 0);
          const graceScale = sb.spawnGraceSteps > 0 ? 0.12 : 1.0;
          const clampedApproach = Math.min(280, Math.max(0, -relVn));
          // Floor-pinched drops must not jack the body upward; non-pinched penetration push stops ratcheting once moving away
          const penTerm = pinchedAgainstFloor ? 0 : Math.min(3.0, pen) * 0.16;
          const impulseScalar = (clampedApproach * 0.015 + penTerm) * waterMass * graceScale;
          let impX = -nx * impulseScalar;
          let impY = -ny * impulseScalar;
          // Prevent static penetration term from ratcheting a body beyond gentle buoyancy speed
          if (clampedApproach < 25) {
            if (impY < 0 && body.velocity.y < -0.9) impY = 0;
            if (Math.abs(impX) > 0 && Math.sign(impX) === Math.sign(body.velocity.x) && Math.abs(body.velocity.x) > 0.9) {
              impX = 0;
            }
          }

          sumDvX += impX * invBodyMass * STEP_SCALE * 18;
          sumDvY += impY * invBodyMass * STEP_SCALE * 18;

          const rx = p.x - body.position.x;
          const ry = p.y - body.position.y;
          const torque = rx * impY - ry * impX;
          if (body.inverseInertia) {
            const maxInvI = Math.min(0.0012, body.inverseInertia);
            sumDOmega += torque * maxInvI * STEP_SCALE * 34 * graceScale;
          }

          p.px -= bvx * dt * 0.25;
          p.py -= bvy * dt * 0.25;
        }
      }

      // Apply accumulated fluid impulse ONCE per body with a strict per-tick velocity-delta cap
      // (eliminates 40-drop additive railgun launches on submerged ice cubes & light blocks!)
      if (!body.isStatic && bodyHits > 0) {
        contactCounts.set(body, bodyHits);
        const maxDv = sb.spawnGraceSteps > 0 ? 0.24 : 1.4;
        const dvMag = Math.hypot(sumDvX, sumDvY);
        if (dvMag > maxDv) {
          const s = maxDv / dvMag;
          sumDvX *= s;
          sumDvY *= s;
        }
        const maxDOm = sb.spawnGraceSteps > 0 ? 0.015 : 0.065;
        if (Math.abs(sumDOmega) > maxDOm) {
          sumDOmega = Math.sign(sumDOmega) * maxDOm;
        }
        Body.setVelocity(body, {
          x: body.velocity.x + sumDvX,
          y: body.velocity.y + sumDvY,
        });
        if (sumDOmega !== 0) {
          Body.setAngularVelocity(body, body.angularVelocity + sumDOmega);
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

  // Viewport-culled fluid renderer supporting Water, glowing Molten Metal, Thermography, and Voltage Map!
  draw(ctx, viewBounds = null, thermography = false, voltageView = false) {
    const particles = this.particles;
    const n = particles.length;
    if (n === 0) return;

    const minX = viewBounds ? viewBounds.left - 30 : -Infinity;
    const maxX = viewBounds ? viewBounds.right + 30 : Infinity;
    const minY = viewBounds ? viewBounds.top - 30 : -Infinity;
    const maxY = viewBounds ? viewBounds.bottom + 30 : Infinity;

    ctx.save();

    if (voltageView && !thermography) {
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const v = p.voltage || 0;
        ctx.fillStyle = fluidVoltageColor(v, v >= 2.5 ? 0.38 : 0.22);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (v >= 2.5 ? 1.85 : 1.5), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = fluidVoltageColor(v, v >= 2.5 ? 0.92 : 0.5);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (thermography) {
      // Per-drop temperature-accurate FLIR fluid rendering
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        ctx.fillStyle = fluidThermoColor(p.temp, 0.42);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 1.75, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = fluidThermoColor(p.temp, 0.88);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    let hasMolten = false;

    // Water Pass 1: Soft merged liquid envelope
    ctx.fillStyle = 'rgba(14, 165, 233, 0.34)';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      if (p.type === 'moltenMetal') {
        hasMolten = true;
        continue;
      }
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      const rad = p.r * 1.9;
      ctx.moveTo(p.x + rad, p.y);
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    }
    ctx.fill();

    // Water Pass 2: Rich translucent fluid body
    ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      if (p.type === 'moltenMetal') continue;
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      const rad = p.r * 1.2;
      ctx.moveTo(p.x + rad, p.y);
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    }
    ctx.fill();

    // Water Pass 3: Surface/splash highlights
    ctx.fillStyle = 'rgba(224, 242, 254, 0.52)';
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      if (p.type === 'moltenMetal') continue;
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

    // Molten Metal 3-pass incandescent liquid renderer!
    if (hasMolten) {
      // Outer orange-red radiant glow
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(249, 115, 22, 0.34)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'moltenMetal') continue;
        if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 2.1;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();

      // Dense molten body (color shifts smoothly with temperature 950°C..1400°C!)
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'moltenMetal') continue;
        if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const h = Math.max(0, Math.min(1, (p.temp - 900) / 500));
        const g = Math.round(70 + h * 170);
        const b = Math.round(Math.max(0, h - 0.55) * 320);
        ctx.fillStyle = `rgb(255, ${g}, ${b})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 1.25, 0, Math.PI * 2);
        ctx.fill();
      }

      // White-hot molten core glint on hottest drops (>1220°C)
      ctx.fillStyle = 'rgba(255, 252, 220, 0.78)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'moltenMetal' || p.temp < 1200) continue;
        if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 0.58;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    // Electrified fluid shimmer pass (visualizes live leakage current in water pools!)
    ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
    ctx.beginPath();
    let hasElecWater = false;
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      if (!(p.voltage >= 6)) continue;
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      const rad = p.r * 0.55;
      ctx.moveTo(p.x + rad, p.y);
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      hasElecWater = true;
    }
    if (hasElecWater) ctx.fill();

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
