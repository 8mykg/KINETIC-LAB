// Main application controller: physics loop, tool interactions, camera, and UI bindings

import { SoundEngine } from './audio.js';
import { VFXSystem } from './vfx.js';
import { SandboxSimulation } from './simulation.js';
import { SandboxRenderer } from './renderer.js';
import { PRESETS, loadPreset } from './presets.js';
import {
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
} from './entities.js';

const { Engine, Composite, Body, Constraint, Query } = window.Matter;

const TOOLS = [
  // Interact & Connect
  { id: 'grab', cat: 'interact', icon: '🖐', name: '掴む', hint: '物体を掴んで振り回して投げる（停止中でも移動OK）' },
  { id: 'boom', cat: 'interact', icon: '💥', name: 'クリック爆破', hint: 'クリックした場所に衝撃波＆大爆発！' },
  { id: 'pin', cat: 'interact', icon: '📌', name: 'ピン留め', hint: '物体を背景に回転軸で固定 / 2物体を蝶番結合' },
  { id: 'spring', cat: 'interact', icon: '〰️', name: 'バネ', hint: '2点間をドラッグして伸縮バネで接続' },
  { id: 'rope', cat: 'interact', icon: '🪢', name: 'ロープ', hint: '2点間をドラッグしてロープで吊るす' },
  { id: 'erase', cat: 'interact', icon: '🧹', name: '消しゴム', hint: 'クリック＆なぞって物体を削除（右クリックでも削除OK）' },

  // Materials
  { id: 'wood', cat: 'materials', icon: '📦', name: '木箱', hint: '強衝撃や爆風で砕け散る木箱' },
  { id: 'metal', cat: 'materials', icon: '🔩', name: '鉄ブロック', hint: '重くて壊れない頑丈な鉄塊' },
  { id: 'glass', cat: 'materials', icon: '🪟', name: 'ガラス板', hint: '衝撃・レーザーでパリッと粉砕！' },
  { id: 'domino', cat: 'materials', icon: '🁢', name: 'ドミノ', hint: '並べて倒すカラフルドミノ' },
  { id: 'ball', cat: 'materials', icon: '🏐', name: 'スーパーボール', hint: '超高反発で跳ねまくるボール' },
  { id: 'metalBall', cat: 'materials', icon: '⚫', name: '鉄球', hint: '破壊力抜群のヘビー鉄球' },
  { id: 'wall', cat: 'materials', icon: '🧱', name: '固定壁', hint: 'ドラッグで好きな角度・長さの坂や壁を引く' },

  // Explosives & Destruction
  { id: 'tnt', cat: 'explosives', icon: '🧨', name: 'TNT', hint: '衝撃・爆風・レーザーで連鎖大爆発！' },
  { id: 'bomb', cat: 'explosives', icon: '💣', name: '時限爆弾', hint: 'カウントダウン後に超高威力で炸裂！' },
  { id: 'mine', cat: 'explosives', icon: '🔴', name: '地雷', hint: '設置後、触れた瞬間に即起爆' },
  { id: 'laser', cat: 'explosives', icon: '🔫', name: 'レーザー砲', hint: 'ドラッグで照射方向を指定！木・ガラスを焼きTNTを起爆' },
  { id: 'blackhole', cat: 'explosives', icon: '🌀', name: 'ブラックホール', hint: '周囲の物体を渦巻き状に吸い寄せる重力異常' },

  // Gizmos
  { id: 'gear', cat: 'gizmos', icon: '⚙️', name: 'モーター歯車', hint: '回転し続ける噛み合わせ歯車' },
  { id: 'conveyor', cat: 'gizmos', icon: '⏩', name: 'コンベア', hint: 'ドラッグで長さ・角度を指定して流れるベルトを設置' },
  { id: 'bouncer', cat: 'gizmos', icon: '🟩', name: 'バウンサー', hint: '触れた物体を強烈に弾き飛ばすジャンプ台（ドラッグで向き指定）' },
  { id: 'spawner', cat: 'gizmos', icon: '📡', name: 'スポナー', hint: 'ドラッグで射出方向を指定してアイテムを自動生成' },
  { id: 'ragdoll', cat: 'gizmos', icon: '🧍', name: 'ラグドール', hint: '関節付きのぐにゃぐにゃ人形' },
  { id: 'car', cat: 'gizmos', icon: '🚗', name: 'ミニカー', hint: '前後輪モーターで突っ走るスタントカー' },
];

