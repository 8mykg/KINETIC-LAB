// Main application controller: deterministic 120Hz fixed-step loop, Algodoo-style drawing,
// precision constraints, grid snap, object inspector, and zero-emoji vector UI.

import { ICONS } from './icons.js';
import { SoundEngine } from './audio.js';
import { VFXSystem } from './vfx.js';
import { SandboxSimulation } from './simulation.js';
import { SandboxRenderer } from './renderer.js';
import { PRESETS, loadPreset } from './presets.js';
import {
  FIXED_DT,
  FIXED_MS,
  toBodyWorldOffset,
  createArenaBoundaries,
  createWoodBox,
  createMetalBlock,
  createGlassPane,
  createDomino,
  createSuperBall,
  createHeavyBall,
  createTNT,
  createTimedBomb,
  createMine,
  createBouncer,
  createConveyor,
  createGear,
  createLaserEmitter,
  createSpawner,
  createBlackHole,
  createRagdoll,
  createCar,
  createWall,
  createSpringConstraint,
  createRopeConstraint,
  createPinConstraint,
  duplicateBody,
} from './entities.js';

const { Engine, Composite, Body, Constraint, Query } = window.Matter;

const TOOLS = [
  // Interact & Constraints
  { id: 'grab', cat: 'interact', name: '選択 / 掴む', hint: 'クリックで選択＆編集、物体ドラッグで移動・投擲、空白ドラッグで視点移動' },
  { id: 'boom', cat: 'interact', name: 'クリック爆破', hint: 'クリック位置に衝撃波と爆風を発生' },
  { id: 'pin', cat: 'interact', name: '軸ピン', hint: '物体を背景に回転軸で固定 / 重なった2物体を蝶番結合' },
  { id: 'spring', cat: 'interact', name: 'バネ', hint: '2点間をドラッグして正確な固定位置に伸縮バネを接続' },
  { id: 'rope', cat: 'interact', name: 'ロープ', hint: '2点間をドラッグしてロープで接続' },
  { id: 'erase', cat: 'interact', name: '消しゴム', hint: 'クリックまたはドラッグで物体・制約を削除（右クリックでも削除可）' },

  // Materials (drag-to-size supported on boxes/glass/balls/walls)
  { id: 'wood', cat: 'materials', name: '木ブロック', hint: 'ドラッグで自由サイズ作図 / クリックで標準配置（衝撃で破壊）' },
  { id: 'metal', cat: 'materials', name: '鉄ブロック', hint: 'ドラッグで自由サイズ作図 / 重くて頑丈な金属ブロック' },
  { id: 'glass', cat: 'materials', name: 'ガラス板', hint: 'ドラッグで自由サイズ作図 / 衝撃やレーザーで粉砕' },
  { id: 'domino', cat: 'materials', name: 'ドミノ', hint: '並べて連鎖倒しができるドミノ牌' },
  { id: 'ball', cat: 'materials', name: '弾性ボール', hint: 'ドラッグで半径指定 / 高反発の弾性球' },
  { id: 'metalBall', cat: 'materials', name: '鉄球', hint: 'ドラッグで半径指定 / 破壊力の高い重量球' },
  { id: 'wall', cat: 'materials', name: '固定壁', hint: 'ドラッグで任意の長さ・角度の固定スロープや壁を作図' },

  // Explosives & Destruction
  { id: 'tnt', cat: 'explosives', name: 'TNT', hint: '衝撃・爆風・レーザーで遅延連鎖起爆する爆薬ブロック' },
  { id: 'bomb', cat: 'explosives', name: '時限爆弾', hint: 'カウントダウン後に高威力で炸裂' },
  { id: 'mine', cat: 'explosives', name: '感圧地雷', hint: '設置後、接触を検知して即起爆' },
  { id: 'laser', cat: 'explosives', name: 'レーザー砲', hint: 'ドラッグで照射角度を指定（木・ガラス焼灼＆TNT起爆）' },
  { id: 'blackhole', cat: 'explosives', name: '重力特異点', hint: '周囲の動的物体を渦巻き状に引き寄せる重力場' },

  // Gizmos
  { id: 'gear', cat: 'gizmos', name: 'モーター歯車', hint: 'ドラッグで半径指定 / 噛み合わせ回転ギアを配置' },
  { id: 'conveyor', cat: 'gizmos', name: 'コンベア', hint: 'ドラッグで長さ・角度を指定して搬送ベルトを設置' },
  { id: 'bouncer', cat: 'gizmos', name: 'バウンサー', hint: 'ドラッグで幅・角度を指定して高反発ジャンプ台を設置' },
  { id: 'spawner', cat: 'gizmos', name: 'スポナー', hint: 'ドラッグで射出方向を指定してアイテムを自動生成' },
  { id: 'ragdoll', cat: 'gizmos', name: 'ラグドール', hint: '複数関節で連結された物理人形' },
  { id: 'car', cat: 'gizmos', name: '駆動車両', hint: '前後輪モーターとサスペンション付き車両' },
];

const GRAVITY_PRESETS = [
  { id: 'zero', label: '無重力', sub: '0.0G', icon: 'gravityZero', x: 0, y: 0 },
  { id: 'moon', label: '月', sub: '0.16G', icon: 'gravityMoon', x: 0, y: 0.16 },
  { id: 'mars', label: '火星', sub: '0.38G', icon: 'gravityDown', x: 0, y: 0.38 },
  { id: 'earth', label: '地球', sub: '1.0G', icon: 'gravityDown', x: 0, y: 1.0 },
  { id: 'jupiter', label: '木星', sub: '2.5G', icon: 'gravityDown', x: 0, y: 2.5 },
  { id: 'reverse', label: '反重力', sub: '-1.0G', icon: 'gravityUp', x: 0, y: -1.0 },
];

const DRAG_TOOLS = new Set([
  'spring',
  'rope',
  'wood',
  'metal',
  'glass',
  'ball',
  'metalBall',
  'gear',
  'wall',
  'conveyor',
  'bouncer',
  'laser',
  'spawner',
]);

const ARENA_W = 1400;
const ARENA_H = 820;
const GRID_STEP = 25;

