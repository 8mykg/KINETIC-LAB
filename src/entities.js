// Factory functions for rigid bodies, destructibles, explosives, gizmos, and constraints

const { Bodies, Body, Composite, Constraint } = window.Matter;

let nextEntityId = 1;
export function genId() {
  return nextEntityId++;
}

// Helper to attach sandbox metadata cleanly to a Matter body (and its sub-parts)
function tagBody(body, meta) {
  body.sb = {
    id: genId(),
    hp: meta.maxHp ?? Infinity,
    maxHp: meta.maxHp ?? Infinity,
    destructible: Boolean(meta.destructible),
    material: meta.material || 'wood',
    kind: meta.kind || 'block',
    ...meta,
  };
  if (body.parts && body.parts.length > 1) {
    for (let i = 1; i < body.parts.length; i++) {
      body.parts[i].sbParent = body;
    }
  }
  return body;
}

export function createWoodBox(x, y, w = 52, h = 52, opts = {}) {
  const body = Bodies.rectangle(x, y, w, h, {
    density: 0.0014,
    friction: 0.55,
    restitution: 0.15,
    angle: opts.angle || 0,
    isStatic: Boolean(opts.isStatic),
  });
  return tagBody(body, {
    kind: 'wood',
    material: 'wood',
    w,
    h,
    destructible: !opts.isStatic,
    maxHp: Math.max(45, (w * h) * 0.032),
    color: '#c88a4b',
    accent: '#9b622d',
    ...opts.meta,
  });
}

export function createMetalBlock(x, y, w = 64, h = 44, opts = {}) {
  const body = Bodies.rectangle(x, y, w, h, {
    density: 0.0045,
    friction: 0.4,
    restitution: 0.1,
    angle: opts.angle || 0,
    isStatic: Boolean(opts.isStatic),
  });
  return tagBody(body, {
    kind: 'metal',
    material: 'metal',
    w,
    h,
    destructible: false,
    color: '#738296',
    accent: '#4a5568',
    ...opts.meta,
  });
}

export function createGlassPane(x, y, w = 20, h = 92, opts = {}) {
  const body = Bodies.rectangle(x, y, w, h, {
    density: 0.0016,
    friction: 0.18,
    restitution: 0.08,
    angle: opts.angle || 0,
    isStatic: Boolean(opts.isStatic),
  });
  return tagBody(body, {
    kind: 'glass',
    material: 'glass',
    w,
    h,
    destructible: true,
    maxHp: 18,
    color: '#7dd3fc',
    accent: '#e0f2fe',
    ...opts.meta,
  });
}

export function createDomino(x, y, w = 10, h = 78, opts = {}) {
  const palette = ['#f472b6', '#38bdf8', '#fbbf24', '#34d399', '#a78bfa', '#fb7185'];
  const color = opts.color || palette[Math.floor(Math.random() * palette.length)];
  const body = Bodies.rectangle(x, y, w, h, {
    density: 0.0016,
    friction: 0.22,
    frictionAir: 0.002,
    restitution: 0.24,
    angle: opts.angle || 0,
  });
  return tagBody(body, {
    kind: 'domino',
    material: 'wood',
    w,
    h,
    destructible: true,
    maxHp: 55,
    color,
    accent: '#ffffff',
  });
}

export function createSuperBall(x, y, radius = 22, opts = {}) {
  const palette = ['#22d3ee', '#f43f5e', '#a3e635', '#facc15', '#c084fc'];
  const color = opts.color || palette[Math.floor(Math.random() * palette.length)];
  const body = Bodies.circle(x, y, radius, {
    density: 0.002,
    friction: 0.08,
    frictionAir: 0.004,
    restitution: 0.94,
    isStatic: Boolean(opts.isStatic),
  }, 24);
  return tagBody(body, {
    kind: 'ball',
    material: 'rubber',
    radius,
    destructible: false,
    color,
    accent: '#ffffff',
  });
}

export function createHeavyBall(x, y, radius = 28) {
  const body = Bodies.circle(x, y, radius, {
    density: 0.009,
    friction: 0.25,
    restitution: 0.22,
  }, 26);
  return tagBody(body, {
    kind: 'metalBall',
    material: 'metal',
    radius,
    destructible: false,
    color: '#475569',
    accent: '#94a3b8',
  });
}

export function createTNT(x, y, size = 46, opts = {}) {
  const body = Bodies.rectangle(x, y, size, size, {
    density: 0.0015,
    friction: 0.5,
    restitution: 0.15,
    angle: opts.angle || 0,
  });
  return tagBody(body, {
    kind: 'tnt',
    material: 'wood',
    w: size,
    h: size,
    destructible: true,
    maxHp: 22,
    explosive: true,
    blastRadius: 210,
    blastForce: 0.24,
    blastPower: 1.05,
    armed: false,
    fuseTimer: -1,
    color: '#ef4444',
    accent: '#fef2f2',
  });
}

