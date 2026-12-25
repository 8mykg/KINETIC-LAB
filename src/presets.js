// Blank workspace (default) + optional sample contraptions

import {
  STEP_SCALE,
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
  createThermalEmitter,
  createSpawner,
  createThruster,
  createRagdoll,
  createCar,
  createWall,
  createRopeConstraint,
  createSpringConstraint,
  createBoltConstraint,
  createBattery,
  createSwitch,
  createRelay,
  createElectromagnet,
  createPiston,
  createLamp,
  createFan,
} from './entities.js';

const { Composite, Body } = window.Matter;

export const PRESETS = [
  { id: 'empty', name: '新規キャンバス（まっさら）', desc: 'ゼロから自由に設計・実験する' },
  { id: 'fluid_lab', name: 'サンプル: 多相流体＆化学反応ラボ', desc: '水＋油の密度分離＆F着火炎上・マグマ水冷→火山岩凝固・耐酸ガラス槽の酸腐食実験' },
  { id: 'optics_lab', name: 'サンプル: 光学プリズム＆レーザー迷路', desc: '白色レーザーの7色虹分光・ハーフミラー分岐・鏡面リレー光発電＆遮断警報センサー' },
  { id: 'wind_lab', name: 'サンプル: 風力発電＆空力ラボ', desc: 'F電動ファン風力発電→蓄電池・上昇気流風洞（翼/ボール浮遊 vs 鉄球）・水しぶき＆吸引ファン' },
  { id: 'electric_lab', name: 'サンプル: 電気回路＆電磁石ラボ', desc: '水車発電＋蓄電池レーザー・感圧→遅延リレー→ピストン・K電磁石・H電熱水沸騰' },
  { id: 'thermal_lab', name: 'サンプル: 1000℃鉄球＆溶融鉄ラボ', desc: '赤熱鉄球の氷融解・Fバーナー延焼＆鉄棒伝導・M鉄融解＆再凝固・C冷却氷結（Tサーモ）' },
  { id: 'rc_arena', name: 'サンプル: 操縦ロケット＆武装カー', desc: '矢印キー走行・↑ブースト・Wロケット・X砲撃・Bリモコン爆破' },
  { id: 'water_wheel', name: 'サンプル: 水槽＆水車テスト', desc: '水で回る水車、浮く木箱、沈む鉄球の実験場' },
  { id: 'domino_tnt', name: 'サンプル: ドミノ＆TNT連鎖', desc: '鉄球がドミノを倒して地雷・TNTタワーを連鎖爆破' },
  { id: 'gear_factory', name: 'サンプル: 歯車＆コンベア工場', desc: '歯車（モーター軸）とベルトの無限カラクリ' },
  { id: 'laser_fortress', name: 'サンプル: レーザー要塞 vs ガラス城', desc: 'レーザー焼灼＆爆破テスト' },
  { id: 'ragdoll_park', name: 'サンプル: スタント＆バネ実験場', desc: '車両・バウンサー・バネ吊り台・爆弾' },
];

