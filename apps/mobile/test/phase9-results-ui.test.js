import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const profile = readFileSync(new URL('../app/(tabs)/profile.tsx', import.meta.url), 'utf8');
const friends = readFileSync(new URL('../src/features/friends/FriendsScreen.tsx', import.meta.url), 'utf8');

test('Profile exposes match stats and paginated private match history', () => {
  assert.match(profile, /get_my_match_stats/);
  assert.match(profile, /get_my_match_history/);
  assert.match(profile, /Load more matches/);
  assert.match(profile, /Match stats/);
  assert.match(profile, /Match history/);
  assert.match(profile, /useFocusEffect/);
  assert.match(profile, /describeMatchStats\(entry\.stats, entry\.game\)/);
});

test('Friends exposes the accepted-friends leaderboard RPC', () => {
  assert.match(friends, /get_friends_leaderboard/);
  assert.match(friends, /Friends leaderboard/);
});
