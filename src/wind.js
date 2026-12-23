// Wind, Aerodynamic Drag/Lift, and Electric Fan System for KINETIC LAB 2D
// - Runs deterministically at fixed 60Hz (every 2x 120Hz substeps) alongside WaterSystem & ElectricSystem
// - True aspect-ratio aerodynamics: normal drag & thin-airfoil lift (gliders, parachutes, wings)
// - Windmill torque on gears & wind turbines (enables real wind power generation!)
// - Couples seamlessly to SPH water droplets and VFX fire/smoke/steam particles
// - Zero-GC fixed streamline pool for crisp ambient wind & fan jet visualization

const { Body, Composite } = window.Matter;

export const WIND_PRESETS = [
  { id: 'calm', label: '無風', sub: '0', speed: 0, angleDeg: 0, turbulence: 0.2 },
  { id: 'breeze', label: 'そよ風', sub: '260 →', speed: 260, angleDeg: 0, turbulence: 0.28 },
  { id: 'strong', label: '強風', sub: '620 →', speed: 620, angleDeg: 0, turbulence: 0.35 },
  { id: 'gale', label: '暴風', sub: '1050 →', speed: 1050, angleDeg: 0, turbulence: 0.55 },
  { id: 'headwind', label: '逆風', sub: '560 ←', speed: 560, angleDeg: 180, turbulence: 0.32 },
  { id: 'updraft', label: '上昇気流', sub: '720 ↑', speed: 720, angleDeg: -90, turbulence: 0.35 },
];

const DRAG_COEFF = 0.000175;
const STREAMLINE_POOL_SIZE = 72;

export class WindSystem {
  constructor(engine, vfx = null, water = null) {
    this.engine = engine;
    this.world = engine.world;
    this.vfx = vfx;
    this.water = water;

    // Ambient wind & aerodynamic settings (serialized cleanly into Undo/Redo & Scene JSON)
    this.speed = 0; // px/s (0..1200)
    this.angleDeg = 0; // degrees (0=right, -90=up, 180=left, 90=down)
    this.turbulence = 0.25; // 0..1
    this.airDragEnabled = true;
    this.airDragStrength = 1.0; // 0.2..2.5
    this.showWindLines = true;

    this.time = 0;
    this._stepToggle = 0;
    this._activeFans = [];
    this._tmpWind = { x: 0, y: 0 };

    // Pre-allocated fixed pool of wind streamlines (zero per-frame GC!)
    this.streamlines = new Array(STREAMLINE_POOL_SIZE);
    for (let i = 0; i < STREAMLINE_POOL_SIZE; i++) {
      this.streamlines[i] = {
        active: false,
        x: 0,
        y: 0,
        px: 0,
        py: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 0.5,
        isFan: false,
        suck: false,
      };
    }
  }

  resetDefaults() {
    this.speed = 0;
    this.angleDeg = 0;
    this.turbulence = 0.25;
    this.airDragEnabled = true;
    this.airDragStrength = 1.0;
    this.time = 0;
    this._stepToggle = 0;
    this._activeFans.length = 0;
    this.clearStreamlines();
  }

  clearStreamlines() {
    for (let i = 0; i < STREAMLINE_POOL_SIZE; i++) {
      this.streamlines[i].active = false;
    }
  }

  serializeConfig() {
    return {
      speed: Math.round(this.speed),
      angleDeg: Math.round(this.angleDeg),
      turbulence: Math.round(this.turbulence * 100) / 100,
      airDragEnabled: Boolean(this.airDragEnabled),
      airDragStrength: Math.round(this.airDragStrength * 100) / 100,
      showWindLines: Boolean(this.showWindLines),
    };
  }

  deserializeConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') {
      this.resetDefaults();
      return;
    }
    this.speed = Number.isFinite(cfg.speed) ? Math.max(0, Math.min(1200, cfg.speed)) : 0;
    this.angleDeg = Number.isFinite(cfg.angleDeg) ? Math.max(-180, Math.min(180, cfg.angleDeg)) : 0;
    this.turbulence = Number.isFinite(cfg.turbulence) ? Math.max(0, Math.min(1, cfg.turbulence)) : 0.25;
    this.airDragEnabled = cfg.airDragEnabled !== false;
    this.airDragStrength = Number.isFinite(cfg.airDragStrength)
      ? Math.max(0.2, Math.min(2.5, cfg.airDragStrength))
      : 1.0;
    if (cfg.showWindLines !== undefined) this.showWindLines = Boolean(cfg.showWindLines);
    this.clearStreamlines();
  }

  // Computes ambient + fan-jet wind velocity (px/s) at world coordinate (x, y) into outObj
  sampleWindAt(x, y, outObj = this._tmpWind) {
    let wx = 0;
    let wy = 0;

    if (this.speed > 0.5) {
      const rad = (this.angleDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      let gust = 1.0;
      let cross = 0;
      if (this.turbulence > 0.005) {
        const t = this.time;
        gust =
          1 +
          this.turbulence *
            0.42 *
            (Math.sin(t * 1.9 + x * 0.0042) * 0.65 + Math.cos(t * 3.3 - y * 0.006) * 0.35);
        cross =
          this.turbulence *
          this.speed *
          0.24 *
          Math.sin(t * 2.5 + x * 0.005 + y * 0.004);
      }
      wx += cos * this.speed * gust - sin * cross;
      wy += sin * this.speed * gust + cos * cross;
    }

    const fans = this._activeFans;
    for (let i = 0; i < fans.length; i++) {
      const f = fans[i];
      const rx = x - f.cx;
      const ry = y - f.cy;
      const along = rx * f.dx + ry * f.dy;
      const perp = rx * f.nx + ry * f.ny;
      const absPerp = Math.abs(perp);
      const backRange = f.range * 0.5;

      // Zone A: Front side (+dx beyond nozzle, full 100% fanRange; width flush with fan duct!)
      if (along >= f.halfLen && along <= f.halfLen + f.range) {
        const distOut = along - f.halfLen;
        const alongFrac = distOut / f.range;
        const coneHalf = f.halfW * (0.98 + 0.22 * alongFrac);
        if (absPerp > coneHalf) continue;
        const perpFrac = absPerp / Math.max(1, coneHalf);
        const falloff = (1 - alongFrac * 0.85) * (1 - perpFrac * perpFrac * 0.88);
        if (falloff <= 0.01) continue;

        if (f.suck) {
          const pull = f.speed * falloff * 0.96;
          const centerPull = -Math.sign(perp) * perpFrac * pull * 0.42;
          wx += -f.dx * pull + f.nx * centerPull;
          wy += -f.dy * pull + f.ny * centerPull;
        } else {
          const push = f.speed * falloff;
          wx += f.dx * push;
          wy += f.dy * push;
        }
        continue;
      }

      // Zone B & Zone C (Pass-through duct interior + rear intake/exhaust) ONLY active when fanOpenBack is ON!
      if (!f.openBack) continue;

      // Zone B: Open hollow duct interior (-halfLen .. +halfLen): accelerates objects & fluid smoothly between the 2 rails!
      if (along > -f.halfLen && along < f.halfLen) {
        const ductHalf = Math.max(8, f.halfW - 6);
        if (absPerp > ductHalf) continue;
        const perpFrac = absPerp / Math.max(1, ductHalf);
        const dirSign = f.suck ? -1 : 1;
        const coreSpd = f.speed * 1.1 * (1 - perpFrac * perpFrac * 0.35);
        const centerPull = -Math.sign(perp) * perpFrac * f.speed * 0.34;
        wx += f.dx * dirSign * coreSpd + f.nx * centerPull;
        wy += f.dy * dirSign * coreSpd + f.ny * centerPull;
        continue;
      }

      // Zone C: Rear side (-dx behind duct, 50% of fanRange): intake suction for blow fans / exhaust for suck fans!
      if (along <= -f.halfLen && along >= -f.halfLen - backRange) {
        const distBack = -along - f.halfLen;
        const alongFrac = distBack / backRange;
        const coneHalf = f.halfW * (0.98 + 0.26 * alongFrac);
        if (absPerp > coneHalf) continue;
        const perpFrac = absPerp / Math.max(1, coneHalf);
        const falloff = (1 - alongFrac * 0.88) * (1 - perpFrac * perpFrac * 0.88);
        if (falloff <= 0.01) continue;

        if (f.suck) {
          // Vacuum fan exhausts out the back (-dx)
          const push = f.speed * falloff * 0.74;
          wx += -f.dx * push;
          wy += -f.dy * push;
        } else {
          // Blow fan sucks air, water & objects smoothly into the rear intake (+dx) and funnels them to center!
          const pull = f.speed * falloff * 0.68;
          const centerPull = -Math.sign(perp) * perpFrac * pull * 0.48;
          wx += f.dx * pull + f.nx * centerPull;
          wy += f.dy * pull + f.ny * centerPull;
        }
      }
    }

    outObj.x = wx;
    outObj.y = wy;
    return outObj;
  }

  // Read-only active fan refresh so Wind Field Visualization works even while simulation is paused!
  refreshActiveFans(sim = null) {
    const bodies = Composite.allBodies(this.world);
    const activeKeys = sim?.activeKeys;
    const fans = this._activeFans;
    fans.length = 0;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const sb = b.sb;
      if (!sb || sb._removed || sb.kind !== 'fan') continue;
      const elecV = sb.voltage || 0;
      const elecPower = elecV >= 3.0;
      let firing = false;
      let voltScale = 1.0;
      if (sb.electricControlled) {
        firing = elecPower;
        voltScale = elecPower ? Math.min(2.2, Math.max(0.55, elecV / 12)) : 0;
      } else if (sb.keyActivate) {
        firing = Boolean(activeKeys?.has(sb.keyActivate));
      } else {
        firing = Boolean(sb.fanActive);
      }
      if (!firing) continue;
      const effPower = (sb.fanPower ?? 850) * voltScale;
      const dx = Math.cos(b.angle);
      const dy = Math.sin(b.angle);
      const halfLen = (sb.w || 34) * 0.5;
      const ductW = sb.h || sb.fanWidth || 88;
      fans.push({
        body: b,
        cx: b.position.x,
        cy: b.position.y,
        halfLen,
        dx,
        dy,
        nx: -dy,
        ny: dx,
        range: sb.fanRange ?? 380,
        halfW: ductW * 0.5,
        speed: effPower,
        suck: sb.fanMode === 'suck',
        openBack: Boolean(sb.fanOpenBack),
      });
    }
  }

  // Called once per 120Hz substep from SandboxSimulation.update(FIXED_DT)
  stepFrom120Hz(sim, dt120) {
    this.time += dt120;

    // Collect active fans and spin their visual blades smoothly every 120Hz step
    const bodies = Composite.allBodies(this.world);
    const activeKeys = sim?.activeKeys;
    const fans = this._activeFans;
    fans.length = 0;

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const sb = b.sb;
      if (!sb || sb._removed || sb.kind !== 'fan') continue;

      const elecV = sb.voltage || 0;
      const elecPower = elecV >= 3.0;
      let firing = false;
      let voltScale = 1.0;
      if (sb.electricControlled) {
        firing = elecPower;
        voltScale = elecPower ? Math.min(2.2, Math.max(0.55, elecV / 12)) : 0;
      } else if (sb.keyActivate) {
        firing = Boolean(activeKeys?.has(sb.keyActivate));
      } else {
        firing = Boolean(sb.fanActive);
      }

      sb.isFiring = firing;
      const effPower = (sb.fanPower ?? 850) * voltScale;
      if (firing) {
        sb.bladePhase = ((sb.bladePhase || 0) + dt120 * (14 + effPower * 0.02)) % (Math.PI * 2);
        const dx = Math.cos(b.angle);
        const dy = Math.sin(b.angle);
        const nx = -dy;
        const ny = dx;
        const halfLen = (sb.w || 34) * 0.5;
        const ductW = sb.h || sb.fanWidth || 88;
        const suck = sb.fanMode === 'suck';
        fans.push({
          body: b,
          cx: b.position.x,
          cy: b.position.y,
          halfLen,
          dx,
          dy,
          nx,
          ny,
          range: sb.fanRange ?? 380,
          halfW: ductW * 0.5,
          speed: effPower,
          suck,
          openBack: Boolean(sb.fanOpenBack),
        });

        // Subtle aerodynamic Newton recoil for dynamic bolt-mounted fans (scales smoothly up to high fanPower!)
        if (!b.isStatic) {
          const recoilSign = suck ? 1 : -1;
          const recoilAccel = Math.min(1100, effPower * 0.28) / Math.max(1.2, b.mass * 0.38);
          const dv = (recoilAccel * dt120) / 60;
          Body.setVelocity(b, {
            x: b.velocity.x + dx * recoilSign * dv,
            y: b.velocity.y + dy * recoilSign * dv,
          });
        }
      }
    }

    // Run aerodynamic drag/lift, windmill torque & fluid/VFX coupling deterministically at fixed 60Hz
    this._stepToggle = (this._stepToggle + 1) & 1;
    if (this._stepToggle !== 0) return;

    this._step60Hz(bodies, dt120 * 2);
  }

  _step60Hz(bodies, dt) {
    const hasAmbient = this.speed > 0.5;
    const hasFans = this._activeFans.length > 0;
    const dragActive = this.airDragEnabled;
    if (!hasAmbient && !hasFans && !dragActive) return;

    const dragMult = dragActive ? this.airDragStrength : 0;
    const effCoeff = DRAG_COEFF * (dragActive ? dragMult : 0.85);
    const out = this._tmpWind;

    // 1. Rigid body aerodynamics (area/orientation-dependent Drag & Thin-Airfoil Lift + Windmill Torque!)
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const sb = b.sb;
      if (!sb || sb._removed || sb.isBoundary || b.isStatic || b.isSensor) continue;
      if (sb.kind === 'pistonHead') continue;

      const wVel = this.sampleWindAt(b.position.x, b.position.y, out);
      const wx = wVel.x;
      const wy = wVel.y;
      const hasLocalWind = wx * wx + wy * wy > 1.0;

      // Skip zero-wind bodies when airDrag is OFF
      if (!hasLocalWind && !dragActive) continue;

      const bvx = b.velocity.x * 60;
      const bvy = b.velocity.y * 60;
      const rvx = wx - bvx;
      const rvy = wy - bvy;
      const relSq = rvx * rvx + rvy * rvy;

      const mass = Math.max(0.35, b.mass);

      if (sb.kind === 'gear') {
        // Windmill / Wind-Turbine torque: sample wind across 4 rim stations of the gear!
        const rimR = (sb.radius || 48) * 0.78;
        const omegaRad = b.angularVelocity * 120;
        let torqueSum = 0;
        let avgWx = 0;
        let avgWy = 0;
        const pts = [
          [rimR, 0, 0, 1],
          [-rimR, 0, 0, -1],
          [0, rimR, -1, 0],
          [0, -rimR, 1, 0],
        ];
        for (let k = 0; k < 4; k++) {
          const px = b.position.x + pts[k][0];
          const py = b.position.y + pts[k][1];
          const tx = pts[k][2];
          const ty = pts[k][3];
          const rw = this.sampleWindAt(px, py, out);
          avgWx += rw.x;
          avgWy += rw.y;
          const rimVt = omegaRad * rimR;
          const relT = rw.x * tx + rw.y * ty - rimVt;
          const hasRimWind = rw.x * rw.x + rw.y * rw.y > 25;
          // Active wind/fan paddles drive strong wind-turbine torque; still air applies only light spin drag!
          const paddleFactor = hasRimWind ? 1.0 : 0.035;
          torqueSum += relT * Math.abs(relT) * paddleFactor;
        }
        if (Math.abs(torqueSum) > 10) {
          const dOmegaPx = (torqueSum * 0.000024 * Math.max(0.5, this.airDragStrength)) / Math.max(1.5, mass * 0.4);
          const clampedDOmega = Math.max(-0.022, Math.min(0.022, dOmegaPx * dt));
          Body.setAngularVelocity(b, b.angularVelocity + clampedDOmega);
        }
        // Also gentle translational drag on loose/unpinned gears
        avgWx *= 0.25;
        avgWy *= 0.25;
        const grvx = avgWx - bvx;
        const grvy = avgWy - bvy;
        const gSpd = Math.hypot(grvx, grvy);
        if (gSpd > 2) {
          const diam = (sb.radius || 48) * 2;
          const acc = (effCoeff * diam * gSpd * gSpd) / mass;
          const dvPx = Math.min(360, Math.min(gSpd * 0.35, acc * dt));
          Body.setVelocity(b, {
            x: b.velocity.x + ((grvx / gSpd) * dvPx) / 60,
            y: b.velocity.y + ((grvy / gSpd) * dvPx) / 60,
          });
        }
        continue;
      }

      if (relSq < 4.0) continue;

      if (sb.radius) {
        // Circular bodies (balls, metal balls, wheels, bombs) -> isotropic aerodynamic drag
        const rSpd = Math.sqrt(relSq);
        const diam = sb.radius * 2;
        const acc = (effCoeff * diam * rSpd * rSpd) / mass;
        const dvPx = Math.min(460, Math.min(rSpd * 0.38, acc * dt));
        Body.setVelocity(b, {
          x: b.velocity.x + ((rvx / rSpd) * dvPx) / 60,
          y: b.velocity.y + ((rvy / rSpd) * dvPx) / 60,
        });
      } else {
        // Oriented rectangles / wings / planks: separate broadside (normal) vs edge-on (tangential) drag!
        // Naturally produces thin-airfoil LIFT on tilted planks & parachute drag on flat horizontal sheets!
        const w = sb.w || Math.max(12, b.bounds.max.x - b.bounds.min.x);
        const h = sb.h || Math.max(12, b.bounds.max.y - b.bounds.min.y);
        const ux = Math.cos(b.angle);
        const uy = Math.sin(b.angle);
        const vx = -uy;
        const vy = ux;

        const vU = rvx * ux + rvy * uy; // wind along width -> hits height face h
        const vV = rvx * vx + rvy * vy; // wind along height -> hits width face w

        // Broad face gets stronger pressure drag (1.15x); slim edge cuts cleanly (0.45x when slender)
        const aspect = Math.max(w, h) / Math.max(4, Math.min(w, h));
        const slimFactorU = w >= h && aspect > 2.0 ? 0.55 : 1.0;
        const slimFactorV = h > w && aspect > 2.0 ? 0.55 : 1.0;

        const accU = (effCoeff * h * slimFactorU * Math.abs(vU) * vU) / mass;
        const accV = (effCoeff * w * slimFactorV * Math.abs(vV) * vV) / mass;

        const maxDvU = Math.min(480, Math.abs(vU) * 0.4);
        const maxDvV = Math.min(480, Math.abs(vV) * 0.4);
        const dvU = Math.max(-maxDvU, Math.min(maxDvU, accU * dt));
        const dvV = Math.max(-maxDvV, Math.min(maxDvV, accV * dt));

        Body.setVelocity(b, {
          x: b.velocity.x + (ux * dvU + vx * dvV) / 60,
          y: b.velocity.y + (uy * dvU + vy * dvV) / 60,
        });

        // Subtle aerodynamic rotational damping so spinning gliders/leaves settle smoothly into flight!
        if (dragActive && Math.abs(b.angularVelocity) > 0.001) {
          const rotDamp = Math.exp(-Math.min(2.5, (w + h) * 0.008 * dragMult) * dt);
          Body.setAngularVelocity(b, b.angularVelocity * rotDamp);
        }
      }
    }

    // 2. Couple wind & fan jets to SPH fluid droplets (water blows gracefully, heavy moltenMetal resists!)
    const waterPts = this.water?.particles;
    if (waterPts && waterPts.length > 0 && (hasAmbient || hasFans)) {
      for (let i = 0; i < waterPts.length; i++) {
        const p = waterPts[i];
        const wv = this.sampleWindAt(p.x, p.y, out);
        if (wv.x * wv.x + wv.y * wv.y < 9) continue;
        const k = p.type === 'moltenMetal' ? 0.28 : 1.75;
        const blend = Math.min(0.28, k * dt);
        p.vx += (wv.x - p.vx) * blend;
        p.vy += (wv.y - p.vy) * blend;
      }
    }

    // 3. Couple wind & fan jets to VFX smoke / fire / steam / spark particles!
    const vfxPts = this.vfx?.particles;
    if (vfxPts && vfxPts.length > 0 && (hasAmbient || hasFans)) {
      for (let i = 0; i < vfxPts.length; i++) {
        const p = vfxPts[i];
        if (p.shape === 'shard') continue;
        const wv = this.sampleWindAt(p.x, p.y, out);
        if (wv.x * wv.x + wv.y * wv.y < 9) continue;
        const k = p.shape === 'smoke' ? 2.4 : 1.6;
        const blend = Math.min(0.32, k * dt);
        p.vx += (wv.x - p.vx) * blend;
        p.vy += (wv.y - p.vy) * blend;
      }
    }
  }

  // Update visual wind streamlines in camera viewport (called from renderer each frame; zero GC!)
  updateStreamlines(dt, camera, viewW, viewH) {
    if (!this.showWindLines) return;
    const fx = this.vfx?.fxLevel || 'normal';
    const hasAmbient = this.speed >= 25;
    const fans = this._activeFans;
    if (!hasAmbient && fans.length === 0) {
      // Let remaining lines fade out
      for (let i = 0; i < STREAMLINE_POOL_SIZE; i++) {
        const s = this.streamlines[i];
        if (!s.active) continue;
        s.life -= dt;
        if (s.life <= 0) s.active = false;
      }
      return;
    }

    const z = Math.max(0.25, camera?.zoom || 1);
    const halfW = (viewW / z) * 0.58;
    const halfH = (viewH / z) * 0.58;
    const camX = camera?.x || 700;
    const camY = camera?.y || 410;
    const out = this._tmpWind;

    // Desired active density scales smoothly with VFX clarity setting
    const targetCount =
      fx === 'minimal'
        ? Math.min(18, (hasAmbient ? 10 : 0) + fans.length * 4)
        : fx === 'low'
        ? Math.min(36, (hasAmbient ? 20 : 0) + fans.length * 7)
        : Math.min(STREAMLINE_POOL_SIZE, (hasAmbient ? Math.round(14 + (this.speed / 1200) * 28) : 0) + fans.length * 10);

    let activeCount = 0;
    for (let i = 0; i < STREAMLINE_POOL_SIZE; i++) {
      const s = this.streamlines[i];
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        continue;
      }
      s.px = s.x;
      s.py = s.y;
      const wv = this.sampleWindAt(s.x, s.y, out);
      const spd = Math.hypot(wv.x, wv.y);
      if (spd < 18) {
        s.life -= dt * 3;
      } else {
        s.vx = s.vx * 0.65 + wv.x * 0.35;
        s.vy = s.vy * 0.65 + wv.y * 0.35;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      activeCount++;
    }

    // Spawn into inactive slots (zero allocations!)
    let needed = Math.min(8, targetCount - activeCount);
    for (let i = 0; i < STREAMLINE_POOL_SIZE && needed > 0; i++) {
      const s = this.streamlines[i];
      if (s.active) continue;

      const spawnInFan = fans.length > 0 && (!hasAmbient || Math.random() < 0.52);
      if (spawnInFan) {
        const f = fans[Math.floor(Math.random() * fans.length)];
        const spawnRear = f.openBack && Math.random() < 0.32;
        let along;
        let spread;
        if (spawnRear) {
          // Spawn in rear intake (blow mode) or rear exhaust (suck mode) so streamlines pass right through the fan!
          const backRange = f.range * 0.5;
          const distBack = f.suck
            ? 4 + Math.random() * (backRange * 0.7)
            : backRange * (0.28 + Math.random() * 0.68);
          along = -(f.halfLen + distBack);
          const frac = distBack / backRange;
          spread = (Math.random() - 0.5) * 1.85 * f.halfW * (0.94 + 0.24 * frac);
          s.suck = !f.suck;
        } else {
          const distFront = f.suck
            ? f.range * (0.25 + Math.random() * 0.72)
            : 4 + Math.random() * (f.range * 0.78);
          along = f.halfLen + distFront;
          const frac = distFront / f.range;
          spread = (Math.random() - 0.5) * 1.85 * f.halfW * (0.94 + 0.2 * frac);
          s.suck = f.suck;
        }
        s.x = f.cx + f.dx * along + f.nx * spread;
        s.y = f.cy + f.dy * along + f.ny * spread;
        s.px = s.x;
        s.py = s.y;
        const wv = this.sampleWindAt(s.x, s.y, out);
        s.vx = wv.x;
        s.vy = wv.y;
        s.maxLife = 0.24 + Math.random() * 0.28;
        s.life = s.maxLife;
        s.isFan = true;
        s.active = true;
        needed--;
      } else if (hasAmbient) {
        s.x = camX + (Math.random() - 0.5) * 2 * halfW;
        s.y = camY + (Math.random() - 0.5) * 2 * halfH;
        s.px = s.x;
        s.py = s.y;
        const wv = this.sampleWindAt(s.x, s.y, out);
        s.vx = wv.x;
        s.vy = wv.y;
        s.maxLife = 0.35 + Math.random() * 0.35;
        s.life = s.maxLife;
        s.isFan = false;
        s.suck = false;
        s.active = true;
        needed--;
      }
    }
  }

  draw(ctx) {
    if (!this.showWindLines) return;
    const fx = this.vfx?.fxLevel || 'normal';
    const alphaScale = fx === 'minimal' ? 0.38 : fx === 'low' ? 0.62 : 0.9;

    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < STREAMLINE_POOL_SIZE; i++) {
      const s = this.streamlines[i];
      if (!s.active) continue;
      const spd = Math.hypot(s.vx, s.vy);
      if (spd < 20) continue;
      const t = 1 - s.life / s.maxLife;
      const fade = Math.sin(t * Math.PI);
      const tailLen = Math.min(44, Math.max(10, spd * 0.055));
      const ux = s.vx / spd;
      const uy = s.vy / spd;
      const x0 = s.x - ux * tailLen;
      const y0 = s.y - uy * tailLen;

      const alpha = fade * (s.isFan ? 0.42 : 0.26) * alphaScale;
      if (alpha < 0.02) continue;

      ctx.strokeStyle = s.suck
        ? `rgba(192, 132, 252, ${alpha.toFixed(2)})`
        : s.isFan
        ? `rgba(125, 211, 252, ${alpha.toFixed(2)})`
        : `rgba(186, 230, 253, ${alpha.toFixed(2)})`;
      ctx.lineWidth = s.isFan ? 1.55 : 1.15;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
    }
    ctx.restore();
  }
}
