import { useCallback, useEffect, useMemo, useRef } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import * as THREE from 'three';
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
  yellow: 0xeab839,
  blue: 0x4b7cf0,
};
const GOLD = 0xe6bc5c;
type CameraPreset = 'isometric' | 'cinematic' | 'top';
type TokenMesh = THREE.Group & {
  userData: {
    playerId?: string;
    tokenIndex?: number;
    legal?: boolean;
    target?: THREE.Vector3;
    [key: string]: unknown;
  };
};
type SceneApi = {
  setPreset: (preset: CameraPreset) => void;
  setOrientation: (color: LudoPlayerColor) => void;
  dispose: () => void;
};
type Props = {
  game: LudoPublicView;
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
  const geometry = new THREE.BoxGeometry(width, height, depth);
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: radius ? 0.72 : 0.88,
    metalness: radius ? 0.12 : 0.04,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addFlatStar(parent: THREE.Group, x: number, z: number): void {
  const shape = new THREE.Shape();
  const outer = 0.29;
  const inner = 0.13;
  for (let i = 0; i < 10; i += 1) {
    const angle = Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? outer : inner;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  shape.closePath();
  const star = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({ color: GOLD, side: THREE.DoubleSide }),
  );
  star.rotation.x = -Math.PI / 2;
  star.position.set(x, 0.16, z);
  parent.add(star);
}

function makeToken(color: LudoPlayerColor): TokenMesh {
  const group = new THREE.Group() as TokenMesh;
  group.userData = { legal: false };
  const colorValue = COLORS[color];
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.31, 0.31, 0.1, 24),
    new THREE.MeshStandardMaterial({ color: 0x090d18, metalness: 0.72, roughness: 0.32 }),
  );
  base.position.y = 0.16;
  group.add(base);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.28, 0.025, 8, 24),
    new THREE.MeshStandardMaterial({ color: colorValue, emissive: colorValue, emissiveIntensity: 0.18 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.22;
  group.add(ring);

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.235, 0.3, 0.48, 28, 1, false),
    new THREE.MeshStandardMaterial({ color: colorValue, roughness: 0.36, metalness: 0.16 }),
  );
  body.position.y = 0.47;
  body.castShadow = true;
  group.add(body);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.235, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: colorValue, roughness: 0.32, metalness: 0.14 }),
  );
  dome.position.y = 0.71;
  dome.castShadow = true;
  group.add(dome);

  const glint = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.48 }),
  );
  glint.position.set(-0.105, 0.77, -0.13);
  group.add(glint);
  group.scale.setScalar(0.86);
  return group;
}

function addPip(parent: THREE.Group, position: THREE.Vector3, rotation: THREE.Euler): void {
  const pip = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xe7eaf1, roughness: 0.5 }),
  );
  pip.position.copy(position);
  pip.rotation.copy(rotation);
  parent.add(pip);
}

