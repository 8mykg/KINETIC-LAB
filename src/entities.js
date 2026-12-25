// Factory functions for rigid bodies, destructibles, explosives, gizmos, and constraints
// All Matter.js constraint points use Matter's native world-axis offset from body.position
// so attachment positions never drift regardless of body angle or rotation.

const { Bodies, Body, Composite, Constraint, Detector, Collision, Pair, Vertices } = window.Matter;

// Install per-pair collision exclusion hook once so pin-joined overlapping bodies
// (e.g., wheel + chassis) rotate smoothly without collision-vs-constraint fighting.
let pairFilterInstalled = false;
function installPairCollisionFilter() {
  if (pairFilterInstalled || !Detector || typeof Detector.canCollide !== 'function') return;
  pairFilterInstalled = true;
  const origCanCollide = Detector.canCollide.bind(Detector);
  Detector.canCollide = function (filterA, filterB) {
    if (filterA && filterB) {
      if (filterA.sbIgnore && filterB.sbBodyId && filterA.sbIgnore.has(filterB.sbBodyId)) {
        return false;
      }
      if (
        filterA.sbLayerMask !== undefined &&
        filterB.sbLayerMask !== undefined &&
        (filterA.sbLayerMask & filterB.sbLayerMask) === 0
      ) {
        return false;
      }
    }
    return origCanCollide(filterA, filterB);
  };
}
installPairCollisionFilter();

// Replace polygon-SAT with exact analytic circle collisions for any body with circleRadius!
// Eliminates polygonal jitter completely even at extreme spin speeds (0.000px bounce on flat ground).
let analyticCircleInstalled = false;
function installAnalyticCircleCollisions() {
  if (analyticCircleInstalled || !Collision || typeof Collision.collides !== 'function') return;
  analyticCircleInstalled = true;
  const origCollides = Collision.collides.bind(Collision);

  Collision.collides = function (bodyA, bodyB, pairs) {
    const rA = bodyA.circleRadius;
    const rB = bodyB.circleRadius;
    if (!rA && !rB) return origCollides(bodyA, bodyB, pairs);

    let nx = 0;
    let ny = 0;
    let depth = 0;
    let cx = 0;
    let cy = 0;
    let hit = false;

    if (rA && rB) {
      // Exact Circle vs Circle
      const dx = bodyA.position.x - bodyB.position.x;
      const dy = bodyA.position.y - bodyB.position.y;
      const distSq = dx * dx + dy * dy;
      const minR = rA + rB;
      if (distSq < minR * minR) {
        const dist = Math.sqrt(distSq);
        if (dist > 1e-6) {
          nx = dx / dist;
          ny = dy / dist;
        } else {
          nx = 0;
          ny = -1;
        }
        depth = minR - dist;
        cx = bodyB.position.x + nx * rB;
        cy = bodyB.position.y + ny * rB;
        hit = true;
      }
    } else {
      // Exact Circle vs Convex Polygon
      const circle = rA ? bodyA : bodyB;
      const poly = rA ? bodyB : bodyA;
      const r = rA || rB;
      const px = circle.position.x;
      const py = circle.position.y;
      const verts = poly.vertices;
      const len = verts.length;

      let maxD = -Infinity;
      let bestNx = 0;
      let bestNy = -1;
      let separated = false;

      for (let i = 0; i < len; i++) {
        const v1 = verts[i];
        const v2 = verts[(i + 1) % len];
        const ex = v2.x - v1.x;
        const ey = v2.y - v1.y;
        const eLen = Math.hypot(ex, ey);
        if (eLen < 1e-6) continue;
        // Matter.js polygons wind CW in screen space (Y-down), so (ey, -ex) is outward normal
        const enx = ey / eLen;
        const eny = -ex / eLen;
        const d = (px - v1.x) * enx + (py - v1.y) * eny;
        if (d >= r) {
          separated = true;
          break;
        }
        if (d > maxD) {
          maxD = d;
          bestNx = enx;
          bestNy = eny;
        }
      }

      if (!separated) {
        let cNx = bestNx;
        let cNy = bestNy;
        let pen = r - maxD;
        let contactX = px - cNx * maxD;
        let contactY = py - cNy * maxD;

        if (maxD > 0) {
          // Circle center is outside polygon: test exact closest point across edges & corners
          let minDSq = Infinity;
          let bx = 0;
          let by = 0;
          let qx = 0;
          let qy = 0;
          for (let i = 0; i < len; i++) {
            const v1 = verts[i];
            const v2 = verts[(i + 1) % len];
            const ex = v2.x - v1.x;
            const ey = v2.y - v1.y;
            const eLenSq = ex * ex + ey * ey;
            if (eLenSq < 1e-8) continue;
            const t = Math.max(0, Math.min(1, ((px - v1.x) * ex + (py - v1.y) * ey) / eLenSq));
            const projX = v1.x + ex * t;
            const projY = v1.y + ey * t;
            const ddx = px - projX;
            const ddy = py - projY;
            const dSq = ddx * ddx + ddy * ddy;
            if (dSq < minDSq) {
              minDSq = dSq;
              bx = ddx;
              by = ddy;
              qx = projX;
              qy = projY;
            }
          }
          if (minDSq < r * r) {
            const d = Math.sqrt(minDSq) || 1e-6;
            cNx = bx / d;
            cNy = by / d;
            pen = r - d;
            contactX = qx;
            contactY = qy;
            hit = true;
          }
        } else {
          hit = true;
        }

        if (hit) {
          // Matter.js normal points from bodyB -> bodyA (pushing bodyA out of bodyB)
          nx = rA ? cNx : -cNx;
          ny = rA ? cNy : -cNy;
          depth = pen;
          cx = contactX;
          cy = contactY;
        }
      }
    }

    if (!hit) return null;

    const pair = pairs && pairs.table[Pair.id(bodyA, bodyB)];
    const col = pair ? pair.collision : Collision.create(bodyA, bodyB);
    col.collided = true;
    col.bodyA = bodyA;
    col.bodyB = bodyB;
    col.parentA = bodyA.parent;
    col.parentB = bodyB.parent;
    col.depth = depth;
    col.normal.x = nx;
    col.normal.y = ny;
    col.tangent.x = -ny;
    col.tangent.y = nx;
    col.penetration.x = nx * depth;
    col.penetration.y = ny * depth;

    const sup = col.supports[0] || { x: 0, y: 0, index: 0, body: bodyA, isInternal: false };
    sup.x = cx;
    sup.y = cy;
    sup.index = 0;
    sup.body = bodyA;
    sup.isInternal = false;
    col.supports[0] = sup;
    col.supportCount = 1;
    col.supports.length = 1;
    return col;
  };
}
installAnalyticCircleCollisions();

export const FIXED_HZ = 120;
export const FIXED_DT = 1 / FIXED_HZ;
export const FIXED_MS = 1000 / FIXED_HZ;
export const STEP_SCALE = 60 / FIXED_HZ; // 0.5 at 120Hz: converts 60Hz-calibrated velocities/angles
export const AMBIENT_TEMP = 20;

const MATERIAL_THERMAL = {
  wood: { conductivity: 0.14, specificHeat: 1.2, flammable: true, ignitionTemp: 260 },
  metal: { conductivity: 0.85, specificHeat: 0.95, flammable: false, ignitionTemp: Infinity, meltTemp: 1280 },
  gear: { conductivity: 0.8, specificHeat: 0.95, flammable: false, ignitionTemp: Infinity, meltTemp: 1280 },
  glass: { conductivity: 0.24, specificHeat: 0.95, flammable: false, ignitionTemp: Infinity },
  ice: { conductivity: 0.38, specificHeat: 1.4, flammable: false, ignitionTemp: Infinity, meltTemp: 0 },
  stone: { conductivity: 0.22, specificHeat: 1.15, flammable: false, ignitionTemp: Infinity },
  rubber: { conductivity: 0.1, specificHeat: 1.1, flammable: false, ignitionTemp: Infinity },
};

const DEFAULT_DENSITY_TABLE = {
  wood: 0.0014,
  metal: 0.0045,
  rock: 0.0034,
  glass: 0.0016,
  ice: 0.0011,
  domino: 0.0016,
  ball: 0.002,
  metalBall: 0.009,
  gear: 0.0038,
  wall: 0.004,
  conveyor: 0.003,
  bouncer: 0.003,
  void: 0.003,
  laser: 0.002,
  mirror: 0.0024,
  prism: 0.0022,
  photoSensor: 0.0024,
  thermal: 0.002,
  spawner: 0.0018,
  thruster: 0.0014,
  carBody: 0.0022,
  wheel: 0.003,
  battery: 0.0036,
  switch: 0.0024,
  relay: 0.0022,
  electromagnet: 0.0046,
  piston: 0.0038,
  pistonHead: 0.0026,
  lamp: 0.002,
  meter: 0.0018,
  fan: 0.0024,
};

function initThermalField(body) {
  const sb = body.sb;
  const kind = sb.kind;
  const initT = sb.temp ?? AMBIENT_TEMP;
  const w = sb.w || (sb.radius ? sb.radius * 2 : 40);
  const h = sb.h || (sb.radius ? sb.radius * 2 : 40);
  const baseDens =
    (Number.isFinite(body.density) && body.density > 0 ? body.density : null) ||
    DEFAULT_DENSITY_TABLE[kind] ||
    0.002;
  const area = Math.max(120, body.area || (sb.radius ? Math.PI * sb.radius * sb.radius : w * h));
  const perim = sb.radius ? Math.PI * 2 * sb.radius : 2 * (w + h);
  const cp = sb.specificHeat || 1.0;

  // Real physical thermal mass: proportional to Area * Density * SpecificHeat!
  const thermalMass = Math.max(0.6, area * baseDens * cp);
  // Real surface-area-to-thermal-mass ambient cooling rate (huge iron cools MUCH slower than small wood!)
  const surfaceCoolRate = Math.min(
    0.048,
    Math.max(0.0016, ((perim / Math.max(160, area)) * 0.13) / Math.max(0.35, baseDens * 280 * cp))
  );

  // Per-body 2D local temperature grid (~24px physical pitch up to 18x18 = 432x432px)
  // so large iron slabs & heavy spheres heat locally right where torched instead of diluting across huge cells!
  const skipGrid =
    sb.isBoundary ||
    kind === 'ground' ||
    kind === 'blackhole' ||
    kind === 'void' ||
    kind === 'ropeLink' ||
    kind === 'beltLink';

  const tNx = skipGrid ? 1 : Math.max(1, Math.min(18, Math.round(w / 24)));
  const tNy = skipGrid ? 1 : Math.max(1, Math.min(18, Math.round(h / 24)));
  const count = tNx * tNy;
  const tGrid = new Float32Array(count);
  tGrid.fill(initT);

  sb.baseDensity = baseDens;
  sb.thermalMass = thermalMass;
  sb.tCellThermalMass = thermalMass / count;
  sb.tCellW = w / tNx;
  sb.tCellH = h / tNy;
  sb.surfaceCoolRate = surfaceCoolRate;
  sb.tNx = tNx;
  sb.tNy = tNy;
  sb.tGrid = tGrid;
  sb.tBuf = new Float32Array(count);
  sb.temp = initT;
  sb.minTemp = initT;
  sb.maxTemp = initT;
}

export function setBodyUniformTemp(body, temp) {
  const sb = body?.sb;
  if (!sb) return;
  const t = Math.max(-220, Math.min(1650, temp));
  if (sb.tGrid) sb.tGrid.fill(t);
  sb.temp = t;
  sb.minTemp = t;
  sb.maxTemp = t;
}

export function syncBodyTempStats(body) {
  const sb = body?.sb;
  if (!sb?.tGrid) return;
  const g = sb.tGrid;
  const len = g.length;
  let sum = 0;
  let minT = Infinity;
  let maxT = -Infinity;
  for (let i = 0; i < len; i++) {
    const v = g[i];
    sum += v;
    if (v < minT) minT = v;
    if (v > maxT) maxT = v;
  }
  sb.temp = sum / len;
  sb.minTemp = minT;
  sb.maxTemp = maxT;
}

export function worldToThermalCell(body, wx, wy) {
  const sb = body.sb;
  const nx = sb.tNx || 1;
  const ny = sb.tNy || 1;
  if (nx === 1 && ny === 1) return { cx: 0, cy: 0, idx: 0 };

  const dx = wx - body.position.x;
  const dy = wy - body.position.y;
  const cos = Math.cos(-body.angle);
  const sin = Math.sin(-body.angle);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;

  const w = sb.w || (sb.radius ? sb.radius * 2 : 40);
  const h = sb.h || (sb.radius ? sb.radius * 2 : 40);
  const ox = sb.localMinX ?? -w * 0.5;
  const oy = sb.localMinY ?? -h * 0.5;
  const fx = (lx - ox) / Math.max(1, w);
  const fy = (ly - oy) / Math.max(1, h);
  const cx = Math.max(0, Math.min(nx - 1, Math.floor(fx * nx)));
  const cy = Math.max(0, Math.min(ny - 1, Math.floor(fy * ny)));
  return { cx, cy, idx: cy * nx + cx };
}

export function getBodyTempAtWorld(body, wx, wy) {
  const sb = body?.sb;
  if (!sb) return AMBIENT_TEMP;
  if (!sb.tGrid || sb.tGrid.length === 1) return sb.temp ?? AMBIENT_TEMP;
  const { idx } = worldToThermalCell(body, wx, wy);
  return sb.tGrid[idx];
}

// Injects conserved heat energy (Joules) into the exact local thermal cell of a body!
export function addHeatAtWorld(body, wx, wy, heatJoules, clampMin = -220, clampMax = 1650) {
  const sb = body?.sb;
  if (!sb?.tGrid || !Number.isFinite(heatJoules) || heatJoules === 0) return;
  const nx = sb.tNx || 1;
  const ny = sb.tNy || 1;
  const g = sb.tGrid;
  const cellMass = sb.tCellThermalMass || sb.thermalMass || 2.0;

  if (nx === 1 && ny === 1) {
    const next = Math.max(clampMin, Math.min(clampMax, g[0] + heatJoules / cellMass));
    g[0] = next;
    sb.temp = next;
    sb.minTemp = next;
    sb.maxTemp = next;
    return;
  }

  const { cx, cy, idx } = worldToThermalCell(body, wx, wy);
  const dT = heatJoules / cellMass;
  // Distribute 76% to contact cell + 24% smoothly to valid cardinal neighbors for crisp gradients
  let nbCount = 0;
  if (cx > 0) nbCount++;
  if (cx < nx - 1) nbCount++;
  if (cy > 0) nbCount++;
  if (cy < ny - 1) nbCount++;

  if (nbCount === 0) {
    g[idx] = Math.max(clampMin, Math.min(clampMax, g[idx] + dT));
  } else {
    g[idx] = Math.max(clampMin, Math.min(clampMax, g[idx] + dT * 0.76));
    const share = (dT * 0.24) / nbCount;
    if (cx > 0) g[idx - 1] = Math.max(clampMin, Math.min(clampMax, g[idx - 1] + share));
    if (cx < nx - 1) g[idx + 1] = Math.max(clampMin, Math.min(clampMax, g[idx + 1] + share));
    if (cy > 0) g[idx - nx] = Math.max(clampMin, Math.min(clampMax, g[idx - nx] + share));
    if (cy < ny - 1) g[idx + nx] = Math.max(clampMin, Math.min(clampMax, g[idx + nx] + share));
  }
}

export function thermalCellToWorld(body, cx, cy) {
  const sb = body.sb;
  const nx = sb.tNx || 1;
  const ny = sb.tNy || 1;
  const w = sb.w || (sb.radius ? sb.radius * 2 : 40);
  const h = sb.h || (sb.radius ? sb.radius * 2 : 40);
  const ox = sb.localMinX ?? -w * 0.5;
  const oy = sb.localMinY ?? -h * 0.5;
  const lx = ox + ((cx + 0.5) / nx) * w;
  const ly = oy + ((cy + 0.5) / ny) * h;
  const cos = Math.cos(body.angle);
  const sin = Math.sin(body.angle);
  return {
    x: body.position.x + lx * cos - ly * sin,
    y: body.position.y + lx * sin + ly * cos,
  };
}

let nextEntityId = 1;
export function genId() {
  return nextEntityId++;
}

let nextGroupId = 1;
export function genGroupId() {
  return nextGroupId++;
}

export function ensureCountersAbove(maxEntityId = 0, maxGroupId = 0) {
  if (maxEntityId >= nextEntityId) nextEntityId = maxEntityId + 1;
  if (maxGroupId >= nextGroupId) nextGroupId = maxGroupId + 1;
}

export function assignBodyExplicitId(body, explicitId) {
  if (!body?.sb || !Number.isInteger(explicitId) || explicitId <= 0) return;
  body.sb.id = explicitId;
  body.collisionFilter.sbBodyId = explicitId;
  if (body.parts && body.parts.length > 1) {
    for (let i = 1; i < body.parts.length; i++) {
      body.parts[i].collisionFilter.sbBodyId = explicitId;
    }
  }
  if (explicitId >= nextEntityId) nextEntityId = explicitId + 1;
}

