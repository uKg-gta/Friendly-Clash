import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { URL, fileURLToPath } from 'node:url';

const sceneUrl = new URL('../src/features/rooms/LudoScene3D.tsx', import.meta.url);

test('the native camera presets match the prototype angles, target heights and 42 degree FOV', async () => {
  const scene = await readFile(fileURLToPath(sceneUrl), 'utf8');
  assert.ok(scene.includes("isometric: { theta: 0, phi: 0.66, targetY: -0.15 }"));
  assert.ok(scene.includes("cinematic: { theta: 0.28, phi: 0.96, targetY: 0.15 }"));
  assert.ok(scene.includes("top: { theta: 0, phi: 0.12, targetY: 0 }"));
  assert.match(scene, /new THREE\.PerspectiveCamera\(42,/);
  assert.match(scene, /const getFitDistance =/);
  assert.match(scene, /maxX - minX <= 1\.88/);
  assert.match(scene, /setPreset: \(preset\) => \{\s*activePreset\.value = preset;\s*const config = CAMERA_PRESETS\[preset\]/);
});

test('the viewer seat rotates its yard to bottom-right using the verified red-green-yellow-blue mapping', async () => {
  const scene = await readFile(fileURLToPath(sceneUrl), 'utf8');
  assert.match(scene, /const SEAT_ROTATION_BY_COLOR: Record<LudoPlayerColor, number> = \{\s*red: Math\.PI,\s*green: -Math\.PI \/ 2,\s*yellow: 0,\s*blue: Math\.PI \/ 2,/);
  assert.ok(scene.includes('const FLIP_BOARD_FOR_SEAT = false;'));
  assert.match(scene, /boardRotation\.value = FLIP_BOARD_FOR_SEAT \? seatRotation \+ Math\.PI : seatRotation/);
  assert.match(scene, /boardRoot\.rotation\.y = boardRotation\.value/);
});

test('native rendering keeps 30 fps throttling and on-demand activity while legal pawns or effects are active', async () => {
  const scene = await readFile(fileURLToPath(sceneUrl), 'utf8');
  assert.ok(scene.includes('const MAX_RENDER_FPS = 30;'));
  assert.ok(scene.includes('timestamp - lastRenderedAt < 1000 / MAX_RENDER_FPS'));
  assert.match(scene, /if \(animating && !stopped\) frameHandle = requestAnimationFrame\(tick\)/);
  assert.ok(scene.includes('renderer.shadowMap.enabled = enabled'));
  assert.ok(scene.includes('renderer.shadowMap.type = THREE.PCFSoftShadowMap'));
});


test('live renderer metrics are connected to the dedicated Diagnostics screen', async () => {
  const [gameScreen, diagnosticsPage, diagnosticsStore] = await Promise.all([
    readFile(new URL('../src/features/rooms/LudoGameScreen.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../app/(tabs)/settings/diagnostics.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/lib/diagnostics.ts', import.meta.url), 'utf8'),
  ]);
  assert.match(gameScreen, /publishLudoGraphicsDiagnostics\(diagnostics\)/);
  assert.match(diagnosticsStore, /export function readLudoGraphicsDiagnostics/);
  assert.match(diagnosticsStore, /export function subscribeLudoGraphicsDiagnostics/);
  assert.match(diagnosticsPage, /LUDO GRAPHICS/);
  assert.match(diagnosticsPage, /Draw calls/);
  assert.match(diagnosticsPage, /Average frame time/);
});



test('home pawns sit on their gold-ringed yard pedestals while track pawns align with tile tops', async () => {
  const scene = await readFile(fileURLToPath(sceneUrl), 'utf8');
  assert.ok(scene.includes('record.steps === -1 ? 0.18 : 0.12'));
  assert.ok(scene.includes('yardDiscs.push({ x, y: 0.14, z, color: 0x17203f })'));
  assert.ok(scene.includes('yardEdges.push({ x, y: 0.18, z, color: COLORS[color] })'));
  assert.ok(scene.includes('yardTransform.position.set(item.x, item.y + 0.04, item.z)'));
});

test('safe, start, ordinary track and home-lane materials use separate reference finishes', async () => {
  const scene = await readFile(fileURLToPath(sceneUrl), 'utf8');
  assert.match(scene, /isSafeTrackMaterial\s*\?\s*0\.32/);
  assert.match(scene, /isStartTrackMaterial \|\| isHomeLaneMaterial\s*\?\s*0\.3/);
  assert.match(scene, /isTrackMaterial\s*\?\s*0\.38/);
  assert.match(scene, /isTrackMaterial\s*\?\s*0\.28/);
  assert.ok(scene.includes('board-track-safe-base-material'));
  assert.ok(scene.includes('board-track-safe-top-material'));
  assert.ok(scene.includes('board-track-start-base-'));
  assert.ok(scene.includes('board-track-start-top-'));
});