export function createTimedBomb(x, y, radius = 22, delay = 2.6) {
  const body = Bodies.circle(x, y, radius, {
    density: 0.0032,
    friction: 0.35,
    restitution: 0.42,
  }, 22);
  return tagBody(body, {
    kind: 'bomb',
    material: 'metal',
    radius,
    destructible: true,
    maxHp: 30,
    explosive: true,
    blastRadius: 270,
    blastForce: 0.34,
    blastPower: 1.35,
    fuseTimer: delay,
    maxFuse: delay,
    lastBeepSecond: Math.ceil(delay),
    color: '#1e293b',
    accent: '#f97316',
  });
}

export function createMine(x, y) {
  const w = 44;
  const h = 18;
  const body = Bodies.rectangle(x, y, w, h, {
    density: 0.004,
    friction: 0.85,
    restitution: 0.05,
  });
  return tagBody(body, {
    kind: 'mine',
    material: 'metal',
    w,
    h,
    destructible: true,
    maxHp: 15,
    explosive: true,
    isMine: true,
    armDelay: 0.45,
    blastRadius: 195,
    blastForce: 0.26,
    blastPower: 1.0,
    fuseTimer: -1,
    color: '#334155',
    accent: '#ef4444',
  });
}

export function createBouncer(x, y, w = 110, h = 22, angle = 0) {
  const body = Bodies.rectangle(x, y, w, h, {
    isStatic: true,
    angle,
    friction: 0.2,
    restitution: 1.0,
  });
  return tagBody(body, {
    kind: 'bouncer',
    material: 'rubber',
    w,
    h,
    bounceStrength: 18,
    pulse: 0,
    color: '#10b981',
    accent: '#6ee7b7',
  });
}

export function createConveyor(x, y, w = 220, h = 24, angle = 0, speed = 4.6) {
  const body = Bodies.rectangle(x, y, w, h, {
    isStatic: true,
    angle,
    friction: 0.9,
    restitution: 0.05,
  });
  return tagBody(body, {
    kind: 'conveyor',
    material: 'metal',
    w,
    h,
    conveyorSpeed: speed,
    beltOffset: 0,
    color: '#3b82f6',
    accent: '#93c5fd',
  });
}

// Compound gear body + center pin constraint (with optional motor torque)
export function createGear(world, x, y, radius = 48, teeth = 10, motorSpeed = 0.055) {
  const parts = [];
  const coreRadius = radius * 0.78;
  const core = Bodies.circle(x, y, coreRadius, {}, 20);
  parts.push(core);

  const toothWidth = (2 * Math.PI * coreRadius) / (teeth * 2.15);
  const toothHeight = radius * 0.44;
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const tx = x + Math.cos(a) * (coreRadius + toothHeight * 0.25);
    const ty = y + Math.sin(a) * (coreRadius + toothHeight * 0.25);
    const tooth = Bodies.rectangle(tx, ty, toothHeight, toothWidth, { angle: a });
    parts.push(tooth);
  }

  const gear = Body.create({
    parts,
    density: 0.0038,
    friction: 0.45,
    frictionAir: 0.008,
    restitution: 0.12,
  });

  // Align center of mass cleanly at (x, y)
  Body.setPosition(gear, { x, y });

  tagBody(gear, {
    kind: 'gear',
    material: 'gear',
    radius,
    coreRadius,
    teeth,
    motorSpeed,
    color: motorSpeed === 0 ? '#64748b' : motorSpeed > 0 ? '#f59e0b' : '#06b6d4',
    accent: '#f8fafc',
  });

  const pin = Constraint.create({
    pointA: { x, y },
    bodyB: gear,
    pointB: { x: 0, y: 0 },
    stiffness: 1,
    length: 0,
  });
  pin.sb = { kind: 'motorPin', motorSpeed };

  Composite.add(world, [gear, pin]);
  return { body: gear, constraint: pin };
}

export function createLaserEmitter(x, y, angle = 0) {
  const w = 48;
  const h = 28;
  const body = Bodies.rectangle(x, y, w, h, {
    isStatic: true,
    angle,
  });
  return tagBody(body, {
    kind: 'laser',
    material: 'metal',
    w,
    h,
    laserActive: true,
    laserRange: 1800,
    lastHit: null,
    color: '#1e293b',
    accent: '#ff2e63',
  });
}

export function createSpawner(x, y, spawnType = 'ball', interval = 1.5, angle = Math.PI / 2) {
  const w = 44;
  const h = 44;
  const body = Bodies.rectangle(x, y, w, h, {
    isStatic: true,
    isSensor: true,
    angle,
  });
  return tagBody(body, {
    kind: 'spawner',
    material: 'metal',
    w,
    h,
    spawnType,
    interval,
    timer: 0.4,
    pulse: 0,
    color: '#6366f1',
    accent: '#c7d2fe',
  });
}

