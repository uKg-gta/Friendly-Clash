const MOVE_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "Enter", " "]);

export function bindBoardKeyboardControls({ boardCanvas, state, currentPlayerIndex, executeMove, announce }) {
  boardCanvas.tabIndex = 0;
  boardCanvas.setAttribute("role", "group");
  boardCanvas.setAttribute("aria-label", "Ludo board. Use arrow keys to choose a highlighted token and Enter to move.");
  boardCanvas.setAttribute("aria-keyshortcuts", "ArrowLeft ArrowRight ArrowUp ArrowDown Enter Space");

  let selectedOffset = 0;

  function announceSelection(legalTokens) {
    const tokenIndex = legalTokens[selectedOffset];
    announce(`Token ${tokenIndex + 1} of 4 selected. Press Enter or Space to move.`);
  }

  function handleKeyDown(event) {
    if (state.phase !== "awaiting_move" || !state.legalTokenIndices.length || !MOVE_KEYS.has(event.key)) {
      return;
    }

    event.preventDefault();
    const legalTokens = state.legalTokenIndices;
    selectedOffset = Math.min(selectedOffset, legalTokens.length - 1);

    if (event.key === "Enter" || event.key === " ") {
      executeMove(currentPlayerIndex(), legalTokens[selectedOffset]);
      return;
    }

    if (event.key === "Home") {
      selectedOffset = 0;
    } else if (event.key === "End") {
      selectedOffset = legalTokens.length - 1;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      selectedOffset = (selectedOffset - 1 + legalTokens.length) % legalTokens.length;
    } else {
      selectedOffset = (selectedOffset + 1) % legalTokens.length;
    }

    announceSelection(legalTokens);
  }

  function handleFocus() {
    if (state.phase === "awaiting_move" && state.legalTokenIndices.length) {
      selectedOffset = 0;
      announceSelection(state.legalTokenIndices);
    }
  }

  boardCanvas.addEventListener("keydown", handleKeyDown);
  boardCanvas.addEventListener("focus", handleFocus);

  return () => {
    boardCanvas.removeEventListener("keydown", handleKeyDown);
    boardCanvas.removeEventListener("focus", handleFocus);
  };
}
