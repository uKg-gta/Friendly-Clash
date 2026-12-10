import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const scenePath = resolve(here, '../src/features/rooms/LudoScene3D.tsx');

test('native camera presets match the prototype angles, target heights and 42 degree FOV', async () => {
  const scene = await readFile(scenePath, 'utf8');
  assert.ok(scene.includes('isometric: { theta: 0, phi: 0.66, targetY: -0.15 }'));
  assert.ok(scene.includes('cinematic: { theta: 0.28, phi: 0.96, targetY: 0.15 }'));
  assert.ok(scene.includes('top: { theta: 0, phi: 0.12, targetY: 0 }'));
  assert.match(scene, /new THREE\.PerspectiveCamera\(42,/);
  assert.match(scene, /const getFitDistance =/);
  assert.match(scene, /maxX - minX <= 1\.88/);
  assert.match(
    scene,
    /setPreset: \(preset\) => \{\s*activePreset\.value = preset;\s*const config = CAMERA_PRESETS\[preset\]/,
  );
});

test('the viewer seat rotates its yard to bottom-right using the verified red-green-yellow-blue mapping', async () => {
  const scene = await readFile(scenePath, 'utf8');
  assert.match(
    scene,
    /const SEAT_ROTATION_BY_COLOR: Record<LudoPlayerColor, number> = \{\s*red: Math\.PI,\s*green: -Math\.PI \/ 2,\s*yellow: 0,\s*blue: Math\.PI \/ 2,/,
  );
  assert.ok(scene.includes('const FLIP_BOARD_FOR_SEAT = false;'));
  assert.match(scene, /boardRotation\.value = FLIP_BOARD_FOR_SEAT \? seatRotation \+ Math\.PI : seatRotation/);
  assert.match(scene, /boardRoot\.rotation\.y = boardRotation\.value/);
});

test('native centre wedges match the reference colour directions and bevelled extrusion', async () => {
  const scene = await readFile(scenePath, 'utf8');
  assert.match(scene, /\[-1\.48, -1\.48\],\s*\[0, 0\],\s*\[-1\.48, 1\.48\]/);
  assert.match(scene, /\[-1\.48, -1\.48\],\s*\[1\.48, -1\.48\],\s*\[0, 0\]/);
  assert.match(scene, /\[1\.48, -1\.48\],\s*\[1\.48, 1\.48\],\s*\[0, 0\]/);
  assert.match(scene, /\[-1\.48, 1\.48\],\s*\[0, 0\],\s*\[1\.48, 1\.48\]/);
  assert.match(scene, /wedgeGeometry\.rotateX\(Math\.PI \/ 2\)/);
  assert.match(scene, /bevelEnabled: true/);
});

test('the native die launches from the active seat and settles on the server value', async () => {
  const scene = await readFile(scenePath, 'utf8');
  assert.match(scene, /game\.players\.find\(\(player\) => player\.id === centralDie\.playerId\)\?\.color/);
  assert.match(
    scene,
    /red: \[-3\.2, -3\.2\],\s*green: \[3\.2, -3\.2\],\s*yellow: \[3\.2, 3\.2\],\s*blue: \[-3\.2, 3\.2\]/,
  );
  assert.match(scene, /duration: 620,/);
  assert.match(scene, /targetQuaternion,/);
  assert.match(scene, /targetEulerByValue\[centralDie\.value\]/);
  assert.match(scene, /die\.position\.copy\(startPosition\)/);
  assert.match(scene, /die\.position\.copy\(rollAnimation\.endPosition\)/);
  assert.match(scene, /record\.steps === -1 \? 0\.18 : 0\.12/);
  assert.doesNotMatch(scene, /Math\.random\(/);
});

test('native rendering is capped at 30 fps, on-demand, shadow-tiered and budget monitored', async () => {
  const scene = await readFile(scenePath, 'utf8');
  assert.ok(scene.includes('const MAX_RENDER_FPS = 30;'));
  assert.ok(scene.includes('const FRAME_BUDGET_MS = 28;'));
  assert.ok(scene.includes('timestamp - lastRenderedAt < 1000 / MAX_RENDER_FPS'));
  assert.match(scene, /if \(animating && !stopped\) frameHandle = requestAnimationFrame\(tick\)/);
  assert.match(scene, /Date\.now\(\) - overBudgetSince >= 3000/);
  assert.match(scene, /renderer\.shadowMap\.enabled = enabled/);
  assert.match(scene, /renderer\.shadowMap\.type = THREE\.PCFSoftShadowMap/);
  assert.match(
    scene,
    /onDiagnostics\(\{ drawCalls: renderer\.info\.render\.calls, frameTimeMs: averageFrameTime, graphicsQuality \}\)/,
  );
  assert.doesNotMatch(scene, /requestAnimationFrame\(animate\)/);
});
