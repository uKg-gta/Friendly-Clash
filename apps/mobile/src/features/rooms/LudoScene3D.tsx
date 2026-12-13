import { useCallback, useEffect, useMemo, useRef } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import * as THREE from 'three';
import { createThreeRenderer } from './createThreeRenderer.js';
import {
  createDieFaceDataTexture,
  createMidnightBackdropDataTexture,
  createTokenNumberBadgeDataTexture,
} from './ludoSceneTextures.js';
import { getCentralDieDisplay, type DiceRollRecord } from './diceRollHelper';

import type { LudoPlayerColor, LudoPublicView } from '@friendly-clash/game-core';
import {
  getLudoBoardPosition,
  LUDO_HOME_LANES,
  LUDO_PLAYER_COLORS,
  LUDO_SAFE_TRACK_INDICES,
  LUDO_START_INDICES,
  LUDO_TRACK_COORDINATES,
  LUDO_YARD_POSITIONS,
} from '@friendly-clash/game-core';

// Match the r128-authored colour values before applying the native linear output pipeline.
THREE.ColorManagement.enabled = false;

const COLORS: Record<LudoPlayerColor, number> = {
  red: 0xe54858,
  green: 0x22b573,
  yellow: 0xf2b830,
  blue: 0x4b7cf0,
};
const GOLD = 0xf2c14e;
const TRACK_COLOR = 0x151e38;
const TRACK_INSET_COLOR = 0x202b4f;
const SAFE_TILE_COLOR = 0x222a4e;
const SAFE_TILE_INSET = 0x2e3966;
const YARD_FILL: Record<LudoPlayerColor, number> = {
  red: 0x5a1520,
  green: 0x0f4730,
  yellow: 0x5c4308,
  blue: 0x162e6b,
};
const LANE_FILL: Record<LudoPlayerColor, number> = {
  red: 0xe54858,
  green: 0x22b573,
  yellow: 0xf2b830,
  blue: 0x4b7cf0,
};
const sharedGeometries = new Map<string, THREE.BufferGeometry>();
const sharedMaterials = new Map<string, THREE.Material>();
let activeSceneCount = 0;

function sharedGeometry<T extends THREE.BufferGeometry>(key: string, create: () => T): T {
  let geometry = sharedGeometries.get(key);
  if (!geometry) {
    geometry = create();
    sharedGeometries.set(key, geometry);
  }
  return geometry as T;
}

function sharedMaterial<T extends THREE.Material>(key: string, create: () => T): T {
  let material = sharedMaterials.get(key);
  if (!material) {
    material = create();
    sharedMaterials.set(key, material);
  }
  return material as T;
}

function createSymbolGeometry(color: LudoPlayerColor, size: number): THREE.BufferGeometry {
  const half = size / 2;
  const shape = new THREE.Shape();
  if (color === 'red') {
    shape.moveTo(0, half);
    shape.lineTo(-half, -half);
    shape.lineTo(half, -half);
  } else if (color === 'yellow') {
    shape.moveTo(0, half);
    shape.lineTo(half, 0);
    shape.lineTo(0, -half);
    shape.lineTo(-half, 0);
  } else if (color === 'blue') {
    shape.moveTo(-half, -half);
    shape.lineTo(half, -half);
    shape.lineTo(half, half);
    shape.lineTo(-half, half);
  } else {
    return sharedGeometry(`symbol-circle-${size}`, () => new THREE.CircleGeometry(half, 18));
  }
  shape.closePath();
  return sharedGeometry(`symbol-${color}-${size}`, () => new THREE.ShapeGeometry(shape));
}
type CameraPreset = 'isometric' | 'cinematic' | 'top';
type GraphicsQuality = 'high' | 'standard';
type SceneDiagnostics = { drawCalls: number; frameTimeMs: number; graphicsQuality: GraphicsQuality };

const CAMERA_PRESETS: Record<CameraPreset, { theta: number; phi: number; targetY: number }> = {
  isometric: { theta: 0, phi: 0.66, targetY: -0.15 },
  cinematic: { theta: 0.28, phi: 0.96, targetY: 0.15 },
  top: { theta: 0, phi: 0.12, targetY: 0 },
};
const SEAT_ROTATION_BY_COLOR: Record<LudoPlayerColor, number> = {
  red: Math.PI,
  green: -Math.PI / 2,
  yellow: 0,
  blue: Math.PI / 2,
};
// Flip the full board by 180 degrees without changing the per-seat layout.
const FLIP_BOARD_FOR_SEAT = false;
const MAX_RENDER_FPS = 30;
const FRAME_BUDGET_MS = 28;
type TokenAnimation = {
  readonly points: THREE.Vector3[];
  readonly startedAt: number;
  readonly duration: number;
  readonly capture: boolean;
  readonly start: THREE.Vector3;
};

type TokenMesh = THREE.Group & {
  userData: {
    playerId?: string;
    tokenIndex?: number;
    legal?: boolean;
    target?: THREE.Vector3;
    halo?: THREE.Mesh;
    numberBadge?: THREE.Sprite;
    bodyMaterial?: THREE.MeshStandardMaterial;
    animation?: TokenAnimation;
    [key: string]: unknown;
  };
};
type SceneApi = {
  setPreset: (preset: CameraPreset) => void;
  setOrientation: (color: LudoPlayerColor) => void;
  setGraphicsQuality: (quality: GraphicsQuality) => void;
  selectToken: (tokenIndex: number | null) => void;
  resize: (width: number, height: number) => void;
  syncViewport: () => void;
  dispose: () => void;
};
type Props = {
  game: LudoPublicView;
  diceRollSequence: number;
  lastDiceRoll?: DiceRollRecord | null;
  cameraPreset: CameraPreset;
  onTokenPress: (tokenIndex: number) => void;
  onError: (error: Error) => void;
  graphicsQuality?: GraphicsQuality;
  onGraphicsQualityChange?: (quality: GraphicsQuality) => void;
  onDiagnostics?: (diagnostics: SceneDiagnostics) => void;
};

