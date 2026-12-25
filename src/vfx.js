// Visual Effects system: particles, shockwaves, scorch flashes, camera shake & hitstop

export class VFXSystem {
  constructor() {
    this.particles = [];
    this.shockwaves = [];
    this.localFlashes = [];
    this.scorches = [];
    this.arcs = [];
    this.shake = 0;
    this.shakeAngle = 0;
    this.hitstopTimer = 0;
    this.maxParticles = 720;
    this.fxLevel = 'normal'; // 'normal' | 'low' | 'minimal'
    this.viewportProvider = null;
  }

  setFxLevel(level) {
    this.fxLevel = level === 'low' || level === 'minimal' ? level : 'normal';
    this.maxParticles = this.fxLevel === 'minimal' ? 60 : this.fxLevel === 'low' ? 240 : 720;
    if (this.fxLevel === 'minimal') {
      this.particles.length = 0;
      this.localFlashes.length = 0;
      this.shake = 0;
      this.hitstopTimer = 0;
      if (this.arcs.length > 6) this.arcs.length = 6;
    } else if (this.fxLevel === 'low') {
      if (this.particles.length > this.maxParticles) {
        this.particles.splice(0, this.particles.length - this.maxParticles);
      }
      if (this.arcs.length > 12) this.arcs.length = 12;
    }
  }

  setViewportProvider(fn) {
    this.viewportProvider = fn;
  }

  // Returns [0..1] based on whether world (x, y) is inside/near the current camera viewport & zoom
  getViewportProximity(x, y) {
    if (!this.viewportProvider) return 1.0;
    const { camX, camY, zoom, viewW, viewH } = this.viewportProvider();
    const sx = (x - camX) * zoom + viewW * 0.5;
    const sy = (y - camY) * zoom + viewH * 0.5;

    const outX = Math.max(0, -sx, sx - viewW);
    const outY = Math.max(0, -sy, sy - viewH);
    const outDist = Math.hypot(outX, outY);

    // Smoothly fall off to 0 beyond 360 screen pixels outside viewport edge
    const outFactor = Math.max(0, 1 - outDist / 360);
    // Scale gently down when zoomed far out so wide views stay calm
    const zoomFactor = Math.min(1.0, Math.pow(Math.max(0.18, zoom), 0.72));
    return outFactor * outFactor * zoomFactor;
  }

  clear() {
    this.particles.length = 0;
    this.shockwaves.length = 0;
    this.localFlashes.length = 0;
    this.scorches.length = 0;
    this.arcs.length = 0;
    this.shake = 0;
    this.shakeAngle = 0;
    this.hitstopTimer = 0;
  }

  addShake(amount) {
    // Soft cap so chained explosions feel punchy without causing screen sickness
    this.shake = Math.min(15, this.shake + amount);
  }

  addHitstop(seconds = 0.018) {
    this.hitstopTimer = Math.max(this.hitstopTimer, seconds);
  }

