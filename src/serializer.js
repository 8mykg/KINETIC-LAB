// Lossless Scene Serializer, Deserializer, and Undo/Redo History Manager
// Preserves all rigid bodies, compound parts (gears, belts, cars, ragdolls, ropes),
// constraints (pins, paired bolts, springs, wires), collision exclusions (sbIgnore & layers),
// 2D internal temperature grids (tGrid), and SPH fluid particles (water & moltenMetal).

import {
  AMBIENT_TEMP,
  ensureCountersAbove,
  assignBodyExplicitId,
  setBodyLayerMask,
  setBodyStaticSafe,
  setBodyUniformTemp,
  syncBodyTempStats,
  ignoreCollisionPair,
  reconstructPartBody,
  normalizeWorldBounds,
  computeWorldBoundsState,
  createArenaBoundaries,
  createWoodBox,
  createRockBlock,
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
  createThermalEmitter,
  createSpawner,
  createThruster,
  createVoidBlock,
  createBlackHole,
  createWall,
  createFreehandPolygon,
  createBattery,
  createSwitch,
  createRelay,
  createElectromagnet,
  createPiston,
  createLamp,
  createMeter,
  createFan,
  setBodyAxisLock,
} from './entities.js';

import { FLUID_TYPES, FLUID_CODE_TO_TYPE } from './water.js';

const { Body, Composite, Constraint } = window.Matter;

export const SCENE_FORMAT_VERSION = 1;

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const r4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;
const r6 = (n) => Math.round((Number(n) || 0) * 1000000) / 1000000;

const SERIALIZABLE_SB_KEYS = [
  'kind',
  'label',
  'material',
  'w',
  'h',
  'initW',
  'initH',
  'radius',
  'pitchRadius',
  'coreRadius',
  'teeth',
  'partName',
  'toothed',
  'hasLug',
  'linkLen',
  'initAng',
  'color',
  'accent',
  'customColor',
  'polyMaterial',
  'localMinX',
  'localMinY',
  'localOutline',
  'groupId',
  'groupName',
  'zIndex',
  'layerMask',
  'customIgnoreIds',
  'destructible',
  'explosive',
  '_ignited',
  'armed',
  'isMine',
  'armDelay',
  'fuseTimer',
  'maxFuse',
  'lastBeepSecond',
  'blastPower',
  'blastRadius',
  'blastImpulse',
  'motorRadPerSec',
  'motorTorque',
  'separateBrakeTorque',
  'brakeTorque',
  'motorBrake',
  'conveyorSpeed',
  'beltOffset',
  'activeSpeed',
  'bounceStrength',
  'prismSize',
  'laserActive',
  'laserRange',
  'laserColor',
  'laserPower',
  'mirrorMode',
  'reflectivity',
  'refractiveIndex',
  'dispersion',
  'sensorTrigger',
  'sensorFilter',
  'sensorLit',
  'sensorActiveOut',
  'sensorHitColor',
  'thermalMode',
  'thermalPower',
  'thermalRange',
  'active',
  'spawnType',
  'interval',
  'launchSpeed',
  'waterAmount',
  'waterRadius',
  'timer',
  'thrust',
  'thrusterScale',
  'selfHeat',
  'alwaysOn',
  'filterMode',
  'gravityMode',
  'pullStrength',
  'pullAccel',
  'pullRadius',
  'spinPhase',
  'keyForward',
  'keyReverse',
  'keyBrake',
  'keyActivate',
  'isFiring',
  'burning',
  'burnFuel',
  'acidCorrosion',
  'meltProgress',
  'meltDropAccum',
  'tNx',
  'tNy',
  'temp',
  'minTemp',
  'maxTemp',
  // Electrical & circuit properties
  'conductive',
  'electricControlled',
  'powerMode',
  'voltageOut',
  'powerOn',
  'generatedVoltage',
  'genLoadResist',
  'genLoad',
  'charge',
  'chargeCapacity',
  'chargeState',
  'chargeRate',
  'switchMode',
  'keyActionMode',
  'pushPolarity',
  'switchOn',
  'relayMode',
  'relayDelay',
  'relayTimer',
  'relayOutputOn',
  'relayOutputV',
  'magnetMode',
  'magnetPower',
  'magnetRange',
  'pistonStroke',
  'pistonSpeed',
  'pistonExt',
  'pistonBaseId',
  'lampMode',
  'lampColor',
  'litLevel',
  'meterMode',
  'lockX',
  'lockY',
  'lockAngle',
  'lockAnchorX',
  'lockAnchorY',
  'lockAnchorAngle',
  'voltage',
  'axleVoltage',
  // Wind & Fan properties
  'fanMode',
  'fanPower',
  'fanRange',
  'fanWidth',
  'fanOpenBack',
  'fanActive',
];

