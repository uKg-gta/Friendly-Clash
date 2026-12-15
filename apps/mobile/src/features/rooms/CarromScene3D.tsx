import { useCallback, useEffect, useRef } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import * as THREE from 'three';
import {
  CARROM_BASELINE_HALF_SPAN,
  CARROM_BASELINE_OFFSET,
  CARROM_COIN_RADIUS,
  CARROM_POCKET_RADIUS,
  CARROM_POCKETS,
  CARROM_STRIKER_RADIUS,
  type CarromPiece,
} from '@friendly-clash/game-core';
import { createThreeRenderer } from './createThreeRenderer.js';
import { boardToViewCoords, computeSlingshotAim, viewToBoardAngle, type CarromSlingshotAim } from './carromBoardMode';

THREE.ColorManagement.enabled = false;

export interface CarromDisplayStriker {
  readonly x: number;
  readonly y: number;
  readonly pocketed?: boolean;
  readonly visible: boolean;
}

export interface CarromBoardRenderState {
  readonly pieces: readonly CarromPiece[];
  readonly striker: CarromDisplayStriker;
  readonly rotationRad: number;
  readonly canShoot: boolean;
  readonly strikerValid: boolean;
  readonly isAnimating: boolean;
}

type Props = {
  renderStateRef: React.MutableRefObject<CarromBoardRenderState>;
  onAimChange?: (aim: CarromSlingshotAim | null) => void;
  onShoot: (boardAngle: number, power: number) => void;
  onError: (error: Error) => void;
};

