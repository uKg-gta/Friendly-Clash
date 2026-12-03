import { PLAYERS, getLogicalCoords } from '../config/board.js';
import { resolveRoll, planMove, resolveMoveTurn, getNextTurnCursor } from '../engine/rules.js';

export function createGameController(deps) {
  let pendingTurnTimer = null;
  let victoryModalTimer = null;
  let generation = 0;
  const demoTimers = new Set();

  const random = deps.random ?? Math.random;

  function clearDemoTimers() {
    demoTimers.forEach(timer => clearTimeout(timer));
    demoTimers.clear();
  }

  function scheduleDemoAction(callback, delay, expectedGeneration = generation) {
    const timer = setTimeout(() => {
      demoTimers.delete(timer);
      if (expectedGeneration === generation) callback();
    }, delay);
    demoTimers.add(timer);
    return timer;
  }

  function clearPendingTurnTimer() {
    if (pendingTurnTimer !== null) {
      clearTimeout(pendingTurnTimer);
      pendingTurnTimer = null;
    }
  }

  function clearVictoryModalTimer() {
    if (victoryModalTimer !== null) {
      clearTimeout(victoryModalTimer);
      victoryModalTimer = null;
    }
  }

  function scheduleTurnAdvance(delay, onComplete) {
    clearPendingTurnTimer();
    const scheduledGeneration = generation;
    pendingTurnTimer = setTimeout(() => {
      pendingTurnTimer = null;
      if (scheduledGeneration !== generation) return;
      advanceTurn();
      if (onComplete) onComplete();
    }, delay);
  }
  const {
    state, currentPlayerIndex, initTokens, sound, clearEventLog, logGameEvent,
    updateUI, drawDice, setControlsEnabled, showToast, triggerAvatarReaction,
    animateSingleArc, animateWaypoints, animateCapturedTokensHome,
    spawnHomeSparkle, spawnCaptureImpact, spawnVictoryConfetti,
    openVictoryModal = () => {}, closeVictoryModal = () => {}
  } = deps;

function resetGame(mode = state.mode) {
        generation += 1;
        clearDemoTimers();
        clearPendingTurnTimer();
        clearVictoryModalTimer();
        closeVictoryModal();
        state.mode = mode;
        state.activePlayerIndices = mode === 'duo' ? [0, 2] : [0, 1, 2, 3];
        state.turnCursor = 0;
        state.phase = 'awaiting_roll';
        state.diceValue = 6;
        state.consecutiveSixes = 0;
        state.legalTokenIndices = [];
        state.keyboardSelectedTokenIndex = null;
        state.stats = { rolls: 0, captures: 0, sixes: 0 };
        state.effects = [];
        state.tokenAnim = null;
        state.diceAnim.active = false;
        state.diceAnim.displayFace = 6;
        state.diceAnim.onComplete = null;
        initTokens();

        document.getElementById('provisionalBanner').classList.toggle('visible', mode === 'duo');
        document.getElementById('modeClassicBtn').classList.toggle('active', mode === 'classic');
        document.getElementById('modeDuoBtn').classList.toggle('active', mode === 'duo');

        clearEventLog();
        logGameEvent('ROOM', `Fresh ${mode === 'duo' ? 'Duo (2P Preview)' : 'Classic (4P)'} room initialized.`);
        updateUI();
        drawDice(state.diceAnim.displayFace, 0, 0);
      }

      // Local dice roll (supports forcedValue for interactive demos)
      function requestRoll(forcedValue = null, onLandCallback = null) {
        if (state.phase !== 'awaiting_roll') return;
        const pIdx = currentPlayerIndex();
        const result = forcedValue !== null ? forcedValue : (Math.floor(random() * 6) + 1);
        const rollGeneration = generation;

        state.phase = 'rolling';
        state.stats.rolls += 1;
        if (result === 6) state.stats.sixes += 1;

        document.getElementById('gameStateBadge').textContent = 'Rolling...';
        setControlsEnabled(false);

        state.diceAnim = {
          active: true,
          startTime: performance.now(),
          duration: 1000,
          targetValue: result,
          displayFace: state.diceAnim.displayFace,
          onComplete: () => {
            if (rollGeneration !== generation) return;
            state.diceValue = result;
            state.diceAnim.displayFace = result;
            handleRollResolved(pIdx, result, onLandCallback);
          }
        };

        sound.playDiceTumble();
        logGameEvent('ROLL', `${PLAYERS[pIdx].name} rolled ${result} locally.`);
        updateUI();
      }

      function handleRollResolved(pIdx, roll, onLandCallback) {
        const resolution = resolveRoll(state, pIdx, roll);
        state.consecutiveSixes = resolution.consecutiveSixes;
        state.legalTokenIndices = resolution.legalTokenIndices;
        state.keyboardSelectedTokenIndex = null;

        if (resolution.forfeited) {
          sound.playForfeit();
          showToast(PLAYERS[pIdx].name + ' rolled three 6s — turn forfeited!');
          triggerAvatarReaction(pIdx, '😮');
          logGameEvent('FORFEIT', PLAYERS[pIdx].name + ' hit 3 consecutive 6s. No move allowed; turn forfeited.', 'forfeit');
          updateUI();
          scheduleTurnAdvance(950, onLandCallback);
          return;
        }

        if (resolution.noLegalMove) {
          if (resolution.grantsExtraTurn) {
            showToast(PLAYERS[pIdx].name + ' rolled 6 (no legal move) — extra turn applies!');
            logGameEvent('EXTRA', 'No legal move on 6. Confirmed rule: ' + PLAYERS[pIdx].name + ' keeps extra turn.');
            state.phase = 'awaiting_roll';
            updateUI();
            if (onLandCallback) onLandCallback();
          } else {
            showToast(PLAYERS[pIdx].name + ' rolled ' + roll + ' — no legal moves.');
            logGameEvent('PASS', PLAYERS[pIdx].name + ' has no legal moves on ' + roll + '.');
            updateUI();
            scheduleTurnAdvance(650, onLandCallback);
          }
          return;
        }

        state.phase = 'awaiting_move';
        updateUI();
        if (onLandCallback) onLandCallback();
        else if (resolution.legalTokenIndices.length === 1) {
          showToast(PLAYERS[pIdx].name + ' rolled ' + roll + ' — tap highlighted token.');
        } else {
          showToast(PLAYERS[pIdx].name + ' rolled ' + roll + ' — choose a highlighted token.');
        }
      }

      function executeMove(pIdx, tokenIdx) {
        if (state.phase !== 'awaiting_move') return;
        if (!state.legalTokenIndices.includes(tokenIdx)) return;

        const moveGeneration = generation;
        const isCurrentMove = () => moveGeneration === generation;
        const roll = state.diceValue;
        const movePlan = planMove(state, pIdx, tokenIdx, roll);
        const token = state.tokens[pIdx][tokenIdx];

        // Commit logical progress and turn outcome before visual interpolation begins.
        token.steps = movePlan.toSteps;
        movePlan.capturedTokens.forEach(({ pIdx: capturedPlayerIndex, tokenIdx: capturedTokenIndex }) => {
          state.tokens[capturedPlayerIndex][capturedTokenIndex].steps = -1;
        });
        state.stats.captures += movePlan.capturedTokens.length;
        const turnResolution = resolveMoveTurn(roll, movePlan.didCapture);
        if (!turnResolution.extraTurn && !movePlan.wouldWin) {
          state.consecutiveSixes = 0;
          state.turnCursor = getNextTurnCursor(state.activePlayerIndices, state.turnCursor);
        } else if (turnResolution.extraTurn) {
          showToast(PLAYERS[pIdx].name + ' gets an extra turn (' + turnResolution.reason + ')!');
        }

        state.phase = movePlan.wouldWin ? 'victory' : 'animating';
        state.legalTokenIndices = [];
        state.keyboardSelectedTokenIndex = null;
        updateUI();
        if (movePlan.wouldWin) triggerVictory(pIdx);

        if (movePlan.enteredFromYard) {
          const startPos = getLogicalCoords(pIdx, tokenIdx, -1);
          const endPos = getLogicalCoords(pIdx, tokenIdx, 0);
          sound.playEntryPop();
          logGameEvent('ENTRY', PLAYERS[pIdx].name + ' token #' + (tokenIdx + 1) + ' entered board (pop & settle).');
          animateSingleArc(pIdx, tokenIdx, startPos, endPos, 360, 0.85, () => {
            if (!isCurrentMove()) return;
            syncTokenToLogical(pIdx, tokenIdx);
            finishMovePresentation();
          });
          return;
        }

        const waypoints = [];
        for (let steps = movePlan.fromSteps + 1; steps <= movePlan.toSteps; steps += 1) {
          waypoints.push({ steps, pos: getLogicalCoords(pIdx, tokenIdx, steps) });
        }

        animateWaypoints(pIdx, tokenIdx, waypoints, () => {
          if (!isCurrentMove()) return;
          syncTokenToLogical(pIdx, tokenIdx);

          if (movePlan.reachedHome) {
            sound.playHomeSparkle();
            const pos = getLogicalCoords(pIdx, tokenIdx, 56);
            spawnHomeSparkle(pos.x, pos.y);
            triggerAvatarReaction(pIdx, '✨');
            logGameEvent('HOME', PLAYERS[pIdx].name + ' token #' + (tokenIdx + 1) + ' reached home!', 'home');
            finishMovePresentation();
            return;
          }

          if (movePlan.didCapture) {
            sound.playCapture();
            const impactPos = getLogicalCoords(pIdx, tokenIdx, movePlan.toSteps);
            spawnCaptureImpact(impactPos.x, impactPos.y, PLAYERS[pIdx].color);
            triggerAvatarReaction(pIdx, '🔥');
            movePlan.capturedTokens.forEach(c => triggerAvatarReaction(c.pIdx, '😵'));
            const names = movePlan.capturedTokens.map(c => PLAYERS[c.pIdx].name + ' #' + (c.tokenIdx + 1)).join(', ');
            logGameEvent('CAPTURE', PLAYERS[pIdx].name + ' captured ' + names + ' → sent home (+1 extra turn).', 'capture');
            showToast(PLAYERS[pIdx].name + ' captured ' + names + '! Extra turn granted.');
            animateCapturedTokensHome(movePlan.capturedTokens, () => {
              if (!isCurrentMove()) return;
              finishMovePresentation();
            });
          } else {
            logGameEvent('MOVE', PLAYERS[pIdx].name + ' token #' + (tokenIdx + 1) + ' moved ' + roll + ' square' + (roll > 1 ? 's' : '') + '.');
            finishMovePresentation();
          }
        });
      }

      function finishMovePresentation() {
        if (state.phase === 'victory') return;
        state.phase = 'awaiting_roll';
        updateUI();
      }

      function finishMoveResolution(pIdx, roll, didCapture) {
        const resolution = resolveMoveTurn(roll, didCapture);
        if (!resolution.extraTurn) {
          state.consecutiveSixes = 0;
          state.turnCursor = getNextTurnCursor(state.activePlayerIndices, state.turnCursor);
        }
        state.phase = state.phase === 'victory' ? 'victory' : 'awaiting_roll';
        updateUI();
        return resolution;
      }

      function advanceTurn() {
        state.consecutiveSixes = 0;
        state.turnCursor = getNextTurnCursor(state.activePlayerIndices, state.turnCursor);
        state.phase = 'awaiting_roll';
        state.legalTokenIndices = [];
        updateUI();
      }

      function triggerVictory(pIdx) {
        clearVictoryModalTimer();
        state.phase = 'victory';
        sound.playVictory();
        spawnVictoryConfetti();
        PLAYERS.forEach((_, idx) => {
          triggerAvatarReaction(idx, idx === pIdx ? '🎉' : '👏');
        });
        logGameEvent('VICTORY', `${PLAYERS[pIdx].name} won the match!`, 'win');
        showToast(`${PLAYERS[pIdx].name} wins the match!`);
        updateUI();

        const victoryGeneration = generation;
        victoryModalTimer = setTimeout(() => {
          victoryModalTimer = null;
          if (victoryGeneration !== generation || state.phase !== 'victory') return;
          document.getElementById('victoryTitle').textContent = `${PLAYERS[pIdx].name} Wins the Match!`;
          document.getElementById('statRolls').textContent = String(state.stats.rolls);
          document.getElementById('statCaptures').textContent = String(state.stats.captures);
          document.getElementById('statSixes').textContent = String(state.stats.sixes);
          openVictoryModal();
        }, 1250);
      }

      function syncTokenToLogical(pIdx, tokenIdx) {
        const t = state.tokens[pIdx][tokenIdx];
        const pos = getLogicalCoords(pIdx, tokenIdx, t.steps);
        t.renderX = pos.x;
        t.renderY = pos.y;
        t.renderZ = 0;
        t.scale = 1;
      }

      function resetShowcaseState() {
        state.activePlayerIndices = state.mode === 'duo' ? [0, 2] : [0, 1, 2, 3];
        state.turnCursor = 0;
        state.phase = 'awaiting_roll';
        state.diceValue = 6;
        state.consecutiveSixes = 0;
        state.legalTokenIndices = [];
        state.keyboardSelectedTokenIndex = null;
        state.stats = { rolls: 0, captures: 0, sixes: 0 };
        state.effects = [];
        state.tokenAnim = null;
        state.diceAnim = {
          active: false,
          startTime: 0,
          duration: 1000,
          targetValue: 6,
          displayFace: 6,
          onComplete: null
        };
        initTokens();
        updateUI();
        drawDice(state.diceAnim.displayFace, 0, 0);
      }

      function runShowcase(kind) {
        const showcases = ['entry', 'move', 'capture', 'threeSixes', 'homeArrival', 'victory'];
        if (!showcases.includes(kind)) return;

        generation += 1;
        clearDemoTimers();
        clearPendingTurnTimer();
        clearVictoryModalTimer();
        closeVictoryModal();
        resetShowcaseState();
        clearEventLog();
        logGameEvent('SHOWCASE', `Starting isolated ${kind} showcase.`);

        if (kind === 'entry') {
          showToast('Showcase: Board Entry (rolling 6)');
          requestRoll(6, () => scheduleDemoAction(() => executeMove(0, 0), 260));
        } else if (kind === 'move') {
          state.tokens[0][0].steps = 2;
          syncTokenToLogical(0, 0);
          showToast('Showcase: Smooth Square-by-Square Bounce (rolling 5)');
          requestRoll(5, () => scheduleDemoAction(() => executeMove(0, 0), 260));
        } else if (kind === 'capture') {
          state.tokens[0][0].steps = 3;
          state.tokens[2][0].steps = 32;
          syncTokenToLogical(0, 0);
          syncTokenToLogical(2, 0);
          showToast('Showcase: Capture Impact (Red rolling 3 to land on Yellow)');
          requestRoll(3, () => scheduleDemoAction(() => executeMove(0, 0), 260));
        } else if (kind === 'threeSixes') {
          state.consecutiveSixes = 2;
          updateUI();
          showToast('Showcase: 3rd Consecutive 6 (turn forfeit, no move)');
          requestRoll(6);
        } else if (kind === 'homeArrival') {
          state.tokens[0][0].steps = 53;
          syncTokenToLogical(0, 0);
          showToast('Showcase: Exact-Roll Home Arrival (sparkle & glow)');
          requestRoll(3, () => scheduleDemoAction(() => executeMove(0, 0), 260));
        } else if (kind === 'victory') {
          state.tokens[0][0].steps = 56;
          state.tokens[0][1].steps = 56;
          state.tokens[0][2].steps = 56;
          state.tokens[0][3].steps = 54;
          for (let i = 0; i < 4; i += 1) syncTokenToLogical(0, i);
          showToast('Showcase: Final Token Home → Victory Celebration!');
          requestRoll(2, () => scheduleDemoAction(() => executeMove(0, 3), 260));
        }
      }

  return {
    resetGame, requestRoll, handleRollResolved,
    executeMove, finishMoveResolution, advanceTurn,
    triggerVictory, syncTokenToLogical, runShowcase
  };
}