function addBox(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  color: number,
  radius = 0,
): THREE.Mesh {
  const geometry = sharedGeometry(`box-${width}-${height}-${depth}`, () => new THREE.BoxGeometry(width, height, depth));
  const material = sharedMaterial(
    `box-material-${color}-${radius}`,
    () =>
      new THREE.MeshStandardMaterial({
        color,
        roughness: radius ? 0.48 : 0.42,
        metalness: radius ? 0.24 : 0.35,
      }),
  );
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addInstancedBoxes(
  parent: THREE.Group,
  items: readonly { x: number; y: number; z: number; color: number; rotationY?: number }[],
  width: number,
  height: number,
  depth: number,
  materialKey: string,
): THREE.InstancedMesh {
  const geometry = sharedGeometry(`box-${width}-${height}-${depth}`, () => new THREE.BoxGeometry(width, height, depth));
  const material = sharedMaterial(
    materialKey,
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness:
          materialKey.includes('rail') || materialKey === 'board-outline-material'
            ? 0.24
            : materialKey === 'board-base-material'
              ? 0.35
              : materialKey === 'board-yard-inset-material'
                ? 0.42
                : materialKey === 'board-track-base-material'
                  ? 0.38
                  : materialKey === 'board-track-safe-material'
                    ? 0.32
                    : materialKey.startsWith('board-track-start-') || materialKey.startsWith('board-lane-top-')
                      ? 0.3
                      : 0.34,
        metalness:
          materialKey.includes('rail') || materialKey === 'board-outline-material'
            ? 0.88
            : materialKey === 'board-base-material'
              ? 0.32
              : materialKey === 'board-yard-inset-material'
                ? 0.25
                : materialKey === 'board-track-base-material'
                  ? 0.28
                  : 0.35,
        emissive:
          materialKey.startsWith('board-track-start-') || materialKey.startsWith('board-lane-top-')
            ? COLORS[materialKey.slice(materialKey.lastIndexOf('-') + 1) as LudoPlayerColor]
            : 0x000000,
        emissiveIntensity: materialKey.startsWith('board-track-start-')
          ? 0.22
          : materialKey.startsWith('board-lane-top-')
            ? 0.28
            : 0,
      }),
  );
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  const transform = new THREE.Object3D();
  items.forEach((item, index) => {
    transform.position.set(item.x, item.y, item.z);
    transform.rotation.set(0, item.rotationY ?? 0, 0);
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
    mesh.setColorAt(index, new THREE.Color(item.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addInstancedYardSymbols(
  parent: THREE.Group,
  items: readonly { color: LudoPlayerColor; x: number; z: number }[],
): void {
  LUDO_PLAYER_COLORS.forEach((color) => {
    const matching = items.filter((item) => item.color === color);
    const geometry = createSymbolGeometry(color, 0.36);
    const material = sharedMaterial(
      'yard-symbol-material',
      () => new THREE.MeshBasicMaterial({ color: 0xf4f0e7, side: THREE.DoubleSide, transparent: true, opacity: 0.35 }),
    );
    const mesh = new THREE.InstancedMesh(geometry, material, matching.length);
    const transform = new THREE.Object3D();
    matching.forEach((item, index) => {
      transform.position.set(item.x, 0.345, item.z);
      transform.rotation.set(-Math.PI / 2, 0, 0);
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    parent.add(mesh);
  });
}

function addInstancedStars(parent: THREE.Group, positions: readonly { x: number; z: number }[]): void {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i += 1) {
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? 0.28 : 0.12;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = sharedGeometry('safe-star-geometry', () => {
    const extruded = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
    extruded.rotateX(-Math.PI / 2);
    return extruded;
  });
  const material = sharedMaterial(
    'safe-star-material',
    () => new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.82, roughness: 0.24 }),
  );
  const mesh = new THREE.InstancedMesh(geometry, material, positions.length);
  const transform = new THREE.Object3D();
  positions.forEach((position, index) => {
    transform.position.set(position.x, 0.105, position.z);
    transform.rotation.set(0, 0, 0);
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
}

function makeToken(color: LudoPlayerColor, tokenIndex: number): TokenMesh {
  const group = new THREE.Group() as TokenMesh;
  group.userData = { legal: false };
  const colorValue = COLORS[color];
  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: colorValue,
    roughness: 0.22,
    metalness: 0.28,
    emissive: YARD_FILL[color],
    emissiveIntensity: 0.22,
  });
  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.34, 0.0),
    new THREE.Vector2(0.35, 0.08),
    new THREE.Vector2(0.28, 0.16),
    new THREE.Vector2(0.2, 0.32),
    new THREE.Vector2(0.14, 0.56),
    new THREE.Vector2(0.21, 0.62),
    new THREE.Vector2(0.12, 0.69),
    new THREE.Vector2(0.22, 0.84),
    new THREE.Vector2(0.19, 0.99),
    new THREE.Vector2(0.09, 1.07),
    new THREE.Vector2(0.0, 1.09),
  ];
  const body = new THREE.Mesh(
    sharedGeometry('pawn-lathe-geometry', () => new THREE.LatheGeometry(profile, 28)),
    bodyMaterial,
  );
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);
  group.userData.bodyMaterial = bodyMaterial;

  const goldMaterial = sharedMaterial(
    'pawn-gold-ring-material',
    () => new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.88, roughness: 0.22 }),
  );
  const baseRing = new THREE.Mesh(
    sharedGeometry('pawn-base-ring-geometry', () => new THREE.TorusGeometry(0.335, 0.024, 10, 28)),
    goldMaterial,
  );
  baseRing.rotation.x = Math.PI / 2;
  baseRing.position.y = 0.04;
  group.add(baseRing);
  const collarRing = new THREE.Mesh(
    sharedGeometry('pawn-collar-ring-geometry', () => new THREE.TorusGeometry(0.205, 0.022, 10, 28)),
    goldMaterial,
  );
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.y = 0.62;
  group.add(collarRing);

  const halo = new THREE.Mesh(
    sharedGeometry('token-halo-geometry', () => new THREE.RingGeometry(0.38, 0.5, 32)),
    new THREE.MeshBasicMaterial({
      color: 0xffe699,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.025;
  halo.visible = false;
  group.add(halo);
  group.userData.halo = halo;

  const badgeNumber = Math.min(4, Math.max(1, tokenIndex + 1));
  const numberBadge = new THREE.Sprite(
    sharedMaterial(
      `token-number-badge-${badgeNumber}`,
      () =>
        new THREE.SpriteMaterial({
          map: createTokenNumberBadgeDataTexture(badgeNumber),
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
    ),
  );
  numberBadge.position.set(0, 1.48, 0);
  numberBadge.scale.set(0.62, 0.62, 1);
  numberBadge.renderOrder = 20;
  numberBadge.visible = false;
  group.add(numberBadge);
  group.userData.numberBadge = numberBadge;

  const hitProxy = new THREE.Mesh(
    sharedGeometry('token-hit-proxy-geometry', () => new THREE.SphereGeometry(0.65, 10, 8)),
    sharedMaterial(
      'token-hit-proxy-material',
      () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, colorWrite: false, depthWrite: false }),
    ),
  );
  hitProxy.position.y = 0.52;
  hitProxy.layers.set(1);
  group.add(hitProxy);
  return group;
}

function buildDie(parent: THREE.Group): THREE.Group {
  const die = new THREE.Group();
  const faceValues = [3, 4, 1, 6, 2, 5];
  const faceMaterials = faceValues.map(
    (value) =>
      new THREE.MeshStandardMaterial({
        map: createDieFaceDataTexture(value),
        roughness: 0.24,
        metalness: 0.32,
      }),
  );
  const cube = new THREE.Mesh(
    sharedGeometry('die-cube-geometry', () => new THREE.BoxGeometry(0.95, 0.95, 0.95)),
    faceMaterials,
  );
  cube.castShadow = true;
  cube.receiveShadow = true;
  die.add(cube);
  const edge = new THREE.LineSegments(
    sharedGeometry('die-edge-geometry', () => new THREE.EdgesGeometry(new THREE.BoxGeometry(0.97, 0.97, 0.97))),
    sharedMaterial('die-edge-material', () => new THREE.LineBasicMaterial({ color: GOLD })),
  );
  die.add(edge);
  die.position.y = 1.38;
  die.rotation.set(Math.PI, 0, 0);
  die.userData.restY = 1.38;
  parent.add(die);
  return die;
}

function createStarShape(outerRadius: number, innerRadius: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function createScene(
  gl: ExpoWebGLRenderingContext,
  width: number,
  height: number,
  onError: (error: Error) => void,
  initialGraphicsQuality: GraphicsQuality = 'high',
  onGraphicsQualityChange?: (quality: GraphicsQuality) => void,
  onDiagnostics?: (diagnostics: SceneDiagnostics) => void,
): SceneApi & {
  update: (game: LudoPublicView, diceRollSequence: number, lastDiceRoll?: DiceRollRecord | null) => void;
  hitTest: (x: number, y: number) => number | null;
  orbit: (dx: number, dy: number) => void;
  zoom: (scale: number) => void;
} {
  let frameHandle = 0;
  let stopped = false;
  let scheduleRender = () => undefined;
  let graphicsQuality = initialGraphicsQuality;
  let applyGraphicsQuality = (quality: GraphicsQuality) => {
    graphicsQuality = quality;
  };
  const cameraShake = { until: 0, intensity: 0 };
  let selectedTokenIndex: number | null = null;
  const stopAnimation = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frameHandle);
  };
  const reportError = (stage: string, cause: unknown) => {
    if (stopped) return;
    const original = cause instanceof Error ? cause : new Error(String(cause));
    stopAnimation();
    const reported = new Error(`${stage}: ${original.message}`);
    reported.stack = original.stack ?? reported.stack;
    onError(reported);
  };

  const scene = new THREE.Scene();
  scene.background = createMidnightBackdropDataTexture();
  scene.fog = new THREE.FogExp2(0x060913, 0.0065);

  const camera = new THREE.PerspectiveCamera(42, width / Math.max(height, 1), 0.1, 220);
  const cameraTarget = new THREE.Vector3(0, -0.15, 0);
  const viewportSize = { width, height };
  const orbit = { theta: 0, phi: 0.66 };
  const boardRotation = { value: 0 };
  const fitCamera = new THREE.PerspectiveCamera(camera.fov, width / Math.max(height, 1), 0.1, 220);
  const getFitDistance = (
    viewportWidth: number,
    viewportHeight: number,
    theta = orbit.theta,
    phi = orbit.phi,
  ): number => {
    const aspect = viewportWidth / Math.max(viewportHeight, 1);
    const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const direction = new THREE.Vector3(
      Math.sin(theta) * Math.sin(phi),
      Math.cos(phi),
      Math.cos(theta) * Math.sin(phi),
    );
    const rotation = boardRotation.value;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const corners = [
      [-8.06, -8.06],
      [-8.06, 8.06],
      [8.06, -8.06],
      [8.06, 8.06],
    ];
    const fits = (distance: number): boolean => {
      fitCamera.position.copy(direction).multiplyScalar(distance).add(cameraTarget);
      fitCamera.lookAt(cameraTarget);
      fitCamera.updateMatrixWorld();
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (const [x, z] of corners) {
        const worldX = x! * cos + z! * sin;
        const worldZ = -x! * sin + z! * cos;
        const point = new THREE.Vector3(worldX, 0.22, worldZ).applyMatrix4(fitCamera.matrixWorldInverse);
        const depth = Math.max(0.1, -point.z);
        const projectedX = point.x / (depth * tangent * aspect);
        const projectedY = point.y / (depth * tangent);
        minX = Math.min(minX, projectedX);
        maxX = Math.max(maxX, projectedX);
        minY = Math.min(minY, projectedY);
        maxY = Math.max(maxY, projectedY);
      }
      return maxX - minX <= 1.88 && maxY - minY <= 1.88;
    };
    let low = 5,
      high = 110;
    for (let iteration = 0; iteration < 24; iteration += 1) {
      const middle = (low + high) / 2;
      if (fits(middle)) high = middle;
      else low = middle;
    }
    return high;
  };
  const fitDistance = { value: getFitDistance(width, height) };
  const cameraDistance = { value: fitDistance.value };
  const cameraGoal = { theta: orbit.theta, phi: orbit.phi, distance: cameraDistance.value };
  const activePreset: { value: CameraPreset } = { value: 'isometric' };
  const setCameraPosition = (now = Date.now()) => {
    const distance = cameraDistance.value;
    camera.position.set(
      Math.sin(orbit.theta) * Math.sin(orbit.phi) * distance,
      Math.cos(orbit.phi) * distance,
      Math.cos(orbit.theta) * Math.sin(orbit.phi) * distance,
    );
    const remaining = Math.max(0, cameraShake.until - now);
    if (remaining > 0) {
      const fade = remaining / 240;
      const strength = cameraShake.intensity * fade;
      camera.position.x += Math.sin(now * 0.045) * strength;
      camera.position.y += Math.cos(now * 0.052) * strength * 0.55;
      camera.position.z += Math.sin(now * 0.038 + 1.2) * strength;
    }
    camera.lookAt(cameraTarget);
  };
  const triggerCameraShake = (intensity: number) => {
    cameraShake.intensity = Math.max(cameraShake.intensity, intensity);
    cameraShake.until = Date.now() + 240;
    scheduleRender();
  };
  setCameraPosition();

  scene.add(new THREE.HemisphereLight(0xc9d8ff, 0x0b1020, 1.15));
  const keyLight = new THREE.DirectionalLight(0xfff3d6, 2.7);
  keyLight.position.set(10, 20, 12);
  keyLight.castShadow = graphicsQuality === 'high';
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 4;
  keyLight.shadow.camera.far = 45;
  keyLight.shadow.camera.left = -11;
  keyLight.shadow.camera.right = 11;
  keyLight.shadow.camera.top = 11;
  keyLight.shadow.camera.bottom = -11;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);
  const rimLight = new THREE.PointLight(0xf2c14e, 17.6, 35, 1);
  rimLight.position.set(-10, 9, -10);
  scene.add(rimLight);
  const fillLight = new THREE.PointLight(0x4b7cf0, 10.4, 32, 1);
  fillLight.position.set(11, 7, -9);
  scene.add(fillLight);

  const table = new THREE.Mesh(
    sharedGeometry('ludo-table-geometry', () => new THREE.PlaneGeometry(80, 80)),
    sharedMaterial(
      'ludo-table-material',
      () =>
        new THREE.MeshStandardMaterial({ color: 0x060914, roughness: 0.85, metalness: 0.15, side: THREE.DoubleSide }),
    ),
  );
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.72;
  table.receiveShadow = true;
  scene.add(table);

  const boardRoot = new THREE.Group();
  scene.add(boardRoot);
  addBox(boardRoot, 0, -0.36, 0, 15.9, 0.68, 15.9, 0x0b1020);
  // Subtle Midnight & Gold outer trim rails
  addInstancedBoxes(
    boardRoot,
    [
      { x: 0, y: -0.02, z: -7.96, color: GOLD },
      { x: 0, y: -0.02, z: 7.96, color: GOLD },
      { x: -7.96, y: -0.02, z: 0, color: GOLD, rotationY: Math.PI / 2 },
      { x: 7.96, y: -0.02, z: 0, color: GOLD, rotationY: Math.PI / 2 },
    ],
    16.12,
    0.16,
    0.2,
    'board-gold-rail-material',
  );

  const baseQuads: Array<{ color: LudoPlayerColor; x: number; z: number }> = [
    { color: 'red', x: -4.5, z: -4.5 },
    { color: 'green', x: 4.5, z: -4.5 },
    { color: 'yellow', x: 4.5, z: 4.5 },
    { color: 'blue', x: -4.5, z: 4.5 },
  ];
  addInstancedBoxes(
    boardRoot,
    baseQuads.map((base) => ({ x: base.x, y: 0.02, z: base.z, color: YARD_FILL[base.color] })),
    5.82,
    0.14,
    5.82,
    'board-base-material',
  );
  const outlineBars = baseQuads.flatMap((base) => [
    { x: base.x, y: 0.1, z: base.z - 3.025, color: COLORS[base.color] },
    { x: base.x, y: 0.1, z: base.z + 3.025, color: COLORS[base.color] },
    { x: base.x - 3.025, y: 0.1, z: base.z, color: COLORS[base.color], rotationY: Math.PI / 2 },
    { x: base.x + 3.025, y: 0.1, z: base.z, color: COLORS[base.color], rotationY: Math.PI / 2 },
  ]);
  addInstancedBoxes(boardRoot, outlineBars, 5.82, 0.16, 0.18, 'board-outline-material');
  addInstancedBoxes(
    boardRoot,
    baseQuads.map((base) => ({ x: base.x, y: 0.04, z: base.z, color: 0x0e152b })),
    4.55,
    0.16,
    4.55,
    'board-yard-inset-material',
  );

  const trackBase: Array<{ x: number; y: number; z: number; color: number }> = [];
  const trackBaseSafe: Array<{ x: number; y: number; z: number; color: number }> = [];
  const trackBaseStartByColor: Record<LudoPlayerColor, Array<{ x: number; y: number; z: number; color: number }>> = {
    red: [],
    green: [],
    yellow: [],
    blue: [],
  };
  const trackTop: Array<{ x: number; y: number; z: number; color: number }> = [];
  const trackTopSafe: Array<{ x: number; y: number; z: number; color: number }> = [];
  const trackStartByColor: Record<LudoPlayerColor, Array<{ x: number; y: number; z: number; color: number }>> = {
    red: [],
    green: [],
    yellow: [],
    blue: [],
  };
  const safeStars: Array<{ x: number; z: number }> = [];
  LUDO_TRACK_COORDINATES.forEach((position, index) => {
    const startColor = LUDO_PLAYER_COLORS.find((color) => LUDO_START_INDICES[color] === index);
    const isSafe = LUDO_SAFE_TRACK_INDICES.includes(index as (typeof LUDO_SAFE_TRACK_INDICES)[number]);
    const baseTile = {
      x: position.col - 7,
      y: 0.02,
      z: position.row - 7,
      color: startColor ? YARD_FILL[startColor] : isSafe ? SAFE_TILE_COLOR : TRACK_COLOR,
    };
    if (startColor) trackBaseStartByColor[startColor].push(baseTile);
    else if (isSafe) trackBaseSafe.push(baseTile);
    else trackBase.push(baseTile);
    const tileTop = {
      x: position.col - 7,
      y: 0.095,
      z: position.row - 7,
      color: startColor ? YARD_FILL[startColor] : isSafe ? SAFE_TILE_INSET : TRACK_INSET_COLOR,
    };
    if (startColor) trackStartByColor[startColor].push(tileTop);
    else if (isSafe) trackTopSafe.push(tileTop);
    else trackTop.push(tileTop);
    if (isSafe) {
      safeStars.push({ x: position.col - 7, z: position.row - 7 });
    }
  });
  addInstancedBoxes(boardRoot, trackBase, 0.91, 0.13, 0.91, 'board-track-base-material');
  addInstancedBoxes(boardRoot, trackBaseSafe, 0.91, 0.13, 0.91, 'board-track-safe-material');
  LUDO_PLAYER_COLORS.forEach((color) => {
    addInstancedBoxes(boardRoot, trackBaseStartByColor[color], 0.91, 0.13, 0.91, 'board-track-start-base-' + color);
  });
  addInstancedBoxes(boardRoot, trackTop, 0.76, 0.045, 0.76, 'board-track-base-material');
  addInstancedBoxes(boardRoot, trackTopSafe, 0.76, 0.045, 0.76, 'board-track-safe-material');
  LUDO_PLAYER_COLORS.forEach((color) => {
    addInstancedBoxes(boardRoot, trackStartByColor[color], 0.76, 0.045, 0.76, 'board-track-start-' + color);
  });
  addInstancedStars(boardRoot, safeStars);

  const laneBase: Array<{ x: number; y: number; z: number; color: number }> = [];
  const laneTopByColor: Record<LudoPlayerColor, Array<{ x: number; y: number; z: number; color: number }>> = {
    red: [],
    green: [],
    yellow: [],
    blue: [],
  };
  const yardDiscs: Array<{ x: number; y: number; z: number; color: number }> = [];
  const yardEdges: Array<{ x: number; y: number; z: number; color: number }> = [];
  const yardSymbols: Array<{ color: LudoPlayerColor; x: number; z: number }> = [];
  LUDO_PLAYER_COLORS.forEach((color) => {
    LUDO_HOME_LANES[color].forEach((position) => {
      laneBase.push({ x: position.col - 7, y: 0.02, z: position.row - 7, color: YARD_FILL[color] });
      laneTopByColor[color].push({ x: position.col - 7, y: 0.1, z: position.row - 7, color: YARD_FILL[color] });
    });
    LUDO_YARD_POSITIONS[color].forEach((position) => {
      const x = position.col - 7,
        z = position.row - 7;
      yardDiscs.push({ x, y: 0.14, z, color: 0x17203f });
      yardEdges.push({ x, y: 0.18, z, color: COLORS[color] });
      yardSymbols.push({ color, x, z });
    });
  });
  addInstancedBoxes(boardRoot, laneBase, 0.91, 0.14, 0.91, 'board-lane-base-material');
  LUDO_PLAYER_COLORS.forEach((color) => {
    addInstancedBoxes(boardRoot, laneTopByColor[color], 0.74, 0.04, 0.74, 'board-lane-top-' + color);
  });
  const yardDiscMesh = new THREE.InstancedMesh(
    sharedGeometry('yard-disc-geometry', () => new THREE.CylinderGeometry(0.42, 0.46, 0.08, 24)),
    sharedMaterial(
      'yard-disc-material',
      () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.35 }),
    ),
    yardDiscs.length,
  );
  const yardEdgeMesh = new THREE.InstancedMesh(
    sharedGeometry('yard-edge-geometry', () => new THREE.TorusGeometry(0.42, 0.028, 10, 28)),
    sharedMaterial(
      'yard-edge-material',
      () => new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.65, roughness: 0.25 }),
    ),
    yardEdges.length,
  );
  const yardTransform = new THREE.Object3D();
  yardDiscs.forEach((item, index) => {
    yardTransform.position.set(item.x, item.y, item.z);
    yardTransform.rotation.set(0, 0, 0);
    yardTransform.updateMatrix();
    yardDiscMesh.setMatrixAt(index, yardTransform.matrix);
    yardDiscMesh.setColorAt(index, new THREE.Color(item.color));
    yardTransform.position.set(item.x, item.y + 0.06, item.z);
    yardTransform.rotation.set(Math.PI / 2, 0, 0);
    yardTransform.updateMatrix();
    yardEdgeMesh.setMatrixAt(index, yardTransform.matrix);
    yardEdgeMesh.setColorAt(index, new THREE.Color(yardEdges[index]!.color));
  });
  yardDiscMesh.instanceMatrix.needsUpdate = true;
  yardEdgeMesh.instanceMatrix.needsUpdate = true;
  if (yardDiscMesh.instanceColor) yardDiscMesh.instanceColor.needsUpdate = true;
  if (yardEdgeMesh.instanceColor) yardEdgeMesh.instanceColor.needsUpdate = true;
  yardDiscMesh.receiveShadow = true;
  yardDiscMesh.castShadow = true;
  boardRoot.add(yardDiscMesh, yardEdgeMesh);
  addInstancedYardSymbols(boardRoot, yardSymbols);
  // Four small wedges form the classic colored home centre.
  const centerColors = [LANE_FILL.red, LANE_FILL.green, LANE_FILL.yellow, LANE_FILL.blue];
  // The extruded XY face becomes XZ after rotation; depth runs down into the centre base.
  const wedgePoints = [
    [
      [-1.48, -1.48],
      [0, 0],
      [-1.48, 1.48],
    ],
    [
      [-1.48, -1.48],
      [1.48, -1.48],
      [0, 0],
    ],
    [
      [1.48, -1.48],
      [1.48, 1.48],
      [0, 0],
    ],
    [
      [-1.48, 1.48],
      [0, 0],
      [1.48, 1.48],
    ],
  ];
  wedgePoints.forEach((points, index) => {
    const shape = new THREE.Shape();
    shape.moveTo(points[0]![0], points[0]![1]);
    shape.lineTo(points[1]![0], points[1]![1]);
    shape.lineTo(points[2]![0], points[2]![1]);
    shape.closePath();
    const wedgeGeometry = new THREE.ExtrudeGeometry(shape, {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    wedgeGeometry.rotateX(Math.PI / 2);
    const color = (['red', 'green', 'yellow', 'blue'] as const)[index]!;
    const wedge = new THREE.Mesh(
      wedgeGeometry,
      new THREE.MeshStandardMaterial({
        color: centerColors[index],
        side: THREE.DoubleSide,
        roughness: 0.25,
        metalness: 0.35,
        emissive: YARD_FILL[color],
        emissiveIntensity: 0.25,
      }),
    );
    wedge.position.y = 0.22;
    wedge.receiveShadow = true;
    boardRoot.add(wedge);
  });
  const centerPedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.58, 0.68, 0.26, 32),
    new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.88, roughness: 0.24 }),
  );
  centerPedestal.position.y = 0.18;
  centerPedestal.castShadow = true;
  boardRoot.add(centerPedestal);
  const finialGeometry = new THREE.ExtrudeGeometry(createStarShape(0.36, 0.16), {
    depth: 0.09,
    bevelEnabled: true,
    bevelSize: 0.02,
    bevelThickness: 0.02,
    bevelSegments: 2,
  });
  finialGeometry.center();
  const finial = new THREE.Mesh(
    finialGeometry,
    new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.88, roughness: 0.22 }),
  );
  finial.position.y = 0.64;
  finial.castShadow = true;
  boardRoot.add(finial);

  const targetBeacon = new THREE.Group();
  const beaconRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.04, 12, 32),
    new THREE.MeshBasicMaterial({ color: GOLD }),
  );
  beaconRing.rotation.x = Math.PI / 2;
  const beaconGlow = new THREE.Mesh(
    new THREE.CircleGeometry(0.38, 32),
    new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.26, depthWrite: false }),
  );
  beaconGlow.rotation.x = -Math.PI / 2;
  targetBeacon.add(beaconRing, beaconGlow);
  targetBeacon.userData.ringMaterial = beaconRing.material;
  targetBeacon.userData.glowMaterial = beaconGlow.material;
  targetBeacon.visible = false;
  boardRoot.add(targetBeacon);

  // The die mirrors the authoritative roll while remaining clear of the four home wedges.
  const die = buildDie(boardRoot);
  let lastRollSequence = -1;

  const tokenMeshes: TokenMesh[] = [];
  const tokenRaycastMeshes: THREE.Object3D[] = [];
  const tokenByKey = new Map<string, TokenMesh>();
  const ripples: Array<{ mesh: THREE.Mesh; born: number; duration: number }> = [];
  const sparks: Array<{ mesh: THREE.Mesh; vx: number; vy: number; vz: number; born: number; duration: number }> = [];
  const spawnRipple = (x: number, z: number, color: number) => {
    const mesh = new THREE.Mesh(
      sharedGeometry('fx-ripple-geo', () => new THREE.RingGeometry(0.18, 0.34, 28)),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.16, z);
    boardRoot.add(mesh);
    ripples.push({ mesh, born: Date.now(), duration: 520 });
  };
  const spawnCaptureBurst = (x: number, z: number, color: number) => {
    const count = 24;
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2;
      const speed = 1.8 + (i % 3) * 0.65;
      const mesh = new THREE.Mesh(
        sharedGeometry('fx-spark-geo', () => new THREE.OctahedronGeometry(0.075, 0)),
        new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? GOLD : color, transparent: true, opacity: 0.95 }),
      );
      mesh.position.set(x, 0.35, z);
      boardRoot.add(mesh);
      sparks.push({
        mesh,
        vx: Math.cos(angle) * speed,
        vy: 2.4 + (i % 2) * 0.9,
        vz: Math.sin(angle) * speed,
        born: Date.now(),
        duration: 560,
      });
    }
  };
  const raycaster = new THREE.Raycaster();
  raycaster.layers.set(1);
  const pointer = new THREE.Vector2();
  const updateTargetBeacon = (game: LudoPublicView | null) => {
    if (!game) return;
    const selectedIsLegal = selectedTokenIndex !== null && game.legalTokenIndices.includes(selectedTokenIndex);
    const beaconTokenIndex = selectedIsLegal
      ? selectedTokenIndex
      : game.legalTokenIndices.length === 1
        ? game.legalTokenIndices[0]!
        : null;
    const activePlayer = game.players.find((player) => player.id === game.viewerPlayerId);
    if (
      game.phase !== 'awaiting_move' ||
      game.currentPlayerId !== game.viewerPlayerId ||
      !activePlayer ||
      beaconTokenIndex === null ||
      game.diceValue === null
    ) {
      targetBeacon.visible = false;
      return;
    }
    const currentSteps = activePlayer.tokens[beaconTokenIndex] ?? -1;
    const targetSteps = currentSteps < 0 ? 0 : currentSteps + game.diceValue;
    const destination =
      targetSteps <= 56 ? getLudoBoardPosition(activePlayer.color, targetSteps, beaconTokenIndex) : null;
    if (!destination) {
      targetBeacon.visible = false;
      return;
    }
    const trackIndex = targetSteps <= 50 ? (LUDO_START_INDICES[activePlayer.color] + targetSteps) % 52 : null;
    const safeDestination =
      trackIndex === null || LUDO_SAFE_TRACK_INDICES.includes(trackIndex as (typeof LUDO_SAFE_TRACK_INDICES)[number]);
    const willCapture =
      trackIndex !== null &&
      !safeDestination &&
      game.players.some(
        (player) =>
          player.id !== activePlayer.id &&
          player.tokens.some(
            (steps) => steps >= 0 && steps <= 50 && (LUDO_START_INDICES[player.color] + steps) % 52 === trackIndex,
          ),
      );
    targetBeacon.position.set(destination.col - 7, 0.14, destination.row - 7);
    const beaconColor = willCapture ? 0xff3b5c : GOLD;
    (targetBeacon.userData.ringMaterial as THREE.MeshBasicMaterial).color.setHex(beaconColor);
    (targetBeacon.userData.glowMaterial as THREE.MeshBasicMaterial).color.setHex(beaconColor);
    targetBeacon.visible = true;
  };

  const update = (
    game: LudoPublicView,
    previousGame: LudoPublicView | null,
    diceRollSequence: number,
    lastDiceRoll: DiceRollRecord | null = null,
  ) => {
    const now = Date.now();
    const tokenRecords = game.players.flatMap((player) =>
      player.tokens.map((steps, tokenIndex) => ({
        player,
        steps,
        tokenIndex,
        key: player.id + ':' + tokenIndex,
        position: getLudoBoardPosition(player.color, steps, tokenIndex),
      })),
    );
    const stackedTokens = new Map<string, typeof tokenRecords>();
    tokenRecords.forEach((record) => {
      if (record.steps < 0 || !record.position) return;
      const cellKey = record.position.row + ':' + record.position.col;
      const group = stackedTokens.get(cellKey) ?? [];
      group.push(record);
      stackedTokens.set(cellKey, group);
    });

    const activeKeys = new Set<string>();
    tokenRecords.forEach((record) => {
      activeKeys.add(record.key);
      let token = tokenByKey.get(record.key);
      if (!token) {
        token = makeToken(record.player.color, record.tokenIndex);
        token.userData.playerId = record.player.id;
        token.userData.tokenIndex = record.tokenIndex;
        tokenByKey.set(record.key, token);
        tokenMeshes.push(token);
        tokenRaycastMeshes.push(token);
        boardRoot.add(token);
      }
      if (!record.position) return;

      const stack = record.steps >= 0 ? (stackedTokens.get(record.position.row + ':' + record.position.col) ?? []) : [];
      const stackIndex = stack.findIndex((entry) => entry.key === record.key);
      const pileOffsets: ReadonlyArray<readonly [number, number]> = [
        [-0.19, -0.19],
        [0.19, -0.19],
        [-0.19, 0.19],
        [0.19, 0.19],
      ];
      const offset = stack.length > 1 ? (pileOffsets[stackIndex] ?? [0, 0]) : [0, 0];
      token.scale.setScalar(stack.length > 1 ? 1 : 1.2);
      const target = new THREE.Vector3(
        record.position.col - 7 + offset[0],
        record.steps === -1 ? 0.18 : 0.12,
        record.position.row - 7 + offset[1],
      );
      const priorPlayer = previousGame?.players.find((player) => player.id === record.player.id);
      const priorSteps = priorPlayer?.tokens[record.tokenIndex];
      if (priorSteps !== undefined && priorSteps !== record.steps) {
        const start = token.position.clone();
        const isCapture = record.steps === -1 && priorSteps >= 0;
        const points: THREE.Vector3[] = [];
        if (isCapture) {
          points.push(target.clone());
        } else {
          const firstStep = priorSteps < 0 ? 0 : priorSteps + 1;
          for (let step = firstStep; step <= record.steps; step += 1) {
            const position = getLudoBoardPosition(record.player.color, step, record.tokenIndex);
            if (position) points.push(new THREE.Vector3(position.col - 7, 0.12, position.row - 7));
          }
          if (points.length > 0) points[points.length - 1] = target.clone();
        }
        if (points.length > 0) {
          if (isCapture) {
            spawnRipple(start.x, start.z, 0xff3b5c);
            spawnCaptureBurst(start.x, start.z, COLORS[record.player.color]);
          } else {
            spawnRipple(target.x, target.z, GOLD);
          }
          if (isCapture) triggerCameraShake(0.14);
          token.userData.animation = {
            start,
            points,
            startedAt: now,
            duration: isCapture ? 320 : Math.max(80, points.length * 55),
            capture: isCapture,
          };
        } else {
          token.position.copy(target);
          token.userData.animation = undefined;
        }
      } else if (!token.userData.positioned) {
        token.position.copy(target);
        token.userData.positioned = true;
      }
      token.userData.target = target;
      token.userData.positioned = true;
      const tokenIndex = record.tokenIndex;
      token.userData.legal =
        game.phase === 'awaiting_move' &&
        game.currentPlayerId === game.viewerPlayerId &&
        record.player.id === game.viewerPlayerId &&
        game.legalTokenIndices.includes(tokenIndex);
      const halo = token.userData.halo;
      if (halo) {
        halo.visible = Boolean(token.userData.legal);
        halo.scale.setScalar(token.userData.legal ? 1.12 : 1);
        (halo.material as THREE.MeshBasicMaterial).opacity = token.userData.legal ? 0.72 : 0;
      }
      const numberBadge = token.userData.numberBadge;
      if (numberBadge) {
        numberBadge.visible = Boolean(token.userData.legal);
      }
    });

    for (const [key, token] of tokenByKey) {
      if (activeKeys.has(key)) continue;
      boardRoot.remove(token);
      tokenByKey.delete(key);
      const meshIndex = tokenMeshes.indexOf(token);
      if (meshIndex >= 0) tokenMeshes.splice(meshIndex, 1);
      const rayIndex = tokenRaycastMeshes.indexOf(token);
      if (rayIndex >= 0) tokenRaycastMeshes.splice(rayIndex, 1);
      token.userData.animation = undefined;
    }

    const centralDie = getCentralDieDisplay({
      diceValue: game.diceValue,
      currentPlayerId: game.currentPlayerId,
      lastDiceRoll,
    });
    const activeRollSequence = centralDie.sequence > 0 ? centralDie.sequence : diceRollSequence;
    if (activeRollSequence !== lastRollSequence && centralDie.value !== null) {
      lastRollSequence = activeRollSequence;
      const targetEulerByValue: Record<number, THREE.Euler> = {
        1: new THREE.Euler(0, 0, 0),
        2: new THREE.Euler(-Math.PI / 2, 0, 0),
        3: new THREE.Euler(0, 0, Math.PI / 2),
        4: new THREE.Euler(0, 0, -Math.PI / 2),
        5: new THREE.Euler(Math.PI / 2, 0, 0),
        6: new THREE.Euler(Math.PI, 0, 0),
      };
      const targetEuler = targetEulerByValue[centralDie.value] ?? targetEulerByValue[1]!;
      const activeColor = game.players.find((player) => player.id === centralDie.playerId)?.color ?? 'blue';
      const startCorners: Record<LudoPlayerColor, readonly [number, number]> = {
        red: [-3.2, -3.2],
        green: [3.2, -3.2],
        yellow: [3.2, 3.2],
        blue: [-3.2, 3.2],
      };
      const startCorner = startCorners[activeColor];
      const rollCount = Number(die.userData.rollCount ?? 0) + 1;
      die.userData.rollCount = rollCount;
      const yaw = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        (((rollCount * 3) % 9) - 4) * 0.055,
      );
      const targetQuaternion = new THREE.Quaternion().setFromEuler(targetEuler).premultiply(yaw);
      const startPosition = new THREE.Vector3(startCorner[0], 2.2, startCorner[1]);
      const endPosition = new THREE.Vector3(0, 1.38, 0);
      die.position.copy(startPosition);
      die.userData.rollAnimation = {
        startedAt: now,
        duration: 620,
        startPosition,
        endPosition,
        startQuaternion: die.quaternion.clone(),
        targetQuaternion,
        spinAxis: new THREE.Vector3(0.72 + (rollCount % 3) * 0.12, 0.9, 0.46).normalize(),
      };
      if (centralDie.value === 6) triggerCameraShake(0.075);
      if (selectedTokenIndex !== null && !game.legalTokenIndices.includes(selectedTokenIndex))
        selectedTokenIndex = null;
    }
    if (selectedTokenIndex !== null && !game.legalTokenIndices.includes(selectedTokenIndex)) selectedTokenIndex = null;
    updateTargetBeacon(game);
    scheduleRender();
  };

  const render = (deltaMs: number): boolean => {
    const now = Date.now();
    const blend = 1 - Math.exp(-Math.max(1, deltaMs) / 95);
    let animating = false;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
    const cameraDelta =
      Math.abs(cameraGoal.theta - orbit.theta) +
      Math.abs(cameraGoal.phi - orbit.phi) +
      Math.abs(cameraGoal.distance - cameraDistance.value);
    if (cameraDelta > 0.002) {
      orbit.theta += (cameraGoal.theta - orbit.theta) * blend;
      orbit.phi += (cameraGoal.phi - orbit.phi) * blend;
      cameraDistance.value += (cameraGoal.distance - cameraDistance.value) * blend;
      setCameraPosition(now);
      animating = true;
    }
    if (cameraShake.until > now) {
      setCameraPosition(now);
      animating = true;
    } else cameraShake.intensity = 0;

    tokenMeshes.forEach((token) => {
      const animation = token.userData.animation;
      const target = token.userData.target;
      if (animation) {
        const progress = THREE.MathUtils.clamp((now - animation.startedAt) / animation.duration, 0, 1);
        const segmentPosition = progress * animation.points.length;
        const segmentIndex = Math.min(animation.points.length - 1, Math.floor(segmentPosition));
        const segmentProgress = progress >= 1 ? 1 : segmentPosition - segmentIndex;
        const eased = segmentProgress * segmentProgress * (3 - 2 * segmentProgress);
        const from = segmentIndex === 0 ? animation.start : animation.points[segmentIndex - 1]!;
        const to = animation.points[segmentIndex]!;
        token.position.lerpVectors(from, to, eased);
        const hop = animation.capture ? Math.sin(progress * Math.PI) * 3.2 : Math.sin(segmentProgress * Math.PI) * 0.92;
        token.position.y += hop;
        if (progress >= 1) {
          if (target) token.position.copy(target);
          token.userData.animation = undefined;
        } else {
          animating = true;
        }
      } else if (target) {
        const distance = token.position.distanceTo(target);
        if (distance > 0.004) {
          token.position.lerp(target, blend);
          animating = true;
        } else {
          token.position.copy(target);
        }
      }
      const halo = token.userData.halo;
      const numberBadge = token.userData.numberBadge;
      if (token.userData.legal && halo) {
        halo.visible = true;
        halo.scale.setScalar(1 + pulse * 0.14);
        (halo.material as THREE.MeshBasicMaterial).opacity = 0.55 + pulse * 0.4;
        if (token.userData.bodyMaterial) token.userData.bodyMaterial.emissiveIntensity = 0.35 + pulse * 0.35;
        if (numberBadge) {
          numberBadge.visible = true;
          numberBadge.position.y = 1.48 + pulse * 0.1;
        }
        animating = true;
      } else if (halo) {
        halo.visible = false;
        (halo.material as THREE.MeshBasicMaterial).opacity = 0;
        if (token.userData.bodyMaterial) token.userData.bodyMaterial.emissiveIntensity = 0.22;
        if (numberBadge) numberBadge.visible = false;
      }
    });

    const rollAnimation = die.userData.rollAnimation as
      | {
          startedAt: number;
          duration: number;
          startPosition: THREE.Vector3;
          endPosition: THREE.Vector3;
          startQuaternion: THREE.Quaternion;
          targetQuaternion: THREE.Quaternion;
          spinAxis: THREE.Vector3;
        }
      | undefined;
    if (rollAnimation) {
      const progress = THREE.MathUtils.clamp((now - rollAnimation.startedAt) / rollAnimation.duration, 0, 1);
      const travelEase = 1 - Math.pow(1 - progress, 3);
      die.position.lerpVectors(rollAnimation.startPosition, rollAnimation.endPosition, travelEase);
      die.position.y += Math.sin(progress * Math.PI) * 0.36 * (1 - progress * 0.25);
      if (progress < 0.74) {
        const spin = new THREE.Quaternion().setFromAxisAngle(rollAnimation.spinAxis, (progress / 0.74) * Math.PI * 6.5);
        die.quaternion.copy(rollAnimation.startQuaternion).premultiply(spin);
      } else {
        const settle = THREE.MathUtils.clamp((progress - 0.74) / 0.26, 0, 1);
        const easedSettle = settle * settle * (3 - 2 * settle);
        const spin = new THREE.Quaternion().setFromAxisAngle(rollAnimation.spinAxis, Math.PI * 6.5);
        const settleStart = rollAnimation.startQuaternion.clone().premultiply(spin);
        die.quaternion.copy(settleStart).slerp(rollAnimation.targetQuaternion, easedSettle);
      }
      if (progress >= 1) {
        die.quaternion.copy(rollAnimation.targetQuaternion);
        die.position.copy(rollAnimation.endPosition);
        die.userData.rollAnimation = undefined;
      } else animating = true;
    }
    updateTargetBeacon(gameRef.current);
    if (targetBeacon.visible) {
      targetBeacon.scale.setScalar(0.95 + pulse * 0.16);
      animating = true;
    }
    if (animating) finial.rotation.y += (deltaMs / 1000) * 0.85;
    for (let i = ripples.length - 1; i >= 0; i -= 1) {
      const fx = ripples[i]!;
      const t = (now - fx.born) / fx.duration;
      if (t >= 1) {
        boardRoot.remove(fx.mesh);
        (fx.mesh.material as THREE.Material).dispose();
        ripples.splice(i, 1);
      } else {
        fx.mesh.scale.setScalar(1 + t * 2.4);
        (fx.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
        animating = true;
      }
    }
    const dt = Math.min(0.05, Math.max(0.001, deltaMs / 1000));
    for (let i = sparks.length - 1; i >= 0; i -= 1) {
      const sp = sparks[i]!;
      const t = (now - sp.born) / sp.duration;
      if (t >= 1) {
        boardRoot.remove(sp.mesh);
        (sp.mesh.material as THREE.Material).dispose();
        sparks.splice(i, 1);
      } else {
        sp.vy -= 7.5 * dt;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.y = Math.max(0.12, sp.mesh.position.y + sp.vy * dt);
        sp.mesh.position.z += sp.vz * dt;
        (sp.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
        animating = true;
      }
    }
    return animating;
  };
  const gameRef: { current: LudoPublicView | null } = { current: null };
  const api: SceneApi & {
    update: (game: LudoPublicView, diceRollSequence: number, lastDiceRoll?: DiceRollRecord | null) => void;
    hitTest: (x: number, y: number) => number | null;
    orbit: (dx: number, dy: number) => void;
    zoom: (scale: number) => void;
  } = {
    update: (game, diceRollSequence, lastDiceRoll = null) => {
      if (stopped) return;
      try {
        const previousGame = gameRef.current;
        gameRef.current = game;
        update(game, previousGame, diceRollSequence, lastDiceRoll);
      } catch (cause) {
        reportError('LudoScene3D update', cause);
      }
    },
    setPreset: (preset) => {
      activePreset.value = preset;
      const config = CAMERA_PRESETS[preset];
      cameraGoal.theta = config.theta;
      cameraGoal.phi = config.phi;
      cameraTarget.y = config.targetY;
      cameraGoal.distance = getFitDistance(viewportSize.width, viewportSize.height, cameraGoal.theta, cameraGoal.phi);
      fitDistance.value = cameraGoal.distance;
      scheduleRender();
    },
    setOrientation: (color) => {
      const seatRotation = SEAT_ROTATION_BY_COLOR[color];
      boardRotation.value = FLIP_BOARD_FOR_SEAT ? seatRotation + Math.PI : seatRotation;
      boardRoot.rotation.y = boardRotation.value;
      fitDistance.value = getFitDistance(viewportSize.width, viewportSize.height, cameraGoal.theta, cameraGoal.phi);
      cameraGoal.distance = fitDistance.value;
      scheduleRender();
    },
    setGraphicsQuality: (quality) => applyGraphicsQuality(quality),
    selectToken: (tokenIndex) => {
      selectedTokenIndex = tokenIndex;
      scheduleRender();
    },
    resize: (nextWidth, nextHeight) => {
      const safeWidth = Math.max(Math.round(nextWidth), 1);
      const safeHeight = Math.max(Math.round(nextHeight), 1);
      viewportSize.width = safeWidth;
      viewportSize.height = safeHeight;
      camera.aspect = safeWidth / safeHeight;
      camera.updateProjectionMatrix();
      canvas.width = safeWidth;
      canvas.height = safeHeight;
      canvas.clientWidth = safeWidth;
      canvas.clientHeight = safeHeight;
      renderer.setSize(safeWidth, safeHeight, false);
      renderer.setViewport(0, 0, safeWidth, safeHeight);
      gl.viewport(0, 0, safeWidth, safeHeight);
      fitDistance.value = getFitDistance(safeWidth, safeHeight, cameraGoal.theta, cameraGoal.phi);
      cameraGoal.distance = fitDistance.value;
      cameraDistance.value = fitDistance.value;
      setCameraPosition();
      scheduleRender();
    },
    syncViewport: () => {
      if (stopped) return;
      const bw = gl.drawingBufferWidth;
      const bh = gl.drawingBufferHeight;
      if (bw > 0 && bh > 0 && (bw !== viewportSize.width || bh !== viewportSize.height)) {
        api.resize(bw, bh);
      } else {
        renderer.setViewport(0, 0, viewportSize.width, viewportSize.height);
        gl.viewport(0, 0, viewportSize.width, viewportSize.height);
        scheduleRender();
      }
    },
    orbit: (dx, dy) => {
      cameraGoal.theta -= dx * 0.008;
      cameraGoal.phi = THREE.MathUtils.clamp(cameraGoal.phi + dy * 0.005, 0.22, 1.35);
      scheduleRender();
    },
    zoom: (scale) => {
      cameraGoal.distance = THREE.MathUtils.clamp(
        cameraGoal.distance / scale,
        fitDistance.value * 0.62,
        fitDistance.value * 1.45,
      );
      scheduleRender();
    },
    hitTest: (x, y) => {
      camera.updateMatrixWorld();
      const tap = new THREE.Vector2(x, y);
      let nearestIndex: number | null = null;
      // Eleven percent of the stage gives a generous thumb-friendly target around each pawn's visual centre.
      // Resolve overlaps by nearest projected centre instead of ray-depth order.
      let nearestDistance = Math.min(viewportSize.width, viewportSize.height) * 0.11;
      tokenByKey.forEach((token) => {
        if (!token.userData.legal) return;
        const center = token.getWorldPosition(new THREE.Vector3());
        center.y += 0.52;
        const world = center.project(camera);
        const screen = new THREE.Vector2(
          (world.x + 1) * 0.5 * viewportSize.width,
          (1 - world.y) * 0.5 * viewportSize.height,
        );
        const distance = screen.distanceTo(tap);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestIndex = token.userData.tokenIndex ?? null;
        }
      });
      if (nearestIndex !== null) return nearestIndex;

      pointer.set((x / viewportSize.width) * 2 - 1, -(y / viewportSize.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(tokenRaycastMeshes, true);
      for (const hit of hits) {
        let item: THREE.Object3D | null = hit.object;
        while (item && !tokenByKey.has(String(item.userData.playerId) + ':' + String(item.userData.tokenIndex))) {
          item = item.parent;
        }
        if (!item) continue;
        const playerId = item.userData.playerId as string;
        const tokenIndex = item.userData.tokenIndex as number;
        const token = tokenByKey.get(playerId + ':' + tokenIndex);
        if (token?.userData.legal) return tokenIndex;
      }
      return null;
    },
    dispose: () => {
      stopAnimation();
      const localGeometries = new Set<THREE.BufferGeometry>();
      const localMaterials = new Set<THREE.Material>();
      const cachedGeometries = new Set(sharedGeometries.values());
      const cachedMaterials = new Set(sharedMaterials.values());
      const localTextures = new Set<THREE.Texture>();
      if (scene.background instanceof THREE.Texture) localTextures.add(scene.background);
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry && !cachedGeometries.has(mesh.geometry)) localGeometries.add(mesh.geometry);
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((material) => {
            if (!cachedMaterials.has(material)) localMaterials.add(material);
            const map = (material as THREE.MeshStandardMaterial).map;
            if (map) localTextures.add(map);
          });
        } else if (mesh.material && !cachedMaterials.has(mesh.material)) {
          localMaterials.add(mesh.material);
          const map = (mesh.material as THREE.MeshStandardMaterial).map;
          if (map) localTextures.add(map);
        }
      });
      localGeometries.forEach((geometry) => geometry.dispose());
      localMaterials.forEach((material) => material.dispose());
      localTextures.forEach((texture) => texture.dispose());
      renderer.dispose();
      activeSceneCount = Math.max(0, activeSceneCount - 1);
      if (activeSceneCount === 0) {
        sharedGeometries.forEach((geometry) => geometry.dispose());
        sharedMaterials.forEach((material) => material.dispose());
        sharedGeometries.clear();
        sharedMaterials.clear();
      }
    },
  };

  // GLView has no DOM canvas, so provide the small surface adapter Three expects.
  const canvas = {
    width,
    height,
    clientWidth: width,
    clientHeight: height,
    style: {},
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    getContext: () => gl,
  };
  const renderer = createThreeRenderer(gl, canvas as unknown as HTMLCanvasElement);
  activeSceneCount += 1;
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  applyGraphicsQuality = (quality) => {
    graphicsQuality = quality;
    const enabled = quality === 'high';
    renderer.shadowMap.enabled = enabled;
    keyLight.castShadow = enabled;
    renderer.shadowMap.needsUpdate = true;
    onGraphicsQualityChange?.(quality);
    scheduleRender();
  };
  applyGraphicsQuality(graphicsQuality);

  let lastFrameAt = 0;
  let lastRenderedAt = 0;
  let lastDiagnosticsAt = 0;
  let overBudgetSince = 0;
  let loggedPopulatedFrame = false;
  const frameSamples: number[] = [];
  const tick = (timestamp: number) => {
    frameHandle = 0;
    if (stopped) return;
    try {
      if (lastRenderedAt > 0 && timestamp - lastRenderedAt < 1000 / MAX_RENDER_FPS) {
        frameHandle = requestAnimationFrame(tick);
        return;
      }
      const deltaMs = lastFrameAt === 0 ? 1000 / MAX_RENDER_FPS : Math.min(80, Math.max(1, timestamp - lastFrameAt));
      lastFrameAt = timestamp;
      lastRenderedAt = timestamp;
      const renderStartedAt = Date.now();
      if (
        gl.drawingBufferWidth > 0 &&
        gl.drawingBufferHeight > 0 &&
        (gl.drawingBufferWidth !== viewportSize.width || gl.drawingBufferHeight !== viewportSize.height)
      ) {
        api.resize(gl.drawingBufferWidth, gl.drawingBufferHeight);
      }
      renderer.setViewport(0, 0, viewportSize.width, viewportSize.height);
      const animating = render(deltaMs);
      renderer.render(scene, camera);
      gl.endFrameEXP();
      const frameTimeMs = Math.max(0, Date.now() - renderStartedAt);
      frameSamples.push(frameTimeMs);
      if (frameSamples.length > 90) frameSamples.shift();
      const averageFrameTime = frameSamples.reduce((sum, sample) => sum + sample, 0) / Math.max(1, frameSamples.length);
      if (averageFrameTime > FRAME_BUDGET_MS) {
        if (overBudgetSince === 0) overBudgetSince = Date.now();
        else if (graphicsQuality === 'high' && Date.now() - overBudgetSince >= 3000) applyGraphicsQuality('standard');
      } else overBudgetSince = 0;
      if (onDiagnostics && Date.now() - lastDiagnosticsAt >= 750) {
        lastDiagnosticsAt = Date.now();
        onDiagnostics({ drawCalls: renderer.info.render.calls, frameTimeMs: averageFrameTime, graphicsQuality });
      }
      if (!loggedPopulatedFrame && tokenByKey.size > 0) {
        loggedPopulatedFrame = true;
        console.info('[LudoScene3D] draw calls (source estimate vs populated runtime frame)', {
          beforeEstimated: 343,
          afterActual: renderer.info.render.calls,
          activeTokenCount: tokenByKey.size,
          playerCount: gameRef.current?.players.length ?? 0,
        });
      }
      if (animating && !stopped) frameHandle = requestAnimationFrame(tick);
    } catch (cause) {
      reportError('LudoScene3D on-demand render', cause);
    }
  };
  scheduleRender = () => {
    if (stopped || frameHandle !== 0) return;
    frameHandle = requestAnimationFrame(tick);
  };
  scheduleRender();
  return api;
}

