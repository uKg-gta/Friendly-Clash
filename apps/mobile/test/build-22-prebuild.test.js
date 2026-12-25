import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const app = JSON.parse(readFileSync(resolve(here, '../app.json'), 'utf8'));
const mobilePackage = JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf8'));
const gradlePlugin = readFileSync(resolve(here, '../plugins/withGradleJvmArgs.cjs'), 'utf8');

test('Build 22 Android config retains the approved package, version, and EAS project', () => {
  assert.equal(app.expo.android.package, 'com.umang.friendlyclash');
  assert.ok(app.expo.android.versionCode >= 22, 'Android versionCode must be >= 22');
  assert.equal(app.expo.extra.eas.projectId, '8a91bf0e-791c-40e6-acf5-cc72feb29a66');
});

test('Build 22 retains Skia and every required native config plugin', () => {
  assert.equal(mobilePackage.dependencies['@shopify/react-native-skia'], '2.11.1');
  const pluginNames = app.expo.plugins.map((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin));
  for (const plugin of [
    'expo-image-picker',
    'expo-splash-screen',
    'expo-secure-store',
    'expo-notifications',
    'expo-audio',
    '@livekit/react-native-expo-plugin',
    '@config-plugins/react-native-webrtc',
    './plugins/withApkUpdater.cjs',
    './plugins/withOptionalGoogleServices.cjs',
    './plugins/withGradleJvmArgs.cjs',
  ]) {
    assert.ok(pluginNames.includes(plugin), `missing Expo plugin: ${plugin}`);
  }
});

test('Build 22 keeps the Android Gradle metaspace allowance at 1024m', () => {
  assert.match(gradlePlugin, /MaxMetaspaceSize=1024m/);
});
