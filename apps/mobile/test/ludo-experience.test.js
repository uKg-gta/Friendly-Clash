import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import test from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const source = (path) => readFileSync(resolve(here, '../src/features/rooms', path), 'utf8');

test('starting a server-authoritative room opens the replacement full-screen Ludo page', () => {
  const rooms = source('RoomsScreen.tsx');
  const game = source('LudoGameScreen.tsx');

  assert.match(rooms, /joined\.onMessage\('game_state'/);
  assert.match(rooms, /lobby\.phase !== 'lobby' && game/);
  assert.match(rooms, /<LudoGameScreen/);
  assert.match(game, /<Modal[\s\S]*?visible/);
  assert.match(game, /presentationStyle="fullScreen"/);
});

test('the replacement board sends only the existing authoritative roll and token-move intents', () => {
  const rooms = source('RoomsScreen.tsx');
  const game = source('LudoGameScreen.tsx');
  const scene = source('LudoScene3D.tsx');

  assert.match(rooms, /action: \{ type: 'roll' \}/);
  assert.match(rooms, /action: \{ type: 'move_token', tokenIndex \}/);
  assert.match(game, /game\.legalTokenIndices\.map/);
  assert.match(scene, /game\.legalTokenIndices\.includes\(tokenIndex\)/);
  assert.doesNotMatch(scene, /Math\.random\(/);
});

test('the mobile board is 3D and derives board geometry from game-core', () => {
  const scene = source('LudoScene3D.tsx');

  assert.match(scene, /from 'expo-gl'/);
  assert.match(scene, /from 'three'/);
  assert.match(scene, /LUDO_TRACK_COORDINATES/);
  assert.match(scene, /LUDO_HOME_LANES/);
  assert.match(scene, /LUDO_YARD_POSITIONS/);
  assert.match(scene, /getLudoBoardPosition/);
});

test('native graphics dependencies are declared by the mobile workspace', () => {
  const mobilePackage = JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf8'));

  assert.ok(mobilePackage.dependencies['expo-gl']);
  assert.ok(mobilePackage.dependencies.three);
});

test('the 3D polish pass keeps presentation client-only and preserves accessible movement', () => {
  const scene = source('LudoScene3D.tsx');
  const screen = source('LudoGameScreen.tsx');
  const hud = source('LudoHud.tsx');
  const fallback = source('LudoBoard.tsx');
  const rooms = source('RoomsScreen.tsx');
  const appConfig = JSON.parse(readFileSync(resolve(here, '../app.json'), 'utf8'));

  assert.match(scene, /getFitDistance/);
  assert.match(scene, /maxX - minX <= 1\.88/);
  assert.match(scene, /getLudoBoardPosition\(record\.player\.color, step, record\.tokenIndex\)/);
  assert.match(scene, /tokenMeshes\.splice/);
  assert.match(scene, /tokenRaycastMeshes\.splice/);
  assert.match(scene, /lastRollSequence/);
  assert.match(scene, /raycaster\.layers\.set\(1\)/);
  assert.match(scene, /scheduleRender = \(\) =>/);
  assert.match(scene, /renderer\.info\.render\.calls/);
  assert.match(scene, /beforeEstimated: 343/);
  assert.match(scene, /afterActual: renderer\.info\.render\.calls/);
  assert.match(scene, /tokenByKey\.size > 0/);
  assert.match(scene, /distanceDelta > 3/);
  assert.match(scene, /nearestDistance = Math\.min\(viewportSize\.width, viewportSize\.height\) \* 0\.11/);
  assert.match(scene, /THREE\.ACESFilmicToneMapping/);
  assert.match(scene, /THREE\.LinearSRGBColorSpace/);
  assert.match(scene, /THREE\.ColorManagement\.enabled = false/);
  assert.doesNotMatch(scene, /requestAnimationFrame\(animate\)/);
  assert.match(screen, /turnSecondsRemaining/);
  assert.match(hud, /!player\.connected/);
  assert.match(screen, /setSceneErrorDismissed\(true\)/);
  assert.match(screen, /minHeight: 48/);
  assert.match(fallback, /PLAYER_SYMBOLS/);
  assert.match(fallback, /LUDO_YARD_POSITIONS/);
  assert.match(fallback, /hitSize = Math\.max\(48, diameter\)/);
  assert.match(fallback, /tokenHitTarget/);
  assert.match(rooms, /joined\.onMessage\('turn_timer'/);
  assert.match(rooms, /event\.type === 'dice_rolled'/);
  assert.equal(appConfig.expo.android.versionCode, 15);
});

test('Phase 8 wires in-match chat, unread state, reactions, player actions and privacy controls', () => {
  const rooms = source('RoomsScreen.tsx');
  const screen = source('LudoGameScreen.tsx');
  const hud = source('LudoHud.tsx');
  const client = readFileSync(resolve(here, '../src/lib/cloudflare-room-client.ts'), 'utf8');

  assert.match(rooms, /joined\.onMessage\('chat_history'/);
  assert.match(rooms, /joined\.onMessage\('chat_message'/);
  assert.match(rooms, /setUnreadChatCount\(\(count\) => count \+ 1\)/);
  assert.match(rooms, /joined\.onMessage\('reaction'/);
  assert.match(rooms, /joined\.onMessage\('interaction'/);
  assert.match(rooms, /mutedUserIds, setMutedUserIds/);
  assert.match(screen, /latestInteraction\.interaction/);
  assert.match(rooms, /retryAfterMs/);
  assert.match(rooms, /Try again in/);
  assert.match(rooms, /setSocialError\(detail\)/);
  assert.match(screen, /socialErrorToast/);
  assert.match(screen, /chatError/);
  assert.match(screen, /useReducedMotion/);
  assert.match(screen, /Animated\.timing/);
  assert.match(rooms, /setTimeout\(\(\) => setReactionQueue\(\(current\) => current\.slice\(1\)\), 2_200\)/);
  assert.match(rooms, /reactionSequenceRef/);
  assert.match(screen, /Room chat/);
  assert.match(screen, /Keyboard\.addListener/);
  assert.match(screen, /chatKeyboardHeight/);
  assert.match(rooms, /reactionQueue/);
  assert.match(rooms, /current\.slice\(1\)/);
  assert.match(screen, /Array\.from\(value\.replaceAll/);
  assert.match(screen, /slice\(0, 200\)/);
  assert.match(screen, /fontSize: 14/);
  assert.match(screen, /unreadBadge/);
  assert.match(hud, /onLongPress=\{\(\) => onPlayerLongPress\(player\.id\)\}/);
  assert.match(screen, /\['wave', 'nudge', 'cheer', 'taunt'\]/);
  assert.match(rooms, /type: 'set_mute'/);
  assert.match(screen, /onBlockUser/);
  assert.match(screen, /allReactions = \[/);
  assert.match(hud, /onPlayerLongPress: \(playerId: string\) => void/);
  assert.match(hud, /avatarRing:\s*\{\s*width: 48/);
  assert.match(hud, /dockPosition: \{ position: 'absolute', width: '45%'/);
  assert.match(hud, /width: 48,\s*minWidth: 48,\s*height: 48/);
  assert.match(hud, /socialEnabled: boolean/);
  assert.match(screen, /socialEnabled=\{game\.phase !== 'finished'\}/);
  assert.match(screen, /visible=\{chatVisible && game\.phase !== 'finished'\}/);
  assert.match(rooms, /hapticsEnabledRef\.current/);
  assert.match(client, /setBlockedUser\(targetUserId: string, blocked: boolean\)/);
});

test('game settings sheet keeps its header and leave action visible while settings content scrolls', () => {
  const screen = source('LudoGameScreen.tsx');
  const sheetStart = screen.indexOf('{settingsVisible ? (');
  const sheetEnd = screen.indexOf('        ) : null}', sheetStart);
  assert.notEqual(sheetStart, -1);
  assert.notEqual(sheetEnd, -1);

  const sheet = screen.slice(sheetStart, sheetEnd);
  const headerIndex = sheet.indexOf('<View style={styles.settingsHeader}>');
  const scrollStart = sheet.indexOf('<ScrollView');
  const scrollEnd = sheet.indexOf('</ScrollView>');
  const leaveIndex = sheet.indexOf('<Pressable onPress={confirmExit} style={styles.leaveButton}>');

  assert.ok(headerIndex >= 0 && headerIndex < scrollStart, 'header stays above the scrollable content');
  assert.ok(scrollStart > headerIndex && scrollEnd > scrollStart, 'settings sections are vertically scrollable');
  assert.ok(leaveIndex > scrollEnd, 'Leave match stays outside the scrollable content');
  assert.match(sheet, /accessibilityLabel="Close game settings"/);
  assert.match(sheet, /showsVerticalScrollIndicator={false}/);
  assert.match(screen, /settingsPanel:\s*\{[\s\S]*?height: '96%'[\s\S]*?maxHeight: '100%'/);
  assert.match(screen, /settingsScroll: \{ flex: 1, minHeight: 0 \}/);
});

test('APK bugfixes preserve numbered legal pawns, instant tap, chat toast, and voice overlay', () => {
  const scene = source('LudoScene3D.tsx');
  const fallback = source('LudoBoard.tsx');
  const screen = source('LudoGameScreen.tsx');
  const rooms = source('RoomsScreen.tsx');

  assert.match(scene, /createTokenNumberBadgeDataTexture/);
  assert.match(scene, /numberBadge\.visible = Boolean\(token\.userData\.legal\)/);
  assert.match(scene, /center\.y \+= 0\.52/);
  assert.match(fallback, /pointerEvents=\{legal \? 'box-none' : 'none'\}/);
  assert.match(fallback, /tokenNumberBadge/);
  assert.match(screen, /latestChatToast/);
  assert.match(screen, /styles\.chatToast/);
  assert.match(screen, /onChangeText=\{setChatDraft\}/);
  assert.match(screen, /maxLength=\{200\}/);
  assert.match(screen, /speakingUserIds=\{voice\.state\.speakingUserIds\}/);
  assert.match(screen, /\{voiceVisible && game\.phase !== 'finished' \? \(\s*<View style=\{styles\.overlayBackdrop\}>/);
  assert.match(rooms, /Tap your token again in a moment/);
});