export function serializeScene(engine, water = null, meta = {}) {
  const world = engine.world;
  const allBodies = Composite.allBodies(world);
  const bodies = [];

  for (let i = 0; i < allBodies.length; i++) {
    const b = allBodies[i];
    const sb = b.sb;
    if (!sb || sb.isBoundary || sb.kind === 'ground' || sb._removed) continue;

    const sbOut = {};
    for (let k = 0; k < SERIALIZABLE_SB_KEYS.length; k++) {
      const key = SERIALIZABLE_SB_KEYS[k];
      if (sb[key] !== undefined && typeof sb[key] !== 'function') {
        if (key === 'localOutline' && Array.isArray(sb[key])) {
          sbOut[key] = sb[key].map((p) => ({ x: r2(p.x), y: r2(p.y) }));
        } else {
          sbOut[key] = Array.isArray(sb[key]) ? [...sb[key]] : sb[key];
        }
      }
    }
    // Preserve finite vs Infinite HP explicitly (JSON turns Infinity into null!)
    sbOut.maxHp = Number.isFinite(sb.maxHp) ? r2(sb.maxHp) : null;
    sbOut.hp = Number.isFinite(sb.hp) ? r2(sb.hp) : null;
    sbOut.tGrid = sb.tGrid ? Array.from(sb.tGrid, (v) => r2(v)) : null;

    const finiteDensity =
      Number.isFinite(b.density) && b.density > 0 ? b.density : sb.baseDensity || 0.002;

    bodies.push({
      id: sb.id,
      kind: sb.kind,
      x: r4(b.position.x),
      y: r4(b.position.y),
      angle: r6(b.angle),
      vx: r6(b.velocity.x),
      vy: r6(b.velocity.y),
      omega: r6(b.angularVelocity),
      isStatic: Boolean(b.isStatic),
      isSensor: Boolean(b.isSensor),
      friction: r4(b.friction),
      frictionAir: r4(b.frictionAir),
      restitution: r4(b.restitution),
      density: r6(finiteDensity),
      cfGroup: b.collisionFilter?.group || 0,
      ignoreIds: b.collisionFilter?.sbIgnore ? [...b.collisionFilter.sbIgnore] : [],
      sb: sbOut,
    });
  }

  // Serialize constraints (preserving paired bolt <-> boltAux links and exact world-axis offsets)
  const rawConstraints = Composite.allConstraints(world).filter((c) => c.sb && !c._sbRemoved);
  const cIdxMap = new Map();
  for (let i = 0; i < rawConstraints.length; i++) {
    cIdxMap.set(rawConstraints[i], i);
  }

  const constraints = [];
  for (let i = 0; i < rawConstraints.length; i++) {
    const c = rawConstraints[i];
    const csb = c.sb;
    constraints.push({
      bodyAId: c.bodyA?.sb && !c.bodyA.sb.isBoundary ? c.bodyA.sb.id : null,
      pointA: { x: r4(c.pointA?.x || 0), y: r4(c.pointA?.y || 0) },
      bodyBId: c.bodyB?.sb && !c.bodyB.sb.isBoundary ? c.bodyB.sb.id : null,
      pointB: { x: r4(c.pointB?.x || 0), y: r4(c.pointB?.y || 0) },
      stiffness: r4(c.stiffness ?? 1),
      damping: r4(c.damping ?? 0),
      length: r4(c.length ?? 0),
      companionIdx: csb.companion && cIdxMap.has(csb.companion) ? cIdxMap.get(csb.companion) : -1,
      sb: {
        kind: csb.kind,
        breakable: Boolean(csb.breakable),
        breakStretch: csb.breakStretch,
      },
    });
  }

  // Compact fluid particle tuples: [x, y, vx, vy, r, typeCode(0..4), temp, flags]
  // typeCode: 0=water, 1=moltenMetal, 2=oil, 3=magma, 4=acid (backward compatible with v1 0|1!)
  const fluids = [];
  if (water && water.particles.length > 0) {
    const pts = water.particles;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const code = FLUID_TYPES[p.type]?.code ?? 0;
      const tup = [
        r2(p.x),
        r2(p.y),
        r2(p.vx),
        r2(p.vy),
        p.r,
        code,
        r2(p.temp ?? AMBIENT_TEMP),
      ];
      if (p.type === 'oil' && (p.burning || (p.fuel ?? 1) < 0.99)) {
        tup.push(p.burning ? 1 : 0, r2(p.fuel ?? 1));
      } else if (p.type === 'acid' && (p.acidPotency ?? 1) < 0.99) {
        tup.push(0, r2(p.acidPotency ?? 1));
      }
      fluids.push(tup);
    }
  }

  const wires = meta.electric ? meta.electric.serializeWires() : [];
  const wind = meta.wind ? meta.wind.serializeConfig() : null;
  const worldBounds = meta.worldBounds ? normalizeWorldBounds(meta.worldBounds) : null;
  const worldTheme = meta.worldTheme ? { ...meta.worldTheme } : null;

  return {
    app: 'KINETIC_LAB_2D',
    version: SCENE_FORMAT_VERSION,
    timestamp: Date.now(),
    gravity: {
      x: r4(engine.gravity.x),
      y: r4(engine.gravity.y),
    },
    wind,
    worldBounds,
    worldTheme,
    camera: meta.camera
      ? {
          x: r2(meta.camera.x),
          y: r2(meta.camera.y),
          zoom: r4(meta.camera.zoom),
        }
      : null,
    bodies,
    constraints,
    wires,
    fluids,
  };
}

