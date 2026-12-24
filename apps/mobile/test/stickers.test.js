import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const mobileRoot = resolve(here, '..');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const EXPECTED_STICKER_IDS = [
  'oh_nice',
  'are_yaar',
  'jaldi_karo',
  'bach_gaya',
  'badla_lunga',
  'maza_aa_gaya',
  'sach_bolo',
  'gg_respect',
];

const REMOVED_LUDO_ONLY_STICKER_IDS = ['chhakka', 'gaya_beta', 'jaldi_chal', 'mat_kaat'];

test('Universal sticker pack defines all 8 game-agnostic stickers with valid PNG data URIs', () => {
  const packIndex = readFileSync(resolve(mobileRoot, 'src/features/rooms/stickers/stickerPack.ts'), 'utf8');
  const packA = readFileSync(resolve(mobileRoot, 'src/features/rooms/stickers/stickerPackA.ts'), 'utf8');
  const packB = readFileSync(resolve(mobileRoot, 'src/features/rooms/stickers/stickerPackB.ts'), 'utf8');
  const combinedData = `${packA}\n${packB}`;

  for (const oldId of REMOVED_LUDO_ONLY_STICKER_IDS) {
    assert.doesNotMatch(packIndex, new RegExp(`id: '${oldId}'`), `old Ludo sticker ${oldId} should be removed`);
  }

  for (const id of EXPECTED_STICKER_IDS) {
    assert.match(packIndex, new RegExp(`id: '${id}'`), `STICKER_PACK should include ${id}`);
    const constName = `STICKER_${id.toUpperCase()}_CHUNKS`;
    const match = combinedData.match(new RegExp(`const ${constName} = \\[([\\s\\S]*?)\\];`));
    assert.ok(match, `${constName} should be defined`);
    const base64 = [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]).join('');
    const bytes = Buffer.from(base64, 'base64');
    assert.equal(bytes.subarray(0, 8).equals(PNG_SIGNATURE), true, `${id} should decode to a valid PNG`);
  }
});

test('RoomsScreen and all four game screens wire the shared universal sticker pack', () => {
  const rooms = readFileSync(resolve(mobileRoot, 'src/features/rooms/RoomsScreen.tsx'), 'utf8');
  const ludo = readFileSync(resolve(mobileRoot, 'src/features/rooms/LudoGameScreen.tsx'), 'utf8');
  const uno = readFileSync(resolve(mobileRoot, 'src/features/rooms/UnoGameScreen.tsx'), 'utf8');
  const carrom = readFileSync(resolve(mobileRoot, 'src/features/rooms/CarromGameScreen.tsx'), 'utf8');
  const cardsPath = resolve(mobileRoot, 'src/features/conversation-cards/ConversationCardsScreen.tsx');
  const cards = readFileSync(cardsPath, 'utf8');

  assert.match(rooms, /joined\.onMessage\('sticker'/);
  assert.match(rooms, /type: 'send_sticker', stickerId/);
  for (const [name, src] of [
    ['LudoGameScreen', ludo],
    ['UnoGameScreen', uno],
    ['CarromGameScreen', carrom],
    ['ConversationCardsScreen', cards],
  ]) {
    assert.match(src, /STICKER_PACK/, `${name} should use STICKER_PACK`);
    assert.match(src, /STICKER_BY_ID/, `${name} should use STICKER_BY_ID`);
  }
});
