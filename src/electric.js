// Electrical & Circuit Simulation System for KINETIC LAB 2D
// - Runs deterministically at fixed 60Hz (every 2x 120Hz substeps) alongside WaterSystem
// - Supports non-physical draped conductive wires, conductive materials (metals & water/moltenMetal),
//   batteries & spinning generators, pressure & toggle switches, directional delay/clock relays,
//   electromagnets, linear electric pistons, LED lamps, Joule-heating electric coils,
//   water leakage sparks & boiling, and wired control of motors, lasers, TNT, thrusters, spawners!

import { FIXED_HZ, addHeatAtWorld } from './entities.js';

const { Body, Composite } = window.Matter;

const FERROUS_KINDS = new Set([
  'metal',
  'metalBall',
  'gear',
  'wheel',
  'carBody',
  'thruster',
  'battery',
  'electromagnet',
  'piston',
  'pistonHead',
  'laser',
  'thermal',
  'spawner',
  'lamp',
]);

const AUTO_ELECTRIC_ACTUATORS = new Set([
  'gear',
  'wheel',
  'conveyor',
  'laser',
  'thermal',
  'spawner',
  'thruster',
  'blackhole',
  'fan',
]);

const WATER_CELL_SIZE = 32;

let nextWireId = 1;

function worldToBodyLocal(body, worldPt) {
  const dx = worldPt.x - body.position.x;
  const dy = worldPt.y - body.position.y;
  const cos = Math.cos(-body.angle);
  const sin = Math.sin(-body.angle);
  return {
    x: dx * cos - dy * sin,
    y: dx * sin + dy * cos,
  };
}

function bodyLocalToWorld(body, localPt) {
  const cos = Math.cos(body.angle);
  const sin = Math.sin(body.angle);
  return {
    x: body.position.x + localPt.x * cos - localPt.y * sin,
    y: body.position.y + localPt.x * sin + localPt.y * cos,
  };
}

function detectRelayPort(body, localPt) {
  if (body?.sb?.kind !== 'relay') return 'any';
  return localPt.x <= 0 ? 'in' : 'out';
}

function snapWireLocalPort(body, localPt) {
  if (body?.sb?.kind === 'relay') {
    const hw = (body.sb.w || 52) * 0.5;
    const isIn = localPt.x <= 0;
    return { local: { x: isIn ? -hw + 5 : hw - 5, y: 0 }, port: isIn ? 'in' : 'out' };
  }
  if (body?.sb?.kind === 'battery' && body.sb.powerMode === 'generator') {
    // Always anchor wire dead-center on spinning generators so leads never whip around!
    return { local: { x: 0, y: 0 }, port: 'any' };
  }
  return { local: localPt, port: 'any' };
}

// Exact closest point on a rigid body's outer surface to world point refPt (for true edge-to-edge arc gaps)
function closestPointOnBody(body, refPt) {
  const sb = body.sb;
  if (sb?.radius && sb.kind !== 'gear') {
    const dx = refPt.x - body.position.x;
    const dy = refPt.y - body.position.y;
    const d = Math.hypot(dx, dy);
    if (d <= sb.radius || d < 1e-5) return { x: refPt.x, y: refPt.y };
    const s = sb.radius / d;
    return { x: body.position.x + dx * s, y: body.position.y + dy * s };
  }
  const parts = body.parts && body.parts.length > 1 ? body.parts.slice(1) : [body];
  let bestX = body.position.x;
  let bestY = body.position.y;
  let bestDSq = Infinity;
  for (let pi = 0; pi < parts.length; pi++) {
    const verts = parts[pi].vertices;
    const len = verts.length;
    for (let i = 0; i < len; i++) {
      const v1 = verts[i];
      const v2 = verts[(i + 1) % len];
      const ex = v2.x - v1.x;
      const ey = v2.y - v1.y;
      const eLenSq = ex * ex + ey * ey;
      const t =
        eLenSq > 1e-6
          ? Math.max(0, Math.min(1, ((refPt.x - v1.x) * ex + (refPt.y - v1.y) * ey) / eLenSq))
          : 0;
      const px = v1.x + ex * t;
      const py = v1.y + ey * t;
      const dSq = (refPt.x - px) * (refPt.x - px) + (refPt.y - py) * (refPt.y - py);
      if (dSq < bestDSq) {
        bestDSq = dSq;
        bestX = px;
        bestY = py;
      }
    }
  }
  return { x: bestX, y: bestY };
}

function distPointToSeg(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / lenSq));
  return Math.hypot(px - (x1 + vx * t), py - (y1 + vy * t));
}

export class ElectricSystem {
  constructor(engine, vfx, sound, water = null) {
    this.engine = engine;
    this.world = engine.world;
    this.vfx = vfx;
    this.sound = sound;
    this.water = water;
    this.wires = [];
    this.activeArcs = [];
    this._stepToggle = 0;

    // Reusable per-step containers to minimize GC pressure
    this._adj = new Map();
    this._extVoltMap = new Map();
    this._voltMap = new Map();
    this._axleVoltMap = new Map();
    this._relayInV = new Map();
    this._waterCells = new Map();
    this._compId = new Map();
    this._compLoad = new Map();
    this._compDischargers = new Map();
    this._electrifiedDropCount = 0;
    this._simTime = 0;
    this._lastImpactSparkTime = -1;
  }

  clear() {
    this.wires.length = 0;
    this.activeArcs.length = 0;
    this._stepToggle = 0;
    this._adj.clear();
    this._extVoltMap.clear();
    this._voltMap.clear();
    this._axleVoltMap.clear();
    this._relayInV.clear();
    this._waterCells.clear();
    this._compId.clear();
    this._compLoad.clear();
    this._compDischargers.clear();
    this._electrifiedDropCount = 0;
    this._simTime = 0;
    this._lastImpactSparkTime = -1;
  }

  addWire(bodyA, worldPtA, bodyB, worldPtB, opts = {}) {
    if (!bodyA?.sb || !bodyB?.sb || bodyA === bodyB) return null;
    if (bodyA.sb.isBoundary || bodyB.sb.isBoundary) return null;

    const rawLocalA = opts.localA || worldToBodyLocal(bodyA, worldPtA || bodyA.position);
    const rawLocalB = opts.localB || worldToBodyLocal(bodyB, worldPtB || bodyB.position);
    const snapA = opts.portA
      ? { local: rawLocalA, port: opts.portA }
      : snapWireLocalPort(bodyA, rawLocalA);
    const snapB = opts.portB
      ? { local: rawLocalB, port: opts.portB }
      : snapWireLocalPort(bodyB, rawLocalB);

    // Avoid exact duplicate wire between same pair + ports
    const dup = this.wires.find(
      (w) =>
        (w.bodyA === bodyA && w.bodyB === bodyB && w.portA === snapA.port && w.portB === snapB.port) ||
        (w.bodyA === bodyB && w.bodyB === bodyA && w.portA === snapB.port && w.portB === snapA.port)
    );
    if (dup) return dup;

    const pA = bodyLocalToWorld(bodyA, snapA.local);
    const pB = bodyLocalToWorld(bodyB, snapB.local);
    const initDist = Math.hypot(pB.x - pA.x, pB.y - pA.y);
    const maxLen = opts.maxLen ?? Math.max(520, initDist * 2.6 + 240);

    const wire = {
      id: nextWireId++,
      bodyA,
      localA: { x: snapA.local.x, y: snapA.local.y },
      portA: snapA.port || detectRelayPort(bodyA, snapA.local),
      bodyB,
      localB: { x: snapB.local.x, y: snapB.local.y },
      portB: snapB.port || detectRelayPort(bodyB, snapB.local),
      maxLen,
      voltage: 0,
      active: false,
      _removed: false,
    };
    this.wires.push(wire);

    // Auto-enable electric control on controllable gizmos (or any axle-pin motor port!) when wired by the user!
    if (!opts.skipAutoElectricControl) {
      if (snapA.port === 'pin') {
        bodyA.sb.electricControlled = true;
        if (Math.abs(bodyA.sb.motorRadPerSec || 0) < 0.05) bodyA.sb.motorRadPerSec = 4.0;
      } else if (AUTO_ELECTRIC_ACTUATORS.has(bodyA.sb.kind) || Math.abs(bodyA.sb.motorRadPerSec || 0) > 0.01) {
        bodyA.sb.electricControlled = true;
      }
      if (snapB.port === 'pin') {
        bodyB.sb.electricControlled = true;
        if (Math.abs(bodyB.sb.motorRadPerSec || 0) < 0.05) bodyB.sb.motorRadPerSec = 4.0;
      } else if (AUTO_ELECTRIC_ACTUATORS.has(bodyB.sb.kind) || Math.abs(bodyB.sb.motorRadPerSec || 0) > 0.01) {
        bodyB.sb.electricControlled = true;
      }
    }

    return wire;
  }

  removeWire(wire) {
    if (!wire || wire._removed) return false;
    wire._removed = true;
    const idx = this.wires.indexOf(wire);
    if (idx !== -1) this.wires.splice(idx, 1);
    return true;
  }

  removeWiresForBody(body) {
    if (!body) return;
    for (let i = this.wires.length - 1; i >= 0; i--) {
      const w = this.wires[i];
      if (w.bodyA === body || w.bodyB === body) {
        w._removed = true;
        this.wires.splice(i, 1);
      }
    }
  }

  getWireWorldEndpoints(wire) {
    if (!wire?.bodyA || !wire?.bodyB) return null;
    if (wire.bodyA.sb?._removed || wire.bodyB.sb?._removed) return null;
    return {
      a: bodyLocalToWorld(wire.bodyA, wire.localA),
      b: bodyLocalToWorld(wire.bodyB, wire.localB),
    };
  }

