const FOCUSABLE_SELECTOR = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function createVictoryModalControls({ modal, initialFocus }) {
  let previouslyFocused = null;
  let requestedReturnFocus = null;

  function getFocusableElements() {
    return Array.from(modal.querySelectorAll(FOCUSABLE_SELECTOR));
  }

  function setReturnFocus(element) {
    if (element && typeof element.focus === "function") {
      requestedReturnFocus = element;
    }
  }

  function open() {
    if (modal.classList.contains("open")) return;
    previouslyFocused = requestedReturnFocus
      ?? modal.ownerDocument?.activeElement
      ?? document.activeElement;
    requestedReturnFocus = null;
    modal.classList.add("open");
    const target = initialFocus && !initialFocus.disabled
      ? initialFocus
      : getFocusableElements()[0];
    (target || modal).focus();
  }

  function close() {
    if (!modal.classList.contains("open")) return;
    modal.classList.remove("open");
    if (previouslyFocused && !previouslyFocused.disabled && typeof previouslyFocused.focus === "function") {
      previouslyFocused.focus();
    }
    previouslyFocused = null;
    requestedReturnFocus = null;
  }

  function handleKeyDown(event) {
    if (!modal.classList.contains("open")) return;

    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }

    if (event.key !== "Tab") return;
    const focusable = getFocusableElements();
    if (!focusable.length) {
      event.preventDefault();
      modal.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = modal.ownerDocument?.activeElement ?? document.activeElement;

    if (event.shiftKey && (active === first || !modal.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !modal.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  modal.tabIndex = -1;
  modal.addEventListener("keydown", handleKeyDown);

  return {
    open,
    close,
    setReturnFocus,
    destroy() {
      modal.removeEventListener("keydown", handleKeyDown);
      close();
    }
  };
}
