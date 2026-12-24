import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const withGradleJvmArgs = require('../plugins/withGradleJvmArgs.cjs');

test('app.json registers withGradleJvmArgs plugin and keeps versionCode >= 20', () => {
  const appJson = JSON.parse(readFileSync(resolve(here, '../app.json'), 'utf8'));
  assert.ok(appJson.expo.android.versionCode >= 20);
  assert.ok(
    appJson.expo.plugins.includes('./plugins/withGradleJvmArgs.cjs'),
    'expected ./plugins/withGradleJvmArgs.cjs in expo.plugins',
  );
});

test('applyGradleProperties raises org.gradle.jvmargs without duplicating keys', () => {
  const input = [
    { type: 'property', key: 'org.gradle.jvmargs', value: '-Xmx2048m -XX:MaxMetaspaceSize=512m' },
    { type: 'property', key: 'org.gradle.parallel', value: 'true' },
    { type: 'property', key: 'org.gradle.jvmargs', value: '-Xmx1024m' },
  ];
  const output = withGradleJvmArgs.applyGradleProperties(input, { ci: false });
  const jvmEntries = output.filter((item) => item.type === 'property' && item.key === 'org.gradle.jvmargs');
  assert.equal(jvmEntries.length, 1);
  assert.equal(jvmEntries[0].value, '-Xmx3072m -XX:MaxMetaspaceSize=1024m');
  assert.equal(
    output.some((item) => item.type === 'property' && item.key === 'org.gradle.daemon'),
    false,
  );
});

test('applyGradleProperties appends org.gradle.jvmargs and disables Gradle daemon in CI', () => {
  const output = withGradleJvmArgs.applyGradleProperties([], { ci: true });
  assert.deepEqual(output, [
    { type: 'property', key: 'org.gradle.jvmargs', value: '-Xmx3072m -XX:MaxMetaspaceSize=1024m' },
    { type: 'property', key: 'org.gradle.daemon', value: 'false' },
  ]);
});

test('withGradleJvmArgs attaches an android.gradleProperties config mod', () => {
  const config = withGradleJvmArgs({ name: 'Friendly Clash', slug: 'friendly-clash' });
  assert.equal(typeof config.mods?.android?.gradleProperties, 'function');
});
