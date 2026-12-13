import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { materializeBrandAssets } from './materialize-brand-assets.mjs';

materializeBrandAssets();

const mobileDirectory = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = resolve(mobileDirectory, '../../..');
const packages = [
  '@friendly-clash/game-core',
  '@friendly-clash/room-core',
  '@friendly-clash/protocol',
];

for (const workspace of packages) {
  execFileSync('npm', ['run', 'build', '--workspace', workspace], {
    cwd: workspaceRoot,
    stdio: 'inherit',
  });
}