function createBoardSurfaceTexture(): THREE.DataTexture {
  const size = 512;
  const data = new Uint8Array(size * size * 4);

  const setPixel = (px: number, py: number, r: number, g: number, b: number, a = 255) => {
    if (px < 0 || py < 0 || px >= size || py >= size) return;
    const idx = (py * size + px) * 4;
    if (a >= 255) {
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    } else {
      const alpha = a / 255;
      data[idx] = Math.round(data[idx] * (1 - alpha) + r * alpha);
      data[idx + 1] = Math.round(data[idx + 1] * (1 - alpha) + g * alpha);
      data[idx + 2] = Math.round(data[idx + 2] * (1 - alpha) + b * alpha);
      data[idx + 3] = 255;
    }
  };

  // 1. Warm satin birch/maple wood base with subtle grain & lounge vignette
  for (let py = 0; py < size; py += 1) {
    const ny = (py / (size - 1)) * 2 - 1;
    for (let px = 0; px < size; px += 1) {
      const nx = (px / (size - 1)) * 2 - 1;
      const dist = Math.hypot(nx, ny);
      const grain = Math.sin(ny * 46 + Math.sin(nx * 5) * 2.2) * 4.5 + Math.sin(nx * 18) * 2.0;
      const vignette = Math.max(0, 1 - dist * 0.14);
      const r = Math.min(255, Math.max(0, Math.round((236 + grain) * vignette)));
      const g = Math.min(255, Math.max(0, Math.round((210 + grain * 0.85) * vignette)));
      const b = Math.min(255, Math.max(0, Math.round((168 + grain * 0.65) * vignette)));
      setPixel(px, py, r, g, b);
    }
  }

  const toPx = (coord: number) => Math.round(((coord + 1) / 2) * (size - 1));
  const toRadiusPx = (r: number) => r * (size / 2);

  const drawCircle = (
    cx: number,
    cy: number,
    r: number,
    strokePx: number,
    color: [number, number, number],
    fill?: [number, number, number],
  ) => {
    const pxCenter = toPx(cx);
    const pyCenter = toPx(cy);
    const rPx = toRadiusPx(r);
    const outer = Math.ceil(rPx + strokePx + 1);
    for (let dy = -outer; dy <= outer; dy += 1) {
      for (let dx = -outer; dx <= outer; dx += 1) {
        const d = Math.hypot(dx, dy);
        if (fill && d <= rPx - strokePx * 0.5) {
          setPixel(pxCenter + dx, pyCenter + dy, fill[0], fill[1], fill[2]);
        }
        const edgeDist = Math.abs(d - rPx);
        if (edgeDist <= strokePx * 0.75) {
          const alpha = Math.round(255 * Math.max(0, 1 - edgeDist / (strokePx * 0.75)));
          setPixel(pxCenter + dx, pyCenter + dy, color[0], color[1], color[2], alpha);
        }
      }
    }
  };

  const drawLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    thickness: number,
    color: [number, number, number],
  ) => {
    const px1 = toPx(x1);
    const py1 = toPx(y1);
    const px2 = toPx(x2);
    const py2 = toPx(y2);
    const steps = Math.max(Math.abs(px2 - px1), Math.abs(py2 - py1), 1) * 2;
    const half = Math.ceil(thickness);
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const cx = px1 + (px2 - px1) * t;
      const cy = py1 + (py2 - py1) * t;
      const ix = Math.round(cx);
      const iy = Math.round(cy);
      for (let oy = -half; oy <= half; oy += 1) {
        for (let ox = -half; ox <= half; ox += 1) {
          const d = Math.hypot(ix + ox - cx, iy + oy - cy);
          if (d <= thickness) {
            const alpha = Math.round(255 * Math.max(0, 1 - d / (thickness + 0.35)));
            setPixel(ix + ox, iy + oy, color[0], color[1], color[2], alpha);
          }
        }
      }
    }
  };

  const ebony: [number, number, number] = [44, 28, 20];
  const gold: [number, number, number] = [186, 138, 46];
  const crimson: [number, number, number] = [194, 46, 56];
  const pocketDark: [number, number, number] = [10, 13, 22];

  // 2. Ornate center rose
  drawCircle(0, 0, 0.22, 2.2, ebony);
  drawCircle(0, 0, 0.195, 1.4, gold);
  drawCircle(0, 0, CARROM_COIN_RADIUS * 1.15, 1.8, crimson, [215, 78, 84]);
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    const inner = CARROM_COIN_RADIUS * 1.25;
    const outer = i % 2 === 0 ? 0.19 : 0.14;
    drawLine(
      Math.cos(a) * inner,
      Math.sin(a) * inner,
      Math.cos(a) * outer,
      Math.sin(a) * outer,
      1.1,
      i % 2 === 0 ? ebony : gold,
    );
  }

  // 3. Four diagonal foul arrows pointing toward pockets
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      drawLine(sx * 0.29, sy * 0.29, sx * 0.76, sy * 0.76, 1.25, ebony);
      // Small arrow head ticks near corner
      drawLine(sx * 0.76, sy * 0.76, sx * 0.69, sy * 0.76, 1.1, ebony);
      drawLine(sx * 0.76, sy * 0.76, sx * 0.76, sy * 0.69, 1.1, ebony);
      // Inner decorative arc circle near base of arrow
      drawCircle(sx * 0.34, sy * 0.34, 0.055, 1.0, gold);
    }
  }

  // 4. Four baselines with crimson end circles
  const span = CARROM_BASELINE_HALF_SPAN;
  const off = CARROM_BASELINE_OFFSET;
  const band = 0.044;
  // South & North baselines
  for (const sy of [-1, 1]) {
    const y = sy * off;
    drawLine(-span, y - band, span, y - band, 1.4, ebony);
    drawLine(-span, y + band, span, y + band, 1.4, ebony);
    drawCircle(-span, y, band, 1.6, ebony, crimson);
    drawCircle(span, y, band, 1.6, ebony, crimson);
    drawCircle(-span, y, band * 0.42, 1.0, gold);
    drawCircle(span, y, band * 0.42, 1.0, gold);
  }
  // West & East baselines
  for (const sx of [-1, 1]) {
    const x = sx * off;
    drawLine(x - band, -span, x - band, span, 1.4, ebony);
    drawLine(x + band, -span, x + band, span, 1.4, ebony);
    drawCircle(x, -span, band, 1.6, ebony, crimson);
    drawCircle(x, span, band, 1.6, ebony, crimson);
    drawCircle(x, -span, band * 0.42, 1.0, gold);
    drawCircle(x, span, band * 0.42, 1.0, gold);
  }

  // 5. Four corner pockets with brushed gold rim
  for (const pocket of CARROM_POCKETS) {
    drawCircle(pocket.x, pocket.y, CARROM_POCKET_RADIUS * 1.08, 2.6, gold, pocketDark);
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.needsUpdate = true;
  texture.flipY = false;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  return texture;
}

