import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LUDO_HOME_LANES,
  LUDO_TRACK_COORDINATES,
  LUDO_START_INDICES,
  getLudoBoardPosition,
} from '../dist/index.js';

test('the mobile board has 52 track cells and maps each colour start to its authoritative start index', async () => {
  assert.equal(LUDO_TRACK_COORDINATES.length, 52);
  const expected = {
    red: LUDO_TRACK_COORDINATES[LUDO_START_INDICES.red],
    green: LUDO_TRACK_COORDINATES[LUDO_START_INDICES.green],
    yellow: LUDO_TRACK_COORDINATES[LUDO_START_INDICES.yellow],
    blue: LUDO_TRACK_COORDINATES[LUDO_START_INDICES.blue],
  };
  for (const color of Object.keys(expected)) {
    assert.deepEqual(getLudoBoardPosition(color, 0, 0), expected[color]);
  }
});

test('each player has six ordered home-lane cells and four separate yard cells', () => {
  for (const color of ['red', 'green', 'yellow', 'blue']) {
    assert.equal(LUDO_HOME_LANES[color].length, 6);
    assert.deepEqual(getLudoBoardPosition(color, 51, 0), LUDO_HOME_LANES[color][0]);
    assert.deepEqual(getLudoBoardPosition(color, 56, 0), LUDO_HOME_LANES[color][5]);
    for (let token = 0; token < 4; token += 1) {
      assert.ok(getLudoBoardPosition(color, -1, token));
    }
  }
});

test('invalid token positions and indices do not produce board coordinates', () => {
  assert.equal(getLudoBoardPosition('red', 57, 0), null);
  assert.equal(getLudoBoardPosition('red', -2, 0), null);
  assert.equal(getLudoBoardPosition('red', 12, 4), null);
});
