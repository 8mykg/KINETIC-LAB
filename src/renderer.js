// Custom high-polish Canvas 2D renderer for Kinetic Lab 2D
// Uses Matter.js Constraint.pointAWorld / pointBWorld for zero-drift attachment rendering

import {
  computeGearGeometry,
  computeBeltLoopPoints,
  computePistonBaseLength,
  LASER_COLOR_PRESETS,
  METER_MODES,
  FIXED_HZ,
} from './entities.js';

const { Composite, Constraint } = window.Matter;

export const BODY_COLOR_PALETTE = [
  { hex: '#38bdf8', name: 'シアン' },
  { hex: '#3b82f6', name: 'ブルー' },
  { hex: '#8b5cf6', name: 'バイオレット' },
  { hex: '#ec4899', name: 'ピンク' },
  { hex: '#f43f5e', name: 'レッド' },
  { hex: '#f97316', name: 'オレンジ' },
  { hex: '#eab308', name: 'ゴールド' },
  { hex: '#22c55e', name: 'エメラルド' },
  { hex: '#14b8a6', name: 'ティール' },
  { hex: '#c88a4b', name: 'ウッド' },
  { hex: '#f8fafc', name: 'ホワイト' },
  { hex: '#334155', name: 'チャコール' },
];

export const DEFAULT_WORLD_THEME = Object.freeze({
  preset: 'dark_lab',
  groundStyle: 'auto', // 'auto' | 'slate' | 'grass' | 'steel' | 'concrete' | 'lunar'
  showGrid: true,
  customBg: '',
  customGround: '',
});

export const WORLD_THEMES = {
  dark_lab: {
    id: 'dark_lab',
    name: 'ダークラボ',
    sub: '標準',
    sky: ['#0a0f1c', '#101827'],
    gridMinor: 'rgba(148, 163, 184, 0.055)',
    gridMajor: 'rgba(148, 163, 184, 0.135)',
    snapMinor: 'rgba(56, 189, 248, 0.095)',
    snapMajor: 'rgba(56, 189, 248, 0.19)',
    groundStyle: 'slate',
    ground: ['#0f172a', '#070b14'],
    edge: 'rgba(56, 189, 248, 0.54)',
    tick: 'rgba(148, 163, 184, 0.22)',
    swatch: ['#0a0f1c', '#38bdf8'],
  },
  blueprint: {
    id: 'blueprint',
    name: '設計図 CAD',
    sub: '青写真',
    sky: ['#091e3a', '#0f3057'],
    gridMinor: 'rgba(125, 211, 252, 0.115)',
    gridMajor: 'rgba(186, 230, 253, 0.26)',
    snapMinor: 'rgba(255, 255, 255, 0.16)',
    snapMajor: 'rgba(255, 255, 255, 0.34)',
    groundStyle: 'steel',
    ground: ['#0b2545', '#061529'],
    edge: 'rgba(186, 230, 253, 0.82)',
    tick: 'rgba(186, 230, 253, 0.42)',
    swatch: ['#0f3057', '#bae6fd'],
  },
  space: {
    id: 'space',
    name: 'ディープ宇宙',
    sub: '星空',
    sky: ['#02040d', '#090e22'],
    gridMinor: 'rgba(148, 163, 184, 0.038)',
    gridMajor: 'rgba(148, 163, 184, 0.095)',
    snapMinor: 'rgba(129, 140, 248, 0.11)',
    snapMajor: 'rgba(165, 180, 252, 0.24)',
    groundStyle: 'lunar',
    ground: ['#1e293b', '#0b1120'],
    edge: 'rgba(148, 163, 184, 0.58)',
    tick: 'rgba(148, 163, 184, 0.25)',
    swatch: ['#040714', '#818cf8'],
  },
  daylight: {
    id: 'daylight',
    name: '青空＆草原',
    sub: '屋外',
    sky: ['#38bdf8', '#bae6fd', '#e0f2fe'],
    gridMinor: 'rgba(15, 23, 42, 0.065)',
    gridMajor: 'rgba(15, 23, 42, 0.145)',
    snapMinor: 'rgba(2, 132, 199, 0.16)',
    snapMajor: 'rgba(2, 132, 199, 0.34)',
    groundStyle: 'grass',
    ground: ['#7c4a26', '#46250f'],
    edge: '#16a34a',
    tick: 'rgba(255, 255, 255, 0.34)',
    swatch: ['#7dd3fc', '#22c55e'],
  },
  sunset: {
    id: 'sunset',
    name: '夕暮れ',
    sub: '茜空',
    sky: ['#1e1b4b', '#7c2d12', '#fb923c'],
    gridMinor: 'rgba(255, 237, 213, 0.065)',
    gridMajor: 'rgba(255, 237, 213, 0.145)',
    snapMinor: 'rgba(253, 186, 116, 0.14)',
    snapMajor: 'rgba(253, 186, 116, 0.28)',
    groundStyle: 'slate',
    ground: ['#1c1917', '#0c0a09'],
    edge: 'rgba(251, 146, 60, 0.78)',
    tick: 'rgba(253, 186, 116, 0.3)',
    swatch: ['#7c2d12', '#fb923c'],
  },
  studio_light: {
    id: 'studio_light',
    name: 'ライトラボ',
    sub: '白背景',
    sky: ['#f8fafc', '#e2e8f0'],
    gridMinor: 'rgba(51, 65, 85, 0.085)',
    gridMajor: 'rgba(51, 65, 85, 0.19)',
    snapMinor: 'rgba(2, 132, 199, 0.16)',
    snapMajor: 'rgba(2, 132, 199, 0.34)',
    groundStyle: 'concrete',
    ground: ['#cbd5e1', '#94a3b8'],
    edge: '#334155',
    tick: 'rgba(51, 65, 85, 0.38)',
    swatch: ['#f1f5f9', '#64748b'],
  },
};

export const WORLD_THEME_LIST = Object.values(WORLD_THEMES);

export function normalizeWorldTheme(raw = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const preset = WORLD_THEMES[src.preset] ? src.preset : DEFAULT_WORLD_THEME.preset;
  const validGround = ['auto', 'slate', 'grass', 'steel', 'concrete', 'lunar'];
  const groundStyle = validGround.includes(src.groundStyle) ? src.groundStyle : 'auto';
  const hexRe = /^#[0-9a-fA-F]{6}$/;
  return {
    preset,
    groundStyle,
    showGrid: src.showGrid !== false,
    customBg: typeof src.customBg === 'string' && hexRe.test(src.customBg) ? src.customBg : '',
    customGround: typeof src.customGround === 'string' && hexRe.test(src.customGround) ? src.customGround : '',
  };
}

const HEX_RGB_CACHE = new Map();
function hexToRgb(hex) {
  if (!hex || typeof hex !== 'string') return [100, 116, 139];
  const cached = HEX_RGB_CACHE.get(hex);
  if (cached) return cached;
  let h = hex.trim();
  if (h.startsWith('#')) h = h.slice(1);
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (h.length !== 6) return [100, 116, 139];
  const rgb = [
    parseInt(h.slice(0, 2), 16) || 0,
    parseInt(h.slice(2, 4), 16) || 0,
    parseInt(h.slice(4, 6), 16) || 0,
  ];
  if (HEX_RGB_CACHE.size < 256) HEX_RGB_CACHE.set(hex, rgb);
  return rgb;
}

function shadeHex(hex, factor = 1, alpha = 1) {
  const [r0, g0, b0] = hexToRgb(hex);
  let r, g, b;
  if (factor >= 1) {
    const t = Math.min(1, factor - 1);
    r = Math.round(r0 + (255 - r0) * t);
    g = Math.round(g0 + (255 - g0) * t);
    b = Math.round(b0 + (255 - b0) * t);
  } else {
    const f = Math.max(0, factor);
    r = Math.round(r0 * f);
    g = Math.round(g0 * f);
    b = Math.round(b0 * f);
  }
  return alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${alpha})` : `rgb(${r}, ${g}, ${b})`;
}

// Pre-computed deterministic starfield for Space theme (zero per-frame allocations!)
const SPACE_STARS = Array.from({ length: 120 }, (_, i) => {
  const s1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  const s2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
  const s3 = Math.sin(i * 419.2 + 71.9) * 43758.5453;
  return {
    u: s1 - Math.floor(s1),
    v: s2 - Math.floor(s2),
    layer: i % 3 === 0 ? 0.34 : i % 3 === 1 ? 0.18 : 0.08,
    r: i % 11 === 0 ? 2.0 : i % 4 === 0 ? 1.35 : 0.9,
    alpha: 0.35 + (s3 - Math.floor(s3)) * 0.6,
    tint: i % 9 === 0 ? '#bae6fd' : i % 13 === 0 ? '#fde68a' : '#f8fafc',
  };
});

const THERMO_STOPS = [
  [-120, 30, 27, 90],
  [-20, 2, 132, 199],
  [20, 15, 118, 110],
  [120, 234, 179, 8],
  [320, 249, 115, 22],
  [650, 239, 68, 68],
  [980, 253, 224, 71],
  [1300, 255, 255, 255],
];

function tempToThermoColor(temp, alpha = 1) {
  const t = Number.isFinite(temp) ? temp : 20;
  let r = 15;
  let g = 118;
  let b = 110;
  if (t <= THERMO_STOPS[0][0]) {
    [, r, g, b] = THERMO_STOPS[0];
  } else if (t >= THERMO_STOPS[THERMO_STOPS.length - 1][0]) {
    [, r, g, b] = THERMO_STOPS[THERMO_STOPS.length - 1];
  } else {
    for (let i = 0; i < THERMO_STOPS.length - 1; i++) {
      const s0 = THERMO_STOPS[i];
      const s1 = THERMO_STOPS[i + 1];
      if (t >= s0[0] && t <= s1[0]) {
        const f = (t - s0[0]) / (s1[0] - s0[0]);
        r = Math.round(s0[1] + (s1[1] - s0[1]) * f);
        g = Math.round(s0[2] + (s1[2] - s0[2]) * f);
        b = Math.round(s0[3] + (s1[3] - s0[3]) * f);
        break;
      }
    }
  }
  return alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${alpha})` : `rgb(${r}, ${g}, ${b})`;
}

const VOLT_STOPS = [
  [0, 51, 65, 85],
  [6, 14, 165, 233],
  [12, 56, 189, 248],
  [24, 250, 204, 21],
  [48, 249, 115, 22],
  [72, 240, 171, 252],
];

