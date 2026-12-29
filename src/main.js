// Main application controller: deterministic 120Hz fixed-step loop, Algodoo-style drawing,
// precision constraints, grid snap, object inspector, and zero-emoji vector UI.

import { ICONS } from './icons.js';
import { SoundEngine } from './audio.js';
import { VFXSystem } from './vfx.js';
import { WaterSystem, FLUID_TYPES } from './water.js';
import { ElectricSystem } from './electric.js';
import { WindSystem, WIND_PRESETS } from './wind.js';
import { SandboxSimulation } from './simulation.js';
import {
  SandboxRenderer,
  BODY_COLOR_PALETTE,
  DEFAULT_WORLD_THEME,
  WORLD_THEMES,
  WORLD_THEME_LIST,
  normalizeWorldTheme,
} from './renderer.js';
import { PRESETS, loadPreset } from './presets.js';
import { serializeScene, deserializeScene, HistoryManager } from './serializer.js';
import {
  FIXED_DT,
  FIXED_HZ,
  FIXED_MS,
  genGroupId,
  setBodyLayerMask,
  setBodyStaticSafe,
  setBodyUniformTemp,
  mountBodyWithBolt,
  setBodyAngleSafely,
  rotateBodiesAroundPivotSafely,
  toBodyWorldOffset,
  DEFAULT_WORLD_BOUNDS,
  computeWorldBoundsState,
  createArenaBoundaries,
  createWoodBox,
  createIceBlock,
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
  createMirror,
  createPrism,
  createPhotoSensor,
  LASER_COLOR_PRESETS,
  createThermalEmitter,
  createSpawner,
  createThruster,
  resizeThrusterScale,
  createVoidBlock,
  createBlackHole,
  createBattery,
  createSwitch,
  createRelay,
  createElectromagnet,
  createPiston,
  resizePistonStroke,
  createLamp,
  createMeter,
  METER_MODES,
  createFan,
  setBodyAxisLock,
  rebuildFanGeometry,
  resizeFanWidth,
  addCustomNoCollidePair,
  removeCustomNoCollidePair,
  hasCustomNoCollidePair,
  clearCustomNoCollideForBody,
  createRagdoll,
  createCar,
  createWall,
  createFreehandPolygon,
  createSpringConstraint,
  createRopeConstraint,
  createChainRope,
  createTimingBelt,
  createPinConstraint,
  createBoltConstraint,
  duplicateBody,
} from './entities.js';

const { Engine, Composite, Body, Constraint, Query } = window.Matter;

const TOOLS = [
  // Interact & Constraints
  { id: 'grab', cat: 'interact', name: '選択 / 掴む', hint: 'クリック選択・回転ハンドルで角度調整（Shiftで15°）・空白ドラッグ視点移動・Shift+ドラッグ範囲選択' },
  { id: 'boom', cat: 'interact', name: '爆破 / 力場', hint: 'クリックで衝撃波爆破 / モード切替で長押し引力・斥力カーソルフォースフィールド' },
  { id: 'pin', cat: 'interact', name: '軸ピン', hint: '回転軸で固定 / 2物体を蝶番結合（電動モーター軸・トルク・負荷破損設定可・ドラッグで視点移動）' },
  { id: 'bolt', cat: 'interact', name: 'ボルト', hint: '回転しないようガッチリ剛結固定（回らない版軸ピン・ドラッグで視点移動）' },
  { id: 'spring', cat: 'interact', name: 'バネ', hint: '2点間をドラッグして正確な固定位置に伸縮バネを接続' },
  { id: 'rope', cat: 'interact', name: 'ロープ', hint: '2点間をドラッグして物理ロープを張る（強張力や右クリックで千切れる）' },
  { id: 'noCollide', cat: 'interact', name: '干渉回避', hint: '2物体間をドラッグして個別に衝突無効化（普段は完全非表示・無限長・再ドラッグで解除）' },
  { id: 'erase', cat: 'interact', name: '消しゴム', hint: 'クリックまたはドラッグで物体・制約を削除（右クリックでも削除可）' },

  // Materials (drag-to-size supported on boxes/glass/balls/walls; water pours on drag)
  { id: 'wood', cat: 'materials', name: '木ブロック', hint: 'ドラッグで自由サイズ作図（ドラッグ中Shiftで正方形固定・水に浮く）' },
  { id: 'metal', cat: 'materials', name: '鉄ブロック', hint: 'ドラッグで自由サイズ作図（ドラッグ中Shiftで正方形固定・水に沈む）' },
  { id: 'glass', cat: 'materials', name: 'ガラス板', hint: 'ドラッグで自由サイズ作図（ドラッグ中Shiftで正方形固定・衝撃で粉砕）' },
  { id: 'domino', cat: 'materials', name: 'ドミノ', hint: 'クリックで配置・ドラッグで視点移動 / 連鎖倒し用ドミノ牌' },
  { id: 'ball', cat: 'materials', name: '弾性ボール', hint: 'ドラッグで半径指定 / 高反発の弾性球' },
  { id: 'metalBall', cat: 'materials', name: '鉄球', hint: 'ドラッグで半径指定 / 破壊力の高い重量球（水に沈む）' },
  { id: 'wall', cat: 'materials', name: '固定壁', hint: 'ドラッグで任意の長さ・角度の固定スロープや水槽壁を作図' },
  { id: 'water', cat: 'materials', name: '液体', hint: 'ドラッグで液体を注ぐ（水 / 油［軽くて可燃］ / マグマ［重く冷却で火山岩］ / 酸［ガラス以外を腐食］）' },
  { id: 'ice', cat: 'materials', name: '氷ブロック', hint: 'ドラッグで自由サイズ作図（超低摩擦・水に浮く・温めると水に融解）' },
  { id: 'polygon', cat: 'materials', name: '多角形', hint: 'フリーハンド一筆書き or 頂点クリックで凹型・星型・ボウル等の任意形状を切り出し' },

  // Explosives (pure ordnance)
  { id: 'tnt', cat: 'explosives', name: 'TNT', hint: 'クリックで配置・ドラッグで視点移動 / 衝撃・爆風・レーザーで連鎖起爆' },
  { id: 'bomb', cat: 'explosives', name: '時限爆弾', hint: 'クリックで配置・ドラッグで視点移動 / 事前バーでタイマー＆威力設定可' },
  { id: 'mine', cat: 'explosives', name: '感圧地雷', hint: 'クリックで配置・ドラッグで視点移動 / 接触を検知して即起爆' },

  // Energy & Fields (beams, optics, thermal jets, gravity wells, void drains)
  { id: 'laser', cat: 'energy', name: 'レーザー砲', hint: 'ドラッグで照射角度を指定（白色光はプリズムで虹分光・物体上ドラッグで自動ボルト取付・Shiftで15°）' },
  { id: 'mirror', cat: 'energy', name: '反射鏡', hint: 'ドラッグで長さ・角度を指定（全反射鏡 / ハーフミラー分岐・物体上ドラッグでボルト取付・Shiftで15°）' },
  { id: 'prism', cat: 'energy', name: 'プリズム', hint: 'ドラッグでサイズ・向きを指定（スネルの法則屈折・全反射・白色レーザーの7色虹分光・Shiftで15°）' },
  { id: 'photoSensor', cat: 'energy', name: '光センサー', hint: 'クリック/ドラッグで配置（レーザー受光/遮断で電気出力・色フィルタ対応・物体上ドラッグでボルト取付）' },
  { id: 'thermal', cat: 'energy', name: '熱源 / 冷却', hint: 'ドラッグで噴射方向を指定（バーナー加熱/金属融解・冷却消火/氷結・物体上ドラッグでボルト取付）' },
  { id: 'blackhole', cat: 'energy', name: '重力特異点', hint: 'クリックで配置・ドラッグで視点移動 / 吸引または反発する重力場' },
  { id: 'void', cat: 'energy', name: '消滅ブロック', hint: 'ドラッグで長さ・角度を指定 / 触れた水や物体を消去（排水口・処理機）' },

  // Gizmos (mechanical contraptions)
  { id: 'gear', cat: 'gizmos', name: '歯車', hint: 'ドラッグで歯サイズ一定のまま歯数・半径を変更（初期フリー軸・軸ピン/発電機付/ボルト/固定なし切替・物体上から自動取付）' },
  { id: 'belt', cat: 'gizmos', name: '駆動ベルト', hint: '2つの歯車や丸プーリー間をドラッグしてベルトを巻く（歯付き/歯なし切替可）' },
  { id: 'conveyor', cat: 'gizmos', name: 'コンベア', hint: 'ドラッグで長さ・角度を指定して搬送ベルトを設置' },
  { id: 'bouncer', cat: 'gizmos', name: 'バウンサー', hint: 'ドラッグで幅・角度を指定して高反発ジャンプ台を設置' },
  { id: 'spawner', cat: 'gizmos', name: 'スポナー', hint: 'ドラッグで射出方向を指定（物体上からドラッグで自動ボルト取付・発射キー設定可）' },
  { id: 'thruster', cat: 'gizmos', name: 'スラスター', hint: 'ドラッグで推進方向を指定（サイズ変更・作動時自己発熱可・物体上からドラッグで自動ボルト取付・Shiftで15°固定）' },
  { id: 'ragdoll', cat: 'gizmos', name: 'ラグドール', hint: 'クリックで配置・ドラッグで視点移動 / 複数関節の物理人形' },
  { id: 'car', cat: 'gizmos', name: '駆動車両', hint: 'クリックで配置・ドラッグで視点移動 / 前後輪モーター＆サス付き車両' },

  // Electricity & Circuits
  { id: 'wire', cat: 'electric', name: '導線', hint: '2物体間をドラッグで接続（軸ピン端子で給電・発電機ど真ん中スナップ・右クリックで切断）' },
  { id: 'battery', cat: 'electric', name: '電源 / 発電機', hint: '定電圧電源 (6〜72V・30V以上でアーク放電) / 蓄電池 (充放電) / 回転発電機（歯車・車輪上で中心スナップ自動取付）' },
  { id: 'switch', cat: 'electric', name: 'スイッチ', hint: '感圧プレート / トグル (衝撃+キー) / キー専用スイッチ（物体上クリックでボルト取付）' },
  { id: 'relay', cat: 'electric', name: '遅延リレー', hint: 'クリックで配置・ドラッグで視点移動（左IN→右OUT・オン遅延やクロックパルス生成）' },
  { id: 'electromagnet', cat: 'electric', name: '電磁石', hint: 'クリックで配置・ドラッグで視点移動（通電で金属・溶融鉄を吸引/反発・物体上クリックでボルト取付）' },
  { id: 'piston', cat: 'electric', name: '電動ピストン', hint: 'ドラッグで伸縮方向を指定（通電で伸長・物体上からドラッグで自動ボルト取付・Shiftで15°）' },
  { id: 'lamp', cat: 'electric', name: 'ランプ / 電熱', hint: 'クリックで配置・ドラッグで視点移動（LED発光表示 / 電熱コイルによるジュール加熱）' },
  { id: 'meter', cat: 'electric', name: 'デジタル計器', hint: 'クリックで配置・物体上クリックで自動ボルト取付 / 電圧・高度・角度・速度・回転・温度をライブ表示' },
  { id: 'fan', cat: 'electric', name: '送風機', hint: 'ドラッグで風向を指定（送風幅連動・貫通ダクト＆裏側吸引・物体上ドラッグでボルト取付・配線で電気制御）' },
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
  'noCollide',
  'wire',
  'wood',
  'ice',
  'metal',
  'glass',
  'polygon',
  'ball',
  'metalBall',
  'gear',
  'belt',
  'wall',
  'conveyor',
  'bouncer',
  'void',
  'laser',
  'mirror',
  'prism',
  'photoSensor',
  'thermal',
  'spawner',
  'thruster',
  'piston',
  'fan',
]);

const FAV_STORAGE_KEY = 'kineticLab.favorites.v1';
const DEFAULT_FAVORITES = ['grab', 'pin', 'erase'];
const MAX_FAVORITES = 6;

// Single-click tools where dragging seamlessly pans the camera instead of mis-spawning
const PAN_ON_DRAG_TOOLS = new Set([
  'boom',
  'pin',
  'bolt',
  'domino',
  'tnt',
  'bomb',
  'mine',
  'blackhole',
  'ragdoll',
  'car',
  'battery',
  'switch',
  'relay',
  'electromagnet',
  'lamp',
  'meter',
]);

const ARENA_W = 1400;
const ARENA_H = 820;
const DEFAULT_GRID_STEP = 25;
const SNAP_STEP_STORAGE_KEY = 'kinetic_lab_grid_step_v1';
const THEME_STORAGE_KEY = 'kinetic_lab_world_theme_v1';
const FLUID_CAP_STORAGE_KEY = 'kinetic_lab_fluid_cap_v1';
const FOLLOW_MODE_STORAGE_KEY = 'kinetic_lab_follow_mode_v1';
const FLUID_CAP_PRESETS = [3000, 6000, 12000, 25000];
const SNAP_PRESETS = [10, 20, 25, 40, 50, 100];
const BOUNDS_PRESETS = [
  { id: 'open', label: 'オープン地面', sub: '床のみ', cfg: { floor: true, ceiling: false, leftWall: false, rightWall: false } },
  { id: 'void', label: '無境界 (宇宙)', sub: '枠なし', cfg: { floor: false, ceiling: false, leftWall: false, rightWall: false } },
  { id: 'box', label: '密閉ボックス', sub: '四方囲い', cfg: { floor: true, ceiling: true, leftWall: true, rightWall: true } },
  { id: 'tank', label: '水槽 (左右壁)', sub: '床＋左右', cfg: { floor: true, ceiling: false, leftWall: true, rightWall: true } },
];

function formatKeyCode(code) {
  if (!code) return '未設定';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num${code.slice(6)}`;
  const map = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Space: 'Space',
    ShiftLeft: 'L-Shift',
    ShiftRight: 'R-Shift',
    ControlLeft: 'L-Ctrl',
    ControlRight: 'R-Ctrl',
    AltLeft: 'L-Alt',
    AltRight: 'R-Alt',
    Enter: 'Enter',
    Tab: 'Tab',
    BracketLeft: '[',
    BracketRight: ']',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backslash: '\\',
    Minus: '-',
    Equal: '=',
  };
  return map[code] || code;
}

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
    this.water = new WaterSystem(this.engine, this.vfx, this.sound);
    this.electric = new ElectricSystem(this.engine, this.vfx, this.sound, this.water);
    this.wind = new WindSystem(this.engine, this.vfx, this.water);
    this.sim = new SandboxSimulation(this.engine, this.vfx, this.sound, this.water, this.electric, this.wind);
    this.renderer = new SandboxRenderer(this.canvas, this.engine, this.sim, this.vfx);
    const viewportProvider = () => ({
      camX: this.renderer.camera.x,
      camY: this.renderer.camera.y,
      zoom: this.renderer.camera.zoom,
      viewW: this.canvas.clientWidth || window.innerWidth,
      viewH: this.canvas.clientHeight || window.innerHeight,
    });
    this.vfx.setViewportProvider(viewportProvider);
    this.sound.setViewportProvider(viewportProvider);

    this.paused = false;
    this.timeScale = 1.0;
    this.accumulator = 0;
    this.gravityPopoverOpen = false;
    this.windPopoverOpen = false;
    this.boundsPopoverOpen = false;
    this.themePopoverOpen = false;
    this.snapPopoverOpen = false;
    this.vizPopoverOpen = false;
    this.worldTheme = (() => {
      try {
        const raw = localStorage.getItem(THEME_STORAGE_KEY);
        if (raw) return normalizeWorldTheme(JSON.parse(raw));
      } catch {
        // Ignore storage errors
      }
      return normalizeWorldTheme(DEFAULT_WORLD_THEME);
    })();
    this.snapEnabled = false;
    this.gridStep = (() => {
      try {
        const saved = parseInt(localStorage.getItem(SNAP_STEP_STORAGE_KEY) || '', 10);
        if (Number.isFinite(saved) && saved >= 5 && saved <= 100) return saved;
      } catch {
        // Ignore storage errors
      }
      return DEFAULT_GRID_STEP;
    })();
    this.viz = {
      thermal: false,
      wind: false,
      voltage: false,
    };
    this.followBody = null;
    this.followMode = (() => {
      try {
        return localStorage.getItem(FOLLOW_MODE_STORAGE_KEY) === 'smooth' ? 'smooth' : 'exact';
      } catch {
        return 'exact';
      }
    })();
    this.followOffset = { x: 0, y: 0 };
    this.panStartFollowOffset = { x: 0, y: 0 };
    this.settingsModalOpen = false;
    this.activeSettingsTab = 'env';
    this.unlimitedModalOpen = false;
    try {
      const savedCap = localStorage.getItem(FLUID_CAP_STORAGE_KEY);
      if (savedCap === 'unlimited') {
        this.water.setMaxParticles(Infinity);
      } else if (savedCap) {
        const parsedCap = parseInt(savedCap, 10);
        if (Number.isFinite(parsedCap) && parsedCap >= 500) {
          this.water.setMaxParticles(parsedCap);
        }
      }
    } catch {
      // Ignore storage errors
    }
    this.boundsGestureRecorded = false;
    this.currentPreset = 'empty'; // Start with a clean empty workspace!
    this.activeCategory = 'interact';
    this.activeTool = 'grab';

    // Pre-spawn configurable properties for each tool
    this.toolOpts = {
      // Explosives (independent power & blast radius!)
      bombTimer: 2.5,
      bombPower: 1.35,
      bombRadius: 260,
      tntPower: 1.05,
      tntRadius: 215,
      tntSize: 48,
      tntKey: '',
      laserKey: '',
      laserColor: 'red',
      laserPower: 1.0,
      mirrorMode: 'mirror', // 'mirror' | 'splitter'
      mirrorStatic: true,
      prismIOR: 1.52,
      prismDispersion: 1.0,
      prismStatic: true,
      sensorTrigger: 'lit', // 'lit' | 'blocked'
      sensorVoltage: 12,
      sensorFilter: 'any',
      sensorStatic: true,
      thermalMode: 'burner', // 'burner' | 'cooler'
      thermalPower: 1.3,
      thermalKey: '',
      boomMode: 'blast', // 'blast' | 'attract' | 'repel'
      boomPower: 1.2,
      boomRadius: 230,
      mineArmDelay: 0.45,
      minePower: 1.0,
      mineRadius: 200,
      blackholeMode: 'attract', // 'attract' | 'repel'
      blackholeStrength: 850,   // always positive (100..1500)
      // Materials
      materialStatic: false,
      materialRestitution: 0.15,
      iceTemp: -18,
      polyMaterial: 'wood', // 'wood' | 'metal' | 'ice' | 'glass' | 'wall'
      polyDrawMode: 'freehand', // 'freehand' | 'vertex'
      ballRestitution: 0.94,
      metalBallRestitution: 0.22,
      metalBallTemp: 20,
      glassOrient: 'vertical',
      // Fluids (water / oil / magma / acid, unified 6px particle size)
      fluidType: 'water', // 'water' | 'oil' | 'magma' | 'acid'
      waterRate: 4,
      waterRadius: 6,
      // Constraints & Gizmos
      springStiffness: 0.045,
      springDamping: 0.035,
      springBreakable: false,
      springBreakStretch: 180,
      pinBreakable: false,
      pinBreakStrength: 1.6,
      pinMotorMode: 'off', // 'off' | 'electric' | 'always'
      pinMotorSpeed: 4.5,
      pinMotorTorque: 1.0,
      pinSeparateBrake: false,
      pinBrakeTorque: 1.0,
      boltBreakable: false,
      boltBreakStrength: 1.6,
      ropeStyle: 'chain', // 'chain' (draping multi-link) | 'wire' (straight tension line)
      ropeBreakable: true,
      ropeStrength: 'normal', // 'weak' | 'normal' | 'strong'
      beltToothed: true, // true (timing belt) | false (smooth flat belt)
      beltBreakable: true,
      beltStrength: 'normal', // 'weak' | 'normal' | 'strong'
      gearMountType: 'pin', // 'pin' | 'generator' | 'bolt' | 'none'
      gearSpeed: 0,
      gearTorque: 1.0,
      gearSeparateBrake: false,
      gearBrakeTorque: 1.0,
      gearTeeth: 12,
      // Electricity & Circuits
      batteryMode: 'battery', // 'battery' | 'storage' | 'generator'
      batteryVoltage: 12,
      batteryKey: '',
      storageChargeRatio: 0.5, // 0..1 initial charge %
      storageCapacity: 100,
      genLoadResist: 1.0,
      switchMode: 'pressure', // 'pressure' | 'toggle' | 'key'
      switchKeyAction: 'toggle', // 'toggle' | 'push'
      switchPushPolarity: 'make', // 'make' | 'break'
      switchKey: '',
      relayMode: 'delayOn', // 'delayOn' | 'clock'
      relayDelay: 1.0,
      magnetMode: 'attract', // 'attract' | 'repel'
      magnetPower: 1.25,
      pistonStroke: 100,
      pistonSpeed: 210,
      lampMode: 'led', // 'led' | 'heater'
      lampColor: '#38bdf8',
      meterMode: 'voltage', // 'voltage' | 'altitude' | 'angle' | 'speed' | 'rpm' | 'temp'
      fanMode: 'blow', // 'blow' | 'suck'
      fanPower: 900,
      fanRange: 380,
      fanWidth: 88,
      fanOpenBack: false,
      fanKey: '',
      conveyorSpeed: 5.0,
      bouncerStrength: 18,
      voidFilterMode: 'all', // 'all' | 'water' | 'bodies'
      spawnerType: 'ball',
      spawnerLaunchSpeed: 350, // unified launch speed for ALL spawner types (water + rigid bodies)
      spawnerInterval: 1.45,
      spawnerWaterAmount: 3,
      spawnerWaterInterval: 0.12,
      spawnerKey: '',
      thrusterThrust: 1000,
      thrusterScale: 1.0,
      thrusterSelfHeat: false,
      thrusterAlwaysOn: false,
      thrusterKey: 'ArrowUp',
      carDir: 1,
      carSpeed: 14,
      carScale: 1.5,
      carDriveMode: 'auto', // 'auto' | 'arrows' | 'none'
    };

    this.favorites = this._loadFavorites();

    // Pointer & interaction state
    this.mouseWorld = { x: ARENA_W / 2, y: ARENA_H / 2 };
    this.activePointerId = null;
    this.isPointerDown = false;
    this.isRightErasing = false;
    this.isPanning = false;
    this.panStartedFromBlank = false;
    this.panClickTool = null;
    this.panClickWorld = null;
    this.panMoved = false;
    this.panStartScreen = null;
    this.panStartCam = null;
    this.waterPourAccum = 0;
    this.dragStartWorld = null;
    this.dragStartBody = null;
    this.wireStartPort = null;
    this.mountHostBody = null;
    this.beltStartGear = null;
    this.polyDraftPoints = [];
    this.boxSelectStart = null;
    this.boxSelectEnd = null;
    this.grabConstraint = null;
    this.pausedGrabBody = null;
    this.pausedGrabOffset = null;
    this.pausedGrabGroup = null;
    this.rotatingSelection = null;
    this.rotateHandleHovered = false;
    this.hoveredBody = null;
    this.selectedBodies = new Set();
    this.selectedBody = null;
    this.selectedConstraint = null;
    this.selectedWire = null;
    this.selectedFluids = new Set();
    this.fluidDragActive = false;
    this.fluidDragLastWorld = null;
    this.fluidDragSnapshot = null;
    this.fluidDragMoved = false;
    this.drillDownCandidate = null;
    this.favDrag = null;
    this.recordingKey = null;
    this._lastControlsHudKey = '';
    this.shiftDown = false;
    this.toastTimer = null;

    // Undo / Redo history & JSON import state
    this.history = new HistoryManager(50);
    this.editedWhilePaused = false;
    this.eraseStrokeRecorded = false;
    this.pausedMoveSnapshot = null;
    this.pausedMoveStartPos = null;
    this.liveGrabSnapshot = null;
    this.liveGrabStartPt = null;
    this.liveGrabCommitted = false;
    this.inspGestureRecorded = false;
    this.gravGestureRecorded = false;
    this.lastImportedJsonText = null;
    this.lastImportedName = '';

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

  get thermography() {
    return Boolean(this.viz?.thermal);
  }

  set thermography(v) {
    if (this.viz) this.viz.thermal = Boolean(v);
  }

  _getGridOriginY() {
    return this.sim.worldBounds?.floorY ?? (ARENA_H - 28);
  }

  _snapPt(pt) {
    if (!this.snapEnabled) return { x: pt.x, y: pt.y };
    const step = this.gridStep || DEFAULT_GRID_STEP;
    const originY = this._getGridOriginY();
    return {
      x: Math.round(pt.x / step) * step,
      y: originY - Math.round((originY - pt.y) / step) * step,
    };
  }

  _snapSizeToGrid(basePx) {
    const step = this.gridStep || DEFAULT_GRID_STEP;
    return Math.max(step, Math.round(basePx / step) * step);
  }

  // Edge-aligned snap for axis-aligned rectangles (even odd multiples like 75x50!),
  // center-aligned snap for circles, gears, and rotated bodies — 100% locked to visible grid & floorY!
  _snapBodyTargetPos(body, rawCenter) {
    if (!this.snapEnabled || !body?.sb) return rawCenter;
    const sb = body.sb;
    if (sb.w && sb.h && !sb.radius) {
      const quarter = Math.round(body.angle / (Math.PI / 2));
      const angDiff = Math.abs(body.angle - quarter * (Math.PI / 2));
      if (angDiff < 0.025) {
        const swapped = Math.abs(quarter) % 2 === 1;
        const hw = (swapped ? sb.h : sb.w) * 0.5;
        const hh = (swapped ? sb.w : sb.h) * 0.5;
        const bl = this._snapPt({ x: rawCenter.x - hw, y: rawCenter.y + hh });
        return { x: bl.x + hw, y: bl.y - hh };
      }
    }
    return this._snapPt(rawCenter);
  }

  _snapGroupTargetPos(anchorBody, groupBodies, rawAnchorTarget) {
    if (!this.snapEnabled || !anchorBody || !groupBodies?.length) return rawAnchorTarget;
    let minX = Infinity;
    let maxY = -Infinity;
    for (const b of groupBodies) {
      if (!b || b.sb?._removed) continue;
      if (b.bounds.min.x < minX) minX = b.bounds.min.x;
      if (b.bounds.max.y > maxY) maxY = b.bounds.max.y;
    }
    if (!Number.isFinite(minX) || !Number.isFinite(maxY)) {
      return this._snapBodyTargetPos(anchorBody, rawAnchorTarget);
    }
    const offMinX = minX - anchorBody.position.x;
    const offMaxY = maxY - anchorBody.position.y;
    const snappedBL = this._snapPt({
      x: rawAnchorTarget.x + offMinX,
      y: rawAnchorTarget.y + offMaxY,
    });
    return {
      x: snappedBL.x - offMinX,
      y: snappedBL.y - offMaxY,
    };
  }

  _normalizeAngleDeg(rad) {
    let deg = Math.round(((rad * 180) / Math.PI) % 360);
    if (deg > 180) deg -= 360;
    if (deg < -180) deg += 360;
    return deg;
  }

  _computeRotateGizmo() {
    if (
      this.activeTool !== 'grab' ||
      this.selectedConstraint ||
      this.selectedBodies.size === 0 ||
      this.boxSelectStart ||
      this.isPanning
    ) {
      return null;
    }

    const bodies = [...this.selectedBodies].filter(
      (b) => b?.sb && !b.sb._removed && !b.sb.isBoundary && b.sb.kind !== 'blackhole'
    );
    if (bodies.length === 0) return null;

    const z = Math.max(0.25, this.renderer.camera.zoom);
    const stemLen = 28 / z;

    if (this.rotatingSelection) {
      const rot = this.rotatingSelection;
      const ang = rot.startHandleAngle + rot.lastDelta;
      const dist = rot.handleDist;
      const anchorDist = Math.max(0, dist - stemLen);
      const anchor = {
        x: rot.pivot.x + Math.cos(ang) * anchorDist,
        y: rot.pivot.y + Math.sin(ang) * anchorDist,
      };
      const handle = {
        x: rot.pivot.x + Math.cos(ang) * dist,
        y: rot.pivot.y + Math.sin(ang) * dist,
      };
      const angleDeg =
        rot.bodies.length === 1
          ? this._normalizeAngleDeg(rot.bodies[0].angle)
          : this._normalizeAngleDeg(rot.lastDelta);
      return {
        pivot: rot.pivot,
        anchor,
        handle,
        handleAngle: ang,
        handleDist: dist,
        angleDeg,
        active: true,
        hovered: true,
        shiftSnapped: this.shiftDown,
        isGroup: rot.bodies.length > 1,
      };
    }

    if (bodies.length === 1) {
      const b = bodies[0];
      const pivot = { x: b.position.x, y: b.position.y };
      const halfExtent = b.sb.radius ? b.sb.radius : (b.sb.h || 40) * 0.5;
      const handleAngle = b.angle - Math.PI / 2;
      const anchorDist = halfExtent + 4;
      const handleDist = anchorDist + stemLen;
      return {
        pivot,
        anchor: {
          x: pivot.x + Math.cos(handleAngle) * anchorDist,
          y: pivot.y + Math.sin(handleAngle) * anchorDist,
        },
        handle: {
          x: pivot.x + Math.cos(handleAngle) * handleDist,
          y: pivot.y + Math.sin(handleAngle) * handleDist,
        },
        handleAngle,
        handleDist,
        angleDeg: this._normalizeAngleDeg(b.angle),
        active: false,
        hovered: this.rotateHandleHovered,
        shiftSnapped: false,
        isGroup: false,
      };
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of bodies) {
      if (b.bounds.min.x < minX) minX = b.bounds.min.x;
      if (b.bounds.min.y < minY) minY = b.bounds.min.y;
      if (b.bounds.max.x > maxX) maxX = b.bounds.max.x;
      if (b.bounds.max.y > maxY) maxY = b.bounds.max.y;
    }
    const pivot = { x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5 };
    const anchorDist = pivot.y - minY + 4;
    const handleDist = anchorDist + stemLen;
    return {
      pivot,
      anchor: { x: pivot.x, y: pivot.y - anchorDist },
      handle: { x: pivot.x, y: pivot.y - handleDist },
      handleAngle: -Math.PI / 2,
      handleDist,
      angleDeg: 0,
      active: false,
      hovered: this.rotateHandleHovered,
      shiftSnapped: false,
      isGroup: true,
    };
  }

  _isPointOnRotateHandle(worldPt) {
    const g = this._computeRotateGizmo();
    if (!g) return null;
    const hitR = 14 / Math.max(0.3, this.renderer.camera.zoom);
    return Math.hypot(worldPt.x - g.handle.x, worldPt.y - g.handle.y) <= hitR ? g : null;
  }

  _findGearMountHost(pt) {
    const isValidHost = (b) =>
      b?.sb &&
      !b.sb.isBoundary &&
      !b.sb._removed &&
      !b.isSensor &&
      !['blackhole', 'void', 'beltLink', 'ropeLink'].includes(b.sb.kind);
    if (this.snapEnabled) {
      const sp = this._snapPt(pt);
      const hitSnap = this._queryBodyAt(sp, true);
      if (isValidHost(hitSnap)) return { host: hitSnap, startPt: sp };
    }
    const hitRaw = this._queryBodyAt(pt, true);
    if (isValidHost(hitRaw)) {
      return { host: hitRaw, startPt: { x: pt.x, y: pt.y } };
    }
    return { host: null, startPt: this._snapPt(pt) };
  }

  _detachWorldPinsOnBody(body) {
    if (!body) return 0;
    let removed = 0;
    const allC = [...Composite.allConstraints(this.engine.world)];
    for (const c of allC) {
      if (c._sbRemoved) continue;
      const k = c.sb?.kind;
      if (k !== 'pin' && k !== 'motorPin') continue;
      if ((!c.bodyA && c.bodyB === body) || (!c.bodyB && c.bodyA === body)) {
        this.sim.removeConstraintSafely(c);
        removed++;
      }
    }
    return removed;
  }

  _initUI() {
    // Inject crisp SVG icons into top bar & inspector controls
    document.getElementById('play-icon').innerHTML = ICONS.pause;
    document.getElementById('btn-step').innerHTML = ICONS.step;
    document.getElementById('gravity-icon').innerHTML = ICONS.gravityDown;
    document.getElementById('wind-icon').innerHTML = ICONS.wind;
    document.getElementById('bounds-icon').innerHTML = ICONS.bounds;
    document.getElementById('theme-icon').innerHTML = ICONS.palette;
    document.getElementById('snap-icon').innerHTML = ICONS.snap;
    document.getElementById('thermo-icon').innerHTML = ICONS.viz;
    document.getElementById('follow-pill-icon').innerHTML = ICONS.follow;
    document.getElementById('vfx-icon').innerHTML = ICONS.vfx;
    document.getElementById('btn-mute').innerHTML = ICONS.soundOn;
    document.getElementById('btn-undo').innerHTML = ICONS.undo;
    document.getElementById('btn-redo').innerHTML = ICONS.redo;
    document.getElementById('reload-icon').innerHTML = ICONS.reset;
    document.getElementById('save-json-icon').innerHTML = ICONS.saveJson;
    document.getElementById('load-json-icon').innerHTML = ICONS.loadJson;
    document.getElementById('clear-water-icon').innerHTML = ICONS.clearWater;
    document.getElementById('clear-icon').innerHTML = ICONS.trash;
    document.getElementById('btn-cam-reset').innerHTML = ICONS.center;
    document.getElementById('settings-icon').innerHTML = ICONS.settings;
    document.getElementById('settings-modal-icon').innerHTML = ICONS.settings;
    document.getElementById('btn-settings-close').innerHTML = ICONS.close;
    document.getElementById('warn-modal-icon').innerHTML = ICONS.warning;
    document.getElementById('insp-dup').innerHTML = ICONS.duplicate;
    document.getElementById('insp-del').innerHTML = ICONS.trash;
    document.getElementById('insp-close').innerHTML = ICONS.close;
    document.getElementById('fav-star-icon').innerHTML = ICONS.starFilled;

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

    // Continuous 0.05x-step simulation speed slider + 1.00x quick reset badge
    const speedSlider = document.getElementById('speed-slider');
    const speedBadge = document.getElementById('btn-speed-reset');
    speedSlider.addEventListener('input', () => {
      this.sound.unlock();
      this.setTimeScale(parseFloat(speedSlider.value), false);
    });
    speedBadge.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.setTimeScale(1.0, true);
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

    gravPopover.addEventListener('pointerdown', (e) => {
      this.gravGestureRecorded = false;
      e.stopPropagation();
    });
    gravPopover.addEventListener(
      'input',
      (e) => {
        if (!this.gravGestureRecorded && e.target.matches?.('input')) {
          this.pushUndoCheckpoint();
          this.gravGestureRecorded = true;
        }
      },
      true
    );
    gravPopover.addEventListener(
      'click',
      (e) => {
        const btn = e.target.closest('button');
        if (btn && gravPopover.contains(btn)) {
          this.pushUndoCheckpoint();
        }
      },
      true
    );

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

    const bindStaticNumInput = (inputId, min, max, onVal) => {
      const el = document.getElementById(inputId);
      if (!el) return;
      const apply = (clampNormalize) => {
        const v = parseFloat(el.value);
        if (!Number.isFinite(v)) {
          if (clampNormalize) onVal(null);
          return;
        }
        const c = Math.max(min, Math.min(max, v));
        onVal(c);
      };
      el.addEventListener('input', () => apply(false));
      el.addEventListener('change', () => apply(true));
      el.addEventListener('blur', () => apply(true));
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === 'Escape') el.blur();
      });
    };

    bindStaticNumInput('grav-y-input', -2.5, 3.0, (v) => {
      if (v === null) this._syncGravityUI();
      else this.setGravity(this.engine.gravity.x, v);
    });
    bindStaticNumInput('grav-x-input', -2.0, 2.0, (v) => {
      if (v === null) this._syncGravityUI();
      else this.setGravity(v, this.engine.gravity.y);
    });

    window.addEventListener('pointerdown', (e) => {
      if (this.gravityPopoverOpen && !gravPopover.contains(e.target) && !btnGravity.contains(e.target)) {
        this.closeGravityPopover();
      }
    });

    this._syncGravityUI();

    // Wind & Aerodynamics popover toggle + presets + sliders
    const btnWind = document.getElementById('btn-wind');
    const windPopover = document.getElementById('wind-popover');
    const windPresetsEl = document.getElementById('wind-presets');
    const windSpeedSlider = document.getElementById('wind-speed-slider');
    const windAngleSlider = document.getElementById('wind-angle-slider');
    const windTurbSlider = document.getElementById('wind-turb-slider');
    const windDragToggle = document.getElementById('wind-drag-toggle');
    const windDragSlider = document.getElementById('wind-drag-slider');
    const windLinesToggle = document.getElementById('wind-lines-toggle');

    for (const wp of WIND_PRESETS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'preset-chip';
      chip.dataset.windId = wp.id;
      chip.innerHTML = `<span class="preset-chip-name">${wp.label}</span><span class="preset-chip-val">${wp.sub}</span>`;
      chip.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.wind.speed = wp.speed;
        this.wind.angleDeg = wp.angleDeg;
        this.wind.turbulence = wp.turbulence;
        this._syncWindUI();
      });
      windPresetsEl.appendChild(chip);
    }

    btnWind.addEventListener('click', (e) => {
      e.stopPropagation();
      this.sound.unlock();
      this.sound.playClick();
      this.toggleWindPopover();
    });

    windPopover.addEventListener('pointerdown', (e) => {
      this.windGestureRecorded = false;
      e.stopPropagation();
    });
    windPopover.addEventListener(
      'input',
      (e) => {
        if (!this.windGestureRecorded && e.target.matches?.('input')) {
          this.pushUndoCheckpoint();
          this.windGestureRecorded = true;
        }
      },
      true
    );
    windPopover.addEventListener(
      'click',
      (e) => {
        const btn = e.target.closest('button');
        if (btn && windPopover.contains(btn)) {
          this.pushUndoCheckpoint();
        }
      },
      true
    );

    document.getElementById('wind-reset').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.wind.speed = 0;
      this.wind.angleDeg = 0;
      this.wind.turbulence = 0.25;
      this._syncWindUI();
    });

    windSpeedSlider.addEventListener('input', () => {
      this.wind.speed = parseFloat(windSpeedSlider.value);
      this._syncWindUI();
    });
    windAngleSlider.addEventListener('input', () => {
      this.wind.angleDeg = parseFloat(windAngleSlider.value);
      this._syncWindUI();
    });
    windTurbSlider.addEventListener('input', () => {
      this.wind.turbulence = parseFloat(windTurbSlider.value);
      this._syncWindUI();
    });
    windDragToggle.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.wind.airDragEnabled = !this.wind.airDragEnabled;
      this._syncWindUI();
    });
    windDragSlider.addEventListener('input', () => {
      this.wind.airDragStrength = parseFloat(windDragSlider.value);
      this._syncWindUI();
    });
    bindStaticNumInput('wind-speed-input', 0, 1200, (v) => {
      if (v !== null) this.wind.speed = v;
      this._syncWindUI();
    });
    bindStaticNumInput('wind-angle-input', -180, 180, (v) => {
      if (v !== null) this.wind.angleDeg = v;
      this._syncWindUI();
    });
    bindStaticNumInput('wind-turb-input', 0, 100, (v) => {
      if (v !== null) this.wind.turbulence = v / 100;
      this._syncWindUI();
    });
    bindStaticNumInput('wind-drag-input', 0.2, 2.5, (v) => {
      if (v !== null) this.wind.airDragStrength = v;
      this._syncWindUI();
    });
    windLinesToggle.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.wind.showWindLines = !this.wind.showWindLines;
      if (!this.wind.showWindLines) this.wind.clearStreamlines();
      this._syncWindUI();
    });

    window.addEventListener('pointerdown', (e) => {
      if (this.windPopoverOpen && !windPopover.contains(e.target) && !btnWind.contains(e.target)) {
        this.closeWindPopover();
      }
    });

    this._syncWindUI();

    // Snap toggle + Snap Grid Size popover
    const btnSnap = document.getElementById('btn-snap');
    const btnSnapSize = document.getElementById('btn-snap-size');
    const snapPopover = document.getElementById('snap-popover');
    const snapPresetsEl = document.getElementById('snap-presets');
    const snapSizeSlider = document.getElementById('snap-size-slider');
    const snapEnableToggle = document.getElementById('snap-enable-toggle');

    for (const px of SNAP_PRESETS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'preset-chip';
      chip.dataset.snapPx = String(px);
      chip.innerHTML = `<span class="preset-chip-name">${px}px</span>`;
      chip.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.setGridStep(px, true);
      });
      snapPresetsEl.appendChild(chip);
    }

    btnSnap.addEventListener('click', () => {
      this.sound.unlock();
      this.toggleSnap();
    });

    btnSnapSize.addEventListener('click', (e) => {
      e.stopPropagation();
      this.sound.unlock();
      this.sound.playClick();
      this.toggleSnapPopover();
    });

    snapPopover.addEventListener('pointerdown', (e) => e.stopPropagation());

    document.getElementById('snap-reset').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.setGridStep(DEFAULT_GRID_STEP, false);
    });

    snapSizeSlider.addEventListener('input', () => {
      this.setGridStep(parseInt(snapSizeSlider.value, 10), false);
    });

    bindStaticNumInput('snap-size-input', 5, 100, (v) => {
      if (v === null) this._syncSnapUI();
      else this.setGridStep(Math.round(v), false);
    });

    snapEnableToggle.addEventListener('click', () => {
      this.sound.unlock();
      this.toggleSnap();
    });

    window.addEventListener('pointerdown', (e) => {
      if (
        this.snapPopoverOpen &&
        !snapPopover.contains(e.target) &&
        !btnSnapSize.contains(e.target) &&
        !btnSnap.contains(e.target)
      ) {
        this.closeSnapPopover();
      }
    });

    this._syncSnapUI();

    // World Boundaries Popover (Floor / Ceiling / Left & Right Walls)
    const btnBounds = document.getElementById('btn-bounds');
    const boundsPopover = document.getElementById('bounds-popover');
    const boundsPresetsEl = document.getElementById('bounds-presets');
    const bWidthSlider = document.getElementById('bounds-width-slider');
    const bHeightSlider = document.getElementById('bounds-height-slider');

    for (const bp of BOUNDS_PRESETS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'preset-chip';
      chip.dataset.boundsId = bp.id;
      chip.innerHTML = `<span class="preset-chip-name">${bp.label}</span><span class="preset-chip-val">${bp.sub}</span>`;
      chip.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.applyWorldBounds(bp.cfg, true);
        this.showToast(`空間枠: ${bp.label}`);
      });
      boundsPresetsEl.appendChild(chip);
    }

    btnBounds.addEventListener('click', (e) => {
      e.stopPropagation();
      this.sound.unlock();
      this.sound.playClick();
      this.toggleBoundsPopover();
    });

    boundsPopover.addEventListener('pointerdown', (e) => {
      this.boundsGestureRecorded = false;
      e.stopPropagation();
    });

    document.getElementById('bounds-reset').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.applyWorldBounds(DEFAULT_WORLD_BOUNDS, true);
      this.showToast('空間枠をオープン地面に戻しました');
    });

    const bindBoundsToggle = (id, key) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.applyWorldBounds({ [key]: !this.sim.worldBounds[key] }, true);
      });
    };
    bindBoundsToggle('bounds-floor-toggle', 'floor');
    bindBoundsToggle('bounds-ceiling-toggle', 'ceiling');
    bindBoundsToggle('bounds-left-toggle', 'leftWall');
    bindBoundsToggle('bounds-right-toggle', 'rightWall');

    const applyBoundsSize = (key, val) => {
      if (!this.boundsGestureRecorded) {
        this.pushUndoCheckpoint();
        this.boundsGestureRecorded = true;
      }
      this.applyWorldBounds({ [key]: val }, false);
    };
    bWidthSlider.addEventListener('input', () => applyBoundsSize('boxWidth', parseInt(bWidthSlider.value, 10)));
    bHeightSlider.addEventListener('input', () => applyBoundsSize('boxHeight', parseInt(bHeightSlider.value, 10)));
    bindStaticNumInput('bounds-width-input', 400, 4000, (v) => {
      if (v === null) this._syncBoundsUI();
      else applyBoundsSize('boxWidth', Math.round(v));
    });
    bindStaticNumInput('bounds-height-input', 300, 2400, (v) => {
      if (v === null) this._syncBoundsUI();
      else applyBoundsSize('boxHeight', Math.round(v));
    });

    window.addEventListener('pointerdown', (e) => {
      if (this.boundsPopoverOpen && !boundsPopover.contains(e.target) && !btnBounds.contains(e.target)) {
        this.closeBoundsPopover();
      }
    });

    this._syncBoundsUI();

    // World Theme Popover (Background & Ground Appearance Customization)
    const btnTheme = document.getElementById('btn-theme');
    const themePopover = document.getElementById('theme-popover');
    const themePresetsEl = document.getElementById('theme-presets');
    const themeGroundSel = document.getElementById('theme-ground-select');
    const themeGridToggle = document.getElementById('theme-grid-toggle');
    const themeBgColor = document.getElementById('theme-bg-color');
    const themeGroundColor = document.getElementById('theme-ground-color');

    for (const th of WORLD_THEME_LIST) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'preset-chip';
      chip.dataset.themeId = th.id;
      chip.innerHTML = `<span class="theme-swatch-bar"><span class="theme-swatch-half" style="background:${th.swatch[0]}"></span><span class="theme-swatch-half" style="background:${th.swatch[1]}"></span></span><span class="preset-chip-name">${th.name}</span><span class="preset-chip-val">${th.sub}</span>`;
      chip.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.setWorldTheme({ preset: th.id, groundStyle: 'auto', customBg: '', customGround: '' });
        this.showToast(`テーマ: ${th.name}`);
      });
      themePresetsEl.appendChild(chip);
    }

    btnTheme.addEventListener('click', (e) => {
      e.stopPropagation();
      this.sound.unlock();
      this.sound.playClick();
      this.toggleThemePopover();
    });

    themePopover.addEventListener('pointerdown', (e) => e.stopPropagation());

    document.getElementById('theme-reset').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.setWorldTheme({ ...DEFAULT_WORLD_THEME });
      this.showToast('背景・地面テーマを標準（ダークラボ）に戻しました');
    });

    themeGroundSel.addEventListener('change', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.setWorldTheme({ groundStyle: themeGroundSel.value });
    });

    themeGridToggle.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.setWorldTheme({ showGrid: !this.worldTheme.showGrid });
    });

    themeBgColor.addEventListener('input', () => {
      this.setWorldTheme({ customBg: themeBgColor.value });
    });
    document.getElementById('theme-bg-clear').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.setWorldTheme({ customBg: '' });
    });

    themeGroundColor.addEventListener('input', () => {
      this.setWorldTheme({ customGround: themeGroundColor.value });
    });
    document.getElementById('theme-ground-clear').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.setWorldTheme({ customGround: '' });
    });

    window.addEventListener('pointerdown', (e) => {
      if (this.themePopoverOpen && !themePopover.contains(e.target) && !btnTheme.contains(e.target)) {
        this.closeThemePopover();
      }
    });

    this._syncThemeUI();

    // Multi-Visualization Popover (Temperature / Wind Vector Field / Voltage Map)
    const btnThermo = document.getElementById('btn-thermo');
    const vizPopover = document.getElementById('viz-popover');

    btnThermo.addEventListener('click', (e) => {
      e.stopPropagation();
      this.sound.unlock();
      this.sound.playClick();
      this.toggleVizPopover();
    });

    vizPopover.addEventListener('pointerdown', (e) => e.stopPropagation());

    document.getElementById('viz-reset').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.viz.thermal = false;
      this.viz.wind = false;
      this.viz.voltage = false;
      this._syncVizUI();
      this.showToast('可視化モード: すべて OFF');
    });

    const bindVizToggle = (id, key, label) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.viz[key] = !this.viz[key];
        this._syncVizUI();
        this.showToast(`${label}: ${this.viz[key] ? 'ON' : 'OFF'}`);
      });
    };
    bindVizToggle('viz-thermal-toggle', 'thermal', '温度・サーモ表示');
    bindVizToggle('viz-wind-toggle', 'wind', '風場ベクトル表示');
    bindVizToggle('viz-voltage-toggle', 'voltage', '電圧・回路マップ');

    window.addEventListener('pointerdown', (e) => {
      if (this.vizPopoverOpen && !vizPopover.contains(e.target) && !btnThermo.contains(e.target)) {
        this.closeVizPopover();
      }
    });

    this._syncVizUI();

    // Camera Follow Pill controls (mode toggle / center offset / stop)
    document.getElementById('btn-follow-mode').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.setFollowMode(this.followMode === 'exact' ? 'smooth' : 'exact', true);
    });
    document.getElementById('btn-follow-center').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.resetFollowOffset(true);
    });
    document.getElementById('btn-follow-stop').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.setFollowBody(null, true);
    });

    // Categorized Settings Hub modal & Unlimited Fluid confirmation dialog
    document.getElementById('btn-settings').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.openSettingsModal();
    });
    document.getElementById('btn-settings-close').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.closeSettingsModal();
    });
    document.getElementById('settings-modal').addEventListener('pointerdown', (e) => {
      if (e.target.id === 'settings-modal') {
        this.closeSettingsModal();
      }
    });
    document.querySelectorAll('.settings-tab').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.activeSettingsTab = tabBtn.dataset.stab || 'env';
        this._renderSettingsModal();
      });
    });
    document.getElementById('btn-unlimited-cancel').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.closeUnlimitedFluidModal();
    });
    document.getElementById('btn-unlimited-confirm').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.closeUnlimitedFluidModal();
      this.setFluidCap(Infinity, true);
    });
    document.getElementById('unlimited-fluid-modal').addEventListener('pointerdown', (e) => {
      if (e.target.id === 'unlimited-fluid-modal') {
        this.closeUnlimitedFluidModal();
      }
    });

    // Visual Effects (VFX) clarity cycle: normal -> low -> minimal
    const savedFx = (() => {
      try {
        return localStorage.getItem('kinetic_lab_vfx_level_v1') || 'normal';
      } catch {
        return 'normal';
      }
    })();
    this.vfx.setFxLevel(savedFx);
    this._syncVfxButton();
    const btnVfx = document.getElementById('btn-vfx');
    btnVfx.addEventListener('click', () => {
      this.sound.unlock();
      this.cycleVfxLevel();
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

    // Undo / Redo buttons
    document.getElementById('btn-undo').addEventListener('click', () => {
      this.sound.unlock();
      this.performUndo();
    });
    document.getElementById('btn-redo').addEventListener('click', () => {
      this.sound.unlock();
      this.performRedo();
    });

    // Reload current scene (or reload last imported JSON scene)
    document.getElementById('btn-reload').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.reloadCurrentScene();
    });

    // Save / Load Scene JSON
    document.getElementById('btn-save-json').addEventListener('click', () => {
      this.sound.unlock();
      this.exportSceneJSON();
    });
    const fileInput = document.getElementById('file-load-json');
    document.getElementById('btn-load-json').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      fileInput.value = '';
      fileInput.click();
    });
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (file) this.importSceneJSONFile(file);
    });

    // Drag-and-drop .json scene file anywhere onto window
    let jsonDragDepth = 0;
    const hasFileTransfer = (e) =>
      e.dataTransfer?.types && [...e.dataTransfer.types].includes('Files');
    window.addEventListener('dragenter', (e) => {
      if (!hasFileTransfer(e)) return;
      e.preventDefault();
      jsonDragDepth++;
      document.body.classList.add('json-dragover');
    });
    window.addEventListener('dragover', (e) => {
      if (!hasFileTransfer(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', (e) => {
      if (!hasFileTransfer(e)) return;
      jsonDragDepth = Math.max(0, jsonDragDepth - 1);
      if (jsonDragDepth === 0) {
        document.body.classList.remove('json-dragover');
      }
    });
    window.addEventListener('drop', (e) => {
      if (!hasFileTransfer(e)) return;
      e.preventDefault();
      jsonDragDepth = 0;
      document.body.classList.remove('json-dragover');
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        this.sound.unlock();
        this.importSceneJSONFile(file);
      }
    });

    // Clear all fluid particles (water / oil / magma / acid / molten metal)
    document.getElementById('btn-clear-water').addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      const removed = this.water.count;
      if (removed > 0) {
        this.pushUndoCheckpoint();
        this.water.clear();
        if (this.selectedFluids.size > 0) {
          this.selectedFluids.clear();
          this._renderInspector();
        }
      }
      this.showToast(removed > 0 ? `液体粒子を全消去しました（${removed}粒）` : '消去する液体はありません');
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

    // Capture-phase Undo checkpointing for all Inspector sliders, inputs, selects, and mutating toggles
    const inspBody = document.getElementById('insp-body');
    const resetInspGesture = () => {
      this.inspGestureRecorded = false;
    };
    inspBody.addEventListener('pointerdown', resetInspGesture, true);
    inspBody.addEventListener('focusin', resetInspGesture, true);
    const recordInspInputOnce = (e) => {
      const el = e.target;
      if (!el?.matches?.('input, select')) return;
      if (!this.inspGestureRecorded) {
        this.pushUndoCheckpoint();
        this.inspGestureRecorded = true;
      }
    };
    inspBody.addEventListener('input', recordInspInputOnce, true);
    inspBody.addEventListener('change', recordInspInputOnce, true);
    inspBody.addEventListener(
      'click',
      (e) => {
        const btn = e.target.closest('button');
        if (!btn || !inspBody.contains(btn)) return;
        if (btn.dataset.noUndo === '1') return;
        this.pushUndoCheckpoint();
      },
      true
    );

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

    this._renderFavorites();
    this._renderToolList();
    this._renderSubOptions();
    this._syncHistoryButtons();
  }

  _loadFavorites() {
    try {
      const raw = localStorage.getItem(FAV_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter((id) => TOOLS.some((t) => t.id === id)).slice(0, MAX_FAVORITES);
          return valid;
        }
      }
    } catch {
      // Ignore storage failures
    }
    return [...DEFAULT_FAVORITES];
  }

  _saveFavorites() {
    try {
      localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(this.favorites));
    } catch {
      // Ignore storage failures
    }
  }

  toggleFavorite(toolId) {
    const tool = TOOLS.find((t) => t.id === toolId);
    if (!tool) return;
    const idx = this.favorites.indexOf(toolId);
    if (idx !== -1) {
      this.favorites.splice(idx, 1);
      this.showToast(`お気に入り解除: ${tool.name}`);
    } else {
      if (this.favorites.length >= MAX_FAVORITES) {
        this.showToast(`お気に入りは最大 ${MAX_FAVORITES} 個までです`);
        return;
      }
      this.favorites.push(toolId);
      this.showToast(`お気に入り登録: ${tool.name}（キー ${this.favorites.length}）`);
    }
    this._saveFavorites();
    this._renderFavorites();
    this._renderToolList();
  }

  _renderFavorites() {
    const list = document.getElementById('fav-list');
    list.innerHTML = '';
    if (this.favorites.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'fav-empty';
      empty.textContent = '右クリックで登録';
      list.appendChild(empty);
      return;
    }

    this.favorites.forEach((toolId, idx) => {
      const tool = TOOLS.find((t) => t.id === toolId);
      if (!tool) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      const isDraggingThis = this.favDrag && this.favDrag.active && this.favDrag.toolId === tool.id;
      btn.className = `tool-btn${tool.id === this.activeTool ? ' active' : ''}${isDraggingThis ? ' fav-dragging' : ''}`;
      btn.dataset.favTool = tool.id;
      btn.dataset.favIdx = String(idx);
      btn.title = `${tool.name} [キー ${idx + 1}] — ドラッグで並び替え / 右クリックでお気に入り解除`;
      btn.innerHTML = `
        <span class="tool-kbd">${idx + 1}</span>
        <span class="tool-icon">${ICONS[tool.id] || ''}</span>
        <span class="tool-name">${tool.name}</span>
      `;

      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        this.sound.unlock();
        this.favDrag = {
          toolId: tool.id,
          startX: e.clientX,
          startY: e.clientY,
          active: false,
          reordered: false,
        };
      });

      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.sound.unlock();
        this.sound.playClick();
        this.toggleFavorite(tool.id);
      });

      list.appendChild(btn);
    });
  }

  _bindFavDragEvents() {
    window.addEventListener('pointermove', (e) => {
      if (!this.favDrag) return;
      const dx = e.clientX - this.favDrag.startX;
      const dy = e.clientY - this.favDrag.startY;
      if (!this.favDrag.active) {
        if (Math.hypot(dx, dy) < 6) return;
        this.favDrag.active = true;
        this._renderFavorites();
      }

      const list = document.getElementById('fav-list');
      const buttons = [...list.querySelectorAll('.tool-btn')];
      if (buttons.length < 2) return;

      const curIdx = this.favorites.indexOf(this.favDrag.toolId);
      if (curIdx === -1) return;

      let targetIdx = curIdx;
      for (let i = 0; i < buttons.length; i++) {
        const rect = buttons[i].getBoundingClientRect();
        const mid = rect.left + rect.width * 0.5;
        if (e.clientX < mid) {
          targetIdx = i;
          break;
        }
        targetIdx = i;
      }

      if (targetIdx !== curIdx) {
        this.favorites.splice(curIdx, 1);
        this.favorites.splice(targetIdx, 0, this.favDrag.toolId);
        this.favDrag.reordered = true;
        this._saveFavorites();
        this._renderFavorites();
        this.sound.playClick();
      }
    });

    const endFavDrag = () => {
      if (!this.favDrag) return;
      const drag = this.favDrag;
      this.favDrag = null;
      if (drag.active) {
        this._renderFavorites();
        if (drag.reordered) {
          const newSlot = this.favorites.indexOf(drag.toolId) + 1;
          const t = TOOLS.find((x) => x.id === drag.toolId);
          if (t && newSlot > 0) {
            this.showToast(`お気に入り並び替え: ${t.name} → キー ${newSlot}`);
          }
        }
      } else {
        this.sound.playClick();
        this.selectTool(drag.toolId, false);
      }
    };

    window.addEventListener('pointerup', endFavDrag);
    window.addEventListener('pointercancel', endFavDrag);
  }

  _renderToolList() {
    const list = document.getElementById('tool-list');
    list.innerHTML = '';
    const filtered = TOOLS.filter((t) => t.cat === this.activeCategory);
    for (const tool of filtered) {
      const isFav = this.favorites.includes(tool.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tool-btn${tool.id === this.activeTool ? ' active' : ''}`;
      btn.dataset.toolId = tool.id;
      btn.title = `${tool.hint}（右クリックまたは星でお気に入り登録/解除）`;
      btn.innerHTML = `
        <span class="tool-star${isFav ? ' pinned' : ''}" title="お気に入り登録 / 解除">${isFav ? ICONS.starFilled : ICONS.star}</span>
        <span class="tool-icon">${ICONS[tool.id] || ''}</span>
        <span class="tool-name">${tool.name}</span>
      `;
      btn.addEventListener('click', (e) => {
        this.sound.unlock();
        this.sound.playClick();
        if (e.target.closest('.tool-star')) {
          e.stopPropagation();
          this.toggleFavorite(tool.id);
          return;
        }
        this.selectTool(tool.id, true);
      });
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.sound.unlock();
        this.sound.playClick();
        this.toggleFavorite(tool.id);
      });
      list.appendChild(btn);
    }
  }

  selectTool(toolId, switchTab = true) {
    const found = TOOLS.find((t) => t.id === toolId);
    if (!found) return;
    this._cancelKeyRecording();
    this.activeTool = toolId;
    this.polyDraftPoints = [];
    if (switchTab && this.activeCategory !== found.cat) {
      this.activeCategory = found.cat;
      document.querySelectorAll('.tab-btn').forEach((t) => {
        t.classList.toggle('active', t.dataset.cat === found.cat);
      });
    }
    this._renderFavorites();
    this._renderToolList();
    this._renderSubOptions();
    this.canvas.style.cursor = toolId === 'grab' ? 'default' : toolId === 'erase' ? 'not-allowed' : 'crosshair';
    this.showToast(`${found.name} — ${found.hint}`);
  }

  _cancelKeyRecording() {
    if (!this.recordingKey) return;
    const { btn, prevCode } = this.recordingKey;
    if (btn && btn.isConnected) {
      btn.classList.remove('recording');
      btn.textContent = formatKeyCode(prevCode);
    }
    this.recordingKey = null;
  }

  _createKeybindControl(currentCode, onChange, isWorldEdit = false) {
    const wrap = document.createElement('div');
    wrap.className = 'keybind-wrap';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `key-btn${currentCode ? ' bound' : ''}`;
    btn.dataset.noUndo = '1';
    btn.textContent = formatKeyCode(currentCode);
    btn.title = 'クリック後に割り当てたいキーを押す（Escでキャンセル）';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.sound.unlock();
      this.sound.playClick();
      if (this.recordingKey && this.recordingKey.btn === btn) {
        this._cancelKeyRecording();
        return;
      }
      this._cancelKeyRecording();
      btn.classList.add('recording');
      btn.textContent = 'キー入力...';
      this.recordingKey = { btn, prevCode: currentCode, onChange, isWorldEdit };
      this.showToast('割り当てるキーを押してください（Escでキャンセル）');
    });
    wrap.appendChild(btn);

    if (currentCode) {
      const clr = document.createElement('button');
      clr.type = 'button';
      clr.className = 'key-clear';
      clr.dataset.noUndo = '1';
      clr.textContent = '×';
      clr.title = 'キー割当を解除';
      clr.addEventListener('click', (e) => {
        e.stopPropagation();
        this.sound.unlock();
        this.sound.playClick();
        this._cancelKeyRecording();
        if (isWorldEdit) this.pushUndoCheckpoint();
        onChange('');
        this._renderControlsHUD();
      });
      wrap.appendChild(clr);
    }

    return wrap;
  }

  _renderControlsHUD() {
    const hud = document.getElementById('controls-hud');
    const list = document.getElementById('controls-hud-list');
    if (!hud || !list) return;
    const summary = this.sim.getBoundKeySummary();
    if (summary.size === 0) {
      hud.classList.add('hidden');
      this._lastControlsHudKey = '';
      return;
    }
    const sig = [...summary.entries()]
      .map(([code, acts]) => `${code}:${[...acts].join('/')}`)
      .join('|');
    if (sig === this._lastControlsHudKey && !hud.classList.contains('hidden')) {
      this._updateControlsHUDPressed();
      return;
    }
    this._lastControlsHudKey = sig;
    hud.classList.remove('hidden');
    list.innerHTML = '';
    for (const [code, acts] of summary.entries()) {
      const chip = document.createElement('div');
      chip.className = `ctrl-key-chip${this.sim.activeKeys.has(code) ? ' pressed' : ''}`;
      chip.dataset.keyCode = code;
      const kbd = document.createElement('kbd');
      kbd.textContent = formatKeyCode(code);
      const span = document.createElement('span');
      span.textContent = [...acts].slice(0, 2).join('/');
      chip.appendChild(kbd);
      chip.appendChild(span);
      list.appendChild(chip);
    }
  }

  _updateControlsHUDPressed() {
    const list = document.getElementById('controls-hud-list');
    if (!list) return;
    list.querySelectorAll('.ctrl-key-chip').forEach((chip) => {
      chip.classList.toggle('pressed', this.sim.activeKeys.has(chip.dataset.keyCode));
    });
  }

  _renderSubOptions() {
    const box = document.getElementById('sub-options');
    box.innerHTML = '';
    let hasControls = false;

    const addSep = () => {
      if (!hasControls) return;
      const s = document.createElement('div');
      s.className = 'sub-sep';
      box.appendChild(s);
    };

    const addChips = (label, options, current, onSelect) => {
      addSep();
      const grp = document.createElement('div');
      grp.className = 'sub-group';
      if (label) {
        const lbl = document.createElement('span');
        lbl.className = 'sub-label';
        lbl.textContent = label;
        grp.appendChild(lbl);
      }
      for (const opt of options) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `sub-chip${opt.val === current ? ' active' : ''}`;
        b.textContent = opt.label;
        b.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          onSelect(opt.val);
          this._renderSubOptions();
        });
        grp.appendChild(b);
      }
      box.appendChild(grp);
      hasControls = true;
    };

    const addRange = (label, min, max, step, value, fmt, onChange) => {
      addSep();
      const grp = document.createElement('div');
      grp.className = 'sub-group';
      const lbl = document.createElement('span');
      lbl.className = 'sub-label';
      lbl.textContent = label;
      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'sub-range';
      input.min = min;
      input.max = max;
      input.step = step;
      input.value = value;
      const { wrap } = this._bindRangeWithNumberInput(input, min, max, step, value, fmt, onChange, 'sub');
      grp.appendChild(lbl);
      grp.appendChild(input);
      grp.appendChild(wrap);
      box.appendChild(grp);
      hasControls = true;
    };

    const addToggle = (label, value, onToggle) => {
      addSep();
      const grp = document.createElement('div');
      grp.className = 'sub-group';
      const lbl = document.createElement('span');
      lbl.className = 'sub-label';
      lbl.textContent = label;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `sub-chip${value ? ' active' : ''}`;
      b.textContent = value ? 'ON' : 'OFF';
      b.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        onToggle(!value);
        this._renderSubOptions();
      });
      grp.appendChild(lbl);
      grp.appendChild(b);
      box.appendChild(grp);
      hasControls = true;
    };

    const addKey = (label, currentCode, onChange) => {
      addSep();
      const grp = document.createElement('div');
      grp.className = 'sub-group';
      const lbl = document.createElement('span');
      lbl.className = 'sub-label';
      lbl.textContent = label;
      grp.appendChild(lbl);
      grp.appendChild(this._createKeybindControl(currentCode, onChange));
      box.appendChild(grp);
      hasControls = true;
    };

    const t = this.activeTool;

    if (t === 'bomb') {
      addRange('タイマー', 0.5, 10.0, 0.5, this.toolOpts.bombTimer, (v) => `${v.toFixed(1)}s`, (v) => {
        this.toolOpts.bombTimer = v;
      });
      addChips(
        '',
        [
          { val: 1.0, label: '1s' },
          { val: 3.0, label: '3s' },
          { val: 5.0, label: '5s' },
        ],
        this.toolOpts.bombTimer,
        (v) => (this.toolOpts.bombTimer = v)
      );
      addRange('威力', 0.4, 3.0, 0.1, this.toolOpts.bombPower, (v) => `${v.toFixed(1)}x`, (v) => {
        this.toolOpts.bombPower = v;
      });
      addRange('範囲', 80, 600, 10, this.toolOpts.bombRadius, (v) => `${Math.round(v)}px`, (v) => {
        this.toolOpts.bombRadius = v;
      });
    } else if (t === 'tnt') {
      addRange('威力', 0.4, 3.0, 0.1, this.toolOpts.tntPower, (v) => `${v.toFixed(1)}x`, (v) => {
        this.toolOpts.tntPower = v;
      });
      addRange('範囲', 80, 600, 10, this.toolOpts.tntRadius, (v) => `${Math.round(v)}px`, (v) => {
        this.toolOpts.tntRadius = v;
      });
      addChips(
        'サイズ',
        [
          { val: 36, label: '小' },
          { val: 48, label: '標準' },
          { val: 64, label: '大' },
        ],
        this.toolOpts.tntSize,
        (v) => (this.toolOpts.tntSize = v)
      );
      addKey('遠隔起爆', this.toolOpts.tntKey, (v) => {
        this.toolOpts.tntKey = v;
        this._renderSubOptions();
      });
    } else if (t === 'laser') {
      addChips(
        '光色',
        [
          { val: 'red', label: '赤' },
          { val: 'white', label: '白(分光)' },
          { val: 'green', label: '緑' },
          { val: 'cyan', label: 'シアン' },
          { val: 'blue', label: '青' },
          { val: 'violet', label: '紫' },
        ],
        this.toolOpts.laserColor,
        (v) => (this.toolOpts.laserColor = v)
      );
      addRange('出力', 0.2, 3.0, 0.1, this.toolOpts.laserPower, (v) => `${v.toFixed(1)}x`, (v) => {
        this.toolOpts.laserPower = v;
      });
      addKey('照射キー', this.toolOpts.laserKey, (v) => {
        this.toolOpts.laserKey = v;
        this._renderSubOptions();
      });
    } else if (t === 'mirror') {
      addChips(
        'タイプ',
        [
          { val: 'mirror', label: '全反射鏡' },
          { val: 'splitter', label: 'ハーフミラー' },
        ],
        this.toolOpts.mirrorMode,
        (v) => (this.toolOpts.mirrorMode = v)
      );
      addToggle('固定 (Static)', this.toolOpts.mirrorStatic, (v) => (this.toolOpts.mirrorStatic = v));
    } else if (t === 'prism') {
      addRange('屈折率', 1.1, 2.4, 0.02, this.toolOpts.prismIOR, (v) => v.toFixed(2), (v) => {
        this.toolOpts.prismIOR = v;
      });
      addRange('分光', 0.0, 2.0, 0.1, this.toolOpts.prismDispersion, (v) => `${v.toFixed(1)}x`, (v) => {
        this.toolOpts.prismDispersion = v;
      });
      addToggle('固定 (Static)', this.toolOpts.prismStatic, (v) => (this.toolOpts.prismStatic = v));
    } else if (t === 'photoSensor') {
      addChips(
        '反応',
        [
          { val: 'lit', label: '照射で出力' },
          { val: 'blocked', label: '遮断で出力' },
        ],
        this.toolOpts.sensorTrigger,
        (v) => (this.toolOpts.sensorTrigger = v)
      );
      addRange('出力電圧', 6, 72, 2, this.toolOpts.sensorVoltage, (v) => `${Math.round(v)}V`, (v) => {
        this.toolOpts.sensorVoltage = v;
      });
      addChips(
        'フィルタ',
        [
          { val: 'any', label: '全色' },
          { val: 'red', label: '赤' },
          { val: 'green', label: '緑' },
          { val: 'blue', label: '青' },
        ],
        this.toolOpts.sensorFilter,
        (v) => (this.toolOpts.sensorFilter = v)
      );
      addToggle('固定 (Static)', this.toolOpts.sensorStatic, (v) => (this.toolOpts.sensorStatic = v));
    } else if (t === 'thermal') {
      addChips(
        'モード',
        [
          { val: 'burner', label: 'バーナー (加熱)' },
          { val: 'cooler', label: '冷却器 (冷凍)' },
        ],
        this.toolOpts.thermalMode,
        (v) => (this.toolOpts.thermalMode = v)
      );
      addRange('出力', 0.4, 2.5, 0.1, this.toolOpts.thermalPower, (v) => `${v.toFixed(1)}x`, (v) => {
        this.toolOpts.thermalPower = v;
      });
      addKey('作動キー', this.toolOpts.thermalKey, (v) => {
        this.toolOpts.thermalKey = v;
        this._renderSubOptions();
      });
    } else if (t === 'boom') {
      addChips(
        'モード',
        [
          { val: 'blast', label: '爆破' },
          { val: 'attract', label: '引力 (長押し)' },
          { val: 'repel', label: '斥力 (長押し)' },
        ],
        this.toolOpts.boomMode,
        (v) => (this.toolOpts.boomMode = v)
      );
      addRange(
        this.toolOpts.boomMode === 'blast' ? '威力' : '強さ',
        0.4,
        3.0,
        0.1,
        this.toolOpts.boomPower,
        (v) => `${v.toFixed(1)}x`,
        (v) => {
          this.toolOpts.boomPower = v;
        }
      );
      addRange('範囲', 80, 600, 10, this.toolOpts.boomRadius, (v) => `${Math.round(v)}px`, (v) => {
        this.toolOpts.boomRadius = v;
      });
    } else if (t === 'mine') {
      addRange('起動遅延', 0.2, 2.0, 0.1, this.toolOpts.mineArmDelay, (v) => `${v.toFixed(1)}s`, (v) => {
        this.toolOpts.mineArmDelay = v;
      });
      addRange('威力', 0.4, 3.0, 0.1, this.toolOpts.minePower, (v) => `${v.toFixed(1)}x`, (v) => {
        this.toolOpts.minePower = v;
      });
      addRange('範囲', 80, 600, 10, this.toolOpts.mineRadius, (v) => `${Math.round(v)}px`, (v) => {
        this.toolOpts.mineRadius = v;
      });
    } else if (t === 'water') {
      addChips(
        '液体',
        [
          { val: 'water', label: '水' },
          { val: 'oil', label: '油 (可燃)' },
          { val: 'magma', label: 'マグマ' },
          { val: 'acid', label: '酸 (腐食)' },
        ],
        this.toolOpts.fluidType,
        (v) => (this.toolOpts.fluidType = v)
      );
      addChips(
        '放出量',
        [
          { val: 2, label: '細流' },
          { val: 4, label: '標準' },
          { val: 7, label: '大流量' },
        ],
        this.toolOpts.waterRate,
        (v) => (this.toolOpts.waterRate = v)
      );
    } else if (t === 'polygon') {
      addChips(
        '素材',
        [
          { val: 'wood', label: '木' },
          { val: 'metal', label: '鉄' },
          { val: 'ice', label: '氷' },
          { val: 'glass', label: 'ガラス' },
          { val: 'wall', label: '固定壁' },
        ],
        this.toolOpts.polyMaterial,
        (v) => (this.toolOpts.polyMaterial = v)
      );
      addChips(
        '描き方',
        [
          { val: 'freehand', label: 'フリーハンド' },
          { val: 'vertex', label: '頂点クリック' },
        ],
        this.toolOpts.polyDrawMode,
        (v) => {
          this.toolOpts.polyDrawMode = v;
          this.polyDraftPoints = [];
        }
      );
      if (this.toolOpts.polyMaterial !== 'wall') {
        addToggle('固定 (Static)', this.toolOpts.materialStatic, (v) => {
          this.toolOpts.materialStatic = v;
        });
        if (this.toolOpts.polyMaterial === 'ice') {
          addRange('初期温度', -80, -2, 2, this.toolOpts.iceTemp, (v) => `${Math.round(v)}℃`, (v) => {
            this.toolOpts.iceTemp = v;
          });
        } else {
          addRange('反発', 0, 1, 0.05, this.toolOpts.materialRestitution, (v) => v.toFixed(2), (v) => {
            this.toolOpts.materialRestitution = v;
          });
        }
      }
    } else if (t === 'wood' || t === 'ice' || t === 'metal' || t === 'glass') {
      addToggle('固定 (Static)', this.toolOpts.materialStatic, (v) => {
        this.toolOpts.materialStatic = v;
      });
      if (t === 'ice') {
        addChips(
          '初期温度',
          [
            { val: -18, label: '-18℃' },
            { val: -80, label: '-80℃ (極冷)' },
          ],
          this.toolOpts.iceTemp,
          (v) => (this.toolOpts.iceTemp = v)
        );
      } else {
        addRange('反発係数', 0, 1, 0.05, this.toolOpts.materialRestitution, (v) => v.toFixed(2), (v) => {
          this.toolOpts.materialRestitution = v;
        });
      }
      if (t === 'glass') {
        addChips(
          'クリック向き',
          [
            { val: 'vertical', label: '縦板' },
            { val: 'horizontal', label: '横板' },
          ],
          this.toolOpts.glassOrient,
          (v) => (this.toolOpts.glassOrient = v)
        );
      }
    } else if (t === 'ball') {
      addRange('反発係数', 0.1, 1.0, 0.02, this.toolOpts.ballRestitution, (v) => v.toFixed(2), (v) => {
        this.toolOpts.ballRestitution = v;
      });
    } else if (t === 'metalBall') {
      addRange('反発係数', 0, 1.0, 0.05, this.toolOpts.metalBallRestitution, (v) => v.toFixed(2), (v) => {
        this.toolOpts.metalBallRestitution = v;
      });
      addChips(
        '初期温度',
        [
          { val: 20, label: '常温 20℃' },
          { val: 1000, label: '赤熱 1000℃' },
        ],
        this.toolOpts.metalBallTemp,
        (v) => (this.toolOpts.metalBallTemp = v)
      );
    } else if (t === 'pin') {
      addChips(
        'モーター',
        [
          { val: 'off', label: 'OFF' },
          { val: 'electric', label: '電動 (通電時)' },
          { val: 'always', label: '常時回転' },
        ],
        this.toolOpts.pinMotorMode,
        (v) => (this.toolOpts.pinMotorMode = v)
      );
      if (this.toolOpts.pinMotorMode !== 'off') {
        addRange('回転速度', -60, 60, 0.5, this.toolOpts.pinMotorSpeed, (v) => `${v.toFixed(1)}`, (v) => {
          this.toolOpts.pinMotorSpeed = v;
        });
        addRange('トルク', 0.1, 5.0, 0.1, this.toolOpts.pinMotorTorque, (v) => `${v.toFixed(1)}x`, (v) => {
          this.toolOpts.pinMotorTorque = v;
        });
        addChips(
          '',
          [
            { val: -12.0, label: '逆転' },
            { val: 0, label: '0 (停止)' },
            { val: 12.0, label: '正転' },
          ],
          this.toolOpts.pinMotorSpeed,
          (v) => (this.toolOpts.pinMotorSpeed = v)
        );
      }
      addToggle('ブレーキ個別強度', this.toolOpts.pinSeparateBrake, (v) => {
        this.toolOpts.pinSeparateBrake = v;
      });
      if (this.toolOpts.pinSeparateBrake) {
        addRange('ブレーキ力', 0.1, 5.0, 0.1, this.toolOpts.pinBrakeTorque, (v) => `${v.toFixed(1)}x`, (v) => {
          this.toolOpts.pinBrakeTorque = v;
        });
      }
      addToggle('負荷で壊れる', this.toolOpts.pinBreakable, (v) => {
        this.toolOpts.pinBreakable = v;
      });
      if (this.toolOpts.pinBreakable) {
        addRange('壊れる強さ', 0.2, 10.0, 0.2, this.toolOpts.pinBreakStrength, (v) => v.toFixed(1), (v) => {
          this.toolOpts.pinBreakStrength = v;
        });
      }
    } else if (t === 'bolt') {
      addToggle('負荷で壊れる', this.toolOpts.boltBreakable, (v) => {
        this.toolOpts.boltBreakable = v;
      });
      if (this.toolOpts.boltBreakable) {
        addRange('壊れる強さ', 0.2, 10.0, 0.2, this.toolOpts.boltBreakStrength, (v) => v.toFixed(1), (v) => {
          this.toolOpts.boltBreakStrength = v;
        });
      }
    } else if (t === 'spring') {
      addRange('強さ', 0.005, 0.25, 0.005, this.toolOpts.springStiffness, (v) => v.toFixed(3), (v) => {
        this.toolOpts.springStiffness = v;
      });
      addRange('減衰', 0.0, 0.3, 0.01, this.toolOpts.springDamping, (v) => v.toFixed(2), (v) => {
        this.toolOpts.springDamping = v;
      });
      addToggle('張力で千切れる', this.toolOpts.springBreakable, (v) => {
        this.toolOpts.springBreakable = v;
      });
    } else if (t === 'rope') {
      addChips(
        'タイプ',
        [
          { val: 'chain', label: '物理ロープ' },
          { val: 'wire', label: '直線ワイヤー' },
        ],
        this.toolOpts.ropeStyle,
        (v) => (this.toolOpts.ropeStyle = v)
      );
      addToggle('張力で千切れる', this.toolOpts.ropeBreakable, (v) => {
        this.toolOpts.ropeBreakable = v;
      });
      if (this.toolOpts.ropeBreakable) {
        addChips(
          '強度',
          [
            { val: 'weak', label: '弱' },
            { val: 'normal', label: '標準' },
            { val: 'strong', label: '頑丈' },
          ],
          this.toolOpts.ropeStrength,
          (v) => (this.toolOpts.ropeStrength = v)
        );
      }
    } else if (t === 'belt') {
      addChips(
        'タイプ',
        [
          { val: true, label: '歯付き' },
          { val: false, label: '歯なし（フラット）' },
        ],
        this.toolOpts.beltToothed,
        (v) => (this.toolOpts.beltToothed = v)
      );
      addToggle('張力で千切れる', this.toolOpts.beltBreakable, (v) => {
        this.toolOpts.beltBreakable = v;
      });
      if (this.toolOpts.beltBreakable) {
        addChips(
          '強度',
          [
            { val: 'weak', label: '弱' },
            { val: 'normal', label: '標準' },
            { val: 'strong', label: '頑丈' },
          ],
          this.toolOpts.beltStrength,
          (v) => (this.toolOpts.beltStrength = v)
        );
      }
    } else if (t === 'gear') {
      addChips(
        '中心固定',
        [
          { val: 'pin', label: '軸ピン (回転)' },
          { val: 'generator', label: '発電機付' },
          { val: 'bolt', label: 'ボルト (固定)' },
          { val: 'none', label: '固定なし' },
        ],
        this.toolOpts.gearMountType,
        (v) => (this.toolOpts.gearMountType = v)
      );
      addRange('クリック歯数', 6, 60, 1, this.toolOpts.gearTeeth, (v) => `${v}枚`, (v) => {
        this.toolOpts.gearTeeth = v;
      });
      if (this.toolOpts.gearMountType === 'pin') {
        addRange('回転速度', -60, 60, 0.5, this.toolOpts.gearSpeed, (v) => `${v.toFixed(1)}`, (v) => {
          this.toolOpts.gearSpeed = v;
        });
        addRange('トルク', 0.1, 5.0, 0.1, this.toolOpts.gearTorque, (v) => `${v.toFixed(1)}x`, (v) => {
          this.toolOpts.gearTorque = v;
        });
        addChips(
          '',
          [
            { val: -3.2, label: '逆転' },
            { val: 0, label: 'フリー軸' },
            { val: 3.2, label: '正転' },
            { val: 24, label: '高速' },
          ],
          this.toolOpts.gearSpeed,
          (v) => (this.toolOpts.gearSpeed = v)
        );
        addToggle('ブレーキ個別強度', this.toolOpts.gearSeparateBrake, (v) => {
          this.toolOpts.gearSeparateBrake = v;
        });
        if (this.toolOpts.gearSeparateBrake) {
          addRange('ブレーキ力', 0.1, 5.0, 0.1, this.toolOpts.gearBrakeTorque, (v) => `${v.toFixed(1)}x`, (v) => {
            this.toolOpts.gearBrakeTorque = v;
          });
        }
      } else if (this.toolOpts.gearMountType === 'generator') {
        addRange('発電抵抗', 0.0, 3.0, 0.1, this.toolOpts.genLoadResist, (v) => `${v.toFixed(1)}x`, (v) => {
          this.toolOpts.genLoadResist = v;
        });
      }
    } else if (t === 'conveyor') {
      addRange('搬送速度', -12, 12, 0.5, this.toolOpts.conveyorSpeed, (v) => `${v.toFixed(1)}`, (v) => {
        this.toolOpts.conveyorSpeed = v;
      });
      addChips(
        '',
        [
          { val: -5.0, label: '逆送' },
          { val: 5.0, label: '標準' },
          { val: 9.0, label: '高速' },
        ],
        this.toolOpts.conveyorSpeed,
        (v) => (this.toolOpts.conveyorSpeed = v)
      );
    } else if (t === 'bouncer') {
      addRange('反発パワー', 8, 32, 1, this.toolOpts.bouncerStrength, (v) => `${v}`, (v) => {
        this.toolOpts.bouncerStrength = v;
      });
    } else if (t === 'void') {
      addChips(
        '消去対象',
        [
          { val: 'all', label: 'すべて' },
          { val: 'water', label: '液体のみ（排水口）' },
          { val: 'bodies', label: '物体のみ' },
        ],
        this.toolOpts.voidFilterMode,
        (v) => (this.toolOpts.voidFilterMode = v)
      );
    } else if (t === 'spawner') {
      addChips(
        '射出対象',
        [
          { val: 'water', label: '水' },
          { val: 'oil', label: '油' },
          { val: 'magma', label: 'マグマ' },
          { val: 'acid', label: '酸' },
          { val: 'ball', label: 'ボール' },
          { val: 'wood', label: '木箱' },
          { val: 'ice', label: '氷' },
          { val: 'tnt', label: 'TNT' },
          { val: 'glass', label: 'ガラス' },
          { val: 'metalBall', label: '鉄球' },
          { val: 'ragdoll', label: '人形' },
        ],
        this.toolOpts.spawnerType,
        (v) => (this.toolOpts.spawnerType = v)
      );
      // Launch speed slider is shared across ALL spawner types (fluids AND rigid bodies!)
      addRange('勢い', 0, 950, 25, this.toolOpts.spawnerLaunchSpeed, (v) => `${v}`, (v) => {
        this.toolOpts.spawnerLaunchSpeed = v;
      });
      if (['water', 'oil', 'magma', 'acid'].includes(this.toolOpts.spawnerType)) {
        addRange('量', 1, 12, 1, this.toolOpts.spawnerWaterAmount, (v) => `${v}粒`, (v) => {
          this.toolOpts.spawnerWaterAmount = v;
        });
        addRange('間隔', 0.04, 0.6, 0.02, this.toolOpts.spawnerWaterInterval, (v) => `${v.toFixed(2)}s`, (v) => {
          this.toolOpts.spawnerWaterInterval = v;
        });
      } else {
        addRange('間隔', 0.2, 4.0, 0.1, this.toolOpts.spawnerInterval, (v) => `${v.toFixed(1)}s`, (v) => {
          this.toolOpts.spawnerInterval = v;
        });
      }
      addKey('発射キー', this.toolOpts.spawnerKey, (v) => {
        this.toolOpts.spawnerKey = v;
        this._renderSubOptions();
      });
    } else if (t === 'thruster') {
      addRange('推力', 150, 8000, 50, this.toolOpts.thrusterThrust, (v) => `${Math.round(v)}`, (v) => {
        this.toolOpts.thrusterThrust = v;
      });
      addRange('サイズ', 0.5, 3.0, 0.1, this.toolOpts.thrusterScale, (v) => `${v.toFixed(1)}x`, (v) => {
        this.toolOpts.thrusterScale = v;
      });
      addToggle('作動時発熱', this.toolOpts.thrusterSelfHeat, (v) => {
        this.toolOpts.thrusterSelfHeat = v;
      });
      addKey('噴射キー', this.toolOpts.thrusterKey, (v) => {
        this.toolOpts.thrusterKey = v;
        if (v) this.toolOpts.thrusterAlwaysOn = false;
        this._renderSubOptions();
      });
      if (!this.toolOpts.thrusterKey) {
        addToggle('常時噴射', this.toolOpts.thrusterAlwaysOn, (v) => {
          this.toolOpts.thrusterAlwaysOn = v;
        });
      }
    } else if (t === 'car') {
      addChips(
        '操縦',
        [
          { val: 'auto', label: '自動走行' },
          { val: 'arrows', label: '矢印キー (←→↓)' },
          { val: 'none', label: '走行しない' },
        ],
        this.toolOpts.carDriveMode,
        (v) => (this.toolOpts.carDriveMode = v)
      );
      addRange('サイズ', 0.8, 2.5, 0.1, this.toolOpts.carScale, (v) => `${v.toFixed(1)}x`, (v) => {
        this.toolOpts.carScale = v;
      });
      if (this.toolOpts.carDriveMode === 'auto') {
        addChips(
          '向き',
          [
            { val: 1, label: '右へ走行' },
            { val: -1, label: '左へ走行' },
          ],
          this.toolOpts.carDir,
          (v) => (this.toolOpts.carDir = v)
        );
      }
      if (this.toolOpts.carDriveMode !== 'none') {
        addRange('速度', 4, 60, 1, this.toolOpts.carSpeed, (v) => `${v}`, (v) => {
          this.toolOpts.carSpeed = v;
        });
      }
    } else if (t === 'blackhole') {
      addChips(
        'モード',
        [
          { val: 'attract', label: '吸引' },
          { val: 'repel', label: '反発' },
        ],
        this.toolOpts.blackholeMode,
        (v) => (this.toolOpts.blackholeMode = v)
      );
      addRange('強度', 100, 1500, 50, this.toolOpts.blackholeStrength, (v) => `${v}`, (v) => {
        this.toolOpts.blackholeStrength = v;
      });
    } else if (t === 'battery') {
      addChips(
        'タイプ',
        [
          { val: 'battery', label: '定電圧電源' },
          { val: 'storage', label: '蓄電池 (充放電)' },
          { val: 'generator', label: '発電機 (回転)' },
        ],
        this.toolOpts.batteryMode,
        (v) => (this.toolOpts.batteryMode = v)
      );
      if (this.toolOpts.batteryMode === 'battery' || this.toolOpts.batteryMode === 'storage') {
        addRange('電圧', 6, 72, 6, this.toolOpts.batteryVoltage, (v) => `${Math.round(v)}V`, (v) => {
          this.toolOpts.batteryVoltage = v;
        });
        addChips(
          '',
          [
            { val: 12, label: '12V' },
            { val: 24, label: '24V' },
            { val: 48, label: '48V' },
            { val: 72, label: '72V' },
          ],
          this.toolOpts.batteryVoltage,
          (v) => (this.toolOpts.batteryVoltage = v)
        );
      }
      if (this.toolOpts.batteryMode === 'storage') {
        addChips(
          '初期残量',
          [
            { val: 0, label: '空 0%' },
            { val: 0.5, label: '50%' },
            { val: 1.0, label: '満 100%' },
          ],
          this.toolOpts.storageChargeRatio,
          (v) => (this.toolOpts.storageChargeRatio = v)
        );
        addRange('容量', 40, 300, 20, this.toolOpts.storageCapacity, (v) => `${Math.round(v)}`, (v) => {
          this.toolOpts.storageCapacity = v;
        });
      }
      if (this.toolOpts.batteryMode === 'battery' || this.toolOpts.batteryMode === 'storage') {
        addKey('出力キー', this.toolOpts.batteryKey, (v) => {
          this.toolOpts.batteryKey = v;
          this._renderSubOptions();
        });
      } else if (this.toolOpts.batteryMode === 'generator') {
        addRange('発電抵抗', 0.0, 3.0, 0.1, this.toolOpts.genLoadResist, (v) => `${v.toFixed(1)}x`, (v) => {
          this.toolOpts.genLoadResist = v;
        });
      }
    } else if (t === 'switch') {
      addChips(
        '方式',
        [
          { val: 'pressure', label: '感圧プレート' },
          { val: 'toggle', label: 'トグル (衝撃/キー)' },
          { val: 'key', label: 'キー専用' },
        ],
        this.toolOpts.switchMode,
        (v) => (this.toolOpts.switchMode = v)
      );
      if (this.toolOpts.switchMode === 'key') {
        addChips(
          '動作',
          [
            { val: 'toggle', label: 'トグル (押して切替)' },
            { val: 'push', label: 'プッシュ (押してる間)' },
          ],
          this.toolOpts.switchKeyAction,
          (v) => (this.toolOpts.switchKeyAction = v)
        );
        if (this.toolOpts.switchKeyAction === 'push') {
          addChips(
            '極性',
            [
              { val: 'make', label: '押下中 通電 (NO)' },
              { val: 'break', label: '押下中 絶縁 (NC)' },
            ],
            this.toolOpts.switchPushPolarity,
            (v) => (this.toolOpts.switchPushPolarity = v)
          );
        }
      }
      if (this.toolOpts.switchMode === 'toggle' || this.toolOpts.switchMode === 'key') {
        addKey(this.toolOpts.switchMode === 'key' && this.toolOpts.switchKeyAction === 'push' ? '押下キー' : '切替キー', this.toolOpts.switchKey, (v) => {
          this.toolOpts.switchKey = v;
          this._renderSubOptions();
        });
      }
    } else if (t === 'relay') {
      addChips(
        'モード',
        [
          { val: 'delayOn', label: 'オン遅延' },
          { val: 'clock', label: 'クロック (周期)' },
        ],
        this.toolOpts.relayMode,
        (v) => (this.toolOpts.relayMode = v)
      );
      addRange('遅延時間', 0.1, 5.0, 0.1, this.toolOpts.relayDelay, (v) => `${v.toFixed(1)}s`, (v) => {
        this.toolOpts.relayDelay = v;
      });
    } else if (t === 'electromagnet') {
      addChips(
        '極性',
        [
          { val: 'attract', label: '吸引' },
          { val: 'repel', label: '反発' },
        ],
        this.toolOpts.magnetMode,
        (v) => (this.toolOpts.magnetMode = v)
      );
      addRange('磁力', 0.4, 3.0, 0.1, this.toolOpts.magnetPower, (v) => `${v.toFixed(1)}x`, (v) => {
        this.toolOpts.magnetPower = v;
      });
    } else if (t === 'piston') {
      addRange('伸縮幅', 40, 220, 10, this.toolOpts.pistonStroke, (v) => `${Math.round(v)}px`, (v) => {
        this.toolOpts.pistonStroke = v;
      });
      addRange('速度', 80, 460, 20, this.toolOpts.pistonSpeed, (v) => `${Math.round(v)}`, (v) => {
        this.toolOpts.pistonSpeed = v;
      });
    } else if (t === 'lamp') {
      addChips(
        'モード',
        [
          { val: 'led', label: 'LED ランプ' },
          { val: 'heater', label: '電熱コイル (発熱)' },
        ],
        this.toolOpts.lampMode,
        (v) => (this.toolOpts.lampMode = v)
      );
      if (this.toolOpts.lampMode === 'led') {
        addChips(
          '色',
          [
            { val: '#38bdf8', label: 'シアン' },
            { val: '#fbbf24', label: 'アンバー' },
            { val: '#22c55e', label: 'グリーン' },
            { val: '#f43f5e', label: 'レッド' },
          ],
          this.toolOpts.lampColor,
          (v) => (this.toolOpts.lampColor = v)
        );
      }
    } else if (t === 'meter') {
      addChips(
        '測定項目',
        [
          { val: 'voltage', label: '電圧 (V)' },
          { val: 'altitude', label: '高度 (px)' },
          { val: 'angle', label: '角度 (°)' },
          { val: 'speed', label: '速度' },
          { val: 'rpm', label: '回転 (r/s)' },
          { val: 'temp', label: '温度 (°C)' },
        ],
        this.toolOpts.meterMode,
        (v) => (this.toolOpts.meterMode = v)
      );
    } else if (t === 'fan') {
      addChips(
        '方式',
        [
          { val: 'blow', label: '送風 (吹き飛ばし)' },
          { val: 'suck', label: '吸引 (掃除機)' },
        ],
        this.toolOpts.fanMode,
        (v) => (this.toolOpts.fanMode = v)
      );
      addRange('風力', 150, 4000, 50, this.toolOpts.fanPower, (v) => `${Math.round(v)}`, (v) => {
        this.toolOpts.fanPower = v;
      });
      addRange('到達距離', 160, 620, 20, this.toolOpts.fanRange, (v) => `${Math.round(v)}px`, (v) => {
        this.toolOpts.fanRange = v;
      });
      addRange('ダクト幅', 48, 180, 8, this.toolOpts.fanWidth, (v) => `${Math.round(v)}px`, (v) => {
        this.toolOpts.fanWidth = v;
      });
      addToggle('裏側貫通・吸引', this.toolOpts.fanOpenBack, (v) => {
        this.toolOpts.fanOpenBack = v;
      });
      addKey('作動キー', this.toolOpts.fanKey, (v) => {
        this.toolOpts.fanKey = v;
        this._renderSubOptions();
      });
    }

    box.classList.toggle('hidden', !hasControls);
  }

  selectBody(body) {
    this._cancelKeyRecording();
    if (body?.sb?.isBoundary) body = null;
    this.selectedConstraint = null;
    this.selectedWire = null;
    this.selectedFluids.clear();
    this.selectedBodies.clear();
    if (body && !body.sb?._removed) {
      this.selectedBodies.add(body);
      this.selectedBody = body;
    } else {
      this.selectedBody = null;
    }
    this._renderInspector();
  }

  selectBodies(bodies) {
    this._cancelKeyRecording();
    this.selectedConstraint = null;
    this.selectedWire = null;
    this.selectedFluids.clear();
    this.selectedBodies.clear();
    for (const b of bodies) {
      if (b?.sb && !b.sb.isBoundary && !b.sb._removed) {
        this.selectedBodies.add(b);
      }
    }
    this.selectedBody = this.selectedBodies.size === 1 ? [...this.selectedBodies][0] : null;
    this._renderInspector();
  }

  selectFluids(particles) {
    this._cancelKeyRecording();
    this.selectedConstraint = null;
    this.selectedWire = null;
    this.selectedBodies.clear();
    this.selectedBody = null;
    this.selectedFluids.clear();
    if (particles) {
      for (const p of particles) {
        if (p) this.selectedFluids.add(p);
      }
    }
    this._renderInspector();
  }

  selectConstraint(constraint) {
    this._cancelKeyRecording();
    this.selectedBodies.clear();
    this.selectedBody = null;
    this.selectedWire = null;
    this.selectedFluids.clear();
    this.selectedConstraint = constraint && !constraint._sbRemoved ? constraint : null;
    this._renderInspector();
  }

  selectWire(wire) {
    this._cancelKeyRecording();
    this.selectedBodies.clear();
    this.selectedBody = null;
    this.selectedConstraint = null;
    this.selectedFluids.clear();
    this.selectedWire = wire && !wire._removed ? wire : null;
    this._renderInspector();
  }

  _getGroupMembers(groupId) {
    if (!groupId) return [];
    const members = [];
    for (const b of Composite.allBodies(this.engine.world)) {
      if (b.sb && !b.sb._removed && b.sb.groupId === groupId) {
        members.push(b);
      }
    }
    return members;
  }

  groupSelectedBodies() {
    if (this.selectedBodies.size < 2) return;
    this.pushUndoCheckpoint();
    const gid = genGroupId();
    for (const b of this.selectedBodies) {
      b.sb.groupId = gid;
      b.sb.groupName = 'カスタムグループ';
    }
    this.showToast(`${this.selectedBodies.size}個の物体をグループ化しました`);
    this._renderInspector();
  }

  ungroupSelectedBodies() {
    if (this.selectedBodies.size === 0) return;
    this.pushUndoCheckpoint();
    for (const b of this.selectedBodies) {
      b.sb.groupId = null;
      b.sb.groupName = null;
    }
    this.showToast('グループ化を解除しました');
    this._renderInspector();
  }

  _pruneSelectedBodies() {
    if (this.selectedWire && this.selectedWire._removed) {
      this.selectedWire = null;
      this._renderInspector();
      return;
    }
    if (this.selectedConstraint && this.selectedConstraint._sbRemoved) {
      this.selectedConstraint = null;
      this._renderInspector();
      return;
    }
    let changed = false;
    for (const b of this.selectedBodies) {
      if (!b?.sb || b.sb._removed) {
        this.selectedBodies.delete(b);
        changed = true;
      }
    }
    if (this.selectedFluids.size > 0) {
      const alive = new Set(this.water.particles);
      for (const p of this.selectedFluids) {
        if (!alive.has(p)) {
          this.selectedFluids.delete(p);
          changed = true;
        }
      }
    }
    if (changed) {
      this.selectedBody = this.selectedBodies.size === 1 ? [...this.selectedBodies][0] : null;
      this._renderInspector();
    }
  }

  _renderConstraintInspector(c) {
    const panel = document.getElementById('inspector');
    const sb = c.sb || {};
    const kind = sb.kind;
    panel.classList.remove('hidden');

    const titleMap = {
      spring: 'バネ',
      rope: '直線ワイヤー',
      pin: '軸ピン',
      motorPin: 'モーター軸ピン',
      bolt: '固定ボルト',
    };
    document.getElementById('insp-title').textContent = titleMap[kind] || '接続制約';
    document.getElementById('insp-subtitle').textContent = 'Delete で削除 · 設定を編集可';

    const container = document.getElementById('insp-body');
    container.innerHTML = '';

    const addToggleRow = (label, value, onToggle) => {
      const row = document.createElement('div');
      row.className = 'insp-row-inline';
      row.innerHTML = `<span class="insp-label">${label}</span>`;
      const btn = document.createElement('button');
      btn.type = 'button';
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
      head.innerHTML = `<span>${label}</span>`;
      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'insp-range';
      input.min = min;
      input.max = max;
      input.step = step;
      input.value = value;
      const { wrap } = this._bindRangeWithNumberInput(input, min, max, step, value, fmt, onChange);
      head.appendChild(wrap);
      row.appendChild(head);
      row.appendChild(input);
      container.appendChild(row);
    };

    if (kind === 'spring') {
      addRangeRow('強さ (バネ定数)', 0.005, 0.25, 0.005, c.stiffness, (v) => v.toFixed(3), (v) => {
        c.stiffness = v;
      });
      addRangeRow('減衰 (ダンピング)', 0.0, 0.3, 0.01, c.damping || 0, (v) => v.toFixed(2), (v) => {
        c.damping = v;
      });
      addRangeRow('自然長', 10, 500, 2, c.length, (v) => `${Math.round(v)}px`, (v) => {
        c.length = v;
      });
      const fitRow = document.createElement('div');
      fitRow.className = 'insp-row-inline';
      fitRow.innerHTML = '<span class="insp-label">現在の長さに揃える</span>';
      const fitBtn = document.createElement('button');
      fitBtn.type = 'button';
      fitBtn.className = 'insp-toggle';
      fitBtn.textContent = '現在距離';
      fitBtn.addEventListener('click', () => {
        const pA = this.renderer.constraintPointWorld(c, 'A');
        const pB = this.renderer.constraintPointWorld(c, 'B');
        if (pA && pB) {
          c.length = Math.max(10, Math.round(Math.hypot(pB.x - pA.x, pB.y - pA.y)));
          this._renderInspector();
        }
      });
      fitRow.appendChild(fitBtn);
      container.appendChild(fitRow);

      addToggleRow('張力で千切れる', Boolean(sb.breakable), (next) => {
        sb.breakable = next;
      });
      if (sb.breakable) {
        addRangeRow('破断伸び強度', 20, 400, 10, sb.breakStretch ?? 180, (v) => `${Math.round(v)}px`, (v) => {
          sb.breakStretch = v;
        });
      }
      return;
    }

    if (kind === 'rope') {
      addRangeRow('長さ', 10, 600, 2, c.length, (v) => `${Math.round(v)}px`, (v) => {
        c.length = v;
      });
      addToggleRow('張力で千切れる', Boolean(sb.breakable), (next) => {
        sb.breakable = next;
      });
      if (sb.breakable) {
        addRangeRow('破断強度', 6, 60, 2, sb.breakStretch ?? 18, (v) => `${Math.round(v)}`, (v) => {
          sb.breakStretch = v;
        });
      }
      return;
    }

    if (kind === 'pin' || kind === 'motorPin') {
      const targetBody =
        (c.bodyB && !c.bodyB.isStatic && c.bodyB) || (c.bodyA && !c.bodyA.isStatic && c.bodyA) || null;
      const hostBody = targetBody === c.bodyB ? c.bodyA : c.bodyB;
      if (targetBody?.sb) {
        // Axle motor speed with one-click 0-reset button!
        {
          const row = document.createElement('div');
          row.className = 'insp-row';
          const head = document.createElement('div');
          head.className = 'insp-label';
          head.innerHTML = '<span>軸モーター速度</span>';
          const input = document.createElement('input');
          input.type = 'range';
          input.className = 'insp-range';
          input.min = -60;
          input.max = 60;
          input.step = 0.5;
          input.value = targetBody.sb.motorRadPerSec || 0;
          const { wrap, numInput } = this._bindRangeWithNumberInput(
            input,
            -60,
            60,
            0.5,
            targetBody.sb.motorRadPerSec || 0,
            (v) => `${v.toFixed(1)} rad/s`,
            (v) => {
              targetBody.sb.motorRadPerSec = v;
            }
          );
          const zBtn = document.createElement('button');
          zBtn.type = 'button';
          zBtn.className = 'insp-zero-btn';
          zBtn.dataset.motorZeroBtn = '1';
          zBtn.textContent = '0';
          zBtn.title = 'モーター速度を一発で 0 に戻す';
          zBtn.addEventListener('click', () => {
            this.sound.unlock();
            this.sound.playClick();
            targetBody.sb.motorRadPerSec = 0;
            input.value = '0';
            numInput.value = '0.0';
          });
          wrap.appendChild(zBtn);
          head.appendChild(wrap);
          row.appendChild(head);
          row.appendChild(input);
          container.appendChild(row);
        }
        addRangeRow(
          'モータートルク',
          0.1,
          5.0,
          0.1,
          targetBody.sb.motorTorque ?? 1.0,
          (v) => `${v.toFixed(1)}x`,
          (v) => {
            targetBody.sb.motorTorque = v;
          }
        );
        addToggleRow('ブレーキ強度を個別設定', Boolean(targetBody.sb.separateBrakeTorque), (next) => {
          targetBody.sb.separateBrakeTorque = next;
          if (next && targetBody.sb.brakeTorque === undefined) {
            targetBody.sb.brakeTorque = targetBody.sb.motorTorque ?? 1.0;
          }
        });
        if (targetBody.sb.separateBrakeTorque) {
          addRangeRow(
            'ブレーキ強度',
            0.1,
            5.0,
            0.1,
            targetBody.sb.brakeTorque ?? 1.0,
            (v) => `${v.toFixed(1)}x`,
            (v) => {
              targetBody.sb.brakeTorque = v;
            }
          );
        }
        addToggleRow('通電時のみ作動 (電気モーター)', Boolean(targetBody.sb.electricControlled), (next) => {
          targetBody.sb.electricControlled = next;
          if (next && Math.abs(targetBody.sb.motorRadPerSec || 0) < 0.05) {
            targetBody.sb.motorRadPerSec = 4.5;
          }
        });
        const pvRow = document.createElement('div');
        pvRow.className = 'insp-row-inline';
        const pvVal = document.createElement('span');
        pvVal.className = 'insp-num';
        pvVal.dataset.pinVoltReadout = '1';
        const axleV = Math.max(
          targetBody.sb.axleVoltage || 0,
          targetBody.sb.voltage || 0,
          hostBody?.sb?.voltage || 0
        );
        const pinTag = (targetBody.sb.axleVoltage || 0) >= 3 ? ' · 軸ピン給電' : axleV >= 3 ? ' · 通電中' : '';
        pvVal.textContent = `${axleV.toFixed(1)}V${pinTag}`;
        pvRow.innerHTML = '<span class="insp-label">軸印加電圧</span>';
        pvRow.appendChild(pvVal);
        container.appendChild(pvRow);

        addToggleRow('軸ブレーキ', Boolean(targetBody.sb.motorBrake), (next) => {
          targetBody.sb.motorBrake = next;
        });
        const addPinKey = (label, prop) => {
          const row = document.createElement('div');
          row.className = 'insp-row-inline';
          row.innerHTML = `<span class="insp-label">${label}</span>`;
          row.appendChild(
            this._createKeybindControl(
              targetBody.sb[prop] || '',
              (code) => {
                targetBody.sb[prop] = code;
                this._renderInspector();
                this._renderControlsHUD();
              },
              true
            )
          );
          container.appendChild(row);
        };
        addPinKey('正転キー', 'keyForward');
        addPinKey('逆転キー', 'keyReverse');
        addPinKey('ブレーキキー', 'keyBrake');
      }
      addToggleRow('負荷で壊れる', Boolean(sb.breakable), (next) => {
        sb.breakable = next;
      });
      if (sb.breakable) {
        addRangeRow('壊れる強さ', 0.2, 10.0, 0.2, sb.breakStretch ?? 1.6, (v) => v.toFixed(1), (v) => {
          sb.breakStretch = v;
        });
      }
      return;
    }

    if (kind === 'bolt') {
      addToggleRow('負荷で壊れる', Boolean(sb.breakable), (next) => {
        sb.breakable = next;
        if (sb.companion?.sb) sb.companion.sb.breakable = next;
      });
      if (sb.breakable) {
        addRangeRow('壊れる強さ', 0.2, 10.0, 0.2, sb.breakStretch ?? 1.6, (v) => v.toFixed(1), (v) => {
          sb.breakStretch = v;
          if (sb.companion?.sb) sb.companion.sb.breakStretch = v;
        });
      }
    }
  }

  _renderWireInspector(w) {
    const panel = document.getElementById('inspector');
    panel.classList.remove('hidden');
    document.getElementById('insp-title').textContent = '導線 (ワイヤー)';
    document.getElementById('insp-subtitle').textContent = 'Delete で切断 · 右クリックでも切断可';
    const container = document.getElementById('insp-body');
    container.innerHTML = '';

    const fmtPort = (p) =>
      p === 'pin' ? ' [軸ピン]' : p && p !== 'any' ? ` [${p.toUpperCase()}]` : '';
    const aLbl = `${w.bodyA?.sb?.label || '物体'} (#${w.bodyA?.sb?.id ?? '?'})${fmtPort(w.portA)}`;
    const bLbl = `${w.bodyB?.sb?.label || '物体'} (#${w.bodyB?.sb?.id ?? '?'})${fmtPort(w.portB)}`;

    const rows = [
      ['接続元', aLbl],
      ['接続先', bLbl],
      ['通電状態', w.active ? `通電中 (${w.voltage.toFixed(1)}V)` : '0.0V (未通電)'],
    ];
    for (const [lbl, val] of rows) {
      const r = document.createElement('div');
      r.className = 'insp-row-inline';
      r.innerHTML = `<span class="insp-label">${lbl}</span><span class="insp-num">${val}</span>`;
      container.appendChild(r);
    }
  }

  _renderInspector() {
    const panel = document.getElementById('inspector');
    if (this.selectedWire) {
      if (this.selectedWire._removed) {
        this.selectedWire = null;
        panel.classList.add('hidden');
        return;
      }
      this._renderWireInspector(this.selectedWire);
      return;
    }
    if (this.selectedConstraint) {
      if (this.selectedConstraint._sbRemoved) {
        this.selectedConstraint = null;
        panel.classList.add('hidden');
        return;
      }
      this._renderConstraintInspector(this.selectedConstraint);
      return;
    }

    for (const b of this.selectedBodies) {
      if (!b?.sb || b.sb._removed) this.selectedBodies.delete(b);
    }

    if (this.selectedBodies.size === 0) {
      this.selectedBody = null;
      if (this.selectedFluids.size > 0) {
        this._renderFluidInspector();
        return;
      }
      panel.classList.add('hidden');
      return;
    }

    // Single Electric Piston pair (base + head) opens the dedicated Piston inspector directly!
    let pistonPairBase = null;
    if (this.selectedBodies.size === 2) {
      const pair = [...this.selectedBodies];
      const base = pair.find((b) => b.sb?.kind === 'piston');
      const head = pair.find((b) => b.sb?.kind === 'pistonHead');
      if (base && head && head.sb.pistonBaseId === base.sb.id) {
        pistonPairBase = base;
      }
    }

    if (this.selectedBodies.size > 1 && !pistonPairBase) {
      this.selectedBody = null;
      const list = [...this.selectedBodies];
      const firstGid = list[0]?.sb?.groupId;
      const isSingleGroup = Boolean(firstGid) && list.every((b) => b.sb.groupId === firstGid);
      const groupTitle = isSingleGroup
        ? `グループ: ${list[0].sb.groupName || 'カスタム'} (${list.length}個)`
        : `複数選択 (${list.length}個)`;

      panel.classList.remove('hidden');
      document.getElementById('insp-title').textContent = groupTitle;
      document.getElementById('insp-subtitle').textContent = isSingleGroup
        ? 'パーツ再クリックで個別編集 · Delete 全削除'
        : '一括操作 · D 複製 / Delete 削除';

      const container = document.getElementById('insp-body');
      container.innerHTML = '';

      const addBatchButtons = (label, buttons, noUndo = false) => {
        const row = document.createElement('div');
        row.className = 'insp-row-inline';
        row.innerHTML = `<span class="insp-label">${label}</span>`;
        const grp = document.createElement('div');
        grp.style.display = 'flex';
        grp.style.gap = '4px';
        for (const [text, onClick, isActive] of buttons) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `insp-toggle${isActive ? ' on' : ''}`;
          if (noUndo) b.dataset.noUndo = '1';
          b.textContent = text;
          b.addEventListener('click', () => {
            this.sound.unlock();
            this.sound.playClick();
            onClick();
            this._renderInspector();
          });
          grp.appendChild(b);
        }
        row.appendChild(grp);
        container.appendChild(row);
      };

      // Camera Follow toggle for groups / multi-selection (tracks chassis/torso/primary body!)
      const primaryFollow = this._pickPrimaryBody(list);
      const isFollowingGroup = Boolean(this.followBody && list.includes(this.followBody));
      addBatchButtons(
        'カメラ追従 (F)',
        [
          [
            isFollowingGroup ? '追従中 (解除)' : '追従する',
            () => this.setFollowBody(isFollowingGroup ? null : primaryFollow, true),
            isFollowingGroup,
          ],
        ],
        true
      );
      if (isFollowingGroup) {
        addBatchButtons(
          '追従方式',
          [
            ['ぴったり', () => this.setFollowMode('exact', true), this.followMode === 'exact'],
            ['滑らか', () => this.setFollowMode('smooth', true), this.followMode === 'smooth'],
          ],
          true
        );
      }

      // Group / Ungroup controls (groupSelectedBodies/ungroupSelectedBodies record their own checkpoint)
      if (isSingleGroup) {
        addBatchButtons('グループ', [['グループ解除', () => this.ungroupSelectedBodies(), true]], true);
      } else {
        addBatchButtons('グループ', [['グループ化', () => this.groupSelectedBodies(), false]], true);
      }

      const addBatchRange = (label, min, max, step, initVal, fmt, onChange) => {
        const row = document.createElement('div');
        row.className = 'insp-row';
        const head = document.createElement('div');
        head.className = 'insp-label';
        head.innerHTML = `<span>${label}</span>`;
        const input = document.createElement('input');
        input.type = 'range';
        input.className = 'insp-range';
        input.min = min;
        input.max = max;
        input.step = step;
        input.value = initVal;
        const { wrap } = this._bindRangeWithNumberInput(input, min, max, step, initVal, fmt, onChange);
        head.appendChild(wrap);
        row.appendChild(head);
        row.appendChild(input);
        container.appendChild(row);
      };

      addBatchButtons('空間に固定', [
        [
          '全固定',
          () => {
            for (const b of list) {
              if (!['gear', 'blackhole'].includes(b.sb.kind)) setBodyStaticSafe(b, true);
            }
          },
        ],
        [
          '全解除',
          () => {
            for (const b of list) {
              if (!['gear', 'blackhole', 'wall', 'conveyor', 'bouncer', 'void'].includes(b.sb.kind)) {
                setBodyStaticSafe(b, false);
              }
            }
          },
        ],
      ]);

      addBatchButtons('破壊可能', [
        [
          '全ON',
          () => {
            for (const b of list) {
              if (
                ['wood', 'ice', 'metal', 'glass', 'domino', 'tnt'].includes(b.sb.kind) ||
                (b.sb.kind === 'polygon' && b.sb.polyMaterial !== 'wall')
              ) {
                b.sb.destructible = true;
                if (!Number.isFinite(b.sb.maxHp)) {
                  b.sb.maxHp = 80;
                  b.sb.hp = 80;
                }
              }
            }
          },
        ],
        [
          '全OFF',
          () => {
            for (const b of list) {
              if (
                ['wood', 'ice', 'metal', 'glass', 'domino', 'tnt'].includes(b.sb.kind) ||
                (b.sb.kind === 'polygon' && b.sb.polyMaterial !== 'wall')
              ) {
                b.sb.destructible = false;
              }
            }
          },
        ],
      ]);

      const avgRest = list.reduce((s, b) => s + (b.restitution || 0), 0) / list.length;
      const avgFric = list.reduce((s, b) => s + (b.friction || 0), 0) / list.length;
      addBatchRange('一括 反発係数', 0, 1, 0.02, avgRest, (v) => v.toFixed(2), (v) => {
        for (const b of list) b.restitution = v;
      });
      addBatchRange('一括 摩擦係数', 0, 1, 0.02, avgFric, (v) => v.toFixed(2), (v) => {
        for (const b of list) b.friction = v;
      });

      // Batch Collision Layers (A/B/C/D)
      const layerRow = document.createElement('div');
      layerRow.className = 'insp-row-inline';
      layerRow.innerHTML = '<span class="insp-label">衝突レイヤー</span>';
      const lGrp = document.createElement('div');
      lGrp.className = 'layer-group';
      const labels = ['A', 'B', 'C', 'D'];
      labels.forEach((lbl, idx) => {
        const bit = 1 << idx;
        const allOn = list.every((b) => ((b.sb.layerMask ?? 1) & bit) !== 0);
        const lb = document.createElement('button');
        lb.type = 'button';
        lb.className = `layer-btn${allOn ? ' on' : ''}`;
        lb.textContent = lbl;
        lb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          for (const b of list) {
            const cur = b.sb.layerMask ?? 1;
            const next = allOn ? cur & ~bit : cur | bit;
            setBodyLayerMask(b, next);
          }
          this._renderInspector();
        });
        lGrp.appendChild(lb);
      });
      layerRow.appendChild(lGrp);
      container.appendChild(layerRow);

      // Batch Render Z-Order (front/back layering)
      this._appendZOrderControl(container, list);

      // Material Color Palette (batch recolor across selected bodies / groups!)
      this._appendColorPaletteControl(container, list);

      // Batch Key Controls for groups containing wheels/gears or thrusters (e.g. Cars / Rockets!)
      const driveBodies = list.filter((b) => b.sb?.kind === 'wheel' || b.sb?.kind === 'gear');
      const thrusterBodies = list.filter((b) => b.sb?.kind === 'thruster');
      if (driveBodies.length > 0 || thrusterBodies.length > 0) {
        const sec = document.createElement('div');
        sec.className = 'insp-section-title';
        sec.textContent = '操縦キー（一括設定）';
        container.appendChild(sec);

        const addBatchKey = (label, targets, prop) => {
          const row = document.createElement('div');
          row.className = 'insp-row-inline';
          row.innerHTML = `<span class="insp-label">${label}</span>`;
          const cur = targets[0]?.sb?.[prop] || '';
          row.appendChild(
            this._createKeybindControl(
              cur,
              (code) => {
                for (const t of targets) {
                  t.sb[prop] = code;
                  if (prop === 'keyActivate' && code && t.sb.kind === 'thruster') {
                    t.sb.alwaysOn = false;
                  }
                }
                this._renderInspector();
                this._renderControlsHUD();
              },
              true
            )
          );
          container.appendChild(row);
        };

        if (driveBodies.length > 0) {
          const avgSpd =
            driveBodies.reduce((s, b) => s + Math.abs(b.sb.motorRadPerSec || 0), 0) / driveBodies.length;
          addBatchRange('一括 モーター速度', 0, 60, 0.5, avgSpd || 12, (v) => `${v.toFixed(1)}`, (v) => {
            for (const d of driveBodies) {
              const sign = d.sb.motorRadPerSec < 0 && !d.sb.keyForward && !d.sb.keyReverse ? -1 : 1;
              d.sb.motorRadPerSec = sign * v;
            }
          });
          const avgTrq =
            driveBodies.reduce((s, b) => s + (b.sb.motorTorque ?? 1.0), 0) / driveBodies.length;
          addBatchRange('一括 トルク', 0.1, 5.0, 0.1, avgTrq, (v) => `${v.toFixed(1)}x`, (v) => {
            for (const d of driveBodies) {
              d.sb.motorTorque = v;
            }
          });
          addBatchKey('前進 / 正転', driveBodies, 'keyForward');
          addBatchKey('後退 / 逆転', driveBodies, 'keyReverse');
          addBatchKey('ブレーキ', driveBodies, 'keyBrake');
        }
        if (thrusterBodies.length > 0) {
          addBatchKey('スラスター噴射', thrusterBodies, 'keyActivate');
        }
      }
      return;
    }

    const body = pistonPairBase || [...this.selectedBodies][0];
    this.selectedBody = body;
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
      head.innerHTML = `<span>${label}</span>`;
      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'insp-range';
      input.min = min;
      input.max = max;
      input.step = step;
      input.value = value;
      const { wrap } = this._bindRangeWithNumberInput(input, min, max, step, value, fmt, onChange);
      head.appendChild(wrap);
      row.appendChild(head);
      row.appendChild(input);
      container.appendChild(row);
    };

    const addSection = (title) => {
      const sec = document.createElement('div');
      sec.className = 'insp-section-title';
      sec.textContent = title;
      container.appendChild(sec);
    };

    const addKeyRow = (label, currentCode, onChange) => {
      const row = document.createElement('div');
      row.className = 'insp-row-inline';
      row.innerHTML = `<span class="insp-label">${label}</span>`;
      row.appendChild(
        this._createKeybindControl(
          currentCode || '',
          (code) => {
            onChange(code);
            this._renderInspector();
            this._renderControlsHUD();
          },
          true
        )
      );
      container.appendChild(row);
    };

    if (sb.groupId) {
      const members = this._getGroupMembers(sb.groupId);
      if (members.length > 1) {
        const gRow = document.createElement('div');
        gRow.className = 'insp-row-inline';
        gRow.innerHTML = `<span class="insp-label">所属グループ</span>`;
        const gBtn = document.createElement('button');
        gBtn.type = 'button';
        gBtn.className = 'insp-toggle on';
        gBtn.dataset.noUndo = '1';
        gBtn.textContent = `全体を選択 (${members.length})`;
        gBtn.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          this.selectBodies(members);
        });
        gRow.appendChild(gBtn);
        container.appendChild(gRow);
      }
    }

    // Camera Follow toggle (tracks selected body with exact or smooth viewport camera!)
    {
      const fRow = document.createElement('div');
      fRow.className = 'insp-row-inline';
      fRow.innerHTML = '<span class="insp-label">カメラ追従 (F)</span>';
      const isFollowing = this.followBody === body;
      const fBtn = document.createElement('button');
      fBtn.type = 'button';
      fBtn.className = `insp-toggle${isFollowing ? ' on' : ''}`;
      fBtn.dataset.noUndo = '1';
      fBtn.dataset.followToggle = '1';
      fBtn.textContent = isFollowing ? '追従中' : 'OFF';
      fBtn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        this.setFollowBody(isFollowing ? null : body, true);
      });
      fRow.appendChild(fBtn);
      container.appendChild(fRow);

      if (isFollowing) {
        const mRow = document.createElement('div');
        mRow.className = 'insp-row-inline';
        mRow.innerHTML = '<span class="insp-label">追従方式</span>';
        const mGrp = document.createElement('div');
        mGrp.style.display = 'flex';
        mGrp.style.gap = '4px';
        for (const [mKey, mLbl] of [
          ['exact', 'ぴったり'],
          ['smooth', '滑らか'],
        ]) {
          const mb = document.createElement('button');
          mb.type = 'button';
          mb.className = `insp-toggle${this.followMode === mKey ? ' on' : ''}`;
          mb.dataset.noUndo = '1';
          mb.textContent = mLbl;
          mb.addEventListener('click', () => {
            this.sound.unlock();
            this.sound.playClick();
            this.setFollowMode(mKey, true);
          });
          mGrp.appendChild(mb);
        }
        mRow.appendChild(mGrp);
        container.appendChild(mRow);
      }
    }

    // Static / Dynamic lock (skip gears & blackholes; safe mass/inertia rebuild on unfreeze!)
    if (sb.kind !== 'gear' && sb.kind !== 'blackhole') {
      addToggleRow('空間に固定 (Static)', body.isStatic, (next) => {
        setBodyStaticSafe(body, next);
      });
    }

    // Individual X / Y / Rotation spatial axis locks for dynamic objects!
    if (!body.isStatic && sb.kind !== 'blackhole' && !sb.isBoundary) {
      const lockRow = document.createElement('div');
      lockRow.className = 'insp-row';
      lockRow.innerHTML = '<div class="insp-row-head"><span class="insp-label">軸ロック (個別固定)</span></div>';
      const lBtns = document.createElement('div');
      lBtns.style.display = 'flex';
      lBtns.style.gap = '4px';
      for (const [axisKey, lbl, curVal] of [
        ['x', 'X固定', Boolean(sb.lockX)],
        ['y', 'Y固定', Boolean(sb.lockY)],
        ['angle', '回転固定', Boolean(sb.lockAngle)],
      ]) {
        const lb = document.createElement('button');
        lb.type = 'button';
        lb.style.flex = '1';
        lb.className = `insp-toggle${curVal ? ' on' : ''}`;
        lb.textContent = lbl;
        lb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          this.pushUndoCheckpoint();
          setBodyAxisLock(body, axisKey, !curVal);
          this._renderInspector();
        });
        lBtns.appendChild(lb);
      }
      lockRow.appendChild(lBtns);
      container.appendChild(lockRow);
    }

    // Destructible toggle & HP bar for destructible-capable shapes
    if (
      ['wood', 'ice', 'metal', 'glass', 'domino', 'tnt'].includes(sb.kind) ||
      (sb.kind === 'polygon' && sb.polyMaterial !== 'wall')
    ) {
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

    // Angle slider + direct numeric input (synced cleanly with on-canvas Rotate Handle & constraint offsets!)
    const normDeg = this._normalizeAngleDeg(body.angle);
    {
      const row = document.createElement('div');
      row.className = 'insp-row';
      const head = document.createElement('div');
      head.className = 'insp-label';
      head.innerHTML = '<span>角度</span>';
      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'insp-range';
      input.dataset.angleSlider = '1';
      input.min = -180;
      input.max = 180;
      input.step = 1;
      input.value = normDeg;
      const applyDeg = (v) => {
        const targetRad = (v * Math.PI) / 180;
        if (pistonPairBase && this.selectedBodies.size === 2) {
          const delta = targetRad - body.angle;
          if (Math.abs(delta) > 1e-6) {
            rotateBodiesAroundPivotSafely(
              this.engine.world,
              [...this.selectedBodies],
              { x: body.position.x, y: body.position.y },
              delta
            );
          }
        } else {
          setBodyAngleSafely(this.engine.world, body, targetRad);
        }
      };
      const { wrap, numInput } = this._bindRangeWithNumberInput(
        input,
        -180,
        180,
        1,
        normDeg,
        (v) => `${Math.round(v)}°`,
        applyDeg
      );
      numInput.dataset.angleInput = '1';
      head.appendChild(wrap);
      row.appendChild(head);
      row.appendChild(input);
      container.appendChild(row);
    }

    // Material physics sliders
    if (!body.isSensor) {
      addRangeRow('反発係数', 0, 1, 0.02, body.restitution, (v) => v.toFixed(2), (v) => {
        body.restitution = v;
      });
      addRangeRow('摩擦係数', 0, 1, 0.02, body.friction, (v) => v.toFixed(2), (v) => {
        body.friction = v;
      });
    }

    // Algodoo-style Collision Layers (A / B / C / D): objects sharing >=1 layer collide
    if (!body.isSensor) {
      const layerRow = document.createElement('div');
      layerRow.className = 'insp-row-inline';
      layerRow.innerHTML = '<span class="insp-label">衝突レイヤー</span>';
      const lGrp = document.createElement('div');
      lGrp.className = 'layer-group';
      ['A', 'B', 'C', 'D'].forEach((lbl, idx) => {
        const bit = 1 << idx;
        const isOn = ((sb.layerMask ?? 1) & bit) !== 0;
        const lb = document.createElement('button');
        lb.type = 'button';
        lb.className = `layer-btn${isOn ? ' on' : ''}`;
        lb.textContent = lbl;
        lb.title = `衝突レイヤー ${lbl}（共通レイヤーを持つ物体同士が衝突）`;
        lb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          const cur = sb.layerMask ?? 1;
          setBodyLayerMask(body, isOn ? cur & ~bit : cur | bit);
          this._renderInspector();
        });
        lGrp.appendChild(lb);
      });
      layerRow.appendChild(lGrp);
      container.appendChild(layerRow);
    }

    // Render Z-Order (front / back layering)
    this._appendZOrderControl(container, [body]);

    // Custom Color Palette & Free Color Picker (material-preserving recoloring!)
    this._appendColorPaletteControl(container, [body]);

    // Individual invisible No-Collide Links readout & clear button (when present)
    if (Array.isArray(sb.customIgnoreIds) && sb.customIgnoreIds.length > 0) {
      const ncRow = document.createElement('div');
      ncRow.className = 'insp-row-inline';
      ncRow.innerHTML = `<span class="insp-label">干渉回避リンク (${sb.customIgnoreIds.length}件)</span>`;
      const ncBtn = document.createElement('button');
      ncBtn.type = 'button';
      ncBtn.className = 'insp-toggle';
      ncBtn.textContent = '全解除';
      ncBtn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        clearCustomNoCollideForBody(this.engine.world, body);
        this.showToast('干渉回避リンクをすべて解除しました');
        this._renderInspector();
      });
      ncRow.appendChild(ncBtn);
      container.appendChild(ncRow);
    }

    // Direct Velocity X / Y (px/s) & Angular Velocity (rad/s) display & editor for dynamic bodies
    if (!body.isStatic && !body.isSensor) {
      const velWrap = document.createElement('div');
      velWrap.className = 'insp-row';
      const velHead = document.createElement('div');
      velHead.className = 'insp-row-inline';
      velHead.innerHTML = '<span class="insp-label">速度 / 回転速度</span>';
      const stopBtn = document.createElement('button');
      stopBtn.type = 'button';
      stopBtn.className = 'insp-toggle';
      stopBtn.textContent = '静止 (0)';
      stopBtn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        Body.setVelocity(body, { x: 0, y: 0 });
        Body.setAngularVelocity(body, 0);
        this._renderInspector();
      });
      velHead.appendChild(stopBtn);
      velWrap.appendChild(velHead);

      const grid = document.createElement('div');
      grid.className = 'vel-grid';

      const makeVelInput = (idKey, lblText, initVal, onCommit) => {
        const cell = document.createElement('div');
        cell.className = 'vel-field';
        const l = document.createElement('label');
        l.textContent = lblText;
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.step = idKey === 'omega' ? '0.5' : '20';
        inp.className = 'insp-num-input';
        inp.dataset.velKey = idKey;
        inp.value = initVal;
        inp.addEventListener('change', () => {
          const v = parseFloat(inp.value);
          if (Number.isFinite(v)) onCommit(v);
        });
        cell.appendChild(l);
        cell.appendChild(inp);
        grid.appendChild(cell);
      };

      const vxPx = Math.round(body.velocity.x * FIXED_HZ);
      const vyPx = Math.round(body.velocity.y * FIXED_HZ);
      const omegaRad = (body.angularVelocity * FIXED_HZ).toFixed(1);

      makeVelInput('vx', 'X (px/s)', vxPx, (v) => {
        Body.setVelocity(body, { x: v / FIXED_HZ, y: body.velocity.y });
      });
      makeVelInput('vy', 'Y (px/s)', vyPx, (v) => {
        Body.setVelocity(body, { x: body.velocity.x, y: v / FIXED_HZ });
      });
      makeVelInput('omega', '回転 (r/s)', omegaRad, (v) => {
        Body.setAngularVelocity(body, v / FIXED_HZ);
      });

      velWrap.appendChild(grid);
      container.appendChild(velWrap);
    }

    // Live Temperature Editor (slider + direct numeric input)
    if (!['blackhole', 'void', 'thermal'].includes(sb.kind)) {
      addSection('熱 / 温度');
      const tRow = document.createElement('div');
      tRow.className = 'insp-row';
      const tHead = document.createElement('div');
      tHead.className = 'insp-label';
      const fmtTempNote = () => {
        const avg = Math.round(sb.temp ?? 20);
        const hi = Math.round(sb.maxTemp ?? avg);
        const lo = Math.round(sb.minTemp ?? avg);
        const gradStr = hi - lo >= 35 ? `(${lo}..${hi})` : '';
        return `${gradStr}${sb.burning ? ' 燃焼' : ''}`.trim();
      };
      const tInput = document.createElement('input');
      tInput.type = 'range';
      tInput.className = 'insp-range';
      tInput.dataset.tempSlider = '1';
      tInput.min = -200;
      tInput.max = 1600;
      tInput.step = 10;
      tInput.value = Math.round(sb.temp ?? 20);

      const tNote = document.createElement('span');
      tNote.className = 'insp-status-note';
      tNote.dataset.tempNote = '1';
      tNote.textContent = fmtTempNote();

      const { wrap, numInput } = this._bindRangeWithNumberInput(
        tInput,
        -200,
        1600,
        10,
        Math.round(sb.temp ?? 20),
        (v) => `${Math.round(v)}°C`,
        (v) => {
          setBodyUniformTemp(body, v);
          if (v < 130 && sb.burning) sb.burning = false;
          tNote.textContent = fmtTempNote();
        }
      );
      numInput.dataset.tempInput = '1';
      wrap.appendChild(tNote);
      tHead.innerHTML = '<span>温度</span>';
      tHead.appendChild(wrap);
      tRow.appendChild(tHead);
      tRow.appendChild(tInput);
      container.appendChild(tRow);

      const qRow = document.createElement('div');
      qRow.className = 'insp-row-inline';
      qRow.innerHTML = '<span class="insp-label">プリセット</span>';
      const qBtns = document.createElement('div');
      qBtns.style.display = 'flex';
      qBtns.style.gap = '4px';
      const isMeltableMetal =
        ['metal', 'metalBall', 'gear'].includes(sb.kind) ||
        (sb.kind === 'polygon' && sb.polyMaterial === 'metal');
      const presets = sb.burning
        ? [
            ['消火', () => { sb.burning = false; setBodyUniformTemp(body, 20); }],
            ['-80℃', () => { sb.burning = false; setBodyUniformTemp(body, -80); }],
            ['1000℃', () => { setBodyUniformTemp(body, 1000); }],
          ]
        : isMeltableMetal
        ? [
            ['20℃', () => { setBodyUniformTemp(body, 20); }],
            ['1000℃', () => { setBodyUniformTemp(body, 1000); }],
            ['1500℃', () => { setBodyUniformTemp(body, 1500); }],
          ]
        : [
            ['-80℃', () => { setBodyUniformTemp(body, -80); }],
            ['20℃', () => { setBodyUniformTemp(body, 20); }],
            ['1000℃', () => { setBodyUniformTemp(body, 1000); }],
          ];
      for (const [lbl, fn] of presets) {
        const qb = document.createElement('button');
        qb.type = 'button';
        qb.className = 'insp-toggle';
        qb.textContent = lbl;
        qb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          fn();
          this._renderInspector();
        });
        qBtns.appendChild(qb);
      }
      qRow.appendChild(qBtns);
      container.appendChild(qRow);
    }

    // Gizmo-specific parameters (motor speed & brake available on any dynamic body mounted on an axle pin)
    const axleInfo = !body.isStatic ? this.sim.getAxleMountInfo(body) : null;
    const boltInfo = !body.isStatic ? this.sim.getBoltMountInfo(body) : null;
    const hasAxlePin = Boolean(axleInfo);

    if (sb.kind === 'gear') {
      const mountRow = document.createElement('div');
      mountRow.className = 'insp-row-inline';
      let mountText = '未固定（フリー）';
      if (axleInfo) {
        mountText = axleInfo.host
          ? `軸ピン (${axleInfo.host.sb?.label || '物体'} #${axleInfo.host.sb?.id ?? '?'})`
          : '軸ピン (空間)';
      } else if (boltInfo) {
        mountText = boltInfo.host
          ? `ボルト (${boltInfo.host.sb?.label || '物体'} #${boltInfo.host.sb?.id ?? '?'})`
          : 'ボルト (空間)';
      }
      mountRow.innerHTML = `<span class="insp-label">中心固定</span><span class="insp-num">${mountText}</span>`;
      container.appendChild(mountRow);
    }

    if (sb.kind === 'wheel' || hasAxlePin) {
      // Axle motor speed with one-click 0-reset button!
      {
        const row = document.createElement('div');
        row.className = 'insp-row';
        const head = document.createElement('div');
        head.className = 'insp-label';
        head.innerHTML = '<span>軸モーター速度</span>';
        const input = document.createElement('input');
        input.type = 'range';
        input.className = 'insp-range';
        input.min = -60;
        input.max = 60;
        input.step = 0.5;
        input.value = sb.motorRadPerSec || 0;
        const { wrap, numInput } = this._bindRangeWithNumberInput(
          input,
          -60,
          60,
          0.5,
          sb.motorRadPerSec || 0,
          (v) => `${v.toFixed(1)} rad/s`,
          (v) => {
            sb.motorRadPerSec = v;
          }
        );
        const zBtn = document.createElement('button');
        zBtn.type = 'button';
        zBtn.className = 'insp-zero-btn';
        zBtn.dataset.motorZeroBtn = '1';
        zBtn.textContent = '0';
        zBtn.title = 'モーター速度を一発で 0 に戻す';
        zBtn.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          sb.motorRadPerSec = 0;
          input.value = '0';
          numInput.value = '0.0';
        });
        wrap.appendChild(zBtn);
        head.appendChild(wrap);
        row.appendChild(head);
        row.appendChild(input);
        container.appendChild(row);
      }
      addRangeRow(
        'モータートルク',
        0.1,
        5.0,
        0.1,
        sb.motorTorque ?? 1.0,
        (v) => `${v.toFixed(1)}x`,
        (v) => {
          sb.motorTorque = v;
        }
      );
      addToggleRow('ブレーキ強度を個別設定', Boolean(sb.separateBrakeTorque), (next) => {
        sb.separateBrakeTorque = next;
        if (next && sb.brakeTorque === undefined) {
          sb.brakeTorque = sb.motorTorque ?? 1.0;
        }
      });
      if (sb.separateBrakeTorque) {
        addRangeRow(
          'ブレーキ強度',
          0.1,
          5.0,
          0.1,
          sb.brakeTorque ?? 1.0,
          (v) => `${v.toFixed(1)}x`,
          (v) => {
            sb.brakeTorque = v;
          }
        );
      }
      addToggleRow('軸ブレーキ', Boolean(sb.motorBrake), (next) => {
        sb.motorBrake = next;
      });
      addSection('キー操作');
      addKeyRow(sb.kind === 'wheel' ? '前進キー' : '正転キー', sb.keyForward, (code) => {
        sb.keyForward = code;
      });
      addKeyRow(sb.kind === 'wheel' ? '後退キー' : '逆転キー', sb.keyReverse, (code) => {
        sb.keyReverse = code;
      });
      addKeyRow('ブレーキキー', sb.keyBrake, (code) => {
        sb.keyBrake = code;
      });
    }

    if (sb.kind === 'thruster') {
      addRangeRow(
        '推力 (スラスト)',
        150,
        8000,
        50,
        sb.thrust ?? 900,
        (v) => `${Math.round(v)}`,
        (v) => {
          sb.thrust = v;
        }
      );
      addRangeRow(
        'サイズ',
        0.5,
        3.0,
        0.1,
        sb.thrusterScale ?? 1.0,
        (v) => `${v.toFixed(1)}x`,
        (v) => {
          resizeThrusterScale(body, v);
        }
      );
      addToggleRow('作動時に本体発熱', Boolean(sb.selfHeat), (next) => {
        sb.selfHeat = next;
      });
      addSection('キー操作');
      addKeyRow('噴射キー', sb.keyActivate, (code) => {
        sb.keyActivate = code;
        if (code) sb.alwaysOn = false;
      });
      if (!sb.keyActivate) {
        addToggleRow('常時噴射', Boolean(sb.alwaysOn), (next) => {
          sb.alwaysOn = next;
        });
      }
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
      addSection('キー操作');
      addKeyRow('順送キー', sb.keyForward, (code) => {
        sb.keyForward = code;
      });
      addKeyRow('逆送キー', sb.keyReverse, (code) => {
        sb.keyReverse = code;
      });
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
      if (!sb.keyActivate) {
        addToggleRow('レーザー照射', sb.laserActive, (next) => {
          sb.laserActive = next;
          if (this.paused) this.sim.computeLaserPreview();
        });
      }
      const cRow = document.createElement('div');
      cRow.className = 'insp-row';
      cRow.innerHTML = '<div class="insp-row-head"><span class="insp-label">レーザー光色</span></div>';
      const cBtns = document.createElement('div');
      cBtns.style.display = 'flex';
      cBtns.style.flexWrap = 'wrap';
      cBtns.style.gap = '4px';
      for (const [ck, cp] of Object.entries(LASER_COLOR_PRESETS)) {
        const cb = document.createElement('button');
        cb.type = 'button';
        cb.className = `insp-toggle${(sb.laserColor || 'red') === ck ? ' on' : ''}`;
        cb.textContent = cp.label;
        cb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          this.pushUndoCheckpoint();
          sb.laserColor = ck;
          sb.accent = cp.hex;
          if (this.paused) this.sim.computeLaserPreview();
          this._renderInspector();
        });
        cBtns.appendChild(cb);
      }
      cRow.appendChild(cBtns);
      bodyEl.appendChild(cRow);

      addRangeRow(
        '出力パワー (0.2xは安全信号光)',
        0.2,
        3.0,
        0.1,
        sb.laserPower ?? 1.0,
        (v) => `${v.toFixed(1)}x`,
        (v) => {
          sb.laserPower = v;
          if (this.paused) this.sim.computeLaserPreview();
        }
      );
      addSection('キー操作');
      addKeyRow('照射キー', sb.keyActivate, (code) => {
        sb.keyActivate = code;
      });
    }

    if (sb.kind === 'mirror') {
      addSection('光学ミラー設定');
      const mRow = document.createElement('div');
      mRow.className = 'insp-row-inline';
      mRow.innerHTML = '<span class="insp-label">ミラー種別</span>';
      const mBtns = document.createElement('div');
      mBtns.style.display = 'flex';
      mBtns.style.gap = '4px';
      for (const [mVal, mLbl] of [
        ['mirror', '全反射鏡'],
        ['splitter', 'ハーフミラー'],
      ]) {
        const mb = document.createElement('button');
        mb.type = 'button';
        mb.className = `insp-toggle${(sb.mirrorMode || 'mirror') === mVal ? ' on' : ''}`;
        mb.textContent = mLbl;
        mb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          this.pushUndoCheckpoint();
          sb.mirrorMode = mVal;
          sb.label = mVal === 'splitter' ? 'ハーフミラー' : '反射鏡';
          sb.reflectivity = mVal === 'splitter' ? 0.5 : 0.98;
          if (this.paused) this.sim.computeLaserPreview();
          this._renderInspector();
        });
        mBtns.appendChild(mb);
      }
      mRow.appendChild(mBtns);
      bodyEl.appendChild(mRow);

      addRangeRow(
        '反射率',
        0.1,
        1.0,
        0.02,
        sb.reflectivity ?? (sb.mirrorMode === 'splitter' ? 0.5 : 0.98),
        (v) => `${Math.round(v * 100)}%`,
        (v) => {
          sb.reflectivity = v;
          if (this.paused) this.sim.computeLaserPreview();
        }
      );
    }

    if (sb.kind === 'prism') {
      addSection('光学プリズム設定');
      addRangeRow(
        '屈折率 (IOR)',
        1.1,
        2.4,
        0.02,
        sb.refractiveIndex ?? 1.52,
        (v) => v.toFixed(2),
        (v) => {
          sb.refractiveIndex = v;
          if (this.paused) this.sim.computeLaserPreview();
        }
      );
      addRangeRow(
        '虹分光強度 (白色光用)',
        0.0,
        2.0,
        0.05,
        sb.dispersion ?? 1.0,
        (v) => `${v.toFixed(2)}x`,
        (v) => {
          sb.dispersion = v;
          if (this.paused) this.sim.computeLaserPreview();
        }
      );
    }

    if (sb.kind === 'photoSensor') {
      addSection('光センサー設定');
      const stRow = document.createElement('div');
      stRow.className = 'insp-row-inline';
      const stTxt = sb.sensorLit
        ? sb.sensorActiveOut
          ? `受光中 · 出力ON (${Math.round(sb.voltageOut || 12)}V)`
          : '受光中 · 待機(0V)'
        : sb.sensorActiveOut
        ? `遮断検知 · 出力ON (${Math.round(sb.voltageOut || 12)}V)`
        : '待機中 (0V)';
      stRow.innerHTML = `<span class="insp-label">検知ステータス</span><span class="insp-val" data-sensor-status="1">${stTxt}</span>`;
      bodyEl.appendChild(stRow);

      const tRow = document.createElement('div');
      tRow.className = 'insp-row-inline';
      tRow.innerHTML = '<span class="insp-label">動作モード</span>';
      const tBtns = document.createElement('div');
      tBtns.style.display = 'flex';
      tBtns.style.gap = '4px';
      for (const [tVal, tLbl] of [
        ['lit', '照射で出力'],
        ['blocked', '遮断で出力'],
      ]) {
        const tb = document.createElement('button');
        tb.type = 'button';
        tb.className = `insp-toggle${(sb.sensorTrigger || 'lit') === tVal ? ' on' : ''}`;
        tb.textContent = tLbl;
        tb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          this.pushUndoCheckpoint();
          sb.sensorTrigger = tVal;
          sb.sensorActiveOut = tVal === 'blocked' ? !sb.sensorLit : Boolean(sb.sensorLit);
          if (this.paused) this.sim.computeLaserPreview();
          this._renderInspector();
        });
        tBtns.appendChild(tb);
      }
      tRow.appendChild(tBtns);
      bodyEl.appendChild(tRow);

      addRangeRow(
        '出力電圧',
        6,
        72,
        2,
        sb.voltageOut ?? 12,
        (v) => `${Math.round(v)}V`,
        (v) => {
          sb.voltageOut = v;
        }
      );

      const fRow = document.createElement('div');
      fRow.className = 'insp-row';
      fRow.innerHTML = '<div class="insp-row-head"><span class="insp-label">色フィルタ (プリズム分光パズル用)</span></div>';
      const fBtns = document.createElement('div');
      fBtns.style.display = 'flex';
      fBtns.style.flexWrap = 'wrap';
      fBtns.style.gap = '4px';
      for (const [fVal, fLbl] of [
        ['any', '全色'],
        ['red', '赤'],
        ['orange', '橙'],
        ['yellow', '黄'],
        ['green', '緑'],
        ['cyan', 'シアン'],
        ['blue', '青'],
        ['violet', '紫'],
      ]) {
        const fb = document.createElement('button');
        fb.type = 'button';
        fb.className = `insp-toggle${(sb.sensorFilter || 'any') === fVal ? ' on' : ''}`;
        fb.textContent = fLbl;
        fb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          this.pushUndoCheckpoint();
          sb.sensorFilter = fVal;
          if (this.paused) this.sim.computeLaserPreview();
          this._renderInspector();
        });
        fBtns.appendChild(fb);
      }
      fRow.appendChild(fBtns);
      bodyEl.appendChild(fRow);
    }

    if (sb.kind === 'thermal') {
      const mRow = document.createElement('div');
      mRow.className = 'insp-row-inline';
      mRow.innerHTML = '<span class="insp-label">モード</span>';
      const mBtns = document.createElement('div');
      mBtns.style.display = 'flex';
      mBtns.style.gap = '4px';
      for (const [mVal, mLbl] of [
        ['burner', 'バーナー'],
        ['cooler', '冷却器'],
      ]) {
        const mb = document.createElement('button');
        mb.type = 'button';
        mb.className = `insp-toggle${(sb.thermalMode || 'burner') === mVal ? ' on' : ''}`;
        mb.textContent = mLbl;
        mb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          sb.thermalMode = mVal;
          sb.label = mVal === 'cooler' ? '冷却器' : 'バーナー';
          sb.accent = mVal === 'cooler' ? '#38bdf8' : '#f97316';
          this._renderInspector();
          this._renderControlsHUD();
        });
        mBtns.appendChild(mb);
      }
      mRow.appendChild(mBtns);
      container.appendChild(mRow);

      addRangeRow('出力', 0.4, 2.5, 0.1, sb.thermalPower ?? 1.0, (v) => `${v.toFixed(1)}x`, (v) => {
        sb.thermalPower = v;
      });
      if (!sb.keyActivate) {
        addToggleRow('常時作動', Boolean(sb.active), (next) => {
          sb.active = next;
        });
      }
      addSection('キー操作');
      addKeyRow('作動キー', sb.keyActivate, (code) => {
        sb.keyActivate = code;
      });
    }

    if (sb.explosive) {
      addRangeRow(
        '爆発威力',
        0.4,
        3.0,
        0.1,
        sb.blastPower ?? 1.0,
        (v) => `${v.toFixed(1)}x`,
        (v) => {
          sb.blastPower = v;
          sb.blastImpulse = (sb.kind === 'bomb' ? 18 : sb.kind === 'mine' ? 19 : 17) * v;
        }
      );
      addRangeRow(
        '爆風範囲',
        80,
        600,
        10,
        sb.blastRadius ?? 210,
        (v) => `${Math.round(v)}px`,
        (v) => {
          sb.blastRadius = v;
        }
      );
      addSection('キー操作');
      addKeyRow('遠隔起爆キー', sb.keyActivate, (code) => {
        sb.keyActivate = code;
      });
    }

    if (sb.kind === 'bomb') {
      addRangeRow(
        '残りタイマー',
        0.5,
        10.0,
        0.5,
        Math.max(0.5, sb.fuseTimer),
        (v) => `${v.toFixed(1)}s`,
        (v) => {
          sb.fuseTimer = v;
          sb.maxFuse = Math.max(sb.maxFuse || v, v);
          sb.lastBeepSecond = Math.ceil(v);
        }
      );
    }

    if (sb.kind === 'void') {
      const selRow = document.createElement('div');
      selRow.className = 'insp-row-inline';
      selRow.innerHTML = '<span class="insp-label">消去対象</span>';
      const sel = document.createElement('select');
      sel.className = 'insp-select';
      for (const [k, label] of [
        ['all', 'すべて'],
        ['water', '液体のみ（排水口）'],
        ['bodies', '物体のみ'],
      ]) {
        const o = document.createElement('option');
        o.value = k;
        o.textContent = label;
        sel.appendChild(o);
      }
      sel.value = sb.filterMode || 'all';
      sel.addEventListener('change', () => {
        sb.filterMode = sel.value;
      });
      selRow.appendChild(sel);
      container.appendChild(selRow);
    }

    if (sb.kind === 'blackhole') {
      const modeRow = document.createElement('div');
      modeRow.className = 'insp-row-inline';
      modeRow.innerHTML = '<span class="insp-label">モード</span>';
      const modeBtns = document.createElement('div');
      modeBtns.style.display = 'flex';
      modeBtns.style.gap = '4px';
      for (const [modeVal, label] of [
        ['attract', '吸引'],
        ['repel', '反発'],
      ]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `insp-toggle${(sb.gravityMode || 'attract') === modeVal ? ' on' : ''}`;
        b.textContent = label;
        b.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          sb.gravityMode = modeVal;
          sb.label = modeVal === 'repel' ? '反発特異点' : '重力特異点';
          sb.accent = modeVal === 'repel' ? '#38bdf8' : '#a855f7';
          sb.pullAccel = (modeVal === 'repel' ? -1 : 1) * (sb.pullStrength ?? 850);
          this._renderInspector();
        });
        modeBtns.appendChild(b);
      }
      modeRow.appendChild(modeBtns);
      container.appendChild(modeRow);

      addRangeRow(
        '強度',
        100,
        1500,
        50,
        sb.pullStrength ?? Math.abs(sb.pullAccel ?? 850),
        (v) => `${Math.round(v)}`,
        (v) => {
          sb.pullStrength = v;
          sb.pullAccel = (sb.gravityMode === 'repel' ? -1 : 1) * v;
        }
      );
      addSection('キー操作');
      addKeyRow('発動キー', sb.keyActivate, (code) => {
        sb.keyActivate = code;
      });
    }

    if (sb.kind === 'spawner') {
      const selRow = document.createElement('div');
      selRow.className = 'insp-row-inline';
      selRow.innerHTML = '<span class="insp-label">射出対象</span>';
      const sel = document.createElement('select');
      sel.className = 'insp-select';
      for (const [k, label] of [
        ['water', '水 (H2O)'],
        ['oil', '油 (可燃)'],
        ['magma', 'マグマ'],
        ['acid', '酸 (腐食)'],
        ['ball', '弾性ボール'],
        ['wood', '木ブロック'],
        ['ice', '氷ブロック'],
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
        const isFluidType = (v) => v === 'water' || v === 'oil' || v === 'magma' || v === 'acid';
        const prevFluid = isFluidType(sb.spawnType);
        const nextFluid = isFluidType(sel.value);
        sb.spawnType = sel.value;
        if (nextFluid && !prevFluid) {
          sb.interval = 0.12;
          sb.timer = 0.05;
        } else if (!nextFluid && prevFluid) {
          sb.interval = 1.4;
          sb.timer = 0.4;
        }
        this._renderInspector();
      });
      selRow.appendChild(sel);
      container.appendChild(selRow);

      // Launch speed applies to EVERY spawner item type!
      addRangeRow(
        '射出の勢い',
        0,
        950,
        25,
        sb.launchSpeed ?? 350,
        (v) => `${Math.round(v)}`,
        (v) => {
          sb.launchSpeed = v;
        }
      );

      if (['water', 'oil', 'magma', 'acid'].includes(sb.spawnType)) {
        addRangeRow(
          '液体の量（1回）',
          1,
          12,
          1,
          sb.waterAmount ?? 3,
          (v) => `${Math.round(v)}粒`,
          (v) => {
            sb.waterAmount = Math.round(v);
          }
        );
        addRangeRow(
          '放出間隔',
          0.04,
          0.6,
          0.02,
          Math.min(0.6, Math.max(0.04, sb.interval)),
          (v) => `${v.toFixed(2)}s`,
          (v) => {
            sb.interval = v;
          }
        );
      } else {
        addRangeRow(
          '射出間隔',
          0.2,
          4.0,
          0.1,
          Math.max(0.2, sb.interval),
          (v) => `${v.toFixed(1)}s`,
          (v) => {
            sb.interval = v;
          }
        );
      }
      addSection('キー操作');
      addKeyRow('発射キー', sb.keyActivate, (code) => {
        sb.keyActivate = code;
      });
    }

    // Electrical & Circuit Inspector sections
    const isElecPart = ['battery', 'switch', 'relay', 'electromagnet', 'piston', 'lamp', 'fan'].includes(sb.kind);
    const isElecControllable = [
      'gear',
      'wheel',
      'conveyor',
      'laser',
      'thermal',
      'spawner',
      'thruster',
      'blackhole',
      'fan',
    ].includes(sb.kind);

    if (isElecPart || isElecControllable || sb.conductive) {
      addSection('電気 / 回路');
      const vRow = document.createElement('div');
      vRow.className = 'insp-row-inline';
      const vVal = document.createElement('span');
      vVal.className = 'insp-num';
      vVal.dataset.voltReadout = '1';
      const curV =
        sb.kind === 'battery' && sb.powerMode === 'generator'
          ? sb.generatedVoltage || 0
          : sb.voltage || 0;
      vVal.textContent = `${curV.toFixed(1)}V${sb.conductive ? ' · 導体' : ''}`;
      vRow.innerHTML = '<span class="insp-label">現在電圧</span>';
      vRow.appendChild(vVal);
      container.appendChild(vRow);
    }

    if (isElecControllable) {
      addToggleRow('通電時のみ作動 (電気制御)', Boolean(sb.electricControlled), (next) => {
        sb.electricControlled = next;
      });
    }

    if (sb.kind === 'battery') {
      if (sb.powerMode === 'battery') {
        addRangeRow('出力電圧', 6, 72, 6, sb.voltageOut ?? 12, (v) => `${Math.round(v)}V`, (v) => {
          sb.voltageOut = v;
          sb.label = `定電圧電源 (${Math.round(v)}V)`;
        });
        if (!sb.keyActivate) {
          addToggleRow('電源出力', Boolean(sb.powerOn), (next) => {
            sb.powerOn = next;
          });
        }
        addKeyRow('出力キー', sb.keyActivate, (code) => {
          sb.keyActivate = code;
        });
      } else if (sb.powerMode === 'storage') {
        const cap = Math.max(20, sb.chargeCapacity || 100);
        const pct = Math.round(((sb.charge ?? 0) / cap) * 100);
        const stLbl =
          sb.chargeState === 'charging' ? '充電中' : sb.chargeState === 'discharging' ? '放電中' : '待機';

        // Live battery level readout & slider + direct % input
        const cRow = document.createElement('div');
        cRow.className = 'insp-row';
        const cHead = document.createElement('div');
        cHead.className = 'insp-label';
        const cSlider = document.createElement('input');
        cSlider.type = 'range';
        cSlider.className = 'insp-range';
        cSlider.dataset.chargeSlider = '1';
        cSlider.min = 0;
        cSlider.max = 100;
        cSlider.step = 1;
        cSlider.value = pct;
        const cState = document.createElement('span');
        cState.className = 'insp-status-note';
        cState.dataset.chargeStateNote = '1';
        cState.textContent = `(${stLbl})`;
        const { wrap, numInput } = this._bindRangeWithNumberInput(
          cSlider,
          0,
          100,
          1,
          pct,
          (v) => `${Math.round(v)}%`,
          (p) => {
            sb.charge = (p / 100) * Math.max(20, sb.chargeCapacity || 100);
          }
        );
        numInput.dataset.chargeInput = '1';
        wrap.appendChild(cState);
        cHead.innerHTML = '<span>蓄電残量</span>';
        cHead.appendChild(wrap);
        cRow.appendChild(cHead);
        cRow.appendChild(cSlider);
        container.appendChild(cRow);

        const qRow = document.createElement('div');
        qRow.className = 'insp-row-inline';
        qRow.innerHTML = '<span class="insp-label">クイック充放電</span>';
        const qBtns = document.createElement('div');
        qBtns.style.display = 'flex';
        qBtns.style.gap = '4px';
        for (const [qLbl, ratio] of [
          ['空 0%', 0],
          ['満 100%', 1],
        ]) {
          const qb = document.createElement('button');
          qb.type = 'button';
          qb.className = 'insp-toggle';
          qb.textContent = qLbl;
          qb.addEventListener('click', () => {
            this.sound.unlock();
            this.sound.playClick();
            sb.charge = Math.max(20, sb.chargeCapacity || 100) * ratio;
            this._renderInspector();
          });
          qBtns.appendChild(qb);
        }
        qRow.appendChild(qBtns);
        container.appendChild(qRow);

        addRangeRow('蓄電容量', 40, 400, 20, cap, (v) => `${Math.round(v)}`, (v) => {
          const prevRatio = (sb.charge ?? 0) / Math.max(20, sb.chargeCapacity || 100);
          sb.chargeCapacity = v;
          sb.charge = v * prevRatio;
        });
        addRangeRow('放電電圧', 6, 72, 6, sb.voltageOut ?? 12, (v) => `${Math.round(v)}V`, (v) => {
          sb.voltageOut = v;
          sb.label = `蓄電池 (${Math.round(v)}V)`;
        });
        if (!sb.keyActivate) {
          addToggleRow('放電出力', Boolean(sb.powerOn), (next) => {
            sb.powerOn = next;
          });
        }
        addKeyRow('放電キー', sb.keyActivate, (code) => {
          sb.keyActivate = code;
        });
      } else if (sb.powerMode === 'generator') {
        const lRow = document.createElement('div');
        lRow.className = 'insp-row-inline';
        const lVal = document.createElement('span');
        lVal.className = 'insp-num';
        lVal.dataset.genloadReadout = '1';
        lVal.textContent = `${(sb.genLoad || 0).toFixed(2)} load`;
        lRow.innerHTML = '<span class="insp-label">接続負荷</span>';
        lRow.appendChild(lVal);
        container.appendChild(lRow);

        addRangeRow('発電抵抗 (重さ)', 0.0, 3.0, 0.1, sb.genLoadResist ?? 1.0, (v) => `${v.toFixed(1)}x`, (v) => {
          sb.genLoadResist = v;
        });
      }
    }

    if (sb.kind === 'switch') {
      if (sb.switchMode === 'pressure') {
        const stRow = document.createElement('div');
        stRow.className = 'insp-row-inline';
        stRow.innerHTML = '<span class="insp-label">モード</span><span class="insp-num">感圧プレート</span>';
        container.appendChild(stRow);
      } else {
        const mRow = document.createElement('div');
        mRow.className = 'insp-row-inline';
        mRow.innerHTML = '<span class="insp-label">動作方式</span>';
        const mBtns = document.createElement('div');
        mBtns.style.display = 'flex';
        mBtns.style.gap = '4px';
        for (const [mVal, mLbl] of [
          ['toggle', '衝撃+キー'],
          ['key', 'キー専用'],
        ]) {
          const mb = document.createElement('button');
          mb.type = 'button';
          mb.className = `insp-toggle${sb.switchMode === mVal ? ' on' : ''}`;
          mb.textContent = mLbl;
          mb.addEventListener('click', () => {
            this.sound.unlock();
            this.sound.playClick();
            sb.switchMode = mVal;
            sb.label = mVal === 'key' ? 'キー専用スイッチ' : 'トグルスイッチ';
            sb.accent = mVal === 'key' ? '#38bdf8' : '#22c55e';
            this._renderInspector();
          });
          mBtns.appendChild(mb);
        }
        mRow.appendChild(mBtns);
        container.appendChild(mRow);

        if (sb.switchMode === 'key') {
          const aRow = document.createElement('div');
          aRow.className = 'insp-row-inline';
          aRow.innerHTML = '<span class="insp-label">キー動作</span>';
          const aBtns = document.createElement('div');
          aBtns.style.display = 'flex';
          aBtns.style.gap = '4px';
          for (const [aVal, aLbl] of [
            ['toggle', 'トグル'],
            ['push', 'プッシュ'],
          ]) {
            const ab = document.createElement('button');
            ab.type = 'button';
            ab.className = `insp-toggle${(sb.keyActionMode || 'toggle') === aVal ? ' on' : ''}`;
            ab.textContent = aLbl;
            ab.addEventListener('click', () => {
              this.sound.unlock();
              this.sound.playClick();
              this.pushUndoCheckpoint();
              sb.keyActionMode = aVal;
              sb.label = aVal === 'push' ? 'キー押下スイッチ' : 'キー専用スイッチ';
              if (aVal === 'push') {
                sb.switchOn = sb.pushPolarity === 'break';
              }
              this._renderInspector();
              this._renderControlsHUD();
            });
            aBtns.appendChild(ab);
          }
          aRow.appendChild(aBtns);
          container.appendChild(aRow);

          if (sb.keyActionMode === 'push') {
            const pRow = document.createElement('div');
            pRow.className = 'insp-row-inline';
            pRow.innerHTML = '<span class="insp-label">プッシュ極性</span>';
            const pBtns = document.createElement('div');
            pBtns.style.display = 'flex';
            pBtns.style.gap = '4px';
            for (const [pVal, pLbl] of [
              ['make', '押下中 通電'],
              ['break', '押下中 絶縁'],
            ]) {
              const pb = document.createElement('button');
              pb.type = 'button';
              pb.className = `insp-toggle${(sb.pushPolarity || 'make') === pVal ? ' on' : ''}`;
              pb.textContent = pLbl;
              pb.addEventListener('click', () => {
                this.sound.unlock();
                this.sound.playClick();
                this.pushUndoCheckpoint();
                sb.pushPolarity = pVal;
                sb.switchOn = pVal === 'break';
                this._renderInspector();
                this._renderControlsHUD();
              });
              pBtns.appendChild(pb);
            }
            pRow.appendChild(pBtns);
            container.appendChild(pRow);
          }
        }

        if (!(sb.switchMode === 'key' && sb.keyActionMode === 'push')) {
          addToggleRow('スイッチ状態', Boolean(sb.switchOn), (next) => {
            sb.switchOn = next;
          });
        }
        addKeyRow(
          sb.switchMode === 'key' && sb.keyActionMode === 'push' ? '押下キー' : '切替キー',
          sb.keyActivate,
          (code) => {
            sb.keyActivate = code;
          }
        );
      }
    }

    if (sb.kind === 'relay') {
      const mRow = document.createElement('div');
      mRow.className = 'insp-row-inline';
      mRow.innerHTML = '<span class="insp-label">動作モード</span>';
      const mBtns = document.createElement('div');
      mBtns.style.display = 'flex';
      mBtns.style.gap = '4px';
      for (const [mVal, mLbl] of [
        ['delayOn', 'オン遅延'],
        ['clock', 'クロック'],
      ]) {
        const mb = document.createElement('button');
        mb.type = 'button';
        mb.className = `insp-toggle${(sb.relayMode || 'delayOn') === mVal ? ' on' : ''}`;
        mb.textContent = mLbl;
        mb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          sb.relayMode = mVal;
          sb.label = mVal === 'clock' ? 'クロックリレー' : '遅延リレー';
          sb.relayTimer = 0;
          this._renderInspector();
        });
        mBtns.appendChild(mb);
      }
      mRow.appendChild(mBtns);
      container.appendChild(mRow);

      addRangeRow('遅延 / 周期', 0.1, 8.0, 0.1, sb.relayDelay ?? 1.0, (v) => `${v.toFixed(1)}s`, (v) => {
        sb.relayDelay = v;
      });
    }

    if (sb.kind === 'electromagnet') {
      const mRow = document.createElement('div');
      mRow.className = 'insp-row-inline';
      mRow.innerHTML = '<span class="insp-label">極性</span>';
      const mBtns = document.createElement('div');
      mBtns.style.display = 'flex';
      mBtns.style.gap = '4px';
      for (const [mVal, mLbl] of [
        ['attract', '吸引'],
        ['repel', '反発'],
      ]) {
        const mb = document.createElement('button');
        mb.type = 'button';
        mb.className = `insp-toggle${(sb.magnetMode || 'attract') === mVal ? ' on' : ''}`;
        mb.textContent = mLbl;
        mb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          sb.magnetMode = mVal;
          sb.label = mVal === 'repel' ? '電磁石 (反発)' : '電磁石';
          this._renderInspector();
        });
        mBtns.appendChild(mb);
      }
      mRow.appendChild(mBtns);
      container.appendChild(mRow);

      addRangeRow('磁力強度', 0.4, 3.0, 0.1, sb.magnetPower ?? 1.25, (v) => `${v.toFixed(1)}x`, (v) => {
        sb.magnetPower = v;
      });
      addRangeRow('有効範囲', 100, 480, 20, sb.magnetRange ?? 260, (v) => `${Math.round(v)}px`, (v) => {
        sb.magnetRange = v;
      });
    }

    if (sb.kind === 'piston') {
      addRangeRow('伸縮ストローク (本体長連動)', 30, 240, 10, sb.pistonStroke ?? 100, (v) => `${Math.round(v)}px`, (v) => {
        resizePistonStroke(this.engine.world, body, v);
      });
      addRangeRow('伸縮速度', 60, 500, 20, sb.pistonSpeed ?? 210, (v) => `${Math.round(v)}`, (v) => {
        sb.pistonSpeed = v;
      });
    }

    if (sb.kind === 'meter') {
      addSection('デジタル計器設定');
      const liveReading = this.renderer._getMeterReading(sb, body);
      const rRow = document.createElement('div');
      rRow.className = 'insp-row-inline';
      rRow.innerHTML = `<span class="insp-label">現在値</span><span class="insp-val" data-meter-readout="1">${liveReading.text}</span>`;
      container.appendChild(rRow);

      const mRow = document.createElement('div');
      mRow.className = 'insp-row';
      mRow.innerHTML = '<div class="insp-row-head"><span class="insp-label">測定項目</span></div>';
      const mBtns = document.createElement('div');
      mBtns.style.display = 'flex';
      mBtns.style.flexWrap = 'wrap';
      mBtns.style.gap = '4px';
      for (const [mk, mm] of Object.entries(METER_MODES)) {
        const mb = document.createElement('button');
        mb.type = 'button';
        mb.className = `insp-toggle${(sb.meterMode || 'voltage') === mk ? ' on' : ''}`;
        mb.textContent = mm.label;
        mb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          this.pushUndoCheckpoint();
          sb.meterMode = mk;
          sb.label = `計器 (${mm.label})`;
          sb.accent = mm.accent;
          this._renderInspector();
        });
        mBtns.appendChild(mb);
      }
      mRow.appendChild(mBtns);
      container.appendChild(mRow);
    }

    if (sb.kind === 'lamp') {
      const mRow = document.createElement('div');
      mRow.className = 'insp-row-inline';
      mRow.innerHTML = '<span class="insp-label">モード</span>';
      const mBtns = document.createElement('div');
      mBtns.style.display = 'flex';
      mBtns.style.gap = '4px';
      for (const [mVal, mLbl] of [
        ['led', 'LED'],
        ['heater', '電熱コイル'],
      ]) {
        const mb = document.createElement('button');
        mb.type = 'button';
        mb.className = `insp-toggle${(sb.lampMode || 'led') === mVal ? ' on' : ''}`;
        mb.textContent = mLbl;
        mb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          sb.lampMode = mVal;
          sb.label = mVal === 'heater' ? '電熱コイル' : 'LED ランプ';
          this._renderInspector();
        });
        mBtns.appendChild(mb);
      }
      mRow.appendChild(mBtns);
      container.appendChild(mRow);
    }

    if (sb.kind === 'fan') {
      const mRow = document.createElement('div');
      mRow.className = 'insp-row-inline';
      mRow.innerHTML = '<span class="insp-label">モード</span>';
      const mBtns = document.createElement('div');
      mBtns.style.display = 'flex';
      mBtns.style.gap = '4px';
      for (const [mVal, mLbl] of [
        ['blow', '送風'],
        ['suck', '吸引'],
      ]) {
        const mb = document.createElement('button');
        mb.type = 'button';
        mb.className = `insp-toggle${(sb.fanMode || 'blow') === mVal ? ' on' : ''}`;
        mb.textContent = mLbl;
        mb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          sb.fanMode = mVal;
          sb.label = mVal === 'suck' ? '吸引ファン' : '送風機 (ファン)';
          sb.accent = mVal === 'suck' ? '#a855f7' : '#38bdf8';
          this._renderInspector();
        });
        mBtns.appendChild(mb);
      }
      mRow.appendChild(mBtns);
      container.appendChild(mRow);

      addRangeRow('風力', 150, 4000, 50, sb.fanPower ?? 900, (v) => `${Math.round(v)}`, (v) => {
        sb.fanPower = v;
      });
      addRangeRow('到達距離', 120, 680, 20, sb.fanRange ?? 380, (v) => `${Math.round(v)}px`, (v) => {
        sb.fanRange = v;
      });
      addRangeRow('ダクト幅 (送風幅)', 48, 180, 8, sb.h ?? sb.fanWidth ?? 88, (v) => `${Math.round(v)}px`, (v) => {
        resizeFanWidth(body, v);
      });
      addToggleRow('裏側貫通＆吸引 (2本枠ダクト)', Boolean(sb.fanOpenBack), (next) => {
        rebuildFanGeometry(body, null, next);
      });
      if (!sb.electricControlled && !sb.keyActivate) {
        addToggleRow('送風 ON/OFF', sb.fanActive !== false, (next) => {
          sb.fanActive = next;
        });
      }
      if (!sb.electricControlled) {
        addKeyRow('作動キー', sb.keyActivate, (code) => {
          sb.keyActivate = code;
        });
      }
    }
  }

  // Unified helper pairing any range slider with an inline direct numeric input + unit label
  _bindRangeWithNumberInput(sliderEl, min, max, step, value, fmt, onChange, variant = '') {
    const sample = String(fmt(0));
    const unitMatch = sample.match(/[^0-9.\-+]+$/);
    const unit = unitMatch ? unitMatch[0].trim() : '';
    const stepStr = String(step);
    const decimals = stepStr.includes('.') ? stepStr.split('.')[1].length : 0;
    const fmtNum = (v) => (decimals > 0 ? Number(v).toFixed(decimals) : String(Math.round(v)));

    const wrap = document.createElement('span');
    wrap.className = 'range-num-wrap';
    const numInput = document.createElement('input');
    numInput.type = 'number';
    numInput.className = `range-num-input${variant ? ` ${variant}` : ''}`;
    numInput.min = min;
    numInput.max = max;
    numInput.step = step;
    numInput.value = fmtNum(value);

    sliderEl.addEventListener('input', () => {
      const v = parseFloat(sliderEl.value);
      numInput.value = fmtNum(v);
      onChange(v);
    });

    numInput.addEventListener('pointerdown', (e) => e.stopPropagation());
    numInput.addEventListener('input', () => {
      const v = parseFloat(numInput.value);
      if (!Number.isFinite(v)) return;
      const clamped = Math.max(min, Math.min(max, v));
      sliderEl.value = clamped;
      onChange(clamped);
    });
    const commitNum = () => {
      const v = parseFloat(numInput.value);
      const clamped = Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : parseFloat(sliderEl.value);
      sliderEl.value = clamped;
      numInput.value = fmtNum(clamped);
      onChange(clamped);
    };
    numInput.addEventListener('change', commitNum);
    numInput.addEventListener('blur', commitNum);
    numInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        commitNum();
        numInput.blur();
      }
    });

    wrap.appendChild(numInput);
    if (unit) {
      const uEl = document.createElement('span');
      uEl.className = 'range-unit';
      uEl.textContent = unit;
      wrap.appendChild(uEl);
    }
    return { wrap, numInput };
  }

  _getWorldZBounds() {
    let minZ = 0;
    let maxZ = 0;
    for (const b of Composite.allBodies(this.engine.world)) {
      if (!b.sb || b.sb.isBoundary || b.sb._removed) continue;
      const z = b.sb.zIndex || 0;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    return { minZ, maxZ };
  }

  _appendZOrderControl(container, bodies) {
    if (!bodies || bodies.length === 0) return;
    const row = document.createElement('div');
    row.className = 'insp-row-inline';
    row.innerHTML = '<span class="insp-label">描画順 (前後)</span>';
    const grp = document.createElement('div');
    grp.className = 'z-order-group';

    const curZ =
      bodies.length === 1
        ? bodies[0].sb?.zIndex || 0
        : Math.round(bodies.reduce((s, b) => s + (b.sb?.zIndex || 0), 0) / bodies.length);
    const actions = [
      [
        '最背',
        '最背面へ送る',
        () => {
          const { minZ } = this._getWorldZBounds();
          for (const b of bodies) b.sb.zIndex = minZ - 1;
        },
      ],
      [
        '-1',
        '1段後ろへ',
        () => {
          for (const b of bodies) b.sb.zIndex = (b.sb.zIndex || 0) - 1;
        },
      ],
      [
        `Z:${curZ}`,
        'クリックで Z:0 にリセット',
        () => {
          for (const b of bodies) b.sb.zIndex = 0;
        },
      ],
      [
        '+1',
        '1段前へ',
        () => {
          for (const b of bodies) b.sb.zIndex = (b.sb.zIndex || 0) + 1;
        },
      ],
      [
        '最前',
        '最前面へ出す',
        () => {
          const { maxZ } = this._getWorldZBounds();
          for (const b of bodies) b.sb.zIndex = maxZ + 1;
        },
      ],
    ];

    for (const [label, title, fn] of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `z-btn${label.startsWith('Z:') ? ' z-val' : ''}`;
      btn.textContent = label;
      btn.title = title;
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        fn();
        this._renderInspector();
      });
      grp.appendChild(btn);
    }
    row.appendChild(grp);
    container.appendChild(row);
  }

  _appendColorPaletteControl(container, bodies) {
    if (!bodies || bodies.length === 0) return;
    const colorable = bodies.filter((b) => b?.sb && !b.sb.isBoundary && b.sb.kind !== 'blackhole');
    if (colorable.length === 0) return;

    const wrap = document.createElement('div');
    wrap.className = 'insp-row';

    const curCustom = colorable[0].sb.customColor || '';
    const allSameCustom = curCustom && colorable.every((b) => b.sb.customColor === curCustom);
    const pickerInit = allSameCustom
      ? curCustom
      : colorable[0].sb.customColor || colorable[0].sb.color || '#64748b';
    const safeHex = /^#[0-9a-fA-F]{6}$/.test(pickerInit) ? pickerInit : '#64748b';

    const head = document.createElement('div');
    head.className = 'insp-row-inline';
    head.innerHTML = '<span class="insp-label">カラー / 外観</span>';

    const pickerRow = document.createElement('div');
    pickerRow.className = 'color-picker-row';
    const hexTag = document.createElement('span');
    hexTag.className = 'color-hex-tag';
    hexTag.textContent = allSameCustom ? curCustom.toUpperCase() : curCustom ? '混在' : '既定色';

    const colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.className = 'color-native-input';
    colorInput.dataset.bodyColorPicker = '1';
    colorInput.value = safeHex;
    colorInput.title = '任意のカラーを自由に選択';
    colorInput.addEventListener('input', () => {
      const hex = colorInput.value;
      for (const b of colorable) b.sb.customColor = hex;
      hexTag.textContent = hex.toUpperCase();
      wrap.querySelectorAll('.color-swatch-btn').forEach((s) => {
        s.classList.toggle('active', s.dataset.swatchHex === hex.toLowerCase());
      });
    });

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'insp-zero-btn';
    resetBtn.dataset.bodyColorReset = '1';
    resetBtn.textContent = '既定色';
    resetBtn.title = 'マテリアル本来の色に戻す';
    resetBtn.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      for (const b of colorable) b.sb.customColor = null;
      this._renderInspector();
    });

    pickerRow.appendChild(hexTag);
    pickerRow.appendChild(colorInput);
    pickerRow.appendChild(resetBtn);
    head.appendChild(pickerRow);
    wrap.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'color-palette-grid';
    for (const sw of BODY_COLOR_PALETTE) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `color-swatch-btn${allSameCustom && curCustom.toLowerCase() === sw.hex.toLowerCase() ? ' active' : ''}`;
      btn.style.backgroundColor = sw.hex;
      btn.dataset.swatchHex = sw.hex.toLowerCase();
      btn.title = `${sw.name} (${sw.hex})`;
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        for (const b of colorable) b.sb.customColor = sw.hex;
        this._renderInspector();
      });
      grid.appendChild(btn);
    }
    wrap.appendChild(grid);
    container.appendChild(wrap);
  }

  _renderFluidInspector() {
    const panel = document.getElementById('inspector');
    const alive = new Set(this.water.particles);
    for (const p of this.selectedFluids) {
      if (!alive.has(p)) this.selectedFluids.delete(p);
    }
    const list = [...this.selectedFluids];
    if (list.length === 0) {
      panel.classList.add('hidden');
      return;
    }

    panel.classList.remove('hidden');
    const counts = {};
    let sumTemp = 0;
    let sumVx = 0;
    let sumVy = 0;
    for (const p of list) {
      counts[p.type] = (counts[p.type] || 0) + 1;
      sumTemp += Number.isFinite(p.temp) ? p.temp : 20;
      sumVx += Number.isFinite(p.vx) ? p.vx : 0;
      sumVy += Number.isFinite(p.vy) ? p.vy : 0;
    }
    const avgTemp = sumTemp / list.length;
    const avgVx = sumVx / list.length;
    const avgVy = sumVy / list.length;
    const typeKeys = Object.keys(counts);
    const singleType = typeKeys.length === 1 ? typeKeys[0] : null;
    const summaryText = typeKeys
      .map((k) => `${FLUID_TYPES[k]?.label || k} ${counts[k]}粒`)
      .join(' / ');

    document.getElementById('insp-title').textContent =
      list.length === 1
        ? `液体粒子 (${FLUID_TYPES[list[0].type]?.label || '水'})`
        : `液体粒子 (${list.length}粒)`;
    document.getElementById('insp-subtitle').textContent = `${summaryText} · ドラッグ移動可`;

    const container = document.getElementById('insp-body');
    container.innerHTML = '';

    // Fluid Material Type Conversion (5 physical fluid phases!)
    {
      const typeRow = document.createElement('div');
      typeRow.className = 'insp-row';
      typeRow.innerHTML = '<div class="insp-row-head"><span class="insp-label">液体タイプ変換</span></div>';
      const btnWrap = document.createElement('div');
      btnWrap.style.display = 'flex';
      btnWrap.style.flexWrap = 'wrap';
      btnWrap.style.gap = '4px';
      for (const [fKey, meta] of Object.entries(FLUID_TYPES)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `insp-toggle${singleType === fKey ? ' on' : ''}`;
        b.textContent = meta.label;
        b.dataset.fluidConvert = fKey;
        b.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          for (const p of this.selectedFluids) {
            p.type = fKey;
            p.burning = false;
            if (fKey === 'magma') {
              p.temp = Math.max(p.temp, meta.defaultTemp);
              p.fuel = 0;
              p.acidPotency = 0;
            } else if (fKey === 'moltenMetal') {
              p.temp = Math.max(p.temp, meta.defaultTemp);
              p.fuel = 0;
              p.acidPotency = 0;
            } else if (fKey === 'oil') {
              if (p.temp > 170) p.temp = meta.defaultTemp;
              p.fuel = 1.0;
              p.acidPotency = 0;
            } else if (fKey === 'acid') {
              if (p.temp > 140) p.temp = meta.defaultTemp;
              p.fuel = 0;
              p.acidPotency = 1.0;
            } else {
              if (p.temp > 92) p.temp = meta.defaultTemp;
              p.fuel = 0;
              p.acidPotency = 0;
            }
          }
          this.showToast(`${list.length}粒の液体を「${meta.label}」に変換しました`);
          this._renderInspector();
        });
        btnWrap.appendChild(b);
      }
      typeRow.appendChild(btnWrap);
      container.appendChild(typeRow);
    }

    // Temperature Slider + Quick Presets
    {
      const tRow = document.createElement('div');
      tRow.className = 'insp-row';
      const head = document.createElement('div');
      head.className = 'insp-label';
      head.innerHTML = '<span>温度</span>';
      const numWrap = document.createElement('span');
      numWrap.className = 'range-num-wrap';
      const numIn = document.createElement('input');
      numIn.type = 'number';
      numIn.className = 'range-num-input';
      numIn.min = -60;
      numIn.max = 1500;
      numIn.step = 5;
      numIn.value = String(Math.round(avgTemp));
      const unit = document.createElement('span');
      unit.className = 'range-unit';
      unit.textContent = '°C';
      numWrap.appendChild(numIn);
      numWrap.appendChild(unit);
      head.appendChild(numWrap);

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'insp-range';
      slider.min = -60;
      slider.max = 1500;
      slider.step = 5;
      slider.value = String(Math.max(-60, Math.min(1500, Math.round(avgTemp))));

      const applyTemp = (v) => {
        const clamped = Math.max(-60, Math.min(1500, v));
        for (const p of this.selectedFluids) {
          p.temp = clamped;
        }
        slider.value = String(Math.round(clamped));
        numIn.value = String(Math.round(clamped));
      };
      slider.addEventListener('input', () => applyTemp(parseFloat(slider.value)));
      numIn.addEventListener('change', () => {
        const v = parseFloat(numIn.value);
        if (Number.isFinite(v)) applyTemp(v);
      });

      const presetsRow = document.createElement('div');
      presetsRow.style.display = 'flex';
      presetsRow.style.flexWrap = 'wrap';
      presetsRow.style.gap = '4px';
      for (const [lbl, tVal] of [
        ['-30°C', -30],
        ['20°C', 20],
        ['250°C', 250],
        ['1200°C', 1200],
      ]) {
        const pb = document.createElement('button');
        pb.type = 'button';
        pb.className = 'insp-zero-btn';
        pb.textContent = lbl;
        pb.addEventListener('click', () => {
          this.sound.unlock();
          this.sound.playClick();
          applyTemp(tVal);
        });
        presetsRow.appendChild(pb);
      }

      tRow.appendChild(head);
      tRow.appendChild(slider);
      tRow.appendChild(presetsRow);
      container.appendChild(tRow);
    }

    // Velocity X / Y & Zero Stop
    {
      const vRow = document.createElement('div');
      vRow.className = 'insp-row';
      vRow.innerHTML = '<div class="insp-row-head"><span class="insp-label">速度 (px/s)</span></div>';
      const vControls = document.createElement('div');
      vControls.style.display = 'flex';
      vControls.style.alignItems = 'center';
      vControls.style.gap = '6px';

      const makeVelInput = (axis, initVal) => {
        const wrap = document.createElement('span');
        wrap.className = 'range-num-wrap';
        const lbl = document.createElement('span');
        lbl.className = 'range-unit';
        lbl.textContent = axis.toUpperCase();
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.className = 'range-num-input';
        inp.step = 20;
        inp.value = String(Math.round(initVal));
        inp.addEventListener('change', () => {
          const val = parseFloat(inp.value);
          if (!Number.isFinite(val)) return;
          const clamped = Math.max(-1400, Math.min(1400, val));
          for (const p of this.selectedFluids) {
            if (axis === 'x') {
              p.vx = clamped;
              p.px = p.x - clamped / 60;
            } else {
              p.vy = clamped;
              p.py = p.y - clamped / 60;
            }
          }
          inp.value = String(Math.round(clamped));
        });
        wrap.appendChild(lbl);
        wrap.appendChild(inp);
        return { wrap, inp };
      };

      const vxCtrl = makeVelInput('x', avgVx);
      const vyCtrl = makeVelInput('y', avgVy);
      const zeroBtn = document.createElement('button');
      zeroBtn.type = 'button';
      zeroBtn.className = 'insp-zero-btn';
      zeroBtn.textContent = '静止';
      zeroBtn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        for (const p of this.selectedFluids) {
          p.vx = 0;
          p.vy = 0;
          p.px = p.x;
          p.py = p.y;
        }
        vxCtrl.inp.value = '0';
        vyCtrl.inp.value = '0';
      });
      vControls.appendChild(vxCtrl.wrap);
      vControls.appendChild(vyCtrl.wrap);
      vControls.appendChild(zeroBtn);
      vRow.appendChild(vControls);
      container.appendChild(vRow);
    }

    // Tip note
    const note = document.createElement('div');
    note.className = 'insp-row-inline';
    note.innerHTML =
      '<span class="insp-label">操作ヒント</span><span class="insp-status-note">ドラッグ移動 · Shift範囲選択</span>';
    container.appendChild(note);
  }

  duplicateSelected() {
    if (this.selectedBodies.size === 0 && this.selectedFluids.size > 0) {
      this.pushUndoCheckpoint();
      const copies = [];
      for (const p of this.selectedFluids) {
        const c = this.water.spawnDrop(p.x + 28, p.y - 28, p.vx, p.vy, p.r, {
          type: p.type,
          temp: p.temp,
          burning: p.burning,
          fuel: p.fuel,
          acidPotency: p.acidPotency,
        });
        if (c) copies.push(c);
      }
      if (copies.length === 0) {
        this.history.popLatest();
        this._syncHistoryButtons();
        this.showToast('液体上限に達しているため複製できません（設定から上限変更可）');
        return;
      }
      this.sound.playSpawn();
      this.selectFluids(copies);
      this.showToast(`${copies.length}粒の液体を複製しました`);
      return;
    }
    if (this.selectedBodies.size === 0) return;
    this.pushUndoCheckpoint();
    const copies = [];
    for (const b of this.selectedBodies) {
      if (b?.sb?._removed) continue;
      const copy = duplicateBody(this.engine.world, b, 36, -36);
      if (copy) copies.push(copy);
    }
    if (copies.length === 0) {
      this.history.popLatest();
      this._syncHistoryButtons();
      return;
    }
    this.sound.playSpawn();
    for (const c of copies.slice(0, 6)) {
      this.vfx.spawnRing(c.position.x, c.position.y, '#38bdf8', 24);
    }
    this.selectBodies(copies);
    this._renderControlsHUD();
    if (copies.length > 1) {
      this.showToast(`${copies.length}個の物体を複製しました`);
    }
  }

  deleteSelected() {
    if (this.selectedWire) {
      this.pushUndoCheckpoint();
      const w = this.selectedWire;
      this.selectedWire = null;
      this.electric.removeWire(w);
      this.sound.playSnap();
      this._renderInspector();
      this.showToast('導線を切断しました');
      return;
    }
    if (this.selectedConstraint) {
      this.pushUndoCheckpoint();
      const c = this.selectedConstraint;
      this.selectedConstraint = null;
      this.sim.removeConstraintSafely(c);
      this.sound.playSnap();
      this._renderInspector();
      this._renderControlsHUD();
      this.showToast('制約を削除しました');
      return;
    }
    if (this.selectedFluids.size > 0 && this.selectedBodies.size === 0) {
      this.pushUndoCheckpoint();
      const removed = this.water.removeParticles(this.selectedFluids);
      this.selectedFluids.clear();
      this._renderInspector();
      this.sound.playClick();
      if (removed > 0) {
        this.showToast(`${removed}粒の液体を削除しました`);
      }
      return;
    }
    if (this.selectedBodies.size === 0) return;
    this.pushUndoCheckpoint();
    const list = [...this.selectedBodies];
    this.selectBody(null);
    for (const b of list) {
      this.sim.removeBodySafely(b);
    }
    this._renderControlsHUD();
    this.sound.playClick();
    if (list.length > 1) {
      this.showToast(`${list.length}個の物体を削除しました`);
    }
  }

  toggleGravityPopover() {
    if (this.gravityPopoverOpen) {
      this.closeGravityPopover();
    } else {
      this.closeWindPopover();
      this.closeSnapPopover();
      this.closeBoundsPopover();
      this.closeThemePopover();
      this.closeVizPopover();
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
    const yInput = document.getElementById('grav-y-input');
    const xInput = document.getElementById('grav-x-input');
    ySlider.value = gy;
    xSlider.value = gx;
    if (yInput && document.activeElement !== yInput) yInput.value = gy.toFixed(2);
    if (xInput && document.activeElement !== xInput) xInput.value = gx.toFixed(2);

    document.querySelectorAll('#grav-presets .preset-chip').forEach((chip) => {
      chip.classList.toggle('active', Boolean(matched && chip.dataset.gravId === matched.id));
    });
  }

  toggleWindPopover() {
    if (this.windPopoverOpen) {
      this.closeWindPopover();
    } else {
      this.closeGravityPopover();
      this.closeSnapPopover();
      this.closeBoundsPopover();
      this.closeThemePopover();
      this.closeVizPopover();
      const btn = document.getElementById('btn-wind');
      const pop = document.getElementById('wind-popover');
      const rect = btn.getBoundingClientRect();
      const left = Math.min(window.innerWidth - 284, Math.max(12, rect.left));
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(rect.bottom + 8)}px`;
      pop.classList.remove('hidden');
      btn.classList.add('active');
      btn.setAttribute('aria-expanded', 'true');
      this.windPopoverOpen = true;
      this._syncWindUI();
    }
  }

  closeWindPopover() {
    if (!this.windPopoverOpen) return;
    document.getElementById('wind-popover').classList.add('hidden');
    const btn = document.getElementById('btn-wind');
    btn.classList.toggle('active', this.wind.speed > 0.5);
    btn.setAttribute('aria-expanded', 'false');
    this.windPopoverOpen = false;
  }

  _syncWindUI() {
    const w = this.wind;
    const btn = document.getElementById('btn-wind');
    const lbl = document.getElementById('wind-label');
    const matched = WIND_PRESETS.find(
      (p) => Math.abs(p.speed - w.speed) < 5 && (p.speed === 0 || Math.abs(p.angleDeg - w.angleDeg) < 5)
    );
    const arrows = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
    const normA = ((w.angleDeg % 360) + 360) % 360;
    const arrow = arrows[Math.round(normA / 45) % 8];

    if (w.speed < 5) {
      lbl.textContent = w.airDragEnabled ? '無風' : '無風(無抵抗)';
    } else if (matched) {
      lbl.textContent = `${matched.label} ${arrow}`;
    } else {
      lbl.textContent = `風 ${Math.round(w.speed)} ${arrow}`;
    }
    btn.classList.toggle('active', this.windPopoverOpen || w.speed >= 5);

    const sEl = document.getElementById('wind-speed-slider');
    const aEl = document.getElementById('wind-angle-slider');
    const tEl = document.getElementById('wind-turb-slider');
    const dBtn = document.getElementById('wind-drag-toggle');
    const dEl = document.getElementById('wind-drag-slider');
    const lBtn = document.getElementById('wind-lines-toggle');
    if (sEl) sEl.value = Math.round(w.speed);
    if (aEl) aEl.value = Math.round(w.angleDeg);
    if (tEl) tEl.value = w.turbulence;
    if (dEl) dEl.value = w.airDragStrength;
    const sIn = document.getElementById('wind-speed-input');
    const aIn = document.getElementById('wind-angle-input');
    const aUnit = document.getElementById('wind-angle-unit');
    const tIn = document.getElementById('wind-turb-input');
    const dIn = document.getElementById('wind-drag-input');
    if (sIn && document.activeElement !== sIn) sIn.value = String(Math.round(w.speed));
    if (aIn && document.activeElement !== aIn) aIn.value = String(Math.round(w.angleDeg));
    if (aUnit) aUnit.textContent = `° ${arrow}`;
    if (tIn && document.activeElement !== tIn) tIn.value = String(Math.round(w.turbulence * 100));
    if (dIn && document.activeElement !== dIn) dIn.value = w.airDragStrength.toFixed(1);
    if (dBtn) {
      dBtn.classList.toggle('on', w.airDragEnabled);
      dBtn.textContent = w.airDragEnabled ? 'ON' : 'OFF';
    }
    if (lBtn) {
      lBtn.classList.toggle('on', w.showWindLines);
      lBtn.textContent = w.showWindLines ? 'ON' : 'OFF';
    }
    document.querySelectorAll('#wind-presets .preset-chip').forEach((chip) => {
      chip.classList.toggle('active', Boolean(matched && chip.dataset.windId === matched.id));
    });
  }

  toggleSnap() {
    this.snapEnabled = !this.snapEnabled;
    this._syncSnapUI();
    this.sound.playClick();
    this.showToast(this.snapEnabled ? `グリッドスナップ: ON (${this.gridStep}px)` : 'グリッドスナップ: OFF');
  }

  toggleSnapPopover() {
    if (this.snapPopoverOpen) {
      this.closeSnapPopover();
    } else {
      this.closeGravityPopover();
      this.closeWindPopover();
      this.closeBoundsPopover();
      this.closeThemePopover();
      this.closeVizPopover();
      const btn = document.getElementById('btn-snap-size');
      const pop = document.getElementById('snap-popover');
      const rect = btn.getBoundingClientRect();
      const left = Math.min(window.innerWidth - 276, Math.max(12, rect.left - 120));
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(rect.bottom + 8)}px`;
      pop.classList.remove('hidden');
      btn.classList.add('active');
      btn.setAttribute('aria-expanded', 'true');
      this.snapPopoverOpen = true;
      this._syncSnapUI();
    }
  }

  closeSnapPopover() {
    if (!this.snapPopoverOpen) return;
    document.getElementById('snap-popover').classList.add('hidden');
    const btn = document.getElementById('btn-snap-size');
    btn.classList.remove('active');
    btn.setAttribute('aria-expanded', 'false');
    this.snapPopoverOpen = false;
  }

  setGridStep(px, autoEnable = false) {
    const clamped = Math.max(5, Math.min(100, Math.round(Number(px) || DEFAULT_GRID_STEP)));
    this.gridStep = clamped;
    if (autoEnable && !this.snapEnabled) {
      this.snapEnabled = true;
    }
    try {
      localStorage.setItem(SNAP_STEP_STORAGE_KEY, String(clamped));
    } catch {
      // Ignore storage errors
    }
    this._syncSnapUI();
  }

  _syncSnapUI() {
    const btn = document.getElementById('btn-snap');
    const sizeBtn = document.getElementById('btn-snap-size');
    const slider = document.getElementById('snap-size-slider');
    const numIn = document.getElementById('snap-size-input');
    const togBtn = document.getElementById('snap-enable-toggle');
    if (btn) btn.classList.toggle('active', this.snapEnabled);
    if (sizeBtn) {
      sizeBtn.textContent = `${this.gridStep}px`;
      sizeBtn.classList.toggle('active', this.snapPopoverOpen || this.snapEnabled);
    }
    if (slider) slider.value = String(this.gridStep);
    if (numIn && document.activeElement !== numIn) numIn.value = String(this.gridStep);
    if (togBtn) {
      togBtn.classList.toggle('on', this.snapEnabled);
      togBtn.textContent = this.snapEnabled ? 'ON' : 'OFF';
    }
    document.querySelectorAll('#snap-presets .preset-chip').forEach((chip) => {
      chip.classList.toggle('active', parseInt(chip.dataset.snapPx || '', 10) === this.gridStep);
    });
  }

  toggleThermography() {
    this.viz.thermal = !this.viz.thermal;
    this._syncVizUI();
    this.sound.playClick();
    this.showToast(this.viz.thermal ? 'サーモグラフィ温度表示: ON' : 'サーモグラフィ温度表示: OFF');
  }

  toggleVizPopover() {
    if (this.vizPopoverOpen) {
      this.closeVizPopover();
    } else {
      this.closeGravityPopover();
      this.closeWindPopover();
      this.closeSnapPopover();
      this.closeBoundsPopover();
      this.closeThemePopover();
      const btn = document.getElementById('btn-thermo');
      const pop = document.getElementById('viz-popover');
      const rect = btn.getBoundingClientRect();
      const left = Math.min(window.innerWidth - 276, Math.max(12, rect.left - 80));
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(rect.bottom + 8)}px`;
      pop.classList.remove('hidden');
      btn.setAttribute('aria-expanded', 'true');
      this.vizPopoverOpen = true;
      this._syncVizUI();
    }
  }

  closeVizPopover() {
    if (!this.vizPopoverOpen) return;
    document.getElementById('viz-popover').classList.add('hidden');
    document.getElementById('btn-thermo').setAttribute('aria-expanded', 'false');
    this.vizPopoverOpen = false;
  }

  _syncVizUI() {
    const btn = document.getElementById('btn-thermo');
    const lbl = document.getElementById('viz-label');
    const iconEl = document.getElementById('thermo-icon');
    const count = (this.viz.thermal ? 1 : 0) + (this.viz.wind ? 1 : 0) + (this.viz.voltage ? 1 : 0);

    if (btn) {
      btn.classList.remove('active', 'active-wind', 'active-volt', 'active-multi');
      if (count > 1) {
        btn.classList.add('active-multi');
      } else if (this.viz.thermal) {
        btn.classList.add('active');
      } else if (this.viz.wind) {
        btn.classList.add('active-wind');
      } else if (this.viz.voltage) {
        btn.classList.add('active-volt');
      }
    }
    if (lbl) {
      if (count > 1) lbl.textContent = `可視化 (${count})`;
      else if (this.viz.thermal) lbl.textContent = 'サーモ';
      else if (this.viz.wind) lbl.textContent = '風場';
      else if (this.viz.voltage) lbl.textContent = '電圧';
      else lbl.textContent = '可視化';
    }
    if (iconEl) {
      iconEl.innerHTML =
        count === 1 && this.viz.thermal
          ? ICONS.thermo
          : count === 1 && this.viz.wind
          ? ICONS.wind
          : ICONS.viz;
    }

    const syncTog = (id, on) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.toggle('on', on);
      el.textContent = on ? 'ON' : 'OFF';
    };
    syncTog('viz-thermal-toggle', this.viz.thermal);
    syncTog('viz-wind-toggle', this.viz.wind);
    syncTog('viz-voltage-toggle', this.viz.voltage);
  }

  toggleBoundsPopover() {
    if (this.boundsPopoverOpen) {
      this.closeBoundsPopover();
    } else {
      this.closeGravityPopover();
      this.closeWindPopover();
      this.closeSnapPopover();
      this.closeThemePopover();
      this.closeVizPopover();
      const btn = document.getElementById('btn-bounds');
      const pop = document.getElementById('bounds-popover');
      const rect = btn.getBoundingClientRect();
      const left = Math.min(window.innerWidth - 276, Math.max(12, rect.left - 60));
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(rect.bottom + 8)}px`;
      pop.classList.remove('hidden');
      btn.classList.add('active');
      btn.setAttribute('aria-expanded', 'true');
      this.boundsPopoverOpen = true;
      this._syncBoundsUI();
    }
  }

  closeBoundsPopover() {
    if (!this.boundsPopoverOpen) return;
    document.getElementById('bounds-popover').classList.add('hidden');
    document.getElementById('btn-bounds').setAttribute('aria-expanded', 'false');
    this.boundsPopoverOpen = false;
    this._syncBoundsUI();
  }

  applyWorldBounds(partialCfg = {}, recordUndo = true) {
    if (recordUndo) {
      this.pushUndoCheckpoint();
    }
    const nextState = computeWorldBoundsState(ARENA_W, ARENA_H, {
      ...(this.sim.worldBounds || DEFAULT_WORLD_BOUNDS),
      ...partialCfg,
    });
    // Remove ONLY old boundary bodies so user scene objects remain 100% untouched!
    const existing = Composite.allBodies(this.engine.world).filter((b) => b.sb?.isBoundary);
    for (let i = 0; i < existing.length; i++) {
      Composite.remove(this.engine.world, existing[i]);
    }
    this.sim.worldBounds = nextState;
    this.sim.boundaries = createArenaBoundaries(this.engine.world, ARENA_W, ARENA_H, nextState);
    this._syncBoundsUI();
  }

  _syncBoundsUI() {
    const wb = this.sim.worldBounds || computeWorldBoundsState(ARENA_W, ARENA_H, DEFAULT_WORLD_BOUNDS);
    const btn = document.getElementById('btn-bounds');
    const lbl = document.getElementById('bounds-label');
    const matched = BOUNDS_PRESETS.find(
      (p) =>
        p.cfg.floor === wb.floor &&
        p.cfg.ceiling === wb.ceiling &&
        p.cfg.leftWall === wb.leftWall &&
        p.cfg.rightWall === wb.rightWall
    );
    const isCustom = !matched || matched.id !== 'open';
    if (btn) btn.classList.toggle('active', this.boundsPopoverOpen || isCustom);
    if (lbl) {
      lbl.textContent = !wb.floor && !wb.ceiling && !wb.leftWall && !wb.rightWall
        ? '無境界'
        : wb.floor && wb.ceiling && wb.leftWall && wb.rightWall
        ? '密閉枠'
        : wb.leftWall && wb.rightWall && wb.floor && !wb.ceiling
        ? '水槽枠'
        : isCustom
        ? '枠カスタム'
        : '空間枠';
    }

    const setTog = (id, on) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.toggle('on', on);
      el.textContent = on ? 'ON' : 'OFF';
    };
    setTog('bounds-floor-toggle', wb.floor);
    setTog('bounds-ceiling-toggle', wb.ceiling);
    setTog('bounds-left-toggle', wb.leftWall);
    setTog('bounds-right-toggle', wb.rightWall);

    const wSl = document.getElementById('bounds-width-slider');
    const hSl = document.getElementById('bounds-height-slider');
    const wIn = document.getElementById('bounds-width-input');
    const hIn = document.getElementById('bounds-height-input');
    if (wSl) wSl.value = String(wb.boxWidth);
    if (hSl) hSl.value = String(wb.boxHeight);
    if (wIn && document.activeElement !== wIn) wIn.value = String(wb.boxWidth);
    if (hIn && document.activeElement !== hIn) hIn.value = String(wb.boxHeight);

    document.querySelectorAll('#bounds-presets .preset-chip').forEach((chip) => {
      chip.classList.toggle('active', Boolean(matched && chip.dataset.boundsId === matched.id));
    });
  }

  toggleThemePopover() {
    if (this.themePopoverOpen) {
      this.closeThemePopover();
    } else {
      this.closeGravityPopover();
      this.closeWindPopover();
      this.closeSnapPopover();
      this.closeBoundsPopover();
      this.closeVizPopover();
      const btn = document.getElementById('btn-theme');
      const pop = document.getElementById('theme-popover');
      const rect = btn.getBoundingClientRect();
      const left = Math.min(window.innerWidth - 276, Math.max(12, rect.left - 70));
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(rect.bottom + 8)}px`;
      pop.classList.remove('hidden');
      btn.classList.add('active');
      btn.setAttribute('aria-expanded', 'true');
      this.themePopoverOpen = true;
      this._syncThemeUI();
    }
  }

  closeThemePopover() {
    if (!this.themePopoverOpen) return;
    document.getElementById('theme-popover').classList.add('hidden');
    document.getElementById('btn-theme').setAttribute('aria-expanded', 'false');
    this.themePopoverOpen = false;
    this._syncThemeUI();
  }

  setWorldTheme(partial = {}, saveStorage = true) {
    this.worldTheme = normalizeWorldTheme({ ...this.worldTheme, ...partial });
    if (saveStorage) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(this.worldTheme));
      } catch {
        // Ignore storage errors
      }
    }
    this._syncThemeUI();
  }

  _syncThemeUI() {
    const cfg = this.worldTheme || normalizeWorldTheme(DEFAULT_WORLD_THEME);
    const theme = WORLD_THEMES[cfg.preset] || WORLD_THEMES.dark_lab;
    const isCustom =
      cfg.preset !== 'dark_lab' ||
      cfg.groundStyle !== 'auto' ||
      !cfg.showGrid ||
      Boolean(cfg.customBg) ||
      Boolean(cfg.customGround);

    const btn = document.getElementById('btn-theme');
    const lbl = document.getElementById('theme-label');
    if (btn) btn.classList.toggle('active', this.themePopoverOpen || isCustom);
    if (lbl) lbl.textContent = cfg.preset === 'dark_lab' && !isCustom ? 'テーマ' : theme.name;

    const gSel = document.getElementById('theme-ground-select');
    const gTog = document.getElementById('theme-grid-toggle');
    const bgIn = document.getElementById('theme-bg-color');
    const grIn = document.getElementById('theme-ground-color');
    if (gSel) gSel.value = cfg.groundStyle;
    if (gTog) {
      gTog.classList.toggle('on', cfg.showGrid);
      gTog.textContent = cfg.showGrid ? 'ON' : 'OFF';
    }
    if (bgIn && document.activeElement !== bgIn) bgIn.value = cfg.customBg || theme.sky[0];
    if (grIn && document.activeElement !== grIn) grIn.value = cfg.customGround || theme.ground[0];

    document.querySelectorAll('#theme-presets .preset-chip').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.themeId === cfg.preset);
    });
  }

  _pickPrimaryBody(bodies) {
    if (!bodies || bodies.length === 0) return null;
    return (
      bodies.find((b) => b.sb?.kind === 'carBody') ||
      bodies.find((b) => b.sb?.kind === 'ragdollPart' && b.sb?.partName === 'torso') ||
      bodies.find((b) => !b.isStatic) ||
      bodies[0]
    );
  }

  setFollowBody(body, notify = true) {
    const next = body && !body.sb?._removed && !body.sb?.isBoundary ? body : null;
    const prev = this.followBody;
    this.followBody = next;
    if (next !== prev) {
      this.followOffset = { x: 0, y: 0 };
    }
    this._syncFollowPill();
    if (this.selectedBodies.size > 0) this._renderInspector();
    if (this.settingsModalOpen && this.activeSettingsTab === 'sim') this._renderSettingsModal();
    if (notify) {
      if (next) {
        const modeLabel = this.followMode === 'exact' ? 'ぴったり' : '滑らか';
        this.showToast(
          `カメラ追従 ON (${modeLabel}): ${next.sb.label || '物体'}（ドラッグで相対位置調整 / F で解除）`
        );
      } else if (prev) {
        this.showToast('カメラ追従を解除しました');
      }
    }
  }

  setFollowMode(mode, notify = true) {
    const next = mode === 'smooth' ? 'smooth' : 'exact';
    this.followMode = next;
    try {
      localStorage.setItem(FOLLOW_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
    this._syncFollowPill();
    if (this.selectedBodies.size > 0) this._renderInspector();
    if (this.settingsModalOpen && this.activeSettingsTab === 'sim') this._renderSettingsModal();
    if (notify) {
      this.showToast(
        next === 'exact'
          ? 'カメラ追従方式: ぴったり追従（遅延なし）'
          : 'カメラ追従方式: 滑らか追従（緩急イージング）'
      );
    }
  }

  resetFollowOffset(notify = true) {
    this.followOffset = { x: 0, y: 0 };
    if (this.followBody && !this.followBody.sb?._removed) {
      this.renderer.camera.x = this.followBody.position.x;
      this.renderer.camera.y = this.followBody.position.y;
    }
    this._syncFollowPill();
    if (this.settingsModalOpen && this.activeSettingsTab === 'sim') this._renderSettingsModal();
    if (notify) {
      this.showToast('追従カメラの相対オフセットを中央に戻しました');
    }
  }

  toggleFollowSelected() {
    if (this.followBody) {
      this.setFollowBody(null, true);
      return;
    }
    const target = this._pickPrimaryBody([...this.selectedBodies]);
    if (!target) {
      this.showToast('カメラ追従する物体を先に選択してください');
      return;
    }
    this.setFollowBody(target, true);
  }

  _syncFollowPill() {
    const pill = document.getElementById('follow-pill');
    const lbl = document.getElementById('follow-pill-label');
    const modeBtn = document.getElementById('btn-follow-mode');
    const centerBtn = document.getElementById('btn-follow-center');
    if (!pill || !lbl) return;
    if (this.followBody && !this.followBody.sb?._removed) {
      const topBar = document.querySelector('.top-bar');
      if (topBar) {
        pill.style.top = `${Math.round(topBar.getBoundingClientRect().bottom + 10)}px`;
      }
      lbl.textContent = `追従中: ${this.followBody.sb.label || '物体'}`;
      if (modeBtn) {
        modeBtn.textContent = this.followMode === 'exact' ? 'ぴったり' : '滑らか';
        modeBtn.classList.toggle('exact', this.followMode === 'exact');
      }
      if (centerBtn) {
        const hasOffset = Math.hypot(this.followOffset.x, this.followOffset.y) > 4;
        centerBtn.classList.toggle('hidden', !hasOffset);
      }
      pill.classList.remove('hidden');
    } else {
      pill.classList.add('hidden');
    }
  }

  _syncVfxButton() {
    const btn = document.getElementById('btn-vfx');
    const lbl = document.getElementById('vfx-label');
    if (!btn || !lbl) return;
    const fx = this.vfx.fxLevel;
    lbl.textContent = fx === 'minimal' ? '演出:最小' : fx === 'low' ? '演出:控えめ' : '演出:標準';
    btn.classList.toggle('active', fx !== 'normal');
  }

  setTimeScale(val, toast = false) {
    const clamped = Math.round(Math.min(2.0, Math.max(0.05, Number(val) || 1.0)) * 20) / 20;
    this.timeScale = clamped;
    const speedSlider = document.getElementById('speed-slider');
    const speedBadge = document.getElementById('btn-speed-reset');
    if (speedSlider) speedSlider.value = clamped.toFixed(2);
    if (speedBadge) speedBadge.textContent = `${clamped.toFixed(2)}x`;
    if (toast) this.showToast(`再生速度: ${clamped.toFixed(2)}x（120Hz固定ステップ）`);
  }

  setVfxLevel(level, toast = true) {
    const valid = ['normal', 'low', 'minimal'].includes(level) ? level : 'normal';
    this.vfx.setFxLevel(valid);
    try {
      localStorage.setItem('kinetic_lab_vfx_level_v1', valid);
    } catch {
      // Ignore storage errors
    }
    this._syncVfxButton();
    if (toast) {
      const desc =
        valid === 'minimal'
          ? '演出: 最小（構造・回路の見やすさ最優先）'
          : valid === 'low'
          ? '演出: 控えめ（パーティクル・光を軽減）'
          : '演出: 標準';
      this.showToast(desc);
    }
  }

  cycleVfxLevel() {
    const order = ['normal', 'low', 'minimal'];
    const next = order[(order.indexOf(this.vfx.fxLevel) + 1) % order.length];
    this.sound.playClick();
    this.setVfxLevel(next, true);
  }

  setFluidCap(limit, notify = true) {
    const isUnlimited = limit === Infinity || limit === 'unlimited' || Number(limit) <= 0;
    const applied = isUnlimited
      ? this.water.setMaxParticles(Infinity)
      : this.water.setMaxParticles(Math.max(500, Math.min(200000, Math.round(Number(limit) || 12000))));
    try {
      localStorage.setItem(FLUID_CAP_STORAGE_KEY, applied === Infinity ? 'unlimited' : String(applied));
    } catch {
      // Ignore storage errors
    }
    if (this.settingsModalOpen) this._renderSettingsModal();
    if (notify) {
      this.showToast(
        applied === Infinity
          ? '液体粒子上限: 上限なしモード（大量放出時の負荷にご注意ください）'
          : `液体粒子上限: ${applied.toLocaleString()}粒`
      );
    }
    return applied;
  }

  openSettingsModal(tab = null) {
    this.closeGravityPopover();
    this.closeWindPopover();
    this.closeSnapPopover();
    this.closeBoundsPopover();
    this.closeThemePopover();
    this.closeVizPopover();
    if (tab && ['env', 'sim', 'view', 'project'].includes(tab)) {
      this.activeSettingsTab = tab;
    }
    this.settingsModalOpen = true;
    const modal = document.getElementById('settings-modal');
    const btn = document.getElementById('btn-settings');
    if (modal) modal.classList.remove('hidden');
    if (btn) btn.classList.add('active');
    this._renderSettingsModal();
  }

  closeSettingsModal() {
    if (!this.settingsModalOpen) return;
    this.settingsModalOpen = false;
    const modal = document.getElementById('settings-modal');
    const btn = document.getElementById('btn-settings');
    if (modal) modal.classList.add('hidden');
    if (btn) btn.classList.remove('active');
  }

  openUnlimitedFluidModal() {
    this.unlimitedModalOpen = true;
    const modal = document.getElementById('unlimited-fluid-modal');
    if (modal) modal.classList.remove('hidden');
  }

  closeUnlimitedFluidModal() {
    if (!this.unlimitedModalOpen) return;
    this.unlimitedModalOpen = false;
    const modal = document.getElementById('unlimited-fluid-modal');
    if (modal) modal.classList.add('hidden');
  }

  _syncSettingsFluidBadge() {
    const badge = document.getElementById('settings-fluid-badge');
    if (!badge) return;
    const cur = this.water.count;
    const max = this.water.maxParticles;
    const unlimited = !Number.isFinite(max);
    badge.className = `settings-cap-badge${unlimited ? ' unlimited' : ''}`;
    badge.textContent = unlimited
      ? `現在 ${cur.toLocaleString()}粒 / 上限なし`
      : `現在 ${cur.toLocaleString()}粒 / 上限 ${max.toLocaleString()}粒`;
  }

  _renderSettingsModal() {
    const body = document.getElementById('settings-body');
    if (!body) return;
    document.querySelectorAll('.settings-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.stab === this.activeSettingsTab);
    });
    body.innerHTML = '';

    const makeCard = (title, noteText = '', badgeEl = null) => {
      const card = document.createElement('section');
      card.className = 'settings-card';
      const head = document.createElement('div');
      head.className = 'settings-card-head';
      const t = document.createElement('span');
      t.className = 'settings-card-title';
      t.textContent = title;
      head.appendChild(t);
      if (badgeEl) {
        head.appendChild(badgeEl);
      } else if (noteText) {
        const n = document.createElement('span');
        n.className = 'settings-card-note';
        n.textContent = noteText;
        head.appendChild(n);
      }
      card.appendChild(head);
      body.appendChild(card);
      return card;
    };

    const makeChip = (label, active, onClick, extraClass = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `sub-chip${active ? ' active' : ''}${extraClass ? ` ${extraClass}` : ''}`;
      b.textContent = label;
      b.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        onClick();
      });
      return b;
    };

    const makeToggleRow = (parent, label, isOn, onClick) => {
      const row = document.createElement('div');
      row.className = 'insp-row-inline';
      row.innerHTML = `<span class="insp-label">${label}</span>`;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `insp-toggle${isOn ? ' on' : ''}`;
      b.textContent = isOn ? 'ON' : 'OFF';
      b.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        onClick();
      });
      row.appendChild(b);
      parent.appendChild(row);
    };

    const makeSliderRow = (parent, label, min, max, step, value, unit, onInput) => {
      const row = document.createElement('div');
      row.className = 'insp-row';
      const head = document.createElement('div');
      head.className = 'insp-label';
      const lblEl = document.createElement('span');
      lblEl.textContent = label;
      const valEl = document.createElement('span');
      valEl.className = 'settings-card-note';
      valEl.textContent = `${value}${unit}`;
      head.appendChild(lblEl);
      head.appendChild(valEl);
      const sl = document.createElement('input');
      sl.type = 'range';
      sl.className = 'insp-range';
      sl.min = String(min);
      sl.max = String(max);
      sl.step = String(step);
      sl.value = String(value);
      sl.addEventListener('input', () => {
        const v = parseFloat(sl.value);
        valEl.textContent = onInput(v);
      });
      row.appendChild(head);
      row.appendChild(sl);
      parent.appendChild(row);
    };

    if (this.activeSettingsTab === 'env') {
      // 1. Gravity
      const gx = this.engine.gravity.x;
      const gy = this.engine.gravity.y;
      const gCard = makeCard('重力設定', `X ${gx.toFixed(2)}G / Y ${gy.toFixed(2)}G`);
      const gRow = document.createElement('div');
      gRow.className = 'settings-chip-row';
      for (const p of GRAVITY_PRESETS) {
        const active = Math.abs(gx - p.x) < 0.02 && Math.abs(gy - p.y) < 0.02;
        gRow.appendChild(
          makeChip(`${p.label} (${p.sub})`, active, () => {
            this.pushUndoCheckpoint();
            this.setGravity(p.x, p.y);
            this._renderSettingsModal();
          })
        );
      }
      gCard.appendChild(gRow);
      makeSliderRow(gCard, '上下重力 (Y)', -2.5, 3.0, 0.05, gy.toFixed(2), 'G', (v) => {
        this.setGravity(this.engine.gravity.x, v);
        return `${v.toFixed(2)}G`;
      });
      makeSliderRow(gCard, '横重力 (X)', -2.0, 2.0, 0.05, gx.toFixed(2), 'G', (v) => {
        this.setGravity(v, this.engine.gravity.y);
        return `${v.toFixed(2)}G`;
      });

      // 2. Wind & Air Drag
      const w = this.wind;
      const wCard = makeCard('風・空気抵抗', `風速 ${Math.round(w.speed)} · ${Math.round(w.angleDeg)}°`);
      const wRow = document.createElement('div');
      wRow.className = 'settings-chip-row';
      for (const wp of WIND_PRESETS) {
        const active =
          Math.abs(w.speed - wp.speed) < 5 && (wp.speed === 0 || Math.abs(w.angleDeg - wp.angleDeg) < 5);
        wRow.appendChild(
          makeChip(wp.label, active, () => {
            this.pushUndoCheckpoint();
            w.speed = wp.speed;
            w.angleDeg = wp.angleDeg;
            w.turbulence = wp.turbulence ?? w.turbulence;
            this._syncWindUI();
            this._renderSettingsModal();
          })
        );
      }
      wCard.appendChild(wRow);
      makeSliderRow(wCard, '風速', 0, 1200, 20, Math.round(w.speed), '', (v) => {
        w.speed = v;
        this._syncWindUI();
        return `${Math.round(v)}`;
      });
      makeSliderRow(wCard, '風向', -180, 180, 15, Math.round(w.angleDeg), '°', (v) => {
        w.angleDeg = v;
        this._syncWindUI();
        return `${Math.round(v)}°`;
      });
      makeToggleRow(wCard, '空気抵抗 (空力・揚力)', w.airDragEnabled, () => {
        w.airDragEnabled = !w.airDragEnabled;
        this._syncWindUI();
        this._renderSettingsModal();
      });
      makeToggleRow(wCard, '風線パーティクル表示', w.showWindLines, () => {
        w.showWindLines = !w.showWindLines;
        this._syncWindUI();
        this._renderSettingsModal();
      });

      // 3. World Bounds
      const wb = this.sim.worldBounds || computeWorldBoundsState(ARENA_W, ARENA_H, DEFAULT_WORLD_BOUNDS);
      const bCard = makeCard('空間枠 (地面・壁・天井)');
      const bRow = document.createElement('div');
      bRow.className = 'settings-chip-row';
      for (const bp of BOUNDS_PRESETS) {
        const active =
          bp.cfg.floor === wb.floor &&
          bp.cfg.ceiling === wb.ceiling &&
          bp.cfg.leftWall === wb.leftWall &&
          bp.cfg.rightWall === wb.rightWall;
        bRow.appendChild(
          makeChip(bp.label, active, () => {
            this.applyWorldBounds(bp.cfg, true);
            this._renderSettingsModal();
          })
        );
      }
      bCard.appendChild(bRow);
      makeToggleRow(bCard, '無限地面 (床)', wb.floor, () => {
        this.applyWorldBounds({ floor: !wb.floor }, true);
        this._renderSettingsModal();
      });
      makeToggleRow(bCard, '天井', wb.ceiling, () => {
        this.applyWorldBounds({ ceiling: !wb.ceiling }, true);
        this._renderSettingsModal();
      });
      makeToggleRow(bCard, '左の壁', wb.leftWall, () => {
        this.applyWorldBounds({ leftWall: !wb.leftWall }, true);
        this._renderSettingsModal();
      });
      makeToggleRow(bCard, '右の壁', wb.rightWall, () => {
        this.applyWorldBounds({ rightWall: !wb.rightWall }, true);
        this._renderSettingsModal();
      });

      // 4. World Theme
      const tCard = makeCard('背景・地面テーマ');
      const tRow = document.createElement('div');
      tRow.className = 'settings-chip-row';
      for (const th of WORLD_THEME_LIST) {
        tRow.appendChild(
          makeChip(th.name, this.worldTheme.preset === th.id, () => {
            this.setWorldTheme({ preset: th.id, groundStyle: 'auto', customBg: '', customGround: '' });
            this._renderSettingsModal();
          })
        );
      }
      tCard.appendChild(tRow);
      makeToggleRow(tCard, '背景グリッド表示', this.worldTheme.showGrid, () => {
        this.setWorldTheme({ showGrid: !this.worldTheme.showGrid });
        this._renderSettingsModal();
      });
      return;
    }

    if (this.activeSettingsTab === 'sim') {
      // 1. Playback & Speed
      const sCard = makeCard('再生・シミュレーション速度', '120Hz 固定物理ステップ');
      const sBtns = document.createElement('div');
      sBtns.className = 'settings-chip-row';
      sBtns.appendChild(
        makeChip(this.paused ? '再生を再開 (Space)' : '一時停止する (Space)', !this.paused, () => {
          this.togglePause();
          this._renderSettingsModal();
        })
      );
      sBtns.appendChild(
        makeChip('1ステップ進める (.)', false, () => {
          this.stepOnce();
        })
      );
      sBtns.appendChild(
        makeChip('1.00x 標準速度に戻す', Math.abs(this.timeScale - 1.0) < 0.01, () => {
          this.setTimeScale(1.0, true);
          this._renderSettingsModal();
        })
      );
      sCard.appendChild(sBtns);
      makeSliderRow(sCard, '再生速度', 0.05, 2.0, 0.05, this.timeScale.toFixed(2), 'x', (v) => {
        this.setTimeScale(v, false);
        return `${this.timeScale.toFixed(2)}x`;
      });

      // 2. Fluid Particle Cap (Presets + Custom + Unlimited with Warning Dialog!)
      const badge = document.createElement('span');
      badge.id = 'settings-fluid-badge';
      const fCard = makeCard('液体粒子の上限量 (水・油・マグマ・酸・溶融金属)', '', badge);
      this._syncSettingsFluidBadge();

      const isUnlimited = !Number.isFinite(this.water.maxParticles);
      const capRow = document.createElement('div');
      capRow.className = 'settings-chip-row';
      for (const capVal of FLUID_CAP_PRESETS) {
        const label = capVal === 12000 ? '12,000粒 (標準)' : `${capVal.toLocaleString()}粒`;
        capRow.appendChild(
          makeChip(label, !isUnlimited && this.water.maxParticles === capVal, () => {
            this.setFluidCap(capVal, true);
          })
        );
      }
      const unlimBtn = document.createElement('button');
      unlimBtn.id = 'btn-settings-unlimited';
      unlimBtn.type = 'button';
      unlimBtn.className = `ctrl-btn danger${isUnlimited ? ' active' : ''}`;
      unlimBtn.textContent = isUnlimited ? '上限なし (有効中)' : '上限なし (警告あり)';
      unlimBtn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        if (isUnlimited) {
          this.showToast('現在「上限なしモード」が有効です（上の数値で上限を戻せます）');
        } else {
          this.openUnlimitedFluidModal();
        }
      });
      capRow.appendChild(unlimBtn);
      fCard.appendChild(capRow);

      const customRow = document.createElement('div');
      customRow.className = 'insp-row-inline';
      customRow.innerHTML = '<span class="insp-label">カスタム上限数 (500〜200,000)</span>';
      const customGrp = document.createElement('div');
      customGrp.style.display = 'flex';
      customGrp.style.alignItems = 'center';
      customGrp.style.gap = '6px';
      const capInput = document.createElement('input');
      capInput.id = 'settings-fluid-cap-input';
      capInput.type = 'number';
      capInput.className = 'range-num-input';
      capInput.style.width = '84px';
      capInput.min = '500';
      capInput.max = '200000';
      capInput.step = '500';
      capInput.value = isUnlimited ? '12000' : String(this.water.maxParticles);
      const applyCapBtn = document.createElement('button');
      applyCapBtn.type = 'button';
      applyCapBtn.className = 'sub-chip';
      applyCapBtn.textContent = '適用';
      applyCapBtn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        const v = parseInt(capInput.value, 10);
        if (Number.isFinite(v) && v >= 500) {
          this.setFluidCap(v, true);
        } else {
          this.showToast('500以上の数値を入力してください');
        }
      });
      customGrp.appendChild(capInput);
      customGrp.appendChild(applyCapBtn);
      customRow.appendChild(customGrp);
      fCard.appendChild(customRow);

      // 3. Camera Follow Mode & Relative Offset
      const followNote = this.followBody
        ? `追従中: ${this.followBody.sb?.label || '物体'} (相対 ${Math.round(this.followOffset.x)}, ${Math.round(this.followOffset.y)})`
        : '追従なし（物体を選択して F で追従）';
      const cCard = makeCard('カメラ追従設定', followNote);
      const cRow = document.createElement('div');
      cRow.className = 'settings-chip-row';
      cRow.appendChild(
        makeChip('ぴったり追従（遅延なし）', this.followMode === 'exact', () => {
          this.setFollowMode('exact', true);
        })
      );
      cRow.appendChild(
        makeChip('滑らか追従（緩急あり）', this.followMode === 'smooth', () => {
          this.setFollowMode('smooth', true);
        })
      );
      if (this.followBody) {
        cRow.appendChild(
          makeChip('相対位置を中央戻し', false, () => {
            this.resetFollowOffset(true);
          })
        );
        cRow.appendChild(
          makeChip('追従を解除 (F)', false, () => {
            this.setFollowBody(null, true);
          })
        );
      }
      cCard.appendChild(cRow);
      return;
    }

    if (this.activeSettingsTab === 'view') {
      // 1. Multi-Visualization Overlays
      const vCard = makeCard('可視化オーバーレイ (重ね表示可)');
      makeToggleRow(vCard, '温度・サーモグラフィ (T)', this.viz.thermal, () => {
        this.viz.thermal = !this.viz.thermal;
        this._syncVizUI();
        this._renderSettingsModal();
      });
      makeToggleRow(vCard, '風場ベクトル表示', this.viz.wind, () => {
        this.viz.wind = !this.viz.wind;
        this._syncVizUI();
        this._renderSettingsModal();
      });
      makeToggleRow(vCard, '電圧・回路マップ', this.viz.voltage, () => {
        this.viz.voltage = !this.viz.voltage;
        this._syncVizUI();
        this._renderSettingsModal();
      });
      const vOffRow = document.createElement('div');
      vOffRow.className = 'settings-chip-row';
      vOffRow.appendChild(
        makeChip('可視化をすべて OFF', !this.viz.thermal && !this.viz.wind && !this.viz.voltage, () => {
          this.viz.thermal = false;
          this.viz.wind = false;
          this.viz.voltage = false;
          this._syncVizUI();
          this._renderSettingsModal();
        })
      );
      vCard.appendChild(vOffRow);

      // 2. Grid Snap
      const snCard = makeCard('グリッドスナップ', `${this.gridStep}px`);
      makeToggleRow(snCard, 'スナップ有効 (G)', this.snapEnabled, () => {
        this.toggleSnap();
        this._renderSettingsModal();
      });
      const snRow = document.createElement('div');
      snRow.className = 'settings-chip-row';
      for (const px of SNAP_PRESETS) {
        snRow.appendChild(
          makeChip(`${px}px`, this.gridStep === px, () => {
            this.setGridStep(px, true);
            this._renderSettingsModal();
          })
        );
      }
      snCard.appendChild(snRow);

      // 3. VFX & Sound
      const fxCard = makeCard('演出・サウンド');
      const fxRow = document.createElement('div');
      fxRow.className = 'settings-chip-row';
      for (const [lvl, lbl] of [
        ['normal', '演出: 標準'],
        ['low', '演出: 控えめ'],
        ['minimal', '演出: 最小'],
      ]) {
        fxRow.appendChild(
          makeChip(lbl, this.vfx.fxLevel === lvl, () => {
            this.setVfxLevel(lvl, true);
            this._renderSettingsModal();
          })
        );
      }
      fxCard.appendChild(fxRow);
      makeToggleRow(fxCard, '効果音 (Web Audio)', !this.sound.muted, () => {
        const nextMuted = !this.sound.muted;
        this.sound.setMuted(nextMuted);
        const btnMute = document.getElementById('btn-mute');
        if (btnMute) btnMute.innerHTML = nextMuted ? ICONS.soundOff : ICONS.soundOn;
        this._renderSettingsModal();
      });
      return;
    }

    // 'project' tab
    const pCard = makeCard('シーン / プリセット');
    const pRow = document.createElement('div');
    pRow.style.display = 'flex';
    pRow.style.gap = '8px';
    pRow.style.flexWrap = 'wrap';
    const sel = document.createElement('select');
    sel.className = 'preset-select';
    sel.style.flex = '1';
    sel.style.minWidth = '180px';
    for (const pr of PRESETS) {
      const opt = document.createElement('option');
      opt.value = pr.id;
      opt.textContent = pr.name;
      sel.appendChild(opt);
    }
    sel.value = this.currentPreset;
    sel.addEventListener('change', () => {
      this.sound.unlock();
      this.sound.playClick();
      const topSel = document.getElementById('preset-select');
      if (topSel) topSel.value = sel.value;
      this.loadStage(sel.value, true);
      this.closeSettingsModal();
    });
    const reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.className = 'ctrl-btn';
    reloadBtn.textContent = '初期状態からやり直す (R)';
    reloadBtn.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.playClick();
      this.reloadCurrentScene();
      this.closeSettingsModal();
    });
    pRow.appendChild(sel);
    pRow.appendChild(reloadBtn);
    pCard.appendChild(pRow);

    const ioCard = makeCard('保存・読込 / 履歴');
    const ioGrid = document.createElement('div');
    ioGrid.className = 'settings-btn-grid';
    const makeActionBtn = (label, onClick, extraClass = '', disabled = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ctrl-btn${extraClass ? ` ${extraClass}` : ''}`;
      b.textContent = label;
      b.disabled = disabled;
      b.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        onClick();
      });
      return b;
    };
    ioGrid.appendChild(
      makeActionBtn('JSON 保存 (Ctrl+S)', () => {
        this.exportSceneJSON();
      })
    );
    ioGrid.appendChild(
      makeActionBtn('JSON 読込 (Ctrl+O)', () => {
        const fi = document.getElementById('file-load-json');
        if (fi) {
          fi.value = '';
          fi.click();
        }
        this.closeSettingsModal();
      })
    );
    ioGrid.appendChild(
      makeActionBtn(
        '元に戻す (Ctrl+Z)',
        () => {
          this.performUndo();
          this._renderSettingsModal();
        },
        '',
        !this.history.canUndo
      )
    );
    ioGrid.appendChild(
      makeActionBtn(
        'やり直す (Ctrl+Y)',
        () => {
          this.performRedo();
          this._renderSettingsModal();
        },
        '',
        !this.history.canRedo
      )
    );
    ioCard.appendChild(ioGrid);

    const clCard = makeCard('整理・リセット');
    const clGrid = document.createElement('div');
    clGrid.className = 'settings-btn-grid';
    clGrid.appendChild(
      makeActionBtn(`液体を全消去 (${this.water.count.toLocaleString()}粒)`, () => {
        const removed = this.water.count;
        if (removed > 0) {
          this.pushUndoCheckpoint();
          this.water.clear();
          if (this.selectedFluids.size > 0) {
            this.selectedFluids.clear();
            this._renderInspector();
          }
        }
        this.showToast(removed > 0 ? `液体粒子を全消去しました（${removed}粒）` : '消去する液体はありません');
        this._renderSettingsModal();
      })
    );
    clGrid.appendChild(
      makeActionBtn('視点を中央に戻す', () => {
        this.resetCamera();
        this.closeSettingsModal();
      })
    );
    clGrid.appendChild(
      makeActionBtn(
        'キャンバス全消去',
        () => {
          this.loadStage('empty', true);
          const topSel = document.getElementById('preset-select');
          if (topSel) topSel.value = 'empty';
          this.closeSettingsModal();
        },
        'danger'
      )
    );
    clCard.appendChild(clGrid);
  }

  _findGeneratorSnapTarget(pt) {
    if (this.activeTool !== 'battery' || this.toolOpts.batteryMode !== 'generator') return null;

    // 1. Check existing Axle Pins (c.sb.kind === 'pin') FIRST for crisp dead-center snap on ANY pinned rotor!
    const constraints = Composite.allConstraints(this.engine.world);
    const pinSnapRadius = Math.max(24, 34 / Math.max(0.45, this.renderer.camera.zoom));
    let bestPin = null;
    let bestPinDist = pinSnapRadius;
    for (let i = 0; i < constraints.length; i++) {
      const c = constraints[i];
      if (c._sbRemoved || c.sb?.kind !== 'pin') continue;
      const pinPt = Constraint.pointBWorld(c) || Constraint.pointAWorld(c);
      if (!pinPt) continue;
      const rotor =
        (c.bodyB && !c.bodyB.isStatic && !c.bodyB.sb?._removed && c.bodyB) ||
        (c.bodyA && !c.bodyA.isStatic && !c.bodyA.sb?._removed && c.bodyA) ||
        null;
      if (!rotor) continue;
      const d = Math.hypot(pt.x - pinPt.x, pt.y - pinPt.y);
      if (d <= bestPinDist) {
        bestPinDist = d;
        const r = Math.max(15, Math.min(26, Math.round((rotor.sb?.coreRadius || rotor.sb?.radius || 32) * 0.52)));
        bestPin = { body: rotor, pt: { x: pinPt.x, y: pinPt.y }, radius: r, kind: 'pin' };
      }
    }
    if (bestPin) return bestPin;

    // 2. Fallback: Center-snap to Gear / Wheel bodies
    const all = Composite.allBodies(this.engine.world);
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < all.length; i++) {
      const b = all[i];
      const sb = b.sb;
      if (!sb || sb._removed || sb.isBoundary) continue;
      if (sb.kind !== 'gear' && sb.kind !== 'wheel') continue;
      const r = sb.radius || 36;
      const d = Math.hypot(pt.x - b.position.x, pt.y - b.position.y);
      if (d <= r * 1.05 && d < bestDist) {
        bestDist = d;
        const genR = Math.max(15, Math.min(28, Math.round((sb.coreRadius || sb.radius || 28) * 0.56)));
        best = { body: b, pt: { x: b.position.x, y: b.position.y }, radius: genR, kind: sb.kind };
      }
    }
    return best;
  }

  togglePause() {
    const wasPaused = this.paused;
    this.paused = !this.paused;
    if (this.paused) {
      this.sim.clearKeys();
      this._updateControlsHUDPressed();
    } else if (wasPaused && this.editedWhilePaused && this._hasWorldContent()) {
      // Algodoo-style pre-run checkpoint: pressing Ctrl+Z after running a newly edited setup
      // rewinds cleanly to the exact design state right before Play!
      this.history.push(this._captureSnapshot());
      this.editedWhilePaused = false;
      this._syncHistoryButtons();
    }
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
    if (this.followBody) {
      this.setFollowBody(null, false);
    }
    const vw = this.canvas.clientWidth || window.innerWidth;
    const vh = this.canvas.clientHeight || window.innerHeight;
    const usableH = Math.max(360, vh - 190);
    const fitZoom = Math.min(1.0, Math.min(vw / (ARENA_W * 0.98), usableH / (ARENA_H * 0.92)));
    this.renderer.camera.x = ARENA_W / 2;
    this.renderer.camera.y = ARENA_H / 2 + 78;
    this.renderer.camera.zoom = Math.max(0.52, fitZoom);
  }

  _hasWorldContent() {
    if (this.water.count > 0) return true;
    if (this.electric.wires.length > 0) return true;
    for (const b of Composite.allBodies(this.engine.world)) {
      if (b.sb && !b.sb.isBoundary && b.sb.kind !== 'ground' && !b.sb._removed) return true;
    }
    for (const c of Composite.allConstraints(this.engine.world)) {
      if (c.sb && !c._sbRemoved) return true;
    }
    return false;
  }

  _captureSnapshot() {
    return serializeScene(this.engine, this.water, {
      camera: this.renderer.camera,
      electric: this.electric,
      wind: this.wind,
      worldBounds: this.sim.worldBounds,
      worldTheme: this.worldTheme,
    });
  }

  pushUndoCheckpoint() {
    this.history.push(this._captureSnapshot());
    if (this.paused) {
      this.editedWhilePaused = true;
    }
    this._syncHistoryButtons();
  }

  _syncHistoryButtons() {
    const undoBtn = document.getElementById('btn-undo');
    const redoBtn = document.getElementById('btn-redo');
    if (undoBtn) undoBtn.disabled = !this.history.canUndo;
    if (redoBtn) redoBtn.disabled = !this.history.canRedo;
  }

  _restoreSnapshot(snapshot, preserveSelection = true) {
    if (!snapshot) return null;
    const prevSelectedIds = new Set();
    if (preserveSelection) {
      for (const b of this.selectedBodies) {
        if (b?.sb?.id) prevSelectedIds.add(b.sb.id);
      }
    }

    const prevFollowId = this.followBody?.sb?.id || null;
    this._cancelKeyRecording();
    this._releaseGrab();
    this.selectedConstraint = null;
    this.selectedWire = null;
    this.selectedFluids.clear();
    this.selectedBodies.clear();
    this.selectedBody = null;
    this.followBody = null;
    this.followOffset = { x: 0, y: 0 };
    this.accumulator = 0;
    this.vfx.clear();

    const res = deserializeScene(
      snapshot,
      this.engine,
      this.sim,
      this.water,
      ARENA_W,
      ARENA_H
    );

    if (prevFollowId && res.idToBody.has(prevFollowId)) {
      this.followBody = res.idToBody.get(prevFollowId);
    }
    this._syncFollowPill();

    if (preserveSelection && prevSelectedIds.size > 0) {
      const restored = [];
      for (const id of prevSelectedIds) {
        const found = res.idToBody.get(id);
        if (found) restored.push(found);
      }
      if (restored.length > 0) {
        this.selectBodies(restored);
      } else {
        this._renderInspector();
      }
    } else {
      this._renderInspector();
    }

    if (res.worldTheme) {
      this.setWorldTheme(res.worldTheme, false);
    }

    this._syncGravityUI();
    this._syncWindUI();
    this._syncBoundsUI();
    this._syncThemeUI();
    this._updateHUD();
    this._renderControlsHUD();
    this._syncHistoryButtons();
    return res;
  }

  performUndo() {
    if (!this.history.canUndo) {
      this.showToast('これ以上元に戻せません');
      return;
    }
    const current = this._captureSnapshot();
    const prev = this.history.undo(current);
    if (!prev) return;
    this._restoreSnapshot(prev, true);
    if (this.paused) this.editedWhilePaused = false;
    this.sound.playClick();
    this.showToast(`元に戻しました（残り履歴 ${this.history.undoStack.length}）`);
  }

  performRedo() {
    if (!this.history.canRedo) {
      this.showToast('やり直す操作はありません');
      return;
    }
    const current = this._captureSnapshot();
    const next = this.history.redo(current);
    if (!next) return;
    this._restoreSnapshot(next, true);
    if (this.paused) this.editedWhilePaused = true;
    this.sound.playClick();
    this.showToast('やり直しました');
  }

  selectAllBodies() {
    const all = Composite.allBodies(this.engine.world).filter(
      (b) => b.sb && !b.sb.isBoundary && b.sb.kind !== 'ground' && !b.sb._removed
    );
    if (all.length === 0) {
      this.showToast('選択できる物体がありません');
      return;
    }
    this.selectBodies(all);
    this.sound.playClick();
    this.showToast(`全選択: ${all.length}個の物体を選択しました`);
  }

  exportSceneJSON() {
    const data = this._captureSnapshot();
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const filename = `kinetic-lab-${stamp}.json`;
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.sound.playClick();
    this.showToast(`JSON保存: ${filename}（物体 ${data.bodies.length} / 流体 ${data.fluids.length}）`);
    return { filename, data };
  }

  importSceneJSONText(jsonText, sourceName = 'scene.json') {
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      this.showToast('読込エラー: JSONの形式が正しくありません');
      return false;
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.bodies)) {
      this.showToast('読込エラー: KINETIC LAB 2D のシーンデータではありません');
      return false;
    }

    if (this._hasWorldContent()) {
      this.pushUndoCheckpoint();
    }

    this._restoreSnapshot(parsed, false);
    if (
      parsed.camera &&
      Number.isFinite(parsed.camera.x) &&
      Number.isFinite(parsed.camera.y) &&
      Number.isFinite(parsed.camera.zoom)
    ) {
      this.renderer.camera.x = parsed.camera.x;
      this.renderer.camera.y = parsed.camera.y;
      this.renderer.camera.zoom = Math.min(2.8, Math.max(0.18, parsed.camera.zoom));
    }

    this.lastImportedJsonText = jsonText;
    this.lastImportedName = sourceName;
    this.editedWhilePaused = false;
    this.sound.playSpawn();
    this.showToast(
      `JSON読込完了: ${sourceName}（物体 ${parsed.bodies.length} / 流体 ${parsed.fluids?.length || 0}）`
    );
    return true;
  }

  async importSceneJSONFile(file) {
    if (!file) return false;
    try {
      const text = await file.text();
      return this.importSceneJSONText(text, file.name);
    } catch {
      this.showToast('読込エラー: ファイルを読み取れませんでした');
      return false;
    }
  }

  reloadCurrentScene() {
    if (this.lastImportedJsonText) {
      this.importSceneJSONText(this.lastImportedJsonText, this.lastImportedName || 'scene.json');
      return;
    }
    this.loadStage(this.currentPreset, true);
  }

  loadStage(presetId, notify = true) {
    if (notify && (this._hasWorldContent() || presetId !== 'empty')) {
      this.pushUndoCheckpoint();
    }
    this.lastImportedJsonText = null;
    this.lastImportedName = '';
    this.editedWhilePaused = false;
    this.currentPreset = presetId;
    this._cancelKeyRecording();
    this._releaseGrab();
    this.setFollowBody(null, false);
    this.selectBody(null);
    this.accumulator = 0;
    Composite.clear(this.engine.world, false);
    this.water.clear();
    this.electric.clear();
    this.wind.resetDefaults();
    this.vfx.clear();
    this.sim.clearKeys();
    this.sim.resetStats();

    this.sim.worldBounds = computeWorldBoundsState(ARENA_W, ARENA_H, DEFAULT_WORLD_BOUNDS);
    this.sim.boundaries = createArenaBoundaries(this.engine.world, ARENA_W, ARENA_H, this.sim.worldBounds);
    loadPreset(this.engine.world, presetId, ARENA_W, ARENA_H, this.water, this.electric, this.wind);
    this._syncGravityUI();
    this._syncWindUI();
    this._syncBoundsUI();
    this._syncThemeUI();
    this._updateHUD();
    this._renderControlsHUD();
    this._syncHistoryButtons();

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
    if (hits.length) {
      // Pick visually topmost body according to zIndex (tie-break by body id)
      let best = null;
      let bestZ = -Infinity;
      let bestId = -Infinity;
      for (let i = 0; i < hits.length; i++) {
        const root = hits[i].sbParent || hits[i].parent || hits[i];
        const z = root.sb?.zIndex || 0;
        const id = root.sb?.id || 0;
        if (z > bestZ || (z === bestZ && id >= bestId)) {
          best = root;
          bestZ = z;
          bestId = id;
        }
      }
      return best;
    }

    // Fallback: allow clicking the hollow open blade center of a 2-rail open-back fan when no solid body sits there
    let bestFan = null;
    let bestZ = -Infinity;
    for (let i = 0; i < all.length; i++) {
      const b = all[i];
      if (b.sb?.kind !== 'fan' || !b.sb.fanOpenBack) continue;
      const dx = point.x - b.position.x;
      const dy = point.y - b.position.y;
      const cos = Math.cos(-b.angle);
      const sin = Math.sin(-b.angle);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= (b.sb.w || 34) * 0.5 && Math.abs(ly) <= (b.sb.h || 88) * 0.5) {
        const z = b.sb.zIndex || 0;
        if (z >= bestZ) {
          bestZ = z;
          bestFan = b;
        }
      }
    }
    return bestFan;
  }

  _releaseGrab() {
    if (this.grabConstraint) {
      Composite.remove(this.engine.world, this.grabConstraint);
      this.grabConstraint = null;
    }
    this.pausedGrabBody = null;
    this.pausedGrabOffset = null;
    this.pausedGrabGroup = null;
    this.pausedMoveSnapshot = null;
    this.pausedMoveStartPos = null;
    this.liveGrabSnapshot = null;
    this.liveGrabStartPt = null;
    this.liveGrabCommitted = false;
  }

  _queryBodiesInRect(p1, p2) {
    const minX = Math.min(p1.x, p2.x);
    const maxX = Math.max(p1.x, p2.x);
    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);
    const result = [];
    for (const b of Composite.allBodies(this.engine.world)) {
      if (!b.sb || b.sb.isBoundary || b.sb._removed) continue;
      const bnd = b.bounds;
      if (bnd.max.x >= minX && bnd.min.x <= maxX && bnd.max.y >= minY && bnd.min.y <= maxY) {
        result.push(b);
      }
    }
    return result;
  }

  _bindInputs() {
    this._bindFavDragEvents();
    window.addEventListener('pointerdown', (e) => {
      if (this.recordingKey && !e.target.closest('.key-btn')) {
        this._cancelKeyRecording();
      }
    });
    window.addEventListener('blur', () => {
      this.shiftDown = false;
      this.sim.clearKeys();
      this._updateControlsHUDPressed();
    });
    window.addEventListener('keydown', (e) => {
      // 1-click keybind recorder takes top priority!
      if (this.recordingKey) {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === 'Escape') {
          this._cancelKeyRecording();
          this.showToast('キー割当をキャンセルしました');
          return;
        }
        const { onChange, isWorldEdit } = this.recordingKey;
        this.recordingKey = null;
        this.sound.unlock();
        this.sound.playAttach();
        if (isWorldEdit) this.pushUndoCheckpoint();
        onChange(e.code);
        this._renderControlsHUD();
        this.showToast(`キー設定: [${formatKeyCode(e.code)}]`);
        return;
      }

      if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
      if (e.key === 'Shift') this.shiftDown = true;

      // Ctrl / Cmd shortcuts (Undo, Redo, Save JSON, Open JSON, Select All)
      // Must intercept BEFORE bound gizmo keys so e.g. WASD cars never swallow Ctrl+S / Ctrl+A!
      if (e.ctrlKey || e.metaKey) {
        if (e.code === 'KeyZ') {
          e.preventDefault();
          this.sound.unlock();
          if (e.shiftKey) {
            this.performRedo();
          } else {
            this.performUndo();
          }
          return;
        }
        if (e.code === 'KeyY') {
          e.preventDefault();
          this.sound.unlock();
          this.performRedo();
          return;
        }
        if (e.code === 'KeyS') {
          e.preventDefault();
          this.sound.unlock();
          this.exportSceneJSON();
          return;
        }
        if (e.code === 'KeyO') {
          e.preventDefault();
          this.sound.unlock();
          const fi = document.getElementById('file-load-json');
          if (fi) {
            fi.value = '';
            fi.click();
          }
          return;
        }
        if (e.code === 'KeyA') {
          e.preventDefault();
          this.sound.unlock();
          this.selectAllBodies();
          return;
        }
        return;
      }

      // Shortcut conflict protection: while simulation is running, keys bound to scene gizmos
      // pilot the gizmos instead of triggering editor hotkeys (D/R/V/G/E/1-6/Space etc.)!
      if (!this.paused && this.sim.getBoundKeySummary().has(e.code)) {
        e.preventDefault();
        this.sound.unlock();
        this.sim.setKeyState(e.code, true);
        this._updateControlsHUDPressed();
        return;
      }

      if (e.code === 'Enter' && this.activeTool === 'polygon' && this.polyDraftPoints.length >= 3) {
        e.preventDefault();
        this.sound.unlock();
        this._commitPolygonDraft(this.polyDraftPoints);
        return;
      }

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
      } else if (e.key === 't' || e.key === 'T') {
        this.sound.unlock();
        this.toggleThermography();
      } else if (e.key === 'f' || e.key === 'F') {
        this.sound.unlock();
        this.toggleFollowSelected();
      } else if (e.key === 'd' || e.key === 'D') {
        this.sound.unlock();
        this.duplicateSelected();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (this.activeTool === 'polygon' && this.polyDraftPoints.length > 0) {
          e.preventDefault();
          this.polyDraftPoints.pop();
          this.sound.playClick();
          return;
        }
        if (
          this.selectedWire ||
          this.selectedConstraint ||
          this.selectedBodies.size > 0 ||
          this.selectedFluids.size > 0
        ) {
          e.preventDefault();
          this.deleteSelected();
        }
      } else if (e.key === 'Escape') {
        if (this.unlimitedModalOpen) {
          this.closeUnlimitedFluidModal();
          return;
        }
        if (this.settingsModalOpen) {
          this.closeSettingsModal();
          return;
        }
        if (this.polyDraftPoints.length > 0) {
          this.polyDraftPoints = [];
          this.sound.playClick();
          this.showToast('多角形作図をキャンセルしました');
          return;
        }
        this.closeGravityPopover();
        this.closeWindPopover();
        this.closeSnapPopover();
        this.closeBoundsPopover();
        this.closeThemePopover();
        this.closeVizPopover();
        this.selectBody(null);
      } else if (e.key === 'r' || e.key === 'R') {
        this.sound.unlock();
        this.reloadCurrentScene();
      } else if (e.key === 'v' || e.key === 'V' || e.key === 'q' || e.key === 'Q') {
        // Instant 1-key Select/Grab without losing current category tab!
        this.sound.unlock();
        this.selectTool('grab', false);
      } else if (e.key >= '1' && e.key <= '6') {
        const slotIdx = parseInt(e.key, 10) - 1;
        if (this.favorites[slotIdx]) {
          this.sound.unlock();
          this.selectTool(this.favorites[slotIdx], false);
        }
      } else if (e.key === 'e' || e.key === 'E') {
        this.sound.unlock();
        this.selectTool('erase', false);
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.key === 'Shift') this.shiftDown = false;
      if (this.sim.activeKeys.has(e.code)) {
        this.sim.setKeyState(e.code, false);
        this._updateControlsHUDPressed();
      }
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
        const zDx = before.x - after.x;
        const zDy = before.y - after.y;
        this.renderer.camera.x += zDx;
        this.renderer.camera.y += zDy;
        if (this.followBody && !this.followBody.sb?._removed) {
          this.followOffset.x += zDx;
          this.followOffset.y += zDy;
          this._syncFollowPill();
        }
      },
      { passive: false }
    );

    this.canvas.addEventListener('pointerdown', (e) => {
      this.sound.unlock();
      this.activePointerId = e.pointerId;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic/unsupported capture
      }
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const worldPt = this.renderer.screenToWorld(sx, sy);
      this.mouseWorld = worldPt;

      // Select / Grab tool: Rotate Handle knob takes top priority (even if Shift is already held for 15° snap!)
      if (e.button === 0 && this.activeTool === 'grab') {
        const rotHit = this._isPointOnRotateHandle(worldPt);
        if (rotHit) {
          const rotBodies = [...this.selectedBodies].filter(
            (b) => b?.sb && !b.sb._removed && !b.sb.isBoundary && b.sb.kind !== 'blackhole'
          );
          if (rotBodies.length > 0) {
            this.rotatingSelection = {
              bodies: rotBodies,
              pivot: { x: rotHit.pivot.x, y: rotHit.pivot.y },
              handleDist: rotHit.handleDist,
              startHandleAngle: rotHit.handleAngle,
              startMouseAngle: Math.atan2(worldPt.y - rotHit.pivot.y, worldPt.x - rotHit.pivot.x),
              startPrimaryAngle: rotBodies.length === 1 ? rotBodies[0].angle : 0,
              rawAccumDelta: 0,
              prevMouseAngle: Math.atan2(worldPt.y - rotHit.pivot.y, worldPt.x - rotHit.pivot.x),
              lastDelta: 0,
              undoSnapshot: this._captureSnapshot(),
            };
            this.canvas.style.cursor = 'grabbing';
            this.sound.playClick();
            return;
          }
        }
      }

      // Select / Grab tool + Shift + Left drag -> Box multi-selection marquee!
      if (e.button === 0 && this.shiftDown && this.activeTool === 'grab') {
        this.boxSelectStart = { x: worldPt.x, y: worldPt.y };
        this.boxSelectEnd = { x: worldPt.x, y: worldPt.y };
        this.canvas.style.cursor = 'crosshair';
        return;
      }

      // Middle click or (non-grab tool + Shift + Left click) -> Pan camera (except while snapping CAD polygon edges!)
      if (
        e.button === 1 ||
        (e.button === 0 && this.shiftDown && !(this.activeTool === 'polygon' && this.polyDraftPoints.length > 0))
      ) {
        this._startPan(sx, sy, false);
        return;
      }

      // Right click -> undo last vertex during CAD vertex polygon drawing, otherwise continuous erase!
      if (e.button === 2) {
        if (this.activeTool === 'polygon' && this.toolOpts.polyDrawMode === 'vertex' && this.polyDraftPoints.length > 0) {
          this.polyDraftPoints.pop();
          this.sound.playClick();
          return;
        }
        this.isRightErasing = true;
        this.canvas.style.cursor = 'not-allowed';
        this._eraseAt(worldPt);
        return;
      }

      if (e.button !== 0) return;

      // In Select/Grab tool: check clickable constraints & electrical wires FIRST, then bodies;
      // dragging on empty space pans the camera; clicking empty space deselects.
      if (this.activeTool === 'grab') {
        const hitConstraint = this._queryConstraintAt(worldPt);
        if (hitConstraint) {
          this.selectConstraint(hitConstraint);
          this.sound.playClick();
          return;
        }
        const wireHitR = 10 / Math.max(0.4, this.renderer.camera.zoom);
        const hitWire = this.electric.queryWireAt(worldPt, wireHitR);
        if (hitWire) {
          this.selectWire(hitWire);
          this.sound.playClick();
          return;
        }
        const target = this._queryBodyAt(worldPt, true);
        if (!target) {
          const fluidHitR = 15 / Math.max(0.4, this.renderer.camera.zoom);
          const hitFluid = this.water.queryParticleAt(worldPt.x, worldPt.y, fluidHitR);
          if (hitFluid) {
            if (!this.selectedFluids.has(hitFluid)) {
              this.selectFluids([hitFluid]);
            }
            this.fluidDragActive = true;
            this.fluidDragLastWorld = { x: worldPt.x, y: worldPt.y };
            this.fluidDragSnapshot = this._captureSnapshot();
            this.fluidDragMoved = false;
            this.canvas.style.cursor = 'grabbing';
            this.sound.playClick();
            return;
          }
          this._startPan(sx, sy, true);
          return;
        }
      }

      // Single-click tools (TNT, bomb, mine, boom[blast], pin, domino, car, ragdoll, blackhole):
      // drag pans camera smoothly; click without dragging triggers the tool at click point!
      // Exception: boom in 'attract' / 'repel' mode uses press-and-hold as a live cursor force field!
      if (
        PAN_ON_DRAG_TOOLS.has(this.activeTool) &&
        !(this.activeTool === 'boom' && this.toolOpts.boomMode !== 'blast')
      ) {
        this._startPan(sx, sy, false, this.activeTool, worldPt);
        return;
      }

      this.isPointerDown = true;
      this._onPrimaryDown(worldPt);
    });

    const hasActiveCanvasGesture = () =>
      Boolean(
        this.isPanning ||
          this.isPointerDown ||
          this.isRightErasing ||
          this.boxSelectStart ||
          this.rotatingSelection ||
          this.fluidDragActive ||
          this.grabConstraint ||
          this.pausedGrabBody ||
          this.pausedGrabGroup
      );

    const endPointer = (e) => {
      if (
        e &&
        e.pointerId !== undefined &&
        this.activePointerId !== null &&
        e.pointerId !== this.activePointerId
      ) {
        return;
      }
      if (this.activePointerId !== null) {
        try {
          if (this.canvas.hasPointerCapture?.(this.activePointerId)) {
            this.canvas.releasePointerCapture(this.activePointerId);
          }
        } catch {
          // Ignore
        }
        this.activePointerId = null;
      }
      if (!hasActiveCanvasGesture()) return;

      if (this.rotatingSelection) {
        const rot = this.rotatingSelection;
        this.rotatingSelection = null;
        this.rotateHandleHovered = false;
        this.canvas.style.cursor = this.activeTool === 'grab' ? 'default' : 'crosshair';
        if (Math.abs(rot.lastDelta) > 0.002) {
          this.history.push(rot.undoSnapshot);
          if (this.paused) this.editedWhilePaused = true;
          this._syncHistoryButtons();
        }
        this._renderInspector();
      }
      if (this.fluidDragActive) {
        const moved = this.fluidDragMoved;
        this.fluidDragActive = false;
        this.fluidDragLastWorld = null;
        this.fluidDragSnapshot = null;
        this.fluidDragMoved = false;
        this.canvas.style.cursor = this.activeTool === 'grab' ? 'default' : 'crosshair';
        if (moved && this.selectedFluids.size > 0) {
          this._renderInspector();
        }
      }
      if (this.boxSelectStart) {
        const endPt = this.boxSelectEnd || this.mouseWorld;
        const inside = this._queryBodiesInRect(this.boxSelectStart, endPt);
        if (inside.length > 0) {
          this.selectBodies(inside);
          this.showToast(`${inside.length}個の物体を範囲選択（Deleteで一括削除 / Dで複製）`);
        } else {
          const insideFluids = this.water.queryParticlesInRect(this.boxSelectStart, endPt);
          if (insideFluids.length > 0) {
            this.selectFluids(insideFluids);
            this.showToast(`${insideFluids.length}粒の液体を範囲選択（ドラッグ移動 / 物質変換 / Deleteで削除）`);
          } else {
            this.selectBody(null);
          }
        }
        this.boxSelectStart = null;
        this.boxSelectEnd = null;
        this.canvas.style.cursor = this.activeTool === 'grab' ? 'default' : 'crosshair';
      }
      if (this.isRightErasing) {
        this.isRightErasing = false;
        this.canvas.style.cursor =
          this.activeTool === 'grab'
            ? 'default'
            : this.activeTool === 'erase'
            ? 'not-allowed'
            : 'crosshair';
      }
      if (this.isPanning) {
        const clickTool = this.panClickTool;
        const clickWorld = this.panClickWorld;
        const wasMoved = this.panMoved;
        const fromBlank = this.panStartedFromBlank;

        this.isPanning = false;
        this.panStartedFromBlank = false;
        this.panClickTool = null;
        this.panClickWorld = null;
        this.panMoved = false;
        this.canvas.style.cursor = this.activeTool === 'grab' ? 'default' : 'crosshair';

        if (fromBlank && !wasMoved) {
          this.selectBody(null);
        } else if (clickTool && !wasMoved && clickWorld) {
          this._executeClickTool(clickTool, clickWorld);
        }
      }
      if (this.isPointerDown) {
        if (this.drillDownCandidate) {
          const d = Math.hypot(
            this.mouseWorld.x - this.drillDownCandidate.startWorld.x,
            this.mouseWorld.y - this.drillDownCandidate.startWorld.y
          );
          if (d < 4 / Math.max(0.4, this.renderer.camera.zoom)) {
            this.selectBody(this.drillDownCandidate.target);
          }
          this.drillDownCandidate = null;
        }
        this._onPrimaryUp(this.mouseWorld);
        this.isPointerDown = false;
      }
      // Commit paused/static reposition checkpoint ONLY if body actually moved (>0.5px)
      if (this.pausedGrabBody && this.pausedMoveSnapshot && this.pausedMoveStartPos) {
        const moved = Math.hypot(
          this.pausedGrabBody.position.x - this.pausedMoveStartPos.x,
          this.pausedGrabBody.position.y - this.pausedMoveStartPos.y
        );
        if (moved > 0.5) {
          this.history.push(this.pausedMoveSnapshot);
          if (this.paused) this.editedWhilePaused = true;
          this._syncHistoryButtons();
        }
      }
      this.eraseStrokeRecorded = false;
      this._releaseGrab();
      this.dragStartWorld = null;
      this.dragStartBody = null;
      this.wireStartPort = null;
      this.mountHostBody = null;
      this.beltStartGear = null;
    };

    window.addEventListener('pointermove', (e) => {
      if (this.favDrag) return;
      // Failsafe: if real mouse button was released over UI / outside window without pointerup reaching canvas,
      // immediately terminate any lingering pan/drag/erase/rotate gesture so it can NEVER stick!
      if (e.isTrusted && e.pointerType === 'mouse' && e.buttons === 0 && hasActiveCanvasGesture()) {
        endPointer();
      }
      if (!hasActiveCanvasGesture() && e.target !== this.canvas) {
        this.hoveredBody = null;
        if (this.rotateHandleHovered) {
          this.rotateHandleHovered = false;
        }
        return;
      }
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const worldPt = this.renderer.screenToWorld(sx, sy);
      this.mouseWorld = worldPt;

      if (this.rotatingSelection) {
        const rot = this.rotatingSelection;
        const curAng = Math.atan2(worldPt.y - rot.pivot.y, worldPt.x - rot.pivot.x);
        let dA = curAng - rot.prevMouseAngle;
        if (dA > Math.PI) dA -= Math.PI * 2;
        if (dA < -Math.PI) dA += Math.PI * 2;
        rot.prevMouseAngle = curAng;
        rot.rawAccumDelta += dA;

        let targetDelta = rot.rawAccumDelta;
        if (this.shiftDown) {
          const snapStep = Math.PI / 12; // 15 degrees
          if (rot.bodies.length === 1) {
            const snappedAbs =
              Math.round((rot.startPrimaryAngle + rot.rawAccumDelta) / snapStep) * snapStep;
            targetDelta = snappedAbs - rot.startPrimaryAngle;
          } else {
            targetDelta = Math.round(rot.rawAccumDelta / snapStep) * snapStep;
          }
        }

        const stepDelta = targetDelta - rot.lastDelta;
        if (Math.abs(stepDelta) > 1e-6) {
          if (rot.bodies.length === 1) {
            setBodyAngleSafely(this.engine.world, rot.bodies[0], rot.bodies[0].angle + stepDelta);
          } else {
            rotateBodiesAroundPivotSafely(this.engine.world, rot.bodies, rot.pivot, stepDelta);
          }
          rot.lastDelta = targetDelta;
          this._syncLiveVelocityReadout();
        }
        return;
      }

      if (this.fluidDragActive && this.fluidDragLastWorld) {
        const dx = worldPt.x - this.fluidDragLastWorld.x;
        const dy = worldPt.y - this.fluidDragLastWorld.y;
        this.fluidDragLastWorld = { x: worldPt.x, y: worldPt.y };
        if (Math.hypot(dx, dy) > 0.01 && this.selectedFluids.size > 0) {
          if (!this.fluidDragMoved) {
            this.fluidDragMoved = true;
            if (this.fluidDragSnapshot) {
              this.history.push(this.fluidDragSnapshot);
              this.fluidDragSnapshot = null;
              if (this.paused) this.editedWhilePaused = true;
              this._syncHistoryButtons();
            }
          }
          const vx = this.paused ? 0 : Math.max(-700, Math.min(700, dx * 60));
          const vy = this.paused ? 0 : Math.max(-700, Math.min(700, dy * 60));
          for (const p of this.selectedFluids) {
            p.x += dx;
            p.y += dy;
            if (this.paused) {
              p.px += dx;
              p.py += dy;
              p.vx = 0;
              p.vy = 0;
            } else {
              p.vx = vx;
              p.vy = vy;
              p.px = p.x - vx / 60;
              p.py = p.y - vy / 60;
            }
          }
        }
        return;
      }

      if (this.boxSelectStart) {
        this.boxSelectEnd = { x: worldPt.x, y: worldPt.y };
        const inside = this._queryBodiesInRect(this.boxSelectStart, this.boxSelectEnd);
        if (inside.length > 0) {
          this.selectBodies(inside);
        } else {
          const insideFluids = this.water.queryParticlesInRect(this.boxSelectStart, this.boxSelectEnd);
          this.selectFluids(insideFluids);
        }
        return;
      }

      if (this.isRightErasing) {
        this._eraseAt(worldPt);
        return;
      }

      if (this.isPanning) {
        const rawDx = sx - this.panStartScreen.x;
        const rawDy = sy - this.panStartScreen.y;
        const threshold = this.panClickTool ? 6 : 4;
        if (Math.hypot(rawDx, rawDy) > threshold) {
          this.panMoved = true;
          this.canvas.style.cursor = 'grabbing';
        }
        if (this.panMoved || !this.panClickTool) {
          const dx = rawDx / this.renderer.camera.zoom;
          const dy = rawDy / this.renderer.camera.zoom;
          if (this.followBody && !this.followBody.sb?._removed) {
            this.followOffset.x = this.panStartFollowOffset.x - dx;
            this.followOffset.y = this.panStartFollowOffset.y - dy;
            this.renderer.camera.x = this.followBody.position.x + this.followOffset.x;
            this.renderer.camera.y = this.followBody.position.y + this.followOffset.y;
            this._syncFollowPill();
          } else {
            this.renderer.camera.x = this.panStartCam.x - dx;
            this.renderer.camera.y = this.panStartCam.y - dy;
          }
        }
        return;
      }

      if (this.isPointerDown && this.activeTool === 'polygon' && this.toolOpts.polyDrawMode === 'freehand' && this.polyDraftPoints.length > 0) {
        const last = this.polyDraftPoints[this.polyDraftPoints.length - 1];
        const minStep = Math.max(5, 8 / Math.max(0.5, this.renderer.camera.zoom));
        if (Math.hypot(worldPt.x - last.x, worldPt.y - last.y) >= minStep) {
          this.polyDraftPoints.push({ x: worldPt.x, y: worldPt.y });
        }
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
        if (
          !this.liveGrabCommitted &&
          this.liveGrabSnapshot &&
          this.liveGrabStartPt &&
          Math.hypot(worldPt.x - this.liveGrabStartPt.x, worldPt.y - this.liveGrabStartPt.y) >
            6 / Math.max(0.4, this.renderer.camera.zoom)
        ) {
          this.history.push(this.liveGrabSnapshot);
          this.liveGrabCommitted = true;
          this.liveGrabSnapshot = null;
          this._syncHistoryButtons();
        }
      } else if (this.pausedGrabGroup) {
        const rawTarget = {
          x: worldPt.x - this.pausedGrabOffset.x,
          y: worldPt.y - this.pausedGrabOffset.y,
        };
        const targetPos = this.snapEnabled
          ? this._snapGroupTargetPos(this.pausedGrabBody, this.pausedGrabGroup, rawTarget)
          : rawTarget;
        const dx = targetPos.x - this.pausedGrabBody.position.x;
        const dy = targetPos.y - this.pausedGrabBody.position.y;
        if (dx !== 0 || dy !== 0) {
          const groupSet = new Set(this.pausedGrabGroup);
          for (const b of this.pausedGrabGroup) {
            if (b.sb?._removed) continue;
            Body.setPosition(b, { x: b.position.x + dx, y: b.position.y + dy });
            Body.setVelocity(b, { x: 0, y: 0 });
            if (b.sb?.lockX) b.sb.lockAnchorX = b.position.x;
            if (b.sb?.lockY) b.sb.lockAnchorY = b.position.y;
          }
          for (const c of Composite.allConstraints(this.engine.world)) {
            const k = c.sb?.kind;
            if (k !== 'pin' && k !== 'motorPin' && k !== 'bolt' && k !== 'boltAux') continue;
            if (!c.bodyA && groupSet.has(c.bodyB)) {
              c.pointA.x += dx;
              c.pointA.y += dy;
            } else if (!c.bodyB && groupSet.has(c.bodyA)) {
              c.pointB.x += dx;
              c.pointB.y += dy;
            }
          }
        }
      } else if (this.pausedGrabBody) {
        const rawTarget = {
          x: worldPt.x - this.pausedGrabOffset.x,
          y: worldPt.y - this.pausedGrabOffset.y,
        };
        const targetPos = this.snapEnabled
          ? this._snapBodyTargetPos(this.pausedGrabBody, rawTarget)
          : rawTarget;
        const dx = targetPos.x - this.pausedGrabBody.position.x;
        const dy = targetPos.y - this.pausedGrabBody.position.y;
        Body.setPosition(this.pausedGrabBody, targetPos);
        Body.setVelocity(this.pausedGrabBody, { x: 0, y: 0 });

        // Move fixed world pins/bolts attached to this body along with it
        if (dx !== 0 || dy !== 0) {
          for (const c of Composite.allConstraints(this.engine.world)) {
            const k = c.sb?.kind;
            if (k !== 'pin' && k !== 'motorPin' && k !== 'bolt' && k !== 'boltAux') continue;
            if (!c.bodyA && c.bodyB === this.pausedGrabBody) {
              c.pointA.x += dx;
              c.pointA.y += dy;
            } else if (!c.bodyB && c.bodyA === this.pausedGrabBody) {
              c.pointB.x += dx;
              c.pointB.y += dy;
            }
          }
        }
      } else if (this.activeTool === 'grab' && !this.isPointerDown) {
        const overRot = Boolean(this._isPointOnRotateHandle(worldPt));
        if (overRot !== this.rotateHandleHovered) {
          this.rotateHandleHovered = overRot;
          this.canvas.style.cursor = overRot ? 'grab' : 'default';
        }
      }
    });

    window.addEventListener('pointerup', endPointer);
    window.addEventListener('pointercancel', endPointer);
    window.addEventListener('blur', () => endPointer());
    this.canvas.addEventListener('lostpointercapture', endPointer);
  }

  _startPan(sx, sy, fromBlank, clickTool = null, clickWorld = null) {
    this.isPanning = true;
    this.panStartedFromBlank = fromBlank;
    this.panClickTool = clickTool;
    this.panClickWorld = clickWorld ? { x: clickWorld.x, y: clickWorld.y } : null;
    this.panMoved = false;
    this.panStartScreen = { x: sx, y: sy };
    this.panStartCam = { x: this.renderer.camera.x, y: this.renderer.camera.y };
    this.panStartFollowOffset = { x: this.followOffset.x, y: this.followOffset.y };
    if (!fromBlank && !clickTool) {
      this.canvas.style.cursor = 'grabbing';
    }
  }

  _applyShiftConstraint(tool, start, rawEnd) {
    if (!this.shiftDown || !start) return { pt: rawEnd, constrained: false };
    const dx = rawEnd.x - start.x;
    const dy = rawEnd.y - start.y;

    // Holding Shift AFTER starting a box drag locks to a perfect 1:1 square!
    if (tool === 'wood' || tool === 'ice' || tool === 'metal' || tool === 'glass') {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      const sx = dx < 0 ? -1 : 1;
      const sy = dy < 0 ? -1 : 1;
      return {
        pt: { x: start.x + sx * side, y: start.y + sy * side },
        constrained: true,
      };
    }

    // Holding Shift while dragging beams/gizmos snaps angle cleanly to 15-degree increments!
    if (
      [
        'wall',
        'conveyor',
        'bouncer',
        'void',
        'laser',
        'mirror',
        'prism',
        'photoSensor',
        'thermal',
        'spawner',
        'thruster',
        'piston',
        'fan',
      ].includes(tool)
    ) {
      const dist = Math.hypot(dx, dy);
      if (dist < 4) return { pt: rawEnd, constrained: false };
      const step = Math.PI / 12; // 15 degrees
      const snappedAng = Math.round(Math.atan2(dy, dx) / step) * step;
      return {
        pt: { x: start.x + Math.cos(snappedAng) * dist, y: start.y + Math.sin(snappedAng) * dist },
        constrained: true,
      };
    }

    return { pt: rawEnd, constrained: false };
  }

  _queryPulleyAt(pt) {
    const b = this._queryBodyAt(pt, true);
    if (!b?.sb) return null;
    if (b.sb.kind === 'gear') return b;
    if (!this.toolOpts.beltToothed && b.sb.radius && ['ball', 'metalBall', 'wheel'].includes(b.sb.kind)) {
      return b;
    }
    return null;
  }

  _distPointToSegment(pt, a, b) {
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < 1e-6) return Math.hypot(pt.x - a.x, pt.y - a.y);
    const t = Math.max(0, Math.min(1, ((pt.x - a.x) * vx + (pt.y - a.y) * vy) / lenSq));
    return Math.hypot(pt.x - (a.x + vx * t), pt.y - (a.y + vy * t));
  }

  _constraintAnchorCenter(c) {
    const kind = c.sb?.kind;
    if (kind === 'bolt') {
      const p1 = this.renderer.constraintPointWorld(c, 'B');
      const p2 = c.sb.companion ? this.renderer.constraintPointWorld(c.sb.companion, 'B') : p1;
      if (!p1 || !p2) return null;
      return { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
    }
    return this.renderer.constraintPointWorld(c, 'B') || this.renderer.constraintPointWorld(c, 'A');
  }

  // Find nearest spinning Generator center for dead-center wire snapping!
  _findWireGenTarget(worldPt) {
    const all = Composite.allBodies(this.engine.world);
    let best = null;
    let bestDist = Infinity;
    for (let i = all.length - 1; i >= 0; i--) {
      const b = all[i];
      if (!b.sb || b.sb._removed || b.sb.kind !== 'battery' || b.sb.powerMode !== 'generator') continue;
      const snapR = Math.max(20, (b.sb.radius || 26) + 6);
      const d = Math.hypot(worldPt.x - b.position.x, worldPt.y - b.position.y);
      if (d <= snapR && d < bestDist) {
        best = { body: b, pt: { x: b.position.x, y: b.position.y } };
        bestDist = d;
      }
    }
    return best;
  }

  // Find nearest Axle Pin constraint for insulated non-heating motor wire snapping!
  _findWirePinTarget(worldPt) {
    const constraints = Composite.allConstraints(this.engine.world);
    const hitR = 17 / Math.max(0.4, this.renderer.camera.zoom);
    let best = null;
    let bestDist = Infinity;
    for (let i = constraints.length - 1; i >= 0; i--) {
      const c = constraints[i];
      if (c._sbRemoved) continue;
      const kind = c.sb?.kind;
      if (kind !== 'pin' && kind !== 'motorPin') continue;
      const center = this._constraintAnchorCenter(c);
      if (!center) continue;
      const d = Math.hypot(worldPt.x - center.x, worldPt.y - center.y);
      if (d <= hitR && d < bestDist) {
        const driven =
          (c.bodyB && !c.bodyB.isStatic && !c.bodyB.sb?._removed && c.bodyB) ||
          (c.bodyA && !c.bodyA.isStatic && !c.bodyA.sb?._removed && c.bodyA) ||
          null;
        if (!driven?.sb) continue;
        // If a generator is bolted right over this gear's center, let user wire directly to the generator hub instead!
        const topBody = this._queryBodyAt(center, true);
        if (topBody?.sb?.kind === 'battery' && topBody.sb.powerMode === 'generator') continue;
        best = { constraint: c, pt: center, body: driven };
        bestDist = d;
      }
    }
    return best;
  }

  // Click-select pins, bolts, springs, and straight wire ropes directly!
  _queryConstraintAt(worldPt) {
    const constraints = Composite.allConstraints(this.engine.world);
    const pinHitR = 13 / Math.max(0.4, this.renderer.camera.zoom);
    const lineHitR = 10 / Math.max(0.4, this.renderer.camera.zoom);

    // Priority 1: Pin / MotorPin / Bolt heads (always selectable even on top of bodies)
    for (let i = constraints.length - 1; i >= 0; i--) {
      const c = constraints[i];
      const kind = c.sb?.kind;
      if (kind !== 'pin' && kind !== 'motorPin' && kind !== 'bolt') continue;
      const center = this._constraintAnchorCenter(c);
      if (center && Math.hypot(worldPt.x - center.x, worldPt.y - center.y) <= pinHitR) {
        return c;
      }
    }

    // Priority 2: Springs & straight wire ropes (segment distance)
    for (let i = constraints.length - 1; i >= 0; i--) {
      const c = constraints[i];
      const kind = c.sb?.kind;
      if (kind !== 'spring' && kind !== 'rope') continue;
      const pA = this.renderer.constraintPointWorld(c, 'A');
      const pB = this.renderer.constraintPointWorld(c, 'B');
      if (!pA || !pB) continue;
      if (this._distPointToSegment(worldPt, pA, pB) <= lineHitR) {
        return c;
      }
    }
    return null;
  }

  _eraseAt(worldPt) {
    // Check targets BEFORE mutating so one continuous erase stroke creates at most 1 Undo checkpoint
    const wireHitR = 12 / Math.max(0.4, this.renderer.camera.zoom);
    const hitWire = this.electric.queryWireAt(worldPt, wireHitR);
    const hitC = !hitWire ? this._queryConstraintAt(worldPt) : null;
    const target = !hitWire && !hitC ? this._queryBodyAt(worldPt, true) : null;
    const validTarget = target && !target.sb?.isBoundary ? target : null;
    const hasWaterNear = this.water.particles.some(
      (p) => (p.x - worldPt.x) * (p.x - worldPt.x) + (p.y - worldPt.y) * (p.y - worldPt.y) <= 1600
    );

    if (!this.eraseStrokeRecorded && (hitWire || hitC || validTarget || hasWaterNear)) {
      this.pushUndoCheckpoint();
      this.eraseStrokeRecorded = true;
    }

    // Also erase water particles inside eraser radius
    const erasedDrops = this.water.eraseAt(worldPt.x, worldPt.y, 40);

    // Cut electrical wires cleanly on right-click / eraser
    if (hitWire) {
      if (this.selectedWire === hitWire) this.selectWire(null);
      const wasLive = hitWire.active;
      this.electric.removeWire(hitWire);
      if (wasLive) {
        this.vfx.spawnElectricSpark(worldPt.x, worldPt.y, 0.9);
        this.sound.playElectricZap(0.7);
      } else {
        this.vfx.spawnRing(worldPt.x, worldPt.y, '#facc15', 20);
        this.sound.playSnap();
      }
      return;
    }

    // Allow right-clicking directly on pins/bolts/springs/wires to cut them cleanly first
    if (hitC) {
      if (this.selectedConstraint === hitC) this.selectConstraint(null);
      const ctr = this._constraintAnchorCenter(hitC) || worldPt;
      this.sim.removeConstraintSafely(hitC);
      this.vfx.spawnRing(ctr.x, ctr.y, '#fbbf24', 22);
      this.sound.playSnap();
      return;
    }

    if (validTarget) {
      if (this.selectedBodies.has(validTarget)) {
        this.selectedBodies.delete(validTarget);
        this.selectedBody = this.selectedBodies.size === 1 ? [...this.selectedBodies][0] : null;
        this._renderInspector();
      }
      const isStrand = validTarget.sb.kind === 'ropeLink' || validTarget.sb.kind === 'beltLink';
      this.vfx.spawnRing(
        validTarget.position.x,
        validTarget.position.y,
        isStrand ? '#fbbf24' : '#f43f5e',
        isStrand ? 24 : 34
      );
      if (isStrand) {
        this.vfx.spawnImpactSparks(validTarget.position.x, validTarget.position.y, 0.7, '#fde047', 7);
        this.sound.playSnap();
      } else {
        this.sound.playClick();
      }
      this.sim.removeBodySafely(validTarget);
      this._renderControlsHUD();
      return;
    }

    if (erasedDrops > 0) {
      this.vfx.spawnRing(worldPt.x, worldPt.y, '#38bdf8', 24);
    }
  }

  _executeClickTool(tool, pt) {
    if (tool === 'boom') {
      if (this._hasWorldContent()) {
        this.pushUndoCheckpoint();
      }
      const pwr = this.toolOpts.boomPower;
      this.sim.detonate(pt.x, pt.y, this.toolOpts.boomRadius, 19 * pwr, pwr);
      return;
    }

    if (tool === 'pin' || tool === 'bolt') {
      let p = this._snapPt(pt);
      const all = Composite.allBodies(this.engine.world).filter((b) => !b.sb?.isBoundary);
      const hits = Query.point(all, p).map((h) => h.sbParent || h.parent || h);
      const unique = [...new Set(hits)];

      if (tool === 'pin') {
        const circleHit = unique.find(
          (b) => b.sb?.radius && Math.hypot(p.x - b.position.x, p.y - b.position.y) < b.sb.radius * 0.45
        );
        if (circleHit) {
          p = { x: circleHit.position.x, y: circleHit.position.y };
        }
        const pinOpts = {
          breakable: this.toolOpts.pinBreakable,
          breakStretch: this.toolOpts.pinBreakStrength,
        };
        const applyPinMotor = (target) => {
          if (!target?.sb || target.isStatic) return false;
          if (this.toolOpts.pinSeparateBrake) {
            target.sb.separateBrakeTorque = true;
            target.sb.brakeTorque = this.toolOpts.pinBrakeTorque;
          }
          if (this.toolOpts.pinMotorMode === 'off') return false;
          target.sb.motorRadPerSec = this.toolOpts.pinMotorSpeed;
          target.sb.motorTorque = this.toolOpts.pinMotorTorque;
          target.sb.electricControlled = this.toolOpts.pinMotorMode === 'electric';
          return true;
        };
        if (unique.length >= 2) {
          this.pushUndoCheckpoint();
          const [b0, b1] = unique;
          // If pinning an existing world-pinned gear onto another object, release its old world pin automatically!
          let detachedGear = null;
          if (b0.sb?.kind === 'gear' && b1.sb?.kind !== 'gear') {
            if (this._detachWorldPinsOnBody(b0) > 0) detachedGear = b0;
          } else if (b1.sb?.kind === 'gear' && b0.sb?.kind !== 'gear') {
            if (this._detachWorldPinsOnBody(b1) > 0) detachedGear = b1;
          }
          createPinConstraint(this.engine.world, b0, p, b1, p, pinOpts);
          const driven = !b1.isStatic ? b1 : !b0.isStatic ? b0 : null;
          const hasMotor = applyPinMotor(driven);
          this.sound.playAttach();
          this.vfx.spawnRing(p.x, p.y, hasMotor ? '#facc15' : '#e2e8f0', 28);
          this.showToast(
            detachedGear
              ? `${detachedGear.sb.label}の空間固定を解除して物体へ軸ピン結合しました`
              : hasMotor
              ? this.toolOpts.pinMotorMode === 'electric'
                ? '電動モーター軸ピンで2物体を結合（通電で回転）'
                : 'モーター軸ピンで2物体を結合'
              : '2物体を軸ピンで結合（干渉回避 ON）'
          );
          this._renderInspector();
        } else if (unique.length === 1 && !unique[0].isStatic) {
          this.pushUndoCheckpoint();
          createPinConstraint(this.engine.world, null, p, unique[0], p, pinOpts);
          const hasMotor = applyPinMotor(unique[0]);
          this.sound.playAttach();
          this.vfx.spawnRing(p.x, p.y, hasMotor ? '#facc15' : '#e2e8f0', 28);
          this.showToast(
            hasMotor
              ? this.toolOpts.pinMotorMode === 'electric'
                ? '電動モーター軸ピンで固定（通電すると回転）'
                : 'モーター軸ピンで固定'
              : '軸ピンで固定（ピン選択または物体選択で編集可）'
          );
        }
      } else {
        const boltOpts = {
          breakable: this.toolOpts.boltBreakable,
          breakStretch: this.toolOpts.boltBreakStrength,
        };
        if (unique.length >= 2) {
          this.pushUndoCheckpoint();
          const [b0, b1] = unique;
          const isMountable = (b) =>
            b.sb?.kind === 'spawner' ||
            b.sb?.kind === 'laser' ||
            b.sb?.kind === 'mirror' ||
            b.sb?.kind === 'photoSensor' ||
            b.sb?.kind === 'thermal';
          let autoUnfroze = null;
          if (b0.isStatic && isMountable(b0) && !b1.isStatic) {
            setBodyStaticSafe(b0, false);
            autoUnfroze = b0;
          } else if (b1.isStatic && isMountable(b1) && !b0.isStatic) {
            setBodyStaticSafe(b1, false);
            autoUnfroze = b1;
          }
          // Release old world pin if bolting an existing gear onto another body
          if (b0.sb?.kind === 'gear' && b1.sb?.kind !== 'gear') {
            this._detachWorldPinsOnBody(b0);
          } else if (b1.sb?.kind === 'gear' && b0.sb?.kind !== 'gear') {
            this._detachWorldPinsOnBody(b1);
          }
          // Share negative collision group (e.g. car chassis) so bolted weapons never clip wheels
          if (b0.collisionFilter?.group < 0 && (!b1.collisionFilter?.group || b1.collisionFilter.group === 0) && b1.sb?.kind !== 'gear') {
            b1.collisionFilter.group = b0.collisionFilter.group;
          } else if (b1.collisionFilter?.group < 0 && (!b0.collisionFilter?.group || b0.collisionFilter.group === 0) && b0.sb?.kind !== 'gear') {
            b0.collisionFilter.group = b1.collisionFilter.group;
          }
          createBoltConstraint(this.engine.world, b0, p, b1, p, boltOpts);
          this.sound.playAttach();
          this.vfx.spawnRing(p.x, p.y, '#94a3b8', 28);
          this.showToast(
            autoUnfroze
              ? `${autoUnfroze.sb.label}の空間固定を自動解除してボルト剛結しました`
              : '2物体を固定ボルトで剛結（回転ロック）'
          );
        } else if (unique.length === 1 && !unique[0].isStatic) {
          this.pushUndoCheckpoint();
          createBoltConstraint(this.engine.world, null, p, unique[0], p, boltOpts);
          this.sound.playAttach();
          this.vfx.spawnRing(p.x, p.y, '#94a3b8', 28);
          this.showToast('固定ボルトで空間に剛結（回転ロック）');
        }
      }
      return;
    }

    this._spawnDirect(tool, this._snapPt(pt));
  }

  _onPrimaryDown(pt) {
    const tool = this.activeTool;

    if (tool === 'grab') {
      const target = this._queryBodyAt(pt, true);
      if (!target) {
        this.selectBody(null);
        return;
      }

      const gid = target.sb?.groupId;
      const inExistingMulti = this.selectedBodies.size > 1 && this.selectedBodies.has(target);
      this.drillDownCandidate = null;
      if (gid && !inExistingMulti) {
        const members = this._getGroupMembers(gid);
        if (members.length > 1) {
          this.selectBodies(members);
        } else {
          this.selectBody(target);
        }
      } else if (inExistingMulti) {
        // Clicking an already-selected group member without dragging drills down to edit that single part!
        this.drillDownCandidate = { target, startWorld: { x: pt.x, y: pt.y } };
      } else {
        this.selectBody(target);
      }

      if (this.paused || target.isStatic) {
        this.pausedMoveSnapshot = this._captureSnapshot();
        this.pausedMoveStartPos = { x: target.position.x, y: target.position.y };
        this.pausedGrabBody = target;
        this.pausedGrabOffset = {
          x: pt.x - target.position.x,
          y: pt.y - target.position.y,
        };
        if (this.selectedBodies.size > 1 && this.selectedBodies.has(target)) {
          this.pausedGrabGroup = [...this.selectedBodies];
        }
      } else {
        this.liveGrabSnapshot = this._captureSnapshot();
        this.liveGrabStartPt = { x: pt.x, y: pt.y };
        this.liveGrabCommitted = false;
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

    if (tool === 'erase') {
      this._eraseAt(pt);
      return;
    }

    if (tool === 'boom' && this.toolOpts.boomMode !== 'blast') {
      if (this._hasWorldContent()) {
        this.pushUndoCheckpoint();
      }
      this.sound.playClick();
      return;
    }

    if (tool === 'water') {
      this.pushUndoCheckpoint();
      const spread = 12 + this.toolOpts.waterRate * 2;
      this.water.spawnStream(pt.x, pt.y, this.toolOpts.waterRate, spread, 0, 50, this.toolOpts.waterRadius, {
        type: this.toolOpts.fluidType,
      });
      this.waterPourAccum = 0;
      return;
    }

    if (tool === 'polygon') {
      if (this.toolOpts.polyDrawMode === 'vertex') {
        const z = Math.max(0.4, this.renderer.camera.zoom);
        const snapped = this._snapPt(pt);
        const curPt =
          this.polyDraftPoints.length > 0
            ? this._applyVertexAngleSnap(this.polyDraftPoints[this.polyDraftPoints.length - 1], snapped).pt
            : snapped;
        if (this.polyDraftPoints.length >= 3) {
          const first = this.polyDraftPoints[0];
          const prev = this.polyDraftPoints[this.polyDraftPoints.length - 1];
          if (Math.hypot(curPt.x - first.x, curPt.y - first.y) <= 18 / z || Math.hypot(curPt.x - prev.x, curPt.y - prev.y) <= 9 / z) {
            this._commitPolygonDraft(this.polyDraftPoints);
            return;
          }
        }
        this.polyDraftPoints.push({ x: curPt.x, y: curPt.y });
        this.sound.playClick();
        return;
      }
      // Freehand stroke start
      this.polyDraftPoints = [{ x: pt.x, y: pt.y }];
      this.dragStartWorld = { x: pt.x, y: pt.y };
      return;
    }

    if (DRAG_TOOLS.has(tool)) {
      if (tool === 'belt') {
        const g = this._queryPulleyAt(pt);
        this.beltStartGear = g;
        this.dragStartWorld = g ? { x: g.position.x, y: g.position.y } : this._snapPt(pt);
        this.dragStartBody = g;
        return;
      }
      if (tool === 'noCollide') {
        const bodyUnder = this._queryBodyAt(pt, true);
        if (!bodyUnder || bodyUnder.sb?.isBoundary) {
          this.dragStartWorld = null;
          this.dragStartBody = null;
          this.showToast('干渉回避リンクは物体の上から別の物体へドラッグしてください');
          return;
        }
        this.dragStartWorld = { x: bodyUnder.position.x, y: bodyUnder.position.y };
        this.dragStartBody = bodyUnder;
        return;
      }
      if (tool === 'wire') {
        const genHit = this._findWireGenTarget(pt);
        if (genHit) {
          this.dragStartWorld = { x: genHit.pt.x, y: genHit.pt.y };
          this.dragStartBody = genHit.body;
          this.wireStartPort = null;
          return;
        }
        const pinHit = this._findWirePinTarget(pt);
        if (pinHit) {
          this.dragStartWorld = { x: pinHit.pt.x, y: pinHit.pt.y };
          this.dragStartBody = pinHit.body;
          this.wireStartPort = 'pin';
          return;
        }
        const bodyUnder = this._queryBodyAt(pt, true);
        if (!bodyUnder || bodyUnder.sb?.isBoundary) {
          this.dragStartWorld = null;
          this.dragStartBody = null;
          this.wireStartPort = null;
          this.showToast('導線は物体または軸ピンの上からドラッグして接続してください');
          return;
        }
        this.dragStartWorld = { x: pt.x, y: pt.y };
        this.dragStartBody = bodyUnder;
        this.wireStartPort = null;
        return;
      }
      if (tool === 'gear') {
        if (this.toolOpts.gearMountType === 'none') {
          this.mountHostBody = null;
          this.dragStartWorld = this._snapPt(pt);
          this.dragStartBody = null;
          return;
        }
        const { host, startPt } = this._findGearMountHost(pt);
        this.mountHostBody = host;
        this.dragStartWorld = startPt;
        this.dragStartBody = host;
        return;
      }
      if (
        tool === 'thruster' ||
        tool === 'spawner' ||
        tool === 'laser' ||
        tool === 'mirror' ||
        tool === 'photoSensor' ||
        tool === 'thermal' ||
        tool === 'piston' ||
        tool === 'fan'
      ) {
        const snapped = this._snapPt(pt);
        const hostSnap = this.snapEnabled ? this._queryBodyAt(snapped, false) : null;
        const host = hostSnap || this._queryBodyAt(pt, false);
        this.mountHostBody = host;
        this.dragStartWorld = hostSnap ? snapped : host ? { x: pt.x, y: pt.y } : snapped;
        this.dragStartBody = host;
        return;
      }
      const bodyUnder = tool === 'spring' || tool === 'rope' ? this._queryBodyAt(pt, false) : null;
      const startPt = bodyUnder ? { x: pt.x, y: pt.y } : this._snapPt(pt);
      this.dragStartWorld = startPt;
      this.dragStartBody = bodyUnder;
      return;
    }

    this._spawnDirect(tool, this._snapPt(pt));
  }

  _applyVertexAngleSnap(prevPt, rawPt) {
    if (!this.shiftDown || !prevPt) return { pt: rawPt, snapped: false };
    const dx = rawPt.x - prevPt.x;
    const dy = rawPt.y - prevPt.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 4) return { pt: rawPt, snapped: false };
    const step = Math.PI / 12; // 15°
    const ang = Math.round(Math.atan2(dy, dx) / step) * step;
    return {
      pt: { x: prevPt.x + Math.cos(ang) * dist, y: prevPt.y + Math.sin(ang) * dist },
      snapped: true,
    };
  }

  _commitPolygonDraft(rawPts) {
    const pts = Array.isArray(rawPts) ? rawPts.slice() : [];
    this.polyDraftPoints = [];
    if (pts.length < 3) {
      this.showToast('多角形は3点以上で囲んで描いてください');
      return null;
    }
    const mat = this.toolOpts.polyMaterial || 'wood';
    const created = createFreehandPolygon(pts, {
      polyMaterial: mat,
      isStatic: mat === 'wall' ? true : this.toolOpts.materialStatic,
      restitution: mat === 'ice' || mat === 'wall' ? undefined : this.toolOpts.materialRestitution,
      temp: mat === 'ice' ? this.toolOpts.iceTemp : undefined,
    });
    if (!created) {
      this.showToast('面積が小さすぎるため、もう少し大きく囲んで描いてください');
      return null;
    }
    this.pushUndoCheckpoint();
    Composite.add(this.engine.world, created);
    this.sound.playSpawn();
    this.vfx.spawnRing(created.position.x, created.position.y, '#38bdf8', 28);
    const partCount = created.parts.length > 1 ? created.parts.length - 1 : 1;
    this.showToast(
      `${created.sb.label}を生成（${created.sb.localOutline.length}頂点 / ${partCount}凸パーツ）`
    );
    return created;
  }

  _onPrimaryUp(rawPt) {
    if (this.activeTool === 'polygon') {
      if (this.toolOpts.polyDrawMode === 'freehand' && this.polyDraftPoints.length > 0) {
        this._commitPolygonDraft(this.polyDraftPoints);
      }
      return;
    }
    if (!this.dragStartWorld) return;
    const start = this.dragStartWorld;
    const tool = this.activeTool;

    if (tool === 'noCollide') {
      const startBody = this.dragStartBody;
      const endBody = this._queryBodyAt(rawPt, true);
      if (!startBody || !endBody || startBody === endBody || endBody.sb?.isBoundary) return;
      this.pushUndoCheckpoint();
      if (hasCustomNoCollidePair(startBody, endBody)) {
        removeCustomNoCollidePair(this.engine.world, startBody, endBody);
        this.sound.playSnap();
        this.vfx.spawnRing(endBody.position.x, endBody.position.y, '#fb7185', 26);
        this.showToast(`干渉回避リンクを解除: ${startBody.sb.label} ↔ ${endBody.sb.label}`);
      } else {
        addCustomNoCollidePair(startBody, endBody);
        this.sound.playAttach();
        this.vfx.spawnRing(endBody.position.x, endBody.position.y, '#c084fc', 26);
        this.showToast(`干渉回避リンク設定: ${startBody.sb.label} ↔ ${endBody.sb.label}（普段は非表示・無限長）`);
      }
      if (this.selectedBody === startBody || this.selectedBody === endBody) {
        this._renderInspector();
      }
      return;
    }

    if (tool === 'wire') {
      const startBody = this.dragStartBody;
      const startPort = this.wireStartPort;
      this.wireStartPort = null;
      const genEnd = this._findWireGenTarget(rawPt);
      const pinEnd = !genEnd ? this._findWirePinTarget(rawPt) : null;
      const endBody = genEnd ? genEnd.body : pinEnd ? pinEnd.body : this._queryBodyAt(rawPt, true);
      const endPt = genEnd ? genEnd.pt : pinEnd ? pinEnd.pt : rawPt;
      const endPort = pinEnd ? 'pin' : null;
      if (!startBody || !endBody || startBody === endBody || endBody.sb?.isBoundary) return;
      this.pushUndoCheckpoint();
      const wire = this.electric.addWire(startBody, start, endBody, endPt, {
        portA: startPort || undefined,
        portB: endPort || undefined,
      });
      if (wire) {
        this.sound.playAttach();
        const isPinWired = wire.portA === 'pin' || wire.portB === 'pin';
        const isGenCentered =
          (startBody.sb?.kind === 'battery' && startBody.sb.powerMode === 'generator') ||
          (endBody.sb?.kind === 'battery' && endBody.sb.powerMode === 'generator');
        this.vfx.spawnRing(endPt.x, endPt.y, isGenCentered ? '#38bdf8' : '#facc15', isPinWired ? 26 : 22);
        const autoNote = isPinWired
          ? '（軸ピン給電 ON）'
          : isGenCentered
          ? '（発電機中心スナップ）'
          : endBody.sb.electricControlled || startBody.sb.electricControlled
          ? '（電気制御 ON）'
          : '';
        this.showToast(`導線接続: ${startBody.sb.label} ↔ ${endBody.sb.label}${autoNote}`);
      } else {
        this.history.popLatest();
        this._syncHistoryButtons();
      }
      return;
    }

    if (tool === 'spring' || tool === 'rope') {
      const endBody = this._queryBodyAt(rawPt, false);
      const endPt = endBody ? { x: rawPt.x, y: rawPt.y } : this._snapPt(rawPt);
      const dist = Math.hypot(endPt.x - start.x, endPt.y - start.y);
      if (dist < 10) return;
      if (tool === 'spring' && !this.dragStartBody && !endBody) return;
      if (this.dragStartBody && this.dragStartBody === endBody) return;

      if (tool === 'spring') {
        this.pushUndoCheckpoint();
        createSpringConstraint(this.engine.world, this.dragStartBody, start, endBody, endPt, {
          stiffness: this.toolOpts.springStiffness,
          damping: this.toolOpts.springDamping,
          breakable: this.toolOpts.springBreakable,
          breakStretch: this.toolOpts.springBreakStretch,
        });
      } else if (this.toolOpts.ropeStyle === 'wire') {
        if (!this.dragStartBody && !endBody) return;
        this.pushUndoCheckpoint();
        const breakStretch =
          this.toolOpts.ropeStrength === 'weak' ? 10 : this.toolOpts.ropeStrength === 'strong' ? 32 : 18;
        createRopeConstraint(this.engine.world, this.dragStartBody, start, endBody, endPt, {
          breakable: this.toolOpts.ropeBreakable,
          breakStretch,
        });
      } else {
        // Multi-segment physical draping & breakable chain rope (can even hang in open air!)
        this.pushUndoCheckpoint();
        createChainRope(this.engine.world, this.dragStartBody, start, endBody, endPt, {
          breakable: this.toolOpts.ropeBreakable,
          strength: this.toolOpts.ropeStrength,
        });
      }
      this.sound.playAttach();
      this.vfx.spawnRing(endPt.x, endPt.y, '#fbbf24', 24);
      return;
    }

    if (tool === 'belt') {
      const g1 = this.beltStartGear;
      const g2 = this._queryPulleyAt(rawPt);
      if (g1 && g2 && g1 === g2) return;
      const toothed = this.toolOpts.beltToothed;
      const pulleyRad = (b) => {
        if (!b) return 34;
        if (b.sb.kind === 'gear') return (b.sb.pitchRadius || b.sb.radius * 0.85) + (toothed ? 10 : 12);
        return (b.sb.radius || 28) + 6;
      };
      const c1 = g1 ? g1.position : start;
      const r1 = pulleyRad(g1);
      const c2 = g2 ? g2.position : this._snapPt(rawPt);
      const r2 = pulleyRad(g2);
      const dist = Math.hypot(c2.x - c1.x, c2.y - c1.y);
      if (dist < Math.abs(r1 - r2) + 20) return;

      this.pushUndoCheckpoint();
      const created = createTimingBelt(this.engine.world, c1, r1, c2, r2, {
        toothed,
        breakable: this.toolOpts.beltBreakable,
        strength: this.toolOpts.beltStrength,
      });
      if (created) {
        this.sound.playAttach();
        this.vfx.spawnRing(c1.x, c1.y, toothed ? '#fbbf24' : '#38bdf8', r1);
        this.vfx.spawnRing(c2.x, c2.y, toothed ? '#fbbf24' : '#38bdf8', r2);
        const typeLbl = toothed ? '歯付きベルト' : 'フラットベルト';
        this.showToast(`${typeLbl}を装着（${created.links.length}節）`);
      } else {
        this.history.popLatest();
        this._syncHistoryButtons();
      }
      return;
    }

    const snapped = this._snapPt(rawPt);
    const { pt } = this._applyShiftConstraint(tool, start, snapped);
    const dx = pt.x - start.x;
    const dy = pt.y - start.y;
    const dist = Math.hypot(dx, dy);
    const angle = dist > 10 ? Math.atan2(dy, dx) : 0;

    if (tool === 'wood' || tool === 'ice' || tool === 'metal' || tool === 'glass') {
      this.pushUndoCheckpoint();
      const isDrag = Math.abs(dx) > 14 || Math.abs(dy) > 14;
      const matOpts = {
        isStatic: this.toolOpts.materialStatic,
        restitution: this.toolOpts.materialRestitution,
      };
      const snap = this.snapEnabled;
      const step = this.gridStep || DEFAULT_GRID_STEP;
      let w, h;
      if (isDrag) {
        w = snap ? Math.max(step, Math.abs(dx)) : Math.abs(dx);
        h = snap ? Math.max(step, Math.abs(dy)) : Math.abs(dy);
      } else if (tool === 'wood') {
        w = snap ? this._snapSizeToGrid(52) : 52;
        h = snap ? this._snapSizeToGrid(52) : 52;
      } else if (tool === 'ice') {
        w = snap ? this._snapSizeToGrid(56) : 64;
        h = snap ? this._snapSizeToGrid(50) : 52;
      } else if (tool === 'metal') {
        w = snap ? this._snapSizeToGrid(75) : 64;
        h = snap ? this._snapSizeToGrid(50) : 44;
      } else {
        w = this.toolOpts.glassOrient === 'horizontal' ? (snap ? this._snapSizeToGrid(100) : 110) : (snap ? this._snapSizeToGrid(25) : 20);
        h = this.toolOpts.glassOrient === 'horizontal' ? (snap ? this._snapSizeToGrid(25) : 20) : (snap ? this._snapSizeToGrid(100) : 100);
      }
      let cx = isDrag ? (start.x + pt.x) / 2 : start.x;
      let cy = isDrag ? (start.y + pt.y) / 2 : start.y;
      if (snap && !isDrag) {
        // Align single-click box bottom-left edge directly onto the active visible grid!
        const bl = this._snapPt({ x: start.x - w * 0.5, y: start.y + h * 0.5 });
        cx = bl.x + w * 0.5;
        cy = bl.y - h * 0.5;
      }
      let created;
      if (tool === 'wood') {
        created = createWoodBox(cx, cy, w, h, matOpts);
      } else if (tool === 'ice') {
        created = createIceBlock(cx, cy, w, h, {
          isStatic: this.toolOpts.materialStatic,
          temp: this.toolOpts.iceTemp,
        });
      } else if (tool === 'metal') {
        created = createMetalBlock(cx, cy, w, h, matOpts);
      } else {
        created = createGlassPane(cx, cy, w, h, matOpts);
      }
      Composite.add(this.engine.world, created);
      this.sound.playSpawn();
      this.vfx.spawnRing(cx, cy, '#38bdf8', 24);
      return;
    }

    if (tool === 'ball' || tool === 'metalBall' || tool === 'gear') {
      this.pushUndoCheckpoint();
      const isDrag = dist > 12;
      if (tool === 'ball') {
        const r = isDrag ? Math.max(10, Math.min(400, dist)) : 22;
        Composite.add(
          this.engine.world,
          createSuperBall(start.x, start.y, r, { restitution: this.toolOpts.ballRestitution })
        );
        this.sound.playSpawn();
      } else if (tool === 'metalBall') {
        const r = isDrag ? Math.max(10, Math.min(400, dist)) : 26;
        Composite.add(
          this.engine.world,
          createHeavyBall(start.x, start.y, r, {
            restitution: this.toolOpts.metalBallRestitution,
            temp: this.toolOpts.metalBallTemp,
          })
        );
        this.sound.playSpawn();
      } else {
        // Constant-module gear up to 100 teeth (~R=455px), mountable with axle pin, built-in generator, rigid bolt, or free!
        const mountType =
          this.toolOpts.gearMountType === 'bolt'
            ? 'bolt'
            : this.toolOpts.gearMountType === 'none'
            ? 'none'
            : this.toolOpts.gearMountType === 'generator'
            ? 'generator'
            : 'pin';
        const host =
          mountType !== 'none' && this.mountHostBody && !this.mountHostBody.sb?._removed
            ? this.mountHostBody
            : null;
        const motorSpd = mountType === 'pin' ? this.toolOpts.gearSpeed : 0;
        const gearOpts = {
          hostBody: host,
          mountType,
          motorTorque: this.toolOpts.gearTorque,
          separateBrakeTorque: this.toolOpts.gearSeparateBrake,
          brakeTorque: this.toolOpts.gearBrakeTorque,
          genLoadResist: this.toolOpts.genLoadResist,
        };
        const res = isDrag
          ? createGear(
              this.engine.world,
              start.x,
              start.y,
              Math.max(24, Math.min(455, dist)),
              null,
              motorSpd,
              gearOpts
            )
          : createGear(
              this.engine.world,
              start.x,
              start.y,
              48,
              this.toolOpts.gearTeeth,
              motorSpd,
              gearOpts
            );
        if (mountType === 'generator') {
          this.sound.playAttach();
          this.showToast(
            res.hostBody
              ? `${res.body.sb.label} を ${res.hostBody.sb?.label || '物体'} に軸ピン取付しました`
              : `${res.body.sb.label}（発電機内蔵）を配置しました`
          );
        } else if (res.hostBody) {
          this.sound.playAttach();
          const attachLbl = mountType === 'bolt' ? 'ボルト取付' : '軸ピン取付';
          this.showToast(
            `${res.body.sb.label} を ${res.hostBody.sb?.label || '物体'} に${attachLbl}しました`
          );
        } else if (mountType === 'bolt') {
          this.sound.playAttach();
          this.showToast(`${res.body.sb.label} を空間にボルト固定しました`);
        } else if (mountType === 'none') {
          this.sound.playSpawn();
          this.showToast(`${res.body.sb.label} を固定なしで配置しました`);
        } else {
          this.sound.playSpawn();
        }
      }
      this.vfx.spawnRing(start.x, start.y, '#38bdf8', 28);
      return;
    }

    if (tool === 'wall') {
      this.pushUndoCheckpoint();
      const snap = this.snapEnabled;
      const len = dist > 18 ? dist : snap ? this._snapSizeToGrid(150) : 150;
      const h = snap ? this._snapSizeToGrid(24) : 22;
      let cx = dist > 18 ? (start.x + pt.x) / 2 : start.x;
      let cy = dist > 18 ? (start.y + pt.y) / 2 : start.y;
      if (snap && dist <= 18) {
        const bl = this._snapPt({ x: start.x - len * 0.5, y: start.y + h * 0.5 });
        cx = bl.x + len * 0.5;
        cy = bl.y - h * 0.5;
      }
      Composite.add(this.engine.world, createWall(cx, cy, len, h, angle));
      this.sound.playSpawn();
      return;
    }

    if (tool === 'conveyor') {
      this.pushUndoCheckpoint();
      const snap = this.snapEnabled;
      const len = dist > 24 ? dist : snap ? this._snapSizeToGrid(200) : 220;
      const h = snap ? this._snapSizeToGrid(24) : 24;
      let cx = dist > 24 ? (start.x + pt.x) / 2 : start.x;
      let cy = dist > 24 ? (start.y + pt.y) / 2 : start.y;
      if (snap && dist <= 24) {
        const bl = this._snapPt({ x: start.x - len * 0.5, y: start.y + h * 0.5 });
        cx = bl.x + len * 0.5;
        cy = bl.y - h * 0.5;
      }
      Composite.add(
        this.engine.world,
        createConveyor(cx, cy, len, h, angle, this.toolOpts.conveyorSpeed)
      );
      this.sound.playSpawn();
      return;
    }

    if (tool === 'bouncer') {
      this.pushUndoCheckpoint();
      const snap = this.snapEnabled;
      const len = dist > 24 ? dist : snap ? this._snapSizeToGrid(125) : 120;
      const h = snap ? this._snapSizeToGrid(24) : 22;
      let cx = dist > 24 ? (start.x + pt.x) / 2 : start.x;
      let cy = dist > 24 ? (start.y + pt.y) / 2 : start.y;
      if (snap && dist <= 24) {
        const bl = this._snapPt({ x: start.x - len * 0.5, y: start.y + h * 0.5 });
        cx = bl.x + len * 0.5;
        cy = bl.y - h * 0.5;
      }
      Composite.add(
        this.engine.world,
        createBouncer(cx, cy, len, h, angle, this.toolOpts.bouncerStrength)
      );
      this.sound.playSpawn();
      this.vfx.spawnRing(cx, cy, '#34d399', 36);
      return;
    }

    if (tool === 'void') {
      this.pushUndoCheckpoint();
      const snap = this.snapEnabled;
      const len = dist > 24 ? dist : snap ? this._snapSizeToGrid(125) : 130;
      const h = snap ? this._snapSizeToGrid(24) : 24;
      let cx = dist > 24 ? (start.x + pt.x) / 2 : start.x;
      let cy = dist > 24 ? (start.y + pt.y) / 2 : start.y;
      if (snap && dist <= 24) {
        const bl = this._snapPt({ x: start.x - len * 0.5, y: start.y + h * 0.5 });
        cx = bl.x + len * 0.5;
        cy = bl.y - h * 0.5;
      }
      Composite.add(
        this.engine.world,
        createVoidBlock(cx, cy, len, h, angle, this.toolOpts.voidFilterMode)
      );
      this.sound.playSpawn();
      this.vfx.spawnRing(cx, cy, '#f43f5e', 34);
      return;
    }

    if (tool === 'laser') {
      this.pushUndoCheckpoint();
      const host = this.mountHostBody && !this.mountHostBody.sb?._removed ? this.mountHostBody : null;
      const colorKey = this.toolOpts.laserColor || 'red';
      const created = createLaserEmitter(start.x, start.y, angle, {
        isStatic: !host,
        laserColor: colorKey,
        laserPower: this.toolOpts.laserPower,
        keyActivate: this.toolOpts.laserKey,
      });
      Composite.add(this.engine.world, created);
      if (host) {
        mountBodyWithBolt(this.engine.world, host, created, start.x, start.y);
        this.sound.playAttach();
        this.showToast(`レーザー砲を ${host.sb?.label || '物体'} にボルト取付しました`);
      } else {
        this.sound.playSpawn();
      }
      this.vfx.spawnRing(start.x, start.y, LASER_COLOR_PRESETS[colorKey]?.hex || '#ff2e63', 34);
      this._renderControlsHUD();
      return;
    }

    if (tool === 'mirror') {
      this.pushUndoCheckpoint();
      const host = this.mountHostBody && !this.mountHostBody.sb?._removed ? this.mountHostBody : null;
      const len = dist > 24 ? Math.max(44, Math.min(600, dist)) : 130;
      const cx = dist > 24 ? (start.x + pt.x) / 2 : start.x;
      const cy = dist > 24 ? (start.y + pt.y) / 2 : start.y;
      const mode = this.toolOpts.mirrorMode === 'splitter' ? 'splitter' : 'mirror';
      const created = createMirror(cx, cy, len, 14, angle, {
        isStatic: host ? false : this.toolOpts.mirrorStatic,
        mirrorMode: mode,
      });
      Composite.add(this.engine.world, created);
      if (host) {
        mountBodyWithBolt(this.engine.world, host, created, start.x, start.y);
        this.sound.playAttach();
        this.showToast(`${created.sb.label}を ${host.sb?.label || '物体'} にボルト取付しました`);
      } else {
        this.sound.playSpawn();
      }
      this.vfx.spawnRing(cx, cy, '#38bdf8', 32);
      return;
    }

    if (tool === 'prism') {
      this.pushUndoCheckpoint();
      const r = dist < 12 ? 58 : Math.max(26, Math.min(200, dist));
      const pAngle = dist < 12 ? 0 : Math.atan2(dy, dx) + Math.PI * 0.5;
      const created = createPrism(start.x, start.y, r, pAngle, {
        isStatic: this.toolOpts.prismStatic,
        refractiveIndex: this.toolOpts.prismIOR,
        dispersion: this.toolOpts.prismDispersion,
      });
      Composite.add(this.engine.world, created);
      this.sound.playSpawn();
      this.vfx.spawnRing(start.x, start.y, '#7dd3fc', 36);
      return;
    }

    if (tool === 'photoSensor') {
      this.pushUndoCheckpoint();
      const host = this.mountHostBody && !this.mountHostBody.sb?._removed ? this.mountHostBody : null;
      const sAngle = dist > 12 ? angle : 0;
      const created = createPhotoSensor(start.x, start.y, sAngle, {
        isStatic: host ? false : this.toolOpts.sensorStatic,
        sensorTrigger: this.toolOpts.sensorTrigger,
        voltageOut: this.toolOpts.sensorVoltage,
        sensorFilter: this.toolOpts.sensorFilter,
      });
      Composite.add(this.engine.world, created);
      if (host) {
        mountBodyWithBolt(this.engine.world, host, created, start.x, start.y);
        this.sound.playAttach();
        this.showToast(`光センサーを ${host.sb?.label || '物体'} にボルト取付しました`);
      } else {
        this.sound.playSpawn();
      }
      this.vfx.spawnRing(start.x, start.y, '#38bdf8', 32);
      return;
    }

    if (tool === 'thermal') {
      this.pushUndoCheckpoint();
      const host = this.mountHostBody && !this.mountHostBody.sb?._removed ? this.mountHostBody : null;
      const mode = this.toolOpts.thermalMode;
      const created = createThermalEmitter(start.x, start.y, angle, {
        isStatic: !host,
        mode,
        power: this.toolOpts.thermalPower,
        keyActivate: this.toolOpts.thermalKey,
      });
      Composite.add(this.engine.world, created);
      if (host) {
        mountBodyWithBolt(this.engine.world, host, created, start.x, start.y);
        this.sound.playAttach();
        this.showToast(`${created.sb.label}を ${host.sb?.label || '物体'} にボルト取付しました`);
      } else {
        this.sound.playSpawn();
      }
      this.vfx.spawnRing(start.x, start.y, mode === 'cooler' ? '#38bdf8' : '#f97316', 34);
      this._renderControlsHUD();
      return;
    }

    if (tool === 'thruster') {
      this.pushUndoCheckpoint();
      const dir = dist > 10 ? angle : -Math.PI / 2;
      const host = this.mountHostBody && !this.mountHostBody.sb?._removed ? this.mountHostBody : null;
      createThruster(this.engine.world, start.x, start.y, dir, {
        hostBody: host,
        thrust: this.toolOpts.thrusterThrust,
        scale: this.toolOpts.thrusterScale,
        selfHeat: this.toolOpts.thrusterSelfHeat,
        alwaysOn: this.toolOpts.thrusterKey ? false : this.toolOpts.thrusterAlwaysOn,
        keyActivate: this.toolOpts.thrusterKey,
      });
      this.sound.playAttach();
      this.vfx.spawnRing(start.x, start.y, '#fb923c', 32);
      if (host) {
        this.showToast(`スラスターを ${host.sb?.label || '物体'} にボルト取付しました`);
      } else {
        this.showToast('スラスターを配置しました');
      }
      this._renderControlsHUD();
      return;
    }

    if (tool === 'spawner') {
      this.pushUndoCheckpoint();
      const dir = dist > 10 ? angle : Math.PI / 2;
      const isFluid = ['water', 'oil', 'magma', 'acid'].includes(this.toolOpts.spawnerType);
      const interval = isFluid ? this.toolOpts.spawnerWaterInterval : this.toolOpts.spawnerInterval;
      const host = this.mountHostBody && !this.mountHostBody.sb?._removed ? this.mountHostBody : null;
      const created = createSpawner(start.x, start.y, this.toolOpts.spawnerType, interval, dir, {
        isStatic: !host,
        launchSpeed: this.toolOpts.spawnerLaunchSpeed,
        waterAmount: this.toolOpts.spawnerWaterAmount,
        waterRadius: this.toolOpts.waterRadius,
        keyActivate: this.toolOpts.spawnerKey,
      });
      Composite.add(this.engine.world, created);
      if (host) {
        mountBodyWithBolt(this.engine.world, host, created, start.x, start.y);
        this.sound.playAttach();
        this.showToast(`スポナーを ${host.sb?.label || '物体'} にボルト取付しました`);
      } else {
        this.sound.playSpawn();
      }
      this.vfx.spawnRing(start.x, start.y, '#818cf8', 34);
      this._renderControlsHUD();
      return;
    }

    if (tool === 'piston') {
      this.pushUndoCheckpoint();
      const dir = dist > 10 ? angle : 0;
      const host = this.mountHostBody && !this.mountHostBody.sb?._removed ? this.mountHostBody : null;
      createPiston(this.engine.world, start.x, start.y, dir, {
        hostBody: host,
        isStatic: !host,
        pistonStroke: this.toolOpts.pistonStroke,
        pistonSpeed: this.toolOpts.pistonSpeed,
      });
      if (host) {
        this.sound.playAttach();
        this.showToast(`電動ピストンを ${host.sb?.label || '物体'} にボルト取付しました`);
      } else {
        this.sound.playSpawn();
      }
      this.vfx.spawnRing(start.x, start.y, '#fbbf24', 32);
      return;
    }

    if (tool === 'fan') {
      this.pushUndoCheckpoint();
      const dir = dist > 10 ? angle : 0;
      const host = this.mountHostBody && !this.mountHostBody.sb?._removed ? this.mountHostBody : null;
      const created = createFan(start.x, start.y, dir, {
        fanMode: this.toolOpts.fanMode,
        fanPower: this.toolOpts.fanPower,
        fanRange: this.toolOpts.fanRange,
        fanWidth: this.toolOpts.fanWidth,
        fanOpenBack: this.toolOpts.fanOpenBack,
        keyActivate: this.toolOpts.fanKey,
        isStatic: !host,
      });
      Composite.add(this.engine.world, created);
      if (host) {
        mountBodyWithBolt(this.engine.world, host, created, start.x, start.y);
        this.sound.playAttach();
        this.showToast(`${created.sb.label} を ${host.sb?.label || '物体'} にボルト取付しました`);
      } else {
        this.sound.playSpawn();
      }
      this.vfx.spawnRing(start.x, start.y, this.toolOpts.fanMode === 'suck' ? '#c084fc' : '#38bdf8', 32);
      this._renderControlsHUD();
    }
  }

  _spawnDirect(tool, pt) {
    if (
      ![
        'domino',
        'tnt',
        'bomb',
        'mine',
        'blackhole',
        'ragdoll',
        'car',
        'battery',
        'switch',
        'relay',
        'electromagnet',
        'lamp',
        'meter',
      ].includes(tool)
    ) {
      return;
    }
    this.pushUndoCheckpoint();
    const world = this.engine.world;
    switch (tool) {
      case 'domino':
        Composite.add(world, createDomino(pt.x, pt.y));
        break;
      case 'tnt': {
        const tntSz = this.snapEnabled && this.toolOpts.tntSize === 48 ? this._snapSizeToGrid(48) : this.toolOpts.tntSize;
        let tx = pt.x;
        let ty = pt.y;
        if (this.snapEnabled) {
          const bl = this._snapPt({ x: pt.x - tntSz * 0.5, y: pt.y + tntSz * 0.5 });
          tx = bl.x + tntSz * 0.5;
          ty = bl.y - tntSz * 0.5;
        }
        Composite.add(
          world,
          createTNT(tx, ty, tntSz, {
            power: this.toolOpts.tntPower,
            radius: this.toolOpts.tntRadius,
            keyActivate: this.toolOpts.tntKey,
          })
        );
        this._renderControlsHUD();
        break;
      }
      case 'bomb':
        Composite.add(
          world,
          createTimedBomb(pt.x, pt.y, 22, this.toolOpts.bombTimer, {
            power: this.toolOpts.bombPower,
            radius: this.toolOpts.bombRadius,
          })
        );
        break;
      case 'mine':
        Composite.add(
          world,
          createMine(pt.x, pt.y, {
            armDelay: this.toolOpts.mineArmDelay,
            power: this.toolOpts.minePower,
            radius: this.toolOpts.mineRadius,
          })
        );
        break;
      case 'blackhole':
        Composite.add(
          world,
          createBlackHole(pt.x, pt.y, 26, this.toolOpts.blackholeMode, this.toolOpts.blackholeStrength)
        );
        break;
      case 'ragdoll':
        createRagdoll(world, pt.x, pt.y, 0.95);
        break;
      case 'car':
        createCar(
          world,
          pt.x,
          pt.y,
          this.toolOpts.carDir,
          this.toolOpts.carDriveMode === 'none' ? 0 : this.toolOpts.carSpeed,
          this.toolOpts.carDriveMode === 'arrows'
            ? {
                scale: this.toolOpts.carScale,
                driveMode: 'arrows',
                keyForward: 'ArrowRight',
                keyReverse: 'ArrowLeft',
                keyBrake: 'ArrowDown',
              }
            : {
                scale: this.toolOpts.carScale,
                driveMode: this.toolOpts.carDriveMode,
              }
        );
        this._renderControlsHUD();
        break;
      case 'battery': {
        const mode = this.toolOpts.batteryMode;
        const genSnap = mode === 'generator' ? this._findGeneratorSnapTarget(pt) : null;
        const spawnPt = genSnap ? { x: genSnap.pt.x, y: genSnap.pt.y } : pt;
        const host = genSnap ? genSnap.body : this._queryBodyAt(spawnPt, false);
        const genRadius = genSnap && mode === 'generator' ? genSnap.radius : undefined;
        const created = createBattery(world, spawnPt.x, spawnPt.y, 0, {
          powerMode: mode,
          voltageOut: this.toolOpts.batteryVoltage,
          chargeCapacity: this.toolOpts.storageCapacity,
          chargeRatio: this.toolOpts.storageChargeRatio,
          genLoadResist: this.toolOpts.genLoadResist,
          radius: genRadius,
          keyActivate: mode === 'battery' || mode === 'storage' ? this.toolOpts.batteryKey : '',
          hostBody: host,
          isStatic: mode === 'generator' ? false : !host,
        });
        if (genSnap) {
          this.sound.playAttach();
          this.vfx.spawnRing(spawnPt.x, spawnPt.y, '#38bdf8', 30);
          this.showToast(
            genSnap.kind === 'pin'
              ? `発電機を軸ピンの中心 (${genSnap.body.sb?.label || '回転体'}) にスナップ取付しました`
              : `発電機を ${genSnap.body.sb?.label || '歯車'} の中心にスナップ取付しました`
          );
        } else if (host) {
          this.sound.playAttach();
          this.showToast(`${created.sb.label} を ${host.sb?.label || '物体'} にボルト取付しました`);
        }
        this._renderControlsHUD();
        break;
      }
      case 'switch': {
        const host = this._queryBodyAt(pt, false);
        const mode = this.toolOpts.switchMode;
        const created = createSwitch(pt.x, pt.y, 0, {
          switchMode: mode,
          keyActionMode: this.toolOpts.switchKeyAction,
          pushPolarity: this.toolOpts.switchPushPolarity,
          keyActivate: mode === 'toggle' || mode === 'key' ? this.toolOpts.switchKey : '',
          isStatic: !host,
        });
        Composite.add(world, created);
        if (host) {
          mountBodyWithBolt(world, host, created, pt.x, pt.y);
          this.sound.playAttach();
          this.showToast(`${created.sb.label} を ${host.sb?.label || '物体'} にボルト取付しました`);
        }
        this._renderControlsHUD();
        break;
      }
      case 'relay': {
        const host = this._queryBodyAt(pt, false);
        const created = createRelay(pt.x, pt.y, 0, {
          relayMode: this.toolOpts.relayMode,
          relayDelay: this.toolOpts.relayDelay,
          isStatic: !host,
        });
        Composite.add(world, created);
        if (host) {
          mountBodyWithBolt(world, host, created, pt.x, pt.y);
          this.sound.playAttach();
          this.showToast(`${created.sb.label} を ${host.sb?.label || '物体'} にボルト取付しました`);
        }
        break;
      }
      case 'electromagnet': {
        const host = this._queryBodyAt(pt, false);
        const created = createElectromagnet(pt.x, pt.y, 0, {
          magnetMode: this.toolOpts.magnetMode,
          magnetPower: this.toolOpts.magnetPower,
          isStatic: !host,
        });
        Composite.add(world, created);
        if (host) {
          mountBodyWithBolt(world, host, created, pt.x, pt.y);
          this.sound.playAttach();
          this.showToast(`${created.sb.label} を ${host.sb?.label || '物体'} にボルト取付しました`);
        }
        break;
      }
      case 'lamp': {
        const host = this._queryBodyAt(pt, false);
        const created = createLamp(pt.x, pt.y, 0, {
          lampMode: this.toolOpts.lampMode,
          lampColor: this.toolOpts.lampColor,
          isStatic: !host,
        });
        Composite.add(world, created);
        if (host) {
          mountBodyWithBolt(world, host, created, pt.x, pt.y);
          this.sound.playAttach();
          this.showToast(`${created.sb.label} を ${host.sb?.label || '物体'} にボルト取付しました`);
        }
        break;
      }
      case 'meter': {
        const host = this._queryBodyAt(pt, false);
        const created = createMeter(pt.x, pt.y, 0, {
          meterMode: this.toolOpts.meterMode,
          isStatic: !host,
        });
        Composite.add(world, created);
        if (host) {
          mountBodyWithBolt(world, host, created, pt.x, pt.y);
          this.sound.playAttach();
          this.showToast(`${created.sb.label} を ${host.sb?.label || '物体'} にボルト取付しました`);
        }
        break;
      }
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
      if (this.selectedConstraint || this.selectedBodies.size > 0) {
        this._pruneSelectedBodies();
        this._syncLiveVelocityReadout();
      }
    }

    // Continuous water pouring while holding pointer with Water tool
    if (this.isPointerDown && this.activeTool === 'water' && !this.isPanning) {
      this.waterPourAccum += rawDt;
      if (this.waterPourAccum >= 0.032) {
        this.waterPourAccum = 0;
        const spread = 12 + this.toolOpts.waterRate * 2;
        this.water.spawnStream(
          this.mouseWorld.x,
          this.mouseWorld.y,
          this.toolOpts.waterRate,
          spread,
          0,
          60,
          this.toolOpts.waterRadius,
          { type: this.toolOpts.fluidType }
        );
      }
    }

    // Scale VFX nicely with playback speed when running
    this.vfx.update(this.paused ? rawDt : rawDt * Math.max(0.2, this.timeScale));

    // Deterministic fixed-timestep accumulator (always 120Hz = 8.333ms per step!)
    if (!this.paused && this.vfx.hitstopTimer <= 0) {
      this.accumulator += rawDt * this.timeScale;
      let steps = 0;
      while (this.accumulator >= FIXED_DT && steps < 12) {
        if (
          this.isPointerDown &&
          !this.isPanning &&
          this.activeTool === 'boom' &&
          this.toolOpts.boomMode !== 'blast'
        ) {
          this.sim.applyCursorForceField(
            this.mouseWorld,
            this.toolOpts.boomMode,
            this.toolOpts.boomRadius,
            this.toolOpts.boomPower,
            FIXED_DT
          );
        }
        Engine.update(this.engine, FIXED_MS);
        this.sim.update(FIXED_DT);
        this.accumulator -= FIXED_DT;
        steps++;
      }
      if (steps >= 12) this.accumulator = 0;
    } else if (this.paused) {
      this.sim.computeLaserPreview();
    }

    // Camera Follow tracking (exact lock or smooth easing + user relative drag offset!)
    if (this.followBody) {
      if (this.followBody.sb?._removed || !Composite.get(this.engine.world, this.followBody.id, 'body')) {
        this.followBody = null;
        this.followOffset = { x: 0, y: 0 };
        this._syncFollowPill();
        if (this.selectedBodies.size > 0) this._renderInspector();
        this.showToast('追従対象が消滅したためカメラ追従を解除しました');
      } else {
        const targetX = this.followBody.position.x + this.followOffset.x;
        const targetY = this.followBody.position.y + this.followOffset.y;
        if (this.followMode === 'exact' || this.isPanning) {
          this.renderer.camera.x = targetX;
          this.renderer.camera.y = targetY;
        } else {
          const followAlpha = 1 - Math.exp(-14 * rawDt);
          this.renderer.camera.x += (targetX - this.renderer.camera.x) * followAlpha;
          this.renderer.camera.y += (targetY - this.renderer.camera.y) * followAlpha;
        }
      }
    }

    const noCollideHoverEnd =
      this.isPointerDown && this.activeTool === 'noCollide' && this.dragStartBody
        ? this._queryBodyAt(this.mouseWorld, true)
        : null;
    const noCollideValidEnd =
      noCollideHoverEnd && noCollideHoverEnd !== this.dragStartBody && !noCollideHoverEnd.sb?.isBoundary
        ? noCollideHoverEnd
        : null;
    const wireGenSnap = this.activeTool === 'wire' ? this._findWireGenTarget(this.mouseWorld) : null;
    const wirePinSnap = this.activeTool === 'wire' && !wireGenSnap ? this._findWirePinTarget(this.mouseWorld) : null;
    const baseEnd =
      this.activeTool === 'noCollide' && noCollideValidEnd
        ? { x: noCollideValidEnd.position.x, y: noCollideValidEnd.position.y }
        : this.activeTool === 'noCollide'
        ? this.mouseWorld
        : this.activeTool === 'wire' && wireGenSnap
        ? wireGenSnap.pt
        : this.activeTool === 'wire' && wirePinSnap
        ? wirePinSnap.pt
        : this.activeTool === 'spring' || this.activeTool === 'rope' || this.activeTool === 'wire'
        ? this._queryBodyAt(this.mouseWorld, this.activeTool === 'wire')
          ? this.mouseWorld
          : this._snapPt(this.mouseWorld)
        : this._snapPt(this.mouseWorld);

    const constrainedRes =
      this.isPointerDown && this.dragStartWorld
        ? this._applyShiftConstraint(this.activeTool, this.dragStartWorld, baseEnd)
        : { pt: baseEnd, constrained: false };

    const beltEndGear =
      this.isPointerDown && this.activeTool === 'belt' ? this._queryPulleyAt(this.mouseWorld) : null;

    const polyDraft = (() => {
      if (this.activeTool !== 'polygon' || this.polyDraftPoints.length === 0) return null;
      const mode = this.toolOpts.polyDrawMode;
      const z = Math.max(0.4, this.renderer.camera.zoom);
      let cursorPt = this._snapPt(this.mouseWorld);
      let shiftSnapped = false;
      if (mode === 'vertex' && this.polyDraftPoints.length > 0) {
        const res = this._applyVertexAngleSnap(
          this.polyDraftPoints[this.polyDraftPoints.length - 1],
          cursorPt
        );
        cursorPt = res.pt;
        shiftSnapped = res.snapped;
      }
      const closeReady =
        mode === 'vertex' &&
        this.polyDraftPoints.length >= 3 &&
        Math.hypot(cursorPt.x - this.polyDraftPoints[0].x, cursorPt.y - this.polyDraftPoints[0].y) <= 18 / z;
      return {
        points: this.polyDraftPoints,
        mode,
        material: this.toolOpts.polyMaterial,
        cursorPt,
        closeReady,
        shiftSnapped,
      };
    })();

    const uiState = {
      tool: this.activeTool,
      mouseWorld: this.mouseWorld,
      snappedWorld: this._snapPt(this.mouseWorld),
      snapEnabled: this.snapEnabled,
      gridStep: this.gridStep,
      thermography: this.viz.thermal,
      vizThermal: this.viz.thermal,
      vizWind: this.viz.wind,
      vizVoltage: this.viz.voltage,
      worldTheme: this.worldTheme,
      paused: this.paused,
      followBody: this.followBody,
      polyDraft,
      laserColor: this.toolOpts.laserColor,
      mirrorMode: this.toolOpts.mirrorMode,
      thermalMode: this.toolOpts.thermalMode,
      fanMode: this.toolOpts.fanMode,
      fanWidth: this.toolOpts.fanWidth,
      fanRange: this.toolOpts.fanRange,
      fanOpenBack: this.toolOpts.fanOpenBack,
      pistonStroke: this.toolOpts.pistonStroke,
      thrusterScale: this.toolOpts.thrusterScale,
      wireGenSnap,
      wirePinSnap,
      wireDragPinTag: Boolean(this.wireStartPort === 'pin' || wirePinSnap),
      noCollideUnlinkPreview: Boolean(
        noCollideValidEnd && hasCustomNoCollidePair(this.dragStartBody, noCollideValidEnd)
      ),
      fluidType: this.toolOpts.fluidType,
      waterSpread: 12 + this.toolOpts.waterRate * 2,
      grabConstraint: this.grabConstraint,
      hoveredBody: this.hoveredBody,
      selectedBody: this.selectedBody,
      selectedBodies: this.selectedBodies,
      selectedFluids: this.selectedFluids,
      selectedConstraint: this.selectedConstraint,
      selectedWire: this.selectedWire,
      boomMode: this.toolOpts.boomMode,
      boomRadius: this.toolOpts.boomRadius,
      cursorForceFieldActive: Boolean(
        this.isPointerDown &&
          !this.isPanning &&
          this.activeTool === 'boom' &&
          this.toolOpts.boomMode !== 'blast'
      ),
      isRightErasing: this.isRightErasing,
      boxSelect: this.boxSelectStart
        ? {
            start: this.boxSelectStart,
            end: this.boxSelectEnd || this.mouseWorld,
            count: this.selectedBodies.size || this.selectedFluids.size,
          }
        : null,
      shiftConstrained: constrainedRes.constrained,
      beltStartGear: this.beltStartGear,
      beltEndGear,
      beltToothed: this.toolOpts.beltToothed,
      mountHostBody:
        this.isPointerDown &&
        (this.activeTool === 'gear' ||
          this.activeTool === 'thruster' ||
          this.activeTool === 'spawner' ||
          this.activeTool === 'laser' ||
          this.activeTool === 'mirror' ||
          this.activeTool === 'photoSensor' ||
          this.activeTool === 'thermal' ||
          this.activeTool === 'piston' ||
          this.activeTool === 'fan')
          ? this.mountHostBody
          : null,
      gearMountType: this.toolOpts.gearMountType,
      generatorSnapTarget: this._findGeneratorSnapTarget(this.mouseWorld),
      rotateGizmo: this._computeRotateGizmo(),
      dragPreview:
        this.isPointerDown && this.dragStartWorld
          ? { start: this.dragStartWorld, end: constrainedRes.pt, tool: this.activeTool }
          : null,
    };

    this.renderer.render(rawDt, uiState);
    requestAnimationFrame((t) => this._loop(t));
  }

  _syncLiveVelocityReadout() {
    // Also live-update pin constraint electric voltage when a pin is selected!
    if (this.selectedConstraint && !this.selectedConstraint._sbRemoved) {
      const pv = document.querySelector('#insp-body span[data-pin-volt-readout="1"]');
      if (pv) {
        const c = this.selectedConstraint;
        const driven = (c.bodyB && !c.bodyB.isStatic && c.bodyB) || (c.bodyA && !c.bodyA.isStatic && c.bodyA) || null;
        const host = driven === c.bodyB ? c.bodyA : c.bodyB;
        const axleV = Math.max(
          driven?.sb?.axleVoltage || 0,
          driven?.sb?.voltage || 0,
          host?.sb?.voltage || 0
        );
        const pinTag = (driven?.sb?.axleVoltage || 0) >= 3 ? ' · 軸ピン給電' : axleV >= 3 ? ' · 通電中' : '';
        pv.textContent = `${axleV.toFixed(1)}V${pinTag}`;
      }
      return;
    }

    const b = this.selectedBody;
    if (!b || b.sb?._removed) return;
    const angSlider = document.querySelector('#insp-body input[data-angle-slider="1"]');
    const angInput = document.querySelector('#insp-body input[data-angle-input="1"]');
    if (angSlider && document.activeElement !== angSlider && document.activeElement !== angInput) {
      const deg = this._normalizeAngleDeg(b.angle);
      angSlider.value = deg;
      if (angInput) angInput.value = String(deg);
    }
    if (!b.isStatic && !b.isSensor) {
      const vxEl = document.querySelector('#insp-body input[data-vel-key="vx"]');
      const vyEl = document.querySelector('#insp-body input[data-vel-key="vy"]');
      const omEl = document.querySelector('#insp-body input[data-vel-key="omega"]');
      if (vxEl && document.activeElement !== vxEl) vxEl.value = Math.round(b.velocity.x * FIXED_HZ);
      if (vyEl && document.activeElement !== vyEl) vyEl.value = Math.round(b.velocity.y * FIXED_HZ);
      if (omEl && document.activeElement !== omEl) omEl.value = (b.angularVelocity * FIXED_HZ).toFixed(1);
    }
    const tInputEl = document.querySelector('#insp-body input[data-temp-input="1"]');
    const tNoteEl = document.querySelector('#insp-body span[data-temp-note="1"]');
    const tSlider = document.querySelector('#insp-body input[data-temp-slider="1"]');
    if (b.sb?.temp !== undefined) {
      const avg = Math.round(b.sb.temp);
      if (tInputEl && document.activeElement !== tInputEl && document.activeElement !== tSlider) {
        tInputEl.value = String(avg);
      }
      if (tSlider && document.activeElement !== tSlider && document.activeElement !== tInputEl) {
        tSlider.value = avg;
      }
      if (tNoteEl) {
        const hi = Math.round(b.sb.maxTemp ?? avg);
        const lo = Math.round(b.sb.minTemp ?? avg);
        const gradStr = hi - lo >= 35 ? `(${lo}..${hi})` : '';
        tNoteEl.textContent = `${gradStr}${b.sb.burning ? ' 燃焼' : ''}`.trim();
      }
    }
    const vReadout = document.querySelector('#insp-body span[data-volt-readout="1"]');
    if (vReadout && b.sb) {
      const curV =
        b.sb.kind === 'battery' && b.sb.powerMode === 'generator'
          ? b.sb.generatedVoltage || 0
          : b.sb.voltage || 0;
      vReadout.textContent = `${curV.toFixed(1)}V${b.sb.conductive ? ' · 導体' : ''}`;
    }
    const cInputEl = document.querySelector('#insp-body input[data-charge-input="1"]');
    const cStateEl = document.querySelector('#insp-body span[data-charge-state-note="1"]');
    const cSlider = document.querySelector('#insp-body input[data-charge-slider="1"]');
    if (b.sb?.powerMode === 'storage') {
      const cap = Math.max(20, b.sb.chargeCapacity || 100);
      const pct = Math.round(((b.sb.charge ?? 0) / cap) * 100);
      const stLbl =
        b.sb.chargeState === 'charging' ? '充電中' : b.sb.chargeState === 'discharging' ? '放電中' : '待機';
      if (cStateEl) cStateEl.textContent = `(${stLbl})`;
      if (cInputEl && document.activeElement !== cInputEl && document.activeElement !== cSlider) {
        cInputEl.value = String(pct);
      }
      if (cSlider && document.activeElement !== cSlider && document.activeElement !== cInputEl) {
        cSlider.value = pct;
      }
    }
    const glReadout = document.querySelector('#insp-body span[data-genload-readout="1"]');
    if (glReadout && b.sb?.powerMode === 'generator') {
      glReadout.textContent = `${(b.sb.genLoad || 0).toFixed(2)} load`;
    }
    const sensStatus = document.querySelector('#insp-body span[data-sensor-status="1"]');
    if (sensStatus && b.sb?.kind === 'photoSensor') {
      sensStatus.textContent = b.sb.sensorLit
        ? b.sb.sensorActiveOut
          ? `受光中 · 出力ON (${Math.round(b.sb.voltageOut || 12)}V)`
          : '受光中 · 待機(0V)'
        : b.sb.sensorActiveOut
        ? `遮断検知 · 出力ON (${Math.round(b.sb.voltageOut || 12)}V)`
        : '待機中 (0V)';
    }
    const meterReadout = document.querySelector('#insp-body span[data-meter-readout="1"]');
    if (meterReadout && b.sb?.kind === 'meter') {
      meterReadout.textContent = this.renderer._getMeterReading(b.sb, b).text;
    }
  }

  _updateHUD() {
    document.getElementById('hud-fps').textContent = this.currentFps;
    document.getElementById('hud-bodies').textContent = this.sim.getDynamicBodyCount();
    this._renderControlsHUD();
    if (this.settingsModalOpen && this.activeSettingsTab === 'sim') {
      this._syncSettingsFluidBadge();
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new KineticLabApp();
});
