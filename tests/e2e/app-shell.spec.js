import { test, expect } from '@playwright/test';

test('app shell loads and primary navigation renders each destination', async ({ page }) => {
  await page.goto('http://127.0.0.1:4174/');

  await expect(page).toHaveTitle('Friendly Clash');
  await expect(page.getByRole('heading', { name: 'Good games start here.' })).toBeVisible();

  const navigation = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(navigation).toBeVisible();

  for (const destination of [
    { label: 'Games', heading: 'Choose your game.', hash: '#games' },
    { label: 'Friends', heading: 'Friends make the game.', hash: '#friends' },
    { label: 'Profile', heading: 'Make yourself at home.', hash: '#profile' },
    { label: 'Home', heading: 'Good games start here.', hash: '#home' }
  ]) {
    await navigation.getByRole('button', { name: destination.label }).click();
    await expect(page).toHaveURL(new RegExp(destination.hash.replace('#', '\\#') + '$'));
    await expect(page.getByRole('heading', { name: destination.heading })).toBeVisible();
    await expect(navigation.getByRole('button', { name: destination.label })).toHaveAttribute('aria-current', 'page');
  }
});

test('home call to action and browser history navigate consistently', async ({ page }) => {
  await page.goto('http://127.0.0.1:4174/#home');

  await page.getByRole('link', { name: /Explore games/ }).click();
  await expect(page).toHaveURL(/#games$/);
  await expect(page.getByRole('heading', { name: 'Choose your game.' })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/#home$/);
  await expect(page.getByRole('heading', { name: 'Good games start here.' })).toBeVisible();
});

test('unknown routes safely fall back to the home page', async ({ page }) => {
  await page.goto('http://127.0.0.1:4174/#not-a-page');
  await expect(page.getByRole('heading', { name: 'Good games start here.' })).toBeVisible();
});
