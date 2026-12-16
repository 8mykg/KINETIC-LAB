// Custom high-polish Canvas 2D renderer for Kinetic Lab 2D

const { Composite } = window.Matter;

export class SandboxRenderer {
  constructor(canvas, engine, sim, vfx) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.engine = engine;
    this.sim = sim;
    this.vfx = vfx;
    this.camera = {
      x: 0,
      y: 0,
      zoom: 1,
    };
    this.time = 0;
  }

  screenToWorld(sx, sy) {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    return {
      x: (sx - w / 2) / this.camera.zoom + this.camera.x,
      y: (sy - h / 2) / this.camera.zoom + this.camera.y,
    };
  }

  worldToScreen(wx, wy) {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    return {
      x: (wx - this.camera.x) * this.camera.zoom + w / 2,
      y: (wy - this.camera.y) * this.camera.zoom + h / 2,
    };
  }

  render(dt, uiState) {
    this.time += dt;
    const ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;

    if (this.canvas.width !== Math.floor(width * dpr) || this.canvas.height !== Math.floor(height * dpr)) {
      this.canvas.width = Math.floor(width * dpr);
      this.canvas.height = Math.floor(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background fill
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#0b101d');
    bgGrad.addColorStop(1, '#111827');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Camera transform + VFX screen shake
    const shake = this.vfx.getShakeOffset();
    ctx.save();
    ctx.translate(width / 2 + shake.x, height / 2 + shake.y);
    if (shake.angle) ctx.rotate(shake.angle);
    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    this._drawGrid(ctx, width, height);
    this.vfx.drawBackdrop(ctx);

    // Draw laser beams behind/through world cleanly
    this._drawLaserBeams(ctx);

    // Draw bodies
    const bodies = Composite.allBodies(this.engine.world);
    for (const body of bodies) {
      if (!body.sb) continue;
      this._drawBody(ctx, body, uiState);
    }

    // Draw constraints (springs, ropes, pins, joints)
    const constraints = Composite.allConstraints(this.engine.world);
    for (const c of constraints) {
      this._drawConstraint(ctx, c);
    }

    // Foreground VFX (particles, shockwaves)
    this.vfx.drawForeground(ctx);

    // Tool previews & grab lines
    if (uiState) {
      this._drawToolOverlay(ctx, uiState);
    }

    ctx.restore();

    // Full-screen explosion flash
    this.vfx.drawScreenFlash(ctx, width, height);

    ctx.restore();
  }

  _drawGrid(ctx, viewW, viewH) {
    const z = this.camera.zoom;
    const left = this.camera.x - viewW / (2 * z) - 100;
    const right = this.camera.x + viewW / (2 * z) + 100;
    const top = this.camera.y - viewH / (2 * z) - 100;
    const bottom = this.camera.y + viewH / (2 * z) + 100;

    const minor = 50;
    const major = 250;

    ctx.lineWidth = 1 / z;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.beginPath();
    for (let x = Math.floor(left / minor) * minor; x <= right; x += minor) {
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    for (let y = Math.floor(top / minor) * minor; y <= bottom; y += minor) {
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.13)';
    ctx.beginPath();
    for (let x = Math.floor(left / major) * major; x <= right; x += major) {
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    for (let y = Math.floor(top / major) * major; y <= bottom; y += major) {
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();
  }

  _drawLaserBeams(ctx) {
    for (const beam of this.sim.laserBeams) {
      ctx.save();
      // Outer neon glow
      ctx.strokeStyle = 'rgba(255, 46, 99, 0.28)';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();

      // Mid beam
      ctx.strokeStyle = '#ff2e63';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();

      // White hot core
      ctx.strokeStyle = '#fff1f5';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();

      // Impact flare
      if (beam.hit) {
        const pulse = 7 + Math.sin(this.time * 45) * 2.5;
        const grad = ctx.createRadialGradient(beam.x2, beam.y2, 1, beam.x2, beam.y2, pulse * 2.1);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.35, 'rgba(255, 59, 107, 0.9)');
        grad.addColorStop(1, 'rgba(255, 59, 107, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(beam.x2, beam.y2, pulse * 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawBody(ctx, body, uiState) {
    const sb = body.sb;
    const isHoveredErase = uiState?.tool === 'erase' && uiState.hoveredBody === body;

    ctx.save();

    if (sb.kind === 'boundary') {
      this._fillPolygon(ctx, body.vertices, '#0f172a', '#334155', 2);
      // Crisp neon-accent top line for the floor slab
      if (body.bounds.max.y - body.bounds.min.y < 300 && body.position.y > 500) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(body.bounds.min.x, body.bounds.min.y + 1);
        ctx.lineTo(body.bounds.max.x, body.bounds.min.y + 1);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (sb.kind === 'blackhole') {
      this._drawBlackHole(ctx, body);
      ctx.restore();
      return;
    }

    if (sb.kind === 'gear') {
      this._drawGear(ctx, body, isHoveredErase);
      ctx.restore();
      return;
    }

    ctx.translate(body.position.x, body.position.y);
    ctx.rotate(body.angle);

    switch (sb.kind) {
      case 'wood':
        this._drawWood(ctx, sb);
        break;
      case 'metal':
        this._drawMetal(ctx, sb);
        break;
      case 'glass':
        this._drawGlass(ctx, sb);
        break;
      case 'domino':
        this._drawDomino(ctx, sb);
        break;
      case 'ball':
      case 'metalBall':
        this._drawBall(ctx, sb);
        break;
      case 'tnt':
        this._drawTNT(ctx, sb);
        break;
      case 'bomb':
        this._drawTimedBomb(ctx, sb);
        break;
      case 'mine':
        this._drawMine(ctx, sb);
        break;
      case 'bouncer':
        this._drawBouncer(ctx, sb);
        break;
      case 'conveyor':
        this._drawConveyor(ctx, sb);
        break;
      case 'laser':
        this._drawLaserEmitter(ctx, sb);
        break;
      case 'spawner':
        this._drawSpawner(ctx, sb);
        break;
      case 'ragdollPart':
        this._drawRagdollPart(ctx, sb);
        break;
      case 'carBody':
        this._drawCarBody(ctx, sb);
        break;
      case 'wheel':
        this._drawWheel(ctx, sb);
        break;
      case 'wall':
        this._drawWall(ctx, sb);
        break;
      default:
        ctx.restore();
        this._fillPolygon(ctx, body.vertices, sb.color || '#64748b', '#e2e8f0', 1.5);
        return;
    }

    // Damage cracks overlay for wood/glass/domino
    if (sb.destructible && sb.maxHp < Infinity && sb.hp < sb.maxHp * 0.72 && sb.w && sb.h) {
      const dmgRatio = 1 - Math.max(0, sb.hp / sb.maxHp);
      ctx.strokeStyle = sb.kind === 'glass' ? 'rgba(255,255,255,0.85)' : 'rgba(20,12,6,0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-sb.w * 0.3, -sb.h * 0.25);
      ctx.lineTo(0, 0);
      ctx.lineTo(sb.w * 0.28, sb.h * 0.2);
      if (dmgRatio > 0.5) {
        ctx.moveTo(sb.w * 0.2, -sb.h * 0.3);
        ctx.lineTo(0, 0);
        ctx.lineTo(-sb.w * 0.25, sb.h * 0.32);
      }
      ctx.stroke();
    }

    if (isHoveredErase) {
      ctx.strokeStyle = '#ff3b5c';
      ctx.lineWidth = 3;
      if (sb.radius) {
        ctx.beginPath();
        ctx.arc(0, 0, sb.radius + 3, 0, Math.PI * 2);
        ctx.stroke();
      } else if (sb.w && sb.h) {
        ctx.strokeRect(-sb.w / 2 - 2, -sb.h / 2 - 2, sb.w + 4, sb.h + 4);
      }
    }

    ctx.restore();
  }

  _drawWood(ctx, sb) {
    const { w, h } = sb;
    const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    grad.addColorStop(0, '#d89a5b');
    grad.addColorStop(1, '#a96b34');
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 4);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#6c421d';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Crate cross slats
    ctx.strokeStyle = 'rgba(108, 66, 29, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-w / 2 + 5, -h / 2 + 5, Math.max(2, w - 10), Math.max(2, h - 10));
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 5, -h / 2 + 5);
    ctx.lineTo(w / 2 - 5, h / 2 - 5);
    ctx.stroke();
  }

  _drawMetal(ctx, sb) {
    const { w, h } = sb;
    const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    grad.addColorStop(0, '#94a3b8');
    grad.addColorStop(0.5, '#64748b');
    grad.addColorStop(1, '#475569');
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 3);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Corner rivets
    ctx.fillStyle = '#1e293b';
    const rx = Math.max(4, w / 2 - 7);
    const ry = Math.max(4, h / 2 - 7);
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(sx * rx, sy * ry, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _drawGlass(ctx, sb) {
    const { w, h } = sb;
    const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    grad.addColorStop(0, 'rgba(186, 230, 253, 0.58)');
    grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.28)');
    grad.addColorStop(1, 'rgba(125, 211, 252, 0.52)');
    ctx.fillStyle = grad;
    ctx.fillRect(-w / 2, -h / 2, w, h);

    // Glossy diagonal sheen
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-w * 0.35, -h * 0.2);
    ctx.lineTo(w * 0.35, -h * 0.42);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-w / 2, -h / 2, w, h);
  }

  _drawDomino(ctx, sb) {
    const { w, h } = sb;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 3);
    ctx.fillStyle = sb.color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Center divider & dots
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.moveTo(-w * 0.35, 0);
    ctx.lineTo(w * 0.35, 0);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(0, -h * 0.26, 2.2, 0, Math.PI * 2);
    ctx.arc(0, h * 0.26, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawBall(ctx, sb) {
    const r = sb.radius;
    const isMetal = sb.kind === 'metalBall';
    const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.32, r * 0.1, 0, 0, r);
    if (isMetal) {
      grad.addColorStop(0, '#cbd5e1');
      grad.addColorStop(0.55, '#475569');
      grad.addColorStop(1, '#1e293b');
    } else {
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.28, sb.color);
      grad.addColorStop(1, '#0f172a');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Rotation indicator stripe
    ctx.strokeStyle = isMetal ? 'rgba(226,232,240,0.35)' : 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(r * 0.78, 0);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  _drawTNT(ctx, sb) {
    const { w, h } = sb;
    const blink = sb._ignited && Math.floor(this.time * 26) % 2 === 0;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 4);
    ctx.fillStyle = blink ? '#ffffff' : '#dc2626';
    ctx.fill();
    ctx.strokeStyle = blink ? '#fef08a' : '#7f1d1d';
    ctx.lineWidth = 2;
    ctx.stroke();

    // White center band
    ctx.fillStyle = blink ? '#ef4444' : '#fef2f2';
    ctx.fillRect(-w / 2 + 2, -h * 0.24, w - 4, h * 0.48);

    // TNT Label
    ctx.fillStyle = blink ? '#ffffff' : '#991b1b';
    ctx.font = `900 ${Math.round(h * 0.34)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TNT', 0, 1);

    // Warning glow when ignited
    if (sb._ignited) {
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 18;
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4);
    }
  }

  _drawTimedBomb(ctx, sb) {
    const r = sb.radius;
    const urgent = sb.fuseTimer < 1.0;
    const blink = Math.floor(this.time * (urgent ? 18 : 6)) % 2 === 0;

    // Bomb sphere
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 2, 0, 0, r);
    grad.addColorStop(0, '#475569');
    grad.addColorStop(0.5, '#1e293b');
    grad.addColorStop(1, '#020617');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Outer hazard ring
    ctx.strokeStyle = blink ? '#fb923c' : '#ef4444';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    // Countdown text
    ctx.fillStyle = urgent ? '#fef08a' : '#fb923c';
    ctx.font = '800 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = Math.max(0, sb.fuseTimer).toFixed(1);
    ctx.fillText(label, 0, 1);
  }

  _drawMine(ctx, sb) {
    const { w, h } = sb;
    const armed = sb.armDelay <= 0;
    const pulse = armed && Math.sin(this.time * 10) > 0;

    ctx.fillStyle = '#334155';
    this._roundRect(ctx, -w / 2, -h / 2 + 3, w, h - 3, 4);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Pressure cap
    ctx.fillStyle = pulse ? '#ff2e55' : '#991b1b';
    if (pulse) {
      ctx.shadowColor = '#ef4444';
      ctx.shadowBlur = 12;
    }
    ctx.fillRect(-w * 0.32, -h / 2 - 2, w * 0.64, 6);
  }

  _drawBouncer(ctx, sb) {
    const { w, h, pulse } = sb;
    const glow = 8 + pulse * 20;
    ctx.shadowColor = '#10b981';
    ctx.shadowBlur = glow;

    this._roundRect(ctx, -w / 2, -h / 2, w, h, 7);
    ctx.fillStyle = pulse > 0.1 ? '#34d399' : '#059669';
    ctx.fill();
    ctx.strokeStyle = '#a7f3d0';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Top glowing bounce strip
    ctx.fillStyle = '#6ee7b7';
    ctx.fillRect(-w / 2 + 6, -h / 2 - 2 - pulse * 4, w - 12, 5);

    // Upward chevron icons
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ecfdf5';
    ctx.lineWidth = 2;
    const step = 28;
    for (let x = -w / 2 + 22; x <= w / 2 - 22; x += step) {
      ctx.beginPath();
      ctx.moveTo(x - 6, 3);
      ctx.lineTo(x, -3);
      ctx.lineTo(x + 6, 3);
      ctx.stroke();
    }
  }

  _drawConveyor(ctx, sb) {
    const { w, h, beltOffset, conveyorSpeed } = sb;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Clip animated chevrons inside belt
    ctx.save();
    this._roundRect(ctx, -w / 2 + 4, -h / 2 + 2, w - 8, h - 4, h / 2 - 2);
    ctx.clip();

    const dir = conveyorSpeed >= 0 ? 1 : -1;
    const spacing = 28;
    const offset = ((beltOffset % spacing) + spacing) % spacing;

    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 2.4;
    for (let x = -w / 2 - spacing + offset; x <= w / 2 + spacing; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x - 5 * dir, -5);
      ctx.lineTo(x + 3 * dir, 0);
      ctx.lineTo(x - 5 * dir, 5);
      ctx.stroke();
    }
    ctx.restore();

    // End rollers
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(-w / 2 + h / 2, 0, h * 0.24, 0, Math.PI * 2);
    ctx.arc(w / 2 - h / 2, 0, h * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawGear(ctx, body, isHoveredErase) {
    const sb = body.sb;
    const parts = body.parts.slice(1);
    const fill = sb.color || '#f59e0b';

    // Draw compound teeth & core in world coords
    ctx.fillStyle = fill;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.6;
    for (const part of parts) {
      ctx.beginPath();
      const verts = part.vertices;
      ctx.moveTo(verts[0].x, verts[0].y);
      for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Center hub details
    ctx.translate(body.position.x, body.position.y);
    ctx.rotate(body.angle);

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(0, 0, sb.coreRadius * 0.56, 0, Math.PI * 2);
    ctx.fill();

    // Spokes
    ctx.strokeStyle = fill;
    ctx.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * sb.coreRadius * 0.56, Math.sin(a) * sb.coreRadius * 0.56);
      ctx.stroke();
    }

    // Motor core LED
    ctx.fillStyle = sb.motorSpeed === 0 ? '#94a3b8' : sb.motorSpeed > 0 ? '#fef08a' : '#67e8f9';
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.fill();

    if (isHoveredErase) {
      ctx.strokeStyle = '#ff3b5c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, sb.radius + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  _drawLaserEmitter(ctx, sb) {
    const { w, h } = sb;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 6);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Nozzle
    ctx.fillStyle = '#334155';
    ctx.fillRect(w / 2 - 6, -7, 10, 14);

    // Glowing emitter lens
    ctx.shadowColor = '#ff2e63';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#ff2e63';
    ctx.beginPath();
    ctx.arc(w / 2 + 3, 0, 5, 0, Math.PI * 2);
    ctx.fill();

    // Status stripe
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fb7185';
    ctx.fillRect(-w / 2 + 8, -3, w * 0.45, 6);
  }

  _drawSpawner(ctx, sb) {
    const { w, h, pulse } = sb;
    ctx.shadowColor = '#818cf8';
    ctx.shadowBlur = 10 + pulse * 18;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 8);
    ctx.fillStyle = '#312e81';
    ctx.fill();
    ctx.strokeStyle = '#a5b4fc';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Direction nozzle arrow
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#e0e7ff';
    ctx.beginPath();
    ctx.moveTo(w / 2 - 4, 0);
    ctx.lineTo(w / 2 - 15, -8);
    ctx.lineTo(w / 2 - 15, 8);
    ctx.closePath();
    ctx.fill();

    // Inner symbol
    ctx.fillStyle = '#c7d2fe';
    ctx.font = '700 10px ui-sans-serif, system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tag = sb.spawnType === 'ball' ? '●' : sb.spawnType === 'tnt' ? 'TNT' : sb.spawnType === 'ragdoll' ? '☺' : '■';
    ctx.fillText(tag, -5, 1);
  }

  _drawBlackHole(ctx, body) {
    const { x, y } = body.position;
    const sb = body.sb;
    const r = sb.radius;

    // Pull radius subtle field ring
    ctx.save();
    ctx.setLineDash([6, 8]);
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, sb.pullRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Accretion glow
    const grad = ctx.createRadialGradient(x, y, r * 0.7, x, y, r * 2.8);
    grad.addColorStop(0, 'rgba(168, 85, 247, 0.9)');
    grad.addColorStop(0.45, 'rgba(59, 130, 246, 0.35)');
    grad.addColorStop(1, 'rgba(59, 130, 246, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Rotating swirl arcs
    ctx.translate(x, y);
    ctx.rotate(sb.spinPhase);
    ctx.strokeStyle = 'rgba(216, 180, 254, 0.75)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.35, i * (Math.PI * 2 / 3), i * (Math.PI * 2 / 3) + 1.1);
      ctx.stroke();
    }

    // Event horizon core
    ctx.fillStyle = '#030712';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  _drawRagdollPart(ctx, sb) {
    if (sb.partName === 'head') {
      const r = sb.radius;
      ctx.fillStyle = sb.color;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Cute eyes & smile
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(-4, -2, 1.9, 0, Math.PI * 2);
      ctx.arc(4, -2, 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 2, 4, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      return;
    }
    const { w, h } = sb;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, Math.min(w, h) * 0.42);
    ctx.fillStyle = sb.color;
    ctx.fill();
    ctx.strokeStyle = sb.accent;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  _drawCarBody(ctx, sb) {
    const { w, h } = sb;
    // Cabin roof
    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.moveTo(-w * 0.25, -h / 2);
    ctx.lineTo(-w * 0.12, -h / 2 - 14);
    ctx.lineTo(w * 0.2, -h / 2 - 14);
    ctx.lineTo(w * 0.34, -h / 2);
    ctx.closePath();
    ctx.fill();

    // Windshield
    ctx.fillStyle = '#bae6fd';
    ctx.beginPath();
    ctx.moveTo(0, -h / 2 - 11);
    ctx.lineTo(w * 0.17, -h / 2 - 11);
    ctx.lineTo(w * 0.28, -h / 2 - 1);
    ctx.lineTo(0, -h / 2 - 1);
    ctx.closePath();
    ctx.fill();

    // Chassis
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 8);
    ctx.fillStyle = sb.color;
    ctx.fill();
    ctx.strokeStyle = '#ffedd5';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Headlight
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(w / 2 - 5, -h / 2 + 4, 5, 7);
  }

  _drawWheel(ctx, sb) {
    const r = sb.radius;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Rim & spokes
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52);
      ctx.stroke();
    }
  }

  _drawWall(ctx, sb) {
    const { w, h } = sb;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.strokeRect(-w / 2, -h / 2, w, h);

    // Subtle industrial hatching
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 4, 0);
    ctx.lineTo(w / 2 - 4, 0);
    ctx.stroke();
  }

  _drawConstraint(ctx, c) {
    const kind = c.sb?.kind;
    if (!kind || kind === 'joint') return;

    const pA = this._constraintPoint(c.bodyA, c.pointA);
    const pB = this._constraintPoint(c.bodyB, c.pointB);
    if (!pA || !pB) return;

    ctx.save();
    if (kind === 'pin' || kind === 'motorPin') {
      ctx.fillStyle = kind === 'motorPin' ? '#fbbf24' : '#e2e8f0';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pA.x, pA.y, kind === 'motorPin' ? 5 : 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (kind === 'spring') {
      this._drawSpringCoil(ctx, pA, pB, '#38bdf8');
    } else if (kind === 'rope') {
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();

      // Anchor dots
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(pA.x, pA.y, 4, 0, Math.PI * 2);
      ctx.arc(pB.x, pB.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawSpringCoil(ctx, a, b, color) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 2) return;
    const ux = dx / dist;
    const uy = dy / dist;
    const px = -uy;
    const py = ux;

    const coils = Math.max(6, Math.min(18, Math.floor(dist / 12)));
    const amp = 7;

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    for (let i = 1; i < coils; i++) {
      const t = i / coils;
      const side = i % 2 === 0 ? amp : -amp;
      ctx.lineTo(a.x + dx * t + px * side, a.y + dy * t + py * side);
    }
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(a.x, a.y, 4, 0, Math.PI * 2);
    ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawToolOverlay(ctx, uiState) {
    // Active mouse grab tether
    if (uiState.grabConstraint) {
      const c = uiState.grabConstraint;
      const pA = c.pointA;
      const pB = this._constraintPoint(c.bodyB, c.pointB);
      if (pA && pB) {
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.arc(pB.x, pB.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Drag preview for line-based tools (wall, conveyor, bouncer, laser, spawner, spring, rope)
    if (uiState.dragPreview) {
      const { start, end, tool } = uiState.dragPreview;
      ctx.save();
      if (tool === 'spring') {
        ctx.globalAlpha = 0.75;
        this._drawSpringCoil(ctx, start, end, '#38bdf8');
      } else if (tool === 'rope') {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 5]);
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
      } else if (tool === 'wall' || tool === 'conveyor' || tool === 'bouncer') {
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const len = Math.max(40, Math.hypot(dx, dy));
        const angle = Math.atan2(dy, dx);
        const cx = (start.x + end.x) / 2;
        const cy = (start.y + end.y) / 2;
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.fillStyle =
          tool === 'conveyor'
            ? 'rgba(59, 130, 246, 0.35)'
            : tool === 'bouncer'
            ? 'rgba(16, 185, 129, 0.38)'
            : 'rgba(148, 163, 184, 0.35)';
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 4]);
        ctx.fillRect(-len / 2, -12, len, 24);
        ctx.strokeRect(-len / 2, -12, len, 24);
      } else if (tool === 'laser' || tool === 'spawner') {
        const angle = Math.atan2(end.y - start.y, end.x - start.x);
        ctx.strokeStyle = tool === 'laser' ? 'rgba(255, 46, 99, 0.7)' : 'rgba(129, 140, 248, 0.85)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(start.x + Math.cos(angle) * 260, start.y + Math.sin(angle) * 260);
        ctx.stroke();

        ctx.fillStyle = tool === 'laser' ? '#ff2e63' : '#818cf8';
        ctx.beginPath();
        ctx.arc(start.x, start.y, 10, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Explosion tool cursor reticle
    if (uiState.tool === 'boom' && uiState.mouseWorld) {
      const m = uiState.mouseWorld;
      ctx.save();
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.65)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(m.x, m.y, 58, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(m.x, m.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#fb923c';
      ctx.fill();
      ctx.restore();
    }
  }

  _constraintPoint(body, localPoint) {
    if (!body) return localPoint;
    const cos = Math.cos(body.angle);
    const sin = Math.sin(body.angle);
    const px = localPoint?.x || 0;
    const py = localPoint?.y || 0;
    return {
      x: body.position.x + px * cos - py * sin,
      y: body.position.y + px * sin + py * cos,
    };
  }

  _fillPolygon(ctx, verts, fill, stroke, lineWidth = 1.5) {
    ctx.beginPath();
    ctx.moveTo(verts[0].x, verts[0].y);
    for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  _roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
}