function createCoinMesh(type: CarromPiece['type']): THREE.Group {
  const group = new THREE.Group();
  const radius = CARROM_COIN_RADIUS;
  const height = 0.036;

  const baseColor = type === 'white' ? 0xf4ecd6 : type === 'black' ? 0x222632 : 0xc92a42;
  const ringColor = type === 'white' ? 0xd4b26a : type === 'black' ? 0x646b7d : 0xf2c14e;

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.96, radius, height, 24),
    new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness: type === 'black' ? 0.34 : 0.4,
      metalness: type === 'queen' ? 0.22 : 0.1,
    }),
  );
  body.position.y = height / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.48, radius * 0.68, 24),
    new THREE.MeshStandardMaterial({
      color: ringColor,
      roughness: 0.35,
      metalness: 0.35,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = height + 0.0012;
  group.add(ring);

  if (type === 'queen') {
    const crown = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 0.25, 16),
      new THREE.MeshStandardMaterial({
        color: 0xf2c14e,
        roughness: 0.25,
        metalness: 0.6,
      }),
    );
    crown.rotation.x = -Math.PI / 2;
    crown.position.y = height + 0.0016;
    group.add(crown);
  }

  return group;
}

function createStrikerMesh(): {
  group: THREE.Group;
  haloMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  const radius = CARROM_STRIKER_RADIUS;
  const height = 0.044;

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.96, radius, height, 28),
    new THREE.MeshStandardMaterial({
      color: 0xfff7e6,
      roughness: 0.22,
      metalness: 0.16,
    }),
  );
  body.position.y = height / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const goldRing = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.56, radius * 0.78, 28),
    new THREE.MeshStandardMaterial({
      color: 0xe6b84c,
      roughness: 0.25,
      metalness: 0.65,
    }),
  );
  goldRing.rotation.x = -Math.PI / 2;
  goldRing.position.y = height + 0.0014;
  group.add(goldRing);

  const centerDot = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.24, 18),
    new THREE.MeshStandardMaterial({
      color: 0xc92a42,
      roughness: 0.3,
      metalness: 0.2,
    }),
  );
  centerDot.rotation.x = -Math.PI / 2;
  centerDot.position.y = height + 0.0018;
  group.add(centerDot);

  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xf2c14e,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
  });
  const haloMesh = new THREE.Mesh(new THREE.RingGeometry(radius * 1.08, radius * 1.38, 32), haloMat);
  haloMesh.rotation.x = -Math.PI / 2;
  haloMesh.position.y = 0.004;
  group.add(haloMesh);

  return { group, haloMesh, haloMat };
}