export function createBlackHole(x, y, radius = 26) {
  const body = Bodies.circle(x, y, radius, {
    isStatic: true,
    isSensor: true,
  }, 20);
  return tagBody(body, {
    kind: 'blackhole',
    material: 'metal',
    radius,
    pullRadius: 340,
    pullStrength: 0.0042,
    spinPhase: 0,
    color: '#09090b',
    accent: '#a855f7',
  });
}

export function createRagdoll(world, x, y, scale = 1.0) {
  const group = Body.nextGroup(true);
  const s = scale;
  const common = {
    collisionFilter: { group },
    friction: 0.45,
    restitution: 0.25,
    density: 0.0016,
  };

  const head = tagBody(Bodies.circle(x, y - 42 * s, 13 * s, common, 16), {
    kind: 'ragdollPart',
    partName: 'head',
    material: 'rubber',
    radius: 13 * s,
    color: '#fbbf24',
    accent: '#1e293b',
  });

  const torso = tagBody(Bodies.rectangle(x, y - 8 * s, 22 * s, 42 * s, { ...common, chamfer: { radius: 6 * s } }), {
    kind: 'ragdollPart',
    partName: 'torso',
    material: 'rubber',
    w: 22 * s,
    h: 42 * s,
    color: '#38bdf8',
    accent: '#0284c7',
  });

  const leftArm = tagBody(Bodies.rectangle(x - 18 * s, y - 10 * s, 10 * s, 32 * s, { ...common, chamfer: { radius: 4 * s } }), {
    kind: 'ragdollPart',
    partName: 'limb',
    material: 'rubber',
    w: 10 * s,
    h: 32 * s,
    color: '#f472b6',
    accent: '#db2777',
  });

  const rightArm = tagBody(Bodies.rectangle(x + 18 * s, y - 10 * s, 10 * s, 32 * s, { ...common, chamfer: { radius: 4 * s } }), {
    kind: 'ragdollPart',
    partName: 'limb',
    material: 'rubber',
    w: 10 * s,
    h: 32 * s,
    color: '#f472b6',
    accent: '#db2777',
  });

  const leftLeg = tagBody(Bodies.rectangle(x - 7 * s, y + 32 * s, 11 * s, 38 * s, { ...common, chamfer: { radius: 4 * s } }), {
    kind: 'ragdollPart',
    partName: 'limb',
    material: 'rubber',
    w: 11 * s,
    h: 38 * s,
    color: '#818cf8',
    accent: '#4f46e5',
  });

  const rightLeg = tagBody(Bodies.rectangle(x + 7 * s, y + 32 * s, 11 * s, 38 * s, { ...common, chamfer: { radius: 4 * s } }), {
    kind: 'ragdollPart',
    partName: 'limb',
    material: 'rubber',
    w: 11 * s,
    h: 38 * s,
    color: '#818cf8',
    accent: '#4f46e5',
  });

  const joint = (bodyA, pointA, bodyB, pointB, stiffness = 0.72) => {
    const c = Constraint.create({ bodyA, pointA, bodyB, pointB, stiffness, length: 1 });
    c.sb = { kind: 'joint' };
    return c;
  };

  const constraints = [
    joint(head, { x: 0, y: 12 * s }, torso, { x: 0, y: -21 * s }, 0.8),
    joint(torso, { x: -11 * s, y: -15 * s }, leftArm, { x: 0, y: -13 * s }, 0.65),
    joint(torso, { x: 11 * s, y: -15 * s }, rightArm, { x: 0, y: -13 * s }, 0.65),
    joint(torso, { x: -6 * s, y: 20 * s }, leftLeg, { x: 0, y: -16 * s }, 0.7),
    joint(torso, { x: 6 * s, y: 20 * s }, rightLeg, { x: 0, y: -16 * s }, 0.7),
  ];

  const bodies = [head, torso, leftArm, rightArm, leftLeg, rightLeg];
  Composite.add(world, [...bodies, ...constraints]);
  return { bodies, constraints };
}