  spawnExplosion(x, y, radius = 180, power = 1.0) {
    const prox = this.getViewportProximity(x, y);
    const fx = this.fxLevel;

    if (fx !== 'minimal') {
      if (prox > 0.05) {
        this.addShake(7.5 * power * prox * (fx === 'low' ? 0.45 : 1.0));
      }
      if (fx === 'normal' && prox > 0.65 && power >= 1.0) {
        this.addHitstop(0.018);
      }
      // Local world-space radial bloom flash at the blast origin (replaces full-screen flashing!)
      this.localFlashes.push({
        x,
        y,
        radius: radius * 0.42,
        maxRadius: radius * (fx === 'low' ? 1.15 : 1.38),
        life: 0.2,
        maxLife: 0.2,
        alpha: Math.min(0.85, 0.65 * power) * (fx === 'low' ? 0.45 : 1.0),
      });
    }

    // Dual shockwave rings (kept crisp even in minimal mode as physical blast-radius indicator!)
    this.shockwaves.push({
      x,
      y,
      radius: 10,
      maxRadius: radius * 1.12,
      color: '#ffae42',
      lineWidth: (fx === 'minimal' ? 2.5 : fx === 'low' ? 4.5 : 6.5) * power,
      alpha: fx === 'minimal' ? 0.65 : 0.9,
      speed: radius * 5.2,
    });
    if (fx !== 'minimal') {
      this.shockwaves.push({
        x,
        y,
        radius: 4,
        maxRadius: radius * 0.72,
        color: '#fff6d6',
        lineWidth: 3.5 * power,
        alpha: fx === 'low' ? 0.55 : 0.85,
        speed: radius * 6.5,
      });
    }

    if (fx === 'minimal') return prox;

    // Subtle ground/backdrop scorch mark
    this.scorches.push({
      x,
      y,
      radius: radius * 0.36,
      alpha: fx === 'low' ? 0.16 : 0.24,
    });
    if (this.scorches.length > 30) this.scorches.shift();

    const mult = fx === 'low' ? 0.35 : 0.85;

    // Fireball particles
    const fireCount = Math.max(3, Math.round(28 * power * mult));
    const firePalette = ['#fff5cc', '#ffd166', '#ff8c32', '#ff4d2e'];
    for (let i = 0; i < fireCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (60 + Math.random() * 280) * power;
      this._pushParticle({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 30,
        size: (7 + Math.random() * 14) * power,
        color: firePalette[Math.floor(Math.random() * firePalette.length)],
        life: 0.24 + Math.random() * 0.28,
        maxLife: 0.52,
        gravity: -120,
        drag: 0.92,
        shape: 'circle',
        glow: true,
      });
    }

    // Smoke plumes
    const smokeCount = Math.round(14 * power * mult);
    for (let i = 0; i < smokeCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (30 + Math.random() * 140) * power;
      this._pushParticle({
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.5) * 18,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 50,
        size: (12 + Math.random() * 18) * power,
        color: '#2b303d',
        life: 0.52 + Math.random() * 0.45,
        maxLife: 0.97,
        gravity: -70,
        drag: 0.94,
        shape: 'smoke',
        glow: false,
      });
    }

    // Fast hot sparks
    const sparkCount = Math.max(4, Math.round(28 * power * mult));
    for (let i = 0; i < sparkCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (180 + Math.random() * 480) * power;
      this._pushParticle({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2.0 + Math.random() * 2.0,
        color: Math.random() > 0.35 ? '#ffe082' : '#ff6b35',
        life: 0.22 + Math.random() * 0.38,
        maxLife: 0.6,
        gravity: 420,
        drag: 0.97,
        shape: 'spark',
        glow: true,
      });
    }