  queryWireAt(worldPt, hitRadius = 10) {
    for (let i = this.wires.length - 1; i >= 0; i--) {
      const w = this.wires[i];
      const ep = this.getWireWorldEndpoints(w);
      if (!ep) continue;
      const { a, b } = ep;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const sag = Math.min(46, dist * 0.14);
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5 + sag;
      // Sample quadratic Bezier curve with 6 segments for accurate click/cut hit-testing
      let prevX = a.x;
      let prevY = a.y;
      for (let s = 1; s <= 6; s++) {
        const t = s / 6;
        const omt = 1 - t;
        const cx = omt * omt * a.x + 2 * omt * t * mx + t * t * b.x;
        const cy = omt * omt * a.y + 2 * omt * t * my + t * t * b.y;
        const sx = cx - prevX;
        const sy = cy - prevY;
        const lenSq = sx * sx + sy * sy;
        const proj = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((worldPt.x - prevX) * sx + (worldPt.y - prevY) * sy) / lenSq)) : 0;
        const d = Math.hypot(worldPt.x - (prevX + sx * proj), worldPt.y - (prevY + sy * proj));
        if (d <= hitRadius) return w;
        prevX = cx;
        prevY = cy;
      }
    }
    return null;
  }

  serializeWires() {
    const out = [];
    for (let i = 0; i < this.wires.length; i++) {
      const w = this.wires[i];
      if (w._removed || !w.bodyA?.sb || !w.bodyB?.sb || w.bodyA.sb._removed || w.bodyB.sb._removed) {
        continue;
      }
      out.push({
        bodyAId: w.bodyA.sb.id,
        localA: { x: Math.round(w.localA.x * 100) / 100, y: Math.round(w.localA.y * 100) / 100 },
        portA: w.portA || 'any',
        bodyBId: w.bodyB.sb.id,
        localB: { x: Math.round(w.localB.x * 100) / 100, y: Math.round(w.localB.y * 100) / 100 },
        portB: w.portB || 'any',
        maxLen: Math.round(w.maxLen),
      });
    }
    return out;
  }

  deserializeWires(wiresData, idToBody) {
    this.clear();
    if (!Array.isArray(wiresData)) return;
    for (let i = 0; i < wiresData.length; i++) {
      const ws = wiresData[i];
      const bA = idToBody.get(ws.bodyAId);
      const bB = idToBody.get(ws.bodyBId);
      if (!bA || !bB) continue;
      this.addWire(bA, null, bB, null, {
        localA: ws.localA || { x: 0, y: 0 },
        portA: ws.portA || 'any',
        localB: ws.localB || { x: 0, y: 0 },
        portB: ws.portB || 'any',
        maxLen: ws.maxLen,
        skipAutoElectricControl: true,
      });
    }
  }

  // Called on impact events so balls/objects can flip toggle switches & live metal impacts spark!
  handleCollisionImpact(bodyA, bodyB, normalSpeed, contactPt) {
    if (!bodyA?.sb || !bodyB?.sb) return;
    const sbA = bodyA.sb;
    const sbB = bodyB.sb;

    if (normalSpeed > 1.8) {
      if (sbA.kind === 'switch' && sbA.switchMode === 'toggle' && (sbA.toggleCooldown || 0) <= 0) {
        sbA.switchOn = !sbA.switchOn;
        sbA.toggleCooldown = 0.35;
        this.sound?.playClick(bodyA.position.x, bodyA.position.y);
        this.vfx?.spawnRing(bodyA.position.x, bodyA.position.y, sbA.switchOn ? '#22c55e' : '#94a3b8', 20);
      }
      if (sbB.kind === 'switch' && sbB.switchMode === 'toggle' && (sbB.toggleCooldown || 0) <= 0) {
        sbB.switchOn = !sbB.switchOn;
        sbB.toggleCooldown = 0.35;
        this.sound?.playClick(bodyB.position.x, bodyB.position.y);
        this.vfx?.spawnRing(bodyB.position.x, bodyB.position.y, sbB.switchOn ? '#22c55e' : '#94a3b8', 20);
      }
    }

    // Spark flash when a live conductive object hits another conductive object with large voltage difference!
    // Throttled cleanly so resting magnetized steel balls don't cloud the viewport with nonstop sparks.
    if (
      normalSpeed > 1.0 &&
      this._simTime - this._lastImpactSparkTime > 0.11 &&
      sbA.conductive &&
      sbB.conductive &&
      Math.abs((sbA.voltage || 0) - (sbB.voltage || 0)) >= 12
    ) {
      this._lastImpactSparkTime = this._simTime;
      const pt = contactPt || {
        x: (bodyA.position.x + bodyB.position.x) * 0.5,
        y: (bodyA.position.y + bodyB.position.y) * 0.5,
      };
      const vDiff = Math.abs((sbA.voltage || 0) - (sbB.voltage || 0));
      this.vfx?.spawnElectricSpark(pt.x, pt.y, Math.min(1.2, vDiff / 26));
      this.sound?.playElectricZap(Math.min(0.9, vDiff / 36), pt.x, pt.y);
    }
  }

  // Called once per 120Hz substep from SandboxSimulation.update(FIXED_DT)
  stepFrom120Hz(sim, dt120) {
    this._simTime += dt120;
    // 1. Process key-bound toggle & push switches on EVERY 120Hz substep before sim.justPressedKeys.clear()
    //    - Toggle mode: single key press flips switchOn
    //    - Push mode (key-only): momentary switch — 'make' (ON while held) or 'break' (OFF/insulated while held)!
    const justPressed = sim?.justPressedKeys;
    const activeKeys120 = sim?.activeKeys;
    const allBodies = Composite.allBodies(this.world);
    for (let i = 0; i < allBodies.length; i++) {
      const b = allBodies[i];
      const sb = b.sb;
      if (!sb || sb._removed || sb.kind !== 'switch') continue;
      if (sb.toggleCooldown > 0) sb.toggleCooldown = Math.max(0, sb.toggleCooldown - dt120);
      if (sb.switchMode === 'key' && sb.keyActionMode === 'push') {
        const held = Boolean(sb.keyActivate && activeKeys120?.has(sb.keyActivate));
        const nextOn = sb.pushPolarity === 'break' ? !held : held;
        if (nextOn !== Boolean(sb.switchOn)) {
          sb.switchOn = nextOn;
          this.sound?.playClick(b.position.x, b.position.y);
          this.vfx?.spawnRing(
            b.position.x,
            b.position.y,
            nextOn ? '#38bdf8' : '#94a3b8',
            18
          );
        }
      } else if (
        (sb.switchMode === 'toggle' || sb.switchMode === 'key') &&
        sb.keyActivate &&
        justPressed?.has(sb.keyActivate)
      ) {
        sb.switchOn = !sb.switchOn;
        this.sound?.playClick(b.position.x, b.position.y);
        this.vfx?.spawnRing(
          b.position.x,
          b.position.y,
          sb.switchOn ? (sb.switchMode === 'key' ? '#38bdf8' : '#22c55e') : '#94a3b8',
          20
        );
      }
    }

    // 2. Pistons update every 120Hz step for rock-solid zero-jitter pushing & alignment!
    this._updatePistons(dt120);

    // 2b. Apply smooth continuous 120Hz Lenz electromagnetic counter-torque on loaded generators
    //     so meshed gear teeth feel honest resistance on EVERY physics substep!
    this._applyGeneratorLenz120Hz(allBodies, dt120);

    // 3. Electrical graph, pressure switches, relays, water conduction, electromagnets & Joule heating run at fixed 60Hz
    this._stepToggle = (this._stepToggle + 1) & 1;
    if (this._stepToggle !== 0) return;

    this._step60Hz(sim, dt120 * 2);
  }

  _step60Hz(sim, dt) {
    const bodies = Composite.allBodies(this.world);
    const activeKeys = sim?.activeKeys;

    // 1. Prune wires ONLY when an endpoint body was deleted (wires stretch infinitely without snapping!)
    for (let i = this.wires.length - 1; i >= 0; i--) {
      const w = this.wires[i];
      if (w._removed || !w.bodyA?.sb || !w.bodyB?.sb || w.bodyA.sb._removed || w.bodyB.sb._removed) {
        w._removed = true;
        this.wires.splice(i, 1);
      }
    }

    // 2. Update pressure switches, toggle keybinds, generator RPM voltage (with loaded internal-resistance sag!), and build active contact list
    const bodyById = new Map();
    const pressurePressed = new Set();
    const activePairs = this.engine.pairs?.list || [];

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const sb = b.sb;
      if (!sb || sb._removed || sb.isBoundary) continue;
      bodyById.set(sb.id, b);

      if (sb.kind === 'battery' && sb.powerMode === 'generator') {
        const omegaRadPerSec = Math.abs(b.angularVelocity * FIXED_HZ);
        const emfV = omegaRadPerSec > 0.35 ? Math.min(44, (omegaRadPerSec - 0.35) * 4.0) : 0;
        const resist = sb.genLoadResist ?? 1.0;
        const prevLoad = sb.genLoad || 0;
        // Realistic dynamo internal-resistance voltage sag under electrical load
        const sagDenom = 1 + prevLoad * (0.14 + 0.18 * resist);
        const rawV = emfV / sagDenom;
        sb.generatedVoltage = (sb.generatedVoltage || 0) * 0.72 + rawV * 0.28;
        if (sb.generatedVoltage < 0.2) sb.generatedVoltage = 0;
      }
    }

    // Inspect active Matter.js collision pairs for pressure switches + metal-to-metal conduction
    const adj = this._adj;
    adj.clear();
    const addEdge = (idA, idB, atten) => {
      let listA = adj.get(idA);
      if (!listA) {
        listA = [];
        adj.set(idA, listA);
      }
      listA.push({ to: idB, atten });
    };

    const canBodyConductPassively = (b) => {
      const sb = b?.sb;
      if (!sb || sb._removed || sb.isBoundary) return false;
      if (sb.kind === 'switch') return Boolean(sb.switchOn);
      if (sb.kind === 'relay') return false; // Relays are strictly directional (IN -> OUT)!
      return Boolean(sb.conductive);
    };

    for (let i = 0; i < activePairs.length; i++) {
      const pair = activePairs[i];
      if (!pair.isActive) continue;
      const bA = pair.bodyA.sbParent || pair.bodyA.parent || pair.bodyA;
      const bB = pair.bodyB.sbParent || pair.bodyB.parent || pair.bodyB;
      if (!bA?.sb || !bB?.sb || bA === bB || bA.sb._removed || bB.sb._removed) continue;

      if (bA.sb.kind === 'switch' && bA.sb.switchMode === 'pressure' && !bB.sb.isBoundary) {
        pressurePressed.add(bA.sb.id);
      }
      if (bB.sb.kind === 'switch' && bB.sb.switchMode === 'pressure' && !bA.sb.isBoundary) {
        pressurePressed.add(bB.sb.id);
      }

      // Physical conductive contact (metals touching metals / batteries / closed switches / TNT)
      const condA = canBodyConductPassively(bA);
      const condB = canBodyConductPassively(bB);
      if (condA && condB) {
        addEdge(bA.sb.id, bB.sb.id, 0.96);
        addEdge(bB.sb.id, bA.sb.id, 0.96);
      } else if (condA && bB.sb.explosive) {
        addEdge(bA.sb.id, bB.sb.id, 0.92);
      } else if (condB && bA.sb.explosive) {
        addEdge(bB.sb.id, bA.sb.id, 0.92);
      }
    }

    // Also allow water weight (>= 3 drops on pressure switch) to trigger pressure switches!
    const waterPts = this.water?.particles || [];
    if (waterPts.length > 0) {
      for (const b of bodyById.values()) {
        if (b.sb.kind !== 'switch' || b.sb.switchMode !== 'pressure') continue;
        if (pressurePressed.has(b.sb.id)) continue;
        const bnd = b.bounds;
        let hits = 0;
        for (let p = 0; p < waterPts.length; p++) {
          const wp = waterPts[p];
          if (wp.x >= bnd.min.x - 4 && wp.x <= bnd.max.x + 4 && wp.y >= bnd.min.y - 12 && wp.y <= bnd.max.y + 4) {
            hits++;
            if (hits >= 3) {
              pressurePressed.add(b.sb.id);
              break;
            }
          }
        }
      }
    }

    for (const b of bodyById.values()) {
      if (b.sb.kind === 'switch' && b.sb.switchMode === 'pressure') {
        const wasOn = Boolean(b.sb.switchOn);
        const nowOn = pressurePressed.has(b.sb.id);
        b.sb.switchOn = nowOn;
        if (nowOn && !wasOn) this.sound?.playClick(b.position.x, b.position.y);
      }
    }

    // 3. Add explicit wire edges (respecting open switches, directional relay IN/OUT, and insulated axle-pin motor ports!)
    const relayInEdges = []; // { relayId, fromId }
    const relayOutEdges = []; // { relayId, toId }
    const axlePinEdges = []; // { targetId, fromId, fromRelayOut }

    for (let i = 0; i < this.wires.length; i++) {
      const w = this.wires[i];
      const bA = w.bodyA;
      const bB = w.bodyB;
      const sbA = bA.sb;
      const sbB = bB.sb;

      // Open switches block conduction completely
      if (sbA.kind === 'switch' && !sbA.switchOn) continue;
      if (sbB.kind === 'switch' && !sbB.switchOn) continue;

      const isRelayA = sbA.kind === 'relay';
      const isRelayB = sbB.kind === 'relay';
      const isPinA = w.portA === 'pin';
      const isPinB = w.portB === 'pin';

      // Insulated Axle-Pin Motor Terminals: deliver voltage directly to sb.axleVoltage WITHOUT energizing/overheating body!
      if (isPinA && !isPinB) {
        if (!isRelayB || w.portB === 'out') {
          axlePinEdges.push({ targetId: sbA.id, fromId: sbB.id, fromRelayOut: isRelayB && w.portB === 'out' });
        }
        continue;
      }
      if (isPinB && !isPinA) {
        if (!isRelayA || w.portA === 'out') {
          axlePinEdges.push({ targetId: sbB.id, fromId: sbA.id, fromRelayOut: isRelayA && w.portA === 'out' });
        }
        continue;
      }
      if (isPinA && isPinB) continue;

      if (isRelayA && !isRelayB) {
        if (w.portA === 'in') relayInEdges.push({ relayId: sbA.id, fromId: sbB.id });
        else relayOutEdges.push({ relayId: sbA.id, toId: sbB.id });
      } else if (isRelayB && !isRelayA) {
        if (w.portB === 'in') relayInEdges.push({ relayId: sbB.id, fromId: sbA.id });
        else relayOutEdges.push({ relayId: sbB.id, toId: sbA.id });
      } else if (isRelayA && isRelayB) {
        if (w.portA === 'out' && w.portB === 'in') {
          relayInEdges.push({ relayId: sbB.id, fromId: sbA.id, fromRelayOut: true });
        } else if (w.portB === 'out' && w.portA === 'in') {
          relayInEdges.push({ relayId: sbA.id, fromId: sbB.id, fromRelayOut: true });
        }
      } else {
        addEdge(sbA.id, sbB.id, 0.99);
        addEdge(sbB.id, sbA.id, 0.99);
      }
    }

    // 4. Two-pass Voltage Propagation (keeps Storage Batteries from self-charging!):
    //    Pass 1: External power sources ONLY (DC Supplies, Spinning Generators, Active Relay OUTs)
    const extVoltMap = this._extVoltMap;
    extVoltMap.clear();
    const extQueue = [];

    const seedInto = (map, q, id, v) => {
      if (v <= 0.2) return;
      const cur = map.get(id) || 0;
      if (v > cur + 0.05) {
        map.set(id, v);
        q.push(id);
      }
    };

    const propagateInto = (map, q) => {
      let head = 0;
      while (head < q.length && head < 4096) {
        const curId = q[head++];
        const curV = map.get(curId) || 0;
        if (curV < 1.0) continue;
        const neighbors = adj.get(curId);
        if (!neighbors) continue;
        for (let i = 0; i < neighbors.length; i++) {
          const nb = neighbors[i];
          const nextV = curV * nb.atten;
          if (nextV > (map.get(nb.to) || 0) + 0.15) {
            map.set(nb.to, nextV);
            q.push(nb.to);
          }
        }
      }
    };

    // Track which bodies receive voltage from TRUE external infinite/solar sources (DC supply, photoSensor, relay)
    // vs ONLY from spinning generators — prevents motor<->generator closed-loop perpetual motion!
    const nonGenVoltMap = new Map();
    const nonGenQueue = [];
    for (const b of bodyById.values()) {
      const sb = b.sb;
      if (sb.kind === 'battery' && sb.powerMode !== 'storage') {
        const isGen = sb.powerMode === 'generator';
        const isActive = isGen
          ? (sb.generatedVoltage || 0) >= 1.0
          : sb.keyActivate
          ? Boolean(activeKeys?.has(sb.keyActivate))
          : Boolean(sb.powerOn);
        const vOut = isGen ? sb.generatedVoltage || 0 : isActive ? sb.voltageOut || 12 : 0;
        sb.isFiring = vOut >= 1.5;
        if (vOut >= 1.0) {
          seedInto(extVoltMap, extQueue, sb.id, vOut);
          if (!isGen) seedInto(nonGenVoltMap, nonGenQueue, sb.id, vOut);
        }
      } else if (sb.kind === 'photoSensor') {
        const active = Boolean(sb.sensorActiveOut);
        const vOut = active ? sb.voltageOut || 12 : 0;
        sb.isFiring = active;
        if (vOut >= 1.0) {
          seedInto(extVoltMap, extQueue, sb.id, vOut);
          seedInto(nonGenVoltMap, nonGenQueue, sb.id, vOut);
        }
      } else if (sb.kind === 'relay' && sb.relayOutputOn && (sb.relayOutputV || 0) >= 2.0) {
        for (let e = 0; e < relayOutEdges.length; e++) {
          if (relayOutEdges[e].relayId === sb.id) {
            seedInto(extVoltMap, extQueue, relayOutEdges[e].toId, sb.relayOutputV * 0.99);
            seedInto(nonGenVoltMap, nonGenQueue, relayOutEdges[e].toId, sb.relayOutputV * 0.99);
          }
        }
      }
    }
    propagateInto(extVoltMap, extQueue);
    propagateInto(nonGenVoltMap, nonGenQueue);

    // 5. Evaluate Storage Batteries (charge from extVoltMap OR discharge into Pass 2 voltMap!)
    const voltMap = this._voltMap;
    voltMap.clear();
    const queue = [];
    for (const [id, v] of extVoltMap.entries()) {
      voltMap.set(id, v);
    }

    const seedVoltage = (id, v) => seedInto(voltMap, queue, id, v);
    const propagate = () => propagateInto(voltMap, queue);

    const dischargingStorageIds = new Set();
    const chargingStorageMeta = new Map(); // id -> { extV, fromNonGen, nominalV }
    for (const b of bodyById.values()) {
      const sb = b.sb;
      if (sb.kind !== 'battery' || sb.powerMode !== 'storage') continue;
      const cap = Math.max(20, sb.chargeCapacity || 100);
      const curCharge = Math.max(0, Math.min(cap, sb.charge ?? 0));
      sb.charge = curCharge;
      const extV = extVoltMap.get(sb.id) || 0;
      const nonGenV = nonGenVoltMap.get(sb.id) || 0;
      const outputAllowed = sb.keyActivate ? Boolean(activeKeys?.has(sb.keyActivate)) : Boolean(sb.powerOn);
      const nomV = sb.voltageOut || 12;

      // Only accept generator charging if it has enough EMF; if a storage battery is connected to a motor loop
      // we settle net charge vs discharge in Step 8 after computing total island motor load (2nd Law of Thermodynamics!).
      const canChargeFromExt = nonGenV >= 2.5 || extV >= Math.min(4.5, nomV * 0.35);
      if (canChargeFromExt && curCharge < cap - 0.02) {
        sb.chargeState = 'charging';
        sb.isFiring = true;
        chargingStorageMeta.set(sb.id, { extV, fromNonGen: nonGenV >= 2.5, nominalV: nomV });
      } else if (canChargeFromExt && curCharge >= cap - 0.02) {
        sb.charge = cap;
        sb.chargeState = 'idle';
        sb.chargeRate = 0;
        sb.isFiring = true;
        chargingStorageMeta.set(sb.id, { extV, fromNonGen: nonGenV >= 2.5, nominalV: nomV, full: true });
      } else if (outputAllowed && curCharge > 0.08) {
        const lowRatio = Math.min(1, curCharge / (cap * 0.12));
        const vOut = nomV * (0.65 + 0.35 * lowRatio);
        sb.chargeState = 'idle'; // Upgraded to 'discharging' below if circuit draws load!
        sb.chargeRate = 0;
        sb.isFiring = true;
        dischargingStorageIds.add(sb.id);
        seedVoltage(sb.id, vOut);
      } else {
        sb.chargeState = 'idle';
        sb.chargeRate = 0;
        sb.isFiring = false;
      }
    }
    if (queue.length > 0) propagate();

    // 6. Water & Molten Metal Fluid Conduction + Leakage Sparks & Water Boiling!
    this._electrifiedDropCount = 0;
    if (waterPts.length > 0 && voltMap.size > 0) {
      const cells = this._waterCells;
      cells.clear();

      // Bucket conductive fluid particles into 32px coarse cells (Oil is an insulator -> skipped!)
      for (let i = 0; i < waterPts.length; i++) {
        const p = waterPts[i];
        p.voltage = 0;
        if (p.type === 'oil') continue;
        const cx = Math.floor(p.x / WATER_CELL_SIZE);
        const cy = Math.floor(p.y / WATER_CELL_SIZE);
        const key = `${cx},${cy}`;
        let cell = cells.get(key);
        if (!cell) {
          cell = { cx, cy, v: 0, atten: 0.89, isHot: false, indices: [] };
          cells.set(key, cell);
        }
        cell.indices.push(i);
        if (p.type === 'moltenMetal') {
          cell.atten = Math.max(cell.atten, 0.97);
          cell.isHot = true;
        } else if (p.type === 'acid') {
          cell.atten = Math.max(cell.atten, 0.94);
        } else if (p.type === 'magma') {
          cell.atten = Math.max(cell.atten, 0.92);
          cell.isHot = true;
        }
      }

      // Inject voltage from energized conductive bodies into overlapping fluid cells
      const fluidQueue = [];
      for (const [id, v] of voltMap.entries()) {
        if (v < 6) continue;
        const b = bodyById.get(id);
        if (!b?.sb || (!b.sb.conductive && b.sb.kind !== 'battery')) continue;
        if (b.sb.kind === 'switch' && !b.sb.switchOn) continue;
        const bnd = b.bounds;
        const minCx = Math.floor((bnd.min.x - 10) / WATER_CELL_SIZE);
        const maxCx = Math.floor((bnd.max.x + 10) / WATER_CELL_SIZE);
        const minCy = Math.floor((bnd.min.y - 10) / WATER_CELL_SIZE);
        const maxCy = Math.floor((bnd.max.y + 10) / WATER_CELL_SIZE);
        for (let cy = minCy; cy <= maxCy; cy++) {
          for (let cx = minCx; cx <= maxCx; cx++) {
            const cell = cells.get(`${cx},${cy}`);
            if (cell && v * 0.92 > cell.v + 0.2) {
              cell.v = v * 0.92;
              fluidQueue.push(cell);
            }
          }
        }
      }

      // Flood-fill electricity across contiguous fluid pools
      let fHead = 0;
      const dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      while (fHead < fluidQueue.length && fHead < 2048) {
        const cell = fluidQueue[fHead++];
        const atten = cell.atten || 0.89;
        const nextV = cell.v * atten;
        if (nextV < 3.0) continue;
        for (let d = 0; d < 4; d++) {
          const nb = cells.get(`${cell.cx + dirs[d][0]},${cell.cy + dirs[d][1]}`);
          if (nb && nextV > nb.v + 0.25) {
            nb.v = nextV;
            fluidQueue.push(nb);
          }
        }
      }

      // Apply fluid Joule heating, leakage sparks, and conduct back into submerged bodies!
      let sparkEmitted = false;
      for (const cell of cells.values()) {
        if (cell.v < 3.0) continue;
        const idxs = cell.indices;
        const vNorm = cell.v / 12;
        const heatDelta = cell.isHot ? 0 : Math.min(28, vNorm * vNorm * 3.8) * dt;
        for (let k = 0; k < idxs.length; k++) {
          const p = waterPts[idxs[k]];
          p.voltage = cell.v;
          this._electrifiedDropCount++;
          if (heatDelta > 0) p.temp = Math.min(104, (p.temp ?? 20) + heatDelta);
        }
        if (cell.v >= 9 && !sparkEmitted && Math.random() < Math.min(0.32, 0.04 * vNorm)) {
          const sample = waterPts[idxs[Math.floor(Math.random() * idxs.length)]];
          this.vfx?.spawnElectricSpark(sample.x, sample.y, Math.min(1.2, vNorm * 0.55));
          this.sound?.playElectricZap(Math.min(0.85, vNorm * 0.45), sample.x, sample.y);
          sparkEmitted = true;
        }
      }

      // Conduct voltage from energized water cells into any submerged conductive / explosive bodies!
      let seededFromWater = false;
      for (const b of bodyById.values()) {
        const sb = b.sb;
        if (!sb.conductive && !sb.explosive && !sb.electricControlled) continue;
        if (sb.kind === 'switch' && !sb.switchOn) continue;
        const bnd = b.bounds;
        const minCx = Math.floor((bnd.min.x - 8) / WATER_CELL_SIZE);
        const maxCx = Math.floor((bnd.max.x + 8) / WATER_CELL_SIZE);
        const minCy = Math.floor((bnd.min.y - 8) / WATER_CELL_SIZE);
        const maxCy = Math.floor((bnd.max.y + 8) / WATER_CELL_SIZE);
        let maxPoolV = 0;
        for (let cy = minCy; cy <= maxCy; cy++) {
          for (let cx = minCx; cx <= maxCx; cx++) {
            const cell = cells.get(`${cx},${cy}`);
            if (cell && cell.v > maxPoolV) maxPoolV = cell.v;
          }
        }
        if (maxPoolV * 0.9 > (voltMap.get(sb.id) || 0) + 0.3) {
          seedVoltage(sb.id, maxPoolV * 0.9);
          seededFromWater = true;
        }
      }
      if (seededFromWater) propagate();
    } else {
      for (let i = 0; i < waterPts.length; i++) {
        waterPts[i].voltage = 0;
      }
    }

    // 6.5 High-Voltage Air-Gap Arc Discharges (>= 30V conductors strike across open air gaps to lower-potential conductors or water!)
    //     Runs on pre-arc voltMap so steady-state breakdown never flickers, then bridges arc voltage, heats/welds electrodes & ignites objects in path!
    this._stepArcDischarges(bodyById, voltMap, seedVoltage, propagate, bodies, waterPts, dt);

    // 7. Update Relay Timers & Outputs (using this step's resolved IN-port voltage!)
    const relayInV = this._relayInV;
    relayInV.clear();
    for (let i = 0; i < relayInEdges.length; i++) {
      const e = relayInEdges[i];
      let srcV = 0;
      if (e.fromRelayOut) {
        const srcRelay = bodyById.get(e.fromId);
        srcV = srcRelay?.sb?.relayOutputOn ? srcRelay.sb.relayOutputV || 0 : 0;
      } else {
        srcV = voltMap.get(e.fromId) || 0;
      }
      if (srcV > (relayInV.get(e.relayId) || 0)) {
        relayInV.set(e.relayId, srcV);
      }
    }

    for (const b of bodyById.values()) {
      const sb = b.sb;
      if (sb.kind !== 'relay') continue;
      const inV = relayInV.get(sb.id) || 0;
      sb.relayInputV = inV;
      const delay = Math.max(0.1, sb.relayDelay ?? 1.0);
      if (inV >= 3.0) {
        if (sb.relayMode === 'clock') {
          sb.relayTimer = (sb.relayTimer || 0) + dt;
          if (sb.relayTimer >= delay) {
            sb.relayTimer -= delay;
            sb.relayOutputOn = !sb.relayOutputOn;
            this.sound?.playClick(b.position.x, b.position.y);
          }
          sb.relayOutputV = sb.relayOutputOn ? inV : 0;
        } else {
          // delayOn mode
          if (!sb.relayOutputOn) {
            sb.relayTimer = Math.min(delay, (sb.relayTimer || 0) + dt);
            if (sb.relayTimer >= delay) {
              sb.relayOutputOn = true;
              this.sound?.playClick(b.position.x, b.position.y);
              this.vfx?.spawnRing(b.position.x, b.position.y, '#a855f7', 22);
            }
          }
          sb.relayOutputV = sb.relayOutputOn ? inV : 0;
        }
      } else {
        sb.relayTimer = 0;
        sb.relayOutputOn = false;
        sb.relayOutputV = 0;
      }
    }

    // 8. Compute Per-Circuit-Island Electrical Load -> Drive Storage Battery Net Balance & True Torque-Based Lenz Resistance!
    const compId = this._compId;
    const compLoad = this._compLoad;
    const compDischargers = this._compDischargers;
    const compMotorLoad = new Map();
    const compGenCount = new Map();
    const compHasNonGenSupply = new Map();
    compId.clear();
    compLoad.clear();
    compDischargers.clear();
    let nextComp = 1;

    for (const [startId, startV] of voltMap.entries()) {
      if (startV < 1.0 || compId.has(startId)) continue;
      const cid = nextComp++;
      compId.set(startId, cid);
      const bfs = [startId];
      let bHead = 0;
      let loadSum = 0;
      let motorLoadSum = 0;
      let genCount = 0;
      let hasNonGen = false;
      let dischargerCount = 0;

      while (bHead < bfs.length) {
        const curId = bfs[bHead++];
        const b = bodyById.get(curId);
        if (b?.sb) {
          const sb = b.sb;
          const v = voltMap.get(curId) || 0;
          const vNorm = v / 12;
          if (sb.kind === 'battery' && sb.powerMode === 'generator' && (sb.generatedVoltage || 0) >= 1.0) {
            genCount++;
          } else if (
            (sb.kind === 'battery' && sb.powerMode === 'battery' && sb.isFiring) ||
            (sb.kind === 'photoSensor' && sb.sensorActiveOut)
          ) {
            hasNonGen = true;
          }
          if (dischargingStorageIds.has(curId)) {
            dischargerCount++;
          } else if (sb.kind === 'battery' && sb.powerMode === 'storage' && chargingStorageMeta.has(curId)) {
            if (!chargingStorageMeta.get(curId).full) loadSum += 1.15 * vNorm;
          } else if (sb.kind === 'lamp') {
            if (sb.lampMode === 'heater' && v >= 3.0) loadSum += 2.5 * vNorm * vNorm;
            else if (v >= 2.5) loadSum += 0.25 * vNorm;
          } else if (sb.kind === 'electromagnet' && v >= 3.0) {
            loadSum += 1.55 * (sb.magnetPower || 1.25) * vNorm;
          } else if (sb.kind === 'piston' && v >= 3.0) {
            loadSum += 1.1 * vNorm;
          } else if (sb.electricControlled && v >= 3.0) {
            if (sb.kind === 'laser') loadSum += 1.65 * vNorm;
            else if (sb.kind === 'thermal' || sb.kind === 'thruster') loadSum += 1.9 * vNorm;
            else if (sb.kind === 'fan') loadSum += 1.3 * vNorm;
            else if (Math.abs(sb.motorRadPerSec || 0) > 0.01) {
              const mTorque = Math.max(0.4, sb.motorTorque ?? 1.0);
              const mLoad = 1.55 * mTorque * Math.max(0.6, vNorm);
              loadSum += mLoad;
              motorLoadSum += mLoad;
            } else loadSum += 0.95 * vNorm;
          } else if ((sb.kind === 'metal' || sb.kind === 'metalBall' || sb.kind === 'gear') && v >= 24) {
            loadSum += 0.8 * ((v - 18) / 12);
          }
        }
        const nbs = adj.get(curId);
        if (nbs) {
          for (let i = 0; i < nbs.length; i++) {
            const nid = nbs[i].to;
            if (!compId.has(nid) && (voltMap.get(nid) || 0) >= 1.0) {
              compId.set(nid, cid);
              bfs.push(nid);
            }
          }
        }
      }
      // Also account for relay input coil slight load + electrified water leakage load if any
      if (this._electrifiedDropCount > 0 && loadSum < 4.5) {
        for (let i = 0; i < bfs.length; i++) {
          const b = bodyById.get(bfs[i]);
          if (b?.sb?.conductive && (voltMap.get(bfs[i]) || 0) >= 6) {
            const bnd = b.bounds;
            const cx = Math.floor((bnd.min.x + bnd.max.x) * 0.5 / WATER_CELL_SIZE);
            const cy = Math.floor((bnd.min.y + bnd.max.y) * 0.5 / WATER_CELL_SIZE);
            const cell = this._waterCells.get(`${cx},${cy}`);
            if (cell && cell.v >= 3) {
              loadSum += Math.min(1.6, cell.indices.length * 0.08) * (cell.v / 12);
              break;
            }
          }
        }
      }
      compLoad.set(cid, loadSum);
      compMotorLoad.set(cid, motorLoadSum);
      compGenCount.set(cid, genCount);
      compHasNonGenSupply.set(cid, hasNonGen);
      compDischargers.set(cid, dischargerCount);
    }

    // Resolve insulated axle-pin motor feeds (axlePinEdges -> sb.axleVoltage) & include their motor draw in compLoad!
    const axleVoltMap = this._axleVoltMap;
    axleVoltMap.clear();
    const countedPinMotors = new Set();
    for (let i = 0; i < axlePinEdges.length; i++) {
      const e = axlePinEdges[i];
      let srcV = 0;
      if (e.fromRelayOut) {
        const srcRelay = bodyById.get(e.fromId);
        srcV = srcRelay?.sb?.relayOutputOn ? (srcRelay.sb.relayOutputV || 0) * 0.99 : 0;
      } else {
        srcV = (voltMap.get(e.fromId) || 0) * 0.99;
      }
      if (srcV > (axleVoltMap.get(e.targetId) || 0)) {
        axleVoltMap.set(e.targetId, srcV);
      }
      if (srcV >= 3.0 && !countedPinMotors.has(e.targetId)) {
        const tb = bodyById.get(e.targetId);
        if (tb?.sb && Math.abs(tb.sb.motorRadPerSec || 0) > 0.01) {
          countedPinMotors.add(e.targetId);
          const srcCid = compId.get(e.fromId);
          if (srcCid) {
            const mTorque = Math.max(0.4, tb.sb.motorTorque ?? 1.0);
            const mLoad = 1.55 * mTorque * Math.max(0.6, srcV / 12);
            compLoad.set(srcCid, (compLoad.get(srcCid) || 0) + mLoad);
            compMotorLoad.set(srcCid, (compMotorLoad.get(srcCid) || 0) + mLoad);
          }
        }
      }
    }

    // Settle Charging Storage Batteries with strict Conservation of Energy (2nd Law of Thermodynamics!):
    // - Pure Wind/Water Generator or DC Supply -> Storage Battery charges smoothly!
    // - Closed-loop Motor + Generator + Storage Battery (no infinite external DC supply):
    //   mechanical-electrical round-trip efficiency < 1 (~0.58), so the motor ALWAYS draws more power than
    //   the generator it drives can return -> net battery drain (NO perpetual motion machine!)
    for (const [sid, meta] of chargingStorageMeta.entries()) {
      const b = bodyById.get(sid);
      if (!b?.sb) continue;
      const cap = Math.max(20, b.sb.chargeCapacity || 100);
      const cid = compId.get(sid);
      const islandMotors = cid ? compMotorLoad.get(cid) || 0 : 0;
      const islandGens = cid ? compGenCount.get(cid) || 0 : 0;
      const hasInfiniteExt = meta.fromNonGen || (cid ? Boolean(compHasNonGenSupply.get(cid)) : false);

      if (hasInfiniteExt || islandMotors <= 0.01 || islandGens === 0) {
        if (!meta.full) {
          const gainPerSec = (meta.extV / 12) * 14.0;
          b.sb.charge = Math.min(cap, (b.sb.charge || 0) + gainPerSec * dt);
          b.sb.chargeState = 'charging';
          b.sb.chargeRate = gainPerSec;
        }
      } else {
        // Generator & Motor share the same battery island without external DC supply:
        // round-trip conversion loss (~38% lost to friction & coil heat) drains the battery!
        const lossDrainPerSec = Math.max(2.2, islandMotors * 3.8);
        b.sb.charge = Math.max(0, (b.sb.charge || 0) - lossDrainPerSec * dt);
        b.sb.chargeState = 'discharging';
        b.sb.chargeRate = -lossDrainPerSec;
      }
    }

    // Apply Storage Battery discharge drain proportional to actual circuit load!
    for (const sid of dischargingStorageIds) {
      const b = bodyById.get(sid);
      if (!b?.sb) continue;
      const cid = compId.get(sid);
      const load = cid ? compLoad.get(cid) || 0 : 0;
      const share = Math.max(1, cid ? compDischargers.get(cid) || 1 : 1);
      if (load > 0.02) {
        const drainPerSec = (load / share) * 6.5;
        b.sb.charge = Math.max(0, (b.sb.charge || 0) - drainPerSec * dt);
        b.sb.chargeState = 'discharging';
        b.sb.chargeRate = -drainPerSec;
      } else {
        b.sb.chargeState = 'idle';
        b.sb.chargeRate = 0;
      }
    }

    // 8b. Mechanical-Electrical Loop Conservation (1st & 2nd Laws of Thermodynamics!):
    //     Detect when an active Electric Motor mechanically drives a Generator (via meshed gear teeth,
    //     bolted shaft, or timing belt) on the SAME electrical circuit island with no external DC supply.
    //     - If a Storage Battery with remaining charge is in the loop: it runs while draining net conversion loss.
    //     - Once no external supply or battery charge remains: round-trip efficiency (<1) smoothly decays
    //       the self-feeding voltage & applies reflected Lenz braking so perpetual motion is impossible,
    //       while legit external wind/water generators powering remote motors remain 100% unaffected!
    const allConstraints = Composite.allConstraints(this.world);
    const mechAdj = new Map();
    const addMech = (idA, idB) => {
      if (!idA || !idB || idA === idB) return;
      let aList = mechAdj.get(idA);
      if (!aList) {
        aList = [];
        mechAdj.set(idA, aList);
      }
      if (!aList.includes(idB)) aList.push(idB);
      let bList = mechAdj.get(idB);
      if (!bList) {
        bList = [];
        mechAdj.set(idB, bList);
      }
      if (!bList.includes(idA)) bList.push(idA);
    };
    for (let i = 0; i < activePairs.length; i++) {
      const pair = activePairs[i];
      if (!pair.isActive) continue;
      const rA = pair.bodyA.sbParent || pair.bodyA;
      const rB = pair.bodyB.sbParent || pair.bodyB;
      if (rA.sb?.id && rB.sb?.id && !rA.sb.isBoundary && !rB.sb.isBoundary) {
        addMech(rA.sb.id, rB.sb.id);
      }
    }
    for (let i = 0; i < allConstraints.length; i++) {
      const c = allConstraints[i];
      if (c._sbRemoved || !c.bodyA || !c.bodyB) continue;
      const k = c.sb?.kind;
      if (k === 'bolt' || k === 'pin' || k === 'beltLink' || k === 'chainLink') {
        const rA = c.bodyA.sbParent || c.bodyA;
        const rB = c.bodyB.sbParent || c.bodyB;
        if (rA.sb?.id && rB.sb?.id) addMech(rA.sb.id, rB.sb.id);
      }
    }

    // Track motors electrically fed by each circuit island (both body-fed and insulated axle-pin fed)
    const islandMotors = new Map(); // cid -> Set<motorBodyId>
    const registerIslandMotor = (cid, motorId) => {
      if (!cid || !motorId) return;
      let set = islandMotors.get(cid);
      if (!set) {
        set = new Set();
        islandMotors.set(cid, set);
      }
      set.add(motorId);
    };
    for (const b of bodyById.values()) {
      const sb = b.sb;
      if (sb.electricControlled && Math.abs(sb.motorRadPerSec || 0) > 0.01 && (voltMap.get(sb.id) || 0) >= 3.0) {
        registerIslandMotor(compId.get(sb.id), sb.id);
      }
    }
    for (let i = 0; i < axlePinEdges.length; i++) {
      const e = axlePinEdges[i];
      const tb = bodyById.get(e.targetId);
      if (tb?.sb?.electricControlled && Math.abs(tb.sb.motorRadPerSec || 0) > 0.01 && (axleVoltMap.get(e.targetId) || 0) >= 3.0) {
        registerIslandMotor(compId.get(e.fromId), e.targetId);
      }
    }

    const compHasBatteryCharge = new Map();
    for (const sid of dischargingStorageIds) {
      const b = bodyById.get(sid);
      if (b?.sb && (b.sb.charge || 0) > 0.08) {
        const cid = compId.get(sid);
        if (cid) compHasBatteryCharge.set(cid, true);
      }
    }
    for (const [sid] of chargingStorageMeta.entries()) {
      const b = bodyById.get(sid);
      if (b?.sb && (b.sb.charge || 0) > 0.08) {
        const cid = compId.get(sid);
        if (cid) compHasBatteryCharge.set(cid, true);
      }
    }

    // Check each generator: is it mechanically linked (within 6 hops: gears, shafts, belts) to a motor on the SAME island?
    const selfLoopMotors = new Set();
    for (const b of bodyById.values()) {
      const sb = b.sb;
      if (sb.kind !== 'battery' || sb.powerMode !== 'generator') continue;
      const cid = compId.get(sb.id);
      const motorsOnIsland = cid ? islandMotors.get(cid) : null;
      const noExternalPower = cid && !compHasNonGenSupply.get(cid) && !compHasBatteryCharge.get(cid);
      let isMechFeedback = false;
      if (motorsOnIsland && motorsOnIsland.size > 0 && noExternalPower) {
        const visited = new Set([sb.id]);
        const q = [{ id: sb.id, d: 0 }];
        let qh = 0;
        while (qh < q.length) {
          const cur = q[qh++];
          if (motorsOnIsland.has(cur.id)) {
            isMechFeedback = true;
            selfLoopMotors.add(cur.id);
          }
          if (cur.d >= 6) continue;
          const nbs = mechAdj.get(cur.id);
          if (!nbs) continue;
          for (let ni = 0; ni < nbs.length; ni++) {
            const nid = nbs[ni];
            if (!visited.has(nid)) {
              visited.add(nid);
              q.push({ id: nid, d: cur.d + 1 });
            }
          }
        }
      }
      if (isMechFeedback) {
        sb._selfLoopDecay = Math.max(0, (sb._selfLoopDecay ?? 1.0) * Math.exp(-1.85 * dt));
        if (sb._selfLoopDecay < 0.06) sb._selfLoopDecay = 0;
      } else {
        sb._selfLoopDecay = Math.min(1.0, (sb._selfLoopDecay ?? 1.0) + 1.5 * dt);
      }
    }

    // Damp voltage & apply reflected counter-drag on any unpowered self-feeding motor loop so it coasts cleanly to 0!
    for (const mid of selfLoopMotors) {
      const mb = bodyById.get(mid);
      if (!mb?.sb) continue;
      // Find lowest selfLoopDecay among generators on this motor's island
      let decay = 1.0;
      for (const b of bodyById.values()) {
        if (b.sb?.kind === 'battery' && b.sb.powerMode === 'generator') {
          if ((b.sb._selfLoopDecay ?? 1.0) < decay) decay = b.sb._selfLoopDecay;
        }
      }
      if (voltMap.has(mid)) voltMap.set(mid, (voltMap.get(mid) || 0) * decay);
      if (axleVoltMap.has(mid)) axleVoltMap.set(mid, (axleVoltMap.get(mid) || 0) * decay);
      if (!mb.isStatic) {
        Body.setAngularVelocity(mb, mb.angularVelocity * Math.exp(-2.2 * (1 - decay * 0.65) * dt));
      }
    }

    // Compute True Torque-Based Lenz Back-EMF Resistance (P_mech = P_elec / eta -> tau_Lenz independent of small gear inertia!)
    // Prevents tiny step-up generator gears from exploiting R^4 inertia to create perpetual motion!
    for (const b of bodyById.values()) {
      const sb = b.sb;
      if (sb.kind !== 'battery' || sb.powerMode !== 'generator') continue;
      const cid = compId.get(sb.id);
      const load = cid ? compLoad.get(cid) || 0 : 0;
      const motorLoopBoost =
        cid && (compMotorLoad.get(cid) || 0) > 0.01 && !compHasNonGenSupply.get(cid) ? 2.4 : 1.0;
      sb.genLoad = load;
      const resist = sb.genLoadResist ?? 1.0;
      if (resist > 0.001 && (sb.generatedVoltage || 0) >= 0.6 && Math.abs(b.angularVelocity) > 0.0005) {
        // Base electromagnetic load torque proportional to delivered electrical power (V * load)
        const vFactor = Math.max(0.5, (sb.generatedVoltage || 0) / 10);
        const effLoad = (0.04 + Math.min(12.0, load * 0.68 * vFactor * motorLoopBoost)) * resist;
        sb._lenzEffLoad = effLoad;
      } else {
        sb._lenzEffLoad = 0;
      }
    }
    // Cache bolted rotor reference once per 60Hz tick for fast zero-alloc 120Hz Lenz braking
    for (const b of bodyById.values()) {
      const sb = b.sb;
      if (sb.kind !== 'battery' || sb.powerMode !== 'generator') continue;
      let rotor = null;
      for (let ci = 0; ci < allConstraints.length; ci++) {
        const c = allConstraints[ci];
        if (c._sbRemoved || c.sb?.kind !== 'bolt') continue;
        const host = c.bodyA === b ? c.bodyB : c.bodyB === b ? c.bodyA : null;
        if (host && !host.isStatic && !host.sb?._removed) {
          rotor = host;
          break;
        }
      }
      sb._lenzRotor = rotor;
    }

    // 9. Write final voltages onto all bodies & wires, then drive actuators & Joule heating!
    for (const b of bodyById.values()) {
      const sb = b.sb;
      const v = sb.kind === 'relay' ? Math.max(sb.relayInputV || 0, sb.relayOutputV || 0) : voltMap.get(sb.id) || 0;
      sb.voltage = v;
      sb.axleVoltage = axleVoltMap.get(sb.id) || 0;

      // A. Electric Detonation of TNT / Bombs / Mines!
      if (sb.explosive && !sb._ignited && v >= 6.0) {
        this.vfx?.spawnElectricSpark(b.position.x, b.position.y, 1.1);
        this.sound?.playElectricZap(0.9, b.position.x, b.position.y);
        sim?.igniteExplosive(b, 0.04);
        continue;
      }

      // B. LED Lamp & Electric Nichrome Heater Coil (tGrid Joule heating!)
      if (sb.kind === 'lamp') {
        const targetLit = v >= 2.5 ? Math.min(1.5, v / 12) : 0;
        sb.litLevel = (sb.litLevel || 0) * 0.7 + targetLit * 0.3;
        sb.isFiring = v >= 2.5;
        if (sb.lampMode === 'heater' && v >= 3.0) {
          // Intense controlled Joule heating: 12V -> ~650°C, 24V -> ~1150°C, 36-48V -> melts steel (>1400°C)!
          const vRatio = v / 12;
          const capTemp = Math.min(1520, 220 + vRatio * 440);
          if ((sb.temp ?? 20) < capTemp) {
            const joules = 1250 * vRatio * vRatio * dt;
            addHeatAtWorld(b, b.position.x, b.position.y, joules, -220, capTemp);
          }
          if (v >= 24 && Math.random() < 0.08) {
            this.vfx?.spawnElectricSpark(b.position.x, b.position.y, 0.55);
          }
        }
      }

      // C. High-Voltage Overcurrent Joule Heating in Metal Conductors (>= 24V directly on body)
      //    Note: Wiring directly to an Axle Pin (port === 'pin') feeds sb.axleVoltage ONLY (sb.voltage stays 0)
      //    so axle-pin motor power NEVER overheats gears or metal beams!
      if (
        (sb.kind === 'metal' ||
          sb.kind === 'metalBall' ||
          sb.kind === 'gear' ||
          (sb.kind === 'polygon' && sb.polyMaterial === 'metal')) &&
        v >= 24
      ) {
        const excess = (v - 18) / 12; // 24V -> 0.5, 48V -> 2.5
        const targetCap = Math.min(1360, 120 + excess * 490);
        if ((sb.temp ?? 20) < targetCap) {
          const joules = 380 * excess * excess * dt;
          addHeatAtWorld(b, b.position.x, b.position.y, joules, -220, targetCap);
        }
        if (v >= 36 && Math.random() < 0.045) {
          this.vfx?.spawnElectricSpark(
            b.position.x + (Math.random() - 0.5) * (sb.w || 24),
            b.position.y + (Math.random() - 0.5) * (sb.h || 24),
            0.65
          );
          this.sound?.playElectricZap(0.45, b.position.x, b.position.y);
        }
      }

      // D. Electromagnet (attracts or repels ferrous/metallic bodies & moltenMetal when powered!)
      if (sb.kind === 'electromagnet') {
        const active = v >= 3.0;
        sb.isFiring = active;
        if (active) {
          this._applyElectromagnet(b, bodies, v, dt);
        }
      }
    }

    // Update wire energized visuals
    for (let i = 0; i < this.wires.length; i++) {
      const w = this.wires[i];
      const sbA = w.bodyA.sb;
      const sbB = w.bodyB.sb;
      const openSwitch =
        (sbA.kind === 'switch' && !sbA.switchOn) || (sbB.kind === 'switch' && !sbB.switchOn);
      if (openSwitch) {
        w.voltage = 0;
        w.active = false;
        continue;
      }
      const vA =
        w.portA === 'pin'
          ? sbA.axleVoltage || 0
          : sbA.kind === 'relay'
          ? w.portA === 'out'
            ? sbA.relayOutputV || 0
            : sbA.relayInputV || 0
          : sbA.voltage || 0;
      const vB =
        w.portB === 'pin'
          ? sbB.axleVoltage || 0
          : sbB.kind === 'relay'
          ? w.portB === 'out'
            ? sbB.relayOutputV || 0
            : sbB.relayInputV || 0
          : sbB.voltage || 0;
      w.voltage = Math.max(vA, vB);
      w.active = w.voltage >= 2.5;
    }
  }

  _applyGeneratorLenz120Hz(allBodies, dt120) {
    for (let i = 0; i < allBodies.length; i++) {
      const b = allBodies[i];
      const sb = b.sb;
      if (!sb || sb._removed || sb.kind !== 'battery' || sb.powerMode !== 'generator') continue;
      const effLoad = sb._lenzEffLoad || 0;
      if (effLoad <= 0.001) continue;
      const rotor = sb._lenzRotor && !sb._lenzRotor.sb?._removed ? sb._lenzRotor : null;
      // Scale angular braking inversely with rotor inertia so tiny step-up gears feel true heavy electromagnetic torque!
      const refInertia = Math.max(800, rotor ? rotor.inertia || 8000 : b.inertia || 2000);
      const inertiaScale = Math.max(0.55, Math.min(5.5, Math.pow(36000 / refInertia, 0.55)));
      const brakeFactor = Math.exp(-effLoad * 2.15 * inertiaScale * dt120);
      if (!b.isStatic) {
        Body.setAngularVelocity(b, b.angularVelocity * brakeFactor);
      }
      if (rotor && !rotor.isStatic) {
        Body.setAngularVelocity(rotor, rotor.angularVelocity * brakeFactor);
      }
    }
  }

  _stepArcDischarges(bodyById, voltMap, seedVoltage, propagate, allBodies, waterPts, dt) {
    this.activeArcs.length = 0;
    const emitters = [];
    for (const b of bodyById.values()) {
      const sb = b.sb;
      if (!sb.conductive) continue;
      // Only exposed metallic conductors (metal blocks, balls, gears, metal polygons, coils, electromagnets, etc.)
      // emit open-air arcs; insulated DC power supplies, storage batteries, switches, relays, LEDs, fans, and sensors
      // NEVER arc directly out of their housing!
      const v = voltMap.get(sb.id) || 0;
      if (v < 30.0) continue;
      const isBareElectrode =
        sb.kind === 'metal' ||
        sb.kind === 'metalBall' ||
        sb.kind === 'gear' ||
        (sb.kind === 'polygon' && sb.polyMaterial === 'metal') ||
        sb.kind === 'electromagnet' ||
        sb.kind === 'piston' ||
        sb.kind === 'pistonHead' ||
        sb.kind === 'carBody' ||
        sb.kind === 'thruster' ||
        (sb.kind === 'lamp' && sb.lampMode === 'heater');
      if (isBareElectrode) emitters.push({ body: b, v });
    }
    if (emitters.length === 0) return;

    // Build quick lookup of directly wired body pairs so wired endpoints never false-arc
    const wiredPairs = new Set();
    for (let i = 0; i < this.wires.length; i++) {
      const w = this.wires[i];
      const idA = w.bodyA?.sb?.id;
      const idB = w.bodyB?.sb?.id;
      if (idA && idB) {
        wiredPairs.add(idA < idB ? `${idA}:${idB}` : `${idB}:${idA}`);
      }
    }

    // Snapshot pre-arc voltages so arc bridging in the same step doesn't silence adjacent electrodes
    const preVolt = new Map(voltMap);
    const struckPairs = new Set();
    let bridgedAny = false;
    const MAX_ARCS = 10;

    for (let ei = 0; ei < emitters.length && this.activeArcs.length < MAX_ARCS; ei++) {
      const { body: a, v: vA } = emitters[ei];
      const idA = a.sb.id;
      const maxGap = Math.min(185, 32 + (vA - 30) * 3.6);
      const bndA = a.bounds;

      let bestTarget = null;
      let bestGap = maxGap;
      let bestPtA = null;
      let bestPtB = null;

      for (const b of bodyById.values()) {
        if (b === a) continue;
        const sbB = b.sb;
        if (!sbB.conductive && !sbB.explosive) continue;
        if (
          sbB.kind === 'switch' ||
          sbB.kind === 'relay' ||
          sbB.kind === 'photoSensor' ||
          (sbB.kind === 'battery' && sbB.powerMode !== 'generator')
        ) {
          continue;
        }
        const vB = preVolt.get(sbB.id) || 0;
        if (vA - vB < 24.0) continue;

        const pairKey = idA < sbB.id ? `${idA}:${sbB.id}` : `${sbB.id}:${idA}`;
        if (wiredPairs.has(pairKey) || struckPairs.has(pairKey)) continue;
        if (a.collisionFilter?.sbIgnore?.has(sbB.id)) continue;

        // Fast AABB rejection before exact closest-edge calculation
        const bndB = b.bounds;
        const dxBox = Math.max(0, bndA.min.x - bndB.max.x, bndB.min.x - bndA.max.x);
        const dyBox = Math.max(0, bndA.min.y - bndB.max.y, bndB.min.y - bndA.max.y);
        if (dxBox * dxBox + dyBox * dyBox > bestGap * bestGap) continue;

        // 2-pass closest surface point refinement -> exact facing edge-to-edge gap!
        let ptB = closestPointOnBody(b, a.position);
        const ptA = closestPointOnBody(a, ptB);
        ptB = closestPointOnBody(b, ptA);
        const gap = Math.hypot(ptB.x - ptA.x, ptB.y - ptA.y);
        if (gap >= 2.0 && gap <= bestGap) {
          bestGap = gap;
          bestTarget = b;
          bestPtA = ptA;
          bestPtB = ptB;
        }
      }

      if (bestTarget) {
        const idB = bestTarget.sb.id;
        struckPairs.add(idA < idB ? `${idA}:${idB}` : `${idB}:${idA}`);
        const intensity = Math.min(1.6, 0.55 + (vA - 24) / 36);
        this.activeArcs.push({
          x1: bestPtA.x,
          y1: bestPtA.y,
          x2: bestPtB.x,
          y2: bestPtB.y,
          voltage: vA,
          intensity,
        });

        // Bridge current across the plasma arc (powers wireless spark-gap loads & triggers explosives!)
        const bridgedV = vA * 0.84;
        if (bridgedV > (voltMap.get(idB) || 0) + 0.3) {
          seedVoltage(idB, bridgedV);
          bridgedAny = true;
        }

        // Intense localized arc-plasma heating at BOTH strike spots (enables real arc welding / local metal melting!)
        const arcPower = Math.max(0.5, (vA - 22) / 24);
        const capTemp = Math.min(1560, 720 + vA * 12);
        if (a.sb.tGrid) addHeatAtWorld(a, bestPtA.x, bestPtA.y, 1100 * arcPower * dt, -220, capTemp);
        if (bestTarget.sb.tGrid) addHeatAtWorld(bestTarget, bestPtB.x, bestPtB.y, 1450 * arcPower * dt, -220, capTemp);

        // Heat / ignite / detonate any intervening body sitting directly inside the plasma arc path!
        const minX = Math.min(bestPtA.x, bestPtB.x) - 24;
        const maxX = Math.max(bestPtA.x, bestPtB.x) + 24;
        const minY = Math.min(bestPtA.y, bestPtB.y) - 24;
        const maxY = Math.max(bestPtA.y, bestPtB.y) + 24;
        for (let k = 0; k < allBodies.length; k++) {
          const mid = allBodies[k];
          if (mid === a || mid === bestTarget || !mid.sb || mid.sb._removed || mid.sb.isBoundary || mid.isSensor) continue;
          const mb = mid.bounds;
          if (mb.max.x < minX || mb.min.x > maxX || mb.max.y < minY || mb.min.y > maxY) continue;
          const approxR = mid.sb.radius || Math.max(mid.sb.w || 28, mid.sb.h || 28) * 0.45;
          if (distPointToSeg(mid.position.x, mid.position.y, bestPtA.x, bestPtA.y, bestPtB.x, bestPtB.y) <= approxR + 6) {
            if (mid.sb.tGrid) addHeatAtWorld(mid, mid.position.x, mid.position.y, 1650 * arcPower * dt, -220, capTemp);
          }
        }

        if (Math.random() < 0.28) {
          this.vfx?.spawnElectricSpark(bestPtB.x, bestPtB.y, intensity * 0.75);
        }
        if (Math.random() < 0.35) {
          const mx = (bestPtA.x + bestPtB.x) * 0.5;
          const my = (bestPtA.y + bestPtB.y) * 0.5;
          this.sound?.playElectricZap(Math.min(1.0, intensity * 0.65), mx, my);
        }
        continue;
      }

      // Secondary: High-voltage air-gap strike onto a nearby lower-voltage conductive fluid pool (>= 36V)!
      if (vA >= 36.0 && waterPts && waterPts.length > 0) {
        const wMaxGap = maxGap * 0.72;
        let bestDrop = null;
        let bestWDist = wMaxGap;
        let bestWAnchor = null;
        for (let wi = 0; wi < waterPts.length; wi++) {
          const p = waterPts[wi];
          if (p.type === 'oil') continue; // Oil is an electrical insulator!
          if ((p.voltage || 0) > vA - 24.0) continue;
          const dxB = Math.max(0, bndA.min.x - p.x, p.x - bndA.max.x);
          const dyB = Math.max(0, bndA.min.y - p.y, p.y - bndA.max.y);
          if (dxB * dxB + dyB * dyB > bestWDist * bestWDist) continue;
          const ptA = closestPointOnBody(a, p);
          const g = Math.hypot(p.x - ptA.x, p.y - ptA.y);
          if (g >= 4.0 && g <= bestWDist) {
            bestWDist = g;
            bestDrop = p;
            bestWAnchor = ptA;
          }
        }
        if (bestDrop && bestWAnchor) {
          const intensity = Math.min(1.4, 0.5 + (vA - 30) / 36);
          this.activeArcs.push({
            x1: bestWAnchor.x,
            y1: bestWAnchor.y,
            x2: bestDrop.x,
            y2: bestDrop.y,
            voltage: vA,
            intensity,
          });
          bestDrop.voltage = Math.max(bestDrop.voltage || 0, vA * 0.8);
          if (bestDrop.type !== 'moltenMetal' && bestDrop.type !== 'magma') {
            bestDrop.temp = Math.min(112, (bestDrop.temp ?? 20) + 180 * intensity * dt);
          }
          // High-voltage arc strike also ignites any adjacent flammable oil slick!
          sim.water?.igniteOilInRadius(bestDrop.x, bestDrop.y, 46, 260);
          if (Math.random() < 0.25) {
            this.vfx?.spawnElectricSpark(bestDrop.x, bestDrop.y, intensity * 0.7);
            this.sound?.playElectricZap(intensity * 0.55, bestDrop.x, bestDrop.y);
          }
        }
      }
    }

    if (bridgedAny) {
      propagate();
    }
  }

  _applyElectromagnet(mag, bodies, voltage, dt) {
    const sb = mag.sb;
    const range = sb.magnetRange ?? 260;
    const strength = (sb.magnetPower ?? 1.25) * Math.min(2.6, Math.max(0.45, voltage / 12));
    const dirSign = sb.magnetMode === 'repel' ? -1 : 1;
    const mx = mag.position.x;
    const my = mag.position.y;

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b === mag || b.isStatic || b.isSensor || !b.sb || b.sb._removed || b.sb.isBoundary) continue;
      if (!FERROUS_KINDS.has(b.sb.kind) && b.sb.material !== 'metal' && b.sb.material !== 'gear') continue;

      const dx = mx - b.position.x;
      const dy = my - b.position.y;
      const dist = Math.hypot(dx, dy);
      if (dist > range || dist < 12) continue;

      const falloff = 1 - dist / range;
      const nx = (dx / dist) * dirSign;
      const ny = (dy / dist) * dirSign;
      // Matter.js 0.20 body.velocity is normalized to 60Hz baseDelta (1G ≈ 1000 px/s² -> dv_60Hz = 0.2778)
      const accel = 2400 * strength * (0.35 + 0.65 * falloff * falloff);
      const dv = (accel * dt) / 60;
      Body.setVelocity(b, {
        x: b.velocity.x + nx * dv,
        y: b.velocity.y + ny * dv,
      });
      // Slight magnetic damping when held close to coil so metal balls don't orbit endlessly
      if (dirSign > 0 && dist < 72) {
        Body.setVelocity(b, { x: b.velocity.x * 0.92, y: b.velocity.y * 0.92 });
      }
      // Subtle Newton reaction onto dynamic magnet (e.g. crane arm)
      if (!mag.isStatic) {
        const ratio = Math.min(0.6, b.mass / Math.max(0.5, mag.mass));
        Body.setVelocity(mag, {
          x: mag.velocity.x - nx * dv * ratio * 0.35,
          y: mag.velocity.y - ny * dv * ratio * 0.35,
        });
      }
    }

    // Also pull/push moltenMetal SPH fluid droplets!
    const pts = this.water?.particles;
    if (pts && pts.length > 0) {
      const rSq = range * range;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (p.type !== 'moltenMetal') continue;
        const dx = mx - p.x;
        const dy = my - p.y;
        const dSq = dx * dx + dy * dy;
        if (dSq > rSq || dSq < 64) continue;
        const d = Math.sqrt(dSq);
        const f = (1 - d / range) * 1400 * strength * dt * dirSign;
        p.vx += (dx / d) * f;
        p.vy += (dy / d) * f;
      }
    }
  }

  _updatePistons(dt120) {
    const constraints = Composite.allConstraints(this.world);
    for (let i = 0; i < constraints.length; i++) {
      const c = constraints[i];
      if (c._sbRemoved || c.sb?.kind !== 'pistonRod') continue;
      const base = c.bodyA;
      const head = c.bodyB;
      if (!base?.sb || !head?.sb || base.sb._removed || head.sb._removed) continue;

      const sb = base.sb;
      const v = sb.voltage || 0;
      const powered = v >= 3.0;
      sb.isFiring = powered;

      const stroke = sb.pistonStroke ?? 100;
      const baseSpeed = sb.pistonSpeed ?? 210;
      const effSpeed = powered ? baseSpeed * Math.min(2.2, Math.max(0.55, v / 12)) : baseSpeed * 0.85;
      const targetExt = powered ? stroke : 0;
      const curExt = sb.pistonExt ?? 0;
      const maxStep = effSpeed * dt120;
      let nextExt = curExt;
      if (targetExt > curExt) nextExt = Math.min(targetExt, curExt + maxStep);
      else if (targetExt < curExt) nextExt = Math.max(targetExt, curExt - maxStep);
      sb.pistonExt = nextExt;

      const restDist = (sb.w || 60) * 0.5 + (head.sb.w || 16) * 0.5 + 4;
      const desiredDist = restDist + nextExt;
      c.length = desiredDist;

      const dirX = Math.cos(base.angle);
      const dirY = Math.sin(base.angle);
      const targetX = base.position.x + dirX * desiredDist;
      const targetY = base.position.y + dirY * desiredDist;

      const errX = targetX - head.position.x;
      const errY = targetY - head.position.y;
      const axialErr = errX * dirX + errY * dirY;
      const latX = errX - dirX * axialErr;
      const latY = errY - dirY * axialErr;

      // Clamp push speed so piston exerts strong smooth force without tunneling through heavy blocks
      const maxPushStep = 6.5; // ~780 px/s max at 120Hz
      const clampedAxial = Math.max(-maxPushStep, Math.min(maxPushStep, axialErr * 0.55));
      const baseVx = base.isStatic ? 0 : base.velocity.x;
      const baseVy = base.isStatic ? 0 : base.velocity.y;

      Body.setVelocity(head, {
        x: baseVx + dirX * clampedAxial + latX * 0.42,
        y: baseVy + dirY * clampedAxial + latY * 0.42,
      });
      // Lock head alignment cleanly to cylinder axis
      Body.setAngle(head, base.angle);
      Body.setAngularVelocity(head, base.isStatic ? 0 : base.angularVelocity);

      // Snap out extreme lateral drift softly so rod never separates from cylinder
      if (Math.hypot(latX, latY) > 2.0) {
        Body.setPosition(head, {
          x: head.position.x + latX * 0.5,
          y: head.position.y + latY * 0.5,
        });
      }
      // Gentle Newton recoil on dynamic bolt-mounted pistons when pushing against obstacles
      if (!base.isStatic && Math.abs(axialErr) > 3.0) {
        const recoil = Math.max(-1.6, Math.min(1.6, axialErr * 0.08));
        Body.setVelocity(base, {
          x: base.velocity.x - dirX * recoil,
          y: base.velocity.y - dirY * recoil,
        });
      }
    }
  }
}
