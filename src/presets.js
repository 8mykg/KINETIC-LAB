// Ready-to-play preset contraptions & demolition playgrounds

import {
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
  { id: 'domino_tnt', name: 'ドミノ＆TNT連鎖タワー', desc: '鉄球がドミノを倒して大爆発！' },
  { id: 'gear_factory', name: '歯車＆コンベア工場', desc: 'モーター歯車とベルトの無限カラクリ' },
  { id: 'laser_fortress', name: 'レーザー要塞 vs ガラス城', desc: 'レーザー焼灼＆爆破テスト' },
  { id: 'ragdoll_park', name: 'ラグドール・カオス実験場', desc: 'ミニカー・バウンサー・爆弾遊び' },
  { id: 'empty', name: 'まっさら（Empty）', desc: 'ゼロから自由に装置を組む' },
];

export function loadPreset(world, presetId, arenaW, arenaH) {
  const floorY = arenaH - 28;
  const cx = arenaW / 2;

  if (presetId === 'domino_tnt') {
    // Elevated ramp launching a heavy steel ball straight into the upper half of domino #1
    const ramp = createWall(cx - 385, floorY - 108, 220, 18, 0.32);
    const ball = createHeavyBall(cx - 460, floorY - 165, 22);
    Body.setVelocity(ball, { x: 8.5, y: 0 });
    Composite.add(world, [ramp, ball]);

    // Crisp domino chain spaced at the sweet spot (~0.56x height) so each tile accelerates the next
    const dominoCount = 8;
    const startX = cx - 220;
    const spacing = 44;
    for (let i = 0; i < dominoCount; i++) {
      Composite.add(world, createDomino(startX + i * spacing, floorY - 40));
    }

    // Pressure mine trigger right where the last domino falls -> guaranteed chain detonation!
    Composite.add(world, createMine(startX + (dominoCount - 1) * spacing + 42, floorY - 10));

    // TNT + Glass + Wood Demolition Tower on the right
    const tx = cx + 245;
    // Layer 1
    Composite.add(world, [
      createTNT(tx - 58, floorY - 26, 48),
      createTNT(tx, floorY - 26, 48),
      createWoodBox(tx + 58, floorY - 26, 48, 48),
      // Horizontal glass bridge
      createGlassPane(tx, floorY - 60, 178, 18),
      // Layer 2
      createGlassPane(tx - 60, floorY - 116, 18, 92),
      createTNT(tx, floorY - 94, 48),
      createGlassPane(tx + 60, floorY - 116, 18, 92),
      // Upper wood beam
      createWoodBox(tx, floorY - 174, 172, 22),
      // Layer 3
      createWoodBox(tx - 42, floorY - 210, 46, 46),
      createTNT(tx + 42, floorY - 210, 46),
      createGlassPane(tx, floorY - 246, 134, 16),
    ]);

    // Ragdoll chilling on top of the tower!
    createRagdoll(world, tx, floorY - 308, 0.9);

    // Extra bouncer in the far right to bounce flying debris back into the action
    Composite.add(world, createBouncer(cx + 440, floorY - 140, 130, 22, -1.05));
    return;
  }

  if (presetId === 'gear_factory') {
    // Spawner dropping balls & boxes onto upper conveyor
    Composite.add(world, createSpawner(cx - 380, floorY - 430, 'ball', 1.35, 0.35));
    Composite.add(world, createSpawner(cx + 350, floorY - 430, 'wood', 2.4, Math.PI - 0.35));

    // Upper left & right conveyors feeding into the interlocking gear mill
    Composite.add(world, createConveyor(cx - 260, floorY - 310, 260, 24, 0.14, 5.2));
    Composite.add(world, createConveyor(cx + 250, floorY - 310, 240, 24, -0.14, -5.0));

    // Three interlocking motorized gears
    createGear(world, cx - 86, floorY - 210, 56, 10, 0.055);
    createGear(world, cx + 18, floorY - 210, 56, 10, -0.055);
    createGear(world, cx + 122, floorY - 210, 56, 10, 0.055);

    // Lower return conveyor + bouncer cannon loop
    Composite.add(world, createConveyor(cx - 40, floorY - 62, 420, 24, 0, -5.8));
    Composite.add(world, createBouncer(cx - 340, floorY - 50, 120, 24, 0.22));
    Composite.add(world, createBouncer(cx + 320, floorY - 95, 110, 22, -0.55));

    // Hanging wrecking ball on a rope for fun interaction
    const pendulum = createHeavyBall(cx + 20, floorY - 350, 22);
    Composite.add(world, pendulum);
    createRopeConstraint(world, null, { x: cx + 20, y: floorY - 470 }, pendulum, { x: 0, y: 0 });
    return;
  }

  if (presetId === 'laser_fortress') {
    // Two laser turrets aiming at a multi-layer glass & TNT fortress
    Composite.add(world, createLaserEmitter(cx - 420, floorY - 120, -0.02));
    Composite.add(world, createLaserEmitter(cx - 420, floorY - 250, 0.08));

    // Protective glass shield wall that lasers burn through one by one
    for (let i = 0; i < 3; i++) {
      Composite.add(world, createGlassPane(cx - 120 + i * 38, floorY - 95, 20, 180));
      Composite.add(world, createGlassPane(cx - 120 + i * 38, floorY - 275, 20, 170));
    }

    // Powder keg fortress behind the glass
    const bx = cx + 150;
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const px = bx + (col - 1) * 58;
        const py = floorY - 28 - row * 56;
        const isTNT = (row + col) % 2 === 0;
        Composite.add(world, isTNT ? createTNT(px, py, 48) : createWoodBox(px, py, 50, 50));
      }
    }

    // Metal roof slab + heavy ball trap on top
    Composite.add(world, createMetalBlock(bx, floorY - 205, 190, 24));
    Composite.add(world, createHeavyBall(bx - 40, floorY - 245, 24));
    Composite.add(world, createHeavyBall(bx + 40, floorY - 245, 24));
    return;
  }

  if (presetId === 'ragdoll_park') {
    // Stunt ramp + speeding car heading toward TNT & ragdolls!
    Composite.add(world, createWall(cx - 140, floorY - 58, 220, 22, -0.26));
    createCar(world, cx - 390, floorY - 50, 1);

    // Mid-air bouncers
    Composite.add(world, createBouncer(cx + 80, floorY - 36, 130, 22, -0.15));
    Composite.add(world, createBouncer(cx + 350, floorY - 160, 120, 22, -1.1));

    // Spring-suspended platform with ragdolls & TNT
    const plat = createWoodBox(cx + 180, floorY - 240, 150, 22);
    Composite.add(world, plat);
    createSpringConstraint(world, null, { x: cx + 120, y: floorY - 430 }, plat, { x: -55, y: 0 }, 0.035);
    createSpringConstraint(world, null, { x: cx + 240, y: floorY - 430 }, plat, { x: 55, y: 0 }, 0.035);

    createRagdoll(world, cx + 150, floorY - 310, 0.9);
    createRagdoll(world, cx + 215, floorY - 310, 0.9);
    Composite.add(world, createTNT(cx + 260, floorY - 30, 46));
    Composite.add(world, createTNT(cx + 312, floorY - 30, 46));
    Composite.add(world, createTimedBomb(cx + 285, floorY - 82, 22, 3.8));
    for (let i = 0; i < 6; i++) {
      Composite.add(world, createSuperBall(cx - 40 + i * 34, floorY - 360 - i * 18, 17));
    }
    return;
  }

  // 'empty' -> nothing extra added
}