export function CarromScene3D({ renderStateRef, onAimChange, onShoot, onError }: Props) {
  const layoutRef = useRef({ width: 320, height: 320 });
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const activeAimRef = useRef<CarromSlingshotAim | null>(null);
  const dragOriginRef = useRef<{ x: number; y: number; mode: 'striker' | 'relative' } | null>(null);
  const pullPointRef = useRef<{ x: number; y: number } | null>(null);
  const onAimChangeRef = useRef(onAimChange);
  const onShootRef = useRef(onShoot);
  const onErrorRef = useRef(onError);
  const disposedRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    onAimChangeRef.current = onAimChange;
  }, [onAimChange]);
  useEffect(() => {
    onShootRef.current = onShoot;
  }, [onShoot]);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const screenToViewBoard = useCallback((locationX: number, locationY: number): { x: number; y: number } => {
    const { width, height } = layoutRef.current;
    if (width <= 0 || height <= 0) return { x: 0, y: 0 };
    const camera = cameraRef.current;
    if (camera) {
      const ndcX = (locationX / width) * 2 - 1;
      const ndcY = -(locationY / height) * 2 + 1;
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const hit = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(plane, hit)) {
        return { x: hit.x, y: hit.z };
      }
    }
    return {
      x: (locationX / width) * 2 - 1,
      y: (locationY / height) * 2 - 1,
    };
  }, []);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => {
        const state = renderStateRef.current;
        return state.canShoot && state.strikerValid && !state.isAnimating;
      },
      onMoveShouldSetPanResponder: () => {
        const state = renderStateRef.current;
        return state.canShoot && state.strikerValid && !state.isAnimating;
      },
      onPanResponderGrant: (evt) => {
        const state = renderStateRef.current;
        if (!state.canShoot || !state.strikerValid || state.isAnimating) return;
        const touch = screenToViewBoard(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
        const strikerView = boardToViewCoords(state.striker.x, state.striker.y, state.rotationRad);
        const nearStriker = Math.hypot(touch.x - strikerView.x, touch.y - strikerView.y) <= 0.28;
        dragOriginRef.current = {
          x: nearStriker ? strikerView.x : touch.x,
          y: nearStriker ? strikerView.y : touch.y,
          mode: nearStriker ? 'striker' : 'relative',
        };
        pullPointRef.current = strikerView;
        activeAimRef.current = null;
        onAimChangeRef.current?.(null);
      },
      onPanResponderMove: (evt) => {
        const state = renderStateRef.current;
        const origin = dragOriginRef.current;
        if (!origin || !state.canShoot || !state.strikerValid || state.isAnimating) return;
        const touch = screenToViewBoard(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
        const strikerView = boardToViewCoords(state.striker.x, state.striker.y, state.rotationRad);
        const pullViewX = origin.mode === 'striker' ? touch.x : strikerView.x + (touch.x - origin.x);
        const pullViewY = origin.mode === 'striker' ? touch.y : strikerView.y + (touch.y - origin.y);
        pullPointRef.current = { x: pullViewX, y: pullViewY };
        const aim = computeSlingshotAim({
          strikerViewX: strikerView.x,
          strikerViewY: strikerView.y,
          pullViewX,
          pullViewY,
        });
        activeAimRef.current = aim;
        onAimChangeRef.current?.(aim);
      },
      onPanResponderRelease: () => {
        const state = renderStateRef.current;
        const aim = activeAimRef.current;
        dragOriginRef.current = null;
        pullPointRef.current = null;
        activeAimRef.current = null;
        onAimChangeRef.current?.(null);
        if (aim?.armed && state.canShoot && state.strikerValid && !state.isAnimating) {
          const boardAngle = viewToBoardAngle(aim.viewAngle, state.rotationRad);
          onShootRef.current(boardAngle, aim.power);
        }
      },
      onPanResponderTerminate: () => {
        dragOriginRef.current = null;
        pullPointRef.current = null;
        activeAimRef.current = null;
        onAimChangeRef.current?.(null);
      },
    }),
  ).current;

  const onContextCreate = useCallback(
    (gl: ExpoWebGLRenderingContext) => {
      disposedRef.current = false;
      let renderer: THREE.WebGLRenderer | null = null;
      let boardTexture: THREE.DataTexture | null = null;

      try {
        const width = Math.max(1, gl.drawingBufferWidth);
        const height = Math.max(1, gl.drawingBufferHeight);
        const canvasAdapter = {
          width,
          height,
          style: {},
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          getContext: () => gl,
        };

        renderer = createThreeRenderer(gl, canvasAdapter as unknown as HTMLCanvasElement);
        renderer.setPixelRatio(1);
        renderer.setSize(width, height, false);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x090d1a);

        // Elevated 3D perspective camera (~28 deg tilt) framing the entire square Carrom board
        const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 25);
        camera.position.set(0, 3.65, 1.92);
        camera.lookAt(0, -0.05, 0.06);
        cameraRef.current = camera;

        // Royal Lounge lighting: warm overhead lamp + midnight cool fill
        const hemiLight = new THREE.HemisphereLight(0xfff4de, 0x162040, 0.92);
        scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.15);
        keyLight.position.set(1.8, 4.6, 2.2);
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.width = 512;
        keyLight.shadow.mapSize.height = 512;
        keyLight.shadow.camera.near = 1;
        keyLight.shadow.camera.far = 12;
        keyLight.shadow.camera.left = -1.6;
        keyLight.shadow.camera.right = 1.6;
        keyLight.shadow.camera.top = 1.6;
        keyLight.shadow.camera.bottom = -1.6;
        scene.add(keyLight);

        const rimLight = new THREE.PointLight(0xe6b84c, 0.55, 8);
        rimLight.position.set(-2.0, 2.0, -1.8);
        scene.add(rimLight);

        // Board assembly
        const boardGroup = new THREE.Group();
        scene.add(boardGroup);

        boardTexture = createBoardSurfaceTexture();
        const surfaceMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(2.0, 2.0),
          new THREE.MeshStandardMaterial({
            map: boardTexture,
            roughness: 0.42,
            metalness: 0.06,
          }),
        );
        surfaceMesh.rotation.x = -Math.PI / 2;
        surfaceMesh.receiveShadow = true;
        boardGroup.add(surfaceMesh);

        // Thick mahogany plinth beneath the surface
        const plinth = new THREE.Mesh(
          new THREE.BoxGeometry(2.26, 0.14, 2.26),
          new THREE.MeshStandardMaterial({ color: 0x23130d, roughness: 0.52, metalness: 0.14 }),
        );
        plinth.position.y = -0.072;
        plinth.receiveShadow = true;
        boardGroup.add(plinth);

        // 4 Raised mahogany/walnut bumper rails
        const railMat = new THREE.MeshStandardMaterial({ color: 0x3b2116, roughness: 0.36, metalness: 0.16 });
        const railSpecs: [number, number, number, number][] = [
          [0, -1.07, 2.28, 0.14],
          [0, 1.07, 2.28, 0.14],
          [-1.07, 0, 0.14, 2.0],
          [1.07, 0, 0.14, 2.0],
        ];
        for (const [rx, rz, rw, rd] of railSpecs) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.12, rd), railMat);
          rail.position.set(rx, 0.055, rz);
          rail.castShadow = true;
          rail.receiveShadow = true;
          boardGroup.add(rail);
        }

        // 4 Brushed-gold corner brackets
        const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.25, metalness: 0.78 });
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const cap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.128, 0.16), goldMat);
            cap.position.set(sx * 1.06, 0.058, sz * 1.06);
            boardGroup.add(cap);
          }
        }

        // Recessed dark pocket wells
        const wellMat = new THREE.MeshBasicMaterial({ color: 0x05070e });
        for (const pocket of CARROM_POCKETS) {
          const well = new THREE.Mesh(
            new THREE.CylinderGeometry(CARROM_POCKET_RADIUS * 0.94, CARROM_POCKET_RADIUS * 0.94, 0.012, 24),
            wellMat,
          );
          well.position.set(pocket.x, -0.002, pocket.y);
          boardGroup.add(well);
        }

        // Dynamic coin pool (mapped by piece.id)
        const coinMeshes = new Map<string, THREE.Group>();
        const { group: strikerGroup, haloMesh: strikerHalo, haloMat: strikerHaloMat } = createStrikerMesh();
        scene.add(strikerGroup);

        // Aiming power ring + dotted guide beads + slingshot tension band
        const powerRingMat = new THREE.MeshBasicMaterial({
          color: 0xf2c14e,
          transparent: true,
          opacity: 0.75,
          side: THREE.DoubleSide,
        });
        const powerRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 40), powerRingMat);
        powerRing.rotation.x = -Math.PI / 2;
        powerRing.position.y = 0.009;
        powerRing.visible = false;
        scene.add(powerRing);

        const GUIDE_DOT_COUNT = 22;
        const guideDots: THREE.Mesh[] = [];
        const dotGeo = new THREE.SphereGeometry(0.012, 10, 10);
        const dotMat = new THREE.MeshBasicMaterial({ color: 0xf7d674, transparent: true, opacity: 0.88 });
        for (let i = 0; i < GUIDE_DOT_COUNT; i += 1) {
          const dot = new THREE.Mesh(dotGeo, dotMat);
          dot.visible = false;
          scene.add(dot);
          guideDots.push(dot);
        }

        const slingGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0.025, 0),
          new THREE.Vector3(0, 0.025, 0),
        ]);
        const slingLine = new THREE.Line(
          slingGeo,
          new THREE.LineBasicMaterial({ color: 0xf2c14e, transparent: true, opacity: 0.85 }),
        );
        slingLine.visible = false;
        scene.add(slingLine);

        let lastFrameTime = Date.now();
        const renderLoop = () => {
          if (disposedRef.current || !renderer) return;
          rafRef.current = requestAnimationFrame(renderLoop);

          const now = Date.now();
          const state = renderStateRef.current;
          const aim = activeAimRef.current;
          const targetInterval = state.isAnimating || aim?.armed ? 16 : 33;
          if (now - lastFrameTime < targetInterval) return;
          lastFrameTime = now;

          try {
            // Update aspect ratio if GL surface resized
            if (gl.drawingBufferWidth > 0 && gl.drawingBufferHeight > 0) {
              const aspect = gl.drawingBufferWidth / gl.drawingBufferHeight;
              if (Math.abs(camera.aspect - aspect) > 0.01) {
                camera.aspect = aspect;
                camera.updateProjectionMatrix();
                renderer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight, false);
              }
            }

            // Sync coins
            const activeIds = new Set<string>();
            for (const piece of state.pieces) {
              activeIds.add(piece.id);
              let mesh = coinMeshes.get(piece.id);
              if (!mesh) {
                mesh = createCoinMesh(piece.type);
                coinMeshes.set(piece.id, mesh);
                scene.add(mesh);
              }
              const viewPos = boardToViewCoords(piece.x, piece.y, state.rotationRad);
              mesh.position.set(viewPos.x, 0, viewPos.y);
              mesh.visible = true;
            }
            for (const [id, mesh] of coinMeshes.entries()) {
              if (!activeIds.has(id)) {
                mesh.visible = false;
              }
            }

            // Sync striker
            if (state.striker.visible && !state.striker.pocketed) {
              const sv = boardToViewCoords(state.striker.x, state.striker.y, state.rotationRad);
              strikerGroup.position.set(sv.x, 0, sv.y);
              strikerGroup.visible = true;

              const pulse = 0.5 + 0.5 * Math.sin(now * 0.006);
              if (!state.strikerValid && state.canShoot && !state.isAnimating) {
                strikerHalo.visible = true;
                strikerHaloMat.color.setHex(0xef4444);
                strikerHaloMat.opacity = 0.55 + pulse * 0.3;
              } else if (state.canShoot && !state.isAnimating) {
                strikerHalo.visible = true;
                strikerHaloMat.color.setHex(0xf2c14e);
                strikerHaloMat.opacity = 0.35 + pulse * 0.35;
              } else {
                strikerHalo.visible = false;
              }

              // Sync aiming power ring & trajectory dots
              if (aim?.armed && state.canShoot && !state.isAnimating) {
                const ringRadius = CARROM_STRIKER_RADIUS + 0.04 + aim.power * 0.24;
                powerRing.visible = true;
                powerRing.position.set(sv.x, 0.009, sv.y);
                powerRing.scale.set(ringRadius, ringRadius, 1);
                const colorHex = aim.power > 0.78 ? 0xef4444 : aim.power > 0.45 ? 0xf59e0b : 0xf2c14e;
                powerRingMat.color.setHex(colorHex);

                // Dotted guide line across guidePoints segments
                const pts = aim.guidePoints;
                let totalLen = 0;
                const segLens: number[] = [];
                for (let i = 0; i < pts.length - 1; i += 1) {
                  const seg = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
                  segLens.push(seg);
                  totalLen += seg;
                }

                for (let i = 0; i < GUIDE_DOT_COUNT; i += 1) {
                  const dot = guideDots[i];
                  const targetD = ((i + 1) / (GUIDE_DOT_COUNT + 1)) * totalLen;
                  let accum = 0;
                  let placed = false;
                  for (let s = 0; s < segLens.length; s += 1) {
                    const segLen = segLens[s];
                    if (targetD <= accum + segLen && segLen > 1e-5) {
                      const localT = (targetD - accum) / segLen;
                      const px = pts[s].x + (pts[s + 1].x - pts[s].x) * localT;
                      const py = pts[s].y + (pts[s + 1].y - pts[s].y) * localT;
                      dot.position.set(px, 0.022, py);
                      const scale = Math.max(0.45, 1 - i / (GUIDE_DOT_COUNT * 1.15));
                      dot.scale.setScalar(scale);
                      dot.visible = true;
                      placed = true;
                      break;
                    }
                    accum += segLen;
                  }
                  if (!placed) dot.visible = false;
                }

                // Pull-back sling line
                const pull = pullPointRef.current;
                if (pull) {
                  const posAttr = slingGeo.getAttribute('position') as THREE.BufferAttribute;
                  posAttr.setXYZ(0, sv.x, 0.024, sv.y);
                  posAttr.setXYZ(1, pull.x, 0.024, pull.y);
                  posAttr.needsUpdate = true;
                  slingLine.visible = true;
                }
              } else {
                powerRing.visible = false;
                slingLine.visible = false;
                for (const dot of guideDots) dot.visible = false;
              }
            } else {
              strikerGroup.visible = false;
              powerRing.visible = false;
              slingLine.visible = false;
              for (const dot of guideDots) dot.visible = false;
            }

            renderer.render(scene, camera);
            gl.endFrameEXP();
          } catch (renderCause) {
            disposedRef.current = true;
            if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
            const err = renderCause instanceof Error ? renderCause : new Error(String(renderCause));
            onErrorRef.current(err);
          }
        };

        renderLoop();
      } catch (cause) {
        boardTexture?.dispose();
        renderer?.dispose();
        const err = cause instanceof Error ? cause : new Error(String(cause));
        onErrorRef.current(new Error(`CarromScene3D init failed: ${err.message}`));
      }
    },
    [renderStateRef],
  );

  useEffect(() => {
    return () => {
      disposedRef.current = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      cameraRef.current = null;
    };
  }, []);

  return (
    <View
      style={styles.container}
      onLayout={(evt) => {
        layoutRef.current = {
          width: evt.nativeEvent.layout.width,
          height: evt.nativeEvent.layout.height,
        };
      }}
      {...panResponder.panHandlers}
    >
      <GLView style={styles.gl} onContextCreate={onContextCreate} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#090D1A',
  },
  gl: {
    flex: 1,
  },
});
