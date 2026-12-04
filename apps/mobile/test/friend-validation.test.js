import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeFriendLookup } from '../src/lib/friend-validation.js';

test('username lookup trims, strips @ and normalizes case', () => {
  assert.deepEqual(normalizeFriendLookup('  @Friendly_42 '), {
    ok: true,
    value: 'friendly_42',
    kind: 'username',
  });
});

test('friend code lookup accepts exactly sixteen hex characters', () => {
  assert.deepEqual(normalizeFriendLookup('A1B2C3D4E5F60718'), {
    ok: true,
    value: 'a1b2c3d4e5f60718',
    kind: 'code',
  });
});

test('an @ prefix lets users search a hexadecimal username', () => {
  assert.deepEqual(normalizeFriendLookup('@A1B2C3D4E5F60718'), {
    ok: true,
    value: 'a1b2c3d4e5f60718',
    kind: 'username',
  });
});

test('lookup validation rejects partial and malformed values', () => {
  for (const value of ['', 'ab', 'two words', 'user.name', 'g'.repeat(21), '!!!']) {
    assert.equal(normalizeFriendLookup(value).ok, false, value);
  }
});
