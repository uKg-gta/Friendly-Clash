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
const tabsLayout = read('../app/(tabs)/_layout.tsx');
const match = read('../src/features/rooms/LudoGameScreen.tsx');
const presets = read('../src/lib/avatar-presets.ts');

test('Phase 9B2 enabled features are active while future Phase 10/12+ features stay unavailable', () => {
  for (const key of [
    'quickClash',
    'roomSpectatorRestrictions',
    'liveCircleRooms',
    'inviteToRoom',
    'unoNotifications',
    'avatarPresets',
    'roomInviteAlerts',
    'lowDataMode',
    'friendsTabBadge',
    'voiceChat',
    'uno',
    'carrom',
    'conversationCards',
  ]) {
    assert.match(flags, new RegExp(`\\b${key}: true\\b`));
  }

  for (const key of ['moreGames']) {
    assert.match(flags, new RegExp(`\\b${key}: false\\b`));
  }
});

test('unavailable controls have disabled accessibility state and no press callback', () => {
  assert.match(controls, /accessibilityState=\{\{ disabled: !enabled/);
  assert.match(controls, /disabled=\{!enabled\}/);
  assert.match(controls, /onPress=\{enabled \? onPress : undefined\}/);
  assert.match(controls, /SOON/);
});

test('Games connects Quick Clash, allowSpectators, and live circle discovery while keeping UNO/More stubbed', () => {
  assert.match(rooms, /createRoom/);
  assert.match(rooms, /joinRoom\(false\)/);
  assert.match(rooms, /joinRoom\(true\)/);
  assert.match(rooms, /Quick Clash/);
  assert.match(rooms, /allowSpectators/);
  assert.doesNotMatch(rooms, /LIVE IN YOUR CIRCLE/);
  assert.match(rooms, /Rules Book/);
  assert.match(rooms, /sync_live_room/);
  assert.match(rooms, /remove_live_room/);
  assert.match(rooms, /Player limit/);
  assert.match(rooms, /Turn timer/);
  assert.match(rooms, /featureAvailability\.uno/);
  assert.match(rooms, /featureAvailability\.moreGames/);
});

test('Friends uses real presence, privacy-gated social details, and real room invitations', () => {
  assert.match(friends, /onlineIds\.has\(item\.user_id\)/);
  assert.match(friends, /styles\.offline/);
  assert.match(friends, /get_friend_social_details/);
  assert.match(friends, /send_room_invitation/);
  assert.match(friends, /get_my_room_invitations/);
  assert.match(friends, /respond_room_invitation/);
  assert.match(friends, /Invite to room/);
  assert.match(friends, /Share\.share/);
});

test('Friends tab badge is backed by the server pending-request count RPC', () => {
  assert.match(tabsLayout, /get_pending_friend_request_count/);
  assert.match(tabsLayout, /tabBarBadge: pendingRequests > 0 \? pendingRequests : undefined/);
});

test('Profile keeps real match data, presets, and gates Verified Player strictly on server is_verified', () => {
  assert.match(profile, /get_my_match_stats/);
  assert.match(profile, /get_my_match_history/);
  assert.match(profile, /get_friend_connections/);
  assert.match(profile, /set_my_avatar_preset/);
  assert.match(profile, /profile\?\.is_verified === true/);
  assert.match(profile, /friendsCount/);
  assert.match(profile, /MATCHES/);
  assert.match(profile, /WIN RATE/);
  assert.match(profile, /FRIENDS/);
  assert.match(profile, /Edit/);
  assert.match(profile, /Change photo/);
  assert.match(profile, /signOut/);
  assert.match(profile, /Delete account/);
});

test('Avatar presets registry defines all 8 curated preset IDs', () => {
  for (const id of ['crown', 'dice', 'star', 'shield', 'spark', 'flame', 'moon', 'clover']) {
    assert.match(presets, new RegExp(`id: '${id}'`));
  }
});

test('Settings persists Room Invite Alerts, Share Activity, and Low-Data Mode while Match wires live Phase 10 Voice Chat', () => {
  assert.match(settings, /Room Invite Alerts/);
  assert.doesNotMatch(settings, /Turn Alerts/);
  assert.doesNotMatch(settings, /Friend Online Alerts/);
  assert.match(settings, /Low-Data Mode/);
  assert.match(settings, /update_my_notification_preferences/);
  assert.match(settings, /set_my_privacy_settings/);
  assert.match(match, /Room Voice Chat/);
  assert.match(match, /useVoiceChat/);
  assert.match(match, /PUSH TO TALK/);
  assert.match(match, /OPEN MIC/);
});

test('Home create/join entry points route to the real room flow, live presence, and room invites without game cards', () => {
  assert.match(home, /pathname: '\/\(tabs\)\/games', params: \{ mode: 'host' \}/);
  assert.match(home, /params: \{ mode: 'join' \}/);
  assert.doesNotMatch(home, /Pick your game/);
  assert.doesNotMatch(home, /3 games live/);
  assert.match(home, /useFriendPresence/);
  assert.match(home, /onlineIds\.size/);
  assert.match(home, /get_friend_connections/);
  assert.match(home, /get_my_room_invitations/);
  assert.doesNotMatch(home, /Notify me/);
  assert.doesNotMatch(home, /Aarav Sharma|Riya Verma|Kabir Mehta|Konark/);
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