function voltageToColor(volt, alpha = 1) {
  const v = Math.max(0, Number.isFinite(volt) ? volt : 0);
  let r = 51;
  let g = 65;
  let b = 85;
  if (v >= VOLT_STOPS[VOLT_STOPS.length - 1][0]) {
    [, r, g, b] = VOLT_STOPS[VOLT_STOPS.length - 1];
  } else {
    for (let i = 0; i < VOLT_STOPS.length - 1; i++) {
      const s0 = VOLT_STOPS[i];
      const s1 = VOLT_STOPS[i + 1];
      if (v >= s0[0] && v <= s1[0]) {
        const f = (v - s0[0]) / Math.max(1e-5, s1[0] - s0[0]);
        r = Math.round(s0[1] + (s1[1] - s0[1]) * f);
        g = Math.round(s0[2] + (s1[2] - s0[2]) * f);
        b = Math.round(s0[3] + (s1[3] - s0[3]) * f);
        break;
      }
    }
  }
  return alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${alpha})` : `rgb(${r}, ${g}, ${b})`;
}

const WIND_STOPS = [
  [0, 56, 189, 248],
  [280, 34, 211, 238],
  [550, 52, 211, 153],
  [850, 250, 204, 21],
  [1200, 249, 115, 22],
  [1800, 236, 72, 153],
];

function windSpeedToColor(spd, alpha = 1) {
  const s = Math.max(0, Number.isFinite(spd) ? spd : 0);
  let r = 56;
  let g = 189;
  let b = 248;
  if (s >= WIND_STOPS[WIND_STOPS.length - 1][0]) {
    [, r, g, b] = WIND_STOPS[WIND_STOPS.length - 1];
  } else {
    for (let i = 0; i < WIND_STOPS.length - 1; i++) {
      const s0 = WIND_STOPS[i];
      const s1 = WIND_STOPS[i + 1];
      if (s >= s0[0] && s <= s1[0]) {
        const f = (s - s0[0]) / Math.max(1e-5, s1[0] - s0[0]);
        r = Math.round(s0[1] + (s1[1] - s0[1]) * f);
        g = Math.round(s0[2] + (s1[2] - s0[2]) * f);
        b = Math.round(s0[3] + (s1[3] - s0[3]) * f);
        break;
      }
    }
  }
  return alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${alpha})` : `rgb(${r}, ${g}, ${b})`;
}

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

  // Exact world position of a Matter.js constraint endpoint
  constraintPointWorld(c, end = 'A') {
    return end === 'A' ? Constraint.pointAWorld(c) : Constraint.pointBWorld(c);
  }

  render(dt, uiState) {
    this.time += dt;
    const ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;

    if (
      this.canvas.width !== Math.floor(width * dpr) ||
      this.canvas.height !== Math.floor(height * dpr)
    ) {
      this.canvas.width = Math.floor(width * dpr);
      this.canvas.height = Math.floor(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Background fill (honors customizable World Theme; switches to deep dark lab in Thermo / Voltage mode)
    const isThermo = Boolean(uiState?.vizThermal ?? uiState?.thermography);
    const isWindViz = Boolean(uiState?.vizWind);
    const isVoltViz = Boolean(uiState?.vizVoltage);
    const themeCfg = normalizeWorldTheme(uiState?.worldTheme);
    const theme = WORLD_THEMES[themeCfg.preset] || WORLD_THEMES.dark_lab;

    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    if (isThermo || isVoltViz) {
      bgGrad.addColorStop(0, '#050714');
      bgGrad.addColorStop(1, '#0b1024');
    } else if (themeCfg.customBg) {
      bgGrad.addColorStop(0, shadeHex(themeCfg.customBg, 0.88));
      bgGrad.addColorStop(1, shadeHex(themeCfg.customBg, 1.12));
    } else {
      const stops = theme.sky;
      if (stops.length === 3) {
        bgGrad.addColorStop(0, stops[0]);
        bgGrad.addColorStop(0.58, stops[1]);
        bgGrad.addColorStop(1, stops[2]);
      } else {
        bgGrad.addColorStop(0, stops[0]);
        bgGrad.addColorStop(1, stops[1]);
      }
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    if (!isThermo && !isVoltViz && !themeCfg.customBg) {
      this._drawThemeSkyDecor(ctx, width, height, themeCfg.preset);
    }

    // Camera transform + VFX screen shake
    const shake = this.vfx.getShakeOffset();
    ctx.save();
    ctx.translate(width / 2 + shake.x, height / 2 + shake.y);
    if (shake.angle) ctx.rotate(shake.angle);
    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    if (themeCfg.showGrid || uiState?.snapEnabled) {
      this._drawGrid(ctx, width, height, uiState?.snapEnabled, uiState?.gridStep, isThermo || isVoltViz ? WORLD_THEMES.dark_lab : theme);
    }
    this._drawWorldBoundaries(ctx, width, height, themeCfg, isThermo || isVoltViz);
    this.vfx.drawBackdrop(ctx);

    // Wind vector field background layer (samples exact WindSystem field including all active fans!)
    if (isWindViz && this.sim.wind) {
      this._drawWindFieldOverlay(ctx, width, height, Boolean(uiState?.paused));
    }

    // Laser beams
    this._drawLaserBeams(ctx);

    // Rigid bodies
    const bodies = Composite.allBodies(this.engine.world);
    // Rigid bodies sorted deterministically by zIndex (boundaries always stay behind all objects!)
    const sortedBodies = bodies.slice().sort((a, b) => {
      const za = a.sb?.isBoundary ? -1e9 : (a.sb?.zIndex || 0);
      const zb = b.sb?.isBoundary ? -1e9 : (b.sb?.zIndex || 0);
      if (za !== zb) return za - zb;
      return (a.sb?.id || 0) - (b.sb?.id || 0);
    });
    for (const body of sortedBodies) {
      if (!body.sb) continue;
      this._drawBody(ctx, body, uiState);
    }

    // 2D Water fluid layer (viewport-culled translucent overlay)
    if (this.sim.water) {
      const z = this.camera.zoom;
      const viewBounds = {
        left: this.camera.x - width / (2 * z),
        right: this.camera.x + width / (2 * z),
        top: this.camera.y - height / (2 * z),
        bottom: this.camera.y + height / (2 * z),
      };
      this.sim.water.draw(ctx, viewBounds, isThermo, isVoltViz, uiState?.selectedFluids || null);
    }

    // Wind & Fan airflow streamlines (zero-GC fixed pool)
    if (this.sim.wind) {
      this.sim.wind.updateStreamlines(dt, this.camera, width, height);
      this.sim.wind.draw(ctx);
    }

    // Constraints (springs, ropes, pins, bolts, axles, piston rods)
    const constraints = Composite.allConstraints(this.engine.world);
    for (const c of constraints) {
      this._drawConstraint(ctx, c, uiState);
    }

    // Electrical conductive wires & live high-voltage plasma arc discharges!
    if (this.sim.electric) {
      this._drawElectricWires(ctx, this.sim.electric, uiState);
      this._drawElectricArcs(ctx, this.sim.electric);
    }

    // Individual pair no-collide links: completely INVISIBLE during normal play,
    // softly shown only while the No-Collide tool is active or when a linked body is selected!
    this._drawNoCollideLinks(ctx, bodies, uiState);

    // Foreground VFX
    this.vfx.drawForeground(ctx);

    // Voltage potential heatmap & live V badges (world-space)
    if (isVoltViz && this.sim.electric) {
      this._drawVoltageOverlay(ctx, sortedBodies, this.sim.electric, uiState);
    }

    // Thermography floating temperature badges (world-space)
    if (isThermo) {
      this._drawThermographyLabels(ctx, bodies, uiState);
    }

    // Camera Follow subtle target corner reticle
    if (uiState?.followBody && !uiState.followBody.sb?._removed) {
      this._drawFollowReticle(ctx, uiState.followBody);
    }

    // Interactive tool previews, snap reticle, selection frame
    if (uiState) {
      this._drawToolOverlay(ctx, uiState);
    }

    ctx.restore();

    // Multi-visualization screen-space scale legends (stack neatly & shift left whenever #inspector is open!)
    if (isThermo || isWindViz || isVoltViz) {
      const inspOpen = Boolean(
        uiState?.selectedBodies?.size > 0 || uiState?.selectedConstraint || uiState?.selectedWire
      );
      this._drawVizLegends(ctx, width, inspOpen, isThermo, isWindViz, isVoltViz);
    }

    // Explosion screen flash
    this.vfx.drawScreenFlash(ctx, width, height);

    ctx.restore();
  }

  _drawThemeSkyDecor(ctx, viewW, viewH, preset) {
    if (preset === 'space') {
      ctx.save();
      // Subtle distant nebula glow
      const neb = ctx.createRadialGradient(viewW * 0.72, viewH * 0.28, 20, viewW * 0.72, viewH * 0.28, viewW * 0.42);
      neb.addColorStop(0, 'rgba(99, 102, 241, 0.14)');
      neb.addColorStop(0.55, 'rgba(56, 189, 248, 0.05)');
      neb.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = neb;
      ctx.fillRect(0, 0, viewW, viewH);

      // Multi-layer camera-parallax starfield!
      const camX = this.camera.x;
      const camY = this.camera.y;
      for (let i = 0; i < SPACE_STARS.length; i++) {
        const s = SPACE_STARS[i];
        const sx = (((s.u * viewW - camX * s.layer * 0.25) % viewW) + viewW) % viewW;
        const sy = (((s.v * viewH - camY * s.layer * 0.25) % viewH) + viewH) % viewH;
        const twinkle = 0.78 + 0.22 * Math.sin(this.time * (1.5 + s.layer * 5) + i);
        ctx.globalAlpha = s.alpha * twinkle;
        ctx.fillStyle = s.tint;
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (preset === 'daylight') {
      ctx.save();
      // Soft drifting clouds with gentle parallax
      const drift = this.time * 5 - this.camera.x * 0.08;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
      for (let i = 0; i < 6; i++) {
        const span = viewW + 320;
        const cx = ((((i * 290 + drift) % span) + span) % span) - 160;
        const cy = 95 + (i % 3) * 68;
        const r = 26 + (i % 2) * 10;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.arc(cx + r * 0.9, cy - r * 0.22, r * 0.82, 0, Math.PI * 2);
        ctx.arc(cx + r * 1.7, cy + r * 0.06, r * 0.7, 0, Math.PI * 2);
        ctx.arc(cx - r * 0.8, cy + r * 0.14, r * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (preset === 'sunset') {
      ctx.save();
      const sunX = viewW * 0.52 - (this.camera.x - 700) * 0.03;
      const sunY = viewH * 0.66;
      const glow = ctx.createRadialGradient(sunX, sunY, 18, sunX, sunY, 240);
      glow.addColorStop(0, 'rgba(254, 240, 138, 0.72)');
      glow.addColorStop(0.28, 'rgba(251, 146, 60, 0.34)');
      glow.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 240, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawGrid(ctx, viewW, viewH, snapEnabled, gridStep = 25, theme = WORLD_THEMES.dark_lab) {
    const z = this.camera.zoom;
    const left = this.camera.x - viewW / (2 * z) - 100;
    const right = this.camera.x + viewW / (2 * z) + 100;
    const top = this.camera.y - viewH / (2 * z) - 100;
    const bottom = this.camera.y + viewH / (2 * z) + 100;

    // Anchor grid Y-origin strictly to floorY so the bottom grid row sits 0px flush on the ground;
    // when floor is disabled (open space), extend grid seamlessly across the full viewport!
    const wb = this.sim.worldBounds;
    const floorY = wb?.floorY ?? 792;
    const gridBottom = wb?.floor === false ? bottom : Math.min(bottom, floorY);
    const gridTop = wb?.ceiling ? Math.max(top, wb.ceilingY) : top;
    const gridLeft = wb?.leftWall ? Math.max(left, wb.leftX) : left;
    const gridRight = wb?.rightWall ? Math.min(right, wb.rightX) : right;
    if (gridBottom < gridTop || gridRight < gridLeft) return;

    const step = Math.max(5, Math.min(100, Number(gridStep) || 25));
    const minor = snapEnabled ? step : 50;
    const major = snapEnabled ? (step <= 15 ? step * 5 : step * 4) : 200;

    // Avoid overdrawing sub-pixel lines when zoomed far out on a fine 5px/10px grid
    const showMinor = minor * z >= 4.5;
    if (showMinor) {
      ctx.lineWidth = 1 / z;
      ctx.strokeStyle = snapEnabled ? theme.snapMinor : theme.gridMinor;
      ctx.beginPath();
      for (let x = Math.ceil(gridLeft / minor) * minor; x <= gridRight; x += minor) {
        ctx.moveTo(x, gridTop);
        ctx.lineTo(x, gridBottom);
      }
      const kMinMinor = Math.floor((floorY - gridBottom) / minor);
      const kMaxMinor = Math.ceil((floorY - gridTop) / minor);
      for (let k = kMinMinor; k <= kMaxMinor; k++) {
        const y = floorY - k * minor;
        if (y < gridTop || y > gridBottom) continue;
        ctx.moveTo(gridLeft, y);
        ctx.lineTo(gridRight, y);
      }
      ctx.stroke();
    }

    ctx.lineWidth = 1 / z;
    ctx.strokeStyle = snapEnabled ? theme.snapMajor : theme.gridMajor;
    ctx.beginPath();
    for (let x = Math.ceil(gridLeft / major) * major; x <= gridRight; x += major) {
      ctx.moveTo(x, gridTop);
      ctx.lineTo(x, gridBottom);
    }
    const kMinMajor = Math.floor((floorY - gridBottom) / major);
    const kMaxMajor = Math.ceil((floorY - gridTop) / major);
    for (let k = kMinMajor; k <= kMaxMajor; k++) {
      const y = floorY - k * major;
      if (y < gridTop || y > gridBottom) continue;
      ctx.moveTo(gridLeft, y);
      ctx.lineTo(gridRight, y);
    }
    ctx.stroke();
  }

  _drawLaserBeams(ctx) {
    const beams = this.sim.laserBeams;
    if (!beams || beams.length === 0) return;
    const preset = this.worldTheme?.preset || 'dark_lab';
    const isLightTheme = preset === 'light_lab' || preset === 'daylight';

    ctx.save();
    ctx.lineCap = 'round';
    if (!isLightTheme) {
      ctx.globalCompositeOperation = 'lighter';
    }

    for (let i = 0; i < beams.length; i++) {
      const beam = beams[i];
      const col = beam.color || '#ff2e63';
      const intensity = Math.max(0.12, Math.min(1.15, beam.intensity ?? 1.0));
      const pwr = Math.max(0.35, Math.min(2.2, beam.power ?? 1.0));
      const widthScale = Math.max(0.6, Math.min(1.6, 0.72 + pwr * 0.28)) * (0.65 + intensity * 0.35);
      const isWhiteBeam = col.toLowerCase() === '#f8fafc' || col.toLowerCase() === '#ffffff';
      const glowCol = isWhiteBeam ? '#bae6fd' : col;

      // On bright backgrounds, draw a subtle contrasting shadow under white beams so they pop clearly
      if (isLightTheme && isWhiteBeam) {
        ctx.strokeStyle = `rgba(15, 23, 42, ${(0.24 * intensity).toFixed(3)})`;
        ctx.lineWidth = 7.5 * widthScale;
        ctx.beginPath();
        ctx.moveTo(beam.x1, beam.y1);
        ctx.lineTo(beam.x2, beam.y2);
        ctx.stroke();
      }

      // Soft wide outer bloom
      ctx.strokeStyle = shadeHex(glowCol, 1.0, Math.min(0.42, (isLightTheme ? 0.22 : 0.28) * intensity));
      ctx.lineWidth = 11.5 * widthScale;
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();

      // Vibrant saturated beam body
      ctx.strokeStyle = shadeHex(col, 1.06, Math.min(0.96, 0.42 + intensity * 0.56));
      ctx.lineWidth = 4.2 * widthScale;
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();

      // Crisp luminous inner filament
      ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.95, 0.38 + intensity * 0.58).toFixed(3)})`;
      ctx.lineWidth = 1.5 * widthScale;
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();

      if (beam.hit) {
        if (beam.hitType === 'reflect' || beam.hitType === 'refract') {
          // Crisp optical bounce/refraction glint
          const r = (5.5 + intensity * 4.5) * Math.min(1.3, widthScale);
          const grad = ctx.createRadialGradient(beam.x2, beam.y2, 0.5, beam.x2, beam.y2, r);
          grad.addColorStop(0, `rgba(255, 255, 255, ${(0.75 * intensity).toFixed(3)})`);
          grad.addColorStop(0.45, shadeHex(glowCol, 1.15, 0.55 * intensity));
          grad.addColorStop(1, shadeHex(glowCol, 1.0, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(beam.x2, beam.y2, r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Opaque target impact flare
          const pulse = (6.2 + Math.sin(this.time * 45 + i) * 2.1) * Math.min(1.4, widthScale);
          const grad = ctx.createRadialGradient(beam.x2, beam.y2, 1, beam.x2, beam.y2, pulse * 2.1);
          grad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, 0.55 + intensity * 0.45).toFixed(3)})`);
          grad.addColorStop(0.38, shadeHex(col, 1.1, Math.min(0.92, 0.4 + intensity * 0.55)));
          grad.addColorStop(1, shadeHex(col, 1.0, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(beam.x2, beam.y2, pulse * 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  _drawWorldBoundaries(ctx, viewW, viewH, themeCfg = DEFAULT_WORLD_THEME, darkOverride = false) {
    const wb = this.sim.worldBounds;
    if (!wb) return;
    const z = this.camera.zoom;
    const left = this.camera.x - viewW / (2 * z) - 120;
    const right = this.camera.x + viewW / (2 * z) + 120;
    const top = this.camera.y - viewH / (2 * z) - 120;
    const bottom = this.camera.y + viewH / (2 * z) + 200;
    const tickStep = 200;
    const edgeW = Math.max(1.5, 2 / z);

    const theme = darkOverride ? WORLD_THEMES.dark_lab : (WORLD_THEMES[themeCfg.preset] || WORLD_THEMES.dark_lab);
    const gStyle = darkOverride ? 'slate' : (themeCfg.groundStyle === 'auto' ? theme.groundStyle : themeCfg.groundStyle);
    const customG = !darkOverride && themeCfg.customGround ? themeCfg.customGround : '';
    const gTopCol = customG ? customG : gStyle === 'grass' ? '#7c4a26' : gStyle === 'steel' ? '#1e293b' : gStyle === 'concrete' ? '#cbd5e1' : gStyle === 'lunar' ? '#273244' : theme.ground[0];
    const gBotCol = customG ? shadeHex(customG, 0.55) : gStyle === 'grass' ? '#46250f' : gStyle === 'steel' ? '#0f172a' : gStyle === 'concrete' ? '#94a3b8' : gStyle === 'lunar' ? '#0f172a' : theme.ground[1];
    const edgeCol = customG ? shadeHex(customG, 1.35) : gStyle === 'grass' ? '#16a34a' : gStyle === 'steel' ? '#fbbf24' : gStyle === 'concrete' ? '#334155' : theme.edge;
    const tickCol = theme.tick;

    ctx.save();

    if (wb.floor && bottom >= wb.floorY) {
      const fLeft = wb.leftWall ? Math.max(left, wb.leftX) : Math.max(-100000, left);
      const fRight = wb.rightWall ? Math.min(right, wb.rightX) : Math.min(100000, right);
      if (fRight > fLeft) {
        const slabH = Math.max(200, bottom - wb.floorY);
        const grad = ctx.createLinearGradient(0, wb.floorY, 0, wb.floorY + 260);
        grad.addColorStop(0, gTopCol);
        grad.addColorStop(1, gBotCol);
        ctx.fillStyle = grad;
        ctx.fillRect(left, wb.floorY, right - left, slabH);

        // Surface texture accents by groundStyle!
        if (gStyle === 'grass' && !customG) {
          // Lush layered turf strip along the ground surface
          ctx.fillStyle = '#22c55e';
          ctx.fillRect(fLeft, wb.floorY, fRight - fLeft, 9);
          ctx.fillStyle = '#16a34a';
          ctx.fillRect(fLeft, wb.floorY + 9, fRight - fLeft, 5);
          // Subtle soil strata pebbles
          ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
          for (let x = Math.ceil(fLeft / 90) * 90; x <= fRight; x += 90) {
            ctx.beginPath();
            ctx.arc(x + 18, wb.floorY + 34, 4, 0, Math.PI * 2);
            ctx.arc(x + 58, wb.floorY + 58, 3, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (gStyle === 'steel') {
          // Industrial steel floor plate seams & rivets
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
          ctx.lineWidth = 1.2 / z;
          ctx.beginPath();
          for (let x = Math.ceil(fLeft / 100) * 100; x <= fRight; x += 100) {
            ctx.moveTo(x, wb.floorY);
            ctx.lineTo(x, wb.floorY + Math.min(slabH, 160));
          }
          ctx.stroke();
          ctx.fillStyle = 'rgba(203, 213, 225, 0.35)';
          for (let x = Math.ceil(fLeft / 100) * 100; x <= fRight; x += 100) {
            ctx.beginPath();
            ctx.arc(x + 12, wb.floorY + 12, 2.2, 0, Math.PI * 2);
            ctx.arc(x + 88, wb.floorY + 12, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (gStyle === 'concrete') {
          ctx.strokeStyle = 'rgba(51, 65, 85, 0.18)';
          ctx.lineWidth = 1.2 / z;
          ctx.beginPath();
          for (let x = Math.ceil(fLeft / 160) * 160; x <= fRight; x += 160) {
            ctx.moveTo(x, wb.floorY);
            ctx.lineTo(x, wb.floorY + Math.min(slabH, 180));
          }
          ctx.stroke();
        } else if (gStyle === 'lunar') {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
          for (let x = Math.ceil(fLeft / 180) * 180; x <= fRight; x += 180) {
            ctx.beginPath();
            ctx.ellipse(x + 42, wb.floorY + 28, 22, 7, 0, 0, Math.PI * 2);
            ctx.ellipse(x + 128, wb.floorY + 56, 14, 5, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.strokeStyle = tickCol;
        ctx.lineWidth = 1 / z;
        ctx.beginPath();
        for (let x = Math.ceil(fLeft / tickStep) * tickStep; x <= fRight; x += tickStep) {
          ctx.moveTo(x, wb.floorY);
          ctx.lineTo(x, wb.floorY + 8);
        }
        ctx.stroke();

        ctx.strokeStyle = edgeCol;
        ctx.lineWidth = edgeW;
        ctx.beginPath();
        ctx.moveTo(fLeft, wb.floorY + 0.5);
        ctx.lineTo(fRight, wb.floorY + 0.5);
        ctx.stroke();
      }
    }

    if (wb.ceiling && top <= wb.ceilingY) {
      const cLeft = wb.leftWall ? Math.max(left, wb.leftX) : Math.max(-100000, left);
      const cRight = wb.rightWall ? Math.min(right, wb.rightX) : Math.min(100000, right);
      if (cRight > cLeft) {
        const grad = ctx.createLinearGradient(0, wb.ceilingY, 0, wb.ceilingY - 260);
        grad.addColorStop(0, gTopCol);
        grad.addColorStop(1, gBotCol);
        ctx.fillStyle = grad;
        ctx.fillRect(left, top, right - left, Math.max(200, wb.ceilingY - top));

        ctx.strokeStyle = tickCol;
        ctx.lineWidth = 1 / z;
        ctx.beginPath();
        for (let x = Math.ceil(cLeft / tickStep) * tickStep; x <= cRight; x += tickStep) {
          ctx.moveTo(x, wb.ceilingY);
          ctx.lineTo(x, wb.ceilingY - 8);
        }
        ctx.stroke();

        ctx.strokeStyle = edgeCol;
        ctx.lineWidth = edgeW;
        ctx.beginPath();
        ctx.moveTo(cLeft, wb.ceilingY - 0.5);
        ctx.lineTo(cRight, wb.ceilingY - 0.5);
        ctx.stroke();
      }
    }

    const wallTop = wb.ceiling ? Math.max(top, wb.ceilingY) : top;
    const wallBot = wb.floor ? Math.min(bottom, wb.floorY) : bottom;

    if (wb.leftWall && left <= wb.leftX) {
      const grad = ctx.createLinearGradient(wb.leftX, 0, wb.leftX - 240, 0);
      grad.addColorStop(0, gTopCol);
      grad.addColorStop(1, gBotCol);
      ctx.fillStyle = grad;
      ctx.fillRect(left, top, Math.max(200, wb.leftX - left), bottom - top);

      if (wallBot > wallTop) {
        ctx.strokeStyle = tickCol;
        ctx.lineWidth = 1 / z;
        ctx.beginPath();
        for (let y = wb.floorY - Math.ceil((wb.floorY - wallTop) / tickStep) * tickStep; y <= wallBot; y += tickStep) {
          if (y < wallTop) continue;
          ctx.moveTo(wb.leftX, y);
          ctx.lineTo(wb.leftX - 8, y);
        }
        ctx.stroke();

        ctx.strokeStyle = edgeCol;
        ctx.lineWidth = edgeW;
        ctx.beginPath();
        ctx.moveTo(wb.leftX - 0.5, wallTop);
        ctx.lineTo(wb.leftX - 0.5, wallBot);
        ctx.stroke();
      }
    }

    if (wb.rightWall && right >= wb.rightX) {
      const grad = ctx.createLinearGradient(wb.rightX, 0, wb.rightX + 240, 0);
      grad.addColorStop(0, gTopCol);
      grad.addColorStop(1, gBotCol);
      ctx.fillStyle = grad;
      ctx.fillRect(wb.rightX, top, Math.max(200, right - wb.rightX), bottom - top);

      if (wallBot > wallTop) {
        ctx.strokeStyle = tickCol;
        ctx.lineWidth = 1 / z;
        ctx.beginPath();
        for (let y = wb.floorY - Math.ceil((wb.floorY - wallTop) / tickStep) * tickStep; y <= wallBot; y += tickStep) {
          if (y < wallTop) continue;
          ctx.moveTo(wb.rightX, y);
          ctx.lineTo(wb.rightX + 8, y);
        }
        ctx.stroke();

        ctx.strokeStyle = edgeCol;
        ctx.lineWidth = edgeW;
        ctx.beginPath();
        ctx.moveTo(wb.rightX + 0.5, wallTop);
        ctx.lineTo(wb.rightX + 0.5, wallBot);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  _drawWindFieldOverlay(ctx, viewW, viewH, paused = false) {
    const wind = this.sim.wind;
    if (!wind) return;
    if (paused) wind.refreshActiveFans(this.sim);

    const z = this.camera.zoom;
    const wb = this.sim.worldBounds;
    const left = this.camera.x - viewW / (2 * z) - 40;
    const right = this.camera.x + viewW / (2 * z) + 40;
    const top = this.camera.y - viewH / (2 * z) - 40;
    const bottom = this.camera.y + viewH / (2 * z) + 40;
    const minX = wb?.leftWall ? Math.max(left, wb.leftX + 12) : left;
    const maxX = wb?.rightWall ? Math.min(right, wb.rightX - 12) : right;
    const minY = wb?.ceiling ? Math.max(top, wb.ceilingY + 12) : top;
    const maxY = wb?.floor ? Math.min(bottom, wb.floorY - 12) : bottom;
    if (maxX <= minX || maxY <= minY) return;

    const step = Math.max(46, Math.min(130, Math.round(68 / Math.sqrt(Math.max(0.25, z)) / 10) * 10));
    const startX = Math.floor(minX / step) * step + step * 0.5;
    const startY = Math.floor(minY / step) * step + step * 0.5;
    const sample = { x: 0, y: 0 };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let y = startY; y <= maxY; y += step) {
      for (let x = startX; x <= maxX; x += step) {
        wind.sampleWindAt(x, y, sample);
        const spd = Math.hypot(sample.x, sample.y);
        if (spd < 8) {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
          ctx.beginPath();
          ctx.arc(x, y, 1.8 / Math.max(0.45, z), 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        const nx = sample.x / spd;
        const ny = sample.y / spd;
        const len = Math.min(step * 0.74, 10 + Math.pow(spd / 42, 0.72) * 7.5);
        const x1 = x - nx * len * 0.42;
        const y1 = y - ny * len * 0.42;
        const x2 = x + nx * len * 0.58;
        const y2 = y + ny * len * 0.58;
        const alpha = Math.min(0.92, 0.34 + (spd / 700) * 0.55);
        const col = windSpeedToColor(spd, alpha);

        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        ctx.lineWidth = Math.max(1.2, Math.min(2.8, 1.3 + spd / 650)) / Math.sqrt(Math.max(0.5, z));
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        const headLen = Math.min(9.5, Math.max(4.5, len * 0.32));
        const headW = headLen * 0.54;
        const bx = x2 - nx * headLen;
        const by = y2 - ny * headLen;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(bx - ny * headW, by + nx * headW);
        ctx.lineTo(bx + ny * headW, by - nx * headW);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _drawVoltageOverlay(ctx, bodies, electric, uiState) {
    const z = this.camera.zoom;
    const fontSize = Math.max(9.5, Math.min(12.5, 11 / Math.sqrt(z)));
    const elecKinds = new Set([
      'battery',
      'switch',
      'relay',
      'electromagnet',
      'piston',
      'pistonHead',
      'lamp',
      'meter',
      'fan',
      'photoSensor',
    ]);

    ctx.save();
    for (let i = 0; i < bodies.length; i++) {
      const body = bodies[i];
      const sb = body.sb;
      if (!sb || sb._removed || sb.isBoundary || sb.kind === 'ropeLink' || sb.kind === 'beltLink') continue;
      const bodyV =
        sb.kind === 'battery' && sb.powerMode === 'generator'
          ? Math.max(sb.generatedVoltage || 0, sb.voltage || 0)
          : sb.voltage || 0;
      const axleV = sb.axleVoltage || 0;
      const peakV = Math.max(bodyV, axleV);
      const isElec = elecKinds.has(sb.kind) || Boolean(sb.conductive) || Boolean(sb.electricControlled);
      if (!isElec && peakV < 0.5) continue;

      const fillCol = voltageToColor(peakV, peakV >= 2.5 ? 0.56 : 0.24);
      const strokeCol = voltageToColor(peakV, peakV >= 2.5 ? 0.96 : 0.45);
      const parts = body.parts.length > 1 ? body.parts.slice(1) : [body];

      ctx.save();
      if (peakV >= 12) {
        ctx.shadowColor = voltageToColor(peakV, 0.85);
        ctx.shadowBlur = Math.min(20, 6 + peakV * 0.22);
      }
      ctx.fillStyle = fillCol;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = (peakV >= 2.5 ? 2.0 : 1.1) / Math.max(0.5, z);
      for (let p = 0; p < parts.length; p++) {
        const verts = parts[p].vertices;
        ctx.beginPath();
        ctx.moveTo(verts[0].x, verts[0].y);
        for (let vi = 1; vi < verts.length; vi++) ctx.lineTo(verts[vi].x, verts[vi].y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.font = `700 ${fontSize.toFixed(1)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < bodies.length; i++) {
      const body = bodies[i];
      const sb = body.sb;
      if (!sb || sb._removed || sb.isBoundary || sb.kind === 'ropeLink' || sb.kind === 'beltLink') continue;
      const bodyV =
        sb.kind === 'battery' && sb.powerMode === 'generator'
          ? Math.max(sb.generatedVoltage || 0, sb.voltage || 0)
          : sb.voltage || 0;
      const axleV = sb.axleVoltage || 0;
      const peakV = Math.max(bodyV, axleV);
      const isElecPart = elecKinds.has(sb.kind);
      const isSelected = Boolean(uiState?.selectedBodies?.has(body));
      if (!isElecPart && !isSelected && peakV < 1.5) continue;

      const label =
        axleV >= 2.5 && axleV > bodyV + 1
          ? `軸 ${axleV.toFixed(1)}V`
          : `${peakV.toFixed(1)}V`;
      const tw = ctx.measureText(label).width + 10;
      const th = fontSize + 6;
      const thermoActive = Boolean(uiState?.vizThermal ?? uiState?.thermography);
      const topY = body.bounds.min.y - th * 0.65 - (thermoActive ? th + 7 : 4) / z;
      const cx = body.position.x;

      ctx.fillStyle = 'rgba(5, 8, 22, 0.84)';
      this._roundRect(ctx, cx - tw / 2, topY - th / 2, tw, th, 4);
      ctx.fill();
      ctx.strokeStyle = voltageToColor(peakV, 0.92);
      ctx.lineWidth = 1.2 / z;
      ctx.stroke();

      ctx.fillStyle = peakV >= 48 ? '#fdf4ff' : peakV >= 2.5 ? voltageToColor(peakV, 1) : '#94a3b8';
      ctx.fillText(label, cx, topY + 0.5);
    }

    const wires = electric?.wires || [];
    for (let i = 0; i < wires.length; i++) {
      const w = wires[i];
      if (!w.active || (w.voltage || 0) < 2.5) continue;
      const ep = electric.getWireWorldEndpoints(w);
      if (!ep) continue;
      const dist = Math.hypot(ep.b.x - ep.a.x, ep.b.y - ep.a.y);
      if (dist < 46) continue;
      const sag = Math.min(46, dist * 0.14);
      const mx = (ep.a.x + ep.b.x) * 0.5;
      const my = (ep.a.y + ep.b.y) * 0.5 + sag * 0.5;
      const label = `${Math.round(w.voltage)}V`;
      const tw = ctx.measureText(label).width + 8;
      const th = fontSize + 4;
      ctx.fillStyle = 'rgba(5, 8, 22, 0.82)';
      this._roundRect(ctx, mx - tw / 2, my - th / 2, tw, th, 4);
      ctx.fill();
      ctx.strokeStyle = voltageToColor(w.voltage, 0.88);
      ctx.lineWidth = 1 / z;
      ctx.stroke();
      ctx.fillStyle = voltageToColor(w.voltage, 1);
      ctx.fillText(label, mx, my + 0.5);
    }

    ctx.restore();
  }

  _drawFollowReticle(ctx, body) {
    const z = Math.max(0.3, this.camera.zoom);
    const bnd = body.bounds;
    const pad = 8 / z;
    const len = 10 / z;
    const pulse = 0.55 + 0.4 * Math.sin(this.time * 5.2);
    const x1 = bnd.min.x - pad;
    const y1 = bnd.min.y - pad;
    const x2 = bnd.max.x + pad;
    const y2 = bnd.max.y + pad;

    ctx.save();
    ctx.strokeStyle = `rgba(56, 189, 248, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 2 / z;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1 + len); ctx.lineTo(x1, y1); ctx.lineTo(x1 + len, y1);
    ctx.moveTo(x2 - len, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + len);
    ctx.moveTo(x1, y2 - len); ctx.lineTo(x1, y2); ctx.lineTo(x1 + len, y2);
    ctx.moveTo(x2 - len, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - len);
    ctx.stroke();
    ctx.restore();
  }

  _drawBody(ctx, body, uiState) {
    const sb = body.sb;
    const isHoveredErase = uiState?.tool === 'erase' && uiState.hoveredBody === body;
    const isSelected = Boolean(uiState?.selectedBodies?.has(body));

    ctx.save();

    if (sb.kind === 'boundary' || sb.kind === 'ground') {
      ctx.restore();
      return;
    }

    if (sb.kind === 'blackhole') {
      this._drawBlackHole(ctx, body, isSelected, isHoveredErase);
      ctx.restore();
      return;
    }

    if (sb.kind === 'gear') {
      this._drawGear(ctx, body, isSelected, isHoveredErase);
      const maxT = sb.maxTemp ?? sb.temp ?? 20;
      const minT = sb.minTemp ?? sb.temp ?? 20;
      if (uiState?.thermography || maxT > 280 || minT < -8) {
        this._drawWorldPolyThermalOverlay(ctx, body, Boolean(uiState?.thermography));
      }
      ctx.restore();
      return;
    }

    if (sb.kind === 'beltLink') {
      this._drawBeltLink(ctx, body, isSelected, isHoveredErase);
      ctx.restore();
      return;
    }

    ctx.translate(body.position.x, body.position.y);
    ctx.rotate(body.angle);

    switch (sb.kind) {
      case 'ropeLink':
        this._drawRopeLink(ctx, sb);
        break;
      case 'wood':
        this._drawWood(ctx, sb);
        break;
      case 'rock':
        this._drawRock(ctx, sb);
        break;
      case 'ice':
        this._drawIce(ctx, sb);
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
      case 'mirror':
        this._drawMirror(ctx, sb);
        break;
      case 'prism':
        this._drawPrism(ctx, sb);
        break;
      case 'photoSensor':
        this._drawPhotoSensor(ctx, sb);
        break;
      case 'thermal':
        this._drawThermalEmitter(ctx, sb);
        break;
      case 'spawner':
        this._drawSpawner(ctx, sb);
        break;
      case 'void':
        this._drawVoidBlock(ctx, sb);
        break;
      case 'thruster':
        this._drawThruster(ctx, sb);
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
      case 'polygon':
        this._drawFreehandPolygon(ctx, sb);
        break;
      case 'battery':
        this._drawBattery(ctx, sb);
        break;
      case 'switch':
        this._drawSwitch(ctx, sb);
        break;
      case 'relay':
        this._drawRelay(ctx, sb);
        break;
      case 'electromagnet':
        this._drawElectromagnet(ctx, sb);
        break;
      case 'piston':
        this._drawPistonBase(ctx, sb);
        break;
      case 'pistonHead':
        this._drawPistonHead(ctx, sb);
        break;
      case 'lamp':
        this._drawLamp(ctx, sb);
        break;
      case 'meter':
        this._drawMeter(ctx, sb, body);
        break;
      case 'fan':
        this._drawFan(ctx, sb, body);
        break;
      default:
        ctx.restore();
        this._fillPolygon(ctx, body.vertices, sb.color || '#64748b', '#e2e8f0', 1.5);
        return;
    }

    // Thermal surface visuals: charring, blackbody metal glow, frost rim, or full Thermography mode
    this._drawLocalThermalEffects(ctx, sb, Boolean(uiState?.thermography));

    // Acid corrosion visual etch overlay (neon-lime dissolved surface + glowing corroded border)
    if (!uiState?.thermography && (sb.acidCorrosion || 0) > 0.04) {
      const corr = Math.min(1, sb.acidCorrosion);
      ctx.save();
      if ((sb.kind === 'polygon' || sb.kind === 'prism') && sb.localOutline?.length >= 3) {
        this._traceLocalOutline(ctx, sb.localOutline);
      } else if (sb.radius) {
        ctx.beginPath();
        ctx.arc(0, 0, sb.radius, 0, Math.PI * 2);
      } else if (sb.w && sb.h) {
        this._roundRect(ctx, -sb.w / 2, -sb.h / 2, sb.w, sb.h, 3);
      }
      ctx.fillStyle = `rgba(132, 204, 22, ${(corr * 0.44).toFixed(2)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(190, 242, 100, ${(0.35 + corr * 0.6).toFixed(2)})`;
      ctx.lineWidth = 1.6 + corr * 1.4;
      ctx.stroke();
      ctx.restore();
    }

    // Subtle electric charge rim on energized passive conductors (metals / metal balls / metal polygons)
    if (
      !uiState?.thermography &&
      (sb.voltage || 0) >= 6 &&
      (sb.kind === 'metal' || sb.kind === 'metalBall' || (sb.kind === 'polygon' && sb.polyMaterial === 'metal'))
    ) {
      const chargeAlpha = Math.min(0.85, 0.25 + (sb.voltage / 36) * 0.6);
      ctx.save();
      ctx.strokeStyle = sb.voltage >= 24 ? `rgba(125, 211, 252, ${chargeAlpha})` : `rgba(250, 204, 21, ${chargeAlpha})`;
      ctx.shadowColor = sb.voltage >= 24 ? '#38bdf8' : '#facc15';
      ctx.shadowBlur = sb.voltage >= 24 ? 10 : 6;
      ctx.lineWidth = 1.6;
      if (sb.kind === 'polygon' && sb.localOutline?.length >= 3) {
        this._traceLocalOutline(ctx, sb.localOutline);
        ctx.stroke();
      } else if (sb.radius) {
        ctx.beginPath();
        ctx.arc(0, 0, sb.radius + 1, 0, Math.PI * 2);
        ctx.stroke();
      } else if (sb.w && sb.h) {
        ctx.strokeRect(-sb.w / 2 - 1, -sb.h / 2 - 1, sb.w + 2, sb.h + 2);
      }
      ctx.restore();
    }

    // Subtle static-lock indicator for normally dynamic shapes pinned static via inspector
    if (
      body.isStatic &&
      (['wood', 'ice', 'metal', 'glass', 'ball', 'metalBall', 'tnt'].includes(sb.kind) ||
        (sb.kind === 'polygon' && sb.polyMaterial !== 'wall'))
    ) {
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.7)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-5, -5);
      ctx.lineTo(5, 5);
      ctx.moveTo(5, -5);
      ctx.lineTo(-5, 5);
      ctx.stroke();
    }

    // Subtle CAD axis-lock glyph for individually locked X / Y / Rotation on dynamic bodies
    if (!body.isStatic && (sb.lockX || sb.lockY || sb.lockAngle)) {
      ctx.save();
      ctx.rotate(-body.angle); // Keep X/Y world-axis guides aligned to true world X/Y!
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 1.5;
      if (sb.lockX) {
        // Locked X -> can only slide vertically along Y guide rail
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.lineTo(0, 10);
        ctx.moveTo(-3, -7);
        ctx.lineTo(0, -10);
        ctx.lineTo(3, -7);
        ctx.moveTo(-3, 7);
        ctx.lineTo(0, 10);
        ctx.lineTo(3, 7);
        ctx.stroke();
      }
      if (sb.lockY) {
        // Locked Y -> can only slide horizontally along X guide rail
        ctx.beginPath();
        ctx.moveTo(-10, 0);
        ctx.lineTo(10, 0);
        ctx.moveTo(-7, -3);
        ctx.lineTo(-10, 0);
        ctx.lineTo(-7, 3);
        ctx.moveTo(7, -3);
        ctx.lineTo(10, 0);
        ctx.lineTo(7, 3);
        ctx.stroke();
      }
      if (sb.lockAngle) {
        // Locked Rotation -> crisp amber-cyan anti-rotation bracket square
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.88)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-5.5, -5.5, 11, 11);
      }
      ctx.restore();
    }

    // Damage cracks
    if (sb.destructible && sb.maxHp < Infinity && sb.hp < sb.maxHp * 0.72 && sb.w && sb.h) {
      const dmgRatio = 1 - Math.max(0, sb.hp / sb.maxHp);
      const isPoly = sb.kind === 'polygon' && sb.localOutline?.length >= 3;
      const crackCx = isPoly ? (sb.localMinX ?? -sb.w * 0.5) + sb.w * 0.5 : 0;
      const crackCy = isPoly ? (sb.localMinY ?? -sb.h * 0.5) + sb.h * 0.5 : 0;
      ctx.save();
      if (isPoly) {
        this._traceLocalOutline(ctx, sb.localOutline);
        ctx.clip();
      }
      ctx.strokeStyle =
        sb.kind === 'glass' || sb.polyMaterial === 'glass' ? 'rgba(255,255,255,0.85)' : 'rgba(20,12,6,0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(crackCx - sb.w * 0.24, crackCy - sb.h * 0.2);
      ctx.lineTo(crackCx, crackCy);
      ctx.lineTo(crackCx + sb.w * 0.22, crackCy + sb.h * 0.16);
      if (dmgRatio > 0.5) {
        ctx.moveTo(crackCx + sb.w * 0.18, crackCy - sb.h * 0.22);
        ctx.lineTo(crackCx, crackCy);
        ctx.lineTo(crackCx - sb.w * 0.2, crackCy + sb.h * 0.24);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Selection highlight (Algodoo style dashed cyan frame)
    if (isSelected) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      if ((sb.kind === 'polygon' || sb.kind === 'prism') && sb.localOutline?.length >= 3) {
        this._traceLocalOutline(ctx, sb.localOutline);
        ctx.stroke();
      } else if (sb.radius) {
        ctx.beginPath();
        ctx.arc(0, 0, sb.radius + 4, 0, Math.PI * 2);
        ctx.stroke();
      } else if (sb.w && sb.h) {
        ctx.strokeRect(-sb.w / 2 - 4, -sb.h / 2 - 4, sb.w + 8, sb.h + 8);
      }
      ctx.setLineDash([]);
    }

    if (isHoveredErase) {
      ctx.strokeStyle = '#ff3b5c';
      ctx.lineWidth = 2.6;
      if ((sb.kind === 'polygon' || sb.kind === 'prism') && sb.localOutline?.length >= 3) {
        this._traceLocalOutline(ctx, sb.localOutline);
        ctx.stroke();
      } else if (sb.radius) {
        ctx.beginPath();
        ctx.arc(0, 0, sb.radius + 3, 0, Math.PI * 2);
        ctx.stroke();
      } else if (sb.w && sb.h) {
        ctx.strokeRect(-sb.w / 2 - 3, -sb.h / 2 - 3, sb.w + 6, sb.h + 6);
      }
    }

    ctx.restore();
  }

  _drawRopeLink(ctx, sb) {
    const { w, h } = sb;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
    ctx.fillStyle = sb.color || '#d4a359';
    ctx.fill();
    ctx.strokeStyle = sb.accent || '#7c4d1a';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Braided twist marks
    ctx.strokeStyle = 'rgba(255, 243, 214, 0.42)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-w * 0.25, -h * 0.3);
    ctx.lineTo(-w * 0.05, h * 0.3);
    ctx.moveTo(w * 0.08, -h * 0.3);
    ctx.lineTo(w * 0.28, h * 0.3);
    ctx.stroke();
  }

  _drawBeltLink(ctx, body, isSelected, isHoveredErase) {
    const sb = body.sb;
    const toothed = sb.toothed !== false;
    const parts = body.parts.length > 1 ? body.parts.slice(1) : [body];
    for (let pIdx = 0; pIdx < parts.length; pIdx++) {
      const verts = parts[pIdx].vertices;
      const isLug = pIdx === 1;
      ctx.beginPath();
      ctx.moveTo(verts[0].x, verts[0].y);
      for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
      ctx.closePath();
      ctx.fillStyle = isLug ? '#475569' : toothed ? '#1e293b' : '#2b394e';
      ctx.fill();
      ctx.strokeStyle = isHoveredErase
        ? '#ff3b5c'
        : isSelected
        ? '#38bdf8'
        : isLug
        ? '#fbbf24'
        : toothed
        ? '#64748b'
        : '#38bdf8';
      ctx.lineWidth = isHoveredErase ? 2.2 : isSelected ? 2 : 1.3;
      ctx.stroke();
    }
  }

  _drawWood(ctx, sb) {
    const { w, h, customColor } = sb;
    const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    if (customColor) {
      grad.addColorStop(0, shadeHex(customColor, 1.15));
      grad.addColorStop(1, shadeHex(customColor, 0.78));
    } else {
      grad.addColorStop(0, '#d89a5b');
      grad.addColorStop(1, '#a96b34');
    }
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 3);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = customColor ? shadeHex(customColor, 0.52) : '#6c421d';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    if (w >= 26 && h >= 26) {
      ctx.strokeStyle = customColor ? shadeHex(customColor, 0.45, 0.44) : 'rgba(108, 66, 29, 0.42)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10);
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 5, -h / 2 + 5);
      ctx.lineTo(w / 2 - 5, h / 2 - 5);
      ctx.stroke();
    }
  }

  _drawRock(ctx, sb) {
    const { w, h, customColor } = sb;
    const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    if (customColor) {
      grad.addColorStop(0, shadeHex(customColor, 1.15));
      grad.addColorStop(1, shadeHex(customColor, 0.62));
    } else {
      grad.addColorStop(0, '#475569');
      grad.addColorStop(0.55, '#334155');
      grad.addColorStop(1, '#1e293b');
    }
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 4);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = customColor ? shadeHex(customColor, 0.5) : '#0f172a';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Basalt volcanic mineral cracks
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-w * 0.3, -h * 0.22);
    ctx.lineTo(0, -h * 0.05);
    ctx.lineTo(w * 0.25, -h * 0.26);
    ctx.moveTo(-w * 0.15, h * 0.28);
    ctx.lineTo(w * 0.22, h * 0.1);
    ctx.stroke();
  }

  _drawIce(ctx, sb) {
    const { w, h, customColor } = sb;
    const melt = Math.min(1, sb.meltProgress || 0);
    const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    if (customColor) {
      grad.addColorStop(0, shadeHex(customColor, 1.45, 0.86));
      grad.addColorStop(0.5, shadeHex(customColor, 1.05, 0.7));
      grad.addColorStop(1, shadeHex(customColor, 0.82, 0.6));
    } else {
      grad.addColorStop(0, 'rgba(224, 247, 255, 0.88)');
      grad.addColorStop(0.5, 'rgba(125, 211, 252, 0.72)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0.62)');
    }
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 3);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = customColor ? shadeHex(customColor, 1.55) : sb.temp > 0 ? '#e0f2fe' : '#bae6fd';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Crystalline internal facets
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-w * 0.34, -h * 0.2);
    ctx.lineTo(w * 0.08, -h * 0.42);
    ctx.moveTo(-w * 0.14, h * 0.34);
    ctx.lineTo(w * 0.34, -h * 0.08);
    ctx.stroke();

    // Wet melt sheen when actively melting
    if (sb.temp > 0 || melt > 0.05) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.fillRect(-w / 2 + 2, h / 2 - 4, w - 4, 3);
    }
  }

  _drawLocalThermalEffects(ctx, sb, isThermo) {
    const g = sb.tGrid;
    const nx = sb.tNx || 1;
    const ny = sb.tNy || 1;
    const isCircle = Boolean(sb.radius);
    let w = sb.w || (sb.radius ? sb.radius * 2 : 0);
    let h = sb.h || (sb.radius ? sb.radius * 2 : 0);
    if (!isCircle && (!w || !h)) return;

    // Asymmetric concave polygons have center-of-mass != bbox center; use true localMinX/localMinY!
    let ox = sb.localMinX ?? -w * 0.5;
    let oy = sb.localMinY ?? -h * 0.5;
    if (sb.kind === 'polygon' && sb.localOutline?.length >= 3 && (sb.localMinX === undefined || sb.localMinY === undefined)) {
      let mnX = Infinity;
      let mxX = -Infinity;
      let mnY = Infinity;
      let mxY = -Infinity;
      const pts = sb.localOutline;
      for (let i = 0; i < pts.length; i++) {
        if (pts[i].x < mnX) mnX = pts[i].x;
        if (pts[i].x > mxX) mxX = pts[i].x;
        if (pts[i].y < mnY) mnY = pts[i].y;
        if (pts[i].y > mxY) mxY = pts[i].y;
      }
      ox = mnX;
      oy = mnY;
      w = Math.max(8, mxX - mnX);
      h = Math.max(8, mxY - mnY);
    }

    const traceShape = (pad = 0) => {
      if ((sb.kind === 'polygon' || sb.kind === 'prism') && sb.localOutline?.length >= 3) {
        this._traceLocalOutline(ctx, sb.localOutline);
      } else if (isCircle) {
        ctx.beginPath();
        ctx.arc(0, 0, sb.radius + pad, 0, Math.PI * 2);
      } else {
        this._roundRect(ctx, -w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2, 3);
      }
    };

    const cw = w / nx;
    const ch = h / ny;

    if (isThermo) {
      ctx.save();
      traceShape(0);
      ctx.clip();
      if (!g || g.length === 1 || (sb.maxTemp ?? 20) - (sb.minTemp ?? 20) < 6) {
        ctx.fillStyle = tempToThermoColor(sb.temp ?? 20, 0.86);
        ctx.fillRect(ox - 2, oy - 2, w + 4, h + 4);
      } else {
        // Fill base with cooler side temp, then blend smooth radial thermal patches ONLY on differing cells!
        const baseT = sb.minTemp ?? sb.temp ?? 20;
        ctx.fillStyle = tempToThermoColor(baseT, 0.85);
        ctx.fillRect(ox - 2, oy - 2, w + 4, h + 4);
        const rad = Math.max(cw, ch) * 0.96;
        for (let cy = 0; cy < ny; cy++) {
          const py = oy + (cy + 0.5) * ch;
          for (let cx = 0; cx < nx; cx++) {
            const t = g[cy * nx + cx];
            if (Math.abs(t - baseT) < 6) continue;
            const px = ox + (cx + 0.5) * cw;
            const grad = ctx.createRadialGradient(px, py, rad * 0.12, px, py, rad);
            grad.addColorStop(0, tempToThermoColor(t, 0.92));
            grad.addColorStop(1, tempToThermoColor(t, 0));
            ctx.fillStyle = grad;
            ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
          }
        }
      }
      ctx.restore();

      ctx.save();
      traceShape(0);
      ctx.strokeStyle = (sb.maxTemp ?? 20) > 350 ? '#ffffff' : 'rgba(226, 232, 240, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Normal View: Local per-cell charring, blackbody incandescence, and sub-zero frost!
    const maxT = sb.maxTemp ?? sb.temp ?? 20;
    const minT = sb.minTemp ?? sb.temp ?? 20;

    // 1. Charred darkening & glowing ember edge on burning flammable wood
    if (sb.flammable && (sb.burnFuel ?? 1) < 0.99) {
      const charAmt = Math.min(0.84, (1 - (sb.burnFuel ?? 1)) * 0.95);
      ctx.save();
      traceShape(0);
      ctx.clip();
      if (!g || g.length === 1) {
        ctx.fillStyle = `rgba(18, 12, 10, ${charAmt.toFixed(2)})`;
        ctx.fillRect(ox - 1, oy - 1, w + 2, h + 2);
      } else {
        for (let cy = 0; cy < ny; cy++) {
          for (let cx = 0; cx < nx; cx++) {
            const ct = g[cy * nx + cx];
            const localChar = ct > 160 ? charAmt : charAmt * Math.max(0.15, (ct - 20) / 180);
            ctx.fillStyle = `rgba(18, 12, 10, ${Math.min(0.86, localChar).toFixed(2)})`;
            ctx.fillRect(ox + cx * cw - 0.5, oy + cy * ch - 0.5, cw + 1, ch + 1);
          }
        }
      }
      ctx.restore();
    }

    if (sb.burning) {
      const pulse = 0.65 + Math.sin(this.time * 28 + sb.id) * 0.25;
      ctx.save();
      ctx.shadowColor = '#f97316';
      ctx.shadowBlur = 12 * pulse;
      traceShape(0.5);
      ctx.strokeStyle = `rgba(251, 146, 60, ${(0.72 * pulse).toFixed(2)})`;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // 2. True Blackbody Incandescent Glow (ONLY on hot local cells > 320°C — NO fake flames on iron!)
    if (maxT > 320 && sb.kind !== 'thermal') {
      ctx.save();
      traceShape(0);
      ctx.clip();
      const rad = Math.max(cw, ch) * 0.98;
      for (let cy = 0; cy < ny; cy++) {
        const py = oy + (cy + 0.5) * ch;
        for (let cx = 0; cx < nx; cx++) {
          const ct = g ? g[cy * nx + cx] : maxT;
          if (ct <= 320) continue;
          const heat = Math.min(1, (ct - 320) / 1000);
          const rr = 255;
          const gg = Math.round(32 + heat * 218);
          const bb = Math.round(Math.max(0, (heat - 0.52) / 0.48) * 245);
          const alpha = Math.min(0.92, 0.16 + heat * 0.76);
          if (!g || g.length === 1) {
            ctx.fillStyle = `rgba(${rr}, ${gg}, ${bb}, ${alpha.toFixed(2)})`;
            ctx.fillRect(ox - 2, oy - 2, w + 4, h + 4);
          } else {
            const px = ox + (cx + 0.5) * cw;
            const grad = ctx.createRadialGradient(px, py, rad * 0.15, px, py, rad);
            grad.addColorStop(0, `rgba(${rr}, ${gg}, ${bb}, ${alpha.toFixed(2)})`);
            grad.addColorStop(1, `rgba(${rr}, ${gg}, ${bb}, 0)`);
            ctx.fillStyle = grad;
            ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
          }
        }
      }
      ctx.restore();

      // Subtle radiant halo scaled by peak heat
      const peakHeat = Math.min(1, (maxT - 320) / 1000);
      const hg = Math.round(60 + peakHeat * 185);
      const hb = Math.round(Math.max(0, (peakHeat - 0.55) / 0.45) * 220);
      ctx.save();
      ctx.shadowColor = `rgb(255, ${hg}, ${hb})`;
      ctx.shadowBlur = 8 + peakHeat * 26;
      traceShape(0);
      ctx.strokeStyle = `rgba(255, ${Math.min(255, hg + 40)}, ${Math.min(255, hb + 40)}, ${(0.25 + peakHeat * 0.65).toFixed(2)})`;
      ctx.lineWidth = 1.4 + peakHeat * 1.4;
      ctx.stroke();
      ctx.restore();
    } else if (minT < -8 && sb.kind !== 'ice' && sb.kind !== 'thermal') {
      // 3. Sub-zero frost rim on cold cells
      const cold = Math.min(1, (-minT - 8) / 110);
      ctx.save();
      traceShape(0.5);
      ctx.fillStyle = `rgba(125, 211, 252, ${(cold * 0.25).toFixed(2)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(186, 230, 253, ${(0.35 + cold * 0.55).toFixed(2)})`;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawWorldPolyThermalOverlay(ctx, body, isThermo) {
    const sb = body.sb;
    if (!sb) return;
    const temp = sb.temp ?? 20;
    const maxT = sb.maxTemp ?? temp;
    const minT = sb.minTemp ?? temp;
    const parts = body.parts.length > 1 ? body.parts.slice(1) : [body];
    ctx.save();
    let fill = null;
    if (isThermo) {
      fill = tempToThermoColor(temp, 0.82);
    } else if (maxT > 280) {
      const heat = Math.min(1, (maxT - 280) / 880);
      fill = `rgba(255, ${Math.round(52 + heat * 192)}, ${Math.round(Math.max(0, heat - 0.5) * 400)}, ${(0.18 + heat * 0.65).toFixed(2)})`;
    } else if (minT < -8) {
      const cold = Math.min(1, (-minT - 8) / 110);
      fill = `rgba(125, 211, 252, ${(cold * 0.34).toFixed(2)})`;
    }
    if (!fill) {
      ctx.restore();
      return;
    }
    ctx.fillStyle = fill;
    for (const part of parts) {
      const v = part.vertices;
      ctx.beginPath();
      ctx.moveTo(v[0].x, v[0].y);
      for (let i = 1; i < v.length; i++) ctx.lineTo(v[i].x, v[i].y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  _drawThermographyLabels(ctx, bodies, uiState) {
    const z = this.camera.zoom;
    const fontSize = Math.max(9.5, Math.min(12.5, 11 / Math.sqrt(z)));
    ctx.save();
    ctx.font = `700 ${fontSize.toFixed(1)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const body of bodies) {
      const sb = body.sb;
      if (!sb || sb._removed || sb.isBoundary || sb.kind === 'ropeLink' || sb.kind === 'beltLink') continue;
      const temp = sb.temp ?? 20;
      const maxT = sb.maxTemp ?? temp;
      const minT = sb.minTemp ?? temp;
      const isSelected = Boolean(uiState?.selectedBodies?.has(body));
      const notable = Math.abs(maxT - 20) >= 12 || Math.abs(minT - 20) >= 12;
      if (!isSelected && !notable && sb.kind !== 'ice' && sb.kind !== 'thermal') continue;

      const hasGrad = maxT - minT >= 45;
      const badgeT = maxT > 60 ? maxT : minT < 0 ? minT : temp;
      const label = hasGrad
        ? `${Math.round(minT)}..${Math.round(maxT)}°C`
        : `${Math.round(temp)}°C`;
      const tw = ctx.measureText(label).width + 10;
      const th = fontSize + 6;
      const topY = body.bounds.min.y - th * 0.65 - 4 / z;
      const cx = body.position.x;

      ctx.fillStyle = 'rgba(5, 8, 22, 0.82)';
      this._roundRect(ctx, cx - tw / 2, topY - th / 2, tw, th, 4);
      ctx.fill();
      ctx.strokeStyle = tempToThermoColor(badgeT, 0.9);
      ctx.lineWidth = 1.2 / z;
      ctx.stroke();

      ctx.fillStyle = badgeT > 700 ? '#ffffff' : tempToThermoColor(badgeT, 1);
      ctx.fillText(label, cx, topY + 0.5);
    }
    ctx.restore();
  }

  _drawVizLegends(ctx, viewW, inspectorOpen = false, showThermo = false, showWind = false, showVoltage = false) {
    const barW = 190;
    const barH = 10;
    const padX = 10;
    const boxW = barW + padX * 2;
    const boxH = 42;
    const x = inspectorOpen ? Math.max(14, viewW - boxW - 268) : viewW - boxW - 14;
    let y = 66;
    const topBar = typeof document !== 'undefined' ? document.querySelector('.top-bar') : null;
    if (topBar) {
      const rect = topBar.getBoundingClientRect();
      if (x < rect.right + 10) {
        y = Math.max(y, Math.round(rect.bottom + 10));
      }
    }

    const drawLegendBox = (title, stops, ticks, borderCol) => {
      ctx.save();
      this._roundRect(ctx, x, y, boxW, boxH, 9);
      ctx.fillStyle = 'rgba(10, 15, 30, 0.86)';
      ctx.fill();
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(title, x + padX, y + 12);

      const gx = x + padX;
      const gy = y + 17;
      const grad = ctx.createLinearGradient(gx, gy, gx + barW, gy);
      for (const [pos, col] of stops) grad.addColorStop(pos, col);
      this._roundRect(ctx, gx, gy, barW, barH, 4);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      for (const [frac, align, txt] of ticks) {
        ctx.textAlign = align;
        ctx.fillText(txt, gx + barW * frac, y + 36);
      }
      ctx.restore();
      y += boxH + 6;
    };

    if (showThermo) {
      drawLegendBox(
        'THERMOGRAPHY (°C)',
        [
          [0.0, tempToThermoColor(-120)],
          [0.18, tempToThermoColor(-10)],
          [0.32, tempToThermoColor(20)],
          [0.52, tempToThermoColor(220)],
          [0.74, tempToThermoColor(650)],
          [0.9, tempToThermoColor(1000)],
          [1.0, '#ffffff'],
        ],
        [
          [0, 'left', '-100'],
          [0.32, 'center', '20'],
          [0.68, 'center', '500'],
          [1, 'right', '1200+'],
        ],
        'rgba(249, 115, 22, 0.42)'
      );
    }

    if (showWind) {
      drawLegendBox(
        'WIND FIELD (px/s)',
        [
          [0.0, windSpeedToColor(0)],
          [0.25, windSpeedToColor(360)],
          [0.5, windSpeedToColor(700)],
          [0.75, windSpeedToColor(1150)],
          [1.0, windSpeedToColor(1800)],
        ],
        [
          [0, 'left', '0'],
          [0.33, 'center', '450'],
          [0.67, 'center', '1000'],
          [1, 'right', '1800+'],
        ],
        'rgba(56, 189, 248, 0.42)'
      );
    }

    if (showVoltage) {
      drawLegendBox(
        'VOLTAGE MAP (V)',
        [
          [0.0, voltageToColor(0)],
          [0.16, voltageToColor(12)],
          [0.36, voltageToColor(24)],
          [0.68, voltageToColor(48)],
          [1.0, voltageToColor(72)],
        ],
        [
          [0, 'left', '0V'],
          [0.22, 'center', '12V'],
          [0.45, 'center', '24V'],
          [0.72, 'center', '48V'],
          [1, 'right', '72V'],
        ],
        'rgba(250, 204, 21, 0.42)'
      );
    }
  }

  _drawMetal(ctx, sb) {
    const { w, h, customColor } = sb;
    const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    if (customColor) {
      grad.addColorStop(0, shadeHex(customColor, 1.32));
      grad.addColorStop(0.5, customColor);
      grad.addColorStop(1, shadeHex(customColor, 0.68));
    } else {
      grad.addColorStop(0, '#94a3b8');
      grad.addColorStop(0.5, '#64748b');
      grad.addColorStop(1, '#475569');
    }
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 2.5);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = customColor ? shadeHex(customColor, 1.55) : '#cbd5e1';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    if (w >= 28 && h >= 24) {
      ctx.fillStyle = customColor ? shadeHex(customColor, 0.38) : '#1e293b';
      const rx = Math.max(4, w / 2 - 7);
      const ry = Math.max(4, h / 2 - 7);
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(sx * rx, sy * ry, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  _drawGlass(ctx, sb) {
    const { w, h, customColor } = sb;
    const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
    if (customColor) {
      grad.addColorStop(0, shadeHex(customColor, 1.38, 0.58));
      grad.addColorStop(0.5, shadeHex(customColor, 1.0, 0.3));
      grad.addColorStop(1, shadeHex(customColor, 1.18, 0.54));
    } else {
      grad.addColorStop(0, 'rgba(186, 230, 253, 0.58)');
      grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.28)');
      grad.addColorStop(1, 'rgba(125, 211, 252, 0.52)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(-w / 2, -h / 2, w, h);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-w * 0.35, -h * 0.2);
    ctx.lineTo(w * 0.35, -h * 0.42);
    ctx.stroke();

    ctx.strokeStyle = customColor ? shadeHex(customColor, 1.5, 0.88) : 'rgba(186, 230, 253, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(-w / 2, -h / 2, w, h);
  }

  _drawDomino(ctx, sb) {
    const { w, h } = sb;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 2.5);
    ctx.fillStyle = sb.customColor || sb.color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.moveTo(-w * 0.35, 0);
    ctx.lineTo(w * 0.35, 0);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(0, -h * 0.26, 1.8, 0, Math.PI * 2);
    ctx.arc(0, h * 0.26, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawBall(ctx, sb) {
    const r = sb.radius;
    const isMetal = sb.kind === 'metalBall';
    const baseCol = sb.customColor || sb.color;
    const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.32, r * 0.1, 0, 0, r);
    if (isMetal && !sb.customColor) {
      grad.addColorStop(0, '#cbd5e1');
      grad.addColorStop(0.55, '#475569');
      grad.addColorStop(1, '#1e293b');
    } else if (isMetal) {
      grad.addColorStop(0, shadeHex(baseCol, 1.55));
      grad.addColorStop(0.55, baseCol);
      grad.addColorStop(1, shadeHex(baseCol, 0.42));
    } else {
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.28, baseCol);
      grad.addColorStop(1, shadeHex(baseCol, 0.35));
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = isMetal ? 'rgba(226,232,240,0.35)' : 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(r * 0.8, 0);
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
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 3.5);
    ctx.fillStyle = blink ? '#ffffff' : '#dc2626';
    ctx.fill();
    ctx.strokeStyle = blink ? '#fef08a' : '#7f1d1d';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = blink ? '#ef4444' : '#fef2f2';
    ctx.fillRect(-w / 2 + 2, -h * 0.24, w - 4, h * 0.48);

    ctx.fillStyle = blink ? '#ffffff' : '#991b1b';
    ctx.font = `900 ${Math.round(h * 0.34)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TNT', 0, 1);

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

    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 2, 0, 0, r);
    grad.addColorStop(0, '#475569');
    grad.addColorStop(0.5, '#1e293b');
    grad.addColorStop(1, '#020617');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = blink ? '#fb923c' : '#ef4444';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = urgent ? '#fef08a' : '#fb923c';
    ctx.font = '800 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(Math.max(0, sb.fuseTimer).toFixed(1), 0, 1);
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

    ctx.fillStyle = pulse ? '#ff2e55' : '#991b1b';
    if (pulse) {
      ctx.shadowColor = '#ef4444';
      ctx.shadowBlur = 12;
    }
    ctx.fillRect(-w * 0.32, -h / 2 - 2, w * 0.64, 6);
  }

  _drawBouncer(ctx, sb) {
    const { w, h, pulse, customColor } = sb;
    const padBase = customColor || '#059669';
    ctx.shadowColor = customColor || '#10b981';
    ctx.shadowBlur = 8 + pulse * 20;

    this._roundRect(ctx, -w / 2, -h / 2, w, h, 7);
    ctx.fillStyle = pulse > 0.1 ? shadeHex(padBase, 1.32) : padBase;
    ctx.fill();
    ctx.strokeStyle = customColor ? shadeHex(customColor, 1.6) : '#a7f3d0';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = customColor ? shadeHex(customColor, 1.42) : '#6ee7b7';
    ctx.fillRect(-w / 2 + 6, -h / 2 - 2 - pulse * 4, w - 12, 5);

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
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.save();
    this._roundRect(ctx, -w / 2 + 4, -h / 2 + 2, w - 8, h - 4, h / 2 - 2);
    ctx.clip();

    const dir = (sb.activeSpeed ?? conveyorSpeed) >= 0 ? 1 : -1;
    const isMoving = Math.abs(sb.activeSpeed ?? conveyorSpeed) > 0.01;
    const spacing = 28;
    const offset = ((beltOffset % spacing) + spacing) % spacing;

    ctx.strokeStyle = isMoving ? '#60a5fa' : 'rgba(100, 116, 139, 0.55)';
    ctx.lineWidth = 2.2;
    for (let x = -w / 2 - spacing + offset; x <= w / 2 + spacing; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x - 5 * dir, -5);
      ctx.lineTo(x + 3 * dir, 0);
      ctx.lineTo(x - 5 * dir, 5);
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(-w / 2 + h / 2, 0, h * 0.24, 0, Math.PI * 2);
    ctx.arc(w / 2 - h / 2, 0, h * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawGear(ctx, body, isSelected, isHoveredErase) {
    const sb = body.sb;
    const parts = body.parts.slice(1);
    // Default gear body stays metallic steel grey regardless of motor speed; honors explicit customColor!
    const fill = sb.customColor || '#64748b';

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

    // Wrap local hub transform in save/restore so world-space overlays (e.g. thermography / heat glow)
    // NEVER inherit a double translation + rotation (fixes floating orange ghost gear bug)!
    ctx.save();
    ctx.translate(body.position.x, body.position.y);
    ctx.rotate(body.angle);

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(0, 0, sb.coreRadius * 0.56, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = fill;
    ctx.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * sb.coreRadius * 0.56, Math.sin(a) * sb.coreRadius * 0.56);
      ctx.stroke();
    }

    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
    ctx.fill();

    if (isSelected) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, sb.radius + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (isHoveredErase) {
      ctx.strokeStyle = '#ff3b5c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, sb.radius + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawLaserEmitter(ctx, sb) {
    const { w, h } = sb;
    const beamHex = LASER_COLOR_PRESETS[sb.laserColor]?.hex || sb.accent || '#ff2e63';
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 5);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.fillRect(w / 2 - 6, -7, 10, 14);

    const active = sb.isFiring !== undefined ? sb.isFiring : sb.laserActive;
    if (active) {
      ctx.shadowColor = beamHex;
      ctx.shadowBlur = 14;
    }
    ctx.fillStyle = active ? beamHex : '#475569';
    ctx.beginPath();
    ctx.arc(w / 2 + 3, 0, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = active ? shadeHex(beamHex, 1.12, 0.92) : '#64748b';
    ctx.fillRect(-w / 2 + 8, -3, w * 0.45, 6);
  }

  _drawMirror(ctx, sb) {
    const { w, h, customColor } = sb;
    const isSplitter = sb.mirrorMode === 'splitter';
    const hw = w * 0.5;
    const hh = h * 0.5;

    ctx.save();
    if (isSplitter) {
      // Translucent 50/50 Optical Beam Splitter (Half-Mirror)
      this._roundRect(ctx, -hw, -hh, w, h, 3);
      const grad = ctx.createLinearGradient(-hw, -hh, hw, hh);
      grad.addColorStop(0, customColor ? shadeHex(customColor, 1.35, 0.52) : 'rgba(186, 230, 253, 0.52)');
      grad.addColorStop(0.5, customColor ? shadeHex(customColor, 1.0, 0.24) : 'rgba(56, 189, 248, 0.22)');
      grad.addColorStop(1, customColor ? shadeHex(customColor, 1.25, 0.48) : 'rgba(125, 211, 252, 0.48)');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = customColor ? shadeHex(customColor, 1.4, 0.9) : '#7dd3fc';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Dashed semi-reflective optical coating line down the center
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(-hw + 8, 0);
      ctx.lineTo(hw - 8, 0);
      ctx.stroke();
      ctx.setLineDash([]);

      // Sleek metallic mount end-caps
      ctx.fillStyle = '#475569';
      ctx.fillRect(-hw, -hh, 6, h);
      ctx.fillRect(hw - 6, -hh, 6, h);
    } else {
      // High-Reflectance Optical Mirror (Silvered Glass + Anodized Core)
      this._roundRect(ctx, -hw, -hh, w, h, 3);
      const grad = ctx.createLinearGradient(0, -hh, 0, hh);
      if (customColor) {
        grad.addColorStop(0, shadeHex(customColor, 1.45));
        grad.addColorStop(0.22, '#ffffff');
        grad.addColorStop(0.5, shadeHex(customColor, 0.65));
        grad.addColorStop(0.78, '#ffffff');
        grad.addColorStop(1, shadeHex(customColor, 1.35));
      } else {
        grad.addColorStop(0, '#e0f2fe');
        grad.addColorStop(0.2, '#ffffff');
        grad.addColorStop(0.5, '#64748b');
        grad.addColorStop(0.8, '#ffffff');
        grad.addColorStop(1, '#bae6fd');
      }
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.clip();

      // Crisp diagonal specular glints along the mirrored face
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let x = -hw - h; x <= hw + h; x += 28) {
        ctx.moveTo(x, hh + 2);
        ctx.lineTo(x + h * 1.1, -hh - 2);
      }
      ctx.stroke();
      ctx.restore();

      ctx.save();
      this._roundRect(ctx, -hw, -hh, w, h, 3);
      ctx.strokeStyle = customColor ? shadeHex(customColor, 1.5) : '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Precision end-cap brackets
      ctx.fillStyle = '#334155';
      ctx.fillRect(-hw, -hh, 5, h);
      ctx.fillRect(hw - 5, -hh, 5, h);
    }
    ctx.restore();
  }

  _drawPrism(ctx, sb) {
    const pts = sb.localOutline;
    if (!pts || pts.length < 3) return;
    const r = sb.prismSize || 58;
    const glow = Math.min(1, sb.prismGlow || 0);
    const customColor = sb.customColor;

    ctx.save();
    this._traceLocalOutline(ctx, pts);
    const grad = ctx.createLinearGradient(-r * 0.85, -r, r * 0.85, r * 0.55);
    if (customColor) {
      grad.addColorStop(0, shadeHex(customColor, 1.45, 0.52));
      grad.addColorStop(0.5, shadeHex(customColor, 1.0, 0.24));
      grad.addColorStop(1, shadeHex(customColor, 1.25, 0.48));
    } else {
      grad.addColorStop(0, 'rgba(224, 247, 255, 0.50)');
      grad.addColorStop(0.48, 'rgba(125, 211, 252, 0.22)');
      grad.addColorStop(1, 'rgba(196, 181, 253, 0.42)');
    }
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.clip();

    // Active optical prism rainbow sheen when a laser passes through!
    if (glow > 0.04) {
      const rg = ctx.createLinearGradient(-r * 0.7, -r * 0.4, r * 0.7, r * 0.45);
      rg.addColorStop(0, `rgba(255, 46, 99, ${(0.22 * glow).toFixed(3)})`);
      rg.addColorStop(0.35, `rgba(250, 204, 21, ${(0.2 * glow).toFixed(3)})`);
      rg.addColorStop(0.68, `rgba(34, 197, 94, ${(0.2 * glow).toFixed(3)})`);
      rg.addColorStop(1, `rgba(139, 92, 246, ${(0.26 * glow).toFixed(3)})`);
      ctx.fillStyle = rg;
      ctx.fillRect(-r, -r, r * 2, r * 2);
    }

    // Internal bevel highlight & glass glints
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(pts[0].x * 0.68, pts[0].y * 0.68);
    ctx.lineTo(pts[1].x * 0.68, pts[1].y * 0.68);
    ctx.lineTo(pts[2].x * 0.68, pts[2].y * 0.68);
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-r * 0.35, -r * 0.15);
    ctx.lineTo(r * 0.12, -r * 0.62);
    ctx.stroke();
    ctx.restore();

    // Luminous crystal outer edge
    ctx.save();
    if (glow > 0.05) {
      ctx.shadowColor = '#7dd3fc';
      ctx.shadowBlur = 10 + glow * 10;
    }
    this._traceLocalOutline(ctx, pts);
    ctx.strokeStyle = customColor ? shadeHex(customColor, 1.55, 0.92) : glow > 0.05 ? '#e0f2fe' : '#bae6fd';
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.restore();
  }

  _drawPhotoSensor(ctx, sb) {
    const { w, h } = sb;
    const hw = w * 0.5;
    const hh = h * 0.5;
    const isBlockedMode = sb.sensorTrigger === 'blocked';
    const isLit = Boolean(sb.sensorLit);
    const activeOut = Boolean(sb.sensorActiveOut);
    const hitCol = sb.sensorHitColor || '#38bdf8';
    const filterKey = sb.sensorFilter || 'any';
    const filterHex = filterKey !== 'any' ? LASER_COLOR_PRESETS[filterKey]?.hex || '#f59e0b' : null;

    ctx.save();
    // Main optical detector housing
    this._roundRect(ctx, -hw, -hh, w, h, 6);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = activeOut ? (isBlockedMode ? '#fb7185' : hitCol) : '#475569';
    ctx.lineWidth = activeOut ? 2.2 : 1.6;
    ctx.stroke();

    // Copper electrical terminal lugs on top/bottom edges
    ctx.fillStyle = activeOut ? '#facc15' : '#b45309';
    ctx.fillRect(-5, -hh - 2.5, 10, 3.5);
    ctx.fillRect(-5, hh - 1, 10, 3.5);

    // Central 360-degree photodiode crystal dome
    const domeR = Math.min(hw, hh) * 0.66;
    const domeCol = isLit
      ? hitCol
      : activeOut && isBlockedMode
      ? '#f43f5e'
      : '#334155';

    if (isLit || activeOut) {
      ctx.shadowColor = domeCol;
      ctx.shadowBlur = 14;
    }
    const dg = ctx.createRadialGradient(-2, -2, 1, 0, 0, domeR);
    dg.addColorStop(0, isLit || activeOut ? '#ffffff' : '#94a3b8');
    dg.addColorStop(0.55, domeCol);
    dg.addColorStop(1, '#0f172a');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(0, 0, domeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Color-filter optical ring when a specific wavelength filter is set
    if (filterHex) {
      ctx.strokeStyle = filterHex;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, domeR + 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Small mode badge on the side: inverted tripwire dot or standard lit indicator
    ctx.fillStyle = isBlockedMode ? (activeOut ? '#ff2e63' : '#22c55e') : activeOut ? '#facc15' : '#64748b';
    ctx.beginPath();
    ctx.arc(hw - 6, -hh + 6, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawThermalEmitter(ctx, sb) {
    const { w, h, thermalMode, isFiring } = sb;
    const isCooler = thermalMode === 'cooler';
    const power = sb.thermalPower ?? 1.0;

    // Active flame jet or cryo frost cone pointing forward (+x)
    if (isFiring) {
      const flicker = 0.88 + Math.sin(this.time * 54 + sb.id) * 0.14;
      const len = (95 + power * 72) * flicker;
      const spread = (isCooler ? 38 : 30) * (0.7 + power * 0.3);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const grad = ctx.createLinearGradient(w / 2 + 4, 0, w / 2 + 4 + len, 0);
      if (isCooler) {
        grad.addColorStop(0, 'rgba(224, 247, 255, 0.9)');
        grad.addColorStop(0.4, 'rgba(56, 189, 248, 0.55)');
        grad.addColorStop(1, 'rgba(14, 165, 233, 0)');
      } else {
        grad.addColorStop(0, 'rgba(147, 197, 253, 0.95)');
        grad.addColorStop(0.22, 'rgba(253, 224, 71, 0.9)');
        grad.addColorStop(0.55, 'rgba(249, 115, 22, 0.72)');
        grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(w / 2 + 4, -h * 0.25);
      ctx.lineTo(w / 2 + 4 + len, -spread);
      ctx.lineTo(w / 2 + 4 + len * 1.08, 0);
      ctx.lineTo(w / 2 + 4 + len, spread);
      ctx.lineTo(w / 2 + 4, h * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Emitter casing
    this._roundRect(ctx, -w / 2, -h / 2, w - 4, h, 5);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = isFiring ? (isCooler ? '#38bdf8' : '#fb923c') : '#64748b';
    ctx.lineWidth = 1.7;
    ctx.stroke();

    // Nozzle shroud (+x)
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 5, -h * 0.34);
    ctx.lineTo(w / 2 + 5, -h * 0.44);
    ctx.lineTo(w / 2 + 5, h * 0.44);
    ctx.lineTo(w / 2 - 5, h * 0.34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Status indicator strip
    ctx.fillStyle = isCooler ? '#38bdf8' : '#f97316';
    ctx.fillRect(-w / 2 + 6, -h / 2 + 3, 6, h - 6);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '800 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isCooler ? 'ICE' : 'HOT', -2, 0.5);
  }

  _drawThruster(ctx, sb) {
    const { w, h, isFiring } = sb;
    const tScale = sb.thrusterScale || 1.0;

    // Flickering multi-layer jet exhaust cone when firing (scales cleanly with thruster size!)
    if (isFiring) {
      const flicker = 0.85 + Math.sin(this.time * 68) * 0.18 + Math.random() * 0.16;
      const flameLen = (24 + (sb.thrust || 900) * 0.024) * Math.max(0.65, tScale * 0.85) * flicker;
      const nozOff = w / 2 + 4 * tScale;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Outer orange-red plume
      const grad = ctx.createLinearGradient(-nozOff, 0, -nozOff - flameLen, 0);
      grad.addColorStop(0, 'rgba(255, 245, 200, 0.95)');
      grad.addColorStop(0.35, 'rgba(251, 146, 60, 0.85)');
      grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-nozOff, -h * 0.38);
      ctx.lineTo(-nozOff - flameLen, 0);
      ctx.lineTo(-nozOff, h * 0.38);
      ctx.closePath();
      ctx.fill();

      // Inner white-hot shock diamond core
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.moveTo(-nozOff, -h * 0.18);
      ctx.lineTo(-nozOff - flameLen * 0.48, 0);
      ctx.lineTo(-nozOff, h * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Rear bell nozzle (exhaust side = -x)
    const bellOut = 6 * tScale;
    const bellIn = 4 * tScale;
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = Math.max(1.2, 1.5 * Math.min(1.5, tScale));
    ctx.beginPath();
    ctx.moveTo(-w / 2 + bellIn, -h * 0.3);
    ctx.lineTo(-w / 2 - bellOut, -h * 0.48);
    ctx.lineTo(-w / 2 - bellOut, h * 0.48);
    ctx.lineTo(-w / 2 + bellIn, h * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Main thruster casing
    this._roundRect(ctx, -w / 2 + 3 * tScale, -h / 2, w - 3 * tScale, h, Math.max(3, 5 * tScale));
    const bodyGrad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    bodyGrad.addColorStop(0, '#64748b');
    bodyGrad.addColorStop(0.5, '#334155');
    bodyGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.strokeStyle = isFiring ? '#fb923c' : sb.selfHeat ? '#f97316' : '#94a3b8';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Accent heat band (glows brighter when selfHeat is enabled!)
    ctx.fillStyle = sb.selfHeat ? (isFiring ? '#fde047' : '#fb923c') : isFiring ? '#f97316' : '#ea580c';
    ctx.fillRect(-w / 2 + 8 * tScale, -h / 2 + 2, Math.max(4, 7 * tScale), h - 4);
    if (sb.selfHeat) {
      // Subtle glowing thermal core strip indicating active self-heating chamber
      ctx.fillStyle = isFiring ? 'rgba(255, 237, 213, 0.85)' : 'rgba(251, 146, 60, 0.45)';
      ctx.fillRect(-w * 0.05, -h * 0.16, w * 0.32, h * 0.32);
    }

    // Forward thrust chevron arrow (+x)
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(2, -5);
    ctx.lineTo(9, 0);
    ctx.lineTo(2, 5);
    ctx.stroke();
  }

  _drawSpawner(ctx, sb) {
    const { w, h, pulse } = sb;
    ctx.shadowColor = '#818cf8';
    ctx.shadowBlur = 8 + pulse * 18;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 7);
    ctx.fillStyle = '#312e81';
    ctx.fill();
    ctx.strokeStyle = '#a5b4fc';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#e0e7ff';
    ctx.beginPath();
    ctx.moveTo(w / 2 - 4, 0);
    ctx.lineTo(w / 2 - 14, -7);
    ctx.lineTo(w / 2 - 14, 7);
    ctx.closePath();
    ctx.fill();

    // Clean geometric label (no emoji)
    ctx.fillStyle = '#c7d2fe';
    ctx.font = '700 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tagMap = {
      ball: 'BAL',
      wood: 'BOX',
      ice: 'ICE',
      tnt: 'TNT',
      glass: 'GLS',
      metalBall: 'MTL',
      ragdoll: 'RAG',
      water: 'H2O',
      oil: 'OIL',
      magma: 'LVA',
      acid: 'ACD',
    };
    ctx.fillText(tagMap[sb.spawnType] || 'OBJ', -6, 1);
  }

  _drawVoidBlock(ctx, sb) {
    const { w, h, pulse, filterMode } = sb;
    const accent =
      filterMode === 'water' ? '#38bdf8' : filterMode === 'bodies' ? '#fb923c' : '#f43f5e';
    const glow = 6 + (pulse || 0) * 18;

    ctx.shadowColor = accent;
    ctx.shadowBlur = glow;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 5);
    ctx.fillStyle = '#141320';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Clipped interior pattern: animated diagonal hazard stripes or drain grates
    ctx.save();
    ctx.shadowBlur = 0;
    this._roundRect(ctx, -w / 2 + 2, -h / 2 + 2, w - 4, h - 4, 3);
    ctx.clip();

    const scroll = (this.time * 24) % 18;
    ctx.strokeStyle =
      filterMode === 'water'
        ? 'rgba(56, 189, 248, 0.36)'
        : filterMode === 'bodies'
        ? 'rgba(251, 146, 60, 0.36)'
        : 'rgba(244, 63, 94, 0.38)';
    ctx.lineWidth = 4;
    for (let x = -w / 2 - h - 18 + scroll; x <= w / 2 + h + 18; x += 18) {
      ctx.beginPath();
      ctx.moveTo(x, -h / 2 - 4);
      ctx.lineTo(x + h, h / 2 + 4);
      ctx.stroke();
    }
    ctx.restore();

    // Subtle crisp mode label in center when wide enough
    if (w >= 54) {
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const txt = filterMode === 'water' ? 'DRAIN' : filterMode === 'bodies' ? 'OBJ×' : 'VOID';
      ctx.fillText(txt, 0, 0.5);
    }
  }

  _drawBlackHole(ctx, body, isSelected, isHoveredErase) {
    const { x, y } = body.position;
    const sb = body.sb;
    const r = sb.radius;
    const isActive = sb.isFiring !== false;
    const isRepel = sb.gravityMode === 'repel';
    const primary = isRepel ? '#38bdf8' : '#a855f7';
    const ringRgba = isRepel
      ? isActive
        ? 'rgba(56, 189, 248, 0.28)'
        : 'rgba(56, 189, 248, 0.1)'
      : isActive
      ? 'rgba(168, 85, 247, 0.24)'
      : 'rgba(168, 85, 247, 0.09)';

    ctx.save();
    ctx.setLineDash([6, 8]);
    ctx.strokeStyle = ringRgba;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, sb.pullRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (isActive) {
      const grad = ctx.createRadialGradient(x, y, r * 0.7, x, y, r * 2.8);
      if (isRepel) {
        grad.addColorStop(0, 'rgba(56, 189, 248, 0.88)');
        grad.addColorStop(0.45, 'rgba(129, 140, 248, 0.34)');
        grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      } else {
        grad.addColorStop(0, 'rgba(168, 85, 247, 0.9)');
        grad.addColorStop(0.45, 'rgba(59, 130, 246, 0.35)');
        grad.addColorStop(1, 'rgba(59, 130, 246, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r * 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.translate(x, y);
    ctx.rotate(isRepel ? -sb.spinPhase : sb.spinPhase);
    ctx.strokeStyle = isRepel ? 'rgba(186, 230, 253, 0.8)' : 'rgba(216, 180, 254, 0.75)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.35, (i * Math.PI * 2) / 3, (i * Math.PI * 2) / 3 + 1.1);
      ctx.stroke();
    }

    ctx.fillStyle = isRepel ? '#0c192c' : '#030712';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isHoveredErase ? '#ff3b5c' : isSelected ? '#38bdf8' : primary;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  _drawRagdollPart(ctx, sb) {
    const baseCol = sb.customColor || sb.color;
    if (sb.partName === 'head') {
      const r = sb.radius;
      ctx.fillStyle = baseCol;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = sb.customColor ? shadeHex(sb.customColor, 0.55) : '#78350f';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(-4, -2, 1.8, 0, Math.PI * 2);
      ctx.arc(4, -2, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 2, 3.8, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      return;
    }
    const { w, h } = sb;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, Math.min(w, h) * 0.42);
    ctx.fillStyle = baseCol;
    ctx.fill();
    ctx.strokeStyle = sb.customColor ? shadeHex(sb.customColor, 0.65) : sb.accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  _drawCarBody(ctx, sb) {
    const { w, h } = sb;
    const bodyCol = sb.customColor || sb.color;
    const isNeutral = !sb.customColor && sb.color === '#64748b';
    const cabH = Math.max(12, h * 0.54);
    const winPad = Math.max(2.5, h * 0.12);
    const cornerR = Math.max(6, Math.round(h * 0.3));
    const headW = Math.max(5, Math.round(w * 0.055));
    const headH = Math.max(6, Math.round(h * 0.27));

    ctx.fillStyle = sb.customColor ? shadeHex(sb.customColor, 0.84) : isNeutral ? '#475569' : '#ea580c';
    ctx.beginPath();
    ctx.moveTo(-w * 0.25, -h / 2);
    ctx.lineTo(-w * 0.12, -h / 2 - cabH);
    ctx.lineTo(w * 0.2, -h / 2 - cabH);
    ctx.lineTo(w * 0.34, -h / 2);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#bae6fd';
    ctx.beginPath();
    ctx.moveTo(0, -h / 2 - cabH + winPad);
    ctx.lineTo(w * 0.17, -h / 2 - cabH + winPad);
    ctx.lineTo(w * 0.28, -h / 2 - 1);
    ctx.lineTo(0, -h / 2 - 1);
    ctx.closePath();
    ctx.fill();

    this._roundRect(ctx, -w / 2, -h / 2, w, h, cornerR);
    ctx.fillStyle = bodyCol;
    ctx.fill();
    ctx.strokeStyle = sb.customColor ? shadeHex(sb.customColor, 1.55) : sb.accent || '#ffedd5';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = isNeutral ? '#cbd5e1' : '#fef08a';
    ctx.fillRect(w / 2 - headW, -h / 2 + Math.max(3, h * 0.15), headW, headH);
  }

  _drawWheel(ctx, sb) {
    const r = sb.radius;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = sb.customColor ? shadeHex(sb.customColor, 0.85) : '#475569';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = sb.customColor || '#94a3b8';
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

  _traceLocalOutline(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
  }

  _drawFreehandPolygon(ctx, sb) {
    const pts = sb.localOutline;
    if (!pts || pts.length < 3) return;
    const { customColor } = sb;
    const mat = sb.polyMaterial || 'wood';

    // Exact local bounding box from vertices (center-of-mass != bbox center on asymmetric shapes!)
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const bh = Math.max(8, maxY - minY);

    ctx.save();
    this._traceLocalOutline(ctx, pts);

    const grad = ctx.createLinearGradient(minX, minY, maxX, maxY);
    if (mat === 'wood') {
      if (customColor) {
        grad.addColorStop(0, shadeHex(customColor, 1.15));
        grad.addColorStop(1, shadeHex(customColor, 0.78));
      } else {
        grad.addColorStop(0, '#d89a5b');
        grad.addColorStop(1, '#a96b34');
      }
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.clip();
      // Subtle wood grain streaks spanning the entire true silhouette
      ctx.strokeStyle = customColor ? shadeHex(customColor, 0.48, 0.24) : 'rgba(108, 66, 29, 0.25)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let y = minY - 6; y <= maxY + 6; y += 11) {
        ctx.moveTo(minX - 6, y);
        ctx.lineTo(maxX + 6, y + 3);
      }
      ctx.stroke();
    } else if (mat === 'metal') {
      if (customColor) {
        grad.addColorStop(0, shadeHex(customColor, 1.32));
        grad.addColorStop(0.5, customColor);
        grad.addColorStop(1, shadeHex(customColor, 0.68));
      } else {
        grad.addColorStop(0, '#94a3b8');
        grad.addColorStop(0.5, '#64748b');
        grad.addColorStop(1, '#475569');
      }
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.clip();
      // Brushed metal diagonal sheen tiled across full true bounds
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let x = minX - bh; x <= maxX + bh; x += 56) {
        ctx.moveTo(x, maxY + 6);
        ctx.lineTo(x + bh * 0.72, minY - 6);
      }
      ctx.stroke();
    } else if (mat === 'ice') {
      if (customColor) {
        grad.addColorStop(0, shadeHex(customColor, 1.45, 0.85));
        grad.addColorStop(0.5, shadeHex(customColor, 1.05, 0.68));
        grad.addColorStop(1, shadeHex(customColor, 0.82, 0.58));
      } else {
        grad.addColorStop(0, 'rgba(224, 247, 255, 0.86)');
        grad.addColorStop(0.5, 'rgba(125, 211, 252, 0.7)');
        grad.addColorStop(1, 'rgba(56, 189, 248, 0.58)');
      }
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.clip();
      // Crystalline ice facets across full true bounds
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.44)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let x = minX - bh; x <= maxX + bh; x += 44) {
        ctx.moveTo(x, maxY + 4);
        ctx.lineTo(x + bh * 0.58, minY - 4);
      }
      ctx.stroke();
    } else if (mat === 'glass') {
      if (customColor) {
        grad.addColorStop(0, shadeHex(customColor, 1.38, 0.56));
        grad.addColorStop(0.5, shadeHex(customColor, 1.0, 0.28));
        grad.addColorStop(1, shadeHex(customColor, 1.18, 0.52));
      } else {
        grad.addColorStop(0, 'rgba(186, 230, 253, 0.56)');
        grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.26)');
        grad.addColorStop(1, 'rgba(125, 211, 252, 0.5)');
      }
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.clip();
      // Translucent glass diagonal specular reflections across full true bounds
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.44)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let x = minX - bh; x <= maxX + bh; x += 62) {
        ctx.moveTo(x, maxY + 4);
        ctx.lineTo(x + bh * 0.65, minY - 4);
      }
      ctx.stroke();
    } else {
      // Static stone/wall polygon
      ctx.fillStyle = customColor || '#1e293b';
      ctx.fill();
      ctx.clip();
      ctx.strokeStyle = customColor ? shadeHex(customColor, 1.5, 0.16) : 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let x = minX - bh; x <= maxX + bh; x += 18) {
        ctx.moveTo(x, minY - 4);
        ctx.lineTo(x + bh * 0.6, maxY + 4);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Crisp outer silhouette stroke (zero internal triangulation seams!)
    this._traceLocalOutline(ctx, pts);
    ctx.strokeStyle =
      mat === 'wood'
        ? customColor
          ? shadeHex(customColor, 0.52)
          : '#6c421d'
        : mat === 'metal'
        ? customColor
          ? shadeHex(customColor, 1.55)
          : '#cbd5e1'
        : mat === 'ice'
        ? customColor
          ? shadeHex(customColor, 1.55)
          : '#bae6fd'
        : mat === 'glass'
        ? customColor
          ? shadeHex(customColor, 1.5, 0.88)
          : 'rgba(186, 230, 253, 0.85)'
        : customColor
        ? shadeHex(customColor, 1.38)
        : '#475569';
    ctx.lineWidth = 1.75;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  _drawWall(ctx, sb) {
    const { w, h, customColor } = sb;
    ctx.fillStyle = customColor || '#1e293b';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = customColor ? shadeHex(customColor, 1.38) : '#475569';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(-w / 2, -h / 2, w, h);

    ctx.strokeStyle = customColor ? shadeHex(customColor, 1.6, 0.24) : 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 4, 0);
    ctx.lineTo(w / 2 - 4, 0);
    ctx.stroke();
  }

  _drawBattery(ctx, sb) {
    if (sb.powerMode === 'generator') {
      const r = sb.radius || 26;
      const genV = sb.generatedVoltage || 0;
      const lit = Math.min(1, genV / 16);

      // Outer dynamo casing
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = lit > 0.1 ? '#38bdf8' : '#64748b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Copper stator coil segments (brighten slightly when under real electrical load!)
      const loadGlow = Math.min(1, (sb.genLoad || 0) / 3.0);
      ctx.strokeStyle = loadGlow > 0.25 && lit > 0.1 ? '#fbbf24' : '#d97706';
      ctx.lineWidth = 3.2;
      for (let i = 0; i < 4; i++) {
        const a0 = i * (Math.PI / 2) + 0.2;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.72, a0, a0 + 0.9);
        ctx.stroke();
      }

      // Rotating turbine spokes
      ctx.strokeStyle = lit > 0.15 ? '#7dd3fc' : '#cbd5e1';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * (r - 2), Math.sin(a) * (r - 2));
        ctx.stroke();
      }

      // Center core glow
      ctx.fillStyle = lit > 0.1 ? `rgba(56, 189, 248, ${0.35 + lit * 0.65})` : '#334155';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (sb.powerMode === 'storage') {
      const { w, h } = sb;
      const cap = Math.max(20, sb.chargeCapacity || 100);
      const ratio = Math.max(0, Math.min(1, (sb.charge ?? 0) / cap));
      const pct = Math.round(ratio * 100);
      const state = sb.chargeState || 'idle';
      const isCharging = state === 'charging';
      const isDischarging = state === 'discharging';
      const v = Math.round(sb.voltageOut || 12);

      // Battery shell
      this._roundRect(ctx, -w / 2, -h / 2, w - 4, h, 5);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.strokeStyle = isCharging
        ? '#38bdf8'
        : isDischarging
        ? '#facc15'
        : ratio > 0.05
        ? '#10b981'
        : '#475569';
      ctx.lineWidth = 1.9;
      ctx.stroke();

      // Positive terminal nub on right side
      ctx.fillStyle = isCharging ? '#7dd3fc' : ratio > 0.05 ? '#34d399' : '#64748b';
      ctx.fillRect(w / 2 - 4, -h * 0.24, 5, h * 0.48);

      // Charge bar background & segmented live fill
      const barX = -w / 2 + 5;
      const barY = -h / 2 + 5;
      const barW = w - 14;
      const barH = h - 10;
      ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
      this._roundRect(ctx, barX, barY, barW, barH, 3);
      ctx.fill();

      if (ratio > 0.005) {
        const fillCol = isCharging
          ? '#38bdf8'
          : ratio > 0.45
          ? '#10b981'
          : ratio > 0.18
          ? '#f59e0b'
          : '#ef4444';
        ctx.fillStyle = fillCol;
        ctx.globalAlpha = 0.38;
        this._roundRect(ctx, barX, barY, Math.max(3, barW * ratio), barH, 3);
        ctx.fill();
        ctx.globalAlpha = 0.95;
        ctx.fillRect(barX, barY + barH - 4, Math.max(2, barW * ratio), 4);
        ctx.globalAlpha = 1;
      }

      // Live charge % + voltage readout
      ctx.fillStyle = isCharging ? '#e0f2fe' : '#f8fafc';
      ctx.font = '800 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tag = isCharging ? `+${pct}%` : `${pct}%`;
      ctx.fillText(tag, -2, -3.5);
      ctx.fillStyle = isDischarging ? '#fef08a' : '#94a3b8';
      ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(`${v}V`, -2, 6.5);
      return;
    }

    const { w, h } = sb;
    const active = Boolean(sb.isFiring);
    const v = Math.round(sb.voltageOut || 12);
    const hiV = v >= 24;

    this._roundRect(ctx, -w / 2, -h / 2, w - 4, h, 5);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = active ? (hiV ? '#38bdf8' : '#facc15') : '#475569';
    ctx.lineWidth = 1.9;
    ctx.stroke();

    // Positive terminal nub on right side
    ctx.fillStyle = active ? (hiV ? '#7dd3fc' : '#fde047') : '#64748b';
    ctx.fillRect(w / 2 - 4, -h * 0.24, 5, h * 0.48);

    // Charge level bar
    ctx.fillStyle = active ? (hiV ? 'rgba(56, 189, 248, 0.28)' : 'rgba(250, 204, 21, 0.24)') : 'rgba(71, 85, 105, 0.25)';
    ctx.fillRect(-w / 2 + 4, -h / 2 + 4, w - 12, h - 8);

    // Voltage label
    ctx.fillStyle = active ? (hiV ? '#e0f2fe' : '#fef08a') : '#94a3b8';
    ctx.font = '800 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${v}V`, -2, 0.5);
  }

  _drawSwitch(ctx, sb) {
    const { w, h } = sb;
    const on = Boolean(sb.switchOn);
    if (sb.switchMode === 'pressure') {
      // Flat industrial pressure plate
      const padH = on ? 4 : 7;
      ctx.fillStyle = on ? '#22c55e' : '#64748b';
      this._roundRect(ctx, -w / 2 + 4, -h / 2 - (on ? 0 : 3), w - 8, padH, 2);
      ctx.fill();

      this._roundRect(ctx, -w / 2, -h / 2 + 3, w, h - 3, 3);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.strokeStyle = on ? '#4ade80' : '#475569';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Contact terminals
      ctx.fillStyle = on ? '#fde047' : '#94a3b8';
      ctx.beginPath();
      ctx.arc(-w / 2 + 6, 2, 2.5, 0, Math.PI * 2);
      ctx.arc(w / 2 - 6, 2, 2.5, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (sb.switchMode === 'key') {
      // Key-Only Toggle Switch (immune to physical impacts — clean illuminated keycap aesthetic!)
      this._roundRect(ctx, -w / 2, -h / 2, w, h, 6);
      ctx.fillStyle = on ? '#0f293a' : '#0f172a';
      ctx.fill();
      ctx.strokeStyle = on ? '#38bdf8' : '#64748b';
      ctx.lineWidth = 1.9;
      ctx.stroke();

      // Inner keycap plate
      this._roundRect(ctx, -w / 2 + 5, -h / 2 + 4, w - 10, h - 8, 4);
      ctx.fillStyle = on ? 'rgba(56, 189, 248, 0.24)' : 'rgba(51, 65, 85, 0.45)';
      ctx.fill();
      ctx.strokeStyle = on ? '#7dd3fc' : '#475569';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Key label (e.g., K, H, Space, or KEY)
      const rawKey = sb.keyActivate || '';
      const shortKey = rawKey.startsWith('Key')
        ? rawKey.slice(3)
        : rawKey.startsWith('Digit')
        ? rawKey.slice(5)
        : rawKey === 'Space'
        ? 'SPC'
        : rawKey
        ? rawKey.slice(0, 3).toUpperCase()
        : 'KEY';
      const isPush = sb.keyActionMode === 'push';
      const isBreak = isPush && sb.pushPolarity === 'break';
      ctx.fillStyle = on ? '#e0f2fe' : '#cbd5e1';
      ctx.font = '800 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(shortKey, 0, isPush ? -2.5 : 0.5);

      if (isPush) {
        ctx.fillStyle = isBreak ? '#fbbf24' : '#7dd3fc';
        ctx.font = '700 7px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(isBreak ? 'NC' : 'NO', 0, 7.5);
      }

      // Tiny status dot at corner
      ctx.fillStyle = on ? '#4ade80' : '#475569';
      ctx.beginPath();
      ctx.arc(w / 2 - 5, -h / 2 + 5, 2.3, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    // Toggle switch housing (impact + key)
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 5);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = on ? '#22c55e' : '#64748b';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Terminal contacts
    ctx.fillStyle = on ? '#fde047' : '#94a3b8';
    ctx.beginPath();
    ctx.arc(-w * 0.28, h * 0.14, 3, 0, Math.PI * 2);
    ctx.arc(w * 0.28, h * 0.14, 3, 0, Math.PI * 2);
    ctx.fill();

    // Knife lever blade (closed flat when ON, lifted open when OFF)
    ctx.strokeStyle = on ? '#4ade80' : '#cbd5e1';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w * 0.28, h * 0.14);
    if (on) {
      ctx.lineTo(w * 0.28, h * 0.14);
    } else {
      ctx.lineTo(w * 0.18, -h * 0.34);
    }
    ctx.stroke();
  }

  _drawRelay(ctx, sb) {
    const { w, h } = sb;
    const inOn = (sb.relayInputV || 0) >= 3.0;
    const outOn = Boolean(sb.relayOutputOn);
    const delay = Math.max(0.1, sb.relayDelay || 1.0);
    const prog = Math.max(0, Math.min(1, (sb.relayTimer || 0) / delay));

    this._roundRect(ctx, -w / 2, -h / 2, w, h, 5);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = outOn ? '#c084fc' : inOn ? '#fbbf24' : '#475569';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // IN (left) & OUT (right) terminal pins
    ctx.fillStyle = inOn ? '#fbbf24' : '#64748b';
    ctx.beginPath();
    ctx.arc(-w / 2 + 5, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = outOn ? '#4ade80' : '#64748b';
    ctx.beginPath();
    ctx.arc(w / 2 - 5, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Mode label
    ctx.fillStyle = outOn ? '#f3e8ff' : '#cbd5e1';
    ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sb.relayMode === 'clock' ? 'CLK' : `${delay.toFixed(1)}s`, 0, -4);

    // Progress bar at bottom
    const barW = w - 20;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.fillRect(-barW / 2, 5, barW, 4);
    if (prog > 0 || outOn) {
      ctx.fillStyle = outOn ? '#4ade80' : '#c084fc';
      ctx.fillRect(-barW / 2, 5, barW * (outOn && sb.relayMode !== 'clock' ? 1 : prog), 4);
    }
  }

  _drawElectromagnet(ctx, sb) {
    const { w, h } = sb;
    const active = Boolean(sb.isFiring);
    const isRepel = sb.magnetMode === 'repel';
    const fieldCol = isRepel ? '#f43f5e' : '#38bdf8';

    // Pulsing magnetic field waves when energized (scaled cleanly with VFX quality level!)
    const fxLevel = this.vfx?.fxLevel || 'normal';
    if (active) {
      ctx.save();
      const range = Math.min(175, (sb.magnetRange || 260) * 0.52);
      if (fxLevel === 'minimal') {
        ctx.strokeStyle = fieldCol;
        ctx.globalAlpha = 0.2;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, range, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const ringCount = fxLevel === 'low' ? 2 : 3;
        const maxAlpha = fxLevel === 'low' ? 0.16 : 0.28;
        for (let i = 0; i < ringCount; i++) {
          const phase = (this.time * 1.3 + i / ringCount) % 1;
          const t = isRepel ? phase : 1 - phase;
          const rr = 22 + t * range;
          const alpha = (1 - Math.abs(t - 0.5) * 1.8) * maxAlpha;
          if (alpha <= 0.02) continue;
          ctx.strokeStyle = fieldCol;
          ctx.globalAlpha = alpha;
          ctx.lineWidth = 1.4;
          ctx.setLineDash([7, 6]);
          ctx.beginPath();
          ctx.arc(0, 0, rr, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Iron core block
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 5);
    ctx.fillStyle = '#334155';
    ctx.fill();
    ctx.strokeStyle = active ? fieldCol : '#64748b';
    ctx.lineWidth = 1.9;
    ctx.stroke();

    // Copper coil windings across middle
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 2.6;
    for (let x = -w * 0.28; x <= w * 0.28 + 1; x += 6) {
      ctx.beginPath();
      ctx.moveTo(x, -h / 2 + 2);
      ctx.lineTo(x, h / 2 - 2);
      ctx.stroke();
    }

    // Pole caps (N/S indicator strips)
    ctx.fillStyle = active ? (isRepel ? '#fb7185' : '#38bdf8') : '#94a3b8';
    ctx.fillRect(-w / 2 + 2, -h / 2 + 3, 5, h - 6);
    ctx.fillStyle = active ? (isRepel ? '#fb7185' : '#f43f5e') : '#64748b';
    ctx.fillRect(w / 2 - 7, -h / 2 + 3, 5, h - 6);
  }

  _drawPistonBase(ctx, sb) {
    const { w, h } = sb;
    const active = Boolean(sb.isFiring);

    this._roundRect(ctx, -w / 2, -h / 2, w, h, 4);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = active ? '#fbbf24' : '#64748b';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Hazard/actuator accent stripe & active LED
    ctx.fillStyle = active ? 'rgba(251, 191, 36, 0.24)' : 'rgba(148, 163, 184, 0.14)';
    ctx.fillRect(-w / 2 + 4, -h / 2 + 4, w - 12, h - 8);

    // Rod collar on front (+x)
    ctx.fillStyle = '#475569';
    ctx.fillRect(w / 2 - 5, -h * 0.36, 6, h * 0.72);

    ctx.fillStyle = active ? '#fbbf24' : '#475569';
    ctx.beginPath();
    ctx.arc(-w * 0.22, 0, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawPistonHead(ctx, sb) {
    const { w, h } = sb;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 3);
    ctx.fillStyle = '#64748b';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(w / 2 - 4, -h / 2 + 3, 3, h - 6);
  }

  _getMeterReading(sb, body) {
    const mode = METER_MODES[sb.meterMode] ? sb.meterMode : 'voltage';
    const meta = METER_MODES[mode];
    const floorY = this.sim?.worldBounds?.floorY ?? 792;
    let text = '0';
    let accent = meta.accent;

    if (mode === 'voltage') {
      const v = sb.voltage || 0;
      text = `${v.toFixed(1)}V`;
      accent = v < 2.5 ? '#64748b' : v < 18 ? '#38bdf8' : v < 36 ? '#facc15' : '#e879f9';
    } else if (mode === 'altitude') {
      const alt = Math.round(floorY - body.position.y);
      text = `${alt}px`;
    } else if (mode === 'angle') {
      let deg = ((body.angle * 180) / Math.PI) % 360;
      if (deg > 180) deg -= 360;
      if (deg < -180) deg += 360;
      text = `${deg >= 0 ? '+' : ''}${deg.toFixed(1)}°`;
    } else if (mode === 'speed') {
      const spd = Math.round(Math.hypot(body.velocity.x, body.velocity.y) * FIXED_HZ);
      text = `${spd}`;
    } else if (mode === 'rpm') {
      const rot = body.angularVelocity * FIXED_HZ;
      text = `${rot >= 0 ? '+' : ''}${rot.toFixed(1)}r/s`;
    } else if (mode === 'temp') {
      const t = Math.round(sb.temp ?? 20);
      text = `${t}°C`;
      accent = t > 300 ? '#f97316' : t < 0 ? '#38bdf8' : '#fbbf24';
    }
    return { short: meta.short, text, accent };
  }

  _drawMeter(ctx, sb, body) {
    const { w, h, customColor } = sb;
    const hw = w * 0.5;
    const hh = h * 0.5;
    const reading = this._getMeterReading(sb, body);
    const accent = customColor || reading.accent;

    ctx.save();
    // Sleek dark instrumentation housing
    this._roundRect(ctx, -hw, -hh, w, h, 5);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = shadeHex(accent, 0.9, 0.85);
    ctx.lineWidth = 1.7;
    ctx.stroke();

    // Copper electrical probe lugs on left/right sides
    ctx.fillStyle = (sb.voltage || 0) >= 2.5 ? '#facc15' : '#94a3b8';
    ctx.fillRect(-hw - 2.5, -4, 3, 8);
    ctx.fillRect(hw - 0.5, -4, 3, 8);

    // Top-center orientation chevron (useful in Angle mode!)
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, -hh + 1);
    ctx.lineTo(-3.5, -hh + 5);
    ctx.lineTo(3.5, -hh + 5);
    ctx.closePath();
    ctx.fill();

    // Recessed illuminated LCD screen
    this._roundRect(ctx, -hw + 5, -hh + 11, w - 10, h - 16, 3);
    ctx.fillStyle = '#020617';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Mode micro-label on top left
    ctx.fillStyle = shadeHex(accent, 1.15, 0.92);
    ctx.font = '700 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(reading.short, -hw + 6, -hh + 6);

    // Crisp live digital readout value
    ctx.fillStyle = '#f8fafc';
    ctx.shadowColor = accent;
    ctx.shadowBlur = 6;
    ctx.font = '800 12.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(reading.text, 0, 4);
    ctx.restore();
  }

  _drawLamp(ctx, sb) {
    const { w, h } = sb;
    const lit = Math.min(1.5, sb.litLevel || 0);

    if (sb.lampMode === 'heater') {
      // Ceramic base + Nichrome heating coil
      this._roundRect(ctx, -w / 2, -h / 2, w, h, 4);
      ctx.fillStyle = '#1e293b';
      ctx.fill();
      ctx.strokeStyle = lit > 0.1 ? '#fb923c' : '#64748b';
      ctx.lineWidth = 1.7;
      ctx.stroke();

      const heatFrac = Math.max(0, Math.min(1, ((sb.temp ?? 20) - 80) / 850));
      ctx.save();
      if (lit > 0.1 || heatFrac > 0.1) {
        ctx.shadowColor = heatFrac > 0.65 ? '#fef08a' : '#f97316';
        ctx.shadowBlur = 8 + heatFrac * 14;
      }
      ctx.strokeStyle =
        heatFrac > 0.72
          ? '#fff7ed'
          : heatFrac > 0.35
          ? '#fb923c'
          : lit > 0.1
          ? '#f97316'
          : '#94a3b8';
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const startX = -w / 2 + 8;
      const endX = w / 2 - 8;
      const segs = 7;
      ctx.moveTo(startX, 0);
      for (let i = 1; i < segs; i++) {
        const px = startX + ((endX - startX) * i) / segs;
        const py = i % 2 === 1 ? -h * 0.28 : h * 0.28;
        ctx.lineTo(px, py);
      }
      ctx.lineTo(endX, 0);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // LED Lamp module with additive glow halo (respects VFX quality setting so busy scenes stay crisp!)
    const col = sb.lampColor || '#38bdf8';
    const fxLevel = this.vfx?.fxLevel || 'normal';
    if (lit > 0.05 && fxLevel !== 'minimal') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glowR = Math.max(w, h) * (fxLevel === 'low' ? 0.85 + lit * 0.45 : 1.05 + lit * 0.72);
      const grad = ctx.createRadialGradient(0, 0, 3, 0, 0, glowR);
      grad.addColorStop(0, col);
      grad.addColorStop(0.45, col);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = Math.min(fxLevel === 'low' ? 0.22 : 0.38, lit * (fxLevel === 'low' ? 0.18 : 0.34));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    this._roundRect(ctx, -w / 2, -h / 2, w, h, 8);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = lit > 0.1 ? col : '#475569';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, Math.min(w, h) * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = lit > 0.1 ? col : '#334155';
    ctx.fill();
    if (lit > 0.25) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.beginPath();
      ctx.arc(-2.5, -2.5, Math.min(w, h) * 0.13, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawFan(ctx, sb) {
    const { w, h, isFiring } = sb;
    const isSuck = sb.fanMode === 'suck';
    const isOpenBack = Boolean(sb.fanOpenBack);
    const accent = isSuck ? '#c084fc' : '#38bdf8';
    const fxLevel = this.vfx?.fxLevel || 'normal';

    // Full-range subtle airflow cone gradients (100% of fanRange front; rear 50% ONLY when fanOpenBack is ON!)
    if (isFiring && fxLevel !== 'minimal') {
      const range = sb.fanRange || 380;
      const backRange = range * 0.5;
      const halfW = h * 0.5;
      const pwrBoost = Math.min(1.45, 0.85 + (sb.fanPower || 900) / 3600);
      const frontA0 = (fxLevel === 'low' ? 0.042 : 0.082) * pwrBoost;
      const frontAMid = (fxLevel === 'low' ? 0.018 : 0.034) * pwrBoost;
      const backA0 = (fxLevel === 'low' ? 0.028 : 0.056) * pwrBoost;

      ctx.save();
      // Front side (+x, exact 100% fanRange reach)
      const fStart = w / 2;
      const fEnd = w / 2 + range;
      const fGrad = ctx.createLinearGradient(fStart, 0, fEnd, 0);
      const fRgb = isSuck ? '192, 132, 252' : '56, 189, 248';
      fGrad.addColorStop(0, `rgba(${fRgb}, ${frontA0.toFixed(3)})`);
      fGrad.addColorStop(0.55, `rgba(${fRgb}, ${frontAMid.toFixed(3)})`);
      fGrad.addColorStop(1, `rgba(${fRgb}, 0)`);
      ctx.fillStyle = fGrad;
      ctx.beginPath();
      ctx.moveTo(fStart, -halfW * 0.98);
      ctx.lineTo(fEnd, -halfW * 1.2);
      ctx.lineTo(fEnd, halfW * 1.2);
      ctx.lineTo(fStart, halfW * 0.98);
      ctx.closePath();
      ctx.fill();

      // Rear side (-x, 50% fanRange): drawn ONLY when open-back hollow duct is ON!
      if (isOpenBack) {
        const bStart = -w / 2;
        const bEnd = -w / 2 - backRange;
        const bGrad = ctx.createLinearGradient(bStart, 0, bEnd, 0);
        const bRgb = isSuck ? '56, 189, 248' : '168, 85, 247';
        bGrad.addColorStop(0, `rgba(${bRgb}, ${backA0.toFixed(3)})`);
        bGrad.addColorStop(0.6, `rgba(${bRgb}, ${(backA0 * 0.36).toFixed(3)})`);
        bGrad.addColorStop(1, `rgba(${bRgb}, 0)`);
        ctx.fillStyle = bGrad;
        ctx.beginPath();
        ctx.moveTo(bStart, -halfW * 0.98);
        ctx.lineTo(bEnd, -halfW * 1.24);
        ctx.lineTo(bEnd, halfW * 1.24);
        ctx.lineTo(bStart, halfW * 0.98);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    if (isOpenBack) {
      // Open-back hollow 2-rail duct: physical collision ONLY on top & bottom 8px armored rails!
      ctx.fillStyle = 'rgba(15, 23, 42, 0.3)';
      ctx.fillRect(-w / 2 + 1, -h / 2 + 8, w - 2, h - 16);

      // Subtle open-aperture dashed boundary lines (front + rear)
      ctx.strokeStyle = isFiring
        ? isSuck
          ? 'rgba(192, 132, 252, 0.38)'
          : 'rgba(56, 189, 248, 0.38)'
        : 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2 + 8);
      ctx.lineTo(-w / 2, h / 2 - 8);
      ctx.moveTo(w / 2, -h / 2 + 8);
      ctx.lineTo(w / 2, h / 2 - 8);
      ctx.stroke();
      ctx.setLineDash([]);

      // Top & bottom solid armored duct shroud walls (exact 8px collider rails!)
      const railH = 8;
      this._roundRect(ctx, -w / 2, -h / 2, w, railH, 2.5);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.strokeStyle = isFiring ? accent : '#64748b';
      ctx.lineWidth = 1.7;
      ctx.stroke();

      this._roundRect(ctx, -w / 2, h / 2 - railH, w, railH, 2.5);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.strokeStyle = isFiring ? accent : '#64748b';
      ctx.lineWidth = 1.7;
      ctx.stroke();
    } else {
      // Solid enclosed fan housing (front-only airflow, closed back wall)
      this._roundRect(ctx, -w / 2, -h / 2, w, h, 5);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
      ctx.strokeStyle = isFiring ? accent : '#64748b';
      ctx.lineWidth = 1.9;
      ctx.stroke();

      // Inner rotor chamber
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-w / 2 + 4, -h / 2 + 5, w - 10, h - 10);
    }

    // Animated spinning impeller blades (translucent when hollow open-back so passing objects remain crisp!)
    const phase = sb.bladePhase || 0;
    const bladeCount = h >= 120 ? 4 : 3;
    ctx.save();
    if (isOpenBack) ctx.globalAlpha = 0.62;
    ctx.strokeStyle = isFiring ? (isSuck ? '#e9d5ff' : '#bae6fd') : '#94a3b8';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    for (let i = 0; i < bladeCount; i++) {
      const a = phase + (i * Math.PI * 2) / bladeCount;
      const by = Math.sin(a) * (h * 0.35);
      const tilt = Math.cos(a) * 5;
      ctx.beginPath();
      ctx.moveTo(-4, by - tilt);
      ctx.lineTo(4, by + tilt);
      ctx.stroke();
    }
    ctx.restore();

    // Center motor hub
    ctx.fillStyle = isFiring ? accent : '#475569';
    ctx.beginPath();
    ctx.arc(0, 0, isOpenBack ? 3.5 : 4.2, 0, Math.PI * 2);
    ctx.fill();

    // Front protective vent grille bars (solid enclosed mode only)
    if (!isOpenBack) {
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.3;
      for (let y = -h * 0.36; y <= h * 0.36 + 1; y += 9) {
        ctx.beginPath();
        ctx.moveTo(w / 2 - 5, y);
        ctx.lineTo(w / 2 + 1, y);
        ctx.stroke();
      }
    }

    // Direction chevron on top shroud rail (open-back) or back wall (closed)
    const dir = isSuck ? -1 : 1;
    ctx.strokeStyle = isFiring ? accent : '#94a3b8';
    ctx.lineWidth = 1.5;
    const chevX = isOpenBack ? 0 : -w / 2 + 6;
    const chevY = isOpenBack ? -h / 2 + 4 : 0;
    const chevSz = isOpenBack ? 2.4 : 4;
    ctx.beginPath();
    ctx.moveTo(chevX - dir * 2, chevY - chevSz);
    ctx.lineTo(chevX + dir * 2.5, chevY);
    ctx.lineTo(chevX - dir * 2, chevY + chevSz);
    ctx.stroke();
  }

  _drawElectricWires(ctx, electric, uiState) {
    const wires = electric.wires;
    if (!wires || wires.length === 0) return;

    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < wires.length; i++) {
      const w = wires[i];
      const ep = electric.getWireWorldEndpoints(w);
      if (!ep) continue;
      const { a, b } = ep;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const sag = Math.min(46, dist * 0.14);
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5 + sag;
      const isSelected = uiState?.selectedWire === w;
      const hiV = w.voltage >= 24;

      // Dark insulated outer jacket
      ctx.strokeStyle = isSelected ? '#38bdf8' : 'rgba(15, 23, 42, 0.85)';
      ctx.lineWidth = isSelected ? 6.2 : 4.6;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mx, my, b.x, b.y);
      ctx.stroke();

      // Inner conductor core
      ctx.strokeStyle = isSelected
        ? '#7dd3fc'
        : w.active
        ? hiV
          ? '#38bdf8'
          : '#facc15'
        : '#64748b';
      ctx.lineWidth = w.active ? 2.6 : 2.1;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mx, my, b.x, b.y);
      ctx.stroke();

      // Animated current pulse dashes when energized!
      if (w.active) {
        ctx.save();
        ctx.strokeStyle = hiV ? '#e0f2fe' : '#fef9c3';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 11]);
        ctx.lineDashOffset = -this.time * (hiV ? 72 : 44);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx, my, b.x, b.y);
        ctx.stroke();
        ctx.restore();
      }

      // Terminal connectors
      ctx.fillStyle = w.active ? (hiV ? '#7dd3fc' : '#fde047') : '#94a3b8';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.3;
      for (const p of [a, b]) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Live continuous high-voltage plasma arc discharges across air gaps (Tesla coils / spark gaps / arc welding!)
  _drawElectricArcs(ctx, electric) {
    const arcs = electric?.activeArcs;
    if (!arcs || arcs.length === 0) return;
    const fx = this.vfx?.fxLevel || 'normal';

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < arcs.length; i++) {
      const a = arcs[i];
      const dx = a.x2 - a.x1;
      const dy = a.y2 - a.y1;
      const dist = Math.hypot(dx, dy);
      if (dist < 2) continue;
      const nx = -dy / dist;
      const ny = dx / dist;
      const segs = Math.max(4, Math.min(12, Math.round(dist / 13)));
      const jitter = Math.min(15, Math.max(3, dist * 0.14));
      const pts = [{ x: a.x1, y: a.y1 }];
      for (let s = 1; s < segs; s++) {
        const t = s / segs;
        const env = Math.sin(t * Math.PI);
        const off = (Math.random() - 0.5) * 2 * jitter * env;
        pts.push({
          x: a.x1 + dx * t + nx * off,
          y: a.y1 + dy * t + ny * off,
        });
      }
      pts.push({ x: a.x2, y: a.y2 });

      const hiV = a.voltage >= 48;
      const outerCol = hiV ? '#a855f7' : '#38bdf8';
      const midCol = hiV ? '#7dd3fc' : '#bae6fd';

      // Outer luminous plasma halo
      if (fx !== 'minimal') {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = outerCol;
        ctx.globalAlpha = fx === 'low' ? 0.34 : 0.56;
        ctx.lineWidth = (hiV ? 8.5 : 6.2) * (fx === 'low' ? 0.75 : 1);
        if (fx === 'normal') {
          ctx.shadowColor = outerCol;
          ctx.shadowBlur = hiV ? 16 : 11;
        }
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
        ctx.stroke();

        // Electrode strike plasma hotspots
        for (const ep of [pts[0], pts[pts.length - 1]]) {
          const r = hiV ? 11 : 7.5;
          const grad = ctx.createRadialGradient(ep.x, ep.y, 1, ep.x, ep.y, r);
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
          grad.addColorStop(0.45, hiV ? 'rgba(192, 132, 252, 0.7)' : 'rgba(56, 189, 248, 0.7)');
          grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(ep.x, ep.y, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Main jagged cyan bolt + white-hot core
      ctx.strokeStyle = midCol;
      ctx.lineWidth = hiV ? 3.0 : 2.3;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = hiV ? 1.45 : 1.1;
      ctx.stroke();

      // Secondary flickering micro-branch on high-voltage arcs (>= 48V, normal fx)
      if (hiV && fx === 'normal' && pts.length >= 4 && Math.random() < 0.7) {
        const bi = 1 + Math.floor(Math.random() * (pts.length - 2));
        const bp = pts[bi];
        const bAng = Math.atan2(dy, dx) + (Math.random() > 0.5 ? 1 : -1) * (0.45 + Math.random() * 0.5);
        const bLen = Math.min(26, dist * 0.3);
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.78)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(bp.x, bp.y);
        ctx.lineTo(bp.x + Math.cos(bAng) * bLen * 0.55, bp.y + Math.sin(bAng) * bLen * 0.55);
        ctx.lineTo(
          bp.x + Math.cos(bAng + (Math.random() - 0.5) * 0.5) * bLen,
          bp.y + Math.sin(bAng + (Math.random() - 0.5) * 0.5) * bLen
        );
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawNoCollideLinks(ctx, bodies, uiState) {
    const showAll = uiState?.tool === 'noCollide';
    const sel = uiState?.selectedBodies;
    if (!showAll && (!sel || sel.size === 0)) return;

    const idMap = new Map();
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.sb?.id && !b.sb._removed) idMap.set(b.sb.id, b);
    }

    const drawnPairs = new Set();
    const z = Math.max(0.25, this.camera.zoom);
    ctx.save();
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      const ids = a.sb?.customIgnoreIds;
      if (!ids || ids.length === 0 || a.sb._removed) continue;
      for (let j = 0; j < ids.length; j++) {
        const bid = ids[j];
        const b = idMap.get(bid);
        if (!b || b === a) continue;
        const lo = Math.min(a.sb.id, b.sb.id);
        const hi = Math.max(a.sb.id, b.sb.id);
        const key = `${lo}:${hi}`;
        if (drawnPairs.has(key)) continue;
        drawnPairs.add(key);

        const isSel = Boolean(sel && (sel.has(a) || sel.has(b)));
        if (!showAll && !isSel) continue;

        ctx.strokeStyle = isSel ? 'rgba(192, 132, 252, 0.82)' : 'rgba(168, 85, 247, 0.48)';
        ctx.lineWidth = (isSel ? 2.1 : 1.6) / z;
        ctx.setLineDash([7 / z, 5 / z]);
        ctx.beginPath();
        ctx.moveTo(a.position.x, a.position.y);
        ctx.lineTo(b.position.x, b.position.y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Midpoint tiny ghost-pass emblem
        const mx = (a.position.x + b.position.x) * 0.5;
        const my = (a.position.y + b.position.y) * 0.5;
        const r = 5 / z;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isSel ? '#d8b4fe' : '#a855f7';
        ctx.lineWidth = 1.4 / z;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(mx - r * 0.65, my + r * 0.65);
        ctx.lineTo(mx + r * 0.65, my - r * 0.65);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawConstraint(ctx, c, uiState) {
    const kind = c.sb?.kind;
    if (!kind || kind === 'joint' || kind === 'suspension' || kind === 'beltLink' || kind === 'boltAux') {
      return;
    }

    const pA = this.constraintPointWorld(c, 'A');
    const pB = this.constraintPointWorld(c, 'B');
    if (!pA || !pB) return;

    const isSelected = uiState?.selectedConstraint === c;

    ctx.save();
    if (kind === 'pistonRod') {
      // Chrome linear actuator shaft connecting piston base to sliding ram head!
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 10;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (kind === 'chainLink') {
      ctx.fillStyle = '#fde68a';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc((pA.x + pB.x) * 0.5, (pA.y + pB.y) * 0.5, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (kind === 'bolt') {
      const comp = c.sb.companion;
      const p1 = pB;
      const p2 = comp ? this.constraintPointWorld(comp, 'B') : pB;
      const cx = (p1.x + p2.x) * 0.5;
      const cy = (p1.y + p2.y) * 0.5;
      const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);

      ctx.translate(cx, cy);
      if (isSelected) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.rotate(ang);
      const r = 7;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const hx = Math.cos(a) * r;
        const hy = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
      ctx.fillStyle = c.sb.breakable ? '#f97316' : '#94a3b8';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-3.2, 0);
      ctx.lineTo(3.2, 0);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (kind === 'pin' || kind === 'motorPin') {
      const cx = pB.x;
      const cy = pB.y;
      const drivenBody = (c.bodyB && !c.bodyB.isStatic && c.bodyB) || (c.bodyA && !c.bodyA.isStatic && c.bodyA) || null;
      const hostBody = drivenBody === c.bodyB ? c.bodyA : c.bodyB;
      const motor = drivenBody?.sb?.motorRadPerSec || 0;
      const isBrake = Boolean(drivenBody?.sb?.motorBrake);
      const isMotor = Math.abs(motor) > 0.01;
      const isElecMotor = isMotor && Boolean(drivenBody?.sb?.electricControlled);
      const elecV = Math.max(
        drivenBody?.sb?.axleVoltage || 0,
        drivenBody?.sb?.voltage || 0,
        hostBody?.sb?.voltage || 0
      );
      const elecActive = isElecMotor && elecV >= 3.0;

      if (isSelected) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(cx, cy, 12.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Electric Motor Pin outer halo ring (glows & spins when powered, dim dashed ring when idle!)
      if (isElecMotor) {
        ctx.save();
        ctx.translate(cx, cy);
        if (elecActive) {
          ctx.rotate(this.time * Math.sign(motor) * 4.5);
          ctx.strokeStyle = elecV >= 24 ? '#38bdf8' : '#facc15';
          ctx.lineWidth = 2.0;
          ctx.setLineDash([5, 4]);
        } else {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([3, 3]);
        }
        ctx.beginPath();
        ctx.arc(0, 0, 9.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = isBrake
        ? '#f43f5e'
        : isElecMotor
        ? elecActive
          ? motor >= 0
            ? '#facc15'
            : '#38bdf8'
          : '#475569'
        : isMotor
        ? motor >= 0
          ? '#fbbf24'
          : '#22d3ee'
        : c.sb.breakable
        ? '#fb923c'
        : '#e2e8f0';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, isMotor || isBrake ? 5.6 : 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (c.bodyA && c.bodyB) {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(cx, cy, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (kind === 'spring') {
      if (isSelected) {
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 12;
      }
      this._drawSpringCoil(ctx, pA, pB, isSelected ? '#7dd3fc' : '#38bdf8');
    } else if (kind === 'rope') {
      if (isSelected) {
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 12;
      }
      ctx.strokeStyle = isSelected ? '#7dd3fc' : '#eab308';
      ctx.lineWidth = isSelected ? 3.8 : 2.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();

      ctx.fillStyle = '#fef08a';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.4;
      for (const p of [pA, pB]) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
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

    const lead = Math.min(10, dist * 0.16);
    const coilLen = Math.max(2, dist - lead * 2);
    const coils = Math.max(6, Math.min(20, Math.floor(coilLen / 10)));
    const amp = 6.5;

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(a.x + ux * lead, a.y + uy * lead);
    for (let i = 1; i < coils; i++) {
      const t = i / coils;
      const side = i % 2 === 0 ? amp : -amp;
      ctx.lineTo(
        a.x + ux * (lead + coilLen * t) + px * side,
        a.y + uy * (lead + coilLen * t) + py * side
      );
    }
    ctx.lineTo(b.x - ux * lead, b.y - uy * lead);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    // Precision pin anchors at exact attachment points
    ctx.fillStyle = '#e0f2fe';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    for (const p of [a, b]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  _drawDimensionTag(ctx, x, y, text) {
    ctx.save();
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    const w = ctx.measureText(text).width + 12;
    const h = 20;
    this._roundRect(ctx, x - w / 2, y - h - 10, w, h, 5);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y - h / 2 - 10);
    ctx.restore();
  }

  _drawToolOverlay(ctx, uiState) {
    // Snap crosshair indicator when grid snap is active
    if (uiState.snapEnabled && uiState.snappedWorld && uiState.tool !== 'grab' && uiState.tool !== 'erase') {
      const s = uiState.snappedWorld;
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(s.x - 6, s.y);
      ctx.lineTo(s.x + 6, s.y);
      ctx.moveTo(s.x, s.y - 6);
      ctx.lineTo(s.x, s.y + 6);
      ctx.stroke();
      ctx.restore();
    }

    // Generator center terminal snap guide when hovering a Generator with the Wire tool!
    if (uiState.wireGenSnap) {
      const gs = uiState.wireGenSnap;
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(gs.pt.x, gs.pt.y, 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.beginPath();
      ctx.arc(gs.pt.x, gs.pt.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(gs.pt.x - 9, gs.pt.y);
      ctx.lineTo(gs.pt.x + 9, gs.pt.y);
      ctx.moveTo(gs.pt.x, gs.pt.y - 9);
      ctx.lineTo(gs.pt.x, gs.pt.y + 9);
      ctx.stroke();
      this._drawDimensionTag(ctx, gs.pt.x, gs.pt.y - 16, '発電機の真ん中にスナップ');
      ctx.restore();
    }

    // Axle-Pin insulated motor terminal snap guide when hovering a pin with the Wire tool!
    if (uiState.wirePinSnap) {
      const ps = uiState.wirePinSnap;
      ctx.save();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(ps.pt.x, ps.pt.y, 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
      ctx.beginPath();
      ctx.arc(ps.pt.x, ps.pt.y, 9, 0, Math.PI * 2);
      ctx.fill();
      this._drawDimensionTag(ctx, ps.pt.x, ps.pt.y - 14, '軸ピン端子にスナップ (給電)');
      ctx.restore();
    }

    // Center-snap target guide when hovering a Gear / Wheel / Axle Pin with the Generator tool!
    if (uiState.generatorSnapTarget && !uiState.dragPreview) {
      const gt = uiState.generatorSnapTarget;
      const gx = gt.pt ? gt.pt.x : gt.position.x;
      const gy = gt.pt ? gt.pt.y : gt.position.y;
      const gr = gt.radius || Math.max(16, Math.min(28, Math.round((gt.sb?.coreRadius || gt.sb?.radius || 28) * 0.56)));
      const tag = gt.kind === 'pin' ? '軸ピン中心スナップ · 発電機取付' : '中心スナップ · 発電機取付';
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(gx, gy, gr + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
      ctx.beginPath();
      ctx.arc(gx, gy, gr, 0, Math.PI * 2);
      ctx.fill();
      // Center crosshair
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(gx - 9, gy);
      ctx.lineTo(gx + 9, gy);
      ctx.moveTo(gx, gy - 9);
      ctx.lineTo(gx, gy + 9);
      ctx.stroke();
      this._drawDimensionTag(ctx, gx, gy - gr - 6, tag);
      ctx.restore();
    }

    // Active mouse grab tether (exact Matter.js attachment world point)
    if (uiState.grabConstraint) {
      const c = uiState.grabConstraint;
      const pA = this.constraintPointWorld(c, 'A');
      const pB = this.constraintPointWorld(c, 'B');
      if (pA && pB) {
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.arc(pB.x, pB.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Freehand / CAD Vertex-Click Polygon live drawing preview!
    if (uiState.polyDraft && uiState.polyDraft.points.length > 0) {
      const { points, mode, material, cursorPt, closeReady, shiftSnapped } = uiState.polyDraft;
      const matFill =
        material === 'metal'
          ? 'rgba(148, 163, 184, 0.30)'
          : material === 'ice'
          ? 'rgba(165, 243, 252, 0.34)'
          : material === 'glass'
          ? 'rgba(125, 211, 252, 0.26)'
          : material === 'wall'
          ? 'rgba(51, 65, 85, 0.42)'
          : 'rgba(216, 154, 91, 0.30)';
      const matStroke = closeReady ? '#22c55e' : shiftSnapped ? '#fbbf24' : '#38bdf8';

      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // Preview closed fill silhouette
      if (points.length >= 2) {
        ctx.fillStyle = matFill;
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
        if (mode === 'vertex' && cursorPt && !closeReady) ctx.lineTo(cursorPt.x, cursorPt.y);
        ctx.closePath();
        ctx.fill();
      }

      // Solid drawn edges
      ctx.strokeStyle = matStroke;
      ctx.lineWidth = 2.2 / Math.max(0.5, this.camera.zoom);
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      ctx.stroke();

      // Closing dashed preview segment (to start vertex or live rubber-band cursor)
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = closeReady ? '#4ade80' : 'rgba(226, 232, 240, 0.78)';
      ctx.lineWidth = 1.6 / Math.max(0.5, this.camera.zoom);
      ctx.beginPath();
      const lastPt = points[points.length - 1];
      if (mode === 'vertex' && cursorPt) {
        ctx.moveTo(lastPt.x, lastPt.y);
        ctx.lineTo(closeReady ? points[0].x : cursorPt.x, closeReady ? points[0].y : cursorPt.y);
        if (!closeReady && points.length >= 2) {
          ctx.lineTo(points[0].x, points[0].y);
        }
      } else if (points.length >= 2) {
        ctx.moveTo(lastPt.x, lastPt.y);
        ctx.lineTo(points[0].x, points[0].y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Start vertex close ring & vertex dots (for CAD click mode)
      const z = Math.max(0.4, this.camera.zoom);
      if (mode === 'vertex') {
        for (let i = 0; i < points.length; i++) {
          ctx.fillStyle = i === 0 ? (closeReady ? '#4ade80' : '#fbbf24') : '#e0f2fe';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.3 / z;
          ctx.beginPath();
          ctx.arc(points[i].x, points[i].y, (i === 0 ? 5.2 : 3.6) / z, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        if (closeReady) {
          ctx.strokeStyle = '#4ade80';
          ctx.lineWidth = 2 / z;
          ctx.beginPath();
          ctx.arc(points[0].x, points[0].y, 11 / z, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(points[0].x, points[0].y, 4.5 / z, 0, Math.PI * 2);
        ctx.fill();
      }

      const tagPt = mode === 'vertex' && cursorPt ? cursorPt : lastPt;
      const hintTxt =
        mode === 'vertex'
          ? closeReady
            ? `クリックで確定 (${points.length}頂点)`
            : points.length >= 3
            ? `${points.length}頂点 · 始点クリック/Enterで確定${shiftSnapped ? ' (15°)' : ''}`
            : `頂点 ${points.length} (3点以上で確定)`
          : `フリーハンド作図 (離して切り出し)`;
      this._drawDimensionTag(ctx, tagPt.x, tagPt.y - 16 / z, hintTxt);
      ctx.restore();
    }

    // Drag-to-draw previews (Algodoo style box/circle/line/constraint sizing)
    if (uiState.dragPreview) {
      const { start, end, tool } = uiState.dragPreview;
      ctx.save();
      if (tool === 'spring') {
        ctx.globalAlpha = 0.8;
        this._drawSpringCoil(ctx, start, end, '#38bdf8');
        const dist = Math.round(Math.hypot(end.x - start.x, end.y - start.y));
        this._drawDimensionTag(ctx, (start.x + end.x) / 2, (start.y + end.y) / 2, `L=${dist}`);
      } else if (tool === 'rope') {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([8, 5]);
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
        const dist = Math.round(Math.hypot(end.x - start.x, end.y - start.y));
        this._drawDimensionTag(ctx, (start.x + end.x) / 2, (start.y + end.y) / 2, `L=${dist}`);
      } else if (tool === 'wire') {
        const dist = Math.hypot(end.x - start.x, end.y - start.y);
        const sag = Math.min(46, dist * 0.14);
        const mx = (start.x + end.x) * 0.5;
        const my = (start.y + end.y) * 0.5 + sag;
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.6;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.quadraticCurveTo(mx, my, end.x, end.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(start.x, start.y, 4.5, 0, Math.PI * 2);
        ctx.arc(end.x, end.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        const pinTag = uiState.wireDragPinTag ? ' · 軸ピン給電' : '';
        this._drawDimensionTag(ctx, mx, my - 6, `導線接続 L=${Math.round(dist)}${pinTag}`);
      } else if (tool === 'noCollide') {
        const isUnlink = Boolean(uiState.noCollideUnlinkPreview);
        const col = isUnlink ? '#fb7185' : '#c084fc';
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(start.x, start.y, 4.5, 0, Math.PI * 2);
        ctx.arc(end.x, end.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        this._drawDimensionTag(
          ctx,
          (start.x + end.x) * 0.5,
          (start.y + end.y) * 0.5 - 6,
          isUnlink ? '干渉回避リンクを解除' : '干渉回避リンク (不可視・無限長)'
        );
      } else if (tool === 'wood' || tool === 'ice' || tool === 'metal' || tool === 'glass') {
        const w = Math.abs(end.x - start.x);
        const h = Math.abs(end.y - start.y);
        if (w > 12 || h > 12) {
          const rx = Math.min(start.x, end.x);
          const ry = Math.min(start.y, end.y);
          const rw = Math.max(14, w);
          const rh = Math.max(14, h);
          ctx.fillStyle =
            tool === 'ice'
              ? 'rgba(165, 243, 252, 0.34)'
              : tool === 'glass'
              ? 'rgba(125, 211, 252, 0.25)'
              : tool === 'metal'
              ? 'rgba(148, 163, 184, 0.28)'
              : 'rgba(216, 154, 91, 0.28)';
          ctx.strokeStyle = uiState.shiftConstrained ? '#fbbf24' : '#38bdf8';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 4]);
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeRect(rx, ry, rw, rh);
          const sqTag = uiState.shiftConstrained ? ' (正方形)' : '';
          this._drawDimensionTag(ctx, rx + rw / 2, ry, `${Math.round(rw)} × ${Math.round(rh)}${sqTag}`);
        }
      } else if (tool === 'belt') {
        const g1 = uiState.beltStartGear;
        const g2 = uiState.beltEndGear;
        const toothed = uiState.beltToothed !== false;
        const pulleyRad = (b) => {
          if (!b) return 34;
          if (b.sb.kind === 'gear') return (b.sb.pitchRadius || b.sb.radius * 0.85) + (toothed ? 10 : 12);
          return (b.sb.radius || 28) + 6;
        };
        const c1 = g1 ? g1.position : start;
        const r1 = pulleyRad(g1);
        const c2 = g2 ? g2.position : end;
        const r2 = pulleyRad(g2);
        const loop = computeBeltLoopPoints(c1, r1, c2, r2, 14);
        if (loop && loop.pts.length > 2) {
          ctx.strokeStyle = toothed ? '#fbbf24' : '#38bdf8';
          ctx.lineWidth = 5;
          ctx.setLineDash(toothed ? [8, 4] : []);
          ctx.beginPath();
          ctx.moveTo(loop.pts[0].x, loop.pts[0].y);
          for (let i = 1; i < loop.pts.length; i++) {
            ctx.lineTo(loop.pts[i].x, loop.pts[i].y);
          }
          ctx.closePath();
          ctx.stroke();
          ctx.setLineDash([]);
          for (const g of [g1, g2]) {
            if (!g) continue;
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(g.position.x, g.position.y, g.sb.radius + 5, 0, Math.PI * 2);
            ctx.stroke();
          }
          const midX = (c1.x + c2.x) * 0.5;
          const midY = Math.min(c1.y - r1, c2.y - r2);
          const lbl = toothed ? '歯付きベルト' : 'フラットベルト';
          this._drawDimensionTag(ctx, midX, midY, `${lbl} ${loop.linkCount}節`);
        }
      } else if (tool === 'ball' || tool === 'metalBall') {
        const r = Math.hypot(end.x - start.x, end.y - start.y);
        if (r > 10) {
          const clamped = Math.max(10, Math.min(400, r));
          ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.arc(start.x, start.y, clamped, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          this._drawDimensionTag(ctx, start.x, start.y - clamped, `R=${Math.round(clamped)}`);
        }
      } else if (tool === 'gear') {
        const isBolt = uiState.gearMountType === 'bolt';
        const isNone = uiState.gearMountType === 'none';
        const isGen = uiState.gearMountType === 'generator';
        const mountHost = isNone ? null : uiState.mountHostBody;
        if (mountHost) {
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(
            mountHost.bounds.min.x - 3,
            mountHost.bounds.min.y - 3,
            mountHost.bounds.max.x - mountHost.bounds.min.x + 6,
            mountHost.bounds.max.y - mountHost.bounds.min.y + 6
          );
          ctx.setLineDash([]);
        }
        const hostTag = isNone
          ? ' · 固定なし'
          : isGen
          ? mountHost
            ? ' · 発電機付 (軸ピン取付)'
            : ' · 発電機付'
          : mountHost
          ? isBolt
            ? ' · ボルト取付'
            : ' · 軸ピン取付'
          : isBolt
          ? ' · ボルト固定'
          : '';
        const r = Math.hypot(end.x - start.x, end.y - start.y);
        if (r > 10) {
          const geom = computeGearGeometry(r);
          ctx.save();
          ctx.translate(start.x, start.y);
          // Draw exact constant-size gear teeth preview!
          ctx.fillStyle = isGen
            ? 'rgba(56, 189, 248, 0.22)'
            : isBolt || isNone
            ? 'rgba(148, 163, 184, 0.24)'
            : 'rgba(245, 158, 11, 0.22)';
          ctx.strokeStyle = isGen ? '#38bdf8' : isBolt || isNone ? '#94a3b8' : '#fbbf24';
          ctx.lineWidth = 1.4;
          const toothLen = geom.toothDepth + 4;
          const toothDist = geom.pitchRadius - 1.5;
          for (let i = 0; i < geom.teeth; i++) {
            const a = (i / geom.teeth) * Math.PI * 2;
            ctx.save();
            ctx.rotate(a);
            ctx.fillRect(toothDist - toothLen / 2, -geom.toothWidth / 2, toothLen, geom.toothWidth);
            ctx.strokeRect(toothDist - toothLen / 2, -geom.toothWidth / 2, toothLen, geom.toothWidth);
            ctx.restore();
          }
          ctx.beginPath();
          ctx.arc(0, 0, geom.coreRadius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          // Pitch circle guide (shows exact meshing circle!)
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
          ctx.beginPath();
          ctx.arc(0, 0, geom.pitchRadius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          // Built-in dynamo preview inside gear center!
          if (isGen) {
            const gr = Math.max(15, Math.min(28, Math.round(geom.coreRadius * 0.56)));
            ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.arc(0, 0, gr, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
          this._drawDimensionTag(
            ctx,
            start.x,
            start.y - geom.outerRadius,
            `${geom.teeth}枚  R=${Math.round(geom.outerRadius)}${hostTag}`
          );
        } else if (mountHost || isBolt || isGen) {
          ctx.fillStyle = isGen ? '#38bdf8' : isBolt ? '#94a3b8' : '#fbbf24';
          ctx.beginPath();
          ctx.arc(start.x, start.y, isGen ? 12 : 7, 0, Math.PI * 2);
          ctx.fill();
          this._drawDimensionTag(ctx, start.x, start.y - 16, `歯車${hostTag}`);
        }
      } else if (tool === 'wall' || tool === 'conveyor' || tool === 'bouncer' || tool === 'void' || tool === 'mirror') {
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const len = Math.max(40, Math.hypot(dx, dy));
        const angle = Math.atan2(dy, dx);
        const cx = (start.x + end.x) / 2;
        const cy = (start.y + end.y) / 2;
        const isSplitter = tool === 'mirror' && uiState.mirrorMode === 'splitter';
        const barH = tool === 'mirror' ? 14 : 22;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.fillStyle =
          tool === 'mirror'
            ? isSplitter
              ? 'rgba(125, 211, 252, 0.36)'
              : 'rgba(226, 232, 240, 0.56)'
            : tool === 'conveyor'
            ? 'rgba(59, 130, 246, 0.35)'
            : tool === 'bouncer'
            ? 'rgba(16, 185, 129, 0.38)'
            : tool === 'void'
            ? 'rgba(244, 63, 94, 0.34)'
            : 'rgba(148, 163, 184, 0.32)';
        ctx.strokeStyle = tool === 'mirror' ? '#38bdf8' : tool === 'void' ? '#fda4af' : '#e2e8f0';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.fillRect(-len / 2, -barH / 2, len, barH);
        ctx.strokeRect(-len / 2, -barH / 2, len, barH);
        ctx.restore();
        const deg = Math.round((angle * 180) / Math.PI);
        const snapTag = uiState.shiftConstrained ? ' (15°)' : '';
        const hostTag = uiState.mountHostBody ? ' · ボルト取付' : '';
        this._drawDimensionTag(ctx, cx, cy - 12, `${Math.round(len)}px  ${deg}°${snapTag}${hostTag}`);
      } else if (tool === 'prism') {
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const dist = Math.hypot(dx, dy);
        const r = dist < 12 ? 58 : Math.max(26, Math.min(200, dist));
        const angle = dist < 12 ? 0 : Math.atan2(dy, dx) + Math.PI * 0.5;
        const halfW = r * 0.8660254;
        const halfH = r * 0.5;
        ctx.save();
        ctx.translate(start.x, start.y);
        ctx.rotate(angle);
        ctx.fillStyle = 'rgba(186, 230, 253, 0.32)';
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(halfW, halfH);
        ctx.lineTo(-halfW, halfH);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        const deg = Math.round((angle * 180) / Math.PI);
        const snapTag = uiState.shiftConstrained ? ' (15°)' : '';
        this._drawDimensionTag(ctx, start.x, start.y - r - 8, `プリズム R=${Math.round(r)}  ${deg}°${snapTag}`);
      } else if (
        tool === 'laser' ||
        tool === 'photoSensor' ||
        tool === 'spawner' ||
        tool === 'thruster' ||
        tool === 'thermal' ||
        tool === 'piston' ||
        tool === 'fan'
      ) {
        const angle = Math.atan2(end.y - start.y, end.x - start.x);
        const isCoolerPreview = tool === 'thermal' && uiState.thermalMode === 'cooler';
        const isFanSuck = tool === 'fan' && uiState.fanMode === 'suck';
        const laserPreviewHex = LASER_COLOR_PRESETS[uiState.laserColor]?.hex || '#ff2e63';
        const col =
          tool === 'laser'
            ? shadeHex(laserPreviewHex, 1.0, 0.85)
            : tool === 'photoSensor'
            ? 'rgba(56, 189, 248, 0.85)'
            : tool === 'thruster'
            ? 'rgba(251, 146, 60, 0.9)'
            : tool === 'piston'
            ? 'rgba(251, 191, 36, 0.9)'
            : tool === 'fan'
            ? isFanSuck
              ? 'rgba(192, 132, 252, 0.9)'
              : 'rgba(56, 189, 248, 0.9)'
            : tool === 'thermal'
            ? isCoolerPreview
              ? 'rgba(56, 189, 248, 0.9)'
              : 'rgba(249, 115, 22, 0.9)'
            : 'rgba(129, 140, 248, 0.85)';
        const pistonStroke = uiState.pistonStroke || 100;
        const pistonBaseW = computePistonBaseLength(pistonStroke);
        const rayLen =
          tool === 'fan'
            ? uiState.fanRange || 380
            : tool === 'piston'
            ? pistonBaseW * 0.5 + pistonStroke + 12
            : tool === 'thruster'
            ? 120
            : tool === 'thermal'
            ? 210
            : 260;
        if (tool === 'piston') {
          ctx.save();
          ctx.translate(start.x, start.y);
          ctx.rotate(angle);
          ctx.fillStyle = 'rgba(30, 41, 59, 0.72)';
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 1.8;
          ctx.fillRect(-pistonBaseW * 0.5, -14, pistonBaseW, 28);
          ctx.strokeRect(-pistonBaseW * 0.5, -14, pistonBaseW, 28);
          ctx.restore();
        }
        if (tool !== 'photoSensor') {
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.4;
          ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.moveTo(start.x, start.y);
          ctx.lineTo(start.x + Math.cos(angle) * rayLen, start.y + Math.sin(angle) * rayLen);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.save();
          ctx.translate(start.x, start.y);
          ctx.rotate(angle);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.8;
          ctx.fillRect(-21, -15, 42, 30);
          ctx.strokeRect(-21, -15, 42, 30);
          ctx.restore();
        }

        if (tool === 'fan') {
          // Fan duct & synced full-range front (+ optional rear) airflow cone outline
          const fw = uiState.fanWidth || 88;
          const halfFw = fw * 0.5;
          const fr = uiState.fanRange || 380;
          ctx.save();
          ctx.translate(start.x, start.y);
          ctx.rotate(angle);
          ctx.fillStyle = isFanSuck ? 'rgba(192, 132, 252, 0.11)' : 'rgba(56, 189, 248, 0.11)';
          ctx.beginPath();
          ctx.moveTo(17, -halfFw);
          ctx.lineTo(17 + fr, -halfFw * 1.2);
          ctx.lineTo(17 + fr, halfFw * 1.2);
          ctx.lineTo(17, halfFw);
          ctx.closePath();
          ctx.fill();
          if (uiState.fanOpenBack) {
            ctx.fillStyle = isFanSuck ? 'rgba(56, 189, 248, 0.08)' : 'rgba(168, 85, 247, 0.08)';
            ctx.beginPath();
            ctx.moveTo(-17, -halfFw);
            ctx.lineTo(-17 - fr * 0.5, -halfFw * 1.24);
            ctx.lineTo(-17 - fr * 0.5, halfFw * 1.24);
            ctx.lineTo(-17, halfFw);
            ctx.closePath();
            ctx.fill();
          }
          ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
          ctx.strokeStyle = isFanSuck ? '#c084fc' : '#38bdf8';
          ctx.lineWidth = 2;
          ctx.fillRect(-17, -halfFw, 34, fw);
          ctx.strokeRect(-17, -halfFw, 34, fw);
          ctx.restore();
        }

        if (tool === 'thruster') {
          const ts = uiState.thrusterScale || 1.0;
          const tw = 42 * ts;
          const th = 24 * ts;
          ctx.save();
          ctx.translate(start.x, start.y);
          ctx.rotate(angle);
          ctx.fillStyle = 'rgba(51, 65, 85, 0.72)';
          ctx.strokeStyle = '#fb923c';
          ctx.lineWidth = 1.8;
          ctx.fillRect(-tw / 2, -th / 2, tw, th);
          ctx.strokeRect(-tw / 2, -th / 2, tw, th);
          ctx.restore();
        }

        if (tool === 'thruster' || tool === 'piston' || tool === 'fan') {
          // Arrowhead pointing in forward thrust / extension / airflow direction
          const tx = start.x + Math.cos(angle) * rayLen;
          const ty = start.y + Math.sin(angle) * rayLen;
          ctx.save();
          ctx.translate(tx, ty);
          ctx.rotate(angle);
          ctx.fillStyle =
            tool === 'piston'
              ? '#fbbf24'
              : tool === 'fan'
              ? isFanSuck
                ? '#c084fc'
                : '#38bdf8'
              : '#fb923c';
          ctx.beginPath();
          if (isFanSuck) {
            ctx.moveTo(-6, 0);
            ctx.lineTo(8, -6);
            ctx.lineTo(8, 6);
          } else {
            ctx.moveTo(6, 0);
            ctx.lineTo(-8, -6);
            ctx.lineTo(-8, 6);
          }
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        // Highlight host body that will be bolt-welded (thruster / spawner / laser / thermal!)
        const mountHost = uiState.mountHostBody;
        if (mountHost) {
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(
            mountHost.bounds.min.x - 3,
            mountHost.bounds.min.y - 3,
            mountHost.bounds.max.x - mountHost.bounds.min.x + 6,
            mountHost.bounds.max.y - mountHost.bounds.min.y + 6
          );
          ctx.setLineDash([]);
        }

        ctx.fillStyle =
          tool === 'laser'
            ? laserPreviewHex
            : tool === 'photoSensor'
            ? '#38bdf8'
            : tool === 'thruster'
            ? '#fb923c'
            : tool === 'thermal'
            ? isCoolerPreview
              ? '#38bdf8'
              : '#f97316'
            : '#818cf8';
        ctx.beginPath();
        ctx.arc(start.x, start.y, 9, 0, Math.PI * 2);
        ctx.fill();
        const deg = Math.round((angle * 180) / Math.PI);
        const snapTag = uiState.shiftConstrained ? ' (15°)' : '';
        const hostTag = mountHost ? ' · ボルト取付' : '';
        this._drawDimensionTag(ctx, start.x, start.y - 14, `${deg}°${snapTag}${hostTag}`);
      }
      ctx.restore();
    }

    // CAD / Algodoo-style on-canvas Mouse Rotate Handle Gizmo for selected body or group
    if (uiState.rotateGizmo) {
      const g = uiState.rotateGizmo;
      const z = Math.max(0.25, this.camera.zoom);
      const accent = g.shiftSnapped ? '#fbbf24' : '#38bdf8';
      const knobR = (g.active || g.hovered ? 9.5 : 8) / z;

      ctx.save();
      // While actively dragging, show pivot crosshair & subtle circular rotation guide
      if (g.active) {
        const orbitR = Math.hypot(g.handle.x - g.pivot.x, g.handle.y - g.pivot.y);
        ctx.strokeStyle = g.shiftSnapped
          ? 'rgba(251, 191, 36, 0.36)'
          : 'rgba(56, 189, 248, 0.28)';
        ctx.lineWidth = 1.2 / z;
        ctx.setLineDash([5 / z, 4 / z]);
        ctx.beginPath();
        ctx.arc(g.pivot.x, g.pivot.y, orbitR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Pivot dot + micro crosshair
        const cr = 5 / z;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.3 / z;
        ctx.beginPath();
        ctx.moveTo(g.pivot.x - cr, g.pivot.y);
        ctx.lineTo(g.pivot.x + cr, g.pivot.y);
        ctx.moveTo(g.pivot.x, g.pivot.y - cr);
        ctx.lineTo(g.pivot.x, g.pivot.y + cr);
        ctx.stroke();
      }

      // Stem connecting body/group edge to rotate handle knob
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6 / z;
      ctx.setLineDash([4 / z, 3 / z]);
      ctx.beginPath();
      ctx.moveTo(g.anchor.x, g.anchor.y);
      ctx.lineTo(g.handle.x, g.handle.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Circular knob with rotation-arc glyph
      ctx.beginPath();
      ctx.arc(g.handle.x, g.handle.y, knobR, 0, Math.PI * 2);
      ctx.fillStyle = g.active
        ? accent
        : g.hovered
        ? 'rgba(56, 189, 248, 0.28)'
        : 'rgba(13, 20, 36, 0.92)';
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = (g.active || g.hovered ? 2.1 : 1.7) / z;
      ctx.stroke();

      // Inner rotate icon (240° arc + tiny arrowhead)
      const ir = knobR * 0.52;
      ctx.strokeStyle = g.active ? '#0a0f1c' : '#e0f2fe';
      ctx.lineWidth = 1.4 / z;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(g.handle.x, g.handle.y, ir, -Math.PI * 0.75, Math.PI * 0.55);
      ctx.stroke();
      const tipA = Math.PI * 0.55;
      const tx = g.handle.x + Math.cos(tipA) * ir;
      const ty = g.handle.y + Math.sin(tipA) * ir;
      const arr = 2.4 / z;
      ctx.beginPath();
      ctx.moveTo(tx - arr * 0.9, ty - arr * 0.6);
      ctx.lineTo(tx, ty);
      ctx.lineTo(tx + arr * 0.6, ty - arr * 0.9);
      ctx.stroke();

      if (g.active) {
        const prefix = g.isGroup ? '回転 ' : '';
        const snapTag = g.shiftSnapped ? ' (15°)' : '';
        const sign = g.isGroup && g.angleDeg > 0 ? '+' : '';
        this._drawDimensionTag(
          ctx,
          g.handle.x,
          g.handle.y - knobR - 4 / z,
          `${prefix}${sign}${g.angleDeg}°${snapTag}`
        );
      } else if (g.hovered) {
        this._drawDimensionTag(
          ctx,
          g.handle.x,
          g.handle.y - knobR - 4 / z,
          'ドラッグで回転 (Shift: 15°)'
        );
      }
      ctx.restore();
    }

    // Shift + Drag box selection marquee (Select / Grab tool)
    if (uiState.boxSelect) {
      const { start, end, count } = uiState.boxSelect;
      const rx = Math.min(start.x, end.x);
      const ry = Math.min(start.y, end.y);
      const rw = Math.abs(end.x - start.x);
      const rh = Math.abs(end.y - start.y);
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6 / this.camera.zoom;
      ctx.setLineDash([6 / this.camera.zoom, 4 / this.camera.zoom]);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
      if (rw > 14 || rh > 14) {
        this._drawDimensionTag(ctx, rx + rw / 2, ry, `範囲選択: ${count}個`);
      }
      ctx.restore();
    }

    // Active right-click drag eraser reticle
    if (uiState.isRightErasing && uiState.mouseWorld) {
      const m = uiState.mouseWorld;
      ctx.save();
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
      ctx.fillStyle = 'rgba(244, 63, 94, 0.16)';
      ctx.lineWidth = 1.8 / this.camera.zoom;
      ctx.beginPath();
      ctx.arc(m.x, m.y, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Multi-fluid pouring brush reticle (color-coded to Water / Oil / Magma / Acid!)
    if (uiState.tool === 'water' && uiState.mouseWorld) {
      const m = uiState.mouseWorld;
      const ft = uiState.fluidType || 'water';
      const strokeCol =
        ft === 'oil'
          ? 'rgba(245, 158, 11, 0.84)'
          : ft === 'magma'
          ? 'rgba(239, 68, 68, 0.88)'
          : ft === 'acid'
          ? 'rgba(132, 204, 22, 0.88)'
          : 'rgba(56, 189, 248, 0.78)';
      const fillCol =
        ft === 'oil'
          ? 'rgba(217, 119, 6, 0.16)'
          : ft === 'magma'
          ? 'rgba(239, 68, 68, 0.16)'
          : ft === 'acid'
          ? 'rgba(132, 204, 22, 0.16)'
          : 'rgba(56, 189, 248, 0.12)';
      ctx.save();
      ctx.strokeStyle = strokeCol;
      ctx.fillStyle = fillCol;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(m.x, m.y, uiState.waterSpread || 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Explosion / Cursor Force-Field tool cursor reticle (reflects blast / attract / repel mode & radius!)
    if (uiState.tool === 'boom' && uiState.mouseWorld) {
      const m = uiState.mouseWorld;
      const r = uiState.boomRadius || 230;
      const mode = uiState.boomMode || 'blast';
      const active = Boolean(uiState.cursorForceFieldActive);
      const z = Math.max(0.25, this.camera.zoom);
      ctx.save();
      if (mode === 'blast') {
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.45)';
        ctx.lineWidth = 1.5 / z;
        ctx.setLineDash([8 / z, 6 / z]);
        ctx.beginPath();
        ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(m.x, m.y, 4.5 / z, 0, Math.PI * 2);
        ctx.fillStyle = '#fb923c';
        ctx.fill();
      } else {
        const isRepel = mode === 'repel';
        const rgb = isRepel ? '56, 189, 248' : '168, 85, 247';
        const hex = isRepel ? '#38bdf8' : '#c084fc';
        if (active) {
          const grad = ctx.createRadialGradient(m.x, m.y, 4, m.x, m.y, r);
          grad.addColorStop(0, `rgba(${rgb}, 0.22)`);
          grad.addColorStop(0.55, `rgba(${rgb}, 0.08)`);
          grad.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
          ctx.fill();

          // 3 animated pulsing concentric force rings (inward for attract, outward for repel!)
          for (let k = 0; k < 3; k++) {
            const rawPhase = (this.time * 1.45 + k / 3) % 1;
            const ringFrac = isRepel ? rawPhase : 1 - rawPhase;
            const rr = Math.max(8, ringFrac * r);
            const alpha = Math.sin(ringFrac * Math.PI) * 0.55;
            ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 1.9 / z;
            ctx.beginPath();
            ctx.arc(m.x, m.y, rr, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
        ctx.strokeStyle = `rgba(${rgb}, ${active ? 0.72 : 0.45})`;
        ctx.lineWidth = (active ? 1.8 : 1.4) / z;
        ctx.setLineDash([8 / z, 6 / z]);
        ctx.beginPath();
        ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(m.x, m.y, (active ? 6.5 : 4.5) / z, 0, Math.PI * 2);
        ctx.fillStyle = hex;
        ctx.fill();
      }
      ctx.restore();
    }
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
