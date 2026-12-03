export function createAnimationLoop({ state, drawBoard, drawDice }) {
  let lastFaceSwap = 0;
  const motionPreference = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  function finishTokenAnimation(animation) {
    if (animation.type === 'arc' || animation.type === 'hop') {
      const token = state.tokens[animation.pIdx][animation.tokenIdx];
      token.renderX = animation.toPos.x;
      token.renderY = animation.toPos.y;
      token.renderZ = 0;
    } else if (animation.type === 'captureReturn') {
      animation.items.forEach(item => {
        const token = state.tokens[item.pIdx][item.tokenIdx];
        token.steps = -1;
        token.renderX = item.toPos.x;
        token.renderY = item.toPos.y;
        token.renderZ = 0;
        token.scale = 1;
      });
    }
  }

  function tick(now) {
    const reduceMotion = motionPreference?.matches === true;

    // Reduced motion skips the tumble but preserves the final dice value and callback.
    if (state.diceAnim.active) {
      if (reduceMotion) {
        state.diceAnim.active = false;
        state.diceAnim.displayFace = state.diceAnim.targetValue;
        drawDice(state.diceAnim.targetValue, 0, 0);
        const callback = state.diceAnim.onComplete;
        if (callback) callback();
      } else {
        const elapsed = now - state.diceAnim.startTime;
        const t = Math.min(1, elapsed / state.diceAnim.duration);
        const easeOut = 1 - Math.pow(1 - t, 3);
        const swapInterval = 55 + easeOut * 165;
        if (t < 0.88 && now - lastFaceSwap > swapInterval) {
          state.diceAnim.displayFace = (state.diceAnim.displayFace % 6) + 1;
          lastFaceSwap = now;
        } else if (t >= 0.88) {
          state.diceAnim.displayFace = state.diceAnim.targetValue;
        }

        const spin = (1 - easeOut) * Math.PI * 4.2;
        const bounce = Math.abs(Math.sin(t * Math.PI * 3.5)) * (1 - t) * 16;
        drawDice(state.diceAnim.displayFace, spin, bounce);

        if (t >= 1) {
          state.diceAnim.active = false;
          drawDice(state.diceAnim.targetValue, 0, 0);
          const callback = state.diceAnim.onComplete;
          if (callback) callback();
        }
      }
    }

    if (reduceMotion) {
      // Complete chained hops in this frame so the final game state is unchanged.
      while (state.tokenAnim) {
        const animation = state.tokenAnim;
        state.tokenAnim = null;
        finishTokenAnimation(animation);
        if (animation.done) animation.done();
      }
      // Decorative particles are motion too; don't keep them running in reduced mode.
      state.effects.length = 0;
    } else if (state.tokenAnim) {
      const animation = state.tokenAnim;
      const t = Math.min(1, (now - animation.startTime) / animation.duration);

      if (animation.type === 'arc' || animation.type === 'hop') {
        const token = state.tokens[animation.pIdx][animation.tokenIdx];
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        token.renderX = animation.fromPos.x + (animation.toPos.x - animation.fromPos.x) * ease;
        token.renderY = animation.fromPos.y + (animation.toPos.y - animation.fromPos.y) * ease;
        token.renderZ = Math.sin(t * Math.PI) * animation.peakZ;

        if (t >= 1) {
          token.renderX = animation.toPos.x;
          token.renderY = animation.toPos.y;
          token.renderZ = 0;
          const callback = animation.done;
          state.tokenAnim = null;
          callback();
        }
      } else if (animation.type === 'captureReturn') {
        const ease = 1 - Math.pow(1 - t, 3);
        animation.items.forEach(item => {
          const token = state.tokens[item.pIdx][item.tokenIdx];
          token.renderX = item.fromPos.x + (item.toPos.x - item.fromPos.x) * ease;
          token.renderY = item.fromPos.y + (item.toPos.y - item.fromPos.y) * ease;
          token.renderZ = Math.sin(t * Math.PI) * 1.3;
        });
        if (t >= 1) {
          const callback = animation.done;
          state.tokenAnim = null;
          callback();
        }
      }
    }

    drawBoard(now);
    requestAnimationFrame(tick);
  }

  return { start: () => requestAnimationFrame(tick) };
}