export function LudoScene3D({
  game,
  diceRollSequence,
  lastDiceRoll = null,
  cameraPreset,
  onTokenPress,
  onError,
  graphicsQuality = 'high',
  onGraphicsQualityChange,
  onDiagnostics,
}: Props) {
  const sceneApi = useRef<ReturnType<typeof createScene> | null>(null);
  const gameRef = useRef(game);
  const diceRollSequenceRef = useRef(diceRollSequence);
  const lastDiceRollRef = useRef(lastDiceRoll);
  const cameraPresetRef = useRef(cameraPreset);
  const onTokenPressRef = useRef(onTokenPress);
  const graphicsQualityRef = useRef(graphicsQuality);
  const onGraphicsQualityChangeRef = useRef(onGraphicsQualityChange);
  const onDiagnosticsRef = useRef(onDiagnostics);
  const layoutSize = useRef({ width: 390, height: 410 });
  const surfaceSize = useRef({ width: 390, height: 410 });
  const gesture = useRef({
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    startDistance: 0,
    moved: false,
    lastTapAt: 0,
  });

  useEffect(() => {
    gameRef.current = game;
    diceRollSequenceRef.current = diceRollSequence;
    lastDiceRollRef.current = lastDiceRoll;
    try {
      sceneApi.current?.update(game, diceRollSequence, lastDiceRoll);
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      onError(new Error(`LudoScene3D update effect: ${error.message}`));
    }
  }, [game, diceRollSequence, lastDiceRoll, onError]);
  useEffect(() => {
    onTokenPressRef.current = onTokenPress;
  }, [onTokenPress]);
  useEffect(() => {
    graphicsQualityRef.current = graphicsQuality;
    sceneApi.current?.setGraphicsQuality(graphicsQuality);
  }, [graphicsQuality]);
  useEffect(() => {
    onGraphicsQualityChangeRef.current = onGraphicsQualityChange;
    onDiagnosticsRef.current = onDiagnostics;
  }, [onGraphicsQualityChange, onDiagnostics]);
  useEffect(() => {
    cameraPresetRef.current = cameraPreset;
    sceneApi.current?.setPreset(cameraPreset);
  }, [cameraPreset]);

  const tapActionTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resizeTimers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const glContext = useRef<ExpoWebGLRenderingContext | null>(null);
  const scheduleViewportSync = useCallback(() => {
    resizeTimers.current.forEach((timer) => clearTimeout(timer));
    resizeTimers.current = [];
    const sync = () => {
      const gl = glContext.current;
      if (!gl || !sceneApi.current) return;
      if (gl.drawingBufferWidth > 0 && gl.drawingBufferHeight > 0) {
        surfaceSize.current = { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight };
      }
      sceneApi.current.syncViewport();
    };
    sync();
    resizeTimers.current = [setTimeout(sync, 60), setTimeout(sync, 180), setTimeout(sync, 380), setTimeout(sync, 650)];
  }, []);
  const onContextCreate = useCallback(
    (gl: ExpoWebGLRenderingContext) => {
      try {
        glContext.current = gl;
        surfaceSize.current = { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight };
        const api = createScene(
          gl,
          gl.drawingBufferWidth,
          gl.drawingBufferHeight,
          (error) => {
            sceneApi.current?.dispose();
            sceneApi.current = null;
            onError(error);
          },
          graphicsQualityRef.current,
          (quality) => onGraphicsQualityChangeRef.current?.(quality),
          (diagnostics) => onDiagnosticsRef.current?.(diagnostics),
        );
        sceneApi.current = api;
        api.update(gameRef.current, diceRollSequenceRef.current, lastDiceRollRef.current);
        api.setOrientation(
          gameRef.current.players.find((p) => p.id === gameRef.current.viewerPlayerId)?.color ?? 'blue',
        );
        api.setPreset(cameraPresetRef.current);
        scheduleViewportSync();
      } catch (cause) {
        sceneApi.current?.dispose();
        sceneApi.current = null;
        const error = cause instanceof Error ? cause : new Error(String(cause));
        const reported = new Error(`LudoScene3D onContextCreate/createScene: ${error.message}`);
        reported.stack = error.stack ?? reported.stack;
        onError(reported);
      }
    },
    [onError, scheduleViewportSync],
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => {
          const touch = event.nativeEvent;
          const x = touch.locationX;
          const y = touch.locationY;
          gesture.current.startX = x;
          gesture.current.startY = y;
          gesture.current.lastX = x;
          gesture.current.lastY = y;
          gesture.current.moved = false;
          const touches = event.nativeEvent.touches ?? [];
          if (touches.length >= 2) {
            const dx = touches[0]!.pageX - touches[1]!.pageX;
            const dy = touches[0]!.pageY - touches[1]!.pageY;
            gesture.current.startDistance = Math.hypot(dx, dy);
          }
        },
        onPanResponderMove: (event) => {
          const touches = event.nativeEvent.touches ?? [];
          if (touches.length >= 2) {
            const dx = touches[0]!.pageX - touches[1]!.pageX;
            const dy = touches[0]!.pageY - touches[1]!.pageY;
            const distance = Math.hypot(dx, dy);
            if (distance > 0) {
              if (gesture.current.startDistance > 0) {
                const distanceDelta = Math.abs(distance - gesture.current.startDistance);
                if (distanceDelta > 3) {
                  gesture.current.moved = true;
                  gesture.current.lastTapAt = 0;
                  if (tapActionTimeout.current) clearTimeout(tapActionTimeout.current);
                  tapActionTimeout.current = null;
                  sceneApi.current?.zoom(distance / gesture.current.startDistance);
                }
              }
              gesture.current.startDistance = distance;
            }
            return;
          }
          const x = event.nativeEvent.locationX;
          const y = event.nativeEvent.locationY;
          const dx = x - gesture.current.lastX;
          const dy = y - gesture.current.lastY;
          if (Math.abs(x - gesture.current.startX) + Math.abs(y - gesture.current.startY) > 20) {
            gesture.current.moved = true;
            sceneApi.current?.orbit(dx, dy);
          }
          gesture.current.lastX = x;
          gesture.current.lastY = y;
        },
        onPanResponderRelease: (event) => {
          if (!gesture.current.moved) {
            const x = event.nativeEvent.locationX;
            const y = event.nativeEvent.locationY;
            const gl = glContext.current;
            if (gl && gl.drawingBufferWidth > 0 && gl.drawingBufferHeight > 0) {
              surfaceSize.current = { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight };
            }
            const tokenIndex =
              sceneApi.current?.hitTest(
                (x / Math.max(layoutSize.current.width, 1)) * surfaceSize.current.width,
                (y / Math.max(layoutSize.current.height, 1)) * surfaceSize.current.height,
              ) ?? null;
            if (tokenIndex !== null) {
              if (tapActionTimeout.current) clearTimeout(tapActionTimeout.current);
              tapActionTimeout.current = null;
              gesture.current.lastTapAt = 0;
              sceneApi.current?.selectToken(tokenIndex);
              onTokenPressRef.current(tokenIndex);
            } else {
              const now = Date.now();
              sceneApi.current?.selectToken(null);
              if (gesture.current.lastTapAt > 0 && now - gesture.current.lastTapAt <= 280) {
                gesture.current.lastTapAt = 0;
                sceneApi.current?.setPreset(cameraPresetRef.current);
              } else {
                gesture.current.lastTapAt = now;
              }
            }
          } else {
            gesture.current.lastTapAt = 0;
            if (tapActionTimeout.current) clearTimeout(tapActionTimeout.current);
            tapActionTimeout.current = null;
          }
          gesture.current.startDistance = 0;
        },
        onPanResponderTerminate: () => {
          gesture.current.startDistance = 0;
          gesture.current.lastTapAt = 0;
          if (tapActionTimeout.current) clearTimeout(tapActionTimeout.current);
          tapActionTimeout.current = null;
        },
      }),
    [],
  );

  useEffect(
    () => () => {
      if (tapActionTimeout.current) clearTimeout(tapActionTimeout.current);
      resizeTimers.current.forEach((timer) => clearTimeout(timer));
      resizeTimers.current = [];
      sceneApi.current?.dispose();
      sceneApi.current = null;
    },
    [],
  );

  return (
    <View
      style={styles.frame}
      onLayout={(event) => {
        layoutSize.current = {
          width: event.nativeEvent.layout.width,
          height: event.nativeEvent.layout.height,
        };
        scheduleViewportSync();
      }}
      {...panResponder.panHandlers}
    >
      <GLView style={styles.gl} onContextCreate={onContextCreate} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    height: '100%',
    overflow: 'hidden',
    borderRadius: 26,
    backgroundColor: '#05070E',
  },
  gl: { flex: 1, width: '100%', height: '100%' },
});