function buildBodyFromSnapshot(world, snap) {
  const sb = snap.sb || {};
  const x = snap.x;
  const y = snap.y;
  const baseOpts = {
    angle: 0, // Applied consistently via Body.setAngle after construction
    isStatic: false, // Applied safely via setBodyStaticSafe after construction
    friction: snap.friction,
    restitution: snap.restitution,
    density: Number.isFinite(snap.density) && snap.density > 0 ? snap.density : undefined,
    destructible: sb.destructible,
    temp: sb.temp ?? AMBIENT_TEMP,
  };

  let body = null;
  let alreadyInWorld = false;

  switch (snap.kind) {
    case 'wood':
      body = createWoodBox(x, y, sb.w, sb.h, baseOpts);
      break;
    case 'rock':
      body = createRockBlock(x, y, sb.w, sb.h, { ...baseOpts, temp: sb.temp });
      break;
    case 'ice':
      body = createIceBlock(x, y, sb.w, sb.h, baseOpts);
      break;
    case 'metal':
      body = createMetalBlock(x, y, sb.w, sb.h, baseOpts);
      break;
    case 'glass':
      body = createGlassPane(x, y, sb.w, sb.h, baseOpts);
      break;
    case 'domino':
      body = createDomino(x, y, sb.w, sb.h, { angle: 0, color: sb.color });
      break;
    case 'ball':
      body = createSuperBall(x, y, sb.radius, { ...baseOpts, color: sb.color });
      break;
    case 'metalBall':
      body = createHeavyBall(x, y, sb.radius, baseOpts);
      break;
    case 'tnt':
      body = createTNT(x, y, sb.w, {
        ...baseOpts,
        power: sb.blastPower,
        radius: sb.blastRadius,
        keyActivate: sb.keyActivate,
      });
      break;
    case 'bomb':
      body = createTimedBomb(x, y, sb.radius, sb.maxFuse || 2.5, {
        power: sb.blastPower,
        radius: sb.blastRadius,
        keyActivate: sb.keyActivate,
      });
      break;
    case 'mine':
      body = createMine(x, y, {
        armDelay: sb.armDelay ?? 0,
        power: sb.blastPower,
        radius: sb.blastRadius,
        keyActivate: sb.keyActivate,
      });
      break;
    case 'wall':
      body = createWall(x, y, sb.w, sb.h, 0);
      break;
    case 'polygon': {
      const worldPts = Array.isArray(sb.localOutline)
        ? sb.localOutline.map((p) => ({ x: x + p.x, y: y + p.y }))
        : null;
      body = worldPts
        ? createFreehandPolygon(worldPts, {
            polyMaterial: sb.polyMaterial || 'wood',
            isStatic: false,
            friction: snap.friction,
            restitution: snap.restitution,
            density: Number.isFinite(snap.density) && snap.density > 0 ? snap.density : undefined,
            destructible: sb.destructible,
            temp: sb.temp ?? AMBIENT_TEMP,
            alreadySimplified: true,
          })
        : null;
      break;
    }
    case 'bouncer':
      body = createBouncer(x, y, sb.w, sb.h, 0, sb.bounceStrength ?? 18);
      break;
    case 'conveyor':
      body = createConveyor(x, y, sb.w, sb.h, 0, sb.conveyorSpeed ?? 5, {
        keyForward: sb.keyForward,
        keyReverse: sb.keyReverse,
      });
      break;
    case 'gear': {
      const res = createGear(world, x, y, sb.radius, sb.teeth, sb.motorRadPerSec ?? 0, {
        skipPin: true,
        keyForward: sb.keyForward,
        keyReverse: sb.keyReverse,
        keyBrake: sb.keyBrake,
      });
      body = res.body;
      alreadyInWorld = true;
      break;
    }
    case 'laser':
      body = createLaserEmitter(x, y, 0, {
        isStatic: Boolean(snap.isStatic),
        laserActive: sb.laserActive ?? true,
        laserRange: sb.laserRange,
        laserColor: sb.laserColor,
        laserPower: sb.laserPower,
        keyActivate: sb.keyActivate,
      });
      break;
    case 'mirror':
      body = createMirror(x, y, sb.w, sb.h, 0, {
        isStatic: Boolean(snap.isStatic),
        mirrorMode: sb.mirrorMode,
        reflectivity: sb.reflectivity,
      });
      break;
    case 'prism':
      body = createPrism(x, y, sb.prismSize || 58, 0, {
        isStatic: Boolean(snap.isStatic),
        refractiveIndex: sb.refractiveIndex,
        dispersion: sb.dispersion,
      });
      break;
    case 'photoSensor':
      body = createPhotoSensor(x, y, 0, {
        isStatic: Boolean(snap.isStatic),
        sensorTrigger: sb.sensorTrigger,
        sensorFilter: sb.sensorFilter,
        voltageOut: sb.voltageOut,
      });
      break;
    case 'thermal':
      body = createThermalEmitter(x, y, 0, {
        isStatic: Boolean(snap.isStatic),
        mode: sb.thermalMode,
        power: sb.thermalPower,
        range: sb.thermalRange,
        active: sb.active ?? true,
        keyActivate: sb.keyActivate,
      });
      break;
    case 'spawner':
      body = createSpawner(x, y, sb.spawnType, sb.interval, 0, {
        isStatic: Boolean(snap.isStatic),
        launchSpeed: sb.launchSpeed,
        waterAmount: sb.waterAmount,
        waterRadius: sb.waterRadius,
        keyActivate: sb.keyActivate,
      });
      break;
    case 'thruster':
      body = createThruster(world, x, y, 0, {
        isStatic: Boolean(snap.isStatic),
        thrust: sb.thrust,
        scale: sb.thrusterScale ?? 1.0,
        selfHeat: Boolean(sb.selfHeat),
        alwaysOn: sb.alwaysOn,
        keyActivate: sb.keyActivate,
      });
      alreadyInWorld = true;
      break;
    case 'void':
      body = createVoidBlock(x, y, sb.w, sb.h, 0, sb.filterMode || 'all');
      break;
    case 'blackhole':
      body = createBlackHole(x, y, sb.radius, sb.gravityMode, sb.pullStrength, {
        keyActivate: sb.keyActivate,
      });
      break;
    case 'battery':
      body = createBattery(world, x, y, 0, {
        powerMode: sb.powerMode,
        voltageOut: sb.voltageOut,
        powerOn: sb.powerOn,
        charge: sb.charge,
        chargeCapacity: sb.chargeCapacity,
        genLoadResist: sb.genLoadResist,
        keyActivate: sb.keyActivate,
        radius: sb.radius,
        w: sb.w,
        h: sb.h,
        isStatic: Boolean(snap.isStatic),
        skipPin: true,
      });
      alreadyInWorld = true;
      break;
    case 'switch':
      body = createSwitch(x, y, 0, {
        switchMode: sb.switchMode,
        keyActionMode: sb.keyActionMode,
        pushPolarity: sb.pushPolarity,
        switchOn: sb.switchOn,
        keyActivate: sb.keyActivate,
        w: sb.w,
        h: sb.h,
        isStatic: Boolean(snap.isStatic),
      });
      break;
    case 'relay':
      body = createRelay(x, y, 0, {
        relayMode: sb.relayMode,
        relayDelay: sb.relayDelay,
        w: sb.w,
        h: sb.h,
        isStatic: Boolean(snap.isStatic),
      });
      break;
    case 'electromagnet':
      body = createElectromagnet(x, y, 0, {
        magnetMode: sb.magnetMode,
        magnetPower: sb.magnetPower,
        magnetRange: sb.magnetRange,
        w: sb.w,
        h: sb.h,
        isStatic: Boolean(snap.isStatic),
      });
      break;
    case 'piston': {
      const res = createPiston(world, x, y, 0, {
        pistonStroke: sb.pistonStroke,
        pistonSpeed: sb.pistonSpeed,
        pistonExt: sb.pistonExt,
        w: sb.w,
        h: sb.h,
        isStatic: Boolean(snap.isStatic),
        skipHead: true,
      });
      body = res.base;
      alreadyInWorld = true;
      break;
    }
    case 'lamp':
      body = createLamp(x, y, 0, {
        lampMode: sb.lampMode,
        lampColor: sb.lampColor,
        w: sb.w,
        h: sb.h,
        isStatic: Boolean(snap.isStatic),
      });
      break;
    case 'meter':
      body = createMeter(x, y, 0, {
        meterMode: sb.meterMode,
        w: sb.w,
        h: sb.h,
        isStatic: Boolean(snap.isStatic),
      });
      break;
    case 'fan':
      body = createFan(x, y, 0, {
        fanMode: sb.fanMode,
        fanPower: sb.fanPower,
        fanRange: sb.fanRange,
        fanWidth: sb.fanWidth ?? sb.h,
        fanOpenBack: Boolean(sb.fanOpenBack),
        fanActive: sb.fanActive,
        electricControlled: sb.electricControlled,
        keyActivate: sb.keyActivate,
        w: sb.w,
        h: sb.h,
        isStatic: Boolean(snap.isStatic),
      });
      break;
    case 'carBody':
    case 'wheel':
    case 'ragdollPart':
    case 'ropeLink':
    case 'beltLink':
    case 'pistonHead':
      body = reconstructPartBody(snap);
      break;
    default:
      return null;
  }

  return body ? { body, alreadyInWorld } : null;
}

