import { Buffer } from 'node:buffer';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { materializeSoundAssets } from './materialize-sound-assets.mjs';

const scriptsDirectory = dirname(fileURLToPath(import.meta.url));
const imagesDirectory = resolve(scriptsDirectory, '../assets/images');

const BRAND_ASSETS = ['icon.png', 'adaptive-icon.png'];

export function materializeBrandAssets() {
  for (const filename of BRAND_ASSETS) {
    const sourcePath = resolve(imagesDirectory, `${filename}.b64`);
    const targetPath = resolve(imagesDirectory, filename);
    const decoded = Buffer.from(readFileSync(sourcePath, 'utf8').trim(), 'base64');

    if (existsSync(targetPath)) {
      const existing = readFileSync(targetPath);
      if (existing.equals(decoded)) continue;
    }

    writeFileSync(targetPath, decoded);
  }
}

export { materializeSoundAssets };

materializeBrandAssets();
materializeSoundAssets();