class KineticLabApp {
  constructor() {
    this.canvas = document.getElementById('sandbox-canvas');
    this.sound = new SoundEngine();
    this.vfx = new VFXSystem();

    this.engine = Engine.create({
      gravity: { x: 0, y: 1.0 },
      positionIterations: 10,
      velocityIterations: 8,
    });
    this.sim = new SandboxSimulation(this.engine, this.vfx, this.sound);
    this.renderer = new SandboxRenderer(this.canvas, this.engine, this.sim, this.vfx);
    this.vfx.setViewportProvider(() => ({
      camX: this.renderer.camera.x,
      camY: this.renderer.camera.y,
      zoom: this.renderer.camera.zoom,
      viewW: this.canvas.clientWidth || window.innerWidth,
      viewH: this.canvas.clientHeight || window.innerHeight,
    }));

    this.paused = false;
    this.timeScale = 1.0;
    this.accumulator = 0;
    this.gravityPopoverOpen = false;
    this.snapEnabled = false;
    this.currentPreset = 'empty'; // Start with a clean empty workspace!
    this.activeCategory = 'interact';
    this.activeTool = 'grab';

    this.toolOpts = {
      gearMode: 'cw', // 'cw' | 'ccw' | 'free'
      conveyorSpeed: 5.0,
      spawnerType: 'ball',
      glassOrient: 'vertical',
      carDir: 1,
    };

    // Pointer & interaction state
    this.mouseWorld = { x: ARENA_W / 2, y: ARENA_H / 2 };
    this.isPointerDown = false;
    this.isPanning = false;
    this.panStartedFromBlank = false;
    this.panMoved = false;
    this.panStartScreen = null;
    this.panStartCam = null;
    this.dragStartWorld = null;
    this.dragStartBody = null;
    this.grabConstraint = null;
    this.pausedGrabBody = null;
    this.pausedGrabOffset = null;
    this.hoveredBody = null;
    this.selectedBody = null;
    this.shiftDown = false;
    this.toastTimer = null;

    this.fpsFrames = 0;
    this.fpsAccum = 0;
    this.currentFps = 60;

    this._initUI();
    this._bindInputs();
    this.loadStage(this.currentPreset, false);
    this.resetCamera();

    // Expose safe debug hook for verification
    window.__kineticLab = this;

    this.lastTime = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _snapPt(pt) {
    if (!this.snapEnabled) return { x: pt.x, y: pt.y };
    return {
      x: Math.round(pt.x / GRID_STEP) * GRID_STEP,
      y: Math.round(pt.y / GRID_STEP) * GRID_STEP,
    };
  }

  _initUI() {
    // Inject crisp SVG icons into top bar & inspector controls
    document.getElementById('play-icon').innerHTML = ICONS.pause;
    document.getElementById('btn-step').innerHTML = ICONS.step;
    document.getElementById('gravity-icon').innerHTML = ICONS.gravityDown;
    document.getElementById('snap-icon').innerHTML = ICONS.snap;
    document.getElementById('btn-mute').innerHTML = ICONS.soundOn;
    document.getElementById('reload-icon').innerHTML = ICONS.reset;
    document.getElementById('clear-icon').innerHTML = ICONS.trash;
    document.getElementById('btn-cam-reset').innerHTML = ICONS.center;
    document.getElementById('insp-dup').innerHTML = ICONS.duplicate;
    document.getElementById('insp-del').innerHTML = ICONS.trash;
    document.getElementById('insp-close').innerHTML = ICONS.close;

    // Populate presets dropdown
    const select = document.getElementById('preset-select');
    for (const p of PRESETS) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      select.appendChild(opt);
    }
    select.value = this.currentPreset;
    select.addEventListener('change', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.loadStage(select.value, true);
    });

    // Play / Pause
    document.getElementById('btn-play-pause').addEventListener('click', () => {
      this.sound.unlock();
      this.togglePause();
    });

    // Single step (1/60s = 2 fixed 120Hz substeps)
    document.getElementById('btn-step').addEventListener('click', () => {
      this.sound.unlock();
      this.stepOnce();
    });