export function createCar(world, x, y, direction = 1) {
  const group = Body.nextGroup(true);
  const chassis = tagBody(Bodies.rectangle(x, y - 10, 96, 26, {
    collisionFilter: { group },
    density: 0.0022,
    friction: 0.4,
    restitution: 0.15,
    chamfer: { radius: 8 },
  }), {
    kind: 'carBody',
    material: 'metal',
    w: 96,
    h: 26,
    color: '#f97316',
    accent: '#ffedd5',
  });

  const wheelOpts = {
    collisionFilter: { group },
    density: 0.003,
    friction: 0.95,
    restitution: 0.25,
  };
  const wheelL = tagBody(Bodies.circle(x - 32, y + 10, 18, wheelOpts, 20), {
    kind: 'wheel',
    material: 'rubber',
    radius: 18,
    motorSpeed: 0.24 * direction,
    color: '#1e293b',
    accent: '#94a3b8',
  });
  const wheelR = tagBody(Bodies.circle(x + 32, y + 10, 18, wheelOpts, 20), {
    kind: 'wheel',
    material: 'rubber',
    radius: 18,
    motorSpeed: 0.24 * direction,
    color: '#1e293b',
    accent: '#94a3b8',
  });

  const axelL = Constraint.create({
    bodyA: chassis,
    pointA: { x: -32, y: 12 },
    bodyB: wheelL,
    pointB: { x: 0, y: 0 },
    stiffness: 0.35,
    damping: 0.15,
    length: 0,
  });
  axelL.sb = { kind: 'spring' };

  const axelR = Constraint.create({
    bodyA: chassis,
    pointA: { x: 32, y: 12 },
    bodyB: wheelR,
    pointB: { x: 0, y: 0 },
    stiffness: 0.35,
    damping: 0.15,
    length: 0,
  });
  axelR.sb = { kind: 'spring' };

  Composite.add(world, [chassis, wheelL, wheelR, axelL, axelR]);
  return { bodies: [chassis, wheelL, wheelR], constraints: [axelL, axelR] };
}

export function createSpringConstraint(world, bodyA, pointA, bodyB, pointB, stiffness = 0.08) {
  const worldA = bodyA
    ? { x: bodyA.position.x + pointA.x, y: bodyA.position.y + pointA.y }
    : pointA;
  const worldB = bodyB
    ? { x: bodyB.position.x + pointB.x, y: bodyB.position.y + pointB.y }
    : pointB;
  const dist = Math.hypot(worldB.x - worldA.x, worldB.y - worldA.y);

  const c = Constraint.create({
    bodyA: bodyA || undefined,
    pointA,
    bodyB: bodyB || undefined,
    pointB,
    stiffness,
    damping: 0.04,
    length: Math.max(24, dist * 0.92),
  });
  c.sb = { kind: 'spring' };
  Composite.add(world, c);
  return c;
}

export function createRopeConstraint(world, bodyA, pointA, bodyB, pointB) {
  const worldA = bodyA
    ? { x: bodyA.position.x + pointA.x, y: bodyA.position.y + pointA.y }
    : pointA;
  const worldB = bodyB
    ? { x: bodyB.position.x + pointB.x, y: bodyB.position.y + pointB.y }
    : pointB;
  const dist = Math.hypot(worldB.x - worldA.x, worldB.y - worldA.y);

  const c = Constraint.create({
    bodyA: bodyA || undefined,
    pointA,
    bodyB: bodyB || undefined,
    pointB,
    stiffness: 0.95,
    damping: 0.02,
    length: Math.max(16, dist),
  });
  c.sb = { kind: 'rope' };
  Composite.add(world, c);
  return c;
}

export function createPinConstraint(world, bodyA, pointA, bodyB = null, pointB = null) {
  const c = Constraint.create({
    bodyA: bodyA || undefined,
    pointA,
    bodyB: bodyB || undefined,
    pointB: pointB || { x: 0, y: 0 },
    stiffness: 1,
    length: 0,
  });
  c.sb = { kind: 'pin' };
  Composite.add(world, c);
  return c;
}

export function createWall(x, y, w, h, angle = 0) {
  const body = Bodies.rectangle(x, y, w, h, {
    isStatic: true,
    angle,
    friction: 0.7,
    restitution: 0.15,
  });
  return tagBody(body, {
    kind: 'wall',
    material: 'stone',
    w,
    h,
    isBoundary: false,
    color: '#1e293b',
    accent: '#334155',
  });
}

export function createArenaBoundaries(world, width, height) {
  const thick = 160;
  const floor = Bodies.rectangle(width / 2, height + thick / 2 - 28, width + 600, thick, {
    isStatic: true,
    friction: 0.75,
    restitution: 0.15,
  });
  const left = Bodies.rectangle(-thick / 2 + 12, height / 2 - 200, thick, height + 1600, {
    isStatic: true,
    friction: 0.5,
  });
  const right = Bodies.rectangle(width + thick / 2 - 12, height / 2 - 200, thick, height + 1600, {
    isStatic: true,
    friction: 0.5,
  });
  const ceiling = Bodies.rectangle(width / 2, -height * 0.9, width + 600, thick, {
    isStatic: true,
    friction: 0.5,
  });

  for (const b of [floor, left, right, ceiling]) {
    tagBody(b, {
      kind: 'boundary',
      material: 'stone',
      isBoundary: true,
      color: '#111827',
      accent: '#1f2937',
    });
  }
  Composite.add(world, [floor, left, right, ceiling]);
  return [floor, left, right, ceiling];
}
