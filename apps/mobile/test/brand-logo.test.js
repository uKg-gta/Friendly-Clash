import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { materializeBrandAssets } from '../scripts/materialize-brand-assets.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const mobileRoot = resolve(here, '..');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function assertValidPng(bytes, filename) {
  assert.ok(bytes.subarray(0, 8).equals(PNG_SIGNATURE), `${filename} should have a PNG signature`);

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = -1;
  let sawHeader = false;
  let sawEnd = false;
  const imageData = [];

  while (offset < bytes.length) {
    assert.ok(offset + 12 <= bytes.length, `${filename} has a truncated PNG chunk header`);

    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    const chunkEnd = offset + 12 + length;
    assert.ok(chunkEnd <= bytes.length, `${filename} has a truncated ${type} chunk`);

    const crcInput = bytes.subarray(offset + 4, offset + 8 + length);
    const actualCrc = bytes.readUInt32BE(offset + 8 + length);
    assert.equal(actualCrc, crc32(crcInput), `${filename} has an invalid ${type} CRC`);

    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      assert.equal(length, 13, `${filename} should have a 13-byte IHDR`);
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
      sawHeader = true;
    } else if (type === 'IDAT') {
      imageData.push(data);
    } else if (type === 'IEND') {
      assert.equal(length, 0, `${filename} should have an empty IEND chunk`);
      sawEnd = true;
      offset = chunkEnd;
      break;
    }

    offset = chunkEnd;
  }

  assert.equal(sawHeader, true, `${filename} should contain IHDR`);
  assert.equal(sawEnd, true, `${filename} should contain IEND`);
  assert.equal(offset, bytes.length, `${filename} should not contain trailing or missing PNG data`);
  assert.ok(width > 0 && height > 0, `${filename} should declare valid dimensions`);
  assert.equal(bitDepth, 8, `${filename} should use 8-bit palette pixels`);
  assert.equal(colorType, 3, `${filename} should use indexed palette colour`);
  assert.equal(interlace, 0, `${filename} should use non-interlaced scanlines`);
  assert.ok(imageData.length > 0, `${filename} should contain image data`);

  const decoded = inflateSync(Buffer.concat(imageData));
  const rowStride = width + 1;
  assert.equal(decoded.length, rowStride * height, `${filename} should decode to the complete image`);
  for (let row = 0; row < height; row += 1) {
    const filter = decoded[row * rowStride];
    assert.ok(filter >= 0 && filter <= 4, `${filename} row ${row} has an invalid PNG filter byte`);
  }
}

test('Expo app.json configures launcher icon, adaptive icon foreground, and SDK splash plugin', () => {
  const appConfig = JSON.parse(readFileSync(resolve(mobileRoot, 'app.json'), 'utf8'));

  assert.equal(appConfig.expo.icon, './assets/images/icon.png');
  assert.equal(appConfig.expo.android.adaptiveIcon.foregroundImage, './assets/images/adaptive-icon.png');
  assert.equal(appConfig.expo.android.adaptiveIcon.backgroundColor, '#0B1020');
  assert.equal(Object.hasOwn(appConfig.expo, 'splash'), false);

  const splashPlugin = appConfig.expo.plugins.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen',
  );
  assert.ok(splashPlugin, 'expo-splash-screen config plugin should be registered');
  assert.equal(splashPlugin[1].image, './assets/images/adaptive-icon.png');
  assert.equal(splashPlugin[1].resizeMode, 'contain');
  assert.equal(splashPlugin[1].backgroundColor, '#0B1020');
});

test('brand image assets materialize as complete, decoder-valid PNGs', () => {
  materializeBrandAssets();

  for (const filename of ['icon.png', 'adaptive-icon.png']) {
    const filePath = resolve(mobileRoot, 'assets/images', filename);
    assert.equal(existsSync(filePath), true, `${filename} should exist after materialization`);
    assertValidPng(readFileSync(filePath), filename);
  }
});

test('in-app BrandLogo component is wired into sign-in and loading screens', () => {
  const signIn = readFileSync(resolve(mobileRoot, 'app/sign-in.tsx'), 'utf8');
  const loading = readFileSync(resolve(mobileRoot, 'src/features/auth/LoadingScreen.tsx'), 'utf8');
  const brandLogo = readFileSync(resolve(mobileRoot, 'src/components/BrandLogo.tsx'), 'utf8');

  assert.match(brandLogo, /BRAND_LOGO_URI/);
  assert.match(signIn, /<BrandLogo\b/);
  assert.match(loading, /<BrandLogo\b/);
});
