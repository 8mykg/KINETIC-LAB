// High-performance 2D Multi-Phase Particle Fluid (SPH) System
// - Supports 5 physical fluids: Water, Oil (light/flammable/insulator), Magma (dense/viscous/quenches into volcanic rock),
//   Acid (corrosive/electrolyte — safely held in glass!), and Molten Metal (re-solidifies into cast iron).
// - Clavet et al. Double Density Relaxation (DDR) with mass-weighted buoyancy stratification at deterministic fixed 60Hz.
// - Zero-allocation Int32Array spatial hash + typed neighbor buffers -> stays fast with thousands of drops.
// - Existing fluid drops NEVER vanish or recycle when pouring more liquid!

import {
  FIXED_HZ,
  STEP_SCALE,
  AMBIENT_TEMP,
  getBodyTempAtWorld,
  addHeatAtWorld,
  createMetalBlock,
  createRockBlock,
  stabilizePhaseSpawnedBody,
} from './entities.js';

const { Body, Composite } = window.Matter;

export const FLUID_TYPES = Object.freeze({
  water: {
    code: 0,
    label: '水',
    density: 1.0,
    visc: 1.0,
    defaultTemp: 20,
    cap: 0.24,
    coolRate: 0.032,
    conductive: true,
    atten: 0.89,
    immiscibleGroup: 1,
    hex: '#38bdf8',
  },
  moltenMetal: {
    code: 1,
    label: '溶融金属',
    density: 2.65,
    visc: 3.2,
    defaultTemp: 1360,
    cap: 0.65,
    coolRate: 0.025,
    conductive: true,
    atten: 0.97,
    immiscibleGroup: 3,
    hex: '#f97316',
  },
  oil: {
    code: 2,
    label: '油',
    density: 0.72,
    visc: 1.35,
    defaultTemp: 20,
    cap: 0.2,
    coolRate: 0.028,
    conductive: false,
    atten: 0.0,
    immiscibleGroup: 2,
    hex: '#d97706',
  },
  magma: {
    code: 3,
    label: 'マグマ',
    density: 1.85,
    visc: 4.2,
    defaultTemp: 1180,
    cap: 0.58,
    coolRate: 0.018,
    conductive: true,
    atten: 0.92,
    immiscibleGroup: 3,
    hex: '#ef4444',
  },
  acid: {
    code: 4,
    label: '酸',
    density: 1.18,
    visc: 1.05,
    defaultTemp: 22,
    cap: 0.25,
    coolRate: 0.03,
    conductive: true,
    atten: 0.94,
    immiscibleGroup: 1,
    hex: '#84cc16',
  },
});

export const FLUID_CODE_TO_TYPE = Object.freeze(['water', 'moltenMetal', 'oil', 'magma', 'acid']);

function isAcidProofBody(sb) {
  if (!sb) return true;
  if (sb.isBoundary) return true;
  const k = sb.kind;
  if (
    k === 'ground' ||
    k === 'wall' ||
    k === 'glass' ||
    k === 'prism' ||
    k === 'mirror' ||
    k === 'void' ||
    k === 'blackhole' ||
    k === 'bouncer'
  ) {
    return true;
  }
  if (k === 'polygon' && (sb.polyMaterial === 'glass' || sb.polyMaterial === 'wall')) {
    return true;
  }
  return false;
}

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
const HARD_SAFETY_CAP = 12000; // Prevents tab freeze while never deleting existing fluid

export class WaterSystem {
  constructor(engine, vfx, sound = null) {
    this.engine = engine;
    this.vfx = vfx;
    this.sound = sound;
    this.particles = [];
    this.maxParticles = HARD_SAFETY_CAP;
    this.onBodyDissolved = null;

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
    this._magmaCoolCooldown = 0;
  }

  clear() {
    this.particles.length = 0;
    this._stepToggle = 0;
    this._solidifyCooldown = 0;
    this._magmaCoolCooldown = 0;
  }

  get count() {
    return this.particles.length;
  }

  setMaxParticles(limit) {
    if (limit === Infinity || limit === 'unlimited' || limit <= 0) {
      this.maxParticles = Infinity;
    } else {
      this.maxParticles = Math.max(500, Math.round(Number(limit) || HARD_SAFETY_CAP));
    }
    return this.maxParticles;
  }

  _ensureHashCapacity(needed) {
    if (needed <= this.hashNext.length) return;
    let nextCap = Math.max(HARD_SAFETY_CAP, this.hashNext.length);
    while (nextCap < needed) nextCap *= 2;
    this.hashNext = new Int32Array(nextCap);
  }