const CONDUCTIVE_KINDS = new Set([
  'metal',
  'metalBall',
  'gear',
  'conveyor',
  'carBody',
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

function tagBody(body, meta) {
  const id = Number.isInteger(meta.explicitId) && meta.explicitId > 0 ? meta.explicitId : genId();
  if (id >= nextEntityId) nextEntityId = id + 1;
  const ignoreSet = new Set();
  const layerMask = meta.layerMask ?? (meta.isBoundary ? 0b1111 : 0b0001);
  const matKey = meta.material || 'wood';
  const th = MATERIAL_THERMAL[matKey] || MATERIAL_THERMAL.wood;
  const initTemp = meta.temp ?? (meta.kind === 'ice' ? -18 : AMBIENT_TEMP);
  const defaultConductive = meta.isBoundary ? false : CONDUCTIVE_KINDS.has(meta.kind);
  body.sb = {
    id,
    hp: meta.maxHp ?? Infinity,
    maxHp: meta.maxHp ?? Infinity,
    destructible: Boolean(meta.destructible),
    material: matKey,
    kind: meta.kind || 'block',
    label: meta.label || 'オブジェクト',
    zIndex: meta.zIndex ?? 0,
    layerMask,
    motorTorque: meta.motorTorque ?? 1.0,
    motorBrake: Boolean(meta.motorBrake),
    temp: initTemp,
    conductivity: th.conductivity,
    specificHeat: th.specificHeat,
    heatCapacity: th.specificHeat,
    flammable: meta.explosive ? false : Boolean(th.flammable),
    ignitionTemp: meta.explosive ? 210 : th.ignitionTemp,
    burning: false,
    burnFuel: 1.0,
    meltTemp: th.meltTemp ?? Infinity,
    meltProgress: 0,
    conductive: meta.conductive ?? defaultConductive,
    voltage: 0,
    electricLoad: 0,
    electricControlled: Boolean(meta.electricControlled),
    ...meta,
  };
  if (meta.temp !== undefined) body.sb.temp = meta.temp;
  initThermalField(body);
  body.collisionFilter.sbBodyId = id;
  body.collisionFilter.sbIgnore = ignoreSet;
  body.collisionFilter.sbLayerMask = layerMask;
  if (body.parts && body.parts.length > 1) {
    for (let i = 1; i < body.parts.length; i++) {
      body.parts[i].sbParent = body;
      body.parts[i].collisionFilter.sbBodyId = id;
      body.parts[i].collisionFilter.sbIgnore = ignoreSet;
      body.parts[i].collisionFilter.sbLayerMask = layerMask;
    }
  }
  return body;
}

export function setBodyLayerMask(body, mask) {
  if (!body?.sb) return;
  const m = mask & 0b1111;
  body.sb.layerMask = m;
  body.collisionFilter.sbLayerMask = m;
  if (body.parts && body.parts.length > 1) {
    for (let i = 1; i < body.parts.length; i++) {
      body.parts[i].collisionFilter.sbLayerMask = m;
    }
  }
}

const DEFAULT_DENSITY_BY_KIND = {
  wood: 0.0018,
  metal: 0.0055,
  rock: 0.0034,
  glass: 0.0022,
  ice: 0.0012,
  domino: 0.0022,
  ball: 0.0018,
  metalBall: 0.0075,
  wall: 0.004,
  conveyor: 0.003,
  bouncer: 0.003,
  void: 0.003,
  laser: 0.002,
  mirror: 0.0024,
  prism: 0.0022,
  photoSensor: 0.0024,
  thermal: 0.002,
  spawner: 0.0018,
  thruster: 0.0014,
  battery: 0.0036,
  switch: 0.0024,
  relay: 0.0022,
  electromagnet: 0.0046,
  piston: 0.0038,
  pistonHead: 0.0026,
  lamp: 0.002,
  meter: 0.0018,
  fan: 0.0024,
};

// Safe Static <-> Dynamic switcher: Matter.js leaves mass/inertia=Infinity when unfreezing
// bodies that were originally constructed with isStatic:true, breaking physics & constraints!
export function setBodyStaticSafe(body, isStatic) {
  if (!body) return;
  if (isStatic) {
    Body.setStatic(body, true);
    if (body.sb?.kind === 'spawner') body.isSensor = true;
    return;
  }

  const orig = body._original;
  const needsInit =
    !Number.isFinite(body.mass) ||
    !Number.isFinite(body.inertia) ||
    !orig ||
    !Number.isFinite(orig.mass) ||
    !Number.isFinite(orig.inertia);

  if (needsInit) {
    const density =
      (Number.isFinite(body.sb?.baseDensity) && body.sb.baseDensity > 0 ? body.sb.baseDensity : null) ||
      DEFAULT_DENSITY_BY_KIND[body.sb?.kind] ||
      0.002;
    const area = Math.max(100, body.area || (body.sb?.w && body.sb?.h ? body.sb.w * body.sb.h : 1600));
    const mass = Math.max(0.2, area * density);
    const localVerts = body.vertices.map((v) => ({
      x: v.x - body.position.x,
      y: v.y - body.position.y,
    }));
    const inertia = Math.max(20, Vertices.inertia(localVerts, mass) * 4);
    body._original = {
      restitution: body.restitution,
      friction: body.friction,
      mass,
      inertia,
      density,
      inverseMass: 1 / mass,
      inverseInertia: 1 / inertia,
    };
  }

  Body.setStatic(body, false);
  Body.setVelocity(body, { x: 0, y: 0 });
  Body.setAngularVelocity(body, 0);
  if (body.sb?.kind === 'spawner') body.isSensor = false;
  if (body.sb?.lockAngle) {
    if (Number.isFinite(body.inertia)) body.sb._savedFiniteInertia = body.inertia;
    Body.setInertia(body, Infinity);
  }
}

// Individual spatial axis lock helper: lock X, Y, and/or Rotation independently on any dynamic body!
export function setBodyAxisLock(body, axis, enabled) {
  const sb = body?.sb;
  if (!sb || sb.isBoundary) return;
  const on = Boolean(enabled);
  if (axis === 'x') {
    sb.lockX = on;
    if (on) {
      sb.lockAnchorX = body.position.x;
      if (!body.isStatic) Body.setVelocity(body, { x: 0, y: body.velocity.y });
    }
  } else if (axis === 'y') {
    sb.lockY = on;
    if (on) {
      sb.lockAnchorY = body.position.y;
      if (!body.isStatic) Body.setVelocity(body, { x: body.velocity.x, y: 0 });
    }
  } else if (axis === 'angle') {
    sb.lockAngle = on;
    if (on) {
      sb.lockAnchorAngle = body.angle;
      if (!body.isStatic) {
        if (Number.isFinite(body.inertia) && body.inertia > 0) {
          sb._savedFiniteInertia = body.inertia;
        }
        Body.setAngularVelocity(body, 0);
        Body.setInertia(body, Infinity);
      }
    } else if (!body.isStatic) {
      let restoreI = sb._savedFiniteInertia;
      if (!Number.isFinite(restoreI) || restoreI <= 0) {
        const mass = Number.isFinite(body.mass) && body.mass > 0 ? body.mass : 1;
        const localVerts = body.vertices.map((v) => ({
          x: v.x - body.position.x,
          y: v.y - body.position.y,
        }));
        restoreI = Math.max(20, Vertices.inertia(localVerts, mass) * 4);
      }
      Body.setInertia(body, restoreI);
      Body.setAngularVelocity(body, 0);
    }
  }
}

// Rigidly weld a mountable gizmo (thruster / spawner / laser) onto a dynamic host body!
export function mountBodyWithBolt(world, hostBody, body, x, y, opts = {}) {
  if (!hostBody || !body || hostBody === body || hostBody.sb?.isBoundary) return null;
  if (body.isStatic) setBodyStaticSafe(body, false);
  if (hostBody.collisionFilter?.group < 0) {
    body.collisionFilter.group = hostBody.collisionFilter.group;
  }
  return createBoltConstraint(world, hostBody, { x, y }, body, { x, y }, {
    breakable: Boolean(opts.breakable),
    breakStretch: opts.breakStretch,
  });
}

// Safely rotate a single body to `newAngle` while keeping all attached Matter.js
// constraint world-axis offsets (pointA/pointB) & world-pinned bolts/pins accurately synced!
export function setBodyAngleSafely(world, body, newAngle) {
  if (!body || body.sb?._removed) return;
  const delta = newAngle - body.angle;
  if (Math.abs(delta) < 1e-9) return;
  const pivot = { x: body.position.x, y: body.position.y };
  const cos = Math.cos(delta);
  const sin = Math.sin(delta);

  Body.setAngle(body, newAngle);
  if (body.sb?.lockAngle) body.sb.lockAnchorAngle = newAngle;
  if (!body.isStatic) {
    Body.setAngularVelocity(body, 0);
  }
  if (!world) return;

  const rotOffset = (pt) => {
    if (!pt) return;
    const rx = pt.x * cos - pt.y * sin;
    const ry = pt.x * sin + pt.y * cos;
    pt.x = rx;
    pt.y = ry;
  };
  const orbitWorldPt = (pt) => {
    if (!pt) return;
    const dx = pt.x - pivot.x;
    const dy = pt.y - pivot.y;
    pt.x = pivot.x + dx * cos - dy * sin;
    pt.y = pivot.y + dx * sin + dy * cos;
  };

  for (const c of Composite.allConstraints(world)) {
    if (c._sbRemoved) continue;
    const kind = c.sb?.kind;
    const isWorldMount =
      kind === 'pin' || kind === 'motorPin' || kind === 'bolt' || kind === 'boltAux';
    if (c.bodyA === body) {
      rotOffset(c.pointA);
      if (!c.bodyB && isWorldMount) orbitWorldPt(c.pointB);
    }
    if (c.bodyB === body) {
      rotOffset(c.pointB);
      if (!c.bodyA && isWorldMount) orbitWorldPt(c.pointA);
    }
  }
}

// Safely orbit & rotate a set of selected bodies around a shared world pivot by `deltaAngle`,
// keeping all internal/attached constraint offsets and world-mounted pins/bolts intact!
export function rotateBodiesAroundPivotSafely(world, bodies, pivot, deltaAngle) {
  if (!bodies || bodies.length === 0 || !pivot || Math.abs(deltaAngle) < 1e-9) return;
  const bodySet = new Set();
  for (const b of bodies) {
    if (b && !b.sb?._removed && !b.sb?.isBoundary) bodySet.add(b);
  }
  if (bodySet.size === 0) return;

  const cos = Math.cos(deltaAngle);
  const sin = Math.sin(deltaAngle);
  const rotOffset = (pt) => {
    if (!pt) return;
    const rx = pt.x * cos - pt.y * sin;
    const ry = pt.x * sin + pt.y * cos;
    pt.x = rx;
    pt.y = ry;
  };
  const orbitWorldPt = (pt) => {
    if (!pt) return;
    const dx = pt.x - pivot.x;
    const dy = pt.y - pivot.y;
    pt.x = pivot.x + dx * cos - dy * sin;
    pt.y = pivot.y + dx * sin + dy * cos;
  };

  for (const b of bodySet) {
    const dx = b.position.x - pivot.x;
    const dy = b.position.y - pivot.y;
    Body.setPosition(b, {
      x: pivot.x + dx * cos - dy * sin,
      y: pivot.y + dx * sin + dy * cos,
    });
    Body.setAngle(b, b.angle + deltaAngle);
    if (b.sb?.lockX) b.sb.lockAnchorX = b.position.x;
    if (b.sb?.lockY) b.sb.lockAnchorY = b.position.y;
    if (b.sb?.lockAngle) b.sb.lockAnchorAngle = b.angle;
    if (!b.isStatic) {
      Body.setVelocity(b, { x: 0, y: 0 });
      Body.setAngularVelocity(b, 0);
    }
  }

  if (!world) return;
  for (const c of Composite.allConstraints(world)) {
    if (c._sbRemoved) continue;
    const kind = c.sb?.kind;
    const isWorldMount =
      kind === 'pin' || kind === 'motorPin' || kind === 'bolt' || kind === 'boltAux';
    if (c.bodyA && bodySet.has(c.bodyA)) {
      rotOffset(c.pointA);
      if (!c.bodyB && isWorldMount) orbitWorldPt(c.pointB);
    }
    if (c.bodyB && bodySet.has(c.bodyB)) {
      rotOffset(c.pointB);
      if (!c.bodyA && isWorldMount) orbitWorldPt(c.pointA);
    }
  }
}

// Safely depenetrate & velocity-cap a newly solidified rigid body (e.g. Water -> Ice or Molten -> Metal)
// so overlapping neighbors or boundaries NEVER trigger explosive Matter.js position-solver launches!
export function stabilizePhaseSpawnedBody(world, newBody, initStepVel = { x: 0, y: 0 }, graceSteps = 24) {
  if (!world || !newBody) return;
  const allBodies = Composite.allBodies(world);

  const resolvePass = (staticPass) => {
    let moved = false;
    for (let i = 0; i < allBodies.length; i++) {
      const other = allBodies[i];
      if (other === newBody || other.isSensor || other.sb?._removed) continue;
      if (Boolean(other.isStatic) !== staticPass) continue;

      const bA = newBody.bounds;
      const bB = other.bounds;
      if (bA.max.x < bB.min.x || bA.min.x > bB.max.x || bA.max.y < bB.min.y || bA.min.y > bB.max.y) {
        continue;
      }
      const col = Collision.collides(newBody, other);
      if (!col || !col.collided || !(col.depth > 0.05)) continue;

      // Note: Matter.Collision.collides may swap col.bodyA/col.bodyB internally;
      // orient normal unambiguously from `other` toward `newBody`!
      const dx = newBody.position.x - other.position.x;
      const dy = newBody.position.y - other.position.y;
      const sign = dx * col.normal.x + dy * col.normal.y >= 0 ? 1 : -1;
      let nx = col.normal.x * sign;
      let ny = col.normal.y * sign;
      // Against dynamic siblings inside a container, slightly bias relief upward (-y) into free surface
      if (!staticPass && Math.abs(nx) > 0.85 && Math.abs(ny) < 0.3) {
        ny -= 0.35;
        const len = Math.hypot(nx, ny) || 1;
        nx /= len;
        ny /= len;
      }
      const push = col.depth + 0.6;
      Body.setPosition(newBody, {
        x: newBody.position.x + nx * push,
        y: newBody.position.y + ny * push,
      });
      moved = true;
    }
    return moved;
  };

  // Resolve dynamic overlaps first, then enforce static walls/floor LAST in every iteration
  // so a newly formed block can NEVER be pushed through a thin container wall!
  for (let iter = 0; iter < 6; iter++) {
    const movedDyn = resolvePass(false);
    const movedStat = resolvePass(true);
    if (!movedDyn && !movedStat) break;
  }

  // If wedged horizontally in a gap narrower than newBody's width, lift upward toward the free fluid surface!
  const hasResidualOverlap = () => {
    const bA = newBody.bounds;
    for (let i = 0; i < allBodies.length; i++) {
      const other = allBodies[i];
      if (other === newBody || other.isSensor || other.sb?._removed) continue;
      const bB = other.bounds;
      if (bA.max.x < bB.min.x || bA.min.x > bB.max.x || bA.max.y < bB.min.y || bA.min.y > bB.max.y) continue;
      const col = Collision.collides(newBody, other);
      if (col && col.collided && col.depth > 1.2) return true;
    }
    return false;
  };

  for (let lift = 0; lift < 6 && hasResidualOverlap(); lift++) {
    const stepUp = (newBody.sb?.h || 24) * 0.55;
    Body.setPosition(newBody, { x: newBody.position.x, y: newBody.position.y - stepUp });
    resolvePass(false);
    resolvePass(true);
  }

  // Also grant a brief impulse-cap grace window to any immediate touching dynamic neighbor
  // so neither the newly formed crystal nor an adjacent block can ever be ejected!
  const bFinal = newBody.bounds;
  for (let i = 0; i < allBodies.length; i++) {
    const other = allBodies[i];
    if (other === newBody || other.isStatic || other.isSensor || !other.sb || other.sb._removed) continue;
    const bB = other.bounds;
    if (
      bFinal.max.x + 2 >= bB.min.x &&
      bFinal.min.x - 2 <= bB.max.x &&
      bFinal.max.y + 2 >= bB.min.y &&
      bFinal.min.y - 2 <= bB.max.y
    ) {
      other.sb.spawnGraceSteps = Math.max(other.sb.spawnGraceSteps || 0, Math.min(18, graceSteps));
    }
  }

  // Clamp initial step velocity gently AFTER setPosition so Verlet positionPrev has zero phantom spike
  const maxStepSpd = 0.8; // 96 px/s at 120Hz
  let vx = Number.isFinite(initStepVel.x) ? initStepVel.x : 0;
  let vy = Number.isFinite(initStepVel.y) ? initStepVel.y : 0;
  const spd = Math.hypot(vx, vy);
  if (spd > maxStepSpd) {
    vx = (vx / spd) * maxStepSpd;
    vy = (vy / spd) * maxStepSpd;
  }
  Body.setVelocity(newBody, { x: vx, y: vy });
  Body.setAngularVelocity(newBody, 0);
  if (newBody.sb) {
    newBody.sb.spawnGraceSteps = graceSteps;
  }
}

// Analytic circle collisions are exact regardless of vertex count, so 28 sides keeps AABBs & raycasts light!
function circleSides() {
  return 28;
}

export function ignoreCollisionPair(bodyA, bodyB) {
  if (!bodyA?.sb || !bodyB?.sb || bodyA === bodyB) return;
  bodyA.collisionFilter.sbIgnore?.add(bodyB.sb.id);
  bodyB.collisionFilter.sbIgnore?.add(bodyA.sb.id);
}

export function hasCustomNoCollidePair(bodyA, bodyB) {
  if (!bodyA?.sb || !bodyB?.sb || bodyA === bodyB) return false;
  return Boolean(bodyA.sb.customIgnoreIds?.includes(bodyB.sb.id));
}

// Invisible infinite-length individual pair no-collide link (completely separate from pin/bolt ignores!)
export function addCustomNoCollidePair(bodyA, bodyB) {
  if (!bodyA?.sb || !bodyB?.sb || bodyA === bodyB) return false;
  if (bodyA.sb.isBoundary || bodyB.sb.isBoundary) return false;
  if (!Array.isArray(bodyA.sb.customIgnoreIds)) bodyA.sb.customIgnoreIds = [];
  if (!Array.isArray(bodyB.sb.customIgnoreIds)) bodyB.sb.customIgnoreIds = [];
  if (bodyA.sb.customIgnoreIds.includes(bodyB.sb.id)) return false;
  bodyA.sb.customIgnoreIds.push(bodyB.sb.id);
  if (!bodyB.sb.customIgnoreIds.includes(bodyA.sb.id)) {
    bodyB.sb.customIgnoreIds.push(bodyA.sb.id);
  }
  ignoreCollisionPair(bodyA, bodyB);
  return true;
}

export function removeCustomNoCollidePair(world, bodyA, bodyB) {
  if (!bodyA?.sb || !bodyB?.sb || bodyA === bodyB) return false;
  let removed = false;
  if (Array.isArray(bodyA.sb.customIgnoreIds)) {
    const idx = bodyA.sb.customIgnoreIds.indexOf(bodyB.sb.id);
    if (idx !== -1) {
      bodyA.sb.customIgnoreIds.splice(idx, 1);
      removed = true;
    }
  }
  if (Array.isArray(bodyB.sb.customIgnoreIds)) {
    const idx = bodyB.sb.customIgnoreIds.indexOf(bodyA.sb.id);
    if (idx !== -1) {
      bodyB.sb.customIgnoreIds.splice(idx, 1);
      removed = true;
    }
  }
  if (removed && world) {
    restoreCollisionPairIfUnpinned(world, bodyA, bodyB);
  }
  return removed;
}

export function clearCustomNoCollideForBody(world, body) {
  if (!body?.sb || !Array.isArray(body.sb.customIgnoreIds) || body.sb.customIgnoreIds.length === 0) return 0;
  const partnerIds = [...body.sb.customIgnoreIds];
  body.sb.customIgnoreIds.length = 0;
  let cleared = 0;
  if (world) {
    const all = Composite.allBodies(world);
    for (let i = 0; i < all.length; i++) {
      const other = all[i];
      if (!other?.sb || other === body) continue;
      if (partnerIds.includes(other.sb.id)) {
        if (Array.isArray(other.sb.customIgnoreIds)) {
          const idx = other.sb.customIgnoreIds.indexOf(body.sb.id);
          if (idx !== -1) other.sb.customIgnoreIds.splice(idx, 1);
        }
        restoreCollisionPairIfUnpinned(world, body, other);
        cleared++;
      }
    }
  }
  return cleared;
}

export function restoreCollisionPairIfUnpinned(world, bodyA, bodyB) {
  if (!bodyA?.sb || !bodyB?.sb || bodyA === bodyB) return;
  if (hasCustomNoCollidePair(bodyA, bodyB)) return;
  for (const c of Composite.allConstraints(world)) {
    const k = c.sb?.kind;
    if (k !== 'pin' && k !== 'bolt' && k !== 'boltAux') continue;
    if ((c.bodyA === bodyA && c.bodyB === bodyB) || (c.bodyA === bodyB && c.bodyB === bodyA)) {
      return;
    }
  }
  bodyA.collisionFilter.sbIgnore?.delete(bodyB.sb.id);
  bodyB.collisionFilter.sbIgnore?.delete(bodyA.sb.id);
}

export function createRockBlock(x, y, w = 36, h = 30, opts = {}) {
  const cw = Math.max(14, w);
  const ch = Math.max(14, h);
  const body = Bodies.rectangle(x, y, cw, ch, {
    density: opts.density ?? 0.0034,
    friction: opts.friction ?? 0.82,
    restitution: opts.restitution ?? 0.08,
    angle: opts.angle || 0,
    isStatic: false,
  });
  const areaHp = Math.max(85, Math.min(340, cw * ch * 0.06));
  tagBody(body, {
    kind: 'rock',
    label: '火山岩 (玄武岩)',
    material: 'stone',
    w: cw,
    h: ch,
    destructible: opts.destructible ?? true,
    maxHp: areaHp,
    temp: opts.temp ?? 420,
    color: '#334155',
    accent: '#64748b',
    ...opts.meta,
  });
  if (opts.isStatic) setBodyStaticSafe(body, true);
  return body;
}

export function createWoodBox(x, y, w = 52, h = 52, opts = {}) {
  const cw = Math.max(14, w);
  const ch = Math.max(14, h);
  const body = Bodies.rectangle(x, y, cw, ch, {
    density: opts.density ?? 0.0014,
    friction: opts.friction ?? 0.55,
    restitution: opts.restitution ?? 0.15,
    angle: opts.angle || 0,
    isStatic: Boolean(opts.isStatic),
  });
  const areaHp = Math.max(42, Math.min(260, cw * ch * 0.032));
  return tagBody(body, {
    kind: 'wood',
    label: '木ブロック',
    material: 'wood',
    w: cw,
    h: ch,
    destructible: opts.destructible ?? !opts.isStatic,
    maxHp: areaHp,
    temp: opts.temp ?? AMBIENT_TEMP,
    color: '#c88a4b',
    accent: '#9b622d',
    ...opts.meta,
  });
}

export function createIceBlock(x, y, w = 56, h = 56, opts = {}) {
  const cw = Math.max(14, w);
  const ch = Math.max(14, h);
  const body = Bodies.rectangle(x, y, cw, ch, {
    density: opts.density ?? 0.0011,
    friction: opts.friction ?? 0.025,
    frictionStatic: 0.03,
    restitution: opts.restitution ?? 0.08,
    angle: opts.angle || 0,
    isStatic: Boolean(opts.isStatic),
  });
  const areaHp = Math.max(36, Math.min(220, cw * ch * 0.024));
  return tagBody(body, {
    kind: 'ice',
    label: '氷ブロック',
    material: 'ice',
    w: cw,
    h: ch,
    initW: cw,
    initH: ch,
    meltDropAccum: 0,
    destructible: opts.destructible ?? !opts.isStatic,
    maxHp: areaHp,
    temp: opts.temp ?? -18,
    color: '#a5f3fc',
    accent: '#ecfeff',
    ...opts.meta,
  });
}

export function createMetalBlock(x, y, w = 64, h = 44, opts = {}) {
  const cw = Math.max(14, w);
  const ch = Math.max(14, h);
  const body = Bodies.rectangle(x, y, cw, ch, {
    density: opts.density ?? 0.0045,
    friction: opts.friction ?? 0.4,
    restitution: opts.restitution ?? 0.1,
    angle: opts.angle || 0,
    isStatic: Boolean(opts.isStatic),
  });
  return tagBody(body, {
    kind: 'metal',
    label: '鉄ブロック',
    material: 'metal',
    w: cw,
    h: ch,
    destructible: Boolean(opts.destructible),
    maxHp: 320,
    temp: opts.temp ?? AMBIENT_TEMP,
    color: '#738296',
    accent: '#4a5568',
    ...opts.meta,
  });
}

export function createGlassPane(x, y, w = 20, h = 92, opts = {}) {
  const cw = Math.max(10, w);
  const ch = Math.max(10, h);
  const body = Bodies.rectangle(x, y, cw, ch, {
    density: opts.density ?? 0.0016,
    friction: opts.friction ?? 0.18,
    restitution: opts.restitution ?? 0.08,
    angle: opts.angle || 0,
    isStatic: Boolean(opts.isStatic),
  });
  return tagBody(body, {
    kind: 'glass',
    label: 'ガラス板',
    material: 'glass',
    w: cw,
    h: ch,
    destructible: opts.destructible ?? true,
    maxHp: 18,
    temp: opts.temp ?? AMBIENT_TEMP,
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
    label: 'ドミノ',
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
  const r = Math.max(8, Math.min(400, radius));
  const palette = ['#22d3ee', '#f43f5e', '#a3e635', '#facc15', '#c084fc'];
  const color = opts.color || palette[Math.floor(Math.random() * palette.length)];
  const body = Bodies.circle(x, y, r, {
    density: opts.density ?? 0.002,
    friction: opts.friction ?? 0.08,
    frictionAir: 0.002,
    restitution: opts.restitution ?? 0.94,
    isStatic: Boolean(opts.isStatic),
  }, circleSides(r));
  return tagBody(body, {
    kind: 'ball',
    label: '弾性ボール',
    material: 'rubber',
    radius: r,
    destructible: false,
    color,
    accent: '#ffffff',
  });
}

export function createHeavyBall(x, y, radius = 26, opts = {}) {
  const r = Math.max(10, Math.min(400, radius));
  const body = Bodies.circle(x, y, r, {
    density: opts.density ?? 0.009,
    friction: opts.friction ?? 0.25,
    restitution: opts.restitution ?? 0.22,
    isStatic: Boolean(opts.isStatic),
  }, circleSides(r));
  return tagBody(body, {
    kind: 'metalBall',
    label: '鉄球',
    material: 'metal',
    radius: r,
    destructible: false,
    temp: opts.temp ?? AMBIENT_TEMP,
    color: '#475569',
    accent: '#94a3b8',
  });
}

export function createTNT(x, y, size = 46, opts = {}) {
  const s = Math.max(24, size);
  const power = opts.power ?? 1.05;
  const blastRadius = opts.radius ?? Math.round(205 * Math.pow(power, 0.7));
  const body = Bodies.rectangle(x, y, s, s, {
    density: 0.0015,
    friction: 0.5,
    restitution: 0.15,
    angle: opts.angle || 0,
    isStatic: Boolean(opts.isStatic),
  });
  return tagBody(body, {
    kind: 'tnt',
    label: 'TNT',
    material: 'wood',
    w: s,
    h: s,
    destructible: true,
    maxHp: 22,
    explosive: true,
    blastRadius,
    blastImpulse: 17 * power,
    blastPower: power,
    armed: false,
    fuseTimer: -1,
    keyActivate: opts.keyActivate || '',
    color: '#ef4444',
    accent: '#fef2f2',
  });
}

export function createTimedBomb(x, y, radius = 22, delay = 2.6, opts = {}) {
  const power = opts.power ?? 1.35;
  const blastRadius = opts.radius ?? Math.round(215 * Math.pow(power, 0.65));
  const d = Math.max(0.3, delay);
  const body = Bodies.circle(x, y, radius, {
    density: 0.0032,
    friction: 0.35,
    restitution: 0.42,
  }, 24);
  return tagBody(body, {
    kind: 'bomb',
    label: '時限爆弾',
    material: 'metal',
    radius,
    destructible: true,
    maxHp: 30,
    explosive: true,
    blastRadius,
    blastImpulse: 18 * power,
    blastPower: power,
    fuseTimer: d,
    maxFuse: d,
    lastBeepSecond: Math.ceil(d),
    keyActivate: opts.keyActivate || '',
    color: '#1e293b',
    accent: '#f97316',
  });
}

export function createMine(x, y, opts = {}) {
  const w = 44;
  const h = 18;
  const power = opts.power ?? 1.0;
  const blastRadius = opts.radius ?? Math.round(200 * Math.pow(power, 0.7));
  const armDelay = opts.armDelay ?? 0.45;
  const body = Bodies.rectangle(x, y, w, h, {
    density: 0.004,
    friction: 0.85,
    restitution: 0.05,
  });
  return tagBody(body, {
    kind: 'mine',
    label: '感圧地雷',
    material: 'metal',
    w,
    h,
    destructible: true,
    maxHp: 15,
    explosive: true,
    isMine: true,
    armDelay,
    blastRadius,
    blastImpulse: 19 * power,
    blastPower: power,
    fuseTimer: -1,
    keyActivate: opts.keyActivate || '',
    color: '#334155',
    accent: '#ef4444',
  });
}

export function createBouncer(x, y, w = 110, h = 22, angle = 0, bounceStrength = 18) {
  const body = Bodies.rectangle(x, y, Math.max(36, w), h, {
    isStatic: true,
    angle,
    friction: 0.2,
    restitution: 1.0,
  });
  return tagBody(body, {
    kind: 'bouncer',
    label: 'バウンサー',
    material: 'rubber',
    w: Math.max(36, w),
    h,
    bounceStrength,
    pulse: 0,
    color: '#10b981',
    accent: '#6ee7b7',
  });
}

export function createConveyor(x, y, w = 220, h = 24, angle = 0, speed = 5.0, opts = {}) {
  const body = Bodies.rectangle(x, y, Math.max(44, w), h, {
    isStatic: true,
    angle,
    friction: 0.9,
    restitution: 0.05,
  });
  return tagBody(body, {
    kind: 'conveyor',
    label: 'コンベア',
    material: 'metal',
    w: Math.max(44, w),
    h,
    conveyorSpeed: speed,
    beltOffset: 0,
    keyForward: opts.keyForward || '',
    keyReverse: opts.keyReverse || '',
    activeSpeed: speed,
    color: '#3b82f6',
    accent: '#93c5fd',
  });
}

// Constant-module gear geometry: tooth pitch, depth, and thickness stay identical
// regardless of gear radius/tooth count, so ANY two gears mesh cleanly!
export const GEAR_TOOTH_PITCH = 28;
export const GEAR_TOOTH_DEPTH = 13;
export const GEAR_TOOTH_WIDTH = 11.2;

export function computeGearGeometry(targetRadius = 48, explicitTeeth = null) {
  const rawTeeth =
    explicitTeeth != null
      ? Math.round(explicitTeeth)
      : Math.round((2 * Math.PI * Math.max(24, targetRadius)) / GEAR_TOOTH_PITCH);
  const teeth = Math.max(6, Math.min(100, rawTeeth));
  const pitchRadius = (teeth * GEAR_TOOTH_PITCH) / (2 * Math.PI);
  const coreRadius = Math.max(14, pitchRadius - GEAR_TOOTH_DEPTH * 0.48);
  const outerRadius = pitchRadius + GEAR_TOOTH_DEPTH * 0.52;
  return {
    teeth,
    pitchRadius,
    coreRadius,
    outerRadius,
    toothDepth: GEAR_TOOTH_DEPTH,
    toothWidth: GEAR_TOOTH_WIDTH,
  };
}

// Compound gear body + center axle pin, built-in generator, rigid bolt, OR completely unpinned free wheel!
export function createGear(world, x, y, radius = 48, teeth = null, motorRadPerSec = 0, opts = {}) {
  const geom = computeGearGeometry(radius, teeth);
  const mountType =
    opts.mountType === 'bolt'
      ? 'bolt'
      : opts.mountType === 'none'
      ? 'none'
      : opts.mountType === 'generator'
      ? 'generator'
      : 'pin';
  const effectiveMotor = mountType === 'pin' ? motorRadPerSec : 0;
  const parts = [];
  const coreSegments = Math.max(28, Math.min(72, geom.teeth * 2));
  const core = Bodies.circle(x, y, geom.coreRadius, {}, coreSegments);
  parts.push(core);

  const toothRadialLen = geom.toothDepth + 4;
  const toothCenterDist = geom.pitchRadius - 1.5;
  for (let i = 0; i < geom.teeth; i++) {
    const a = (i / geom.teeth) * Math.PI * 2;
    const tx = x + Math.cos(a) * toothCenterDist;
    const ty = y + Math.sin(a) * toothCenterDist;
    const tooth = Bodies.rectangle(tx, ty, toothRadialLen, geom.toothWidth, { angle: a });
    parts.push(tooth);
  }

  const gear = Body.create({
    parts,
    density: 0.0038,
    friction: 0.38,
    frictionAir: 0.004,
    restitution: 0.1,
  });

  Body.setPosition(gear, { x, y });

  tagBody(gear, {
    kind: 'gear',
    label: mountType === 'generator' ? `発電歯車 (${geom.teeth}枚)` : `歯車 (${geom.teeth}枚)`,
    material: 'gear',
    radius: geom.outerRadius,
    pitchRadius: geom.pitchRadius,
    coreRadius: geom.coreRadius,
    teeth: geom.teeth,
    motorRadPerSec: effectiveMotor,
    motorTorque: Math.max(0.1, Math.min(5.0, opts.motorTorque ?? 1.0)),
    separateBrakeTorque: Boolean(opts.separateBrakeTorque),
    brakeTorque: Math.max(0.1, Math.min(5.0, opts.brakeTorque ?? 1.0)),
    electricControlled: Boolean(opts.electricControlled),
    keyForward: opts.keyForward || '',
    keyReverse: opts.keyReverse || '',
    keyBrake: opts.keyBrake || '',
    color: '#64748b',
    accent: '#f8fafc',
  });

  Composite.add(world, gear);
  const host =
    mountType !== 'none' &&
    opts.hostBody &&
    !opts.hostBody.sb?._removed &&
    !opts.hostBody.sb?.isBoundary &&
    opts.hostBody !== gear
      ? opts.hostBody
      : null;
  let constraint = null;
  let generator = null;
  if (!opts.skipPin && mountType !== 'none') {
    constraint =
      mountType === 'bolt'
        ? createBoltConstraint(world, host, { x, y }, gear, { x, y })
        : createPinConstraint(world, host, { x, y }, gear, { x, y });
    if (mountType === 'generator') {
      const genRadius = Math.max(15, Math.min(28, Math.round(geom.coreRadius * 0.56)));
      generator = createBattery(world, x, y, 0, {
        powerMode: 'generator',
        hostBody: gear,
        radius: genRadius,
        genLoadResist: opts.genLoadResist ?? 1.0,
      });
      const gid = genGroupId();
      gear.sb.groupId = gid;
      gear.sb.groupName = '発電歯車';
      generator.sb.groupId = gid;
      generator.sb.groupName = '発電歯車';
    }
  }
  return { body: gear, constraint, generator, hostBody: host, mountType };
}

export const LASER_COLOR_PRESETS = Object.freeze({
  red: { label: '赤', hex: '#ff2e63', dn: -0.095 },
  white: { label: '白 (分光)', hex: '#f8fafc', dn: 0.0, spectral: true },
  amber: { label: '橙', hex: '#f59e0b', dn: -0.055 },
  green: { label: '緑', hex: '#22c55e', dn: 0.0 },
  cyan: { label: 'シアン', hex: '#06b6d4', dn: 0.036 },
  blue: { label: '青', hex: '#3b82f6', dn: 0.074 },
  violet: { label: '紫', hex: '#a855f7', dn: 0.115 },
});

export const SPECTRUM_BANDS = Object.freeze([
  { key: 'red', hex: '#ff2e55', dn: -0.095 },
  { key: 'orange', hex: '#ff7a18', dn: -0.062 },
  { key: 'yellow', hex: '#facc15', dn: -0.03 },
  { key: 'green', hex: '#22c55e', dn: 0.0 },
  { key: 'cyan', hex: '#06b6d4', dn: 0.036 },
  { key: 'blue', hex: '#3b82f6', dn: 0.074 },
  { key: 'violet', hex: '#a855f7', dn: 0.115 },
]);

export function createLaserEmitter(x, y, angle = 0, opts = {}) {
  const w = 48;
  const h = 28;
  const colorKey = LASER_COLOR_PRESETS[opts.laserColor] ? opts.laserColor : 'red';
  const preset = LASER_COLOR_PRESETS[colorKey];
  const power = Math.max(0.2, Math.min(3.0, Number(opts.laserPower ?? 1.0)));
  const body = Bodies.rectangle(x, y, w, h, {
    isStatic: false,
    angle,
    density: 0.002,
  });
  tagBody(body, {
    kind: 'laser',
    label: 'レーザー砲',
    material: 'metal',
    w,
    h,
    laserActive: opts.laserActive ?? true,
    laserRange: opts.laserRange ?? 2400,
    laserColor: colorKey,
    laserPower: power,
    keyActivate: opts.keyActivate || '',
    isFiring: opts.laserActive ?? true,
    color: '#1e293b',
    accent: preset.hex,
  });
  if (opts.isStatic ?? true) setBodyStaticSafe(body, true);
  return body;
}

// Optical Mirror & 50/50 Beam Splitter (Half-Mirror)
export function createMirror(x, y, w = 130, h = 14, angle = 0, opts = {}) {
  const width = Math.max(36, Math.min(600, Number(w) || 130));
  const height = Math.max(10, Math.min(28, Number(h) || 14));
  const mode = opts.mirrorMode === 'splitter' ? 'splitter' : 'mirror';
  const defaultRefl = mode === 'splitter' ? 0.5 : 0.98;
  const reflectivity = Math.max(0.1, Math.min(1.0, Number(opts.reflectivity ?? defaultRefl)));
  const body = Bodies.rectangle(x, y, width, height, {
    isStatic: false,
    angle,
    density: 0.0024,
    friction: 0.35,
    restitution: 0.2,
  });
  tagBody(body, {
    kind: 'mirror',
    label: mode === 'splitter' ? 'ハーフミラー' : '反射鏡',
    material: 'glass',
    w: width,
    h: height,
    mirrorMode: mode,
    reflectivity,
    destructible: false,
    color: mode === 'splitter' ? '#38bdf8' : '#e2e8f0',
    accent: '#38bdf8',
  });
  if (opts.isStatic ?? true) setBodyStaticSafe(body, true);
  return body;
}

// Optical Crystal Prism (Equilateral Triangle — True Snell's Law Refraction, TIR & Rainbow Dispersion!)
export function createPrism(x, y, radius = 58, angle = 0, opts = {}) {
  const r = Math.max(24, Math.min(200, Number(radius) || 58));
  const halfW = r * 0.86602540378;
  const halfH = r * 0.5;
  const localVerts = [
    { x: 0, y: -r },
    { x: halfW, y: halfH },
    { x: -halfW, y: halfH },
  ];
  const body = Body.create({
    position: { x, y },
    vertices: Vertices.create(localVerts),
    isStatic: false,
    density: 0.0022,
    friction: 0.2,
    restitution: 0.25,
    frictionAir: 0.003,
  });
  if (angle) Body.setAngle(body, angle);
  const ior = Math.max(1.1, Math.min(2.4, Number(opts.refractiveIndex ?? 1.52)));
  const dispersion = Math.max(0.0, Math.min(2.0, Number(opts.dispersion ?? 1.0)));
  tagBody(body, {
    kind: 'prism',
    label: '光学プリズム',
    material: 'glass',
    prismSize: r,
    w: halfW * 2,
    h: r + halfH,
    localMinX: -halfW,
    localMinY: -r,
    localOutline: localVerts,
    refractiveIndex: ior,
    dispersion,
    destructible: false,
    color: '#bae6fd',
    accent: '#38bdf8',
  });
  if (opts.isStatic ?? true) setBodyStaticSafe(body, true);
  return body;
}

// Optical Photo-Sensor (Laser Detector -> Electrical Circuit Trigger / Tripwire!)
export function createPhotoSensor(x, y, angle = 0, opts = {}) {
  const w = 42;
  const h = 30;
  const trigger = opts.sensorTrigger === 'blocked' ? 'blocked' : 'lit';
  const filter = opts.sensorFilter || 'any';
  const voltageOut = Math.max(6, Math.min(72, Number(opts.voltageOut ?? 12)));
  const body = Bodies.rectangle(x, y, w, h, {
    isStatic: false,
    angle,
    density: 0.0024,
    friction: 0.4,
    restitution: 0.2,
  });
  tagBody(body, {
    kind: 'photoSensor',
    label: '光センサー',
    material: 'metal',
    w,
    h,
    conductive: true,
    sensorTrigger: trigger, // 'lit' | 'blocked'
    sensorFilter: filter, // 'any' | 'red' | 'orange' | 'yellow' | 'green' | 'cyan' | 'blue' | 'violet'
    voltageOut,
    sensorLit: false,
    sensorActiveOut: trigger === 'blocked',
    sensorHitIntensity: 0,
    sensorHitColor: '',
    sensorHitColors: new Set(),
    destructible: false,
    color: '#1e293b',
    accent: '#38bdf8',
  });
  if (opts.isStatic ?? true) setBodyStaticSafe(body, true);
  return body;
}

// Dual-mode Thermal Emitter: Burner (intense flame heating) or Cryo Cooler (deep freeze & extinguish)
export function createThermalEmitter(x, y, angle = 0, opts = {}) {
  const w = 48;
  const h = 28;
  const mode = opts.mode === 'cooler' ? 'cooler' : 'burner';
  const body = Bodies.rectangle(x, y, w, h, {
    isStatic: opts.isStatic ?? true,
    angle,
    density: 0.002,
  });
  return tagBody(body, {
    kind: 'thermal',
    label: mode === 'cooler' ? '冷却器' : 'バーナー',
    material: 'metal',
    w,
    h,
    thermalMode: mode, // 'burner' | 'cooler'
    thermalPower: opts.power ?? 1.0, // 0.4..2.5
    thermalRange: opts.range ?? 240,
    active: opts.active ?? true,
    keyActivate: opts.keyActivate || '',
    isFiring: opts.keyActivate ? false : (opts.active ?? true),
    temp: AMBIENT_TEMP,
    color: '#1e293b',
    accent: mode === 'cooler' ? '#38bdf8' : '#f97316',
  });
}

export function createSpawner(x, y, spawnType = 'ball', interval = 1.5, angle = Math.PI / 2, opts = {}) {
  const w = 44;
  const h = 44;
  const body = Bodies.rectangle(x, y, w, h, {
    isStatic: opts.isStatic ?? true,
    isSensor: opts.isStatic ?? true,
    angle,
    density: 0.0018,
  });
  const defaultSpeed = spawnType === 'water' ? 300 : 450;
  return tagBody(body, {
    kind: 'spawner',
    label: 'スポナー',
    material: 'metal',
    w,
    h,
    spawnType,
    interval,
    launchSpeed: opts.launchSpeed ?? opts.waterSpeed ?? defaultSpeed,
    waterAmount: opts.waterAmount ?? 3,
    waterRadius: 6,
    timer: Math.min(0.25, interval),
    pulse: 0,
    keyActivate: opts.keyActivate || '',
    color: '#6366f1',
    accent: '#c7d2fe',
  });
}

// Rocket Thruster: pushes along its forward angle; scalable size & optional chamber self-heating; bolts onto parent body!
export function createThruster(world, x, y, angle = -Math.PI / 2, opts = {}) {
  const scale = Math.max(0.5, Math.min(3.0, Number(opts.scale ?? opts.thrusterScale) || 1.0));
  const w = Math.max(20, Math.round(opts.w ?? 42 * scale));
  const h = Math.max(12, Math.round(opts.h ?? 24 * scale));
  const hostBody = opts.hostBody || null;
  const body = Bodies.rectangle(x, y, w, h, {
    angle,
    density: 0.0014,
    friction: 0.45,
    frictionAir: 0.004,
    restitution: 0.15,
    isStatic: Boolean(opts.isStatic),
  });
  tagBody(body, {
    kind: 'thruster',
    label: 'スラスター',
    material: 'metal',
    w,
    h,
    thrusterScale: scale,
    thrust: opts.thrust ?? 1000,
    selfHeat: Boolean(opts.selfHeat),
    alwaysOn: opts.alwaysOn ?? !opts.keyActivate,
    keyActivate: opts.keyActivate || '',
    isFiring: false,
    color: '#334155',
    accent: '#f97316',
  });
  Composite.add(world, body);
  if (hostBody && !hostBody.sb?.isBoundary) {
    mountBodyWithBolt(world, hostBody, body, x, y);
  }
  return body;
}

// Safely rescale an existing Thruster in-place (origin-centered rebuild so body.bounds never double-offsets!)
export function resizeThrusterScale(body, newScale) {
  if (!body?.sb || body.sb.kind !== 'thruster' || body.sb._removed) return;
  const sb = body.sb;
  const scale = Math.max(0.5, Math.min(3.0, Math.round(newScale * 10) / 10));
  const w = Math.max(20, Math.round(42 * scale));
  const h = Math.max(12, Math.round(24 * scale));

  const savedAngle = body.angle;
  const savedStatic = body.isStatic;
  const savedPos = { x: body.position.x, y: body.position.y };
  const savedVel = { x: body.velocity.x, y: body.velocity.y };
  const savedOmega = body.angularVelocity;
  const savedTemp = sb.temp ?? AMBIENT_TEMP;
  const savedCF = {
    group: body.collisionFilter.group,
    category: body.collisionFilter.category,
    mask: body.collisionFilter.mask,
    sbBodyId: body.collisionFilter.sbBodyId,
    sbIgnore: body.collisionFilter.sbIgnore,
    sbLayerMask: body.collisionFilter.sbLayerMask,
  };

  if (savedStatic) setBodyStaticSafe(body, false);
  Body.setPosition(body, { x: 0, y: 0 });
  Body.setAngle(body, 0);
  const rectPart = Bodies.rectangle(0, 0, w, h, {
    density: 0.0014,
    friction: body.friction,
    frictionAir: body.frictionAir,
    restitution: body.restitution,
  });
  Body.setParts(body, [rectPart]);
  Body.setPosition(body, savedPos);
  Body.setAngle(body, savedAngle);
  Object.assign(body.collisionFilter, savedCF);

  body._original = null;
  if (savedStatic) {
    setBodyStaticSafe(body, true);
  } else {
    Body.setVelocity(body, savedVel);
    Body.setAngularVelocity(body, savedOmega);
  }

  sb.w = w;
  sb.h = h;
  sb.thrusterScale = scale;
  sb.temp = savedTemp;
  initThermalField(body);
}

export function createVoidBlock(x, y, w = 130, h = 24, angle = 0, filterMode = 'all') {
  const cw = Math.max(28, w);
  const ch = Math.max(14, h);
  const body = Bodies.rectangle(x, y, cw, ch, {
    isStatic: true,
    angle,
    friction: 0.5,
    restitution: 0.05,
  });
  return tagBody(body, {
    kind: 'void',
    label: '消滅ブロック',
    material: 'metal',
    w: cw,
    h: ch,
    filterMode, // 'all' | 'water' | 'bodies'
    pulse: 0,
    color: '#1e1b2e',
    accent: '#f43f5e',
  });
}

// ============================================================================
// Electrical & Circuit Components (Battery/Generator, Switch, Relay, Electromagnet, Piston, Lamp/Heater)
// ============================================================================

export function createBattery(world, x, y, angle = 0, opts = {}) {
  const powerMode =
    opts.powerMode === 'generator' ? 'generator' : opts.powerMode === 'storage' ? 'storage' : 'battery';
  const voltageOut = Math.max(6, Math.min(72, opts.voltageOut ?? 12));
  const hostBody =
    opts.hostBody && !opts.hostBody.sb?._removed && !opts.hostBody.sb?.isBoundary ? opts.hostBody : null;

  let body;
  if (powerMode === 'generator') {
    const r = opts.radius ?? 26;
    const genLoadResist = Math.max(0, Math.min(3.0, opts.genLoadResist ?? 1.0));
    body = Bodies.circle(
      x,
      y,
      r,
      {
        angle,
        density: 0.0032,
        friction: 0.45,
        frictionAir: 0.004,
        restitution: 0.15,
        isStatic: Boolean(opts.isStatic && !hostBody),
      },
      circleSides(r)
    );
    tagBody(body, {
      kind: 'battery',
      label: '発電機',
      material: 'metal',
      radius: r,
      powerMode: 'generator',
      voltageOut,
      powerOn: opts.powerOn ?? true,
      generatedVoltage: 0,
      genLoadResist,
      genLoad: 0,
      keyActivate: opts.keyActivate || '',
      conductive: true,
      color: '#1e293b',
      accent: '#38bdf8',
    });
  } else if (powerMode === 'storage') {
    const w = opts.w ?? 64;
    const h = opts.h ?? 36;
    const chargeCapacity = Math.max(20, Math.min(500, opts.chargeCapacity ?? 100));
    const initCharge =
      opts.charge !== undefined
        ? Math.max(0, Math.min(chargeCapacity, opts.charge))
        : Math.round(chargeCapacity * (opts.chargeRatio ?? 0.4));
    body = Bodies.rectangle(x, y, w, h, {
      angle,
      density: 0.0042,
      friction: 0.48,
      restitution: 0.1,
      isStatic: hostBody ? false : (opts.isStatic ?? false),
    });
    tagBody(body, {
      kind: 'battery',
      label: `蓄電池 (${Math.round(voltageOut)}V)`,
      material: 'metal',
      w,
      h,
      powerMode: 'storage',
      voltageOut,
      powerOn: opts.powerOn ?? true,
      charge: initCharge,
      chargeCapacity,
      chargeState: 'idle', // 'idle' | 'charging' | 'discharging'
      chargeRate: 0,
      generatedVoltage: 0,
      keyActivate: opts.keyActivate || '',
      conductive: true,
      color: '#1e293b',
      accent: '#10b981',
    });
  } else {
    const w = opts.w ?? 56;
    const h = opts.h ?? 34;
    body = Bodies.rectangle(x, y, w, h, {
      angle,
      density: 0.0036,
      friction: 0.48,
      restitution: 0.12,
      isStatic: hostBody ? false : (opts.isStatic ?? false),
    });
    tagBody(body, {
      kind: 'battery',
      label: `定電圧電源 (${Math.round(voltageOut)}V)`,
      material: 'metal',
      w,
      h,
      powerMode: 'battery',
      voltageOut,
      powerOn: opts.powerOn ?? true,
      generatedVoltage: 0,
      keyActivate: opts.keyActivate || '',
      conductive: true,
      color: '#1e293b',
      accent: '#eab308',
    });
  }

  if (world) {
    Composite.add(world, body);
    if (!opts.skipPin) {
      if (hostBody) {
        mountBodyWithBolt(world, hostBody, body, x, y);
      } else if (powerMode === 'generator' && !body.isStatic) {
        createPinConstraint(world, null, { x, y }, body, { x, y });
      }
    }
  }
  return body;
}

export function createSwitch(x, y, angle = 0, opts = {}) {
  const switchMode =
    opts.switchMode === 'key' ? 'key' : opts.switchMode === 'toggle' ? 'toggle' : 'pressure';
  const w = opts.w ?? (switchMode === 'pressure' ? 68 : 46);
  const h = opts.h ?? (switchMode === 'pressure' ? 16 : 30);
  const body = Bodies.rectangle(x, y, w, h, {
    angle,
    density: 0.0024,
    friction: 0.5,
    restitution: 0.1,
    isStatic: opts.isStatic ?? true,
  });
  const keyActionMode = opts.keyActionMode === 'push' ? 'push' : 'toggle';
  const pushPolarity = opts.pushPolarity === 'break' ? 'break' : 'make';
  const initialSwitchOn =
    opts.switchOn !== undefined
      ? Boolean(opts.switchOn)
      : switchMode === 'key' && keyActionMode === 'push'
      ? pushPolarity === 'break'
      : false;
  return tagBody(body, {
    kind: 'switch',
    label:
      switchMode === 'pressure'
        ? '感圧スイッチ'
        : switchMode === 'key'
        ? keyActionMode === 'push'
          ? 'キー押下スイッチ'
          : 'キー専用スイッチ'
        : 'トグルスイッチ',
    material: 'metal',
    w,
    h,
    switchMode, // 'pressure' | 'toggle' | 'key'
    keyActionMode, // 'toggle' | 'push' (applies when switchMode === 'key')
    pushPolarity, // 'make' (押してる間通電) | 'break' (押してる間絶縁)
    switchOn: initialSwitchOn,
    toggleCooldown: 0,
    keyActivate: opts.keyActivate || '',
    conductive: true,
    color: '#1e293b',
    accent: switchMode === 'key' ? '#38bdf8' : '#22c55e',
  });
}

export function createRelay(x, y, angle = 0, opts = {}) {
  const w = opts.w ?? 52;
  const h = opts.h ?? 32;
  const relayMode = opts.relayMode === 'clock' ? 'clock' : 'delayOn';
  const relayDelay = Math.max(0.1, Math.min(8.0, opts.relayDelay ?? 1.0));
  const body = Bodies.rectangle(x, y, w, h, {
    angle,
    density: 0.0022,
    friction: 0.45,
    restitution: 0.1,
    isStatic: opts.isStatic ?? true,
  });
  return tagBody(body, {
    kind: 'relay',
    label: relayMode === 'clock' ? 'クロックリレー' : '遅延リレー',
    material: 'metal',
    w,
    h,
    relayMode, // 'delayOn' | 'clock'
    relayDelay,
    relayTimer: 0,
    relayInputV: 0,
    relayOutputV: 0,
    relayOutputOn: false,
    conductive: false, // Directional via IN (left) -> OUT (right) wires so input never shorts output
    color: '#1e293b',
    accent: '#a855f7',
  });
}

export function createElectromagnet(x, y, angle = 0, opts = {}) {
  const w = opts.w ?? 58;
  const h = opts.h ?? 34;
  const magnetMode = opts.magnetMode === 'repel' ? 'repel' : 'attract';
  const body = Bodies.rectangle(x, y, w, h, {
    angle,
    density: 0.0046,
    friction: 0.45,
    restitution: 0.1,
    isStatic: opts.isStatic ?? true,
  });
  return tagBody(body, {
    kind: 'electromagnet',
    label: magnetMode === 'repel' ? '電磁石 (反発)' : '電磁石',
    material: 'metal',
    w,
    h,
    magnetMode, // 'attract' | 'repel'
    magnetPower: opts.magnetPower ?? 1.25,
    magnetRange: opts.magnetRange ?? 260,
    isFiring: false,
    conductive: true,
    color: '#1e293b',
    accent: '#38bdf8',
  });
}

// Piston cylinder length scales proportionally with its configured stroke so the rod fits physically inside!
export function computePistonBaseLength(stroke = 100) {
  const s = Math.max(30, Math.min(240, Number(stroke) || 100));
  return Math.max(46, Math.min(240, Math.round(s + 22)));
}

// Live-resize an existing Electric Piston's stroke AND cylinder body length while keeping bolts, wires & alignment!
export function resizePistonStroke(world, base, newStroke) {
  if (!base?.sb || base.sb.kind !== 'piston') return;
  const stroke = Math.max(30, Math.min(240, Math.round(Number(newStroke) || 100)));
  const newW = computePistonBaseLength(stroke);
  const oldW = Math.max(16, base.sb.w || 60);
  const h = base.sb.h || 28;
  const pos = { x: base.position.x, y: base.position.y };
  const ang = base.angle;
  const wasStatic = base.isStatic;

  base.sb.pistonStroke = stroke;
  if ((base.sb.pistonExt || 0) > stroke) base.sb.pistonExt = stroke;

  if (Math.abs(newW - oldW) >= 1) {
    if (wasStatic) setBodyStaticSafe(base, false);
    const localRect = [
      { x: -newW * 0.5, y: -h * 0.5 },
      { x: newW * 0.5, y: -h * 0.5 },
      { x: newW * 0.5, y: h * 0.5 },
      { x: -newW * 0.5, y: h * 0.5 },
    ];
    Body.setAngle(base, 0);
    Body.setVertices(base, Vertices.create(localRect));
    Body.setPosition(base, pos);
    Body.setAngle(base, ang);
    base.sb.w = newW;
    initThermalField(base);
    if (wasStatic) {
      setBodyStaticSafe(base, true);
    } else if (base.sb.lockAngle) {
      Body.setInertia(base, Infinity);
    }
  }

  // Reposition piston head smoothly to match the updated cylinder length immediately (even when paused!)
  if (world) {
    const constraints = Composite.allConstraints(world);
    for (let i = 0; i < constraints.length; i++) {
      const c = constraints[i];
      if (c._sbRemoved || c.sb?.kind !== 'pistonRod' || c.bodyA !== base) continue;
      const head = c.bodyB;
      if (!head?.sb || head.sb._removed) continue;
      const restDist = newW * 0.5 + (head.sb.w || 16) * 0.5 + 4;
      const desired = restDist + (base.sb.pistonExt || 0);
      c.length = desired;
      Body.setPosition(head, {
        x: pos.x + Math.cos(ang) * desired,
        y: pos.y + Math.sin(ang) * desired,
      });
      Body.setAngle(head, ang);
      break;
    }
  }
}

// Electric Linear Piston: Cylinder base (length synced with stroke!) + guided sliding ram plate linked by pistonRod!
export function createPiston(world, x, y, angle = 0, opts = {}) {
  const stroke = Math.max(30, Math.min(240, opts.pistonStroke ?? 100));
  const w = opts.w ?? computePistonBaseLength(stroke);
  const h = opts.h ?? 28;
  const speed = Math.max(60, Math.min(500, opts.pistonSpeed ?? 210));
  const hostBody =
    opts.hostBody && !opts.hostBody.sb?._removed && !opts.hostBody.sb?.isBoundary ? opts.hostBody : null;
  const isStatic = hostBody ? false : (opts.isStatic ?? true);

  const base = Bodies.rectangle(x, y, w, h, {
    angle,
    density: 0.0038,
    friction: 0.45,
    restitution: 0.1,
    isStatic,
  });
  tagBody(base, {
    kind: 'piston',
    label: '電動ピストン',
    material: 'metal',
    w,
    h,
    pistonStroke: stroke,
    pistonSpeed: speed,
    pistonExt: opts.pistonExt ?? 0,
    isFiring: false,
    conductive: true,
    color: '#1e293b',
    accent: '#f59e0b',
  });

  if (opts.skipHead) {
    if (world) Composite.add(world, base);
    return { base, head: null, rod: null };
  }

  const headW = 16;
  const headH = 34;
  const ext = opts.pistonExt ?? 0;
  const restDist = w * 0.5 + headW * 0.5 + 4;
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);
  const hx = x + dirX * (restDist + ext);
  const hy = y + dirY * (restDist + ext);

  const head = Bodies.rectangle(hx, hy, headW, headH, {
    angle,
    density: 0.003,
    friction: 0.5,
    frictionAir: 0.02,
    restitution: 0.08,
    isStatic: false,
  });
  tagBody(head, {
    kind: 'pistonHead',
    label: 'ピストンヘッド',
    material: 'metal',
    w: headW,
    h: headH,
    pistonBaseId: base.sb.id,
    conductive: true,
    color: '#475569',
    accent: '#fbbf24',
  });

  const gid = genGroupId();
  base.sb.groupId = gid;
  base.sb.groupName = '電動ピストン';
  head.sb.groupId = gid;
  head.sb.groupName = '電動ピストン';

  ignoreCollisionPair(base, head);
  if (hostBody) ignoreCollisionPair(hostBody, head);

  // Soft guide marker constraint (actual precision sliding & pushing is solved cleanly in ElectricSystem!)
  const rod = Constraint.create({
    bodyA: base,
    pointA: { x: 0, y: 0 },
    bodyB: head,
    pointB: { x: 0, y: 0 },
    stiffness: 0.0001,
    damping: 0,
    length: restDist + ext,
  });
  rod.sb = {
    kind: 'pistonRod',
    breakable: false,
  };

  if (world) {
    Composite.add(world, [base, head, rod]);
    if (hostBody) {
      mountBodyWithBolt(world, hostBody, base, x, y);
    }
  }
  return { base, head, rod };
}

export const METER_MODES = Object.freeze({
  voltage: { label: '電圧 (V)', short: 'VOLT', unit: 'V', accent: '#38bdf8' },
  altitude: { label: '高度 (px)', short: 'ALT', unit: 'px', accent: '#22c55e' },
  angle: { label: '角度 (°)', short: 'ANG', unit: '°', accent: '#a855f7' },
  speed: { label: '速度 (px/s)', short: 'SPD', unit: 'px/s', accent: '#f59e0b' },
  rpm: { label: '回転 (r/s)', short: 'ROT', unit: 'r/s', accent: '#ec4899' },
  temp: { label: '温度 (°C)', short: 'TEMP', unit: '°C', accent: '#f97316' },
});

// Digital Telemetry Display Meter (Voltage / Altitude / Angle / Speed / Rotation / Temperature!)
export function createMeter(x, y, angle = 0, opts = {}) {
  const mode = METER_MODES[opts.meterMode] ? opts.meterMode : 'voltage';
  const meta = METER_MODES[mode];
  const w = opts.w ?? 78;
  const h = opts.h ?? 40;
  const body = Bodies.rectangle(x, y, w, h, {
    angle,
    density: 0.0018,
    friction: 0.4,
    restitution: 0.12,
    isStatic: false,
  });
  tagBody(body, {
    kind: 'meter',
    label: `計器 (${meta.label})`,
    material: 'metal',
    w,
    h,
    meterMode: mode,
    conductive: true,
    destructible: false,
    color: '#0f172a',
    accent: meta.accent,
  });
  if (opts.isStatic ?? true) setBodyStaticSafe(body, true);
  return body;
}

export function createLamp(x, y, angle = 0, opts = {}) {
  const lampMode = opts.lampMode === 'heater' ? 'heater' : 'led';
  const w = opts.w ?? (lampMode === 'heater' ? 56 : 38);
  const h = opts.h ?? (lampMode === 'heater' ? 24 : 38);
  const body = Bodies.rectangle(x, y, w, h, {
    angle,
    density: 0.002,
    friction: 0.4,
    restitution: 0.12,
    isStatic: opts.isStatic ?? true,
  });
  return tagBody(body, {
    kind: 'lamp',
    label: lampMode === 'heater' ? '電熱コイル' : 'LED ランプ',
    material: 'metal',
    w,
    h,
    lampMode, // 'led' | 'heater'
    lampColor: opts.lampColor || '#38bdf8',
    litLevel: 0,
    conductive: true,
    color: '#1e293b',
    accent: opts.lampColor || '#38bdf8',
  });
}

// Helper to build fan body parts:
// - fanOpenBack === false: single solid rectangular housing (front-only airflow)
// - fanOpenBack === true:  2-rail hollow compound duct (ONLY top & bottom 8px shroud walls collide; open hollow center!)
function _buildFanParts(cx, cy, w, ductW, openBack) {
  const partOpts = { density: 0.0024, friction: 0.45, restitution: 0.12 };
  if (!openBack) {
    return [Bodies.rectangle(cx, cy, w, ductW, partOpts)];
  }
  const railH = 8;
  const offY = Math.max(8, ductW * 0.5 - railH * 0.5);
  const topRail = Bodies.rectangle(cx, cy - offY, w, railH, partOpts);
  const botRail = Bodies.rectangle(cx, cy + offY, w, railH, partOpts);
  return [topRail, botRail];
}

// Electric / Standalone Fan (Blows or Sucks air, optional 2-rail hollow open-back duct with rear intake, bolt-mountable!)
export function createFan(x, y, angle = 0, opts = {}) {
  const fanMode = opts.fanMode === 'suck' ? 'suck' : 'blow';
  const w = opts.w ?? 34;
  const ductW = Math.max(48, Math.min(180, Math.round(opts.fanWidth ?? opts.h ?? 88)));
  const fanOpenBack = Boolean(opts.fanOpenBack);
  const rawParts = _buildFanParts(0, 0, w, ductW, fanOpenBack);
  const body = fanOpenBack
    ? Body.create({
        parts: rawParts,
        density: 0.0024,
        friction: 0.45,
        restitution: 0.12,
        isStatic: false,
      })
    : rawParts[0];

  Body.setPosition(body, { x, y });
  if (angle) Body.setAngle(body, angle);
  if (opts.isStatic ?? true) {
    setBodyStaticSafe(body, true);
  }

  return tagBody(body, {
    kind: 'fan',
    label: fanMode === 'suck' ? '吸引ファン' : '送風機 (ファン)',
    material: 'metal',
    w,
    h: ductW,
    fanMode, // 'blow' | 'suck'
    fanPower: Math.max(150, Math.min(4000, opts.fanPower ?? 900)),
    fanRange: Math.max(120, Math.min(680, opts.fanRange ?? 380)),
    fanWidth: ductW,
    fanOpenBack,
    fanActive: opts.fanActive !== false,
    electricControlled: Boolean(opts.electricControlled),
    keyActivate: opts.keyActivate || '',
    isFiring: opts.fanActive !== false && !opts.keyActivate && !opts.electricControlled,
    bladePhase: 0,
    conductive: true,
    color: '#1e293b',
    accent: fanMode === 'suck' ? '#a855f7' : '#38bdf8',
  });
}

// Rebuild a fan's physical geometry cleanly when resizing duct width OR toggling 2-rail hollow open-back duct!
export function rebuildFanGeometry(body, newWidth = null, newOpenBack = null) {
  if (!body?.sb || body.sb.kind !== 'fan' || body.sb._removed) return;
  const sb = body.sb;
  const w = sb.w || 34;
  const targetH = Math.max(48, Math.min(180, Math.round(newWidth ?? sb.h ?? sb.fanWidth ?? 88)));
  const openBack = newOpenBack !== null ? Boolean(newOpenBack) : Boolean(sb.fanOpenBack);

  const savedAngle = body.angle;
  const savedStatic = body.isStatic;
  const savedPos = { x: body.position.x, y: body.position.y };
  const savedVel = { x: body.velocity.x, y: body.velocity.y };
  const savedOmega = body.angularVelocity;
  const savedCF = {
    group: body.collisionFilter.group,
    category: body.collisionFilter.category,
    mask: body.collisionFilter.mask,
    sbBodyId: body.collisionFilter.sbBodyId,
    sbIgnore: body.collisionFilter.sbIgnore,
    sbLayerMask: body.collisionFilter.sbLayerMask,
  };

  if (savedStatic) setBodyStaticSafe(body, false);
  // Build & attach parts strictly at origin (0, 0, angle=0) so Matter.Body.setParts never double-offsets body.bounds!
  Body.setPosition(body, { x: 0, y: 0 });
  Body.setAngle(body, 0);

  const rawParts = _buildFanParts(0, 0, w, targetH, openBack);
  Body.setParts(body, rawParts);
  body.isSensor = false;
  Body.setPosition(body, savedPos);
  Body.setAngle(body, savedAngle);

  // Re-sync collision filter & sbParent on root + every child part
  Object.assign(body.collisionFilter, savedCF);
  if (body.parts && body.parts.length > 1) {
    for (let i = 1; i < body.parts.length; i++) {
      const p = body.parts[i];
      p.sbParent = body;
      p.collisionFilter.group = savedCF.group;
      p.collisionFilter.category = savedCF.category;
      p.collisionFilter.mask = savedCF.mask;
      p.collisionFilter.sbBodyId = savedCF.sbBodyId;
      p.collisionFilter.sbIgnore = savedCF.sbIgnore;
      p.collisionFilter.sbLayerMask = savedCF.sbLayerMask;
    }
  }

  // Clear stale _original snapshot from before rebuild so setBodyStaticSafe uses the fresh geometry
  body._original = null;
  if (savedStatic) {
    setBodyStaticSafe(body, true);
  } else {
    Body.setVelocity(body, savedVel);
    Body.setAngularVelocity(body, savedOmega);
  }

  sb.h = targetH;
  sb.fanWidth = targetH;
  sb.fanOpenBack = openBack;
}

export function resizeFanWidth(body, newWidth) {
  rebuildFanGeometry(body, newWidth, null);
}

export function createBlackHole(x, y, radius = 26, mode = 'attract', strength = 850, opts = {}) {
  const mag = Math.max(50, Math.abs(strength));
  const isRepel = mode === 'repel';
  const body = Bodies.circle(x, y, radius, {
    isStatic: true,
    isSensor: true,
  }, 24);
  return tagBody(body, {
    kind: 'blackhole',
    label: isRepel ? '反発特異点' : '重力特異点',
    material: 'metal',
    radius,
    pullRadius: 340,
    gravityMode: isRepel ? 'repel' : 'attract',
    pullStrength: mag,
    pullAccel: isRepel ? -mag : mag,
    keyActivate: opts.keyActivate || '',
    isFiring: !opts.keyActivate,
    spinPhase: 0,
    color: '#09090b',
    accent: isRepel ? '#38bdf8' : '#a855f7',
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

  const head = tagBody(Bodies.circle(x, y - 42 * s, 13 * s, common, 18), {
    kind: 'ragdollPart',
    label: 'ラグドール(頭)',
    partName: 'head',
    material: 'rubber',
    radius: 13 * s,
    color: '#fbbf24',
    accent: '#1e293b',
  });

  const torso = tagBody(Bodies.rectangle(x, y - 8 * s, 22 * s, 42 * s, { ...common, chamfer: { radius: 6 * s } }), {
    kind: 'ragdollPart',
    label: 'ラグドール(胴)',
    partName: 'torso',
    material: 'rubber',
    w: 22 * s,
    h: 42 * s,
    color: '#38bdf8',
    accent: '#0284c7',
  });

  const leftArm = tagBody(Bodies.rectangle(x - 18 * s, y - 10 * s, 10 * s, 32 * s, { ...common, chamfer: { radius: 4 * s } }), {
    kind: 'ragdollPart',
    label: 'ラグドール(腕)',
    partName: 'limb',
    material: 'rubber',
    w: 10 * s,
    h: 32 * s,
    color: '#f472b6',
    accent: '#db2777',
  });

  const rightArm = tagBody(Bodies.rectangle(x + 18 * s, y - 10 * s, 10 * s, 32 * s, { ...common, chamfer: { radius: 4 * s } }), {
    kind: 'ragdollPart',
    label: 'ラグドール(腕)',
    partName: 'limb',
    material: 'rubber',
    w: 10 * s,
    h: 32 * s,
    color: '#f472b6',
    accent: '#db2777',
  });

  const leftLeg = tagBody(Bodies.rectangle(x - 7 * s, y + 32 * s, 11 * s, 38 * s, { ...common, chamfer: { radius: 4 * s } }), {
    kind: 'ragdollPart',
    label: 'ラグドール(脚)',
    partName: 'limb',
    material: 'rubber',
    w: 11 * s,
    h: 38 * s,
    color: '#818cf8',
    accent: '#4f46e5',
  });

  const rightLeg = tagBody(Bodies.rectangle(x + 7 * s, y + 32 * s, 11 * s, 38 * s, { ...common, chamfer: { radius: 4 * s } }), {
    kind: 'ragdollPart',
    label: 'ラグドール(脚)',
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
  const gid = genGroupId();
  for (const b of bodies) {
    b.sb.groupId = gid;
    b.sb.groupName = 'ラグドール';
  }
  Composite.add(world, [...bodies, ...constraints]);
  return { bodies, constraints };
}

export function createCar(world, x, y, direction = 1, motorSpeed = 14, opts = {}) {
  const scale = Math.max(0.7, Math.min(2.5, Number(opts.scale) || 1.5));
  const nonDriving = opts.driveMode === 'none';
  const cw = Math.round(96 * scale);
  const ch = Math.round(26 * scale);
  const wheelR = Math.round(18 * scale);
  const axleX = Math.round(32 * scale);
  const chassisOffY = Math.round(10 * scale);
  const wheelOffY = Math.round(10 * scale);
  const suspY = Math.round(12 * scale);
  const chamferR = Math.max(5, Math.round(8 * scale));

  const group = Body.nextGroup(true);
  const chassis = tagBody(Bodies.rectangle(x, y - chassisOffY, cw, ch, {
    collisionFilter: { group },
    density: 0.0022,
    friction: 0.4,
    restitution: 0.15,
    chamfer: { radius: chamferR },
  }), {
    kind: 'carBody',
    label: nonDriving ? '車両シャーシ (非走行)' : '車両シャーシ',
    material: 'metal',
    w: cw,
    h: ch,
    color: nonDriving ? '#64748b' : '#f97316',
    accent: nonDriving ? '#e2e8f0' : '#ffedd5',
  });

  const wheelOpts = {
    collisionFilter: { group },
    density: 0.003,
    friction: 0.95,
    restitution: 0.25,
  };
  const keyForward = nonDriving ? '' : opts.keyForward || '';
  const keyReverse = nonDriving ? '' : opts.keyReverse || '';
  const keyBrake = nonDriving ? '' : opts.keyBrake || '';
  const driveSpeed = nonDriving
    ? 0
    : keyForward || keyReverse
    ? Math.abs(motorSpeed)
    : motorSpeed * direction;

  const wheelL = tagBody(Bodies.circle(x - axleX, y + wheelOffY, wheelR, wheelOpts, circleSides(wheelR)), {
    kind: 'wheel',
    label: nonDriving ? 'フリー車輪' : '駆動輪',
    material: 'rubber',
    radius: wheelR,
    motorRadPerSec: driveSpeed,
    keyForward,
    keyReverse,
    keyBrake,
    color: '#1e293b',
    accent: '#94a3b8',
  });
  const wheelRBody = tagBody(Bodies.circle(x + axleX, y + wheelOffY, wheelR, wheelOpts, circleSides(wheelR)), {
    kind: 'wheel',
    label: nonDriving ? 'フリー車輪' : '駆動輪',
    material: 'rubber',
    radius: wheelR,
    motorRadPerSec: driveSpeed,
    keyForward,
    keyReverse,
    keyBrake,
    color: '#1e293b',
    accent: '#94a3b8',
  });

  const axelL = Constraint.create({
    bodyA: chassis,
    pointA: { x: -axleX, y: suspY },
    bodyB: wheelL,
    pointB: { x: 0, y: 0 },
    stiffness: 0.35,
    damping: 0.15,
    length: 0,
  });
  axelL.sb = { kind: 'suspension' };

  const axelR = Constraint.create({
    bodyA: chassis,
    pointA: { x: axleX, y: suspY },
    bodyB: wheelRBody,
    pointB: { x: 0, y: 0 },
    stiffness: 0.35,
    damping: 0.15,
    length: 0,
  });
  axelR.sb = { kind: 'suspension' };

  const carBodies = [chassis, wheelL, wheelRBody];
  const gid = genGroupId();
  const gName = nonDriving ? '車両 (非走行)' : '駆動車両';
  for (const b of carBodies) {
    b.sb.groupId = gid;
    b.sb.groupName = gName;
  }
  Composite.add(world, [...carBodies, axelL, axelR]);
  return { bodies: carBodies, constraints: [axelL, axelR] };
}

// Matter.js expects pointA/pointB to be world-axis offsets from body.position (worldPt - body.position)
export function toBodyWorldOffset(body, worldPt) {
  if (!body) return { x: worldPt.x, y: worldPt.y };
  return {
    x: worldPt.x - body.position.x,
    y: worldPt.y - body.position.y,
  };
}

export function createSpringConstraint(world, bodyA, worldPtA, bodyB, worldPtB, stiffnessOrOpts = 0.045) {
  const opts =
    typeof stiffnessOrOpts === 'object' && stiffnessOrOpts !== null
      ? stiffnessOrOpts
      : { stiffness: stiffnessOrOpts };
  const dist = Math.hypot(worldPtB.x - worldPtA.x, worldPtB.y - worldPtA.y);
  const c = Constraint.create({
    bodyA: bodyA || undefined,
    pointA: toBodyWorldOffset(bodyA, worldPtA),
    bodyB: bodyB || undefined,
    pointB: toBodyWorldOffset(bodyB, worldPtB),
    stiffness: opts.stiffness ?? 0.045,
    damping: opts.damping ?? 0.035,
    length: opts.length ?? Math.max(8, dist),
  });
  c.sb = {
    kind: 'spring',
    breakable: Boolean(opts.breakable),
    breakStretch: opts.breakStretch ?? 180,
    graceSteps: 20,
  };
  Composite.add(world, c);
  return c;
}

export function createRopeConstraint(world, bodyA, worldPtA, bodyB, worldPtB, opts = {}) {
  const dist = Math.hypot(worldPtB.x - worldPtA.x, worldPtB.y - worldPtA.y);
  const c = Constraint.create({
    bodyA: bodyA || undefined,
    pointA: toBodyWorldOffset(bodyA, worldPtA),
    bodyB: bodyB || undefined,
    pointB: toBodyWorldOffset(bodyB, worldPtB),
    stiffness: 0.92,
    damping: 0.02,
    length: Math.max(8, dist),
  });
  c.sb = {
    kind: 'rope',
    breakable: Boolean(opts.breakable),
    breakStretch: opts.breakStretch ?? 22,
    graceSteps: 20,
  };
  Composite.add(world, c);
  return c;
}

// Multi-segment physical rope that drapes under gravity, wraps around objects, and snaps under heavy tension!
// Uses constant short-link pitch (14px) even on very long spans (up to 260 links ~ 3640px)!
export function createChainRope(world, bodyA, worldPtA, bodyB, worldPtB, opts = {}) {
  const dx = worldPtB.x - worldPtA.x;
  const dy = worldPtB.y - worldPtA.y;
  const dist = Math.hypot(dx, dy);
  const linkCount = Math.max(3, Math.min(260, Math.round(dist / 14)));
  const segLen = dist / linkCount;
  const angle = Math.atan2(dy, dx);
  const breakable = opts.breakable !== false;
  const strength = opts.strength || 'normal';
  const breakStretch = strength === 'weak' ? 12 : strength === 'strong' ? 75 : 28;

  const links = [];
  const constraints = [];

  for (let i = 0; i < linkCount; i++) {
    const t = (i + 0.5) / linkCount;
    const x = worldPtA.x + dx * t;
    const y = worldPtA.y + dy * t;
    const seg = Bodies.rectangle(x, y, segLen + 4, 6.5, {
      angle,
      chamfer: { radius: 3 },
      density: 0.0014,
      friction: 0.55,
      frictionAir: 0.008,
      restitution: 0.05,
    });
    tagBody(seg, {
      kind: 'ropeLink',
      label: 'ロープ節',
      material: 'wood',
      w: segLen + 4,
      h: 6.5,
      destructible: true,
      maxHp: strength === 'weak' ? 18 : strength === 'strong' ? 240 : 48,
      color: '#d4a359',
      accent: '#92612b',
    });
    links.push(seg);
  }

  // Prevent neighboring rope links & endpoint anchor bodies from fighting each other
  for (let i = 0; i < linkCount; i++) {
    if (i + 1 < linkCount) ignoreCollisionPair(links[i], links[i + 1]);
    if (i + 2 < linkCount) ignoreCollisionPair(links[i], links[i + 2]);
  }
  if (bodyA) {
    ignoreCollisionPair(bodyA, links[0]);
    if (links[1]) ignoreCollisionPair(bodyA, links[1]);
  }
  if (bodyB) {
    ignoreCollisionPair(bodyB, links[linkCount - 1]);
    if (links[linkCount - 2]) ignoreCollisionPair(bodyB, links[linkCount - 2]);
  }

  const makeJoint = (bA, ptA, bB, ptB) => {
    const c = Constraint.create({
      bodyA: bA || undefined,
      pointA: toBodyWorldOffset(bA, ptA),
      bodyB: bB || undefined,
      pointB: toBodyWorldOffset(bB, ptB),
      stiffness: 0.94,
      damping: 0.08,
      length: 0,
    });
    c.sb = {
      kind: 'chainLink',
      breakable,
      breakStretch,
      graceSteps: 22,
    };
    return c;
  };

  // Start anchor
  if (bodyA || opts.pinStart !== false) {
    constraints.push(makeJoint(bodyA || null, worldPtA, links[0], worldPtA));
  }
  // Internal chain joints
  for (let i = 0; i < linkCount - 1; i++) {
    const t = (i + 1) / linkCount;
    const jPt = { x: worldPtA.x + dx * t, y: worldPtA.y + dy * t };
    constraints.push(makeJoint(links[i], jPt, links[i + 1], jPt));
  }
  // End anchor
  if (bodyB || opts.pinEnd !== false) {
    constraints.push(makeJoint(links[linkCount - 1], worldPtB, bodyB || null, worldPtB));
  }

  const gid = genGroupId();
  for (const seg of links) {
    seg.sb.groupId = gid;
    seg.sb.groupName = '物理ロープ';
  }
  Composite.add(world, [...links, ...constraints]);
  return { links, constraints };
}

// Compute evenly spaced closed-loop outer-tangent polyline around two circles (gears / pulleys)
export function computeBeltLoopPoints(c1, r1, c2, r2, targetPitch = 14) {
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const dist = Math.hypot(dx, dy);
  if (dist < Math.abs(r1 - r2) + 8) return null;

  const baseAng = Math.atan2(dy, dx);
  const cosAlpha = Math.max(-0.98, Math.min(0.98, (r1 - r2) / dist));
  const alpha = Math.acos(cosAlpha);

  const a1Start = baseAng + alpha;
  const a1End = baseAng + Math.PI * 2 - alpha;
  const a2Start = baseAng - alpha;
  const a2End = baseAng + alpha;

  const segs = [];
  const sampleArc = (cx, cy, r, startA, endA) => {
    let span = endA - startA;
    while (span < 0) span += Math.PI * 2;
    const steps = Math.max(6, Math.ceil((span * r) / 7));
    for (let i = 0; i < steps; i++) {
      const a = startA + (span * i) / steps;
      segs.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  };
  sampleArc(c1.x, c1.y, r1, a1Start, a1End);
  sampleArc(c2.x, c2.y, r2, a2Start, a2End);

  let perim = 0;
  for (let i = 0; i < segs.length; i++) {
    const a = segs[i];
    const b = segs[(i + 1) % segs.length];
    perim += Math.hypot(b.x - a.x, b.y - a.y);
  }
  // Keep even link count & constant fine 14px pitch even on very long cross-scene belt drives (up to 320 links ~ 4480px)!
  let linkCount = Math.max(12, Math.min(320, Math.round(perim / targetPitch)));
  if (linkCount % 2 === 1) linkCount++;
  const linkLen = perim / linkCount;

  const pts = [];
  let acc = 0;
  let idx = 0;
  for (let k = 0; k < linkCount; k++) {
    const target = k * linkLen;
    while (idx < segs.length) {
      const a = segs[idx];
      const b = segs[(idx + 1) % segs.length];
      const sl = Math.hypot(b.x - a.x, b.y - a.y);
      if (acc + sl >= target || idx === segs.length - 1) {
        const t = sl > 1e-6 ? Math.min(1, Math.max(0, (target - acc) / sl)) : 0;
        pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        break;
      }
      acc += sl;
      idx++;
    }
  }
  return { pts, linkCount, linkLen, perim };
}

// Closed-loop physical belt:
// - toothed: true  -> timing belt with inner meshing lugs at 28px pitch (matches GEAR_TOOTH_PITCH)
// - toothed: false -> smooth flat belt / closed rope loop for friction pulley drives
export function createTimingBelt(world, c1, r1, c2, r2, opts = {}) {
  const loop = computeBeltLoopPoints(c1, r1, c2, r2, 14);
  if (!loop) return null;

  const { pts, linkCount, linkLen } = loop;
  const toothed = opts.toothed !== false;
  const breakable = opts.breakable !== false;
  const strength = opts.strength || 'normal';
  const breakStretch = strength === 'weak' ? 14 : strength === 'strong' ? 80 : 32;

  const links = [];
  const constraints = [];

  for (let i = 0; i < linkCount; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % linkCount];
    const mx = (p1.x + p2.x) * 0.5;
    const my = (p1.y + p2.y) * 0.5;
    const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    const band = Bodies.rectangle(mx, my, linkLen + 3, toothed ? 7 : 6.5, {
      angle: ang,
      chamfer: { radius: 2 },
    });

    let link;
    const hasLug = toothed && i % 2 === 0;
    if (hasLug) {
      // Loop winds CW in screen space (Y-down), so right-hand normal (-sin, cos) always points INWARD
      const inx = -Math.sin(ang);
      const iny = Math.cos(ang);
      const lug = Bodies.rectangle(mx + inx * 5.5, my + iny * 5.5, 9, 8, { angle: ang });
      link = Body.create({
        parts: [band, lug],
        density: 0.0022,
        friction: 0.9,
        frictionAir: 0.005,
        restitution: 0.05,
      });
    } else {
      link = Body.create({
        parts: [band],
        density: toothed ? 0.0022 : 0.0018,
        friction: toothed ? 0.9 : 0.98,
        frictionAir: 0.005,
        restitution: 0.05,
      });
    }

    tagBody(link, {
      kind: 'beltLink',
      label: toothed ? '歯付きベルト節' : 'フラットベルト節',
      material: 'rubber',
      toothed,
      hasLug,
      linkLen: linkLen + 3,
      initAng: ang,
      destructible: true,
      maxHp: strength === 'weak' ? 20 : strength === 'strong' ? 260 : 58,
      color: toothed ? '#1e293b' : '#334155',
      accent: hasLug ? '#fbbf24' : toothed ? '#64748b' : '#38bdf8',
    });
    links.push(link);
  }

  for (let i = 0; i < linkCount; i++) {
    const a = links[i];
    const b = links[(i + 1) % linkCount];
    ignoreCollisionPair(a, b);
    ignoreCollisionPair(a, links[(i + 2) % linkCount]);

    const jPt = pts[(i + 1) % linkCount];
    const c = Constraint.create({
      bodyA: a,
      pointA: toBodyWorldOffset(a, jPt),
      bodyB: b,
      pointB: toBodyWorldOffset(b, jPt),
      stiffness: 0.95,
      damping: 0.08,
      length: 0,
    });
    c.sb = {
      kind: 'beltLink',
      breakable,
      breakStretch,
      graceSteps: 28,
    };
    constraints.push(c);
  }

  const gid = genGroupId();
  const gName = toothed ? '歯付きベルト' : 'フラットベルト';
  for (const link of links) {
    link.sb.groupId = gid;
    link.sb.groupName = gName;
  }
  Composite.add(world, [...links, ...constraints]);
  return { links, constraints };
}

export function createPinConstraint(world, bodyA, worldPtA, bodyB = null, worldPtB = null, opts = {}) {
  const ptB = worldPtB || worldPtA;
  const c = Constraint.create({
    bodyA: bodyA || undefined,
    pointA: toBodyWorldOffset(bodyA, worldPtA),
    bodyB: bodyB || undefined,
    pointB: toBodyWorldOffset(bodyB, ptB),
    stiffness: 1,
    length: 0,
  });
  c.sb = {
    kind: 'pin',
    breakable: Boolean(opts.breakable),
    breakStretch: opts.breakStretch ?? 1.6,
    graceSteps: 24,
  };
  if (bodyA && bodyB) {
    ignoreCollisionPair(bodyA, bodyB);
  }
  Composite.add(world, c);
  return c;
}

// Rigid Weld Bolt (non-rotating counterpart to Axle Pin):
// Uses paired +-20px dual anchors to lock translation AND relative rotation cleanly.
export function createBoltConstraint(world, bodyA, worldPtA, bodyB = null, worldPtB = null, opts = {}) {
  const center = worldPtA;
  const offset = 20;
  const p1 = { x: center.x - offset, y: center.y };
  const p2 = { x: center.x + offset, y: center.y };

  const c1 = Constraint.create({
    bodyA: bodyA || undefined,
    pointA: toBodyWorldOffset(bodyA, p1),
    bodyB: bodyB || undefined,
    pointB: toBodyWorldOffset(bodyB, p1),
    stiffness: 1,
    damping: 0.15,
    length: 0,
  });
  const c2 = Constraint.create({
    bodyA: bodyA || undefined,
    pointA: toBodyWorldOffset(bodyA, p2),
    bodyB: bodyB || undefined,
    pointB: toBodyWorldOffset(bodyB, p2),
    stiffness: 1,
    damping: 0.15,
    length: 0,
  });

  const breakable = Boolean(opts.breakable);
  const breakStretch = opts.breakStretch ?? 1.6;
  c1.sb = {
    kind: 'bolt',
    companion: c2,
    breakable,
    breakStretch,
    graceSteps: 26,
  };
  c2.sb = {
    kind: 'boltAux',
    companion: c1,
    breakable,
    breakStretch,
    graceSteps: 26,
  };

  if (bodyA && bodyB) {
    ignoreCollisionPair(bodyA, bodyB);
  }
  Composite.add(world, [c1, c2]);
  return c1;
}

export function createWall(x, y, w, h, angle = 0) {
  const body = Bodies.rectangle(x, y, Math.max(12, w), Math.max(12, h), {
    isStatic: true,
    angle,
    friction: 0.7,
    restitution: 0.15,
  });
  return tagBody(body, {
    kind: 'wall',
    label: '固定壁',
    material: 'stone',
    w: Math.max(12, w),
    h: Math.max(12, h),
    isBoundary: false,
    color: '#1e293b',
    accent: '#334155',
  });
}

// ============================================================================
// Freehand / CAD Arbitrary Concave Polygon Engine (Self-contained Zero-Dep!)
// - Ramer-Douglas-Peucker simplification + self-crossing repair
// - Ear-Clipping Triangulation + Hertel-Mehlhorn Greedy Convex Merge
// - Produces exact multi-part Matter.js compound bodies with smooth localOutline
// ============================================================================

function polySignedArea(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return a * 0.5;
}

function polyCross(o, a, b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function pointInTriangleCW(p, a, b, c) {
  // In screen Y-down space, CW triangle has cross >= 0 for all three edges
  const c1 = polyCross(a, b, p);
  const c2 = polyCross(b, c, p);
  const c3 = polyCross(c, a, p);
  return c1 >= -1e-4 && c2 >= -1e-4 && c3 >= -1e-4;
}

function segmentsProperlyIntersect(a, b, c, d) {
  const d1 = polyCross(c, d, a);
  const d2 = polyCross(c, d, b);
  const d3 = polyCross(a, b, c);
  const d4 = polyCross(a, b, d);
  return ((d1 > 1e-4 && d2 < -1e-4) || (d1 < -1e-4 && d2 > 1e-4)) &&
    ((d3 > 1e-4 && d4 < -1e-4) || (d3 < -1e-4 && d4 > 1e-4));
}

function hasSelfIntersection(pts) {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j];
      const d = pts[(j + 1) % n];
      if (segmentsProperlyIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

function rdpOpen(pts, eps) {
  if (pts.length <= 2) return pts.slice();
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  let maxDist = -1;
  let idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    let d;
    if (lenSq < 1e-6) {
      d = Math.hypot(pts[i].x - a.x, pts[i].y - a.y);
    } else {
      const t = Math.max(0, Math.min(1, ((pts[i].x - a.x) * dx + (pts[i].y - a.y) * dy) / lenSq));
      d = Math.hypot(pts[i].x - (a.x + dx * t), pts[i].y - (a.y + dy * t));
    }
    if (d > maxDist) {
      maxDist = d;
      idx = i;
    }
  }
  if (maxDist > eps) {
    const left = rdpOpen(pts.slice(0, idx + 1), eps);
    const right = rdpOpen(pts.slice(idx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [a, b];
}

export function simplifyFreehandPolygon(rawPts, maxVerts = 36, minSpacing = 6) {
  if (!Array.isArray(rawPts) || rawPts.length < 3) return null;

  // 1. Distance deduplication
  const dedup = [];
  for (let i = 0; i < rawPts.length; i++) {
    const p = rawPts[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (dedup.length === 0) {
      dedup.push({ x: p.x, y: p.y });
    } else {
      const prev = dedup[dedup.length - 1];
      if (Math.hypot(p.x - prev.x, p.y - prev.y) >= minSpacing) {
        dedup.push({ x: p.x, y: p.y });
      }
    }
  }
  while (dedup.length > 2 && Math.hypot(dedup[0].x - dedup[dedup.length - 1].x, dedup[0].y - dedup[dedup.length - 1].y) < minSpacing) {
    dedup.pop();
  }
  if (dedup.length < 3) return null;

  // 2. Closed-loop RDP simplification (split at farthest vertex from index 0)
  let farIdx = 1;
  let farDist = -1;
  for (let i = 1; i < dedup.length; i++) {
    const d = Math.hypot(dedup[i].x - dedup[0].x, dedup[i].y - dedup[0].y);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }

  let eps = 4.2;
  let simplified = dedup;
  for (let attempt = 0; attempt < 5; attempt++) {
    const half1 = rdpOpen(dedup.slice(0, farIdx + 1), eps);
    const half2 = rdpOpen(dedup.slice(farIdx).concat([dedup[0]]), eps);
    const merged = half1.slice(0, -1).concat(half2.slice(0, -1));
    if (merged.length >= 3) simplified = merged;
    if (simplified.length <= maxVerts) break;
    eps *= 1.45;
  }

  // 3. Remove nearly-collinear redundant vertices
  const clean = [];
  const n = simplified.length;
  for (let i = 0; i < n; i++) {
    const prev = simplified[(i - 1 + n) % n];
    const curr = simplified[i];
    const next = simplified[(i + 1) % n];
    const l1 = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const l2 = Math.hypot(next.x - curr.x, next.y - curr.y);
    if (l1 < 2 || l2 < 2) continue;
    const sinA = Math.abs(polyCross(prev, curr, next)) / (l1 * l2);
    if (sinA > 0.035 || n <= 4) {
      clean.push({ x: curr.x, y: curr.y });
    }
  }
  const out = clean.length >= 3 ? clean : simplified;
  if (out.length < 3) return null;

  // Check self-intersection BEFORE signed-area rejection (symmetric figure-8 scribbles have net signed area ≈ 0!)
  if (hasSelfIntersection(out)) {
    const hull = Vertices.hull(out.map((p) => ({ x: p.x, y: p.y })));
    if (!hull || hull.length < 3 || Math.abs(polySignedArea(hull)) < 90) return null;
    if (polySignedArea(hull) < 0) hull.reverse();
    return hull.map((p) => ({ x: p.x, y: p.y }));
  }

  // Ensure CW winding in screen Y-down coordinates (positive signed area)
  const area = polySignedArea(out);
  if (Math.abs(area) < 90) return null;
  if (area < 0) out.reverse();
  return out;
}

function isStrictlyConvexCW(pts) {
  const n = pts.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    const c = polyCross(pts[i], pts[(i + 1) % n], pts[(i + 2) % n]);
    if (c < -1e-4) return false;
  }
  return polySignedArea(pts) > 10;
}

export function decomposeConcavePolygon(rawCwPts) {
  const pts = rawCwPts.map((p) => ({ x: p.x, y: p.y }));
  if (polySignedArea(pts) < 0) pts.reverse();
  if (pts.length <= 3) return [pts];
  if (isStrictlyConvexCW(pts) && pts.length <= 8) return [pts];

  // Ear-Clipping triangulation in screen Y-down CW winding
  const indices = pts.map((_, i) => i);
  const triangles = [];
  let guard = indices.length * indices.length + 32;

  while (indices.length > 3 && guard-- > 0) {
    const m = indices.length;
    let clipped = false;
    for (let i = 0; i < m; i++) {
      const iPrev = indices[(i - 1 + m) % m];
      const iCurr = indices[i];
      const iNext = indices[(i + 1) % m];
      const a = pts[iPrev];
      const b = pts[iCurr];
      const c = pts[iNext];
      if (polyCross(a, b, c) <= 1e-4) continue; // Reflex or collinear corner

      let containsAny = false;
      for (let j = 0; j < m; j++) {
        const idx = indices[j];
        if (idx === iPrev || idx === iCurr || idx === iNext) continue;
        if (pointInTriangleCW(pts[idx], a, b, c)) {
          containsAny = true;
          break;
        }
      }
      if (!containsAny) {
        triangles.push([iPrev, iCurr, iNext]);
        indices.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }

  if (indices.length === 3) {
    triangles.push([indices[0], indices[1], indices[2]]);
  } else if (indices.length > 3) {
    // Safety fallback to convex hull if numerical degeneracy blocked ear-clipping
    const hull = Vertices.hull(pts);
    if (hull && hull.length >= 3) {
      if (polySignedArea(hull) < 0) hull.reverse();
      return [hull.map((p) => ({ x: p.x, y: p.y }))];
    }
    return null;
  }

  // Hertel-Mehlhorn greedy convex merge: dramatically reduces sub-part count while keeping strict convexity!
  const polys = triangles.slice();
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < polys.length; i++) {
      const pA = polys[i];
      for (let j = i + 1; j < polys.length; j++) {
        const pB = polys[j];
        if (pA.length + pB.length - 2 > 8) continue;
        // Find shared directed edge: pA has (u -> v) and pB has (v -> u)
        for (let ea = 0; ea < pA.length; ea++) {
          const u = pA[ea];
          const v = pA[(ea + 1) % pA.length];
          for (let eb = 0; eb < pB.length; eb++) {
            if (pB[eb] === v && pB[(eb + 1) % pB.length] === u) {
              // Build candidate merged polygon
              const candIdx = [];
              for (let k = 0; k <= ea; k++) candIdx.push(pA[k]);
              for (let k = 2; k < pB.length; k++) candIdx.push(pB[(eb + k) % pB.length]);
              for (let k = ea + 1; k < pA.length; k++) candIdx.push(pA[k]);
              const candPts = candIdx.map((id) => pts[id]);
              if (isStrictlyConvexCW(candPts)) {
                polys[i] = candIdx;
                polys.splice(j, 1);
                merged = true;
                break outer;
              }
            }
          }
        }
      }
    }
  }

  const result = [];
  for (let i = 0; i < polys.length; i++) {
    const polyPts = polys[i].map((id) => ({ x: pts[id].x, y: pts[id].y }));
    if (polySignedArea(polyPts) >= 14) {
      result.push(polyPts);
    }
  }
  return result.length > 0 ? result : null;
}

const POLY_MATERIAL_PRESETS = {
  wood: {
    label: '木ポリゴン',
    material: 'wood',
    density: 0.0014,
    friction: 0.55,
    restitution: 0.15,
    destructible: true,
    hpFactor: 0.017,
    conductive: false,
    color: '#c88a4b',
    accent: '#8a5624',
  },
  metal: {
    label: '鉄ポリゴン',
    material: 'metal',
    density: 0.0045,
    friction: 0.4,
    restitution: 0.12,
    destructible: false,
    hpFactor: Infinity,
    conductive: true,
    color: '#64748b',
    accent: '#cbd5e1',
  },
  ice: {
    label: '氷ポリゴン',
    material: 'ice',
    density: 0.0011,
    friction: 0.025,
    restitution: 0.08,
    destructible: true,
    hpFactor: 0.012,
    conductive: false,
    color: '#bae6fd',
    accent: '#e0f2fe',
    defaultTemp: -18,
  },
  glass: {
    label: 'ガラスポリゴン',
    material: 'glass',
    density: 0.0016,
    friction: 0.25,
    restitution: 0.1,
    destructible: true,
    hpFactor: 0.006,
    conductive: false,
    color: '#7dd3fc',
    accent: '#e0f2fe',
  },
  wall: {
    label: '固定壁ポリゴン',
    material: 'stone',
    density: 0.004,
    friction: 0.7,
    restitution: 0.15,
    destructible: false,
    hpFactor: Infinity,
    conductive: false,
    color: '#1e293b',
    accent: '#475569',
    forceStatic: true,
  },
};

export function createFreehandPolygon(worldPts, opts = {}) {
  const matKey = POLY_MATERIAL_PRESETS[opts.polyMaterial] ? opts.polyMaterial : 'wood';
  const preset = POLY_MATERIAL_PRESETS[matKey];

  const outline = opts.alreadySimplified
    ? worldPts && worldPts.length >= 3
      ? worldPts.map((p) => ({ x: p.x, y: p.y }))
      : null
    : simplifyFreehandPolygon(worldPts);
  if (!outline || outline.length < 3) return null;
  if (polySignedArea(outline) < 0) outline.reverse();
  const totalArea = polySignedArea(outline);
  if (totalArea < 90) return null;

  const convexParts = decomposeConcavePolygon(outline);
  if (!convexParts || convexParts.length === 0) return null;

  const density = opts.density ?? preset.density;
  const friction = opts.friction ?? preset.friction;
  const restitution = opts.restitution ?? preset.restitution;

  // Build exact convex Matter.js sub-parts centered at each piece's true centroid
  const subBodies = [];
  for (let i = 0; i < convexParts.length; i++) {
    const piece = convexParts[i];
    const verts = Vertices.create(piece.map((p) => ({ x: p.x, y: p.y })));
    const center = Vertices.centre(verts);
    const localVerts = verts.map((v) => ({ x: v.x - center.x, y: v.y - center.y }));
    const part = Body.create({
      position: { x: center.x, y: center.y },
      vertices: localVerts,
      density,
      friction,
      restitution,
      frictionAir: 0.003,
    });
    if (part && Number.isFinite(part.mass) && part.mass > 0 && Number.isFinite(part.inertia) && part.inertia > 0) {
      subBodies.push(part);
    }
  }
  if (subBodies.length === 0) return null;

  // Construct as dynamic first so Matter.js computes exact composite mass, inertia & center of mass!
  const body =
    subBodies.length === 1
      ? subBodies[0]
      : Body.create({
          parts: subBodies,
          density,
          friction,
          restitution,
          frictionAir: 0.003,
        });

  const cx = body.position.x;
  const cy = body.position.y;
  const localOutline = outline.map((p) => ({
    x: Math.round((p.x - cx) * 100) / 100,
    y: Math.round((p.y - cy) * 100) / 100,
  }));

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < localOutline.length; i++) {
    const p = localOutline[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const w = Math.max(16, maxX - minX);
  const h = Math.max(16, maxY - minY);
  const destructible = opts.destructible !== undefined ? Boolean(opts.destructible) : preset.destructible;
  const maxHp = destructible
    ? Number.isFinite(preset.hpFactor)
      ? Math.max(16, Math.min(260, Math.round(totalArea * preset.hpFactor)))
      : 80
    : Infinity;

  tagBody(body, {
    kind: 'polygon',
    polyMaterial: matKey,
    label: preset.label,
    material: preset.material,
    w,
    h,
    initW: w,
    initH: h,
    localMinX: minX,
    localMinY: minY,
    localOutline,
    destructible,
    maxHp,
    conductive: preset.conductive,
    temp: opts.temp ?? preset.defaultTemp ?? AMBIENT_TEMP,
    color: preset.color,
    accent: preset.accent,
  });

  if (preset.forceStatic || opts.isStatic) {
    setBodyStaticSafe(body, true);
  }
  return body;
}

export const GROUND_WIDTH = 200000;
export const GROUND_THICKNESS = 400;
export const DEFAULT_WORLD_BOUNDS = Object.freeze({
  floor: true,
  ceiling: false,
  leftWall: false,
  rightWall: false,
  boxWidth: 1360,
  boxHeight: 740,
});

export function normalizeWorldBounds(cfg = null) {
  const src = cfg && typeof cfg === 'object' ? cfg : {};
  return {
    floor: src.floor !== undefined ? Boolean(src.floor) : DEFAULT_WORLD_BOUNDS.floor,
    ceiling: Boolean(src.ceiling),
    leftWall: Boolean(src.leftWall),
    rightWall: Boolean(src.rightWall),
    boxWidth: Math.max(400, Math.min(4000, Math.round(Number(src.boxWidth) || DEFAULT_WORLD_BOUNDS.boxWidth))),
    boxHeight: Math.max(300, Math.min(2400, Math.round(Number(src.boxHeight) || DEFAULT_WORLD_BOUNDS.boxHeight))),
  };
}

export function computeWorldBoundsState(width, height, boundsCfg = null) {
  const cfg = normalizeWorldBounds(boundsCfg);
  const floorY = height - 28;
  const centerX = width / 2;
  const halfW = cfg.boxWidth * 0.5;
  return {
    ...cfg,
    floorY,
    ceilingY: floorY - cfg.boxHeight,
    leftX: centerX - halfW,
    rightX: centerX + halfW,
    centerX,
  };
}

export function createArenaBoundaries(world, width, height, boundsCfg = null) {
  // Configurable world boundaries: infinite open ground (default), zero-boundary space,
  // open-top tank (left/right walls), or fully enclosed lab box (floor + ceiling + walls)!
  const st = computeWorldBoundsState(width, height, boundsCfg);
  const created = [];
  const wallOpts = {
    isStatic: true,
    friction: 0.78,
    restitution: 0.15,
  };

  if (st.floor) {
    const floor = Bodies.rectangle(
      st.centerX,
      st.floorY + GROUND_THICKNESS / 2,
      GROUND_WIDTH,
      GROUND_THICKNESS,
      wallOpts
    );
    tagBody(floor, {
      kind: 'ground',
      label: '地面',
      material: 'stone',
      isBoundary: true,
      boundaryRole: 'floor',
      floorY: st.floorY,
      color: '#0f172a',
      accent: '#1e293b',
    });
    created.push(floor);
  }

  if (st.ceiling) {
    const ceiling = Bodies.rectangle(
      st.centerX,
      st.ceilingY - GROUND_THICKNESS / 2,
      GROUND_WIDTH,
      GROUND_THICKNESS,
      wallOpts
    );
    tagBody(ceiling, {
      kind: 'boundary',
      label: '天井',
      material: 'stone',
      isBoundary: true,
      boundaryRole: 'ceiling',
      ceilingY: st.ceilingY,
      floorY: st.floorY,
      color: '#0f172a',
      accent: '#1e293b',
    });
    created.push(ceiling);
  }

  const wallSpanH = 200000;
  const wallCenterY = (st.floorY + st.ceilingY) * 0.5;
  if (st.leftWall) {
    const lw = Bodies.rectangle(
      st.leftX - GROUND_THICKNESS / 2,
      wallCenterY,
      GROUND_THICKNESS,
      wallSpanH,
      wallOpts
    );
    tagBody(lw, {
      kind: 'boundary',
      label: '左の壁',
      material: 'stone',
      isBoundary: true,
      boundaryRole: 'leftWall',
      wallX: st.leftX,
      floorY: st.floorY,
      color: '#0f172a',
      accent: '#1e293b',
    });
    created.push(lw);
  }

  if (st.rightWall) {
    const rw = Bodies.rectangle(
      st.rightX + GROUND_THICKNESS / 2,
      wallCenterY,
      GROUND_THICKNESS,
      wallSpanH,
      wallOpts
    );
    tagBody(rw, {
      kind: 'boundary',
      label: '右の壁',
      material: 'stone',
      isBoundary: true,
      boundaryRole: 'rightWall',
      wallX: st.rightX,
      floorY: st.floorY,
      color: '#0f172a',
      accent: '#1e293b',
    });
    created.push(rw);
  }

  if (created.length > 0) {
    Composite.add(world, created);
  }
  return created;
}

// Duplicate a single sandbox entity cleanly with a small offset
export function duplicateBody(world, body, dx = 32, dy = -32) {
  const sb = body?.sb;
  if (!sb || sb.isBoundary) return null;
  const x = body.position.x + dx;
  const y = body.position.y + dy;
  const commonOpts = {
    angle: body.angle,
    isStatic: body.isStatic,
    friction: body.friction,
    restitution: body.restitution,
    density: Number.isFinite(body.density) ? body.density : undefined,
    destructible: sb.destructible,
  };

  let created = null;
  switch (sb.kind) {
    case 'wood':
      created = createWoodBox(x, y, sb.w, sb.h, commonOpts);
      break;
    case 'rock':
      created = createRockBlock(x, y, sb.w, sb.h, { ...commonOpts, temp: sb.temp });
      break;
    case 'ice':
      created = createIceBlock(x, y, sb.w, sb.h, { ...commonOpts, temp: sb.temp });
      break;
    case 'metal':
      created = createMetalBlock(x, y, sb.w, sb.h, commonOpts);
      break;
    case 'glass':
      created = createGlassPane(x, y, sb.w, sb.h, commonOpts);
      break;
    case 'domino':
      created = createDomino(x, y, sb.w, sb.h, { angle: body.angle, color: sb.color });
      break;
    case 'ball':
      created = createSuperBall(x, y, sb.radius, { ...commonOpts, color: sb.color });
      break;
    case 'metalBall':
      created = createHeavyBall(x, y, sb.radius, commonOpts);
      break;
    case 'tnt':
      created = createTNT(x, y, sb.w, { ...commonOpts, power: sb.blastPower, radius: sb.blastRadius });
      break;
    case 'bomb':
      created = createTimedBomb(x, y, sb.radius, sb.maxFuse || 2.6, {
        power: sb.blastPower,
        radius: sb.blastRadius,
      });
      break;
    case 'mine':
      created = createMine(x, y, {
        armDelay: sb.armDelay,
        power: sb.blastPower,
        radius: sb.blastRadius,
      });
      break;
    case 'wall':
      created = createWall(x, y, sb.w, sb.h, body.angle);
      break;
    case 'polygon': {
      const outlineWorld = (sb.localOutline || []).map((p) => {
        const cos = Math.cos(body.angle);
        const sin = Math.sin(body.angle);
        return {
          x: x + p.x * cos - p.y * sin,
          y: y + p.x * sin + p.y * cos,
        };
      });
      created = createFreehandPolygon(outlineWorld, {
        polyMaterial: sb.polyMaterial || 'wood',
        isStatic: body.isStatic,
        friction: body.friction,
        restitution: body.restitution,
        destructible: sb.destructible,
        temp: sb.temp,
        alreadySimplified: true,
      });
      if (created && sb.customColor) created.sb.customColor = sb.customColor;
      break;
    }
    case 'bouncer':
      created = createBouncer(x, y, sb.w, sb.h, body.angle);
      break;
    case 'conveyor':
      created = createConveyor(x, y, sb.w, sb.h, body.angle, sb.conveyorSpeed, {
        keyForward: sb.keyForward,
        keyReverse: sb.keyReverse,
      });
      break;
    case 'laser':
      created = createLaserEmitter(x, y, body.angle, {
        isStatic: body.isStatic,
        laserActive: sb.laserActive,
        laserRange: sb.laserRange,
        laserColor: sb.laserColor,
        laserPower: sb.laserPower,
        keyActivate: sb.keyActivate,
      });
      break;
    case 'mirror':
      created = createMirror(x, y, sb.w, sb.h, body.angle, {
        isStatic: body.isStatic,
        mirrorMode: sb.mirrorMode,
        reflectivity: sb.reflectivity,
      });
      break;
    case 'prism':
      created = createPrism(x, y, sb.prismSize || 58, body.angle, {
        isStatic: body.isStatic,
        refractiveIndex: sb.refractiveIndex,
        dispersion: sb.dispersion,
      });
      break;
    case 'photoSensor':
      created = createPhotoSensor(x, y, body.angle, {
        isStatic: body.isStatic,
        sensorTrigger: sb.sensorTrigger,
        sensorFilter: sb.sensorFilter,
        voltageOut: sb.voltageOut,
      });
      break;
    case 'thermal':
      created = createThermalEmitter(x, y, body.angle, {
        isStatic: body.isStatic,
        mode: sb.thermalMode,
        power: sb.thermalPower,
        range: sb.thermalRange,
        active: sb.active,
        keyActivate: sb.keyActivate,
      });
      break;
    case 'spawner':
      created = createSpawner(x, y, sb.spawnType, sb.interval, body.angle, {
        isStatic: body.isStatic,
        launchSpeed: sb.launchSpeed,
        waterAmount: sb.waterAmount,
        waterRadius: sb.waterRadius,
        keyActivate: sb.keyActivate,
      });
      break;
    case 'thruster':
      return createThruster(world, x, y, body.angle, {
        thrust: sb.thrust,
        scale: sb.thrusterScale ?? 1.0,
        selfHeat: Boolean(sb.selfHeat),
        alwaysOn: sb.alwaysOn,
        keyActivate: sb.keyActivate,
        isStatic: body.isStatic,
      });
    case 'void':
      created = createVoidBlock(x, y, sb.w, sb.h, body.angle, sb.filterMode);
      break;
    case 'blackhole':
      created = createBlackHole(x, y, sb.radius, sb.gravityMode, sb.pullStrength, {
        keyActivate: sb.keyActivate,
      });
      break;
    case 'gear': {
      const g = createGear(world, x, y, sb.radius, sb.teeth, sb.motorRadPerSec, {
        motorTorque: sb.motorTorque,
        separateBrakeTorque: sb.separateBrakeTorque,
        brakeTorque: sb.brakeTorque,
        keyForward: sb.keyForward,
        keyReverse: sb.keyReverse,
        keyBrake: sb.keyBrake,
        electricControlled: sb.electricControlled,
      }).body;
      if (sb.customColor) g.sb.customColor = sb.customColor;
      if (sb.zIndex) g.sb.zIndex = sb.zIndex;
      return g;
    }
    case 'battery':
      return createBattery(world, x, y, body.angle, {
        powerMode: sb.powerMode,
        voltageOut: sb.voltageOut,
        powerOn: sb.powerOn,
        charge: sb.charge,
        chargeCapacity: sb.chargeCapacity,
        genLoadResist: sb.genLoadResist,
        keyActivate: sb.keyActivate,
        isStatic: body.isStatic,
      });
    case 'switch':
      created = createSwitch(x, y, body.angle, {
        switchMode: sb.switchMode,
        keyActionMode: sb.keyActionMode,
        pushPolarity: sb.pushPolarity,
        switchOn: sb.switchOn,
        keyActivate: sb.keyActivate,
        isStatic: body.isStatic,
      });
      break;
    case 'relay':
      created = createRelay(x, y, body.angle, {
        relayMode: sb.relayMode,
        relayDelay: sb.relayDelay,
        isStatic: body.isStatic,
      });
      break;
    case 'electromagnet':
      created = createElectromagnet(x, y, body.angle, {
        magnetMode: sb.magnetMode,
        magnetPower: sb.magnetPower,
        magnetRange: sb.magnetRange,
        isStatic: body.isStatic,
      });
      break;
    case 'piston':
      return createPiston(world, x, y, body.angle, {
        pistonStroke: sb.pistonStroke,
        pistonSpeed: sb.pistonSpeed,
        isStatic: body.isStatic,
      }).base;
    case 'lamp':
      created = createLamp(x, y, body.angle, {
        lampMode: sb.lampMode,
        lampColor: sb.lampColor,
        isStatic: body.isStatic,
      });
      break;
    case 'meter':
      created = createMeter(x, y, body.angle, {
        meterMode: sb.meterMode,
        isStatic: body.isStatic,
      });
      break;
    case 'fan':
      created = createFan(x, y, body.angle, {
        fanMode: sb.fanMode,
        fanPower: sb.fanPower,
        fanRange: sb.fanRange,
        fanWidth: sb.fanWidth ?? sb.h,
        fanOpenBack: Boolean(sb.fanOpenBack),
        fanActive: sb.fanActive,
        electricControlled: sb.electricControlled,
        keyActivate: sb.keyActivate,
        isStatic: body.isStatic,
      });
      break;
    default:
      return null;
  }

  if (created) {
    if (sb.customColor) created.sb.customColor = sb.customColor;
    if (sb.zIndex) created.sb.zIndex = sb.zIndex;
    if (sb.lockX) setBodyAxisLock(created, 'x', true);
    if (sb.lockY) setBodyAxisLock(created, 'y', true);
    if (sb.lockAngle) setBodyAxisLock(created, 'angle', true);
    if (sb.motorTorque !== undefined) created.sb.motorTorque = sb.motorTorque;
    if (sb.layerMask !== undefined) setBodyLayerMask(created, sb.layerMask);
    if (sb.tGrid && created.sb.tGrid && sb.tGrid.length === created.sb.tGrid.length) {
      created.sb.tGrid.set(sb.tGrid);
      syncBodyTempStats(created);
    } else if (sb.temp !== undefined) {
      setBodyUniformTemp(created, sb.temp);
    }
    if (sb.burning) created.sb.burning = true;
    Composite.add(world, created);
  }
  return created;
}

// Reconstruct sub-part bodies (carBody, wheel, ragdollPart, ropeLink, beltLink) during Undo/Redo & JSON load
export function reconstructPartBody(snap) {
  const sb = snap.sb || {};
  const kind = snap.kind;
  const x = snap.x;
  const y = snap.y;

  if (kind === 'carBody') {
    const w = sb.w || 96;
    const h = sb.h || 26;
    const body = Bodies.rectangle(x, y, w, h, {
      density: snap.density ?? 0.0022,
      friction: snap.friction ?? 0.4,
      restitution: snap.restitution ?? 0.15,
      chamfer: { radius: 8 },
    });
    return tagBody(body, {
      explicitId: snap.id,
      kind: 'carBody',
      label: sb.label || '車両シャーシ',
      material: 'metal',
      w,
      h,
      color: sb.color || '#f97316',
      accent: sb.accent || '#ffedd5',
    });
  }

  if (kind === 'wheel') {
    const r = sb.radius || 18;
    const body = Bodies.circle(
      x,
      y,
      r,
      {
        density: snap.density ?? 0.003,
        friction: snap.friction ?? 0.95,
        restitution: snap.restitution ?? 0.25,
      },
      circleSides(r)
    );
    return tagBody(body, {
      explicitId: snap.id,
      kind: 'wheel',
      label: sb.label || '駆動輪',
      material: 'rubber',
      radius: r,
      motorRadPerSec: sb.motorRadPerSec ?? 0,
      motorTorque: sb.motorTorque ?? 1.0,
      motorBrake: Boolean(sb.motorBrake),
      keyForward: sb.keyForward || '',
      keyReverse: sb.keyReverse || '',
      keyBrake: sb.keyBrake || '',
      color: sb.color || '#1e293b',
      accent: sb.accent || '#94a3b8',
    });
  }

  if (kind === 'ragdollPart') {
    const common = {
      friction: snap.friction ?? 0.45,
      restitution: snap.restitution ?? 0.25,
      density: snap.density ?? 0.0016,
    };
    if (sb.partName === 'head') {
      const r = sb.radius || 13;
      return tagBody(Bodies.circle(x, y, r, common, 18), {
        explicitId: snap.id,
        kind: 'ragdollPart',
        label: sb.label || 'ラグドール(頭)',
        partName: 'head',
        material: 'rubber',
        radius: r,
        color: sb.color || '#fbbf24',
        accent: sb.accent || '#1e293b',
      });
    }
    const w = sb.w || 11;
    const h = sb.h || 36;
    const cham = Math.min(6, Math.min(w, h) * 0.35);
    return tagBody(Bodies.rectangle(x, y, w, h, { ...common, chamfer: { radius: cham } }), {
      explicitId: snap.id,
      kind: 'ragdollPart',
      label: sb.label || 'ラグドール',
      partName: sb.partName || 'limb',
      material: 'rubber',
      w,
      h,
      color: sb.color || '#38bdf8',
      accent: sb.accent || '#0284c7',
    });
  }

  if (kind === 'ropeLink') {
    const w = sb.w || 20;
    const h = sb.h || 6.5;
    const body = Bodies.rectangle(x, y, w, h, {
      chamfer: { radius: 3 },
      density: snap.density ?? 0.0014,
      friction: snap.friction ?? 0.55,
      frictionAir: snap.frictionAir ?? 0.008,
      restitution: snap.restitution ?? 0.05,
    });
    return tagBody(body, {
      explicitId: snap.id,
      kind: 'ropeLink',
      label: sb.label || 'ロープ節',
      material: 'wood',
      w,
      h,
      destructible: sb.destructible ?? true,
      maxHp: sb.maxHp ?? 48,
      color: sb.color || '#d4a359',
      accent: sb.accent || '#92612b',
    });
  }

  if (kind === 'beltLink') {
    const toothed = sb.toothed !== false;
    const hasLug = Boolean(sb.hasLug);
    const linkLen = sb.linkLen || 17;
    const initAng = sb.initAng ?? 0;
    const band = Bodies.rectangle(x, y, linkLen, toothed ? 7 : 6.5, {
      angle: initAng,
      chamfer: { radius: 2 },
    });
    let link;
    if (hasLug) {
      const inx = -Math.sin(initAng);
      const iny = Math.cos(initAng);
      const lug = Bodies.rectangle(x + inx * 5.5, y + iny * 5.5, 9, 8, { angle: initAng });
      link = Body.create({
        parts: [band, lug],
        density: snap.density ?? 0.0022,
        friction: snap.friction ?? 0.9,
        frictionAir: snap.frictionAir ?? 0.005,
        restitution: snap.restitution ?? 0.05,
      });
    } else {
      link = Body.create({
        parts: [band],
        density: snap.density ?? (toothed ? 0.0022 : 0.0018),
        friction: snap.friction ?? (toothed ? 0.9 : 0.98),
        frictionAir: snap.frictionAir ?? 0.005,
        restitution: snap.restitution ?? 0.05,
      });
    }
    return tagBody(link, {
      explicitId: snap.id,
      kind: 'beltLink',
      label: sb.label || (toothed ? '歯付きベルト節' : 'フラットベルト節'),
      material: 'rubber',
      toothed,
      hasLug,
      linkLen,
      initAng,
      destructible: sb.destructible ?? true,
      maxHp: sb.maxHp ?? 58,
      color: sb.color || '#1e293b',
      accent: sb.accent || '#fbbf24',
    });
  }

  if (kind === 'pistonHead') {
    const w = sb.w || 16;
    const h = sb.h || 34;
    const body = Bodies.rectangle(x, y, w, h, {
      density: snap.density ?? 0.003,
      friction: snap.friction ?? 0.5,
      frictionAir: snap.frictionAir ?? 0.02,
      restitution: snap.restitution ?? 0.08,
    });
    return tagBody(body, {
      explicitId: snap.id,
      kind: 'pistonHead',
      label: sb.label || 'ピストンヘッド',
      material: 'metal',
      w,
      h,
      pistonBaseId: sb.pistonBaseId,
      conductive: true,
      color: sb.color || '#475569',
      accent: sb.accent || '#fbbf24',
    });
  }

  return null;
}
