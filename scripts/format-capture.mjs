import { readFileSync } from 'node:fs';

const paths = [
  "packages/room-core/src/room.ts",
  "packages/room-core/src/types.ts",
  "packages/room-core/test/room.test.js",
  "packages/room-core/package.json",
  "packages/room-core/tsconfig.json",
  "packages/protocol/src/messages.ts",
  "packages/protocol/package.json",
  "packages/protocol/tsconfig.json",
  "apps/mobile/src/lib/cloudflare-room-client.ts",
  "apps/cloudflare/src/types.ts",
  "apps/cloudflare/test/worker.test.ts"
];

for (const path of paths) {
  console.log(`===FORMAT_FILE_BEGIN:${path}===`);
  console.log(readFileSync(path, 'utf8'));
  console.log(`===FORMAT_FILE_END:${path}===`);
}
