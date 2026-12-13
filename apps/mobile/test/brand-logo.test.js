import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { materializeBrandAssets } from '../scripts/materialize-brand-assets.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const mobileRoot = resolve(here, '..');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('Expo app.json configures launcher icon, adaptive icon foreground, and splash screen', () => {
  const appConfig = JSON.parse(readFileSync(resolve(mobileRoot, 'app.json'), 'utf8'));

  assert.equal(appConfig.expo.icon, './assets/images/icon.png');
  assert.equal(appConfig.expo.android.adaptiveIcon.foregroundImage, './assets/images/adaptive-icon.png');
  assert.equal(appConfig.expo.android.adaptiveIcon.backgroundColor, '#0B1020');
  assert.equal(appConfig.expo.splash.image, './assets/images/adaptive-icon.png');
  assert.equal(appConfig.expo.splash.backgroundColor, '#0B1020');
});

test('brand image assets materialize cleanly from base64 sources into valid PNGs', () => {
  materializeBrandAssets();

  for (const filename of ['icon.png', 'adaptive-icon.png']) {
    const filePath = resolve(mobileRoot, 'assets/images', filename);
    assert.equal(existsSync(filePath), true, `${filename} should exist after materialization`);
    const bytes = readFileSync(filePath);
    assert.equal(bytes.subarray(0, 8).equals(PNG_SIGNATURE), true, `${filename} should have a valid PNG header`);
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