  queryParticleAt(x, y, hitRadius = 15) {
    const rSq = hitRadius * hitRadius;
    let best = null;
    let bestDSq = rSq;
    const pts = this.particles;
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      const dx = p.x - x;
      const dy = p.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq <= bestDSq) {
        bestDSq = dSq;
        best = p;
      }
    }
    return best;
  }

  queryParticlesInRect(p1, p2) {
    const minX = Math.min(p1.x, p2.x);
    const maxX = Math.max(p1.x, p2.x);
    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);
    const res = [];
    const pts = this.particles;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.x + p.r >= minX && p.x - p.r <= maxX && p.y + p.r >= minY && p.y - p.r <= maxY) {
        res.push(p);
      }
    }
    return res;
  }

  removeParticles(targetSet) {
    if (!targetSet || targetSet.size === 0) return 0;
    let removed = 0;
    const pts = this.particles;
    for (let i = pts.length - 1; i >= 0; i--) {
      if (targetSet.has(pts[i])) {
        pts.splice(i, 1);
        removed++;
      }
    }
    return removed;
  }

  spawnDrop(x, y, vx = 0, vy = 0, radius = 6, opts = {}) {
    // Never delete or recycle already-existing fluid!
    if (this.particles.length >= this.maxParticles) {
      return null;
    }
    const type = FLUID_TYPES[opts.type] ? opts.type : 'water';
    const meta = FLUID_TYPES[type];
    const temp = opts.temp ?? meta.defaultTemp;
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
      burning: type === 'oil' ? Boolean(opts.burning) : false,
      fuel: type === 'oil' ? (opts.fuel ?? 1.0) : 0,
      acidPotency: type === 'acid' ? (opts.acidPotency ?? 1.0) : 0,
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

  igniteOilInRadius(x, y, radius = 90, boostTemp = 260) {
    const rSq = radius * radius;
    const particles = this.particles;
    let ignited = 0;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.type !== 'oil') continue;
      const dx = p.x - x;
      const dy = p.y - y;
      if (dx * dx + dy * dy <= rSq) {
        p.temp = Math.max(p.temp, boostTemp);
        p.burning = true;
        ignited++;
      }
    }
    return ignited;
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
      if (p.type === 'oil' && falloff > 0.2) {
        p.temp = Math.max(p.temp, 300);
        p.burning = true;
      }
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
    const gMag = Math.hypot(gx, gy);
    const gnx = gMag > 10 ? gx / gMag : 0;
    const gny = gMag > 10 ? gy / gMag : 1;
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
        const accel =
          (b.sb.gravityMode === 'repel' ? -1 : 1) *
          (b.sb.pullStrength ?? Math.abs(b.sb.pullAccel ?? 850)) *
          1.45;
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

    // 2. Build zero-allocation Int32Array spatial hash (auto-grows ONLY if particle count exceeds previous high-water mark)
    this._ensureHashCapacity(n);
    const hashHead = this.hashHead;
    const hashNext = this.hashNext;
    hashHead.fill(-1);
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      const h = this._hashCell(Math.floor(p.x * INV_H), Math.floor(p.y * INV_H));
      hashNext[i] = hashHead[h];
      hashHead[h] = i;
    }

    // 3. Viscosity impulses, multi-phase buoyancy stratification, thermal exchange & oil fire spread
    for (let i = 0; i < n; i++) {
      const pi = particles[i];
      const cx = Math.floor(pi.x * INV_H);
      const cy = Math.floor(pi.y * INV_H);
      const propI = FLUID_TYPES[pi.type] || FLUID_TYPES.water;
      const dI = propI.density;
      const viscI = propI.visc;
      const capI = propI.cap;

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
                const propJ = FLUID_TYPES[pj.type] || FLUID_TYPES.water;
                const dJ = propJ.density;

                // Viscosity impulse scaled by fluid viscosity (magma & molten metal are thick & syrupy!)
                const u = (pi.vx - pj.vx) * nx + (pi.vy - pj.vy) * ny;
                if (u > 0) {
                  const viscMul = (viscI + propJ.visc) * 0.5;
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

                // Multi-phase Archimedes buoyancy stratification + Rayleigh-Taylor inverted-layer slip:
                // Lighter fluids (oil 0.72) bubble cleanly above heavier fluids (water 1.0 < acid 1.18 < magma 1.85 < moltenMetal 2.65)!
                if (gMag > 10) {
                  const dDiff = dJ - dI;
                  if (dDiff > 0.04 || dDiff < -0.04) {
                    const sep = Math.max(-28, Math.min(28, dDiff * q * Math.min(1800, gMag) * 1.65 * dt));
                    pi.vx -= gnx * sep;
                    pi.vy -= gny * sep;
                    pj.vx += gnx * sep;
                    pj.vy += gny * sep;

                    // When heavier fluid sits ABOVE lighter fluid (Rayleigh-Taylor unstable), nudge laterally so plumes pass cleanly!
                    const alongG = dx * gnx + dy * gny;
                    if (dDiff * alongG < 0) {
                      const tx = -gny;
                      const ty = gnx;
                      const lat = dx * tx + dy * ty;
                      const sideSign = Math.abs(lat) > 0.8 ? (lat > 0 ? 1 : -1) : ((i ^ j) & 1 ? 1 : -1);
                      const slip = Math.abs(sep) * 0.42 * sideSign;
                      pi.vx -= tx * slip;
                      pi.vy -= ty * slip;
                      pj.vx += tx * slip;
                      pj.vy += ty * slip;
                    }
                  }
                }

                // Conserved fluid-to-fluid thermal conduction (magma & molten iron boil water & ignite oil;
                // burning oil radiates upward so downward conduction into water below stays gentle!)
                const dT = pi.temp - pj.temp;
                if (dT > 0.5 || dT < -0.5) {
                  const capJ = propJ.cap;
                  const hotPair =
                    pi.type === 'moltenMetal' ||
                    pj.type === 'moltenMetal' ||
                    pi.type === 'magma' ||
                    pj.type === 'magma';
                  const oilWaterPair =
                    (pi.type === 'oil' && pj.type === 'water') || (pi.type === 'water' && pj.type === 'oil');
                  const kFluid = hotPair ? 0.42 : oilWaterPair ? 0.032 : 0.16;
                  const maxQ = Math.abs(dT) * Math.min(capI, capJ) * (oilWaterPair ? 0.12 : 0.36);
                  const Q = Math.sign(dT) * Math.min(maxQ, Math.abs(dT) * kFluid * q * dt * 6.5);
                  pi.temp -= Q / capI;
                  pj.temp += Q / capJ;
                }

                // Burning oil spreads fire rapidly across neighboring oil slicks!
                if (pi.burning && pj.type === 'oil' && !pj.burning) {
                  pj.temp = Math.max(pj.temp, 165) + 180 * q * dt;
                  if (pj.temp >= 178) pj.burning = true;
                } else if (pj.burning && pi.type === 'oil' && !pi.burning) {
                  pi.temp = Math.max(pi.temp, 165) + 180 * q * dt;
                  if (pi.temp >= 178) pi.burning = true;
                }

                // Magma or Molten Metal ignites contacting oil directly!
                if ((pi.type === 'magma' || pi.type === 'moltenMetal') && pi.temp > 340 && pj.type === 'oil') {
                  pj.temp = Math.max(pj.temp, 240);
                  pj.burning = true;
                } else if ((pj.type === 'magma' || pj.type === 'moltenMetal') && pj.temp > 340 && pi.type === 'oil') {
                  pi.temp = Math.max(pi.temp, 240);
                  pi.burning = true;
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

    // 5. Mass-weighted Double Density Relaxation + Boundary Ghost Density Compensation (zero-GC typed buffers)
    //    Ghost boundary density eliminates the classic SPH boundary deficit so fluid directly touching
    //    the floor or tank walls NEVER clumps/pancakes denser than the bulk liquid!
    const dtSq = dt * dt;
    const nbIdx = this.nbIdx;
    const nbNx = this.nbNx;
    const nbNy = this.nbNy;
    const nbQ = this.nbQ;
    const { floorY: bFloorY, ceilingY: bCeilY, leftX: bLeftX, rightX: bRightX } = bounds;

    for (let i = 0; i < n; i++) {
      const pi = particles[i];
      const propI = FLUID_TYPES[pi.type] || FLUID_TYPES.water;
      const dI = propI.density;
      const grpI = propI.immiscibleGroup;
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

      // Mirror/ghost boundary density + outward normal pressure for world floor/ceiling/walls & solid tank walls
      let wallRho = 0;
      let wallRhoNear = 0;
      let ghostPushX = 0;
      let ghostPushY = 0;
      const wallReach = 18;
      const invWallReach = 1 / wallReach;
      if (bFloorY !== null) {
        const d = bFloorY - pi.y;
        if (d < H) {
          const qb = Math.max(0, Math.min(1, 1 - d * INV_H));
          wallRho += qb * qb * 1.1;
          wallRhoNear += qb * qb * qb * 0.45;
          if (d < wallReach) {
            const qw = Math.max(0, 1 - d * invWallReach);
            ghostPushY -= qw * qw * 1.15;
          }
        }
      }
      if (bCeilY !== null) {
        const d = pi.y - bCeilY;
        if (d < H) {
          const qb = Math.max(0, Math.min(1, 1 - d * INV_H));
          wallRho += qb * qb * 1.1;
          wallRhoNear += qb * qb * qb * 0.45;
          if (d < wallReach) {
            const qw = Math.max(0, 1 - d * invWallReach);
            ghostPushY += qw * qw * 1.15;
          }
        }
      }
      if (bLeftX !== null) {
        const d = pi.x - bLeftX;
        if (d < H) {
          const qb = Math.max(0, Math.min(1, 1 - d * INV_H));
          wallRho += qb * qb * 1.1;
          wallRhoNear += qb * qb * qb * 0.45;
          if (d < wallReach) {
            const qw = Math.max(0, 1 - d * invWallReach);
            ghostPushX += qw * qw * 1.15;
          }
        }
      }
      if (bRightX !== null) {
        const d = bRightX - pi.x;
        if (d < H) {
          const qb = Math.max(0, Math.min(1, 1 - d * INV_H));
          wallRho += qb * qb * 1.1;
          wallRhoNear += qb * qb * qb * 0.45;
          if (d < wallReach) {
            const qw = Math.max(0, 1 - d * invWallReach);
            ghostPushX -= qw * qw * 1.15;
          }
        }
      }
      const nearSolid = pi._nearSolid || 0;
      if (nearSolid > 0.02) {
        wallRho += nearSolid * 1.0;
        wallRhoNear += nearSolid * 0.42;
        ghostPushX += (pi._wallNx || 0) * nearSolid * 0.75;
        ghostPushY += (pi._wallNy || 0) * nearSolid * 0.75;
      }

      const effRho = rho + wallRho;
      const effRhoNear = rhoNear + wallRhoNear;
      pi.rho = effRho;
      pi.rhoNear = effRhoNear;

      // Eliminate negative tensile clumping whenever touching/near a boundary so floor & wall rows match bulk spacing!
      const minP = wallRho > 0.04 ? 0 : -0.05;
      const pressure = STIFFNESS * Math.max(minP, effRho - REST_DENSITY);
      const pressureNear = STIFFNESS_NEAR * effRhoNear;

      let dispX = ghostPushX;
      let dispY = ghostPushY;
      const minCore = pi.r * 1.48;
      for (let m = 0; m < nbCount; m++) {
        const pj = particles[nbIdx[m]];
        const propJ = FLUID_TYPES[pj.type] || FLUID_TYPES.water;
        const dJ = propJ.density;
        const q = nbQ[m];
        const nx = nbNx[m];
        const ny = nbNy[m];
        // Short-range hard-core separation prevents boundary drops from squishing 2x denser along floors & walls!
        const dist = (1 - q) * H;
        const corePush = dist < minCore ? (minCore - dist) * 0.34 : 0;
        // Apply immiscible sharpening ONLY when properly density-stratified (never lock inverted layers!)
        const stratified = gMag <= 10 || (nx * gnx + ny * gny) * (dJ - dI) >= -0.05;
        const immiscBoost = grpI !== propJ.immiscibleGroup && stratified ? 0.22 * q : 0;
        const D = Math.min(4.2, Math.max(-0.75, dtSq * (pressure * q + pressureNear * q * q) + immiscBoost + corePush));
        const invSumD = 1 / (dI + dJ);
        const wI = dJ * invSumD;
        const wJ = dI * invSumD;
        pj.x += nx * D * wJ;
        pj.y += ny * D * wJ;
        dispX -= nx * D * wI;
        dispY -= ny * D * wI;
      }
      pi.x += dispX;
      pi.y += dispY;
    }

    // 6. Rigid-body & configurable world boundary collisions + multi-fluid buoyancy + acid corrosion + thermal exchange
    this._resolveRigidCollisions(bodies, bounds, dt);

    // 7. Derive updated velocities, ambient cooling, oil combustion, boiling & off-map pruning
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

      if (p.type === 'moltenMetal') {
        const coolFactor = p.rho > 1.8 ? 0.016 : 0.042;
        p.temp += (AMBIENT_TEMP - p.temp) * coolFactor * dt;
      } else if (p.type === 'magma') {
        const coolFactor = p.rho > 1.8 ? 0.011 : 0.03;
        p.temp += (AMBIENT_TEMP - p.temp) * coolFactor * dt;
        if (p.temp > 920 && Math.random() < 0.008) {
          this.vfx?.spawnOilSmoke(p.x, p.y - 4, 0.55);
        }
      } else if (p.type === 'oil') {
        if (!p.burning && p.temp >= 180) {
          p.burning = true;
        } else if (p.burning && p.temp <= 15) {
          p.burning = false;
        }
        if (p.burning) {
          p.temp = Math.min(540, p.temp + 240 * dt);
          p.fuel = (p.fuel ?? 1.0) - 0.085 * dt;
          if (Math.random() < 0.075) {
            this.vfx?.spawnFire(p.x, p.y - 4, 0.85);
          } else if (Math.random() < 0.038) {
            this.vfx?.spawnOilSmoke(p.x, p.y - 8, 0.78);
          }
          if (p.fuel <= 0) {
            this.vfx?.spawnOilSmoke(p.x, p.y - 4, 0.95);
            particles.splice(i, 1);
            continue;
          }
        } else {
          p.temp += (AMBIENT_TEMP - p.temp) * 0.028 * dt;
        }
      } else if (p.type === 'acid') {
        p.temp += (AMBIENT_TEMP - p.temp) * 0.03 * dt;
        if (p.temp >= 110) {
          this.vfx?.spawnAcidBubbles(p.x, p.y, 1.1);
          this.sound?.playSizzle(0.55, p.x, p.y);
          particles.splice(i, 1);
          continue;
        }
        if (Math.random() < 0.004) {
          this.vfx?.spawnAcidBubbles(p.x, p.y - 3, 0.55);
        }
      } else {
        // Water
        p.temp += (AMBIENT_TEMP - p.temp) * 0.032 * dt;
        if (p.temp >= 100) {
          this.vfx?.spawnSteam(p.x, p.y, 1.05);
          this.sound?.playSizzle(0.65, p.x, p.y);
          particles.splice(i, 1);
          continue;
        }
      }
    }

    // 8A. Re-solidify cooled molten metal (< 960°C) back into solid hot metal ingots!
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
        this._solidifyCluster(coolIdx, 'moltenMetal', 1030, 860, bounds.floorY, (sx, sy, size, sTemp) =>
          createMetalBlock(sx, sy, size, Math.round(size * 0.78), { temp: sTemp })
        );
        this._solidifyCooldown = 0.14;
      }
    }

    // 8B. Solidify quenched/cooled magma (< 720°C) into solid Volcanic Basalt Rock!
    this._magmaCoolCooldown = Math.max(0, this._magmaCoolCooldown - dt);
    if (this._magmaCoolCooldown <= 0 && particles.length > 0) {
      let coolIdx = -1;
      for (let i = 0; i < particles.length; i++) {
        if (particles[i].type === 'magma' && particles[i].temp < 720) {
          coolIdx = i;
          break;
        }
      }
      if (coolIdx !== -1) {
        const solidified = this._solidifyCluster(
          coolIdx,
          'magma',
          800,
          620,
          bounds.floorY,
          (sx, sy, size, sTemp) => createRockBlock(sx, sy, size, Math.round(size * 0.84), { temp: sTemp })
        );
        if (solidified) {
          this._magmaCoolCooldown = 0.18;
        }
      }
    }
  }

  _solidifyCluster(seedIdx, targetType, neighborMaxTemp, loneTempThresh, floorY, factoryFn) {
    const particles = this.particles;
    const seed = particles[seedIdx];
    const cluster = [seedIdx];
    const rSq = 32 * 32;
    for (let i = 0; i < particles.length; i++) {
      if (i === seedIdx) continue;
      const o = particles[i];
      if (o.type === targetType && o.temp < neighborMaxTemp) {
        const dx = o.x - seed.x;
        const dy = o.y - seed.y;
        if (dx * dx + dy * dy <= rSq) {
          cluster.push(i);
          if (cluster.length >= 6) break;
        }
      }
    }
    if (cluster.length < 3 && seed.temp >= loneTempThresh) return false;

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

    cluster.sort((a, b) => b - a);
    for (const idx of cluster) {
      particles.splice(idx, 1);
    }

    const size = Math.min(44, Math.max(18, Math.round(13 + Math.sqrt(cluster.length) * 10)));
    const solid = factoryFn(sx, sy, size, sTemp);
    Composite.add(this.engine.world, solid);
    stabilizePhaseSpawnedBody(
      this.engine.world,
      solid,
      { x: svx / FIXED_HZ, y: svy / FIXED_HZ },
      24
    );
    this.evacuateParticlesFromBody(solid, 2.0, floorY);
    this.vfx?.spawnSteam(solid.position.x, solid.position.y, 0.65);
    this.sound?.playMetalSolidify(solid.position.x, solid.position.y);
    return true;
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
      if (limY !== null && p.y + sy > limY - p.r) {
        sy = bnd.min.y - p.r - 0.5 - p.y;
        sx = 0;
      } else {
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

    const contactInfo = new Map(); // body -> { hits, densSum }
    const toRemove = new Set();
    const dissolvedBodies = [];

    // Decay per-particle solid-wall proximity flag before checking this step's contacts
    for (let i = 0; i < n; i++) {
      const ns = particles[i]._nearSolid || 0;
      particles[i]._nearSolid = ns > 0.04 ? ns * 0.55 : 0;
      particles[i]._inSolidContact = 0;
    }

    // Configurable world boundary collisions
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
      const acidProof = isAcidProofBody(sb);
      const bodyArea = Math.max(900, body.area || (sb.w && sb.h ? sb.w * sb.h : 2400));

      const bvx = body.velocity.x * FIXED_HZ;
      const bvy = body.velocity.y * FIXED_HZ;
      let bodyHits = 0;
      let densSum = 0;
      let sumDvX = 0;
      let sumDvY = 0;
      let sumDOmega = 0;
      let dissolvedNow = false;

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
        p._inSolidContact = 1;
        if (body.isStatic) {
          p._nearSolid = 1.0;
          p._wallNx = nx;
          p._wallNy = ny;
        }

        // Void / Drain block consumes touching fluid drops when filterMode allows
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
          const side = p.x >= body.position.x ? 1 : -1;
          const slide = Math.min(9, pen * 0.9 + 1.5);
          p.x += side * slide;
          p.px += side * slide * 0.88;
          p.y = limitY;
          if (p.py > limitY) p.py = limitY;
        } else {
          p.x += nx * pen;
          p.y += ny * pen;
          if (pen > 2.2) {
            const dampShift = (pen - 2.2) * 0.88;
            p.px += nx * dampShift;
            p.py += ny * dampShift;
          }
        }

        const prop = FLUID_TYPES[p.type] || FLUID_TYPES.water;
        const dropThermalMass = prop.cap;
        const cellTemp = getBodyTempAtWorld(body, p.x, p.y);
        const cellMass = sb.tCellThermalMass || sb.thermalMass || 3.0;
        const dT = cellTemp - p.temp;

        // Acid Corrosion Chemistry (Glass, Prisms, Mirrors & Static Stone Walls are acid-proof!)
        if (p.type === 'acid' && !acidProof && !dissolvedNow) {
          const matSpeed =
            sb.material === 'ice'
              ? 0.048
              : sb.material === 'wood' || sb.kind === 'ragdollPart' || sb.kind === 'domino'
              ? 0.036
              : sb.material === 'stone'
              ? 0.018
              : 0.022;
          const sizeScale = Math.min(1.4, Math.max(0.32, Math.sqrt(2400 / bodyArea)));
          sb.acidCorrosion = (sb.acidCorrosion || 0) + matSpeed * sizeScale * dt * 2.6;
          if (sb.destructible && Number.isFinite(sb.maxHp) && sb.hp > 1) {
            sb.hp = Math.max(1, sb.hp - sb.maxHp * matSpeed * sizeScale * dt * 1.4);
          }
          p.acidPotency = (p.acidPotency ?? 1.0) - 0.075 * dt;
          if (Math.random() < 0.07) {
            this.vfx?.spawnAcidBubbles(p.x, p.y - 3, 0.85);
          }
          if (Math.random() < 0.02) {
            this.sound?.playSizzle(0.42, p.x, p.y);
          }
          if (sb.acidCorrosion >= 1.0) {
            dissolvedNow = true;
            dissolvedBodies.push(body);
          }
          if (p.acidPotency <= 0) {
            this.vfx?.spawnAcidBubbles(p.x, p.y, 1.0);
            toRemove.add(i);
            continue;
          }
        }

        // Oil ignition from burning or superheated solid bodies
        if (p.type === 'oil' && !p.burning && (sb.burning || cellTemp >= 220)) {
          p.temp = Math.max(p.temp, 220);
          p.burning = true;
        }

        // Conserved thermal exchange between fluid particle and local solid cell!
        if (p.type === 'water' && sb.burning && p.temp < 95) {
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
          const isHotFluid = p.type === 'moltenMetal' || p.type === 'magma' || p.burning;
          const kTouch = isHotFluid ? 0.56 : 0.32;
          const maxQ = Math.abs(dT) * Math.min(dropThermalMass, cellMass) * 0.42;
          const Q = Math.sign(dT) * Math.min(maxQ, Math.abs(dT) * kTouch * dt * 8.5);
          p.temp += Q / dropThermalMass;
          addHeatAtWorld(body, p.x, p.y, -Q);

          // Water boils ONLY once this drop reaches 100°C!
          if (p.type === 'water' && p.temp >= 100) {
            const latentQ = 34;
            addHeatAtWorld(body, p.x, p.y, -latentQ);
            this.vfx?.spawnSteam(p.x, p.y, 1.15);
            this.sound?.playSizzle(0.72, p.x, p.y);
            toRemove.add(i);
            continue;
          }
          // Sizzle when molten metal or magma contacts ice!
          if ((p.type === 'moltenMetal' || p.type === 'magma') && (sb.kind === 'ice' || sb.polyMaterial === 'ice') && Math.random() < 0.16) {
            this.vfx?.spawnSteam(p.x, p.y, 1.25);
            this.sound?.playSizzle(0.85, p.x, p.y);
          }
        }

        if (!body.isStatic) {
          bodyHits++;
          densSum += prop.density;

          const pvx = (p.x - p.px) / dt;
          const pvy = (p.y - p.py) / dt;
          const rx = p.x - body.position.x;
          const ry = p.y - body.position.y;
          const bOmegaSec = body.angularVelocity * FIXED_HZ;
          // True local surface velocity of the rigid body including rotation (provides authentic hydrodynamic rotational damping!)
          const surfVx = bvx - bOmegaSec * ry;
          const surfVy = bvy + bOmegaSec * rx;
          const relVn = (pvx - surfVx) * nx + (pvy - surfVy) * ny;

          const fluidMass = 0.09 * prop.density;
          const invBodyMass = Math.min(0.42, body.inverseMass || 0);
          const graceScale = sb.spawnGraceSteps > 0 ? 0.12 : 1.0;
          const clampedApproach = Math.min(280, Math.max(0, -relVn));
          const penTerm = pinchedAgainstFloor ? 0 : Math.min(3.0, pen) * 0.16;
          const impulseScalar = (clampedApproach * 0.015 + penTerm) * fluidMass * graceScale;
          let impX = -nx * impulseScalar;
          let impY = -ny * impulseScalar;
          if (clampedApproach < 25) {
            if (impY < 0 && body.velocity.y < -0.9) impY = 0;
            if (Math.abs(impX) > 0 && Math.sign(impX) === Math.sign(body.velocity.x) && Math.abs(body.velocity.x) > 0.9) {
              impX = 0;
            }
          }

          sumDvX += impX * invBodyMass * STEP_SCALE * 18;
          sumDvY += impY * invBodyMass * STEP_SCALE * 18;

          // Rotational fluid torque comes ONLY from dynamic fluid flow (relVn past calm threshold),
          // NEVER from discrete static hydrostatic overlap (penTerm) — stops submerged/floating iron & wood blocks
          // from spontaneously spinning in calm water tanks while keeping waterwheel gears super responsive!
          const isGear = sb.kind === 'gear';
          const flowDeadzone = isGear ? 8 : 30;
          const flowApproach = Math.max(0, clampedApproach - flowDeadzone);
          if (flowApproach > 0 && body.inverseInertia) {
            const flowImp = flowApproach * 0.015 * fluidMass * graceScale;
            const torque = rx * (-ny * flowImp) - ry * (-nx * flowImp);
            const maxInvI = Math.min(0.0012, body.inverseInertia);
            sumDOmega += torque * maxInvI * STEP_SCALE * (isGear ? 36 : 22) * graceScale;
          }

          p.px -= surfVx * dt * 0.25;
          p.py -= surfVy * dt * 0.25;
        }
      }

      if (!body.isStatic && bodyHits > 0 && !dissolvedNow) {
        contactInfo.set(body, { hits: bodyHits, avgRelDens: densSum / bodyHits });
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

    // Remove dissolved rigid bodies safely (cleans up attached pins/bolts/wires via sim.removeBodySafely!)
    if (dissolvedBodies.length > 0) {
      for (let i = 0; i < dissolvedBodies.length; i++) {
        const b = dissolvedBodies[i];
        if (!b || b.sb?._removed) continue;
        this.vfx?.spawnAcidBubbles(b.position.x, b.position.y, 1.5);
        this.vfx?.spawnRing(b.position.x, b.position.y, '#84cc16', 36);
        this.sound?.playSizzle(0.8, b.position.x, b.position.y);
        if (this.onBodyDissolved) {
          this.onBodyDissolved(b);
        } else {
          b.sb._removed = true;
          Composite.remove(this.engine.world, b);
        }
      }
    }

    // Remove fluid particles consumed by Void / Drain / Boiling / Acid Neutralization
    if (toRemove.size > 0) {
      for (let i = n - 1; i >= 0; i--) {
        if (toRemove.has(i)) {
          particles.splice(i, 1);
        }
      }
    }

    // Multi-fluid Archimedes buoyancy & drag (weighted by true surrounding fluid density!)
    const stepGrav = 0.001 * (1000 / FIXED_HZ) * (1000 / FIXED_HZ) * 2;
    for (const [body, info] of contactInfo.entries()) {
      if (body.isStatic || body.sb?._removed) continue;
      const submerge = Math.min(1.0, info.hits / 8);
      const effFluidDensity = WATER_REF_DENSITY * info.avgRelDens;
      const densityRatio = effFluidDensity / Math.max(0.0005, body.density);
      const buoyFactor = submerge * Math.min(2.35, densityRatio * 0.94) * stepGrav;
      const dragMul = Math.min(0.11, 0.036 * Math.max(0.85, info.avgRelDens));

      Body.setVelocity(body, {
        x: (body.velocity.x - gx * buoyFactor) * (1 - dragMul * submerge),
        y: (body.velocity.y - gy * buoyFactor) * (1 - dragMul * submerge),
      });
      const angDrag = body.sb.kind === 'gear' || body.sb.kind === 'wheel' ? 0.048 : 0.15;
      Body.setAngularVelocity(body, body.angularVelocity * (1 - angDrag * submerge));
    }
  }

  // Viewport-culled 5-fluid renderer supporting Water, Oil (with live fire!), Magma, Acid, Molten Metal,
  // plus Thermography, Voltage Map overlays, and Selected Fluid highlight rings!
  draw(ctx, viewBounds = null, thermography = false, voltageView = false, selectedFluids = null) {
    const particles = this.particles;
    const n = particles.length;
    if (n === 0) return;

    const minX = viewBounds ? viewBounds.left - 30 : -Infinity;
    const maxX = viewBounds ? viewBounds.right + 30 : Infinity;
    const minY = viewBounds ? viewBounds.top - 30 : -Infinity;
    const maxY = viewBounds ? viewBounds.bottom + 30 : Infinity;

    const drawSelectedRings = () => {
      if (!selectedFluids || selectedFluids.size === 0) return;
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (const p of selectedFluids) {
        if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = (p.r || 6) + 3.2;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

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
      drawSelectedRings();
      ctx.restore();
      return;
    }

    if (thermography) {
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
      drawSelectedRings();
      ctx.restore();
      return;
    }

    let hasWater = false;
    let hasOil = false;
    let hasBurningOil = false;
    let hasAcid = false;
    let hasMagma = false;
    let hasMolten = false;

    for (let i = 0; i < n; i++) {
      const p = particles[i];
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      if (p.type === 'water') hasWater = true;
      else if (p.type === 'oil') {
        hasOil = true;
        if (p.burning) hasBurningOil = true;
      } else if (p.type === 'acid') hasAcid = true;
      else if (p.type === 'magma') hasMagma = true;
      else if (p.type === 'moltenMetal') hasMolten = true;
    }

    // 1. Water (3-pass translucent ocean cyan)
    if (hasWater) {
      ctx.fillStyle = 'rgba(14, 165, 233, 0.34)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'water' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 1.9;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();

      ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'water' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 1.2;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();

      ctx.fillStyle = 'rgba(224, 242, 254, 0.52)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'water' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const spdSq = p.vx * p.vx + p.vy * p.vy;
        const touchingWall = p._inSolidContact || (p._nearSolid || 0) > 0.08;
        if (spdSq > 24000 || (!touchingWall && p.rho < 1.35)) {
          const rad = p.r * 0.52;
          const hx = p.x - p.r * 0.25;
          const hy = p.y - p.r * 0.28;
          ctx.moveTo(hx + rad, hy);
          ctx.arc(hx, hy, rad, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    }

    // 2. Oil (3-pass glossy golden-amber petroleum + blazing fire overlay when burning!)
    if (hasOil) {
      ctx.fillStyle = 'rgba(120, 53, 15, 0.42)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'oil' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 1.85;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();

      ctx.fillStyle = 'rgba(180, 118, 22, 0.84)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'oil' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 1.2;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();

      ctx.fillStyle = 'rgba(254, 240, 138, 0.48)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'oil' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 0.48;
        const hx = p.x - p.r * 0.25;
        const hy = p.y - p.r * 0.28;
        ctx.moveTo(hx + rad, hy);
        ctx.arc(hx, hy, rad, 0, Math.PI * 2);
      }
      ctx.fill();

      if (hasBurningOil) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(249, 115, 22, 0.56)';
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const p = particles[i];
          if (p.type !== 'oil' || !p.burning || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
          const rad = p.r * 2.15;
          ctx.moveTo(p.x + rad, p.y - 2);
          ctx.arc(p.x, p.y - 2, rad, 0, Math.PI * 2);
        }
        ctx.fill();

        ctx.fillStyle = 'rgba(254, 240, 138, 0.85)';
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const p = particles[i];
          if (p.type !== 'oil' || !p.burning || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
          const rad = p.r * 0.95;
          ctx.moveTo(p.x + rad, p.y - 2);
          ctx.arc(p.x, p.y - 2, rad, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.restore();
      }
    }

    // 3. Acid (3-pass vivid corrosive neon-lime with fizzy bubbles)
    if (hasAcid) {
      ctx.fillStyle = 'rgba(77, 124, 15, 0.40)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'acid' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 1.9;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();

      ctx.fillStyle = 'rgba(132, 204, 22, 0.84)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'acid' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 1.22;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();

      ctx.fillStyle = 'rgba(217, 249, 157, 0.78)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'acid' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 0.5;
        const hx = p.x - p.r * 0.22;
        const hy = p.y - p.r * 0.26;
        ctx.moveTo(hx + rad, hy);
        ctx.arc(hx, hy, rad, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    // 4. Magma (3-pass viscous volcanic lava with temperature-mapped crust & radiant core)
    if (hasMagma) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(220, 38, 38, 0.36)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'magma' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 2.1;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();

      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'magma' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const h = Math.max(0, Math.min(1, (p.temp - 650) / 600));
        const rC = Math.round(145 + h * 110);
        const gC = Math.round(28 + h * 112);
        const bC = Math.round(Math.max(0, h - 0.65) * 90);
        ctx.fillStyle = `rgb(${rC}, ${gC}, ${bC})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 1.28, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'magma' || p.temp < 1020 || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 0.55;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    // 5. Molten Metal (3-pass incandescent liquid steel)
    if (hasMolten) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(249, 115, 22, 0.34)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'moltenMetal' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 2.1;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();

      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'moltenMetal' || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const h = Math.max(0, Math.min(1, (p.temp - 900) / 500));
        const g = Math.round(70 + h * 170);
        const b = Math.round(Math.max(0, h - 0.55) * 320);
        ctx.fillStyle = `rgb(255, ${g}, ${b})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 1.25, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = 'rgba(255, 252, 220, 0.78)';
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        if (p.type !== 'moltenMetal' || p.temp < 1200 || p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const rad = p.r * 0.58;
        ctx.moveTo(p.x + rad, p.y);
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    // 6. Electrified conductive fluid shimmer pass (visualizes live current in Water / Acid / Magma / Molten Metal — never Oil!)
    ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
    ctx.beginPath();
    let hasElecFluid = false;
    for (let i = 0; i < n; i++) {
      const p = particles[i];
      if (!(p.voltage >= 6)) continue;
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
      const rad = p.r * 0.55;
      ctx.moveTo(p.x + rad, p.y);
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      hasElecFluid = true;
    }
    if (hasElecFluid) ctx.fill();

    drawSelectedRings();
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
