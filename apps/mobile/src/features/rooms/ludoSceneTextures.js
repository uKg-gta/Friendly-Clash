import * as THREE from 'three';

const PIP_INDICES = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

const clamp = (value) => Math.max(0, Math.min(1, value));
const mix = (a, b, t) => Math.round(a + (b - a) * clamp(t));
const mixColor = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

function makeTexture(data, width, height) {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Native replacement for the prototype's CanvasTexture die faces.
 * Every pixel (including the gold pip gradients and inlay) is authored in a
 * typed array, so no document, canvas, or browser graphics globals are needed.
 */
export function createDieFaceDataTexture(value, size = 256) {
  if (!Number.isInteger(value) || value < 1 || value > 6) {
    throw new RangeError('Die face value must be an integer from 1 to 6.');
  }
  const data = new Uint8Array(size * size * 4);
  const coords = [
    [0.28125, 0.28125],
    [0.5, 0.28125],
    [0.71875, 0.28125],
    [0.28125, 0.5],
    [0.5, 0.5],
    [0.71875, 0.5],
    [0.28125, 0.71875],
    [0.5, 0.71875],
    [0.71875, 0.71875],
  ];
  const pipCenters = PIP_INDICES[value].map((index) => coords[index]);
  const border = Math.max(3, Math.round(size * 0.047));
  const groove = Math.max(1, Math.round(size * 0.011));
  const pipRadius = size * 0.082;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const gradient = (x + y) / Math.max(1, (size - 1) * 2);
      let rgb = mixColor([27, 37, 69], [12, 18, 36], gradient);
      const edge = x < border || y < border || x >= size - border || y >= size - border;
      const inset = x < border * 2 || y < border * 2 || x >= size - border * 2 || y >= size - border * 2;
      if (edge) {
        const glint = 0.9 + 0.1 * (1 - Math.abs(x - y) / size);
        rgb = [mix(158, 255, glint), mix(113, 220, glint), mix(16, 115, glint)];
      } else if (
        inset &&
        (Math.abs(x - border * 2) <= groove ||
          Math.abs(y - border * 2) <= groove ||
          Math.abs(x - (size - border * 2 - 1)) <= groove ||
          Math.abs(y - (size - border * 2 - 1)) <= groove)
      ) {
        rgb = mixColor(rgb, [242, 193, 78], 0.28);
      }

      for (const center of pipCenters) {
        const dx = x - center[0] * (size - 1);
        const dy = y - center[1] * (size - 1);
        const distance = Math.hypot(dx, dy);
        if (distance <= pipRadius) {
          const radial = 1 - distance / pipRadius;
          const pipColor =
            radial > 0.55
              ? mixColor([242, 193, 78], [255, 245, 204], (radial - 0.55) / 0.45)
              : mixColor([158, 113, 16], [242, 193, 78], radial / 0.55);
          rgb = pipColor;
          break;
        }
      }
      const offset = (y * size + x) * 4;
      data[offset] = rgb[0];
      data[offset + 1] = rgb[1];
      data[offset + 2] = rgb[2];
      data[offset + 3] = 255;
    }
  }
  return makeTexture(data, size, size);
}

/**
 * Radial midnight backdrop used behind the board. This is also the intentional
 * Expo GL fallback when a transparent GL surface cannot be composited reliably.
 */
export function createMidnightBackdropDataTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const centre = [19, 29, 59];
  const middle = [9, 14, 30];
  const outer = [5, 7, 15];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = (x / (size - 1) - 0.5) / 0.78;
      const ny = (y / (size - 1) - 0.42) / 0.78;
      const radius = Math.hypot(nx, ny);
      const rgb =
        radius < 0.58 ? mixColor(centre, middle, radius / 0.58) : mixColor(middle, outer, (radius - 0.58) / 0.5);
      const offset = (y * size + x) * 4;
      data[offset] = rgb[0];
      data[offset + 1] = rgb[1];
      data[offset + 2] = rgb[2];
      data[offset + 3] = 255;
    }
  }
  return makeTexture(data, size, size);
}

const DIGIT_GLYPHS = {
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '..##.', '.#...', '#....', '#####'],
  3: ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
};

/**
 * Circular Midnight & Gold badge texture displaying pawn numbers 1-4 above legal 3D tokens.
 */
export function createTokenNumberBadgeDataTexture(value, size = 64) {
  if (!Number.isInteger(value) || value < 1 || value > 4) {
    throw new RangeError('Token badge value must be an integer from 1 to 4.');
  }
  const data = new Uint8Array(size * size * 4);
  const center = (size - 1) / 2;
  const outerRadius = size * 0.46;
  const borderWidth = Math.max(2, size * 0.08);
  const innerRadius = outerRadius - borderWidth;
  const glyph = DIGIT_GLYPHS[value];
  const glyphRows = glyph.length;
  const glyphCols = glyph[0].length;
  const cellSize = size * 0.075;
  const glyphWidth = glyphCols * cellSize;
  const glyphHeight = glyphRows * cellSize;
  const glyphLeft = center - glyphWidth / 2;
  const glyphTop = center - glyphHeight / 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dist = Math.hypot(x - center, y - center);
      const offset = (y * size + x) * 4;
      if (dist > outerRadius) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        continue;
      }

      let rgb = dist >= innerRadius ? [242, 193, 78] : [13, 20, 38];
      const gx = Math.floor((x - glyphLeft) / cellSize);
      const gy = Math.floor((size - 1 - y - glyphTop) / cellSize);
      if (gx >= 0 && gx < glyphCols && gy >= 0 && gy < glyphRows && glyph[gy][gx] === '#') {
        rgb = [255, 246, 214];
      }

      data[offset] = rgb[0];
      data[offset + 1] = rgb[1];
      data[offset + 2] = rgb[2];
      data[offset + 3] = 255;
    }
  }
  return makeTexture(data, size, size);
}