export function deserializeScene(data, engine, sim, water, arenaW = 1400, arenaH = 820) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.bodies)) {
    throw new Error('無効なシーンJSONデータです');
  }

  const world = engine.world;
  Composite.clear(world, false);
  water?.clear();
  sim?.electric?.clear();
  sim?.clearKeys();
  sim?.resetStats();

  const boundsState = computeWorldBoundsState(arenaW, arenaH, data.worldBounds || null);
  const createdBounds = createArenaBoundaries(world, arenaW, arenaH, boundsState);
  if (sim) {
    sim.worldBounds = boundsState;
    sim.boundaries = createdBounds;
  }

  if (data.gravity && Number.isFinite(data.gravity.x) && Number.isFinite(data.gravity.y)) {
    engine.gravity.x = data.gravity.x;
    engine.gravity.y = data.gravity.y;
  }
  sim?.wind?.deserializeConfig(data.wind || null);

  const idToBody = new Map();
  const negGroupMap = new Map();
  let maxEntityId = 0;
  let maxGroupId = 0;

  // 1. Reconstruct all bodies
  for (let i = 0; i < data.bodies.length; i++) {
    const snap = data.bodies[i];
    const built = buildBodyFromSnapshot(world, snap);
    if (!built) continue;
    const { body, alreadyInWorld } = built;
    const sb = snap.sb || {};

    assignBodyExplicitId(body, snap.id);
    if (snap.id > maxEntityId) maxEntityId = snap.id;
    if (sb.groupId && sb.groupId > maxGroupId) maxGroupId = sb.groupId;

    // Position & rotation BEFORE static lock so vertices & inertia match exact saved pose
    Body.setPosition(body, { x: snap.x, y: snap.y });
    Body.setAngle(body, snap.angle || 0);
    setBodyStaticSafe(body, Boolean(snap.isStatic));
    body.isSensor = Boolean(snap.isSensor);

    if (!body.isStatic) {
      Body.setVelocity(body, { x: snap.vx || 0, y: snap.vy || 0 });
      Body.setAngularVelocity(body, snap.omega || 0);
    }

    if (Number.isFinite(snap.friction)) body.friction = snap.friction;
    if (Number.isFinite(snap.frictionAir)) body.frictionAir = snap.frictionAir;
    if (Number.isFinite(snap.restitution)) body.restitution = snap.restitution;

    // Remap negative Matter.js collision groups (cars / ragdolls) to fresh negative IDs
    if (snap.cfGroup < 0) {
      if (!negGroupMap.has(snap.cfGroup)) {
        negGroupMap.set(snap.cfGroup, Body.nextGroup(true));
      }
      const mappedGroup = negGroupMap.get(snap.cfGroup);
      body.collisionFilter.group = mappedGroup;
      if (body.parts && body.parts.length > 1) {
        for (let p = 1; p < body.parts.length; p++) {
          body.parts[p].collisionFilter.group = mappedGroup;
        }
      }
    }

    // Restore sb metadata fields cleanly
    for (let k = 0; k < SERIALIZABLE_SB_KEYS.length; k++) {
      const key = SERIALIZABLE_SB_KEYS[k];
      if (sb[key] !== undefined && key !== 'tNx' && key !== 'tNy') {
        if (key === 'localOutline' && Array.isArray(sb[key])) {
          body.sb[key] = sb[key].map((p) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 }));
        } else {
          body.sb[key] = Array.isArray(sb[key]) ? [...sb[key]] : sb[key];
        }
      }
    }
    body.sb.maxHp = Number.isFinite(sb.maxHp) ? sb.maxHp : Infinity;
    body.sb.hp = Number.isFinite(sb.hp) ? sb.hp : body.sb.maxHp;

    if (sb.layerMask !== undefined) {
      setBodyLayerMask(body, sb.layerMask);
    }

    // Re-apply infinite inertia cleanly when restoring a rotation-locked dynamic body
    if (!body.isStatic && body.sb.lockAngle) {
      const savedAnc = body.sb.lockAnchorAngle;
      setBodyAxisLock(body, 'angle', true);
      if (Number.isFinite(savedAnc)) body.sb.lockAnchorAngle = savedAnc;
    }

    // Restore 2D local thermal grid (tGrid) accurately
    if (Array.isArray(sb.tGrid) && body.sb.tGrid && sb.tGrid.length === body.sb.tGrid.length) {
      for (let gi = 0; gi < sb.tGrid.length; gi++) {
        body.sb.tGrid[gi] = Number.isFinite(sb.tGrid[gi]) ? sb.tGrid[gi] : AMBIENT_TEMP;
      }
      syncBodyTempStats(body);
    } else if (Number.isFinite(sb.temp)) {
      setBodyUniformTemp(body, sb.temp);
    }

    if (!alreadyInWorld) {
      Composite.add(world, body);
    }
    idToBody.set(body.sb.id, body);
  }

  // 2. Restore per-pair collision exclusions (sbIgnore + customIgnoreIds)
  for (let i = 0; i < data.bodies.length; i++) {
    const snap = data.bodies[i];
    const bA = idToBody.get(snap.id);
    if (!bA) continue;
    if (Array.isArray(snap.ignoreIds)) {
      for (let j = 0; j < snap.ignoreIds.length; j++) {
        const bB = idToBody.get(snap.ignoreIds[j]);
        if (bB) ignoreCollisionPair(bA, bB);
      }
    }
    if (Array.isArray(bA.sb?.customIgnoreIds)) {
      bA.sb.customIgnoreIds = bA.sb.customIgnoreIds.filter((pid) => idToBody.has(pid) && pid !== bA.sb.id);
      for (let j = 0; j < bA.sb.customIgnoreIds.length; j++) {
        const bB = idToBody.get(bA.sb.customIgnoreIds[j]);
        if (bB) ignoreCollisionPair(bA, bB);
      }
    }
  }

  // 3. Reconstruct constraints & paired bolt companions
  const createdConstraints = [];
  const rawC = Array.isArray(data.constraints) ? data.constraints : [];
  for (let i = 0; i < rawC.length; i++) {
    const cs = rawC[i];
    const bodyA = cs.bodyAId != null ? idToBody.get(cs.bodyAId) || null : null;
    const bodyB = cs.bodyBId != null ? idToBody.get(cs.bodyBId) || null : null;
    if (cs.bodyAId != null && !bodyA) {
      createdConstraints.push(null);
      continue;
    }
    if (cs.bodyBId != null && !bodyB) {
      createdConstraints.push(null);
      continue;
    }
    const c = Constraint.create({
      bodyA: bodyA || undefined,
      pointA: { x: cs.pointA?.x || 0, y: cs.pointA?.y || 0 },
      bodyB: bodyB || undefined,
      pointB: { x: cs.pointB?.x || 0, y: cs.pointB?.y || 0 },
      stiffness: cs.stiffness ?? 1,
      damping: cs.damping ?? 0,
      length: cs.length ?? 0,
    });
    c.sb = {
      kind: cs.sb?.kind || 'pin',
      breakable: Boolean(cs.sb?.breakable),
      breakStretch: cs.sb?.breakStretch,
      graceSteps: 0,
    };
    createdConstraints.push(c);
    Composite.add(world, c);
  }

  for (let i = 0; i < rawC.length; i++) {
    const compIdx = rawC[i].companionIdx;
    if (compIdx >= 0 && createdConstraints[i] && createdConstraints[compIdx]) {
      createdConstraints[i].sb.companion = createdConstraints[compIdx];
    }
  }

  // 4. Restore Electrical Wires (backward-compatible with older v1 snapshots lacking wires)
  if (sim?.electric) {
    sim.electric.deserializeWires(data.wires || [], idToBody);
  }

  // 5. Restore SPH fluid particles (water / moltenMetal / oil / magma / acid + temperature & state)
  if (water && Array.isArray(data.fluids)) {
    for (let i = 0; i < data.fluids.length; i++) {
      const f = data.fluids[i];
      if (!Array.isArray(f) || f.length < 4) continue;
      const type = FLUID_CODE_TO_TYPE[f[5]] || 'water';
      const opts = {
        type,
        temp: Number.isFinite(f[6]) ? f[6] : undefined,
      };
      if (type === 'oil') {
        if (f[7] === 1) opts.burning = true;
        if (Number.isFinite(f[8])) opts.fuel = f[8];
      } else if (type === 'acid' && Number.isFinite(f[8])) {
        opts.acidPotency = f[8];
      }
      water.spawnDrop(f[0], f[1], f[2], f[3], f[4] || 6, opts);
    }
  }

  ensureCountersAbove(maxEntityId, maxGroupId);
  return { idToBody, camera: data.camera || null, worldTheme: data.worldTheme || null };
}

export class HistoryManager {
  constructor(maxDepth = 50) {
    this.maxDepth = maxDepth;
    this.undoStack = [];
    this.redoStack = [];
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }

  get canRedo() {
    return this.redoStack.length > 0;
  }

  push(snapshot) {
    if (!snapshot) return;
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
  }

  popLatest() {
    return this.undoStack.pop() || null;
  }

  undo(currentSnapshot) {
    if (this.undoStack.length === 0) return null;
    const prev = this.undoStack.pop();
    if (currentSnapshot) {
      this.redoStack.push(currentSnapshot);
    }
    return prev;
  }

  redo(currentSnapshot) {
    if (this.redoStack.length === 0) return null;
    const next = this.redoStack.pop();
    if (currentSnapshot) {
      this.undoStack.push(currentSnapshot);
    }
    return next;
  }

  clear() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }
}