const GRAVITY_MODES = [
  { id: 'earth', label: '地球', icon: '🌍', x: 0, y: 1.0 },
  { id: 'moon', label: '月', icon: '🌙', x: 0, y: 0.26 },
  { id: 'zero', label: '無重力', icon: '🛸', x: 0, y: 0 },
  { id: 'reverse', label: '反重力', icon: '⬆️', x: 0, y: -0.65 },
];

const ARENA_W = 1400;
const ARENA_H = 820;

class KineticLabApp {
  constructor() {
    this.canvas = document.getElementById('sandbox-canvas');
    this.sound = new SoundEngine();
    this.vfx = new VFXSystem();

    this.engine = Engine.create({
      gravity: { x: 0, y: 1.0 },
      positionIterations: 8,
      velocityIterations: 6,
    });
    this.sim = new SandboxSimulation(this.engine, this.vfx, this.sound);
    this.renderer = new SandboxRenderer(this.canvas, this.engine, this.sim, this.vfx);

    this.paused = false;
    this.timeScale = 1.0;
    this.gravityIdx = 0;
    this.currentPreset = PRESETS[0].id;
    this.activeCategory = 'interact';
    this.activeTool = 'grab';

    // Tool-specific configurable sub-options
    this.toolOpts = {
      gearMode: 'cw', // 'cw' | 'ccw' | 'free'
      conveyorSpeed: 5.0, // positive or negative
      spawnerType: 'ball', // 'ball' | 'wood' | 'tnt' | 'glass' | 'metalBall' | 'ragdoll'
      glassOrient: 'vertical', // 'vertical' | 'horizontal'
      carDir: 1,
    };

    // Pointer & interaction state
    this.mouseWorld = { x: ARENA_W / 2, y: ARENA_H / 2 };
    this.isPointerDown = false;
    this.isPanning = false;
    this.panStartScreen = null;
    this.panStartCam = null;
    this.dragStartWorld = null;
    this.dragStartBody = null;
    this.dragStartLocal = null;
    this.grabConstraint = null;
    this.pausedGrabBody = null;
    this.pausedGrabOffset = null;
    this.hoveredBody = null;
    this.shiftDown = false;
    this.toastTimer = null;

    // FPS tracking
    this.fpsFrames = 0;
    this.fpsAccum = 0;
    this.currentFps = 60;

    this._initUI();
    this._bindInputs();
    this.loadStage(this.currentPreset, false);
    this.resetCamera();

    this.lastTime = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _initUI() {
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

    // Play/Pause
    const btnPlay = document.getElementById('btn-play-pause');
    btnPlay.addEventListener('click', () => {
      this.sound.unlock();
      this.togglePause();
    });

    // Speed buttons
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        document.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.timeScale = parseFloat(btn.dataset.speed);
        this.showToast(`再生速度: ${this.timeScale}x`);
      });
    });

    // Gravity cycle
    document.getElementById('btn-gravity').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.gravityIdx = (this.gravityIdx + 1) % GRAVITY_MODES.length;
      const g = GRAVITY_MODES[this.gravityIdx];
      this.engine.gravity.x = g.x;
      this.engine.gravity.y = g.y;
      document.getElementById('btn-gravity').innerHTML = `${g.icon} <span id="gravity-label">${g.label}</span>`;
      this.showToast(`重力モード: ${g.icon} ${g.label}`);
    });

    // Mute toggle
    const btnMute = document.getElementById('btn-mute');
    btnMute.addEventListener('click', () => {
      this.sound.unlock();
      const nextMuted = !this.sound.muted;
      this.sound.setMuted(nextMuted);
      btnMute.textContent = nextMuted ? '🔇' : '🔊';
      this.showToast(nextMuted ? '効果音ミュート' : '効果音 ON');
    });

    // Reload preset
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
      btn.innerHTML = `<span class="tool-icon">${tool.icon}</span><span class="tool-name">${tool.name}</span>`;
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
    this.canvas.style.cursor = toolId === 'grab' ? 'grab' : toolId === 'erase' ? 'not-allowed' : 'crosshair';
    this.showToast(`${found.icon} ${found.name} — ${found.hint}`);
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
        '歯車回転:',
        [
          { val: 'cw', label: '↻ 正転' },
          { val: 'ccw', label: '↺ 逆転' },
          { val: 'free', label: '○ フリー' },
        ],
        this.toolOpts.gearMode,
        (v) => (this.toolOpts.gearMode = v)
      );
      return;
    }

    if (this.activeTool === 'conveyor') {
      makeChips(
        'ベルト速度:',
        [
          { val: 5.0, label: '▶ 標準' },
          { val: 9.0, label: '▶▶ 高速' },
          { val: -5.0, label: '◀ 逆走' },
        ],
        this.toolOpts.conveyorSpeed,
        (v) => (this.toolOpts.conveyorSpeed = v)
      );
      return;
    }

    if (this.activeTool === 'spawner') {
      makeChips(
        '射出アイテム:',
        [
          { val: 'ball', label: '🏐 ボール' },
          { val: 'wood', label: '📦 木箱' },
          { val: 'tnt', label: '🧨 TNT' },
          { val: 'glass', label: '🪟 ガラス' },
          { val: 'metalBall', label: '⚫ 鉄球' },
          { val: 'ragdoll', label: '🧍 人形' },
        ],
        this.toolOpts.spawnerType,
        (v) => (this.toolOpts.spawnerType = v)
      );
      return;
    }

    if (this.activeTool === 'glass') {
      makeChips(
        'ガラス向き:',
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
          { val: 1, label: '→ 右へ走る' },
          { val: -1, label: '← 左へ走る' },
        ],
        this.toolOpts.carDir,
        (v) => (this.toolOpts.carDir = v)
      );
      return;
    }

    box.classList.add('hidden');
  }

  showToast(message) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 2200);
  }

  togglePause() {
    this.paused = !this.paused;
    const btn = document.getElementById('btn-play-pause');
    btn.classList.toggle('paused', this.paused);
    document.getElementById('play-icon').textContent = this.paused ? '▶' : '⏸';
    document.getElementById('play-label').textContent = this.paused ? '一時停止中' : '実行中';
    this.sound.playClick();
    this.showToast(this.paused ? '⏸ 一時停止 — じっくり装置を組み立てよう' : '▶ シミュレーション再開');
  }

  resetCamera() {
    const vw = this.canvas.clientWidth || window.innerWidth;
    const vh = this.canvas.clientHeight || window.innerHeight;
    // Leave generous breathing room above the bottom floating dock and below the top bar
    const usableH = Math.max(360, vh - 190);
    const fitZoom = Math.min(1.0, Math.min(vw / (ARENA_W * 0.98), usableH / (ARENA_H * 0.92)));
    this.renderer.camera.x = ARENA_W / 2;
    this.renderer.camera.y = ARENA_H / 2 + 78;
    this.renderer.camera.zoom = Math.max(0.52, fitZoom);
  }

  loadStage(presetId, notify = true) {
    this.currentPreset = presetId;
    this._releaseGrab();
    Composite.clear(this.engine.world, false);
    this.vfx.clear();
    this.sim.resetStats();

    this.sim.boundaries = createArenaBoundaries(this.engine.world, ARENA_W, ARENA_H);
    loadPreset(this.engine.world, presetId, ARENA_W, ARENA_H);
    this._updateHUD();

    if (notify) {
      const meta = PRESETS.find((p) => p.id === presetId);
      if (meta) this.showToast(`実験場ロード: ${meta.name}`);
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

  _worldToLocal(body, worldPt) {
    const dx = worldPt.x - body.position.x;
    const dy = worldPt.y - body.position.y;
    const cos = Math.cos(-body.angle);
    const sin = Math.sin(-body.angle);
    return {
      x: dx * cos - dy * sin,
      y: dx * sin + dy * cos,
    };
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
    window.addEventListener('resize', () => {
      // Keep canvas responsive without jarring camera jumps
    });

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
      if (e.key === 'Shift') this.shiftDown = true;

      if (e.code === 'Space') {
        e.preventDefault();
        this.sound.unlock();
        this.togglePause();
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

    // Prevent default right-click menu on canvas
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Wheel zoom toward cursor
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const before = this.renderer.screenToWorld(sx, sy);

        const factor = e.deltaY < 0 ? 1.1 : 0.91;
        this.renderer.camera.zoom = Math.min(2.3, Math.max(0.42, this.renderer.camera.zoom * factor));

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
        this.isPanning = true;
        this.panStartScreen = { x: sx, y: sy };
        this.panStartCam = { x: this.renderer.camera.x, y: this.renderer.camera.y };
        this.canvas.style.cursor = 'grabbing';
        return;
      }

      // Right click -> quick erase anything under cursor!
      if (e.button === 2) {
        this._eraseAt(worldPt);
        return;
      }

      if (e.button !== 0) return;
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
        const dx = (sx - this.panStartScreen.x) / this.renderer.camera.zoom;
        const dy = (sy - this.panStartScreen.y) / this.renderer.camera.zoom;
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
        Body.setPosition(this.pausedGrabBody, {
          x: worldPt.x - this.pausedGrabOffset.x,
          y: worldPt.y - this.pausedGrabOffset.y,
        });
        Body.setVelocity(this.pausedGrabBody, { x: 0, y: 0 });
      }
    });

    const endPointer = () => {
      if (this.isPanning) {
        this.isPanning = false;
        this.canvas.style.cursor = this.activeTool === 'grab' ? 'grab' : 'crosshair';
      }
      if (this.isPointerDown) {
        this._onPrimaryUp(this.mouseWorld);
        this.isPointerDown = false;
      }
      this._releaseGrab();
      this.dragStartWorld = null;
      this.dragStartBody = null;
      this.dragStartLocal = null;
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);
  }

  _eraseAt(worldPt) {
    const target = this._queryBodyAt(worldPt, true);
    if (target && !target.sb?.isBoundary) {
      this.vfx.spawnRing(target.position.x, target.position.y, '#f43f5e', 34);
      this.sound.playClick();
      this.sim.removeBodySafely(target);
      return;
    }
    // Also allow clicking near constraints (springs/ropes/pins) to remove them
    const constraints = Composite.allConstraints(this.engine.world);
    for (let i = constraints.length - 1; i >= 0; i--) {
      const c = constraints[i];
      if (!c.sb) continue;
      const pA = this.renderer._constraintPoint(c.bodyA, c.pointA);
      const pB = this.renderer._constraintPoint(c.bodyB, c.pointB);
      if (!pA || !pB) continue;
      const midX = (pA.x + pB.x) * 0.5;
      const midY = (pA.y + pB.y) * 0.5;
      if (Math.hypot(worldPt.x - midX, worldPt.y - midY) < 26 || Math.hypot(worldPt.x - pA.x, worldPt.y - pA.y) < 18) {
        Composite.remove(this.engine.world, c);
        this.sound.playClick();
        return;
      }
    }
  }

  _onPrimaryDown(pt) {
    const tool = this.activeTool;

    if (tool === 'grab') {
      const target = this._queryBodyAt(pt, this.paused);
      if (!target) return;

      if (this.paused) {
        this.pausedGrabBody = target;
        this.pausedGrabOffset = {
          x: pt.x - target.position.x,
          y: pt.y - target.position.y,
        };
      } else if (!target.isStatic) {
        const local = this._worldToLocal(target, pt);
        this.grabConstraint = Constraint.create({
          pointA: { x: pt.x, y: pt.y },
          bodyB: target,
          pointB: local,
          stiffness: 0.18,
          damping: 0.12,
          length: 0,
        });
        Composite.add(this.engine.world, this.grabConstraint);
      }
      return;
    }

    if (tool === 'boom') {
      this.sim.detonate(pt.x, pt.y, 240, 0.3, 1.2);
      return;
    }

    if (tool === 'erase') {
      this._eraseAt(pt);
      return;
    }

    if (tool === 'pin') {
      const all = Composite.allBodies(this.engine.world).filter((b) => !b.sb?.isBoundary);
      const hits = Query.point(all, pt).map((h) => h.sbParent || h.parent || h);
      const unique = [...new Set(hits)];
      if (unique.length >= 2) {
        const bA = unique[0];
        const bB = unique[1];
        createPinConstraint(
          this.engine.world,
          bA,
          this._worldToLocal(bA, pt),
          bB,
          this._worldToLocal(bB, pt)
        );
        this.sound.playAttach();
        this.vfx.spawnRing(pt.x, pt.y, '#e2e8f0', 28);
      } else if (unique.length === 1 && !unique[0].isStatic) {
        const b = unique[0];
        createPinConstraint(this.engine.world, null, { x: pt.x, y: pt.y }, b, this._worldToLocal(b, pt));
        this.sound.playAttach();
        this.vfx.spawnRing(pt.x, pt.y, '#e2e8f0', 28);
      }
      return;
    }

    // Drag-based tools
    if (['spring', 'rope', 'wall', 'conveyor', 'bouncer', 'laser', 'spawner'].includes(tool)) {
      this.dragStartWorld = { x: pt.x, y: pt.y };
      const body = this._queryBodyAt(pt, false);
      this.dragStartBody = body;
      this.dragStartLocal = body ? this._worldToLocal(body, pt) : { x: pt.x, y: pt.y };
      return;
    }

    // Direct spawn tools
    this._spawnDirect(tool, pt);
  }

  _onPrimaryUp(pt) {
    if (!this.dragStartWorld) return;
    const start = this.dragStartWorld;
    const dx = pt.x - start.x;
    const dy = pt.y - start.y;
    const dist = Math.hypot(dx, dy);
    const angle = dist > 10 ? Math.atan2(dy, dx) : 0;
    const tool = this.activeTool;

    if (tool === 'spring' || tool === 'rope') {
      if (dist < 14) return;
      const endBody = this._queryBodyAt(pt, false);
      const endLocal = endBody ? this._worldToLocal(endBody, pt) : { x: pt.x, y: pt.y };
      if (!this.dragStartBody && !endBody) return; // Need at least one dynamic body
      if (this.dragStartBody && this.dragStartBody === endBody) return;

      if (tool === 'spring') {
        createSpringConstraint(
          this.engine.world,
          this.dragStartBody,
          this.dragStartLocal,
          endBody,
          endLocal,
          0.075
        );
      } else {
        createRopeConstraint(
          this.engine.world,
          this.dragStartBody,
          this.dragStartLocal,
          endBody,
          endLocal
        );
      }
      this.sound.playAttach();
      this.vfx.spawnRing(pt.x, pt.y, '#38bdf8', 26);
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
      return;
    }
  }

  _spawnDirect(tool, pt) {
    const world = this.engine.world;
    switch (tool) {
      case 'wood':
        Composite.add(world, createWoodBox(pt.x, pt.y, 52, 52));
        break;
      case 'metal':
        Composite.add(world, createMetalBlock(pt.x, pt.y, 64, 44));
        break;
      case 'glass':
        if (this.toolOpts.glassOrient === 'horizontal') {
          Composite.add(world, createGlassPane(pt.x, pt.y, 110, 20));
        } else {
          Composite.add(world, createGlassPane(pt.x, pt.y, 20, 100));
        }
        break;
      case 'domino':
        Composite.add(world, createDomino(pt.x, pt.y));
        break;
      case 'ball':
        Composite.add(world, createSuperBall(pt.x, pt.y, 22));
        break;
      case 'metalBall':
        Composite.add(world, createHeavyBall(pt.x, pt.y, 26));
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
      case 'gear': {
        const speed =
          this.toolOpts.gearMode === 'cw' ? 0.055 : this.toolOpts.gearMode === 'ccw' ? -0.055 : 0;
        createGear(world, pt.x, pt.y, 50, 10, speed);
        break;
      }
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

    // Update FPS display every 0.35s
    this.fpsFrames++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.35) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
      this._updateHUD();
    }

    const simDt = rawDt * this.timeScale;
    this.vfx.update(rawDt);

    if (!this.paused && this.vfx.hitstopTimer <= 0) {
      // Fixed sub-steps for stable high-speed collisions & gears
      const stepMs = Math.min(20, simDt * 1000);
      Engine.update(this.engine, stepMs);
      this.sim.update(stepMs / 1000);
    } else if (this.paused) {
      // Keep laser preview beams visible even when paused
      this.sim.laserBeams.length = 0;
      const bodies = Composite.allBodies(this.engine.world);
      for (const b of bodies) {
        if (b.sb?.kind === 'laser' && b.sb.laserActive) {
          const dirX = Math.cos(b.angle);
          const dirY = Math.sin(b.angle);
          this.sim.laserBeams.push({
            x1: b.position.x + dirX * 26,
            y1: b.position.y + dirY * 26,
            x2: b.position.x + dirX * 520,
            y2: b.position.y + dirY * 520,
            hit: false,
          });
        }
      }
    }

    const uiState = {
      tool: this.activeTool,
      mouseWorld: this.mouseWorld,
      grabConstraint: this.grabConstraint,
      hoveredBody: this.hoveredBody,
      dragPreview:
        this.isPointerDown && this.dragStartWorld
          ? { start: this.dragStartWorld, end: this.mouseWorld, tool: this.activeTool }
          : null,
    };

    this.renderer.render(rawDt, uiState);
    requestAnimationFrame((t) => this._loop(t));
  }

  _updateHUD() {
    document.getElementById('hud-fps').textContent = this.currentFps;
    document.getElementById('hud-bodies').textContent = this.sim.getDynamicBodyCount();
    document.getElementById('hud-explosions').textContent = this.sim.stats.explosions;
    document.getElementById('hud-shattered').textContent = this.sim.stats.shattered;
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new KineticLabApp();
});