    return prox;
  }

  spawnImpactSparks(x, y, intensity = 0.5, color = '#ffd97d', count = 6) {
    if (this.fxLevel === 'minimal') return;
    const scale = this.fxLevel === 'low' ? 0.4 : 0.8;
    const n = Math.min(14, Math.max(1, Math.round(count * intensity * scale)));
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (60 + Math.random() * 220) * (0.5 + intensity);
      this._pushParticle({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 1.6 + Math.random() * 1.8,
        color,
        life: 0.14 + Math.random() * 0.18,
        maxLife: 0.32,
        gravity: 360,
        drag: 0.96,
        shape: 'spark',
        glow: true,
      });
    }
  }

  spawnShatter(x, y, width, height, material = 'glass', baseColor = '#93e5ff') {
    if (this.fxLevel === 'minimal') return;
    const baseCount = material === 'glass' ? 20 : 14;
    const count = Math.max(4, Math.round(baseCount * (this.fxLevel === 'low' ? 0.4 : 1.0)));
    for (let i = 0; i < count; i++) {
      const px = x + (Math.random() - 0.5) * width * 0.85;
      const py = y + (Math.random() - 0.5) * height * 0.85;
      const ang = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 240;
      this._pushParticle({
        x: px,
        y: py,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 60,
        size: material === 'glass' ? 4 + Math.random() * 7 : 5 + Math.random() * 8,
        color: baseColor,
        life: 0.55 + Math.random() * 0.55,
        maxLife: 1.1,
        gravity: 560,
        drag: 0.985,
        shape: 'shard',
        angle: Math.random() * Math.PI * 2,
        vAngle: (Math.random() - 0.5) * 18,
        glow: material === 'glass',
      });
    }
  }

  spawnRing(x, y, color = '#38bdf8', maxRadius = 48) {
    this.shockwaves.push({
      x,
      y,
      radius: 4,
      maxRadius,
      color,
      lineWidth: 3,
      alpha: 0.85,
      speed: maxRadius * 5,
    });
  }

  spawnLaserSparks(x, y, color = '#ff3b6b') {
    if (this.fxLevel === 'minimal') return;
    if (this.fxLevel === 'low' && Math.random() > 0.35) return;
    const n = this.fxLevel === 'low' ? 1 : 2;
    const sparkCol = color || '#ff3b6b';
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 170;
      this._pushParticle({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 1.6 + Math.random() * 1.6,
        color: Math.random() > 0.35 ? sparkCol : '#fff7ed',
        life: 0.12 + Math.random() * 0.14,
        maxLife: 0.26,
        gravity: 260,
        drag: 0.95,
        shape: 'spark',
        glow: true,
      });
    }
  }

  spawnThrusterExhaust(x, y, dirX, dirY, power = 1.0) {
    if (this.fxLevel === 'minimal') return;
    if (this.fxLevel === 'low' && Math.random() > 0.4) return;
    // Emit bright jet flame + trailing smoke opposite to thrust direction
    const exX = -dirX;
    const exY = -dirY;
    const spd = (240 + Math.random() * 220) * Math.min(1.8, 0.6 + power * 0.5);
    const spread = (Math.random() - 0.5) * 0.36;
    const cos = Math.cos(spread);
    const sin = Math.sin(spread);
    const vx = (exX * cos - exY * sin) * spd;
    const vy = (exX * sin + exY * cos) * spd;

    this._pushParticle({
      x: x + (Math.random() - 0.5) * 4,
      y: y + (Math.random() - 0.5) * 4,
      vx,
      vy,
      size: (5 + Math.random() * 6) * Math.min(1.5, 0.7 + power * 0.35),
      color: Math.random() > 0.38 ? '#fde047' : '#fb923c',
      life: 0.12 + Math.random() * 0.1,
      maxLife: 0.22,
      gravity: -40,
      drag: 0.9,
      shape: 'circle',
      glow: true,
    });

    if (Math.random() < 0.4) {
      this._pushParticle({
        x,
        y,
        vx: vx * 0.45,
        vy: vy * 0.45,
        size: 6 + Math.random() * 7,
        color: '#475569',
        life: 0.32 + Math.random() * 0.25,
        maxLife: 0.57,
        gravity: -45,
        drag: 0.93,
        shape: 'smoke',
        glow: false,
      });
    }
  }

  spawnFire(x, y, intensity = 1.0) {
    if (this.fxLevel === 'minimal') return;
    if (this.fxLevel === 'low' && Math.random() > 0.35) return;
    const colors = ['#fef08a', '#fb923c', '#f97316', '#ef4444'];
    this._pushParticle({
      x: x + (Math.random() - 0.5) * 14,
      y: y + (Math.random() - 0.5) * 10,
      vx: (Math.random() - 0.5) * 34,
      vy: -50 - Math.random() * 68 * intensity,
      size: (4.5 + Math.random() * 5.2) * Math.min(1.35, 0.65 + intensity * 0.35),
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 0.18 + Math.random() * 0.2,
      maxLife: 0.38,
      gravity: -120,
      drag: 0.93,
      shape: 'circle',
      glow: true,
    });
    if (this.fxLevel === 'normal' && Math.random() < 0.2) {
      this._pushParticle({
        x: x + (Math.random() - 0.5) * 12,
        y: y - 10,
        vx: (Math.random() - 0.5) * 24,
        vy: -45 - Math.random() * 40,
        size: 6 + Math.random() * 7,
        color: '#334155',
        life: 0.36 + Math.random() * 0.34,
        maxLife: 0.7,
        gravity: -65,
        drag: 0.94,
        shape: 'smoke',
        glow: false,
      });
    }
  }

  spawnSteam(x, y, intensity = 0.8) {
    if (this.fxLevel === 'minimal') return;
    if (this.fxLevel === 'low' && Math.random() > 0.35) return;
    const n = this.fxLevel === 'low' ? 1 : intensity > 1.2 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      this._pushParticle({
        x: x + (Math.random() - 0.5) * 12,
        y: y + (Math.random() - 0.5) * 8,
        vx: (Math.random() - 0.5) * 38,
        vy: -55 - Math.random() * 60,
        size: (6.5 + Math.random() * 8.5) * Math.min(1.25, 0.65 + intensity * 0.3),
        color: Math.random() > 0.35 ? '#e2e8f0' : '#cbd5e1',
        life: 0.32 + Math.random() * 0.3,
        maxLife: 0.62,
        gravity: -75,
        drag: 0.94,
        shape: 'smoke',
        glow: false,
      });
    }
  }

  spawnAcidBubbles(x, y, intensity = 1.0) {
    if (this.fxLevel === 'minimal') return;
    if (this.fxLevel === 'low' && Math.random() > 0.4) return;
    const n = this.fxLevel === 'low' ? 1 : intensity > 1.25 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      this._pushParticle({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 10,
        vx: (Math.random() - 0.5) * 44,
        vy: -42 - Math.random() * 68,
        size: (3.2 + Math.random() * 5.0) * Math.min(1.3, 0.7 + intensity * 0.3),
        color: Math.random() > 0.38 ? '#a3e635' : '#d9f99d',
        life: 0.24 + Math.random() * 0.28,
        maxLife: 0.52,
        gravity: -65,
        drag: 0.94,
        shape: Math.random() > 0.45 ? 'circle' : 'smoke',
        glow: true,
      });
    }
  }

  spawnOilSmoke(x, y, intensity = 1.0) {
    if (this.fxLevel === 'minimal') return;
    if (this.fxLevel === 'low' && Math.random() > 0.35) return;
    this._pushParticle({
      x: x + (Math.random() - 0.5) * 12,
      y: y - 4,
      vx: (Math.random() - 0.5) * 32,
      vy: -55 - Math.random() * 55,
      size: (7 + Math.random() * 8) * Math.min(1.3, 0.7 + intensity * 0.3),
      color: Math.random() > 0.4 ? '#1e293b' : '#334155',
      life: 0.38 + Math.random() * 0.36,
      maxLife: 0.74,
      gravity: -72,
      drag: 0.94,
      shape: 'smoke',
      glow: false,
    });
  }

  spawnThermalJet(x, y, dirX, dirY, mode = 'burner', power = 1.0) {
    if (this.fxLevel === 'minimal') return;
    if (this.fxLevel === 'low' && Math.random() > 0.35) return;
    const isCooler = mode === 'cooler';
    const spd = (220 + Math.random() * 190) * Math.min(1.6, 0.65 + power * 0.4);
    const spread = (Math.random() - 0.5) * (isCooler ? 0.42 : 0.34);
    const cos = Math.cos(spread);
    const sin = Math.sin(spread);
    const vx = (dirX * cos - dirY * sin) * spd;
    const vy = (dirX * sin + dirY * cos) * spd;

    this._pushParticle({
      x: x + (Math.random() - 0.5) * 5,
      y: y + (Math.random() - 0.5) * 5,
      vx,
      vy,
      size: (4.2 + Math.random() * 5.2) * Math.min(1.35, 0.65 + power * 0.32),
      color: isCooler
        ? Math.random() > 0.45
          ? '#67e8f9'
          : '#e0f2fe'
        : Math.random() > 0.72
        ? '#60a5fa'
        : Math.random() > 0.35
        ? '#fb923c'
        : '#fde047',
      life: 0.2 + Math.random() * 0.14,
      maxLife: 0.34,
      gravity: isCooler ? 15 : -65,
      drag: 0.93,
      shape: 'circle',
      glow: true,
    });
  }

  spawnVortexParticle(cx, cy, radius) {
    if (this.fxLevel === 'minimal') return;
    if (this.fxLevel === 'low' && Math.random() > 0.35) return;
    const ang = Math.random() * Math.PI * 2;
    const dist = radius * (0.45 + Math.random() * 0.55);
    const x = cx + Math.cos(ang) * dist;
    const y = cy + Math.sin(ang) * dist;
    // Tangential + inward velocity
    const inward = 180;
    const tang = 120;
    this._pushParticle({
      x,
      y,
      vx: -Math.cos(ang) * inward - Math.sin(ang) * tang,
      vy: -Math.sin(ang) * inward + Math.cos(ang) * tang,
      size: 2 + Math.random() * 2.5,
      color: Math.random() > 0.5 ? '#c084fc' : '#60a5fa',
      life: 0.35 + Math.random() * 0.25,
      maxLife: 0.6,
      gravity: 0,
      drag: 0.98,
      shape: 'circle',
      glow: true,
    });
  }

  _pushParticle(p) {
    if (this.particles.length >= this.maxParticles) {
      this.particles.shift();
    }
    p.maxLife = p.life;
    this.particles.push(p);
  }

  spawnElectricArc(x1, y1, x2, y2, color = '#7dd3fc', life = 0.09) {
    const cap = this.fxLevel === 'minimal' ? 6 : this.fxLevel === 'low' ? 12 : 24;
    if (this.arcs.length >= cap) this.arcs.shift();
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 2) return;
    const segs = Math.max(3, Math.min(7, Math.round(dist / 16)));
    const nx = -dy / dist;
    const ny = dx / dist;
    const jitter = Math.min(11, Math.max(2.5, dist * 0.14));
    const pts = [{ x: x1, y: y1 }];
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      const off = (Math.random() - 0.5) * 2 * jitter;
      pts.push({
        x: x1 + dx * t + nx * off,
        y: y1 + dy * t + ny * off,
      });
    }
    pts.push({ x: x2, y: y2 });
    this.arcs.push({ pts, color, life, maxLife: life });
  }

  spawnElectricSpark(x, y, intensity = 0.8) {
    if (this.fxLevel === 'minimal') {
      if (Math.random() < 0.35) {
        const a2 = Math.random() * Math.PI * 2;
        const len = 8 + Math.random() * 10;
        this.spawnElectricArc(x, y, x + Math.cos(a2) * len, y + Math.sin(a2) * len, '#7dd3fc', 0.06);
      }
      return;
    }
    if (this.fxLevel === 'low' && Math.random() > 0.45) return;
    const count =
      this.fxLevel === 'low'
        ? Math.max(1, Math.min(3, Math.round(1 + intensity * 1.5)))
        : Math.max(2, Math.min(5, Math.round(2 + intensity * 2.5)));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 65 + Math.random() * (120 + intensity * 100);
      this._pushParticle({
        x: x + (Math.random() - 0.5) * 5,
        y: y + (Math.random() - 0.5) * 5,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 30,
        size: 1.3 + Math.random() * 1.1,
        color: Math.random() < 0.45 ? '#ffffff' : Math.random() < 0.7 ? '#38bdf8' : '#fde047',
        life: 0.08 + Math.random() * 0.11,
        maxLife: 0.19,
        gravity: 340,
        drag: 0.9,
        shape: 'spark',
        glow: true,
      });
    }
    // Crisp jagged arc burst (shorter & cleaner so objects stay legible!)
    const a2 = Math.random() * Math.PI * 2;
    const len = (this.fxLevel === 'low' ? 9 : 11) + Math.random() * 14 * Math.max(0.45, intensity);
    this.spawnElectricArc(x, y, x + Math.cos(a2) * len, y + Math.sin(a2) * len, '#bae6fd', 0.07);
  }

  update(dt) {
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
    }

    // Decay shake cleanly
    this.shake *= Math.pow(0.0008, dt);
    if (this.shake < 0.12) this.shake = 0;
    this.shakeAngle = this.shake > 0 ? (Math.random() - 0.5) * this.shake * 0.0007 : 0;

    // Update local radial explosion flashes
    for (let i = this.localFlashes.length - 1; i >= 0; i--) {
      const f = this.localFlashes[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.localFlashes.splice(i, 1);
        continue;
      }
      const progress = 1 - f.life / f.maxLife;
      f.radius = f.maxRadius * (0.38 + progress * 0.62);
    }

    // Update shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.radius += s.speed * dt;
      const progress = s.radius / s.maxRadius;
      s.alpha = Math.max(0, 1 - progress);
      if (progress >= 1) {
        this.shockwaves.splice(i, 1);
      }
    }

    // Slowly fade old scorches
    for (let i = this.scorches.length - 1; i >= 0; i--) {
      this.scorches[i].alpha -= dt * 0.004;
      if (this.scorches[i].alpha <= 0.01) {
        this.scorches.splice(i, 1);
      }
    }

    // Update jagged electric arcs
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      this.arcs[i].life -= dt;
      if (this.arcs[i].life <= 0) {
        this.arcs.splice(i, 1);
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const dragFactor = Math.pow(p.drag, dt * 60);
      p.vx *= dragFactor;
      p.vy *= dragFactor;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.angle !== undefined) {
        p.angle += p.vAngle * dt;
      }
      if (p.shape === 'smoke') {
        p.size += dt * 16;
      }
    }
  }

  getShakeOffset() {
    if (this.shake <= 0) return { x: 0, y: 0, angle: 0 };
    return {
      x: (Math.random() - 0.5) * 2 * this.shake,
      y: (Math.random() - 0.5) * 2 * this.shake,
      angle: this.shakeAngle,
    };
  }

  drawBackdrop(ctx) {
    for (const sc of this.scorches) {
      const grad = ctx.createRadialGradient(sc.x, sc.y, 2, sc.x, sc.y, sc.radius);
      grad.addColorStop(0, `rgba(10, 10, 14, ${sc.alpha})`);
      grad.addColorStop(0.6, `rgba(18, 16, 22, ${sc.alpha * 0.45})`);
      grad.addColorStop(1, 'rgba(10, 10, 14, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, sc.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawForeground(ctx) {
    // Local radial explosion blooms (illuminates only the blast site, zero full-screen flashing)
    for (const f of this.localFlashes) {
      const ratio = Math.max(0, f.life / f.maxLife);
      const a = f.alpha * ratio * ratio;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const grad = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, f.radius);
      grad.addColorStop(0, `rgba(255, 250, 224, ${a})`);
      grad.addColorStop(0.32, `rgba(255, 176, 66, ${a * 0.68})`);
      grad.addColorStop(0.68, `rgba(255, 88, 38, ${a * 0.22})`);
      grad.addColorStop(1, 'rgba(255, 88, 38, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Shockwaves
    for (const s of this.shockwaves) {
      ctx.save();
      ctx.globalAlpha = s.alpha;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = Math.max(1, s.lineWidth * s.alpha);
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const alphaMult = this.fxLevel === 'minimal' ? 0.45 : this.fxLevel === 'low' ? 0.68 : 0.9;

    // Particles
    for (const p of this.particles) {
      const ratio = Math.max(0, p.life / p.maxLife);
      ctx.save();

      if (p.shape === 'smoke') {
        ctx.globalAlpha = ratio * 0.34 * alphaMult;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'spark') {
        ctx.globalAlpha = Math.min(1, ratio * 1.25) * alphaMult;
        if (p.glow && this.fxLevel === 'normal') {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 6;
        }
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.022, p.y - p.vy * 0.022);
        ctx.stroke();
      } else if (p.shape === 'shard') {
        ctx.globalAlpha = Math.min(1, ratio * 1.3);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle || 0);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(-p.size, -p.size * 0.45);
        ctx.lineTo(p.size, -p.size * 0.15);
        ctx.lineTo(p.size * 0.25, p.size * 0.75);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.globalAlpha = ratio * 0.85 * alphaMult;
        if (p.glow && this.fxLevel === 'normal') {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 8;
        }
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + ratio * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Electric arcs (glowing jagged cyan/white lightning bolts)
    for (const arc of this.arcs) {
      const ratio = Math.max(0, arc.life / arc.maxLife);
      const pts = arc.pts;
      if (!pts || pts.length < 2) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, ratio * 1.2) * (this.fxLevel === 'minimal' ? 0.6 : this.fxLevel === 'low' ? 0.75 : 0.92);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (this.fxLevel === 'normal') {
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 7;
      }
      ctx.strokeStyle = arc.color || '#7dd3fc';
      ctx.lineWidth = (this.fxLevel === 'minimal' ? 1.4 : 2.1) * ratio + 0.6;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j].x, pts[j].y);
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    }
  }

  drawScreenFlash() {
    // Intentionally disabled: explosions use local world-space radial blooms instead of full-screen flashing.
  }
}