function buildDie(parent: THREE.Group): THREE.Group {
  const die = new THREE.Group();
  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, 0.96, 0.96),
    new THREE.MeshStandardMaterial({ color: 0x1b2233, roughness: 0.32, metalness: 0.36 }),
  );
  cube.castShadow = true;
  die.add(cube);

  // Small raised gold edge rails give the die the prototype's premium metal finish.
  const edgeMaterial = new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.82, roughness: 0.28 });
  const edge = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(0.98, 0.98, 0.98)),
    new THREE.LineBasicMaterial({ color: GOLD }),
  );
  die.add(edge);
  void edgeMaterial;

  const faceOffsets = [
    { normal: new THREE.Vector3(0, 0, 1), rot: new THREE.Euler(0, 0, 0), pip: [0] },
    { normal: new THREE.Vector3(0, 0, -1), rot: new THREE.Euler(0, Math.PI, 0), pip: [-0.2, 0.2] },
    { normal: new THREE.Vector3(1, 0, 0), rot: new THREE.Euler(0, Math.PI / 2, 0), pip: [-0.2, 0, 0.2] },
    { normal: new THREE.Vector3(-1, 0, 0), rot: new THREE.Euler(0, -Math.PI / 2, 0), pip: [-0.22, -0.22, 0.22, 0.22] },
    {
      normal: new THREE.Vector3(0, 1, 0),
      rot: new THREE.Euler(-Math.PI / 2, 0, 0),
      pip: [-0.22, -0.22, 0, 0.22, 0.22],
    },
    {
      normal: new THREE.Vector3(0, -1, 0),
      rot: new THREE.Euler(Math.PI / 2, 0, 0),
      pip: [-0.24, -0.24, -0.24, 0.24, 0.24, 0.24],
    },
  ];
  faceOffsets.forEach((face, faceIndex) => {
    const pipGroup = new THREE.Group();
    pipGroup.position.copy(face.normal.clone().multiplyScalar(0.486));
    pipGroup.rotation.copy(face.rot);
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
    const layouts = [[4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
    (layouts[faceIndex] ?? []).forEach((coordinateIndex) => {
      const point = coords[coordinateIndex]!;
      addPip(pipGroup, new THREE.Vector3(point[0], point[1], 0), new THREE.Euler(0, 0, 0));
    });
    die.add(pipGroup);
  });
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
  update: (game: LudoPublicView) => void;
  hitTest: (x: number, y: number) => number | null;
  orbit: (dx: number, dy: number) => void;
  zoom: (scale: number) => void;
} {
  let frameHandle = 0;
  let stopped = false;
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
  scene.background = new THREE.Color(0x05070e);
  scene.fog = new THREE.Fog(0x05070e, 20, 34);

  const camera = new THREE.PerspectiveCamera(34, width / Math.max(height, 1), 0.1, 100);
  const cameraTarget = new THREE.Vector3(0, 0, 0);
  const cameraDistance = { value: 38 };
  const orbit = { theta: 0.73, phi: 0.82 };
  const cameraGoal = { theta: orbit.theta, phi: orbit.phi, distance: cameraDistance.value };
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

  scene.add(new THREE.HemisphereLight(0xc8d5f5, 0x141827, 2.25));
  const keyLight = new THREE.DirectionalLight(0xffe1a0, 3.4);
  keyLight.position.set(-7, 16, 9);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -13;
  keyLight.shadow.camera.right = 13;
  keyLight.shadow.camera.top = 13;
  keyLight.shadow.camera.bottom = -13;
  scene.add(keyLight);
  const rimLight = new THREE.PointLight(0x557bd7, 28, 28);
  rimLight.position.set(8, 8, -8);
  scene.add(rimLight);

  const boardRoot = new THREE.Group();
  scene.add(boardRoot);
  addBox(boardRoot, 0, -0.38, 0, 15.75, 0.54, 15.75, 0x0c101b);
  const slabTop = addBox(boardRoot, 0, -0.095, 0, 15.45, 0.12, 15.45, 0x111827);
  slabTop.material = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.72, metalness: 0.24 });

  const baseQuads: Array<{ color: LudoPlayerColor; x: number; z: number }> = [
    { color: 'red', x: -4.5, z: -4.5 },
    { color: 'green', x: 4.5, z: -4.5 },
    { color: 'yellow', x: 4.5, z: 4.5 },
    { color: 'blue', x: -4.5, z: 4.5 },
  ];
  baseQuads.forEach((base) => {
    const color = COLORS[base.color];
    addBox(boardRoot, base.x, 0.02, base.z, 6.05, 0.34, 6.05, 0x12192a);
    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(6.02, 0.37, 6.02)),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.8 }),
    );
    outline.position.set(base.x, 0.04, base.z);
    boardRoot.add(outline);
    const inset = new THREE.Mesh(
      new THREE.BoxGeometry(4.88, 0.07, 4.88),
      new THREE.MeshStandardMaterial({ color: 0x0c1220, roughness: 0.6 }),
    );
    inset.position.set(base.x, 0.225, base.z);
    boardRoot.add(inset);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.33, 0.022, 8, 32),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.18 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(base.x, 0.285, base.z);
    boardRoot.add(ring);
  });

  LUDO_TRACK_COORDINATES.forEach((position, index) => {
    const startColor = LUDO_PLAYER_COLORS.find((color) => LUDO_START_INDICES[color] === index);
    const fill = startColor ? COLORS[startColor] : 0x192236;
    addBox(boardRoot, position.col - 7, 0.02, position.row - 7, 0.91, 0.13, 0.91, fill);
    addBox(boardRoot, position.col - 7, 0.095, position.row - 7, 0.76, 0.045, 0.76, startColor ? fill : 0x232e45);
    if (LUDO_SAFE_TRACK_INDICES.includes(index as (typeof LUDO_SAFE_TRACK_INDICES)[number])) {
      addFlatStar(boardRoot, position.col - 7, position.row - 7);
    }
  });

  LUDO_PLAYER_COLORS.forEach((color) => {
    LUDO_HOME_LANES[color].forEach((position, index) => {
      addBox(boardRoot, position.col - 7, 0.02, position.row - 7, 0.91, 0.14, 0.91, 0x1a2338);
      addBox(boardRoot, position.col - 7, 0.1, position.row - 7, 0.74, 0.04, 0.74, COLORS[color]);
      if (index === 5) {
        const cap = new THREE.Mesh(
          new THREE.TorusGeometry(0.25, 0.026, 8, 28),
          new THREE.MeshStandardMaterial({ color: GOLD, emissive: GOLD, emissiveIntensity: 0.14 }),
        );
        cap.rotation.x = Math.PI / 2;
        cap.position.set(position.col - 7, 0.15, position.row - 7);
        boardRoot.add(cap);
      }
    });
    LUDO_YARD_POSITIONS[color].forEach((position) => {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.37, 0.37, 0.1, 28),
        new THREE.MeshStandardMaterial({ color: 0x090f1c, roughness: 0.68, metalness: 0.28 }),
      );
      disc.position.set(position.col - 7, 0.26, position.row - 7);
      boardRoot.add(disc);
      const edge = new THREE.Mesh(
        new THREE.TorusGeometry(0.31, 0.018, 8, 28),
        new THREE.MeshStandardMaterial({ color: COLORS[color], emissive: COLORS[color], emissiveIntensity: 0.2 }),
      );
      edge.rotation.x = Math.PI / 2;
      edge.position.set(position.col - 7, 0.32, position.row - 7);
      boardRoot.add(edge);
    });
  });

  // Four small wedges form the classic colored home centre.
  const centerColors = [COLORS.red, COLORS.green, COLORS.yellow, COLORS.blue];
  const wedgePoints = [
    [
      [-0.72, -0.72],
      [0, -0.72],
      [0, 0],
    ],
    [
      [0, -0.72],
      [0.72, -0.72],
      [0, 0],
    ],
    [
      [0.72, 0],
      [0.72, 0.72],
      [0, 0],
    ],
    [
      [0, 0.72],
      [-0.72, 0.72],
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
  const centerPin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 0.12, 24),
    new THREE.MeshStandardMaterial({
      color: GOLD,
      metalness: 0.85,
      roughness: 0.22,
      emissive: GOLD,
      emissiveIntensity: 0.15,
    }),
  );
  centerPin.position.y = 0.28;
  boardRoot.add(centerPin);

  // The central 3D die is an animated visual mirror of the authoritative roll value.
  const die = buildDie(boardRoot);
  die.position.set(0, 0.48, 0);
  die.scale.setScalar(0.76);
  const tokenMeshes: TokenMesh[] = [];
  const tokenRaycastMeshes: THREE.Object3D[] = [];
  const tokenByKey = new Map<string, TokenMesh>();
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  const initialGame: LudoPublicView | null = null;
  void initialGame;

  const update = (game: LudoPublicView) => {
    const activeKeys = new Set<string>();
    game.players.forEach((player) => {
      player.tokens.forEach((steps, tokenIndex) => {
        const key = player.id + ':' + tokenIndex;
        activeKeys.add(key);
        let token = tokenByKey.get(key);
        if (!token) {
          token = makeToken(player.color);
          token.userData.playerId = player.id;
          token.userData.tokenIndex = tokenIndex;
          tokenByKey.set(key, token);
          tokenMeshes.push(token);
          tokenRaycastMeshes.push(token.children[2]!);
          boardRoot.add(token);
        }
        const pos = getLudoBoardPosition(player.color, steps, tokenIndex);
        if (!pos) return;
        const pileOffsets = [
          [-0.16, -0.16],
          [-0.16, 0.16],
          [0.16, -0.16],
          [0.16, 0.16],
        ];
        const offset = pileOffsets[tokenIndex]!;
        token.userData.target = new THREE.Vector3(
          pos.col - 7 + offset[0],
          steps === -1 ? 0.18 : 0,
          pos.row - 7 + offset[1],
        );
        token.userData.legal =
          game.phase === 'awaiting_move' &&
          game.currentPlayerId === game.viewerPlayerId &&
          player.id === game.viewerPlayerId &&
          game.legalTokenIndices.includes(tokenIndex);
      });
    });
    for (const [key, token] of tokenByKey) {
      if (activeKeys.has(key)) continue;
      boardRoot.remove(token);
      tokenByKey.delete(key);
    }
    if (game.diceValue !== null) {
      const value = game.diceValue;
      const rollCount = Number(die.userData.rollCount ?? 0) + 1;
      die.userData.rollCount = rollCount;
      const angleByValue = [
        new THREE.Euler(0, 0, 0),
        new THREE.Euler(-Math.PI / 2, 0, Math.PI / 2),
        new THREE.Euler(0, 0, 0),
        new THREE.Euler(Math.PI / 2, 0, Math.PI / 2),
        new THREE.Euler(0, Math.PI / 2, Math.PI / 2),
        new THREE.Euler(Math.PI / 2, Math.PI / 2, 0),
        new THREE.Euler(0, 0, Math.PI / 2),
      ];
      const target = angleByValue[value] ?? angleByValue[1]!;
      die.userData.targetX = target.x + Math.PI * 4 * rollCount;
      die.userData.targetY = target.y + Math.PI * 4 * rollCount;
      die.userData.targetZ = target.z;
    }
  };

  const render = () => {
    orbit.theta += (cameraGoal.theta - orbit.theta) * 0.08;
    orbit.phi += (cameraGoal.phi - orbit.phi) * 0.08;
    cameraDistance.value += (cameraGoal.distance - cameraDistance.value) * 0.08;
    setCameraPosition();
    tokenMeshes.forEach((token) => {
      const target = token.userData.target;
      if (target) token.position.lerp(target, 0.22);
      const legal = Boolean(token.userData.legal);
      const pulse = legal ? 1 + Math.sin(Date.now() * 0.006) * 0.07 : 1;
      token.scale.setScalar(0.86 * pulse);
      const body = token.children[1] as THREE.Mesh;
      const material = body.material as THREE.MeshStandardMaterial;
      material.emissive.setHex(
        legal
          ? COLORS[gameRef.current?.players.find((p) => p.id === token.userData.playerId)?.color ?? 'blue']
          : 0x000000,
      );
      material.emissiveIntensity = legal ? 0.32 : 0;
    });
    const dieTargetX = die.userData.targetX as number | undefined;
    const dieTargetY = die.userData.targetY as number | undefined;
    const dieTargetZ = die.userData.targetZ as number | undefined;
    if (dieTargetX !== undefined && dieTargetY !== undefined && dieTargetZ !== undefined) {
      die.rotation.x += (dieTargetX - die.rotation.x) * 0.12;
      die.rotation.y += (dieTargetY - die.rotation.y) * 0.12;
      die.rotation.z += (dieTargetZ - die.rotation.z) * 0.12;
      if (Math.abs(dieTargetX - die.rotation.x) < 0.015) {
        die.userData.targetX = undefined;
        die.userData.targetY = undefined;
        die.userData.targetZ = undefined;
        die.rotation.x = dieTargetX;
        die.rotation.y = dieTargetY;
        die.rotation.z = dieTargetZ;
      }
    }
  };
  const gameRef: { current: LudoPublicView | null } = { current: null };
  const api: SceneApi & {
    update: (game: LudoPublicView) => void;
    hitTest: (x: number, y: number) => number | null;
    orbit: (dx: number, dy: number) => void;
    zoom: (scale: number) => void;
  } = {
    update: (game) => {
      if (stopped) return;
      try {
        gameRef.current = game;
        update(game);
      } catch (cause) {
        reportError('LudoScene3D update', cause);
      }
    },
    setPreset: (preset) => {
      if (preset === 'top') {
        cameraGoal.theta = 0.01;
        cameraGoal.phi = 0.12;
        cameraGoal.distance = 28;
      } else if (preset === 'cinematic') {
        cameraGoal.theta = 0.9;
        cameraGoal.phi = 1.19;
        cameraGoal.distance = 35;
      } else {
        cameraGoal.theta = 0.73;
        cameraGoal.phi = 0.78;
        cameraGoal.distance = 38;
      }
    },
    setOrientation: (color) => {
      const order = LUDO_PLAYER_COLORS.indexOf(color);
      // Keep the local player's yard in the near-left quarter like the design reference.
      const seatRotation = [Math.PI / 2, Math.PI, -Math.PI / 2, 0] as const;
      boardRoot.rotation.y = seatRotation[order] ?? 0;
      cameraGoal.theta = 0.73;
    },
    orbit: (dx, dy) => {
      cameraGoal.theta -= dx * 0.008;
      cameraGoal.phi = THREE.MathUtils.clamp(cameraGoal.phi + dy * 0.005, 0.22, 1.35);
    },
    zoom: (scale) => {
      cameraGoal.distance = THREE.MathUtils.clamp(cameraGoal.distance / scale, 19, 48);
    },
    hitTest: (x, y) => {
      pointer.set((x / width) * 2 - 1, -(y / height) * 2 + 1);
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
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (Array.isArray(mesh.material)) mesh.material.forEach((material) => material.dispose());
        else if (mesh.material) mesh.material.dispose();
      });
      renderer.dispose();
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
  const renderer = new THREE.WebGLRenderer({
    canvas: canvas as unknown as HTMLCanvasElement,
    context: gl as unknown as WebGLRenderingContext,
    antialias: true,
    alpha: false,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;

  const animate = () => {
    if (stopped) return;
    try {
      render();
      renderer.render(scene, camera);
      gl.endFrameEXP();
      if (!stopped) frameHandle = requestAnimationFrame(animate);
    } catch (cause) {
      reportError('LudoScene3D requestAnimationFrame/render', cause);
    }
  };
  frameHandle = requestAnimationFrame(animate);
  return api;
}

export function LudoScene3D({ game, cameraPreset, onTokenPress, onError }: Props) {
  const sceneApi = useRef<ReturnType<typeof createScene> | null>(null);
  const gameRef = useRef(game);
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
  });

  useEffect(() => {
    gameRef.current = game;
    try {
      sceneApi.current?.update(game);
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      onError(new Error(`LudoScene3D update effect: ${error.message}`));
    }
  }, [game, onError]);
  useEffect(() => {
    onTokenPressRef.current = onTokenPress;
  }, [onTokenPress]);
  useEffect(() => {
    cameraPresetRef.current = cameraPreset;
    sceneApi.current?.setPreset(cameraPreset);
  }, [cameraPreset]);

  const onContextCreate = useCallback(
    (gl: ExpoWebGLRenderingContext) => {
      try {
        surfaceSize.current = { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight };
        const api = createScene(gl, gl.drawingBufferWidth, gl.drawingBufferHeight, (error) => {
          sceneApi.current?.dispose();
          sceneApi.current = null;
          onError(error);
        });
        sceneApi.current = api;
        api.update(gameRef.current);
        api.setOrientation(
          gameRef.current.players.find((p) => p.id === gameRef.current.viewerPlayerId)?.color ?? 'blue',
        );
        api.setPreset(cameraPresetRef.current);
      } catch (cause) {
        sceneApi.current?.dispose();
        sceneApi.current = null;
        const error = cause instanceof Error ? cause : new Error(String(cause));
        const reported = new Error(`LudoScene3D onContextCreate/createScene: ${error.message}`);
        reported.stack = error.stack ?? reported.stack;
        onError(reported);
      }
    },
    [onError],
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
                sceneApi.current?.zoom(distance / gesture.current.startDistance);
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
            const x = event.nativeEvent.locationX;
            const y = event.nativeEvent.locationY;
            const tokenIndex =
              sceneApi.current?.hitTest(
                (x / Math.max(layoutSize.current.width, 1)) * surfaceSize.current.width,
                (y / Math.max(layoutSize.current.height, 1)) * surfaceSize.current.height,
              ) ?? null;
            if (tokenIndex !== null) onTokenPressRef.current(tokenIndex);
          }
          gesture.current.startDistance = 0;
        },
        onPanResponderTerminate: () => {
          gesture.current.startDistance = 0;
        },
      }),
    [],
  );

  useEffect(
    () => () => {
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
