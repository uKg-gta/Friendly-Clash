import { useCallback, useEffect, useMemo, useRef } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import * as THREE from 'three';
import { createThreeRenderer } from './createThreeRenderer.js';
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
    animation?: TokenAnimation;
    [key: string]: unknown;
  };
};
type SceneApi = {
  setPreset: (preset: CameraPreset) => void;
  setOrientation: (color: LudoPlayerColor) => void;
  resize: (width: number, height: number) => void;
  syncViewport: () => void;
  dispose: () => void;
};
type Props = {
  game: LudoPublicView;
  diceRollSequence: number;
  cameraPreset: CameraPreset;
  onTokenPress: (tokenIndex: number) => void;
  onError: (error: Error) => void;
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
        roughness: radius ? 0.72 : 0.88,
        metalness: radius ? 0.12 : 0.04,
      }),
  );
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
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
  const material = sharedMaterial(materialKey, () =>
    materialKey === 'board-outline-material'
      ? new THREE.MeshBasicMaterial({ color: 0xffffff })
      : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.28 }),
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
    const radius = i % 2 === 0 ? 0.29 : 0.13;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = sharedGeometry('safe-star-geometry', () => new THREE.ShapeGeometry(shape));
  const material = sharedMaterial(
    'safe-star-material',
    () => new THREE.MeshBasicMaterial({ color: GOLD, side: THREE.DoubleSide }),
  );
  const mesh = new THREE.InstancedMesh(geometry, material, positions.length);
  const transform = new THREE.Object3D();
  positions.forEach((position, index) => {
    transform.position.set(position.x, 0.145, position.z);
    transform.rotation.set(-Math.PI / 2, 0, 0);
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  parent.add(mesh);
}

function makeToken(color: LudoPlayerColor): TokenMesh {
  const group = new THREE.Group() as TokenMesh;
  group.userData = { legal: false };
  const colorValue = COLORS[color];

  const base = new THREE.Mesh(
    sharedGeometry('token-base-geometry', () => new THREE.CylinderGeometry(0.31, 0.31, 0.1, 20)),
    sharedMaterial(
      'token-base-material',
      () => new THREE.MeshStandardMaterial({ color: 0x090d18, metalness: 0.42, roughness: 0.48 }),
    ),
  );
  base.position.y = 0.08;
  group.add(base);

  const ring = new THREE.Mesh(
    sharedGeometry('token-ring-geometry', () => new THREE.TorusGeometry(0.28, 0.022, 6, 20)),
    sharedMaterial(
      `token-ring-material-${colorValue}`,
      () => new THREE.MeshStandardMaterial({ color: colorValue, emissive: colorValue, emissiveIntensity: 0.14 }),
    ),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.14;
  group.add(ring);

  const body = new THREE.Mesh(
    sharedGeometry('token-body-geometry', () => new THREE.CylinderGeometry(0.235, 0.3, 0.48, 20, 1, false)),
    sharedMaterial(
      `token-body-material-${colorValue}`,
      () => new THREE.MeshStandardMaterial({ color: colorValue, roughness: 0.42, metalness: 0.08 }),
    ),
  );
  body.position.y = 0.39;
  group.add(body);

  const dome = new THREE.Mesh(
    sharedGeometry(
      'token-dome-geometry',
      () => new THREE.SphereGeometry(0.235, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    ),
    sharedMaterial(
      `token-dome-material-${colorValue}`,
      () => new THREE.MeshStandardMaterial({ color: colorValue, roughness: 0.38, metalness: 0.06 }),
    ),
  );
  dome.position.y = 0.63;
  group.add(dome);

  const symbol = new THREE.Mesh(
    createSymbolGeometry(color, 0.19),
    sharedMaterial(
      'token-symbol-material',
      () => new THREE.MeshBasicMaterial({ color: 0x08101b, side: THREE.DoubleSide }),
    ),
  );
  symbol.rotation.x = -Math.PI / 2;
  symbol.position.y = 0.857;
  group.add(symbol);

  const halo = new THREE.Mesh(
    sharedGeometry('token-halo-geometry', () => new THREE.TorusGeometry(0.42, 0.035, 6, 24)),
    sharedMaterial(
      'token-halo-material-gold',
      () =>
        new THREE.MeshBasicMaterial({
          color: GOLD,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
    ),
  );
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 0.135;
  halo.visible = false;
  group.add(halo);
  group.userData.halo = halo;

  const hitProxy = new THREE.Mesh(
    sharedGeometry('token-hit-proxy-geometry', () => new THREE.SphereGeometry(0.43, 10, 8)),
    sharedMaterial(
      'token-hit-proxy-material',
      () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, colorWrite: false, depthWrite: false }),
    ),
  );
  hitProxy.position.y = 0.43;
  hitProxy.layers.set(1);
  group.add(hitProxy);
  group.scale.setScalar(1.1);
  return group;
}

function buildDie(parent: THREE.Group): THREE.Group {
  const die = new THREE.Group();
  const cube = new THREE.Mesh(
    sharedGeometry('die-cube-geometry', () => new THREE.BoxGeometry(0.96, 0.96, 0.96)),
    sharedMaterial(
      'die-cube-material',
      () => new THREE.MeshStandardMaterial({ color: 0x1b2233, roughness: 0.32, metalness: 0.36 }),
    ),
  );
  die.add(cube);
  const edge = new THREE.LineSegments(
    sharedGeometry('die-edge-geometry', () => new THREE.EdgesGeometry(new THREE.BoxGeometry(0.98, 0.98, 0.98))),
    sharedMaterial('die-edge-material', () => new THREE.LineBasicMaterial({ color: GOLD })),
  );
  die.add(edge);

  const faceOffsets = [
    { normal: new THREE.Vector3(0, 0, 1), rot: new THREE.Euler(0, 0, 0) },
    { normal: new THREE.Vector3(0, 0, -1), rot: new THREE.Euler(0, Math.PI, 0) },
    { normal: new THREE.Vector3(1, 0, 0), rot: new THREE.Euler(0, Math.PI / 2, 0) },
    { normal: new THREE.Vector3(-1, 0, 0), rot: new THREE.Euler(0, -Math.PI / 2, 0) },
    { normal: new THREE.Vector3(0, 1, 0), rot: new THREE.Euler(-Math.PI / 2, 0, 0) },
    { normal: new THREE.Vector3(0, -1, 0), rot: new THREE.Euler(Math.PI / 2, 0, 0) },
  ];
  const layouts = [[4], [0, 2, 3, 5, 6, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 8]];
  const coords = [
    [-0.2, -0.2],
    [0, -0.2],
    [0.2, -0.2],
    [-0.2, 0],
    [0, 0],
    [0.2, 0],
    [-0.2, 0.2],
    [0, 0.2],
    [0.2, 0.2],
  ];
  const pipCount = layouts.reduce((count, layout) => count + layout.length, 0);
  const pips = new THREE.InstancedMesh(
    sharedGeometry('die-pip-geometry', () => new THREE.SphereGeometry(0.07, 8, 6)),
    sharedMaterial('die-pip-material', () => new THREE.MeshStandardMaterial({ color: 0xe7eaf1, roughness: 0.5 })),
    pipCount,
  );
  const transform = new THREE.Object3D();
  let pipIndex = 0;
  faceOffsets.forEach((face, faceIndex) => {
    const rotation = new THREE.Quaternion().setFromEuler(face.rot);
    (layouts[faceIndex] ?? []).forEach((coordinateIndex) => {
      const point = coords[coordinateIndex]!;
      transform.position
        .set(point[0], point[1], 0)
        .applyQuaternion(rotation)
        .add(face.normal.clone().multiplyScalar(0.486));
      transform.quaternion.copy(rotation);
      transform.scale.setScalar(1);
      transform.updateMatrix();
      pips.setMatrixAt(pipIndex, transform.matrix);
      pipIndex += 1;
    });
  });
  pips.instanceMatrix.needsUpdate = true;
  die.add(pips);
  die.position.y = 1.03;
  parent.add(die);
  return die;
}

function createScene(
  gl: ExpoWebGLRenderingContext,
  width: number,
  height: number,
  onError: (error: Error) => void,
): SceneApi & {
  update: (game: LudoPublicView, diceRollSequence: number) => void;
  hitTest: (x: number, y: number) => number | null;
  orbit: (dx: number, dy: number) => void;
  zoom: (scale: number) => void;
} {
  let frameHandle = 0;
  let stopped = false;
  let scheduleRender = () => undefined;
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
  scene.background = new THREE.Color(0x060913);

  const camera = new THREE.PerspectiveCamera(36, width / Math.max(height, 1), 0.1, 120);
  const cameraTarget = new THREE.Vector3(0, 0.12, 0);
  const viewportSize = { width, height };
  const orbit = { theta: 0.68, phi: 0.72 };
  const boardRotation = { value: 0 };
  const fitCamera = new THREE.PerspectiveCamera(camera.fov, width / Math.max(height, 1), 0.1, 120);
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
      [-7.875, -7.875],
      [-7.875, 7.875],
      [7.875, -7.875],
      [7.875, 7.875],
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
  const setCameraPosition = () => {
    const distance = cameraDistance.value;
    camera.position.set(
      Math.sin(orbit.theta) * Math.sin(orbit.phi) * distance,
      Math.cos(orbit.phi) * distance,
      Math.cos(orbit.theta) * Math.sin(orbit.phi) * distance,
    );
    camera.lookAt(cameraTarget);
  };
  setCameraPosition();

  scene.add(new THREE.HemisphereLight(0xc9d8ff, 0x0b1020, 1.45));
  const keyLight = new THREE.DirectionalLight(0xfff3d6, 2.35);
  keyLight.position.set(-9, 19, 11);
  keyLight.castShadow = false;
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0xf2c14e, 1.05);
  rimLight.position.set(-10, 10, -10);
  scene.add(rimLight);
  const fillLight = new THREE.DirectionalLight(0x4b7cf0, 0.9);
  fillLight.position.set(11, 11, 9);
  scene.add(fillLight);

  const boardRoot = new THREE.Group();
  scene.add(boardRoot);
  addBox(boardRoot, 0, -0.44, 0, 16.05, 0.62, 16.05, 0x060914);
  addBox(boardRoot, 0, -0.11, 0, 15.55, 0.14, 15.55, 0x0f162b);
  // Subtle Midnight & Gold outer trim rails
  addInstancedBoxes(
    boardRoot,
    [
      { x: 0, y: -0.02, z: -7.82, color: GOLD },
      { x: 0, y: -0.02, z: 7.82, color: GOLD },
      { x: -7.82, y: -0.02, z: 0, color: GOLD, rotationY: Math.PI / 2 },
      { x: 7.82, y: -0.02, z: 0, color: GOLD, rotationY: Math.PI / 2 },
    ],
    15.72,
    0.045,
    0.06,
    'board-outline-material',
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
    6.05,
    0.34,
    6.05,
    'board-base-material',
  );
  const outlineBars = baseQuads.flatMap((base) => [
    { x: base.x, y: 0.225, z: base.z - 3.025, color: COLORS[base.color] },
    { x: base.x, y: 0.225, z: base.z + 3.025, color: COLORS[base.color] },
    { x: base.x - 3.025, y: 0.225, z: base.z, color: COLORS[base.color], rotationY: Math.PI / 2 },
    { x: base.x + 3.025, y: 0.225, z: base.z, color: COLORS[base.color], rotationY: Math.PI / 2 },
  ]);
  addInstancedBoxes(boardRoot, outlineBars, 6.05, 0.05, 0.08, 'board-outline-material');
  addInstancedBoxes(
    boardRoot,
    baseQuads.map((base) => ({ x: base.x, y: 0.225, z: base.z, color: 0x0e152b })),
    4.88,
    0.07,
    4.88,
    'board-yard-inset-material',
  );

  const trackBase: Array<{ x: number; y: number; z: number; color: number }> = [];
  const trackTop: Array<{ x: number; y: number; z: number; color: number }> = [];
  const safeStars: Array<{ x: number; z: number }> = [];
  LUDO_TRACK_COORDINATES.forEach((position, index) => {
    const startColor = LUDO_PLAYER_COLORS.find((color) => LUDO_START_INDICES[color] === index);
    const isSafe = LUDO_SAFE_TRACK_INDICES.includes(index as (typeof LUDO_SAFE_TRACK_INDICES)[number]);
    trackBase.push({
      x: position.col - 7,
      y: 0.02,
      z: position.row - 7,
      color: startColor ? YARD_FILL[startColor] : isSafe ? SAFE_TILE_COLOR : TRACK_COLOR,
    });
    trackTop.push({
      x: position.col - 7,
      y: 0.095,
      z: position.row - 7,
      color: startColor ? COLORS[startColor] : isSafe ? SAFE_TILE_INSET : TRACK_INSET_COLOR,
    });
    if (isSafe) {
      safeStars.push({ x: position.col - 7, z: position.row - 7 });
    }
  });
  addInstancedBoxes(boardRoot, trackBase, 0.91, 0.13, 0.91, 'board-track-base-material');
  addInstancedBoxes(boardRoot, trackTop, 0.76, 0.045, 0.76, 'board-track-top-material');
  addInstancedStars(boardRoot, safeStars);

  const laneBase: Array<{ x: number; y: number; z: number; color: number }> = [];
  const laneTop: Array<{ x: number; y: number; z: number; color: number }> = [];
  const yardDiscs: Array<{ x: number; y: number; z: number; color: number }> = [];
  const yardEdges: Array<{ x: number; y: number; z: number; color: number }> = [];
  const yardSymbols: Array<{ color: LudoPlayerColor; x: number; z: number }> = [];
  LUDO_PLAYER_COLORS.forEach((color) => {
    LUDO_HOME_LANES[color].forEach((position) => {
      laneBase.push({ x: position.col - 7, y: 0.02, z: position.row - 7, color: YARD_FILL[color] });
      laneTop.push({ x: position.col - 7, y: 0.1, z: position.row - 7, color: LANE_FILL[color] });
    });
    LUDO_YARD_POSITIONS[color].forEach((position) => {
      const x = position.col - 7,
        z = position.row - 7;
      yardDiscs.push({ x, y: 0.26, z, color: YARD_FILL[color] });
      yardEdges.push({ x, y: 0.32, z, color: COLORS[color] });
      yardSymbols.push({ color, x, z });
    });
  });
  addInstancedBoxes(boardRoot, laneBase, 0.91, 0.14, 0.91, 'board-lane-base-material');
  addInstancedBoxes(boardRoot, laneTop, 0.74, 0.04, 0.74, 'board-lane-top-material');
  const yardDiscMesh = new THREE.InstancedMesh(
    sharedGeometry('yard-disc-geometry', () => new THREE.CylinderGeometry(0.37, 0.37, 0.1, 20)),
    sharedMaterial(
      'yard-disc-material',
      () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68, metalness: 0.24 }),
    ),
    yardDiscs.length,
  );
  const yardEdgeMesh = new THREE.InstancedMesh(
    sharedGeometry('yard-edge-geometry', () => new THREE.TorusGeometry(0.31, 0.02, 6, 24)),
    sharedMaterial('yard-edge-material', () => new THREE.MeshBasicMaterial({ color: 0xffffff })),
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
  boardRoot.add(yardDiscMesh, yardEdgeMesh);
  addInstancedYardSymbols(boardRoot, yardSymbols);
  // Four small wedges form the classic colored home centre.
  const centerColors = [LANE_FILL.red, LANE_FILL.green, LANE_FILL.yellow, LANE_FILL.blue];
  // ShapeGeometry is rotated -PI/2 around X, so local Y is inverted into world Z.
  const wedgePoints = [
    [
      [-1.48, 1.48],
      [-1.48, -1.48],
      [0, 0],
    ],
    [
      [-1.48, 1.48],
      [1.48, 1.48],
      [0, 0],
    ],
    [
      [1.48, 1.48],
      [1.48, -1.48],
      [0, 0],
    ],
    [
      [1.48, -1.48],
      [-1.48, -1.48],
      [0, 0],
    ],
  ];
  wedgePoints.forEach((points, index) => {
    const shape = new THREE.Shape();
    shape.moveTo(points[0]![0], points[0]![1]);
    shape.lineTo(points[1]![0], points[1]![1]);
    shape.lineTo(points[2]![0], points[2]![1]);
    shape.closePath();
    const wedge = new THREE.Mesh(
      new THREE.ShapeGeometry(shape),
      new THREE.MeshStandardMaterial({ color: centerColors[index], side: THREE.DoubleSide, roughness: 0.5 }),
    );
    wedge.rotation.x = -Math.PI / 2;
    wedge.position.y = 0.205;
    boardRoot.add(wedge);
  });
  const centerMedallion = new THREE.Mesh(
    new THREE.CylinderGeometry(0.86, 0.86, 0.12, 40),
    new THREE.MeshStandardMaterial({ color: 0x0b111d, metalness: 0.55, roughness: 0.38 }),
  );
  centerMedallion.position.y = 0.28;
  boardRoot.add(centerMedallion);
  const medallionRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.78, 0.025, 8, 40),
    new THREE.MeshStandardMaterial({ color: GOLD, emissive: GOLD, emissiveIntensity: 0.12 }),
  );
  medallionRing.rotation.x = Math.PI / 2;
  medallionRing.position.y = 0.35;
  boardRoot.add(medallionRing);

  // The die mirrors the authoritative roll while remaining clear of the four home wedges.
  const die = buildDie(boardRoot);
  die.position.set(0, 0.76, 0);
  die.scale.setScalar(0.82);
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
    const count = 12;
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2;
      const speed = 1.8 + (i % 3) * 0.65;
      const mesh = new THREE.Mesh(
        sharedGeometry('fx-spark-geo', () => new THREE.SphereGeometry(0.065, 6, 6)),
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

  const update = (game: LudoPublicView, previousGame: LudoPublicView | null, diceRollSequence: number) => {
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
        token = makeToken(record.player.color);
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
        record.steps === -1 ? 0.28 : 0.09,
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
            if (position) points.push(new THREE.Vector3(position.col - 7, 0.09, position.row - 7));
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
          token.userData.animation = {
            start,
            points,
            startedAt: now,
            duration: isCapture ? 420 : Math.max(90, points.length * 72),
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

    if (diceRollSequence !== lastRollSequence && game.diceValue !== null) {
      lastRollSequence = diceRollSequence;
      const angleByValue = [
        new THREE.Euler(0, 0, 0),
        new THREE.Euler(-Math.PI / 2, 0, 0),
        new THREE.Euler(Math.PI, 0, 0),
        new THREE.Euler(0, 0, Math.PI / 2),
        new THREE.Euler(0, 0, -Math.PI / 2),
        new THREE.Euler(0, 0, 0),
        new THREE.Euler(Math.PI / 2, 0, 0),
      ];
      const target = angleByValue[game.diceValue] ?? angleByValue[1]!;
      const rollCount = Number(die.userData.rollCount ?? 0) + 1;
      die.userData.rollCount = rollCount;
      die.userData.targetX = target.x + Math.PI * 4 * rollCount;
      die.userData.targetY = target.y + Math.PI * 4 * rollCount;
      die.userData.targetZ = target.z;
    }
    scheduleRender();
  };

  const render = (deltaMs: number): boolean => {
    const now = Date.now();
    const blend = 1 - Math.exp(-Math.max(1, deltaMs) / 95);
    let animating = false;
    const cameraDelta =
      Math.abs(cameraGoal.theta - orbit.theta) +
      Math.abs(cameraGoal.phi - orbit.phi) +
      Math.abs(cameraGoal.distance - cameraDistance.value);
    if (cameraDelta > 0.002) {
      orbit.theta += (cameraGoal.theta - orbit.theta) * blend;
      orbit.phi += (cameraGoal.phi - orbit.phi) * blend;
      cameraDistance.value += (cameraGoal.distance - cameraDistance.value) * blend;
      setCameraPosition();
      animating = true;
    }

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
        const hop = animation.capture
          ? Math.sin(progress * Math.PI) * 0.82
          : Math.sin(segmentProgress * Math.PI) * 0.17;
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
    });

    const dieTargetX = die.userData.targetX as number | undefined;
    const dieTargetY = die.userData.targetY as number | undefined;
    const dieTargetZ = die.userData.targetZ as number | undefined;
    if (dieTargetX !== undefined && dieTargetY !== undefined && dieTargetZ !== undefined) {
      die.rotation.x += (dieTargetX - die.rotation.x) * blend;
      die.rotation.y += (dieTargetY - die.rotation.y) * blend;
      die.rotation.z += (dieTargetZ - die.rotation.z) * blend;
      const remaining =
        Math.abs(dieTargetX - die.rotation.x) +
        Math.abs(dieTargetY - die.rotation.y) +
        Math.abs(dieTargetZ - die.rotation.z);
      if (remaining < 0.012) {
        die.rotation.set(dieTargetX, dieTargetY, dieTargetZ);
        die.userData.targetX = undefined;
        die.userData.targetY = undefined;
        die.userData.targetZ = undefined;
      } else {
        animating = true;
      }
    }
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
    update: (game: LudoPublicView, diceRollSequence: number) => void;
    hitTest: (x: number, y: number) => number | null;
    orbit: (dx: number, dy: number) => void;
    zoom: (scale: number) => void;
  } = {
    update: (game, diceRollSequence) => {
      if (stopped) return;
      try {
        const previousGame = gameRef.current;
        gameRef.current = game;
        update(game, previousGame, diceRollSequence);
      } catch (cause) {
        reportError('LudoScene3D update', cause);
      }
    },
    setPreset: (preset) => {
      activePreset.value = preset;
      if (preset === 'top') {
        cameraGoal.theta = 0;
        cameraGoal.phi = 0.06;
      } else if (preset === 'cinematic') {
        cameraGoal.theta = 0.78;
        cameraGoal.phi = 1.02;
      } else {
        cameraGoal.theta = 0.68;
        cameraGoal.phi = 0.72;
      }
      cameraGoal.distance = getFitDistance(viewportSize.width, viewportSize.height, cameraGoal.theta, cameraGoal.phi);
      fitDistance.value = cameraGoal.distance;
      scheduleRender();
    },
    setOrientation: (color) => {
      const order = LUDO_PLAYER_COLORS.indexOf(color);
      const seatRotation = [Math.PI / 2, Math.PI, -Math.PI / 2, 0] as const;
      boardRotation.value = seatRotation[order] ?? 0;
      boardRoot.rotation.y = boardRotation.value;
      fitDistance.value = getFitDistance(viewportSize.width, viewportSize.height, cameraGoal.theta, cameraGoal.phi);
      cameraGoal.distance = fitDistance.value;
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
      // Six percent of the stage is a 48dp-diameter target on the square board.
      // Resolve overlaps by nearest projected centre instead of ray-depth order.
      let nearestDistance = Math.min(viewportSize.width, viewportSize.height) * 0.06;
      tokenByKey.forEach((token) => {
        if (!token.userData.legal) return;
        const world = token.getWorldPosition(new THREE.Vector3()).project(camera);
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
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry && !cachedGeometries.has(mesh.geometry)) localGeometries.add(mesh.geometry);
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((material) => {
            if (!cachedMaterials.has(material)) localMaterials.add(material);
          });
        } else if (mesh.material && !cachedMaterials.has(mesh.material)) {
          localMaterials.add(mesh.material);
        }
      });
      localGeometries.forEach((geometry) => geometry.dispose());
      localMaterials.forEach((material) => material.dispose());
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
  renderer.shadowMap.enabled = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Keep the authored player palette literal; display sRGB values without filmic desaturation.
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1;

  let lastFrameAt = 0;
  let loggedPopulatedFrame = false;
  const tick = (timestamp: number) => {
    frameHandle = 0;
    if (stopped) return;
    try {
      const deltaMs = lastFrameAt === 0 ? 16 : Math.min(50, Math.max(1, timestamp - lastFrameAt));
      lastFrameAt = timestamp;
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

export function LudoScene3D({ game, diceRollSequence, cameraPreset, onTokenPress, onError }: Props) {
  const sceneApi = useRef<ReturnType<typeof createScene> | null>(null);
  const gameRef = useRef(game);
  const diceRollSequenceRef = useRef(diceRollSequence);
  const cameraPresetRef = useRef(cameraPreset);
  const onTokenPressRef = useRef(onTokenPress);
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
    try {
      sceneApi.current?.update(game, diceRollSequence);
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      onError(new Error(`LudoScene3D update effect: ${error.message}`));
    }
  }, [game, diceRollSequence, onError]);
  useEffect(() => {
    onTokenPressRef.current = onTokenPress;
  }, [onTokenPress]);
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
    resizeTimers.current = [setTimeout(sync, 60), setTimeout(sync, 180), setTimeout(sync, 380)];
  }, []);
  const onContextCreate = useCallback(
    (gl: ExpoWebGLRenderingContext) => {
      try {
        glContext.current = gl;
        surfaceSize.current = { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight };
        const api = createScene(gl, gl.drawingBufferWidth, gl.drawingBufferHeight, (error) => {
          sceneApi.current?.dispose();
          sceneApi.current = null;
          onError(error);
        });
        sceneApi.current = api;
        api.update(gameRef.current, diceRollSequenceRef.current);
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
          if (Math.abs(x - gesture.current.startX) + Math.abs(y - gesture.current.startY) > 9) {
            gesture.current.moved = true;
            sceneApi.current?.orbit(dx, dy);
          }
          gesture.current.lastX = x;
          gesture.current.lastY = y;
        },
        onPanResponderRelease: (event) => {
          if (!gesture.current.moved) {
            const now = Date.now();
            if (gesture.current.lastTapAt > 0 && now - gesture.current.lastTapAt <= 280) {
              if (tapActionTimeout.current) clearTimeout(tapActionTimeout.current);
              tapActionTimeout.current = null;
              gesture.current.lastTapAt = 0;
              sceneApi.current?.setPreset(cameraPresetRef.current);
            } else {
              gesture.current.lastTapAt = now;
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
                tapActionTimeout.current = setTimeout(() => {
                  tapActionTimeout.current = null;
                  onTokenPressRef.current(tokenIndex);
                }, 280);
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
