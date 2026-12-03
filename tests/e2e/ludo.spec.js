import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#gameStateBadge')).toHaveText('Ready');
});

test('renders the real board and dice canvases', async ({ page }) => {
  const board = page.locator('#boardCanvas');
  const dice = page.locator('#diceCanvas');

  await expect(board).toBeVisible();
  await expect(dice).toBeVisible();
  await expect.poll(async () => (await board.boundingBox())?.width ?? 0).toBeGreaterThan(100);
  await expect.poll(async () => (await board.boundingBox())?.height ?? 0).toBeGreaterThan(100);
  await expect(page.getByRole('button', { name: 'Tap to roll ivory dice' })).toBeEnabled();
});

test('switches between Classic and Duo modes', async ({ page }) => {
  await page.getByRole('button', { name: 'Duo (2P Preview)' }).click();
  await expect(page.locator('#provisionalBanner')).toBeVisible();
  await expect(page.locator('#playerCard-0')).toBeVisible();
  await expect(page.locator('#playerCard-3')).toContainText('Inactive in Duo');

  await page.getByRole('button', { name: 'Classic (4P)' }).click();
  await expect(page.locator('#provisionalBanner')).toBeHidden();
  await expect(page.locator('#playerCard-3')).not.toContainText('Inactive in Duo');
  await expect(page.locator('#gameStateBadge')).toHaveText('Ready');
});

test('roll disables the dice while animating and reset restores a fresh turn', async ({ page }) => {
  const diceButton = page.getByRole('button', { name: 'Tap to roll ivory dice' });
  await diceButton.click();

  await expect(page.locator('#gameStateBadge')).toHaveText('Rolling (~1s)');
  await expect(diceButton).toBeDisabled();

  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.locator('#gameStateBadge')).toHaveText('Ready');
  await expect(diceButton).toBeEnabled();

  // Wait beyond the dice animation window to catch callbacks that survive reset.
  await page.waitForTimeout(1_200);
  await expect(page.locator('#gameStateBadge')).toHaveText('Ready');
  await expect(diceButton).toBeEnabled();
});

test('keeps the game usable at a narrow mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();

  await expect(page.locator('#boardCanvas')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tap to roll ivory dice' })).toBeVisible();

  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
});

test('keeps mobile game controls comfortably tappable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();

  const targetHeights = await page.locator(
    '.segmented button, .topbar-controls .icon-btn, .showcase-btn'
  ).evaluateAll((elements) => elements.map((element) => ({
    control: element.textContent.trim().replace(/\\s+/g, ' '),
    height: element.getBoundingClientRect().height
  })));

  expect(targetHeights.length).toBeGreaterThan(0);
  for (const target of targetHeights) {
    expect(target.height, `${target.control} should have a 44px minimum tap target`).toBeGreaterThanOrEqual(44);
  }
});

test('supports keyboard token selection and movement in the real browser', async ({ page }) => {
  await expect(page.locator('#gameStateBadge')).toHaveAttribute('role', 'status');
  await expect(page.locator('#gameStateBadge')).toHaveAttribute('aria-live', 'polite');
  await expect(page.locator('#gameStateBadge')).toHaveAttribute('aria-atomic', 'true');
  await expect(page.locator('#eventLog')).toHaveAttribute('role', 'log');
  await expect(page.locator('#eventLog')).toHaveAttribute('aria-label', 'Local game events');
  await expect(page.locator('#eventLog')).toHaveAttribute('aria-live', 'polite');
  await expect(page.locator('#eventLog')).toHaveAttribute('aria-relevant', 'additions');

  // Force a six so all four yard tokens become legal, making arrow selection deterministic.
  await page.addInitScript(() => {
    Math.random = () => 0.999999;
  });
  await page.reload();

  const board = page.locator('#boardCanvas');
  await page.getByRole('button', { name: 'Tap to roll ivory dice' }).click();
  await expect(page.locator('#gameStateBadge')).toHaveText('Rolled 6');

  await board.focus();
  await expect(page.locator('#boardKeyboardStatus')).toHaveText(
    'Token 1 of 4 selected. Press Enter or Space to move.'
  );

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#boardKeyboardStatus')).toHaveText(
    'Token 2 of 4 selected. Press Enter or Space to move.'
  );

  await page.keyboard.press('End');
  await expect(page.locator('#boardKeyboardStatus')).toHaveText(
    'Token 4 of 4 selected. Press Enter or Space to move.'
  );
  await page.keyboard.press('Home');
  await expect(page.locator('#boardKeyboardStatus')).toHaveText(
    'Token 1 of 4 selected. Press Enter or Space to move.'
  );
  await page.keyboard.press('ArrowRight');

  await page.keyboard.press('Enter');
  await expect(page.locator('#eventLog')).toContainText('token #2 entered board');
  await expect(page.locator('#gameStateBadge')).toHaveText('Ready');
});

test('traps focus in the victory dialog and restores focus when dismissed', async ({ page }) => {
  const victoryDemo = page.locator('[data-demo="victory"]');
  const modal = page.locator('#victoryModal');
  const rematch = page.locator('#rematchBtn');
  const close = page.locator('#closeModalBtn');

  await victoryDemo.click();
  await expect(modal).toBeVisible();
  await expect(rematch).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(rematch).toBeFocused();

  await page.keyboard.press('Shift+Tab');
  await expect(close).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(victoryDemo).toBeFocused();
});


test('respects reduced-motion preferences for interface transitions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');

  const transitionDurations = await page.evaluate(() => {
    const selectors = ['.dice-button', '.player-card', '.toast-status', '.showcase-btn'];
    return Object.fromEntries(selectors.map(selector => [
      selector,
      getComputedStyle(document.querySelector(selector)).transitionDuration
    ]));
  });

  for (const [selector, duration] of Object.entries(transitionDurations)) {
    expect(
      duration.split(',').every(value => parseFloat(value) <= 0.00001),
      `${selector} should not animate when reduced motion is requested (got ${duration})`
    ).toBe(true);
  }
});
test('completes dice and token moves without canvas animation when reduced motion is requested', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    Math.random = () => 0.999999;
  });
  await page.goto('/');

  await page.getByRole('button', { name: 'Tap to roll ivory dice' }).click();
  await expect(page.locator('#gameStateBadge')).toHaveText('Rolled 6');

  await page.locator('#boardCanvas').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#eventLog')).toContainText('token #1 entered board');
  await expect(page.locator('#gameStateBadge')).toHaveText('Ready');
});