    // Playback speed buttons
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        document.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.timeScale = parseFloat(btn.dataset.speed);
        this.showToast(`再生速度: ${this.timeScale}x（120Hz固定ステップ）`);
      });
    });

    // Gravity popover toggle + presets + X/Y sliders
    const btnGravity = document.getElementById('btn-gravity');
    const gravPopover = document.getElementById('gravity-popover');
    const gravPresetsEl = document.getElementById('grav-presets');
    const gravYSlider = document.getElementById('grav-y-slider');
    const gravXSlider = document.getElementById('grav-x-slider');

    for (const preset of GRAVITY_PRESETS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'preset-chip';
      chip.dataset.gravId = preset.id;
      chip.innerHTML = `<span class="preset-chip-name">${preset.label}</span><span class="preset-chip-val">${preset.sub}</span>`;
      chip.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.setGravity(preset.x, preset.y);
      });
      gravPresetsEl.appendChild(chip);
    }

    btnGravity.addEventListener('click', (e) => {
      e.stopPropagation();
      this.sound.unlock();
      this.sound.playClick();
      this.toggleGravityPopover();
    });

    gravPopover.addEventListener('pointerdown', (e) => e.stopPropagation());

    document.getElementById('grav-reset').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.setGravity(0, 1.0);
    });

    gravYSlider.addEventListener('input', () => {
      this.setGravity(this.engine.gravity.x, parseFloat(gravYSlider.value));
    });

    gravXSlider.addEventListener('input', () => {
      this.setGravity(parseFloat(gravXSlider.value), this.engine.gravity.y);
    });

    window.addEventListener('pointerdown', (e) => {
      if (this.gravityPopoverOpen && !gravPopover.contains(e.target) && !btnGravity.contains(e.target)) {
        this.closeGravityPopover();
      }
    });

    this._syncGravityUI();

    // Snap toggle
    const btnSnap = document.getElementById('btn-snap');
    btnSnap.addEventListener('click', () => {
      this.sound.unlock();
      this.toggleSnap();
    });

    // Mute toggle
    const btnMute = document.getElementById('btn-mute');
    btnMute.addEventListener('click', () => {
      this.sound.unlock();
      const nextMuted = !this.sound.muted;
      this.sound.setMuted(nextMuted);
      btnMute.innerHTML = nextMuted ? ICONS.soundOff : ICONS.soundOn;
      this.showToast(nextMuted ? '効果音: OFF' : '効果音: ON');
    });

    // Reload current scene
    document.getElementById('btn-reload').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.loadStage(this.currentPreset, true);
    });

    // Clear all
    document.getElementById('btn-clear').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.loadStage('empty', true);
      document.getElementById('preset-select').value = 'empty';
    });

    // Camera reset
    document.getElementById('btn-cam-reset').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.resetCamera();
    });

    // Inspector header actions
    document.getElementById('insp-dup').addEventListener('click', () => {
      this.sound.unlock();
      this.duplicateSelected();
    });
    document.getElementById('insp-del').addEventListener('click', () => {
      this.sound.unlock();
      this.deleteSelected();
    });
    document.getElementById('insp-close').addEventListener('click', () => {
      this.sound.unlock();
      this.selectBody(null);
    });

    // Category tabs
    document.querySelectorAll('.tab-btn').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.activeCategory = tab.dataset.cat;
        document.querySelectorAll('.tab-btn').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        this._renderToolList();
      });
    });

    this._renderToolList();
    this._renderSubOptions();
  }

  _renderToolList() {
    const list = document.getElementById('tool-list');
    list.innerHTML = '';
    const filtered = TOOLS.filter((t) => t.cat === this.activeCategory);
    for (const tool of filtered) {
      const btn = document.createElement('button');
      btn.className = `tool-btn${tool.id === this.activeTool ? ' active' : ''}`;
      btn.title = tool.hint;
      btn.innerHTML = `<span class="tool-icon">${ICONS[tool.id] || ''}</span><span class="tool-name">${tool.name}</span>`;
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.selectTool(tool.id);
      });
      list.appendChild(btn);
    }
  }

  selectTool(toolId) {
    const found = TOOLS.find((t) => t.id === toolId);
    if (!found) return;
    this.activeTool = toolId;
    if (this.activeCategory !== found.cat) {
      this.activeCategory = found.cat;
      document.querySelectorAll('.tab-btn').forEach((t) => {
        t.classList.toggle('active', t.dataset.cat === found.cat);
      });
    }
    this._renderToolList();
    this._renderSubOptions();
    this.canvas.style.cursor = toolId === 'grab' ? 'default' : toolId === 'erase' ? 'not-allowed' : 'crosshair';
    this.showToast(`${found.name} — ${found.hint}`);
  }

  _renderSubOptions() {
    const box = document.getElementById('sub-options');
    box.innerHTML = '';

    const makeChips = (label, options, current, onSelect) => {
      const lbl = document.createElement('span');
      lbl.className = 'sub-label';
      lbl.textContent = label;
      box.appendChild(lbl);
      for (const opt of options) {
        const b = document.createElement('button');
        b.className = `sub-chip${opt.val === current ? ' active' : ''}`;
        b.textContent = opt.label;
        b.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          onSelect(opt.val);
          this._renderSubOptions();
        });
        box.appendChild(b);
      }
      box.classList.remove('hidden');
    };

    if (this.activeTool === 'gear') {
      makeChips(
        '回転モード:',
        [
          { val: 'cw', label: '正転 (CW)' },
          { val: 'ccw', label: '逆転 (CCW)' },
          { val: 'free', label: 'フリー軸' },
        ],
        this.toolOpts.gearMode,
        (v) => (this.toolOpts.gearMode = v)
      );
      return;
    }

    if (this.activeTool === 'conveyor') {
      makeChips(
        '搬送速度:',
        [
          { val: 5.0, label: '標準 (+5)' },
          { val: 9.0, label: '高速 (+9)' },
          { val: -5.0, label: '逆送 (-5)' },
        ],
        this.toolOpts.conveyorSpeed,
        (v) => (this.toolOpts.conveyorSpeed = v)
      );
      return;
    }

    if (this.activeTool === 'spawner') {
      makeChips(
        '射出対象:',
        [
          { val: 'ball', label: '弾性ボール' },
          { val: 'wood', label: '木ブロック' },
          { val: 'tnt', label: 'TNT' },
          { val: 'glass', label: 'ガラス板' },
          { val: 'metalBall', label: '鉄球' },
          { val: 'ragdoll', label: 'ラグドール' },
        ],
        this.toolOpts.spawnerType,
        (v) => (this.toolOpts.spawnerType = v)
      );
      return;
    }

    if (this.activeTool === 'glass') {
      makeChips(
        'クリック配置向き:',
        [
          { val: 'vertical', label: '縦板' },
          { val: 'horizontal', label: '横板' },
        ],
        this.toolOpts.glassOrient,
        (v) => (this.toolOpts.glassOrient = v)
      );
      return;
    }

    if (this.activeTool === 'car') {
      makeChips(
        '進行方向:',
        [
          { val: 1, label: '右へ走行' },
          { val: -1, label: '左へ走行' },
        ],
        this.toolOpts.carDir,
        (v) => (this.toolOpts.carDir = v)
      );
      return;
    }

    box.classList.add('hidden');
  }

  selectBody(body) {
    if (body?.sb?.isBoundary) body = null;
    this.selectedBody = body;
    this._renderInspector();
  }

  _renderInspector() {
    const panel = document.getElementById('inspector');
    const body = this.selectedBody;
    if (!body || !body.sb || body.sb._removed) {
      this.selectedBody = null;
      panel.classList.add('hidden');
      return;
    }

    const sb = body.sb;
    panel.classList.remove('hidden');
    document.getElementById('insp-title').textContent = sb.label || sb.kind;
    document.getElementById('insp-subtitle').textContent = `ID #${sb.id} · ${body.isStatic ? '固定' : '動的'}`;

    const container = document.getElementById('insp-body');
    container.innerHTML = '';

    const addToggleRow = (label, value, onToggle) => {
      const row = document.createElement('div');
      row.className = 'insp-row-inline';
      row.innerHTML = `<span class="insp-label">${label}</span>`;
      const btn = document.createElement('button');
      btn.className = `insp-toggle${value ? ' on' : ''}`;
      btn.textContent = value ? 'ON' : 'OFF';
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        onToggle(!value);
        this._renderInspector();
      });
      row.appendChild(btn);
      container.appendChild(row);
    };

    const addRangeRow = (label, min, max, step, value, fmt, onChange) => {
      const row = document.createElement('div');
      row.className = 'insp-row';
      const head = document.createElement('div');
      head.className = 'insp-label';
      const valSpan = document.createElement('span');
      valSpan.className = 'insp-num';
      valSpan.textContent = fmt(value);
      head.innerHTML = `<span>${label}</span>`;
      head.appendChild(valSpan);

      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'insp-range';
      input.min = min;
      input.max = max;
      input.step = step;
      input.value = value;
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        valSpan.textContent = fmt(v);
        onChange(v);
      });
      row.appendChild(head);
      row.appendChild(input);
      container.appendChild(row);
    };

    // Static / Dynamic lock (skip gears since gears use center axle)
    if (sb.kind !== 'gear' && sb.kind !== 'blackhole' && sb.kind !== 'spawner') {
      addToggleRow('空間に固定 (Static)', body.isStatic, (next) => {
        Body.setStatic(body, next);
      });
    }

    // Destructible toggle & HP bar for destructible-capable shapes
    if (['wood', 'metal', 'glass', 'domino', 'tnt'].includes(sb.kind)) {
      addToggleRow('破壊可能', sb.destructible, (next) => {
        sb.destructible = next;
        if (next && !Number.isFinite(sb.maxHp)) {
          sb.maxHp = 80;
          sb.hp = 80;
        }
      });
      if (sb.destructible && Number.isFinite(sb.maxHp)) {
        const hpRow = document.createElement('div');
        hpRow.className = 'insp-row-inline';
        hpRow.innerHTML = `<span class="insp-label">耐久値</span><span class="insp-num">${Math.max(0, Math.round(sb.hp))} / ${Math.round(sb.maxHp)}</span>`;
        container.appendChild(hpRow);
      }
    }

    // Angle slider
    const degVal = Math.round(((body.angle * 180) / Math.PI) % 360);
    const normDeg = degVal > 180 ? degVal - 360 : degVal < -180 ? degVal + 360 : degVal;
    addRangeRow('角度', -180, 180, 1, normDeg, (v) => `${v}°`, (v) => {
      Body.setAngle(body, (v * Math.PI) / 180);
    });

    // Material physics sliders
    if (!body.isSensor) {
      addRangeRow('反発係数', 0, 1, 0.02, body.restitution, (v) => v.toFixed(2), (v) => {
        body.restitution = v;
      });
      addRangeRow('摩擦係数', 0, 1, 0.02, body.friction, (v) => v.toFixed(2), (v) => {
        body.friction = v;
      });
    }

    // Gizmo-specific parameters (motor speed also available on any dynamic body mounted on an axle pin!)
    const hasAxlePin =
      !body.isStatic &&
      Composite.allConstraints(this.engine.world).some(
        (c) => (c.sb?.kind === 'pin' || c.sb?.kind === 'motorPin') && (c.bodyA === body || c.bodyB === body)
      );

    if (sb.kind === 'gear' || sb.kind === 'wheel' || hasAxlePin) {
      addRangeRow(
        '軸モーター速度',
        -16,
        16,
        0.5,
        sb.motorRadPerSec || 0,
        (v) => `${v.toFixed(1)} rad/s`,
        (v) => {
          sb.motorRadPerSec = v;
        }
      );
    }

    if (sb.kind === 'conveyor') {
      addRangeRow(
        'ベルト速度',
        -12,
        12,
        0.5,
        sb.conveyorSpeed,
        (v) => `${v.toFixed(1)}`,
        (v) => {
          sb.conveyorSpeed = v;
        }
      );
    }

    if (sb.kind === 'bouncer') {
      addRangeRow(
        '反発パワー',
        6,
        32,
        1,
        sb.bounceStrength || 18,
        (v) => `${v}`,
        (v) => {
          sb.bounceStrength = v;
        }
      );
    }

    if (sb.kind === 'laser') {
      addToggleRow('レーザー照射', sb.laserActive, (next) => {
        sb.laserActive = next;
      });
    }

    if (sb.kind === 'spawner') {
      addRangeRow(
        '射出間隔',
        0.3,
        4.0,
        0.1,
        sb.interval,
        (v) => `${v.toFixed(1)}s`,
        (v) => {
          sb.interval = v;
        }
      );
      const selRow = document.createElement('div');
      selRow.className = 'insp-row-inline';
      selRow.innerHTML = '<span class="insp-label">射出対象</span>';
      const sel = document.createElement('select');
      sel.className = 'insp-select';
      for (const [k, label] of [
        ['ball', '弾性ボール'],
        ['wood', '木ブロック'],
        ['tnt', 'TNT'],
        ['glass', 'ガラス板'],
        ['metalBall', '鉄球'],
        ['ragdoll', 'ラグドール'],
      ]) {
        const o = document.createElement('option');
        o.value = k;
        o.textContent = label;
        sel.appendChild(o);
      }
      sel.value = sb.spawnType;
      sel.addEventListener('change', () => {
        sb.spawnType = sel.value;
      });
      selRow.appendChild(sel);
      container.appendChild(selRow);
    }
  }

  duplicateSelected() {
    if (!this.selectedBody || this.selectedBody.sb?._removed) return;
    const copy = duplicateBody(this.engine.world, this.selectedBody, 36, -36);
    if (copy) {
      this.sound.playSpawn();
      this.vfx.spawnRing(copy.position.x, copy.position.y, '#38bdf8', 26);
      this.selectBody(copy);
    }
  }

  deleteSelected() {
    if (!this.selectedBody) return;
    const b = this.selectedBody;
    this.selectBody(null);
    this.sim.removeBodySafely(b);
    this.sound.playClick();
  }

  toggleGravityPopover() {
    if (this.gravityPopoverOpen) {
      this.closeGravityPopover();
    } else {
      const btn = document.getElementById('btn-gravity');
      const pop = document.getElementById('gravity-popover');
      const rect = btn.getBoundingClientRect();
      const left = Math.min(window.innerWidth - 276, Math.max(12, rect.left));
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(rect.bottom + 8)}px`;
      pop.classList.remove('hidden');
      btn.classList.add('active');
      btn.setAttribute('aria-expanded', 'true');
      this.gravityPopoverOpen = true;
      this._syncGravityUI();
    }
  }

  closeGravityPopover() {
    if (!this.gravityPopoverOpen) return;
    document.getElementById('gravity-popover').classList.add('hidden');
    const btn = document.getElementById('btn-gravity');
    btn.classList.remove('active');
    btn.setAttribute('aria-expanded', 'false');
    this.gravityPopoverOpen = false;
  }

  setGravity(gx, gy) {
    const rx = Math.round(gx * 100) / 100;
    const ry = Math.round(gy * 100) / 100;
    this.engine.gravity.x = rx;
    this.engine.gravity.y = ry;
    this._syncGravityUI();
  }

  _syncGravityUI() {
    const gx = this.engine.gravity.x;
    const gy = this.engine.gravity.y;
    const matched = GRAVITY_PRESETS.find(
      (p) => Math.abs(p.x - gx) < 0.01 && Math.abs(p.y - gy) < 0.01
    );

    const iconKey = matched
      ? matched.icon
      : Math.abs(gx) < 0.01 && Math.abs(gy) < 0.01
      ? 'gravityZero'
      : gy < 0
      ? 'gravityUp'
      : 'gravityDown';

    let btnText;
    if (matched) {
      btnText = `${matched.label} ${matched.sub}`;
    } else if (Math.abs(gx) >= 0.01) {
      btnText = `重力 ${gx.toFixed(1)}, ${gy.toFixed(1)}`;
    } else {
      btnText = `重力 ${gy.toFixed(2)}G`;
    }

    document.getElementById('gravity-icon').innerHTML = ICONS[iconKey];
    document.getElementById('gravity-label').textContent = btnText;

    const ySlider = document.getElementById('grav-y-slider');
    const xSlider = document.getElementById('grav-x-slider');
    ySlider.value = gy;
    xSlider.value = gx;
    document.getElementById('grav-y-val').textContent = `${gy.toFixed(2)} G`;
    document.getElementById('grav-x-val').textContent = `${gx.toFixed(2)} G`;

    document.querySelectorAll('#grav-presets .preset-chip').forEach((chip) => {
      chip.classList.toggle('active', Boolean(matched && chip.dataset.gravId === matched.id));
    });
  }

  toggleSnap() {
    this.snapEnabled = !this.snapEnabled;
    document.getElementById('btn-snap').classList.toggle('active', this.snapEnabled);
    this.sound.playClick();
    this.showToast(this.snapEnabled ? `グリッドスナップ: ON (${GRID_STEP}px)` : 'グリッドスナップ: OFF');
  }

  togglePause() {
    this.paused = !this.paused;
    const btn = document.getElementById('btn-play-pause');
    btn.classList.toggle('paused', this.paused);
    document.getElementById('play-icon').innerHTML = this.paused ? ICONS.play : ICONS.pause;
    document.getElementById('play-label').textContent = this.paused ? '一時停止' : '実行中';
    this.sound.playClick();
    this.showToast(this.paused ? '一時停止 — 自由に設計・配置できます' : 'シミュレーション再開');
  }

  stepOnce() {
    if (!this.paused) this.togglePause();
    // Advance exactly 1/60s (2 fixed 120Hz steps)
    for (let i = 0; i < 2; i++) {
      Engine.update(this.engine, FIXED_MS);
      this.sim.update(FIXED_DT);
    }
    this.vfx.update(1 / 60);
    this._updateHUD();
    this._renderInspector();
  }

  showToast(message) {
    const el = document.getElementById('toast');
    const topBar = document.querySelector('.top-bar');
    if (topBar) {
      el.style.top = `${Math.round(topBar.getBoundingClientRect().bottom + 10)}px`;
    }
    el.textContent = message;
    el.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 2200);
  }

  resetCamera() {
    const vw = this.canvas.clientWidth || window.innerWidth;
    const vh = this.canvas.clientHeight || window.innerHeight;
    const usableH = Math.max(360, vh - 190);
    const fitZoom = Math.min(1.0, Math.min(vw / (ARENA_W * 0.98), usableH / (ARENA_H * 0.92)));
    this.renderer.camera.x = ARENA_W / 2;
    this.renderer.camera.y = ARENA_H / 2 + 78;
    this.renderer.camera.zoom = Math.max(0.52, fitZoom);
  }

  loadStage(presetId, notify = true) {
    this.currentPreset = presetId;
    this._releaseGrab();
    this.selectBody(null);
    this.accumulator = 0;
    Composite.clear(this.engine.world, false);
    this.vfx.clear();
    this.sim.resetStats();

    this.sim.boundaries = createArenaBoundaries(this.engine.world, ARENA_W, ARENA_H);
    loadPreset(this.engine.world, presetId, ARENA_W, ARENA_H);
    this._updateHUD();

    if (notify) {
      const meta = PRESETS.find((p) => p.id === presetId);
      if (meta) this.showToast(`シーン読込: ${meta.name}`);
    }
  }

  _queryBodyAt(point, includeStatic = true) {
    const all = Composite.allBodies(this.engine.world).filter(
      (b) => !b.sb?.isBoundary && (includeStatic || !b.isStatic)
    );
    const hits = Query.point(all, point);
    if (!hits.length) return null;
    const hit = hits[hits.length - 1];
    return hit.sbParent || hit.parent || hit;
  }

  _releaseGrab() {
    if (this.grabConstraint) {
      Composite.remove(this.engine.world, this.grabConstraint);
      this.grabConstraint = null;
    }
    this.pausedGrabBody = null;
    this.pausedGrabOffset = null;
  }

  _bindInputs() {
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
      if (e.key === 'Shift') this.shiftDown = true;

      if (e.code === 'Space') {
        e.preventDefault();
        this.sound.unlock();
        this.togglePause();
      } else if (e.key === '.') {
        e.preventDefault();
        this.sound.unlock();
        this.stepOnce();
      } else if (e.key === 'g' || e.key === 'G') {
        this.sound.unlock();
        this.toggleSnap();
      } else if (e.key === 'd' || e.key === 'D') {
        this.sound.unlock();
        this.duplicateSelected();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (this.selectedBody) {
          e.preventDefault();
          this.deleteSelected();
        }
      } else if (e.key === 'Escape') {
        this.closeGravityPopover();
        this.selectBody(null);
      } else if (e.key === 'r' || e.key === 'R') {
        this.sound.unlock();
        this.loadStage(this.currentPreset, true);
      } else if (e.key === '1') {
        this.selectTool('grab');
      } else if (e.key === '2') {
        this.selectTool('boom');
      } else if (e.key === '3') {
        this.selectTool('wood');
      } else if (e.key === '4') {
        this.selectTool('tnt');
      } else if (e.key === '5') {
        this.selectTool('gear');
      } else if (e.key === '6') {
        this.selectTool('laser');
      } else if (e.key === 'e' || e.key === 'E') {
        this.selectTool('erase');
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.key === 'Shift') this.shiftDown = false;
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const before = this.renderer.screenToWorld(sx, sy);

        const factor = e.deltaY < 0 ? 1.1 : 0.91;
        this.renderer.camera.zoom = Math.min(2.8, Math.max(0.18, this.renderer.camera.zoom * factor));

        const after = this.renderer.screenToWorld(sx, sy);
        this.renderer.camera.x += before.x - after.x;
        this.renderer.camera.y += before.y - after.y;
      },
      { passive: false }
    );

    this.canvas.addEventListener('pointerdown', (e) => {
      this.sound.unlock();
      this.canvas.setPointerCapture(e.pointerId);
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const worldPt = this.renderer.screenToWorld(sx, sy);
      this.mouseWorld = worldPt;

      // Middle click or Shift+Left click -> Pan camera
      if (e.button === 1 || (e.button === 0 && this.shiftDown)) {
        this._startPan(sx, sy, false);
        return;
      }

      // Right click -> quick erase
      if (e.button === 2) {
        this._eraseAt(worldPt);
        return;
      }

      if (e.button !== 0) return;

      // In Select/Grab tool: dragging on empty space pans the camera; clicking empty space deselects
      if (this.activeTool === 'grab') {
        const target = this._queryBodyAt(worldPt, true);
        if (!target) {
          this._startPan(sx, sy, true);
          return;
        }
      }

      this.isPointerDown = true;
      this._onPrimaryDown(worldPt);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const worldPt = this.renderer.screenToWorld(sx, sy);
      this.mouseWorld = worldPt;

      if (this.isPanning) {
        const rawDx = sx - this.panStartScreen.x;
        const rawDy = sy - this.panStartScreen.y;
        if (Math.hypot(rawDx, rawDy) > 4) {
          this.panMoved = true;
          this.canvas.style.cursor = 'grabbing';
        }
        const dx = rawDx / this.renderer.camera.zoom;
        const dy = rawDy / this.renderer.camera.zoom;
        this.renderer.camera.x = this.panStartCam.x - dx;
        this.renderer.camera.y = this.panStartCam.y - dy;
        return;
      }

      if (this.activeTool === 'erase') {
        this.hoveredBody = this._queryBodyAt(worldPt, true);
        if (this.isPointerDown) {
          this._eraseAt(worldPt);
        }
        return;
      } else {
        this.hoveredBody = null;
      }

      if (this.grabConstraint) {
        this.grabConstraint.pointA = { x: worldPt.x, y: worldPt.y };
      } else if (this.pausedGrabBody) {
        const rawTarget = {
          x: worldPt.x - this.pausedGrabOffset.x,
          y: worldPt.y - this.pausedGrabOffset.y,
        };
        const targetPos = this.snapEnabled ? this._snapPt(rawTarget) : rawTarget;
        const dx = targetPos.x - this.pausedGrabBody.position.x;
        const dy = targetPos.y - this.pausedGrabBody.position.y;
        Body.setPosition(this.pausedGrabBody, targetPos);
        Body.setVelocity(this.pausedGrabBody, { x: 0, y: 0 });

        // Move fixed world pins/axles attached to this body along with it
        if (dx !== 0 || dy !== 0) {
          for (const c of Composite.allConstraints(this.engine.world)) {
            if (
              (c.sb?.kind === 'pin' || c.sb?.kind === 'motorPin') &&
              !c.bodyA &&
              c.bodyB === this.pausedGrabBody
            ) {
              c.pointA.x += dx;
              c.pointA.y += dy;
            }
          }
        }
      }
    });

    const endPointer = () => {
      if (this.isPanning) {
        if (this.panStartedFromBlank && !this.panMoved) {
          this.selectBody(null);
        }
        this.isPanning = false;
        this.panStartedFromBlank = false;
        this.panMoved = false;
        this.canvas.style.cursor = this.activeTool === 'grab' ? 'default' : 'crosshair';
      }
      if (this.isPointerDown) {
        this._onPrimaryUp(this.mouseWorld);
        this.isPointerDown = false;
      }
      this._releaseGrab();
      this.dragStartWorld = null;
      this.dragStartBody = null;
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);
  }

  _startPan(sx, sy, fromBlank) {
    this.isPanning = true;
    this.panStartedFromBlank = fromBlank;
    this.panMoved = false;
    this.panStartScreen = { x: sx, y: sy };
    this.panStartCam = { x: this.renderer.camera.x, y: this.renderer.camera.y };
    if (!fromBlank) {
      this.canvas.style.cursor = 'grabbing';
    }
  }

  _eraseAt(worldPt) {
    const target = this._queryBodyAt(worldPt, true);
    if (target && !target.sb?.isBoundary) {
      if (this.selectedBody === target) this.selectBody(null);
      this.vfx.spawnRing(target.position.x, target.position.y, '#f43f5e', 34);
      this.sound.playClick();
      this.sim.removeBodySafely(target);
      return;
    }

    const constraints = Composite.allConstraints(this.engine.world);
    for (let i = constraints.length - 1; i >= 0; i--) {
      const c = constraints[i];
      if (!c.sb) continue;
      const pA = this.renderer.constraintPointWorld(c, 'A');
      const pB = this.renderer.constraintPointWorld(c, 'B');
      if (!pA || !pB) continue;
      const midX = (pA.x + pB.x) * 0.5;
      const midY = (pA.y + pB.y) * 0.5;
      if (
        Math.hypot(worldPt.x - midX, worldPt.y - midY) < 26 ||
        Math.hypot(worldPt.x - pA.x, worldPt.y - pA.y) < 18 ||
        Math.hypot(worldPt.x - pB.x, worldPt.y - pB.y) < 18
      ) {
        this.sim.removeConstraintSafely(c);
        this.sound.playClick();
        return;
      }
    }
  }

  _onPrimaryDown(pt) {
    const tool = this.activeTool;

    if (tool === 'grab') {
      const target = this._queryBodyAt(pt, true);
      this.selectBody(target);
      if (!target) return;

      if (this.paused || target.isStatic) {
        this.pausedGrabBody = target;
        this.pausedGrabOffset = {
          x: pt.x - target.position.x,
          y: pt.y - target.position.y,
        };
      } else {
        // Exact Matter.js world-axis offset from body.position -> zero drift!
        this.grabConstraint = Constraint.create({
          pointA: { x: pt.x, y: pt.y },
          bodyB: target,
          pointB: toBodyWorldOffset(target, pt),
          stiffness: 0.14,
          damping: 0.12,
          length: 0,
        });
        Composite.add(this.engine.world, this.grabConstraint);
      }
      return;
    }

    if (tool === 'boom') {
      this.sim.detonate(pt.x, pt.y, 240, 22, 1.2);
      return;
    }

    if (tool === 'erase') {
      this._eraseAt(pt);
      return;
    }

    if (tool === 'pin') {
      let p = this._snapPt(pt);
      const all = Composite.allBodies(this.engine.world).filter((b) => !b.sb?.isBoundary);
      const hits = Query.point(all, p).map((h) => h.sbParent || h.parent || h);
      const unique = [...new Set(hits)];

      // Auto-center axle pins onto circular bodies (wheels/balls/gears) when clicked near center!
      const circleHit = unique.find((b) => b.sb?.radius && Math.hypot(p.x - b.position.x, p.y - b.position.y) < b.sb.radius * 0.45);
      if (circleHit) {
        p = { x: circleHit.position.x, y: circleHit.position.y };
      }

      if (unique.length >= 2) {
        createPinConstraint(this.engine.world, unique[0], p, unique[1], p);
        this.sound.playAttach();
        this.vfx.spawnRing(p.x, p.y, '#e2e8f0', 28);
        this.showToast('2物体を軸ピンで結合（干渉回避 ON）');
      } else if (unique.length === 1 && !unique[0].isStatic) {
        createPinConstraint(this.engine.world, null, p, unique[0], p);
        this.sound.playAttach();
        this.vfx.spawnRing(p.x, p.y, '#e2e8f0', 28);
        this.showToast('軸ピンで固定（インスペクタからモーター駆動可）');
      }
      return;
    }

    if (DRAG_TOOLS.has(tool)) {
      // For spring/rope attached to a body, keep exact click point on the body unless snapping empty air
      const bodyUnder = tool === 'spring' || tool === 'rope' ? this._queryBodyAt(pt, false) : null;
      const startPt = bodyUnder ? { x: pt.x, y: pt.y } : this._snapPt(pt);
      this.dragStartWorld = startPt;
      this.dragStartBody = bodyUnder;
      return;
    }

    this._spawnDirect(tool, this._snapPt(pt));
  }

  _onPrimaryUp(rawPt) {
    if (!this.dragStartWorld) return;
    const start = this.dragStartWorld;
    const tool = this.activeTool;

    if (tool === 'spring' || tool === 'rope') {
      const endBody = this._queryBodyAt(rawPt, false);
      const endPt = endBody ? { x: rawPt.x, y: rawPt.y } : this._snapPt(rawPt);
      const dist = Math.hypot(endPt.x - start.x, endPt.y - start.y);
      if (dist < 10) return;
      if (!this.dragStartBody && !endBody) return;
      if (this.dragStartBody && this.dragStartBody === endBody) return;

      if (tool === 'spring') {
        createSpringConstraint(this.engine.world, this.dragStartBody, start, endBody, endPt, 0.045);
      } else {
        createRopeConstraint(this.engine.world, this.dragStartBody, start, endBody, endPt);
      }
      this.sound.playAttach();
      this.vfx.spawnRing(endPt.x, endPt.y, '#38bdf8', 24);
      return;
    }

    const pt = this._snapPt(rawPt);
    const dx = pt.x - start.x;
    const dy = pt.y - start.y;
    const dist = Math.hypot(dx, dy);
    const angle = dist > 10 ? Math.atan2(dy, dx) : 0;

    // Algodoo-style drag-to-draw boxes (click = standard size, drag = custom W x H)
    if (tool === 'wood' || tool === 'metal' || tool === 'glass') {
      const isDrag = Math.abs(dx) > 14 || Math.abs(dy) > 14;
      const cx = isDrag ? (start.x + pt.x) / 2 : start.x;
      const cy = isDrag ? (start.y + pt.y) / 2 : start.y;
      let created;
      if (tool === 'wood') {
        created = createWoodBox(cx, cy, isDrag ? Math.abs(dx) : 52, isDrag ? Math.abs(dy) : 52);
      } else if (tool === 'metal') {
        created = createMetalBlock(cx, cy, isDrag ? Math.abs(dx) : 64, isDrag ? Math.abs(dy) : 44);
      } else {
        const defW = this.toolOpts.glassOrient === 'horizontal' ? 110 : 20;
        const defH = this.toolOpts.glassOrient === 'horizontal' ? 20 : 100;
        created = createGlassPane(cx, cy, isDrag ? Math.abs(dx) : defW, isDrag ? Math.abs(dy) : defH);
      }
      Composite.add(this.engine.world, created);
      this.sound.playSpawn();
      this.vfx.spawnRing(cx, cy, '#38bdf8', 24);
      return;
    }

    // Algodoo-style drag-to-size circles & gears (center -> edge)
    if (tool === 'ball' || tool === 'metalBall' || tool === 'gear') {
      const isDrag = dist > 12;
      if (tool === 'ball') {
        const r = isDrag ? Math.max(10, Math.min(130, dist)) : 22;
        Composite.add(this.engine.world, createSuperBall(start.x, start.y, r));
      } else if (tool === 'metalBall') {
        const r = isDrag ? Math.max(10, Math.min(130, dist)) : 26;
        Composite.add(this.engine.world, createHeavyBall(start.x, start.y, r));
      } else {
        const r = isDrag ? Math.max(24, Math.min(130, dist)) : 50;
        const radPerSec =
          this.toolOpts.gearMode === 'cw' ? 3.2 : this.toolOpts.gearMode === 'ccw' ? -3.2 : 0;
        createGear(this.engine.world, start.x, start.y, r, null, radPerSec);
      }
      this.sound.playSpawn();
      this.vfx.spawnRing(start.x, start.y, '#38bdf8', 28);
      return;
    }

    if (tool === 'wall') {
      const len = dist > 18 ? dist : 150;
      const cx = dist > 18 ? (start.x + pt.x) / 2 : start.x;
      const cy = dist > 18 ? (start.y + pt.y) / 2 : start.y;
      Composite.add(this.engine.world, createWall(cx, cy, len, 22, angle));
      this.sound.playSpawn();
      return;
    }

    if (tool === 'conveyor') {
      const len = dist > 24 ? dist : 220;
      const cx = dist > 24 ? (start.x + pt.x) / 2 : start.x;
      const cy = dist > 24 ? (start.y + pt.y) / 2 : start.y;
      Composite.add(
        this.engine.world,
        createConveyor(cx, cy, len, 24, angle, this.toolOpts.conveyorSpeed)
      );
      this.sound.playSpawn();
      return;
    }

    if (tool === 'bouncer') {
      const len = dist > 24 ? dist : 120;
      const cx = dist > 24 ? (start.x + pt.x) / 2 : start.x;
      const cy = dist > 24 ? (start.y + pt.y) / 2 : start.y;
      Composite.add(this.engine.world, createBouncer(cx, cy, len, 22, angle));
      this.sound.playSpawn();
      this.vfx.spawnRing(cx, cy, '#34d399', 36);
      return;
    }

    if (tool === 'laser') {
      Composite.add(this.engine.world, createLaserEmitter(start.x, start.y, angle));
      this.sound.playSpawn();
      this.vfx.spawnRing(start.x, start.y, '#ff2e63', 34);
      return;
    }

    if (tool === 'spawner') {
      const dir = dist > 10 ? angle : Math.PI / 2;
      Composite.add(
        this.engine.world,
        createSpawner(start.x, start.y, this.toolOpts.spawnerType, 1.45, dir)
      );
      this.sound.playSpawn();
      this.vfx.spawnRing(start.x, start.y, '#818cf8', 34);
    }
  }

  _spawnDirect(tool, pt) {
    const world = this.engine.world;
    switch (tool) {
      case 'domino':
        Composite.add(world, createDomino(pt.x, pt.y));
        break;
      case 'tnt':
        Composite.add(world, createTNT(pt.x, pt.y, 48));
        break;
      case 'bomb':
        Composite.add(world, createTimedBomb(pt.x, pt.y, 22, 2.5));
        break;
      case 'mine':
        Composite.add(world, createMine(pt.x, pt.y));
        break;
      case 'blackhole':
        Composite.add(world, createBlackHole(pt.x, pt.y, 26));
        break;
      case 'ragdoll':
        createRagdoll(world, pt.x, pt.y, 0.95);
        break;
      case 'car':
        createCar(world, pt.x, pt.y, this.toolOpts.carDir);
        break;
      default:
        return;
    }
    this.sound.playSpawn();
    this.vfx.spawnRing(pt.x, pt.y, '#38bdf8', 24);
  }

  _loop(now) {
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    this.fpsFrames++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.3) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
      this._updateHUD();
      if (this.selectedBody && this.selectedBody.sb?._removed) {
        this.selectBody(null);
      }
    }

    // Scale VFX nicely with playback speed when running
    this.vfx.update(this.paused ? rawDt : rawDt * Math.max(0.2, this.timeScale));

    // Deterministic fixed-timestep accumulator (always 120Hz = 8.333ms per step!)
    if (!this.paused && this.vfx.hitstopTimer <= 0) {
      this.accumulator += rawDt * this.timeScale;
      // Cap catch-up substeps to avoid spiral of death on background tabs
      let steps = 0;
      while (this.accumulator >= FIXED_DT && steps < 8) {
        Engine.update(this.engine, FIXED_MS);
        this.sim.update(FIXED_DT);
        this.accumulator -= FIXED_DT;
        steps++;
      }
      if (steps >= 8) this.accumulator = 0;
    } else if (this.paused) {
      this.sim.computeLaserPreview();
    }

    const previewEnd =
      this.activeTool === 'spring' || this.activeTool === 'rope'
        ? this._queryBodyAt(this.mouseWorld, false)
          ? this.mouseWorld
          : this._snapPt(this.mouseWorld)
        : this._snapPt(this.mouseWorld);

    const uiState = {
      tool: this.activeTool,
      mouseWorld: this.mouseWorld,
      snappedWorld: this._snapPt(this.mouseWorld),
      snapEnabled: this.snapEnabled,
      grabConstraint: this.grabConstraint,
      hoveredBody: this.hoveredBody,
      selectedBody: this.selectedBody,
      dragPreview:
        this.isPointerDown && this.dragStartWorld
          ? { start: this.dragStartWorld, end: previewEnd, tool: this.activeTool }
          : null,
    };

    this.renderer.render(rawDt, uiState);
    requestAnimationFrame((t) => this._loop(t));
  }

  _updateHUD() {
    document.getElementById('hud-fps').textContent = this.currentFps;
    document.getElementById('hud-bodies').textContent = this.sim.getDynamicBodyCount();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new KineticLabApp();
});
