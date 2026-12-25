import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { CONVERSATION_PACKS, CONVERSATION_QUESTION_BANK } from '@friendly-clash/game-core';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Conversation Cards bundles 6 packs with 300 unique offline questions', () => {
  assert.equal(CONVERSATION_PACKS.length, 6);
  assert.equal(CONVERSATION_QUESTION_BANK.length, 300);
  const uniqueIds = new Set(CONVERSATION_QUESTION_BANK.map((q) => q.id));
  const uniquePrompts = new Set(CONVERSATION_QUESTION_BANK.map((q) => q.prompt.trim().toLowerCase()));
  assert.equal(uniqueIds.size, 300);
  assert.equal(uniquePrompts.size, 300);
});

test('ConversationCardsScreen renders answers tray, blind reveal, pacing, and 4-button HUD', () => {
  const screen = read('../src/features/conversation-cards/ConversationCardsScreen.tsx');
  const card = read('../src/features/conversation-cards/ConversationCard.tsx');
  const selector = read('../src/features/conversation-cards/QuestionPackSelector.tsx');
  const favorites = read('../src/features/conversation-cards/favorites.ts');

  assert.match(card, /PanResponder\.create/);
  assert.match(card, /gesture\.dx < -72/);
  assert.match(card, /onToggleFavorite/);
  assert.match(selector, /CONVERSATION_PACKS/);
  assert.match(selector, /CONVERSATION_INTENSITY_FILTERS/);
  assert.match(favorites, /expo-secure-store/);
  assert.match(favorites, /fc_conversation_favorites_v1/);

  assert.match(screen, /ConversationCard/);
  assert.match(screen, /QuestionPackSelector/);
  assert.match(screen, /useVoiceChat/);
  assert.match(screen, /<Text style=\{styles\.hudLabel\}>Chat<\/Text>/);
  assert.match(screen, /<Text style=\{styles\.hudLabel\}>React<\/Text>/);
  assert.match(screen, /styles\.hudLabel\}>.*Voice/);
  assert.match(screen, /<Text style=\{styles\.hudLabel\}>More<\/Text>/);
  assert.match(screen, /Reactions & Stickers/);
  assert.match(screen, /STICKER_PACK/);
  assert.match(screen, /Session Complete/);
  assert.match(screen, /End Session/);

  // Phase 15B: Dedicated Card Answers Tray, Blind Reveal, and distinct Next/Skip controls
  assert.match(screen, /Card Answers/);
  assert.match(screen, /Blind Reveal/);
  assert.match(screen, /onSubmitAnswer/);
  assert.match(screen, /onMarkSpoken/);
  assert.match(screen, /onSetBlindReveal/);
  assert.match(screen, /Done Speaking \(Voice\)/);
  assert.match(screen, /Host: Force Next Card/);
});

test('Phase 14/15B wires Conversation Cards across mobile screens and bumps versionCode', () => {
  const flags = read('../src/features/featureAvailability.ts');
  const client = read('../src/lib/cloudflare-room-client.ts');
  const dbTypes = read('../src/lib/database.types.ts');
  const rooms = read('../src/features/rooms/RoomsScreen.tsx');
  const home = read('../src/features/home/HomeScreen.tsx');
  const friends = read('../src/features/friends/FriendsScreen.tsx');
  const appJson = JSON.parse(read('../app.json'));

  assert.match(flags, /\bconversationCards: true\b/);
  assert.match(
    client,
    /gameType !== 'ludo' && gameType !== 'uno' && gameType !== 'carrom' && gameType !== 'conversation_cards'/,
  );
  assert.match(dbTypes, /'group_discussion'\s*\|\s*'round_robin'/);

  assert.match(rooms, /parseConversationCardsGameView/);
  assert.match(rooms, /ConversationCardsScreen/);
  assert.match(rooms, /QuestionPackSelector/);
  assert.match(rooms, /featureAvailability\.conversationCards/);
  assert.match(rooms, /Conversation Cards Settings/);
  assert.match(rooms, /Start Conversation/);
  assert.match(rooms, /type: 'submit_answer'/);
  assert.match(rooms, /type: 'mark_spoken'/);
  assert.match(rooms, /type: 'set_blind_reveal'/);
  assert.match(rooms, /type: 'next_card'/);
  assert.match(rooms, /type: 'skip_card'/);
  assert.match(rooms, /type: 'change_pack'/);
  assert.match(rooms, /type: 'end_session'/);
  assert.match(rooms, /Conversation Cards \(2–10 players\)/);

  assert.match(home, /invitations\[0\]!\.game === 'conversation_cards'/);
  assert.match(friends, /invite\.game === 'conversation_cards'/);
  assert.ok(appJson.expo.android.versionCode >= 22);
});
