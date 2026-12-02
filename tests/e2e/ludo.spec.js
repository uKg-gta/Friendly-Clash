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