export function loadPreset(world, presetId, arenaW, arenaH, water = null, electric = null, wind = null) {
  const floorY = arenaH - 28;
  const cx = arenaW / 2;

  if (presetId === 'empty') {
    return;
  }

  if (presetId === 'fluid_lab') {
    // Helper to build a sturdy leakproof open-top Acid-Proof Glass Lab Tank (22px thick overlapping corners)
    const addGlassTank = (tx, tw, th) => {
      const wallT = 22;
      const left = createGlassPane(tx - tw / 2, floorY - th / 2 - 4, wallT, th + 8, { isStatic: true, destructible: false });
      const right = createGlassPane(tx + tw / 2, floorY - th / 2 - 4, wallT, th + 8, { isStatic: true, destructible: false });
      const bottom = createGlassPane(tx, floorY - 10, tw + wallT, 20, { isStatic: true, destructible: false });
      Composite.add(world, [left, right, bottom]);
    };

    // 1. Left Tank: Water + Oil Density Layer Stratification & F-Key Oil Surface Ignition!
    const lx = cx - 350;
    addGlassTank(lx, 230, 230);
    const oilBurner = createThermalEmitter(lx - 65, floorY - 268, 0.95, {
      isStatic: true,
      mode: 'burner',
      power: 1.5,
      keyActivate: 'KeyF',
    });
    const oilFloater = createWoodBox(lx + 18, floorY - 165, 42, 42);
    Composite.add(world, [oilBurner, oilFloater]);
    if (water) {
      for (let row = 0; row < 6; row++) {
        for (let col = 0; col < 16; col++) {
          water.spawnDrop(lx - 90 + col * 12, floorY - 28 - row * 12, 0, 0, 6, { type: 'water' });
        }
      }
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 15; col++) {
          water.spawnDrop(lx - 84 + col * 12, floorY - 104 - row * 12, 0, 0, 6, { type: 'oil' });
        }
      }
    }

    // 2. Center Tank: Glowing Magma Pool + W-Key Water Quench Spawner (solidifies into Volcanic Rock!) & M-Key Magma Spawner
    const mx = cx;
    addGlassTank(mx, 230, 230);
    const quenchSpawner = createSpawner(mx - 45, floorY - 295, 'water', 0.2, Math.PI / 2, {
      isStatic: true,
      launchSpeed: 210,
      waterAmount: 3,
      waterRadius: 6,
      keyActivate: 'KeyW',
    });
    const magmaSpawner = createSpawner(mx + 48, floorY - 295, 'magma', 0.24, Math.PI / 2, {
      isStatic: true,
      launchSpeed: 180,
      waterAmount: 2,
      waterRadius: 6,
      keyActivate: 'KeyM',
    });
    Composite.add(world, [quenchSpawner, magmaSpawner]);
    if (water) {
      for (let row = 0; row < 6; row++) {
        for (let col = 0; col < 16; col++) {
          water.spawnDrop(mx - 90 + col * 12, floorY - 28 - row * 13, 0, 0, 6.5, { type: 'magma' });
        }
      }
    }

    // 3. Right Tank: Acid-Proof Glass Vat filled with Deep Corrosive Acid + Wood & Metal Samples Dissolving!
    const rx = cx + 350;
    addGlassTank(rx, 230, 230);
    const victimWood = createWoodBox(rx - 40, floorY - 195, 40, 40);
    const victimMetal = createMetalBlock(rx + 40, floorY - 215, 38, 38);
    Composite.add(world, [victimWood, victimMetal]);
    if (water) {
      for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 16; col++) {
          water.spawnDrop(rx - 90 + col * 12, floorY - 28 - row * 12, 0, 0, 6, { type: 'acid' });
        }
      }
    }
    return;
  }

  if (presetId === 'optics_lab') {
    // 1. Center-Left: White Laser -> Crystal Prism 7-Color Rainbow Dispersion!
    const whiteLaser = createLaserEmitter(cx - 430, floorY - 350, -0.06, {
      isStatic: true,
      laserColor: 'white',
      laserPower: 1.0,
    });
    const mainPrism = createPrism(cx - 190, floorY - 340, 82, 0, {
      isStatic: true,
      refractiveIndex: 1.54,
      dispersion: 1.3,
    });
    // Backstop wall & angled mirror catching part of the rainbow spectrum
    const rainbowMirror = createMirror(cx + 120, floorY - 210, 145, 14, -0.52, {
      isStatic: true,
      mirrorMode: 'mirror',
    });

    // 2. Upper-Right: Cyan Laser -> 45° Half-Mirror Splitter -> Mirror Periscope -> PhotoSensor powering Electric Gear + LEDs!
    const cyanLaser = createLaserEmitter(cx + 20, floorY - 530, 0, {
      isStatic: true,
      laserColor: 'cyan',
      laserPower: 0.75,
    });
    const halfMirror = createMirror(cx + 225, floorY - 530, 110, 14, Math.PI / 4, {
      isStatic: true,
      mirrorMode: 'splitter',
      reflectivity: 0.5,
    });
    const cornerMirror = createMirror(cx + 425, floorY - 530, 110, 14, Math.PI / 4, {
      isStatic: true,
      mirrorMode: 'mirror',
    });
    const lowerMirror = createMirror(cx + 225, floorY - 360, 110, 14, Math.PI / 4, {
      isStatic: true,
      mirrorMode: 'mirror',
    });

    const sensRight = createPhotoSensor(cx + 425, floorY - 320, 0, {
      isStatic: true,
      sensorTrigger: 'lit',
      voltageOut: 18,
    });
    const sensMid = createPhotoSensor(cx + 40, floorY - 360, 0, {
      isStatic: true,
      sensorTrigger: 'lit',
      voltageOut: 14,
    });
    const ledRight = createLamp(cx + 495, floorY - 320, 0, {
      lampMode: 'led',
      lampColor: '#06b6d4',
      isStatic: true,
    });
    const ledMid = createLamp(cx + 40, floorY - 425, 0, {
      lampMode: 'led',
      lampColor: '#22c55e',
      isStatic: true,
    });
    const optGear = createGear(world, cx + 425, floorY - 175, 58, 12, 4.2, {
      mountType: 'pin',
      electricControlled: true,
    });

    // 3. Lower-Left: Safe 0.2x Red Laser Tripwire (遮断で出力!) + Movable Box to test breaking the beam
    const tripLaser = createLaserEmitter(cx - 430, floorY - 82, 0, {
      isStatic: true,
      laserColor: 'red',
      laserPower: 0.2,
    });
    const tripSensor = createPhotoSensor(cx - 100, floorY - 82, 0, {
      isStatic: true,
      sensorTrigger: 'blocked',
      voltageOut: 18,
    });
    const alarmLed = createLamp(cx - 100, floorY - 150, 0, {
      lampMode: 'led',
      lampColor: '#ff2e63',
      isStatic: true,
    });
    const testCrate = createWoodBox(cx - 265, floorY - 26, 50, 50);

    Composite.add(world, [
      whiteLaser,
      mainPrism,
      rainbowMirror,
      cyanLaser,
      halfMirror,
      cornerMirror,
      lowerMirror,
      sensRight,
      sensMid,
      ledRight,
      ledMid,
      tripLaser,
      tripSensor,
      alarmLed,
      testCrate,
    ]);

    if (electric) {
      electric.addWire(sensRight, sensRight.position, ledRight, ledRight.position);
      electric.addWire(sensRight, sensRight.position, optGear.body, optGear.body.position, { portB: 'pin' });
      electric.addWire(sensMid, sensMid.position, ledMid, ledMid.position);
      electric.addWire(tripSensor, tripSensor.position, alarmLed, alarmLed.position);
    }
    return;
  }

  if (presetId === 'wind_lab') {
    if (wind) {
      wind.speed = 140;
      wind.angleDeg = 0;
      wind.turbulence = 0.25;
      wind.airDragEnabled = true;
      wind.airDragStrength = 1.0;
    }

    // 1. Left Station: Electric Wind Turbine! F-key 24V Fan spins a 16-tooth Generator Gear -> charges Storage Battery + Cyan LED!
    const lx = cx - 350;
    const bat24 = createBattery(world, lx - 165, floorY - 220, 0, { powerMode: 'battery', voltageOut: 24, isStatic: true });
    const fanSw = createSwitch(lx - 90, floorY - 220, 0, { switchMode: 'key', switchOn: true, keyActivate: 'KeyF', isStatic: true });
    const windFan = createFan(lx - 130, floorY - 190, 0, {
      fanMode: 'blow',
      fanPower: 1150,
      fanRange: 420,
      fanWidth: 100,
      isStatic: true,
    });
    windFan.sb.electricControlled = true;

    const turbine = createGear(world, lx + 48, floorY - 135, 72, 16, 0, {
      mountType: 'generator',
      genLoadResist: 0.45,
    });
    const stoBat = createBattery(world, lx + 165, floorY - 210, 0, {
      powerMode: 'storage',
      voltageOut: 12,
      charge: 15,
      chargeCapacity: 100,
      isStatic: true,
    });
    const windLed = createLamp(lx + 165, floorY - 140, 0, { lampMode: 'led', lampColor: '#38bdf8', isStatic: true });
    Composite.add(world, [fanSw, windFan, windLed]);
    if (electric) {
      electric.addWire(bat24, bat24.position, fanSw, fanSw.position);
      electric.addWire(fanSw, fanSw.position, windFan, windFan.position);
      electric.addWire(turbine.generator, turbine.generator.position, stoBat, stoBat.position);
      electric.addWire(stoBat, stoBat.position, windLed, windLed.position);
    }

    // 2. Center Station: Vertical Updraft Wind Tunnel! Floats light glider plank, elastic ball & wood cube while heavy iron ball stays grounded!
    const mx = cx + 30;
    const ductL = createWall(mx - 105, floorY - 170, 14, 340, 0);
    const ductR = createWall(mx + 105, floorY - 170, 14, 340, 0);
    const upFanL = createFan(mx - 46, floorY - 20, -Math.PI / 2, {
      fanMode: 'blow',
      fanPower: 1380,
      fanRange: 500,
      fanWidth: 88,
      isStatic: true,
    });
    const upFanR = createFan(mx + 46, floorY - 20, -Math.PI / 2, {
      fanMode: 'blow',
      fanPower: 1380,
      fanRange: 500,
      fanWidth: 88,
      isStatic: true,
    });
    const glider = createWoodBox(mx, floorY - 190, 108, 12, { angle: -0.2 });
    const floatBall = createSuperBall(mx - 46, floorY - 115, 20);
    const floatWood = createWoodBox(mx + 46, floorY - 115, 36, 36);
    const heavyIron = createHeavyBall(mx, floorY - 70, 22);
    Composite.add(world, [ductL, ductR, upFanL, upFanR, glider, floatBall, floatWood, heavyIron]);

    // 3. Right Station: Crosswind Water Curtain + Purple Suction Fan Vacuum!
    const rx = cx + 355;
    const faucet = createSpawner(rx - 95, floorY - 295, 'water', 0.11, Math.PI / 2, {
      isStatic: true,
      launchSpeed: 210,
      waterAmount: 3,
    });
    const sprayFan = createFan(rx - 175, floorY - 185, -0.08, {
      fanMode: 'blow',
      fanPower: 980,
      fanRange: 340,
      fanWidth: 100,
      isStatic: true,
    });
    const catchL = createWall(rx - 20, floorY - 40, 14, 80, 0);
    const catchR = createWall(rx + 150, floorY - 40, 14, 80, 0);
    const vacFan = createFan(rx + 185, floorY - 210, Math.PI, {
      fanMode: 'suck',
      fanPower: 1080,
      fanRange: 340,
      fanWidth: 112,
      fanOpenBack: true,
      isStatic: true,
    });
    const lightCube1 = createWoodBox(rx + 40, floorY - 220, 28, 28);
    const lightCube2 = createWoodBox(rx + 85, floorY - 185, 28, 28);
    Composite.add(world, [faucet, sprayFan, catchL, catchR, vacFan, lightCube1, lightCube2]);
    return;
  }

  if (presetId === 'electric_lab') {
    // 1. Left Station: Hydroelectric Generator Gear -> Rechargeable Storage Battery -> LED + Electric Laser!
    const lx = cx - 355;
    const genGear = createGear(world, lx, floorY - 125, 62, 14, 0, {
      mountType: 'generator',
      genLoadResist: 0.75,
    });
    const gen = genGear.generator;
    const faucet = createSpawner(lx - 42, floorY - 265, 'water', 0.11, Math.PI / 2, {
      isStatic: true,
      launchSpeed: 290,
      waterAmount: 3,
    });
    const storageBat = createBattery(world, lx + 108, floorY - 245, 0, {
      powerMode: 'storage',
      voltageOut: 12,
      charge: 25,
      chargeCapacity: 100,
      isStatic: true,
    });
    const hydroLed = createLamp(lx + 108, floorY - 184, 0, { lampMode: 'led', lampColor: '#38bdf8' });
    const hydroLaser = createLaserEmitter(lx + 108, floorY - 125, 0, { isStatic: true, laserActive: true });
    hydroLaser.sb.electricControlled = true;
    const glassTarget = createGlassPane(lx + 195, floorY - 110, 18, 120);
    const hydroCurb = createWall(lx + 215, floorY - 28, 14, 56, 0);
    Composite.add(world, [faucet, hydroLed, hydroLaser, glassTarget, hydroCurb]);
    if (electric) {
      electric.addWire(gen, gen.position, storageBat, storageBat.position);
      electric.addWire(storageBat, storageBat.position, hydroLed, hydroLed.position);
      electric.addWire(hydroLed, hydroLed.position, hydroLaser, hydroLaser.position);
    }

    // 2. Center Station: Pressure Switch -> 1.2s Delay Relay -> Electric Piston Launcher & Amber LED!
    const mx = cx + 10;
    const bat12 = createBattery(world, mx - 110, floorY - 30, 0, { powerMode: 'battery', voltageOut: 12, isStatic: true });
    const pSwitch = createSwitch(mx - 20, floorY - 12, 0, { switchMode: 'pressure', isStatic: true });
    const dropWeight = createMetalBlock(mx - 20, floorY - 175, 34, 34);
    const delayRelay = createRelay(mx + 65, floorY - 95, 0, { relayMode: 'delayOn', relayDelay: 1.2, isStatic: true });
    const piston = createPiston(world, mx + 60, floorY - 26, -Math.PI / 2, { pistonStroke: 105, pistonSpeed: 280, isStatic: true });
    const payload = createWoodBox(mx + 60, floorY - 115, 42, 42);
    const relayLed = createLamp(mx + 140, floorY - 95, 0, { lampMode: 'led', lampColor: '#fbbf24' });
    Composite.add(world, [pSwitch, dropWeight, delayRelay, payload, relayLed]);
    if (electric) {
      electric.addWire(bat12, bat12.position, pSwitch, pSwitch.position);
      electric.addWire(pSwitch, pSwitch.position, delayRelay, { x: delayRelay.position.x - 20, y: delayRelay.position.y });
      electric.addWire(delayRelay, { x: delayRelay.position.x + 20, y: delayRelay.position.y }, piston.base, piston.base.position);
      electric.addWire(delayRelay, { x: delayRelay.position.x + 20, y: delayRelay.position.y }, relayLed, relayLed.position);
    }

    // 3. Right Station: K-Key Electromagnet (lifts iron balls, leaves wood!) + H-Key 36V Electric Heater / Water Pool!
    const rx = cx + 330;
    const batMag = createBattery(world, rx - 95, floorY - 245, 0, { powerMode: 'battery', voltageOut: 24, isStatic: true });
    const magSw = createSwitch(rx - 20, floorY - 245, 0, { switchMode: 'key', switchOn: true, keyActivate: 'KeyK', isStatic: true });
    const magnet = createElectromagnet(rx + 65, floorY - 235, 0, { magnetMode: 'attract', magnetPower: 1.45, magnetRange: 270, isStatic: true });
    const iron1 = createHeavyBall(rx + 35, floorY - 26, 18);
    const iron2 = createHeavyBall(rx + 92, floorY - 26, 18);
    const woodDecoy = createWoodBox(rx + 65, floorY - 26, 38, 38);

    // Mini water tank + 36V Electric Heater (H key toggles key-only switch -> boils & sparks water!)
    const tx = rx + 215;
    const tankL = createWall(tx - 65, floorY - 52, 16, 104, 0);
    const tankR = createWall(tx + 65, floorY - 52, 16, 104, 0);
    const bat36 = createBattery(world, tx - 40, floorY - 175, 0, { powerMode: 'battery', voltageOut: 36, isStatic: true });
    const heatSw = createSwitch(tx + 35, floorY - 175, 0, { switchMode: 'key', switchOn: false, keyActivate: 'KeyH', isStatic: true });
    const heater = createLamp(tx, floorY - 34, 0, { lampMode: 'heater', isStatic: true });
    Composite.add(world, [magSw, magnet, iron1, iron2, woodDecoy, tankL, tankR, heatSw, heater]);

    if (electric) {
      electric.addWire(batMag, batMag.position, magSw, magSw.position);
      electric.addWire(magSw, magSw.position, magnet, magnet.position);
      electric.addWire(bat36, bat36.position, heatSw, heatSw.position);
      electric.addWire(heatSw, heatSw.position, heater, heater.position);
    }
    if (water) {
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 7; col++) {
          water.spawnDrop(tx - 42 + col * 14 + (row % 2) * 5, floorY - 18 - row * 14, 0, 0, 6);
        }
      }
    }
    return;
  }

  if (presetId === 'thermal_lab') {
    // 1. Left Station: 1050°C Incandescent Red-Hot Steel Ball dropping onto an Ice Tower inside a Water Basin!
    const lx = cx - 335;
    Composite.add(world, [
      createWall(lx - 115, floorY - 78, 18, 156, 0),
      createWall(lx + 115, floorY - 78, 18, 156, 0),
      createIceBlock(lx, floorY - 24, 156, 44, { temp: -15 }),
      createIceBlock(lx, floorY - 70, 146, 42, { temp: -15 }),
      createIceBlock(lx, floorY - 114, 134, 40, { temp: -15 }),
      createHeavyBall(lx, floorY - 215, 26, { temp: 1080 }),
    ]);

    // 2. Center Station: Wood Tower + TNT + Long Iron Bar (shows 2D internal heat gradient!) + F Burner & C Cooler
    const mx = cx + 10;
    Composite.add(world, [
      createWoodBox(mx - 28, floorY - 28, 52, 52),
      createWoodBox(mx + 28, floorY - 28, 52, 52),
      createWoodBox(mx, floorY - 78, 104, 42),
      createWoodBox(mx - 26, floorY - 126, 48, 48),
      createWoodBox(mx + 26, floorY - 126, 48, 48),
      createTNT(mx, floorY - 176, 46, { power: 1.25, radius: 240 }),
      createThermalEmitter(mx - 145, floorY - 48, -0.06, {
        mode: 'burner',
        power: 1.5,
        keyActivate: 'KeyF',
      }),
      createThermalEmitter(mx + 145, floorY - 135, Math.PI - 0.25, {
        mode: 'cooler',
        power: 1.5,
        keyActivate: 'KeyC',
      }),
    ]);

    // 3. Right Station: High-Temp Crucible (M melts iron block into flowing molten metal -> quenches & solidifies in water pool! C freezes water!)
    const rx = cx + 360;
    Composite.add(world, [
      createWall(rx - 95, floorY - 62, 18, 124, 0),
      createWall(rx + 95, floorY - 62, 18, 124, 0),
      // Tilted crucible shelf holding a solid iron ingot ready to melt!
      createWall(rx - 44, floorY - 165, 92, 14, 0.36),
      createMetalBlock(rx - 46, floorY - 196, 48, 34, { temp: 20 }),
      // High-output furnace burner (M key -> heats iron past 1280°C so molten steel pours down into the water!)
      createThermalEmitter(rx - 145, floorY - 220, 0.22, {
        mode: 'burner',
        power: 2.3,
        keyActivate: 'KeyM',
      }),
      // Cryo cooler aimed into the water basin (C key)
      createThermalEmitter(rx + 30, floorY - 210, Math.PI / 2, {
        mode: 'cooler',
        power: 1.4,
        keyActivate: 'KeyC',
      }),
    ]);
    if (water) {
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 10; col++) {
          water.spawnDrop(rx - 68 + col * 15 + (row % 2) * 6, floorY - 18 - row * 14, 0, 0, 6);
        }
      }
    }
    return;
  }

  if (presetId === 'rc_arena') {
    // 1. Key-controlled Armed RC Car (Left/Right drive, Down brake, Up rocket boost, X cannon!)
    const car = createCar(world, cx - 220, floorY - 70, 1, 16, {
      scale: 1.5,
      keyForward: 'ArrowRight',
      keyReverse: 'ArrowLeft',
      keyBrake: 'ArrowDown',
    });
    const chassis = car.bodies[0];
    // Rear rocket booster welded onto chassis!
    const booster = createThruster(world, cx - 306, floorY - 84, 0, {
      hostBody: chassis,
      thrust: 900,
      alwaysOn: false,
      keyActivate: 'ArrowUp',
    });
    booster.collisionFilter.group = chassis.collisionFilter.group;
    booster.sb.groupId = chassis.sb.groupId;
    booster.sb.groupName = '武装RCカー';
    for (const cb of car.bodies) cb.sb.groupName = '武装RCカー';

    // Top-mounted steel-ball cannon welded onto chassis!
    const cannon = createSpawner(cx - 210, floorY - 124, 'metalBall', 0.4, -0.18, {
      isStatic: false,
      launchSpeed: 760,
      keyActivate: 'KeyX',
    });
    cannon.collisionFilter.group = chassis.collisionFilter.group;
    cannon.sb.groupId = chassis.sb.groupId;
    cannon.sb.groupName = '武装RCカー';
    Composite.add(world, cannon);
    createBoltConstraint(world, chassis, { x: cx - 210, y: floorY - 96 }, cannon, { x: cx - 210, y: floorY - 96 });

    // 2. Vertical Launch Rocket on the left (W key liftoff!)
    const rocketBody = createWoodBox(cx - 460, floorY - 92, 44, 110);
    Composite.add(world, rocketBody);
    const rocketThruster = createThruster(world, cx - 460, floorY - 38, -Math.PI / 2, {
      hostBody: rocketBody,
      thrust: 1000,
      alwaysOn: false,
      keyActivate: 'KeyW',
    });
    rocketBody.sb.label = 'ロケット胴体';
    rocketThruster.sb.label = 'ロケットエンジン';

    // 3. Stunt Ramp + Target Tower with Remote-Detonated TNT (B key!)
    Composite.add(world, [
      createWall(cx + 20, floorY - 46, 190, 20, -0.24),
      createGlassPane(cx + 290, floorY - 92, 18, 180),
      createWoodBox(cx + 365, floorY - 28, 52, 52),
      createTNT(cx + 365, floorY - 82, 48, { power: 1.4, radius: 260, keyActivate: 'KeyB' }),
      createWoodBox(cx + 365, floorY - 134, 52, 52),
      createGlassPane(cx + 435, floorY - 92, 18, 180),
    ]);
    return;
  }

  if (presetId === 'water_wheel') {
    // Wide open-top water tank with angled walls
    Composite.add(world, [
      createWall(cx - 260, floorY - 120, 22, 240, 0),
      createWall(cx + 260, floorY - 120, 22, 240, 0),
      // Upper guide chute feeding into the free-spinning waterwheel
      createWall(cx - 220, floorY - 375, 190, 18, 0.34),
      createSpawner(cx - 295, floorY - 455, 'water', 0.14, 0.4),
    ]);

    // Free-spinning 14-tooth constant-module waterwheel driven purely by falling water!
    createGear(world, cx - 70, floorY - 260, 62, 14, 0);

    // Buoyant wood crates + heavy steel ball inside the tank
    Composite.add(world, [
      createWoodBox(cx + 75, floorY - 170, 56, 44),
      createWoodBox(cx + 165, floorY - 190, 44, 44),
      createHeavyBall(cx + 120, floorY - 280, 22),
    ]);

    // Pre-fill tank with a nice layer of water
    if (water) {
      for (let row = 0; row < 6; row++) {
        for (let col = 0; col < 24; col++) {
          const px = cx - 225 + col * 19 + (row % 2) * 8;
          const py = floorY - 20 - row * 16;
          water.spawnDrop(px, py, 0, 0, 6);
        }
      }
    }
    return;
  }

  if (presetId === 'domino_tnt') {
    const ramp = createWall(cx - 385, floorY - 108, 220, 18, 0.32);
    const ball = createHeavyBall(cx - 460, floorY - 165, 22);
    Body.setVelocity(ball, { x: 8.5 * STEP_SCALE, y: 0 });
    Composite.add(world, [ramp, ball]);

    const dominoCount = 8;
    const startX = cx - 220;
    const spacing = 44;
    for (let i = 0; i < dominoCount; i++) {
      Composite.add(world, createDomino(startX + i * spacing, floorY - 40));
    }

    Composite.add(world, createMine(startX + (dominoCount - 1) * spacing + 42, floorY - 10));

    const tx = cx + 245;
    Composite.add(world, [
      createTNT(tx - 58, floorY - 26, 48),
      createTNT(tx, floorY - 26, 48),
      createWoodBox(tx + 58, floorY - 26, 48, 48),
      createGlassPane(tx, floorY - 60, 178, 18),
      createGlassPane(tx - 60, floorY - 116, 18, 92),
      createTNT(tx, floorY - 94, 48),
      createGlassPane(tx + 60, floorY - 116, 18, 92),
      createWoodBox(tx, floorY - 174, 172, 22),
      createWoodBox(tx - 42, floorY - 210, 46, 46),
      createTNT(tx + 42, floorY - 210, 46),
      createGlassPane(tx, floorY - 246, 134, 16),
    ]);

    createRagdoll(world, tx, floorY - 308, 0.9);
    Composite.add(world, createBouncer(cx + 440, floorY - 140, 130, 22, -1.05));
    return;
  }

  if (presetId === 'gear_factory') {
    Composite.add(world, createSpawner(cx - 380, floorY - 430, 'ball', 1.35, 0.35));
    Composite.add(world, createSpawner(cx + 350, floorY - 430, 'wood', 2.4, Math.PI - 0.35));

    Composite.add(world, createConveyor(cx - 260, floorY - 310, 260, 24, 0.14, 5.2));
    Composite.add(world, createConveyor(cx + 250, floorY - 310, 240, 24, -0.14, -5.0));

    // Three interlocking constant-module gears (10t -> 14t -> 10t, pitch radii: 44.6, 62.4, 44.6)
    // Exact center-to-center spacing = 44.6 + 62.4 + 2 = 109px -> seamless gear ratio meshing!
    createGear(world, cx - 91, floorY - 210, 45, 10, 3.5);
    createGear(world, cx + 18, floorY - 210, 62, 14, 0); // Free driven middle gear!
    createGear(world, cx + 127, floorY - 210, 45, 10, 3.5);

    Composite.add(world, createConveyor(cx - 40, floorY - 62, 420, 24, 0, -5.8));
    Composite.add(world, createBouncer(cx - 340, floorY - 50, 120, 24, 0.22));
    Composite.add(world, createBouncer(cx + 320, floorY - 95, 110, 22, -0.55));

    const pendulum = createHeavyBall(cx + 20, floorY - 350, 22);
    Composite.add(world, pendulum);
    createRopeConstraint(world, null, { x: cx + 20, y: floorY - 470 }, pendulum, { x: cx + 20, y: floorY - 350 });
    return;
  }

  if (presetId === 'laser_fortress') {
    Composite.add(world, createLaserEmitter(cx - 420, floorY - 120, -0.02));
    Composite.add(world, createLaserEmitter(cx - 420, floorY - 250, 0.08));

    for (let i = 0; i < 3; i++) {
      Composite.add(world, createGlassPane(cx - 120 + i * 38, floorY - 95, 20, 180));
      Composite.add(world, createGlassPane(cx - 120 + i * 38, floorY - 275, 20, 170));
    }

    const bx = cx + 150;
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const px = bx + (col - 1) * 58;
        const py = floorY - 28 - row * 56;
        const isTNT = (row + col) % 2 === 0;
        Composite.add(world, isTNT ? createTNT(px, py, 48) : createWoodBox(px, py, 50, 50));
      }
    }

    Composite.add(world, createMetalBlock(bx, floorY - 205, 190, 24));
    Composite.add(world, createHeavyBall(bx - 40, floorY - 245, 24));
    Composite.add(world, createHeavyBall(bx + 40, floorY - 245, 24));
    return;
  }

  if (presetId === 'ragdoll_park') {
    Composite.add(world, createWall(cx - 140, floorY - 58, 220, 22, -0.26));
    createCar(world, cx - 390, floorY - 70, 1);

    Composite.add(world, createBouncer(cx + 80, floorY - 36, 130, 22, -0.15));
    Composite.add(world, createBouncer(cx + 350, floorY - 160, 120, 22, -1.1));

    const plat = createWoodBox(cx + 180, floorY - 240, 150, 22);
    Composite.add(world, plat);
    createSpringConstraint(
      world,
      null,
      { x: cx + 125, y: floorY - 430 },
      plat,
      { x: cx + 125, y: floorY - 240 },
      0.022
    );
    createSpringConstraint(
      world,
      null,
      { x: cx + 235, y: floorY - 430 },
      plat,
      { x: cx + 235, y: floorY - 240 },
      0.022
    );

    createRagdoll(world, cx + 150, floorY - 310, 0.9);
    createRagdoll(world, cx + 215, floorY - 310, 0.9);
    Composite.add(world, createTNT(cx + 260, floorY - 30, 46));
    Composite.add(world, createTNT(cx + 312, floorY - 30, 46));
    Composite.add(world, createTimedBomb(cx + 285, floorY - 82, 22, 3.8));
    for (let i = 0; i < 6; i++) {
      Composite.add(world, createSuperBall(cx - 40 + i * 34, floorY - 360 - i * 18, 17));
    }
  }
}
