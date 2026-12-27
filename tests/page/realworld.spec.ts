// Ordinary things real sites do: routing without page loads, menus that shut on blur,
// shortcuts that swallow keys, newer colour forms, links.
import { expect, test } from './fixtures';
import { HTML } from './harness';

const APP = `${HTML}/app.html`;
const KEYS = { modifiers: ['Alt', 'Shift'] as ('Alt' | 'Shift')[] };

test('notes across the views of a single-page app, with one set of keys', async ({
  fake,
  page,
}) => {
  await fake.open(APP, false);
  await page.locator('#save').click(KEYS);
  await fake.write('Rounder.');
  // The page is in normal use: its own links work, and DOMNote follows the new view.
  await page.getByRole('link', { name: 'Reports' }).click();
  await expect(page.locator('h1')).toHaveText('Reports');
  await expect(page.getByRole('button', { name: /Note N1/ })).toBeHidden();
  await page.locator('#export').click(KEYS);
  await fake.write('Add a CSV choice.');
  const second = await fake.note(2);
  expect(second.page.routeKey).toBe('/app.html/reports');
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('button', { name: /Note N1/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Note N2/ })).toBeHidden();
});

test('a note left open while moving on keeps the view it was made on', async ({ fake, page }) => {
  await fake.open(APP, false);
  await page.locator('#save').click(KEYS);
  await fake.box.getByRole('textbox', { name: 'Your note' }).fill('Say "Save".');
  await page.getByRole('link', { name: 'Reports' }).click();
  await expect(fake.box).toContainText('Your note keeps what you picked');
  await fake.box.getByRole('button', { name: 'Save', exact: true }).click();
  const note = await fake.note(1);
  expect(note.page.routeKey).toBe('/app.html');
  expect(note.places[0]?.text).toBe('Save changes');
});

test('holding the keys and clicking a link picks it and goes nowhere', async ({ fake, page }) => {
  await fake.open(APP, false);
  await page.getByRole('link', { name: 'Reports' }).click(KEYS);
  await expect(fake.box).toBeVisible();
  expect(page.url()).toBe(APP);
  await expect(page.locator('h1')).toHaveText('Home');
});

test('a menu that shuts on blur stays open while its item is noted', async ({ fake, page }) => {
  await fake.open(APP, false);
  await page.locator('#open').click();
  await expect(page.locator('#item')).toBeVisible();
  await page.locator('#item').click(KEYS);
  await fake.write('Ask before signing out.');
  const note = await fake.picture(1);
  expect(note.imageError).toBeUndefined();
  expect(note.places[0]?.attrs.id).toBe('item');
});

test('colours written in newer ways are read as hex and recorded', async ({ fake, page }) => {
  await fake.open(APP, false);
  await page.locator('#save').click(KEYS);
  await fake.box.getByRole('button', { name: 'Try changes' }).click();
  const colour = fake.box.getByLabel('Text colour');
  await expect(colour).toHaveValue(/^#[0-9a-f]{6}$/);
  await expect(colour).not.toHaveValue('#000000');
  const was = await colour.inputValue();
  await colour.fill('#aa0000');
  await fake.box.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await fake.note(1)).tried).toEqual([{ property: 'color', from: was, to: '#aa0000' }]);
});

test('the note box can be dragged out of the way', async ({ fake, page }) => {
  await fake.open(APP, false);
  await page.locator('#save').click(KEYS);
  const grip = fake.box.locator('header strong');
  const before = await fake.box.boundingBox();
  const at = await grip.boundingBox();
  if (!before || !at) throw new Error('box');
  await page.mouse.move(at.x + 5, at.y + 5);
  await page.mouse.down();
  await page.mouse.move(at.x + 305, at.y + 105, { steps: 5 });
  await page.mouse.up();
  const after = await fake.box.boundingBox();
  expect((after?.x ?? 0) - before.x).toBeCloseTo(300, -1);
  // Letting go is no press on the name, but a press still is one.
  await expect(page.getByRole('menu')).toBeHidden();
  await fake.which.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await fake.write('Moved.');
});

test('on a phone-width window the trying box leaves the element in view', async ({
  fake,
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await fake.open(APP, false);
  await page.locator('#save').click(KEYS);
  await fake.box.getByRole('button', { name: 'Try changes' }).click();
  const box = await fake.box.boundingBox();
  const element = await page.locator('#save').boundingBox();
  if (!box || !element) throw new Error('box');
  expect(box.y).toBeGreaterThan(element.y + element.height);
  await expect(fake.box.getByRole('button', { name: 'Cancel' })).toBeAttached();
});

test('the toolbar is one row on a phone-width window', async ({ fake, page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await fake.open(APP, false);
  const bar = await page.getByRole('toolbar', { name: 'DOMNote' }).boundingBox();
  expect(bar?.height).toBeLessThan(60);
});
