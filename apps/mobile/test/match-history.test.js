import test from 'node:test';
import assert from 'node:assert/strict';
import { appendUniqueMatchHistory, getNextMatchHistoryCursor } from '../src/lib/match-history.ts';

const entry = (match_id, ended_at) => ({ match_id, ended_at });

test('history cursor is based on the final row in the page', () => {
  assert.deepEqual(getNextMatchHistoryCursor([entry('m1', '2026-12-02'), entry('m2', '2026-12-01')]), {
    p_before_ended_at: '2026-12-01',
    p_before_match_id: 'm2',
  });
  assert.equal(getNextMatchHistoryCursor([]), null);
});

test('appending a page de-duplicates retries and preserves descending stable order', () => {
  const page = appendUniqueMatchHistory(
    [entry('m1', '2026-12-03'), entry('m2', '2026-12-02')],
    [entry('m2', '2026-12-02'), entry('m3', '2026-12-02')],
  );
  assert.deepEqual(
    page.map((item) => item.match_id),
    ['m1', 'm3', 'm2'],
  );
});
