// Blank workspace (default) + optional sample contraptions

import {
  STEP_SCALE,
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
  createRagdoll,
  createCar,
  createWall,
  createRopeConstraint,
  createSpringConstraint,
} from './entities.js';

const { Composite, Body } = window.Matter;

export const PRESETS = [
  { id: 'empty', name: '新規キャンバス（まっさら）', desc: 'ゼロから自由に設計・実験する' },
  { id: 'water_wheel', name: 'サンプル: 水槽＆水車テスト', desc: '水で回る水車、浮く木箱、沈む鉄球の実験場' },
  { id: 'domino_tnt', name: 'サンプル: ドミノ＆TNT連鎖', desc: '鉄球がドミノを倒して地雷・TNTタワーを連鎖爆破' },
  { id: 'gear_factory', name: 'サンプル: 歯車＆コンベア工場', desc: 'モーター歯車とベルトの無限カラクリ' },
  { id: 'laser_fortress', name: 'サンプル: レーザー要塞 vs ガラス城', desc: 'レーザー焼灼＆爆破テスト' },
  { id: 'ragdoll_park', name: 'サンプル: スタント＆バネ実験場', desc: '車両・バウンサー・バネ吊り台・爆弾' },
];

export function loadPreset(world, presetId, arenaW, arenaH, water = null) {
  const floorY = arenaH - 28;
  const cx = arenaW / 2;

  if (presetId === 'empty') {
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
          water.spawnDrop(px, py, 0, 0, 7);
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
    createCar(world, cx - 390, floorY - 50, 1);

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
