import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const flags = read('../src/features/featureAvailability.ts');
const controls = read('../src/components/StubControls.tsx');
const rooms = read('../src/features/rooms/RoomsScreen.tsx');
const home = read('../src/features/home/HomeScreen.tsx');
const friends = read('../src/features/friends/FriendsScreen.tsx');
const profile = read('../app/(tabs)/profile.tsx');
const settings = read('../app/(tabs)/settings/index.tsx');
const match = read('../src/features/rooms/LudoGameScreen.tsx');

test('Phase 9B future features are centrally unavailable by default', () => {
  for (const key of [
    'quickClash',
    'roomSpectatorRestrictions',
    'uno',
    'moreGames',
    'liveCircleRooms',
    'inviteToRoom',
    'unoNotifications',
    'avatarPresets',
    'roomInviteAlerts',
    'lowDataMode',
    'friendsTabBadge',
    'voiceChat',
  ]) {
    assert.match(flags, new RegExp(`\\b${key}: false\\b`));
  }
});

test('unavailable controls have disabled accessibility state and no press callback', () => {
  assert.match(controls, /accessibilityState=\{\{ disabled: !enabled/);
  assert.match(controls, /disabled=\{!enabled\}/);
  assert.match(controls, /onPress=\{enabled \? onPress : undefined\}/);
  assert.match(controls, /SOON/);
});

test('Games keeps live Ludo room flows and truthful locked spectator behaviour', () => {
  assert.match(rooms, /createRoom/);
  assert.match(rooms, /joinRoom\(false\)/);
  assert.match(rooms, /joinRoom\(true\)/);
  assert.match(rooms, /0 open/);
  assert.match(rooms, /read-only spectator mode/);
  assert.match(rooms, /Player limit/);
  assert.match(rooms, /Turn timer/);
  assert.match(rooms, /Quick Clash/);
});

test('Friends uses real presence with a non-green offline state and an inert room-invite stub', () => {
  assert.match(friends, /onlineIds\.has\(item\.user_id\) \? 'Online' : 'Offline'/);
  assert.match(friends, /styles\.offline/);
  assert.match(friends, /Invite to room/);
  assert.match(friends, /Share\.share/);
});

test('Profile keeps real match data and uses a real friend count tile', () => {
  assert.match(profile, /get_my_match_stats/);
  assert.match(profile, /get_my_match_history/);
  assert.match(profile, /get_friend_connections/);
  assert.match(profile, /friendsCount/);
  assert.match(profile, /MATCHES/);
  assert.match(profile, /WIN RATE/);
  assert.match(profile, /FRIENDS/);
  assert.match(profile, /Choose photo/);
  assert.match(profile, /signOut/);
  assert.match(profile, /Delete account/);
});

test('Settings and Voice are inert while their dependencies are unavailable', () => {
  assert.match(settings, /Room Invite Alerts/);
  assert.match(settings, /Low-Data Mode/);
  assert.match(match, /accessibilityLabel="Voice chat, coming soon"/);
  assert.match(match, /voiceSoon/);
});

test('Home create/join entry points route to the real room flow and presence is live', () => {
  assert.match(home, /pathname: '\/\(tabs\)\/games', params: \{ mode: 'host' \}/);
  assert.match(home, /params: \{ mode: 'join' \}/);
  assert.match(home, /useFriendPresence/);
  assert.match(home, /onlineIds\.size/);
  assert.match(home, /get_friend_connections/);
  assert.match(home, /label="Notify me"/);
  assert.match(home, /featureAvailability\.unoNotifications/);
  assert.doesNotMatch(home, /Aarav Sharma|Riya Verma|Kabir Mehta|Konark/);
});

test('Profile does not claim an unimplemented verified-player status', () => {
  assert.doesNotMatch(profile, /Verified Player/);
});

test('Existing sound and haptics controls remain connected in the real match settings sheet', () => {
  assert.match(match, /Sound effects/);
  assert.match(match, /Haptic feedback/);
  assert.match(match, /onPress=\{onToggleSound\}/);
  assert.match(match, /onPress=\{onToggleHaptics\}/);
});

test('Home reports presence failures instead of displaying a false zero count', () => {
  assert.match(home, /friendsLoadError/);
  assert.match(home, /Presence unavailable/);
  assert.match(home, /Your circle is unavailable/);
});

test('Profile uses an unavailable marker rather than invented zero stats when stats are missing', () => {
  assert.match(profile, /matchStats \? String\(matchStats\.played\) : '—'/);
  assert.match(profile, /matchStats \? String\(matchStats\.won\) : '—'/);
  assert.match(profile, /matchStats \? String\(matchStats\.current_streak\) : '—'/);
});
