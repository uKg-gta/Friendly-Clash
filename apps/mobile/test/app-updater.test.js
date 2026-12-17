import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  buildRawAppConfigUrl,
  checkForAppUpdate,
  formatBytes,
  parseCommitShaFromBody,
  parseExplicitVersionCode,
  selectLatestApkRelease,
} from '../src/lib/app-updater-core.ts';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

function mockJsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

test('app-updater-core parses commit SHAs, explicit versionCodes, and byte sizes', () => {
  assert.equal(
    parseCommitShaFromBody(
      'Automated signed Android preview APK. Source branch: main. Source commit: 36313debf83fa005b8e42d2554b3cec04c1aaff9.',
    ),
    '36313debf83fa005b8e42d2554b3cec04c1aaff9',
  );
  assert.equal(parseCommitShaFromBody('No sha here'), null);
  assert.equal(parseExplicitVersionCode('Preview #6\nversionCode: 16'), 16);
  assert.equal(parseExplicitVersionCode('versionCode=17'), 17);
  assert.equal(parseExplicitVersionCode('No version'), null);
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(201_730_660), '192.4 MB');
});

test('selectLatestApkRelease skips drafts and picks the newest release by published_at', () => {
  const result = selectLatestApkRelease([
    {
      tag_name: 'draft-1',
      name: 'Draft',
      body: null,
      draft: true,
      prerelease: true,
      html_url: 'https://github.com/uKg-gta/Friendly-Clash/releases/tag/draft-1',
      published_at: '2026-12-15T00:00:00Z',
      assets: [
        {
          name: 'friendly-clash-preview.apk',
          size: 100,
          browser_download_url: 'https://github.com/uKg-gta/Friendly-Clash/releases/download/draft-1/a.apk',
        },
      ],
    },
    {
      tag_name: 'preview-9-1',
      name: 'Friendly Clash Preview #9',
      body: 'Source commit: 2208ec9ed387d8c1a01c0823989fd9cab2a0e8dc.',
      draft: false,
      prerelease: true,
      html_url: 'https://github.com/uKg-gta/Friendly-Clash/releases/tag/preview-9-1',
      published_at: '2026-12-14T14:26:09Z',
      assets: [
        {
          name: 'friendly-clash-preview.apk',
          size: 200_000_000,
          browser_download_url:
            'https://github.com/uKg-gta/Friendly-Clash/releases/download/preview-9-1/friendly-clash-preview.apk',
        },
      ],
    },
    {
      tag_name: 'preview-10-1',
      name: 'Friendly Clash Preview #10',
      body: 'Source commit: 6ada84f67c6b4b49cf0016bba28ec8a9f279b61e.',
      draft: false,
      prerelease: true,
      html_url: 'https://github.com/uKg-gta/Friendly-Clash/releases/tag/preview-10-1',
      published_at: '2026-12-14T19:43:32Z',
      assets: [
        {
          name: 'friendly-clash-preview.apk',
          size: 202_000_000,
          browser_download_url:
            'https://github.com/uKg-gta/Friendly-Clash/releases/download/preview-10-1/friendly-clash-preview.apk',
        },
      ],
    },
  ]);

  assert.ok(result);
  assert.equal(result.release.tag_name, 'preview-10-1');
  assert.equal(result.apkAsset.name, 'friendly-clash-preview.apk');
});

test('checkForAppUpdate detects newer release via source commit app.json', async () => {
  const sha = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const mockFetch = async (url) => {
    if (String(url).includes('/releases')) {
      return mockJsonResponse([
        {
          tag_name: 'preview-6-1',
          name: 'Friendly Clash Preview #6',
          body: `Automated signed Android preview APK. Source branch: main. Source commit: ${sha}.`,
          draft: false,
          prerelease: true,
          html_url: 'https://github.com/uKg-gta/Friendly-Clash/releases/tag/preview-6-1',
          published_at: '2026-12-14T10:00:00Z',
          assets: [
            {
              name: 'friendly-clash-preview.apk',
              size: 195_000_000,
              browser_download_url:
                'https://github.com/uKg-gta/Friendly-Clash/releases/download/preview-6-1/friendly-clash-preview.apk',
            },
          ],
        },
      ]);
    }
    if (String(url) === buildRawAppConfigUrl(sha)) {
      return mockJsonResponse({ expo: { android: { versionCode: 16 } } });
    }
    return mockJsonResponse({ message: 'Not found' }, 404);
  };

  const updateResult = await checkForAppUpdate({ currentVersionCode: 15, fetchImpl: mockFetch });
  assert.equal(updateResult.status, 'update_available');
  assert.equal(updateResult.update.versionCode, 16);
  assert.equal(updateResult.update.tagName, 'preview-6-1');

  const upToDate = await checkForAppUpdate({ currentVersionCode: 16, fetchImpl: mockFetch });
  assert.equal(upToDate.status, 'up_to_date');
  assert.equal(upToDate.latestVersionCode, 16);
});

test('withApkUpdater plugin loads as CommonJS function and injects Android install permission, FileProvider, and native module', () => {
  const appConfig = JSON.parse(readFileSync(resolve(here, '../app.json'), 'utf8'));
  const pluginSource = readFileSync(resolve(here, '../plugins/withApkUpdater.cjs'), 'utf8');
  const pluginFn = require('../plugins/withApkUpdater.cjs');

  assert.equal(typeof pluginFn, 'function');
  assert.ok(appConfig.expo.plugins.includes('./plugins/withApkUpdater.cjs'));
  assert.match(pluginSource, /android\.permission\.REQUEST_INSTALL_PACKAGES/);
  assert.match(pluginSource, /androidx\.core\.content\.FileProvider/);
  assert.match(pluginSource, /ApkUpdaterModule/);
  assert.match(pluginSource, /ApkUpdaterPackage/);
  assert.match(pluginSource, /ACTION_MANAGE_UNKNOWN_APP_SOURCES/);
  assert.match(pluginSource, /application\/vnd\.android\.package-archive/);
});

test('Expo Updates OTA config is wired in app.json and eas.json', async () => {
  const { readFileSync } = await import('node:fs');
  const { URL } = await import('node:url');
  const appConfig = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'));
  const easConfig = JSON.parse(readFileSync(new URL('../eas.json', import.meta.url), 'utf8'));

  assert.equal(appConfig.expo.updates.enabled, true);
  assert.equal(appConfig.expo.updates.url, `https://u.expo.dev/${appConfig.expo.extra.eas.projectId}`);
  assert.deepEqual(appConfig.expo.runtimeVersion, { policy: 'fingerprint' });
  assert.equal(easConfig.build.preview.channel, 'preview');
  assert.equal(easConfig.build.production.channel, 'production');
});
