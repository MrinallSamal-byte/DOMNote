// Exact source lines. The expected lines are read off the fixture files by hand.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { type Fake, NEXT, REACT18, VITE } from './harness';

async function noteOn(fake: Fake, page: Page, click: () => Promise<void>, number: number) {
  await click();
  await fake.write(`Note ${number}`);
  await expect
    .poll(async () => (await fake.note(number)).page.framework, { timeout: 10_000 })
    .toBeTruthy();
  return (await fake.note(number)).places[0]?.source;
}

const lines = (locs: { file: string; line: number }[] = []) =>
  locs.map((l) => `${l.file}:${l.line}`);

test('Vite: heading, card title and Buy button', async ({ fake, page }) => {
  await fake.open(`${VITE}/`);
  const heading = await noteOn(
    fake,
    page,
    () => page.getByRole('heading', { name: 'Choose a plan' }).click(),
    1,
  );
  expect(heading?.level).toBe('exact');
  expect(lines(heading?.rendered ? [heading.rendered] : [])).toEqual(['src/App.tsx:9']);

  const title = await noteOn(
    fake,
    page,
    () => page.getByRole('heading', { name: 'Pro' }).click(),
    2,
  );
  expect(lines(title?.rendered ? [title.rendered] : [])).toEqual(['src/components/Card.tsx:4']);
  expect(lines(title?.usedAt)[0]).toBe('src/App.tsx:12');

  const buy = await noteOn(
    fake,
    page,
    () => page.getByRole('button', { name: 'Buy Pro' }).click(),
    3,
  );
  expect(lines(buy?.rendered ? [buy.rendered] : [])).toEqual(['src/components/BuyButton.tsx:6']);
  expect(lines(buy?.usedAt)[0]).toBe('src/App.tsx:13');
  // The chain of owners: <BuyButton> is written in App, so Card only wraps it.
  expect(buy?.components).toEqual(['App', 'BuyButton']);
});

test('Next.js: heading, card title, Buy button and next/link', async ({ fake, page }) => {
  await fake.open(`${NEXT}/`);
  const heading = await noteOn(
    fake,
    page,
    () => page.getByRole('heading', { name: 'Choose a plan' }).click(),
    1,
  );
  expect(heading?.level).toBe('exact');
  expect(lines(heading?.rendered ? [heading.rendered] : [])).toEqual(['src/app/page.tsx:10']);

  const title = await noteOn(
    fake,
    page,
    () => page.getByRole('heading', { name: 'Pro' }).click(),
    2,
  );
  expect(lines(title?.rendered ? [title.rendered] : [])).toEqual(['src/components/Card.tsx:4']);
  expect(lines(title?.usedAt)[0]).toBe('src/app/page.tsx:13');

  const buy = await noteOn(
    fake,
    page,
    () => page.getByRole('button', { name: 'Buy Pro' }).click(),
    3,
  );
  expect(lines(buy?.rendered ? [buy.rendered] : [])).toEqual(['src/components/BuyButton.tsx:7']);
  expect(lines(buy?.usedAt)[0]).toBe('src/app/page.tsx:14');

  const link = await noteOn(
    fake,
    page,
    () => page.getByRole('link', { name: 'About us' }).click(),
    4,
  );
  expect(link?.rendered).toBeUndefined();
  expect(lines(link?.usedAt)[0]).toBe('src/app/page.tsx:18');
  expect(page.url()).toBe(`${NEXT}/`);

  // Nothing about the disk of whoever runs this ends up in a note.
  expect(JSON.stringify(await fake.notes())).not.toContain(process.cwd());
});

test('React 18: the line React recorded', async ({ fake, page }) => {
  await fake.open(`${REACT18}/`);
  const button = await noteOn(
    fake,
    page,
    () => page.getByRole('button', { name: 'Say hello' }).click(),
    1,
  );
  expect(lines(button?.rendered ? [button.rendered] : [])).toEqual(['src/main.jsx:7']);
  expect(button?.components).toEqual(['Greeting']);
});

test('a failing Next.js endpoint falls back to clues', async ({ fake, page }) => {
  await page.route('**/__nextjs_original-stack-frames', (route) =>
    route.fulfill({ status: 500, body: 'no' }),
  );
  await fake.open(`${NEXT}/`);
  const heading = await noteOn(
    fake,
    page,
    () => page.getByRole('heading', { name: 'Choose a plan' }).click(),
    1,
  );
  expect(heading?.level).not.toBe('exact');
  expect(heading?.rendered).toBeUndefined();
  expect(heading?.clues.map((c) => c.kind)).toContain('visible text');
});

test('the lookup never delays saving', async ({ fake, page }) => {
  await page.route('**/__nextjs_original-stack-frames', async (route) => {
    await new Promise((done) => setTimeout(done, 6000));
    await route.continue().catch(() => undefined);
  });
  await fake.open(`${NEXT}/`);
  await page.getByRole('heading', { name: 'Choose a plan' }).click();
  const started = Date.now();
  await fake.write('Saved straight away.');
  await fake.note(1);
  expect(Date.now() - started).toBeLessThan(2500);
  // And it gives up by itself after three seconds.
  await expect
    .poll(async () => (await fake.note(1)).page.framework, { timeout: 8000 })
    .toBe('next');
  expect((await fake.note(1)).places[0]?.source.level).not.toBe('exact');
});

test('an address that is not for development causes no extra request', async ({ fake, page }) => {
  // The Vite fixture, served as if it were a live site.
  await page.route('http://live.example/**', async (route) => {
    const url = route.request().url().replace('http://live.example', 'http://127.0.0.1:5173');
    await route.fulfill({ response: await route.fetch({ url }) });
  });
  await fake.open('http://live.example/');
  await expect(page.getByRole('button', { name: 'Buy Pro' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.getByRole('button', { name: 'Buy Pro' }).click();
  await fake.write('On the live site.');
  await fake.picture(1);
  await page.waitForTimeout(1000);
  expect(requests.filter((url) => !url.startsWith('data:'))).toEqual([]);
  const source = (await fake.note(1)).places[0]?.source;
  expect(source?.level).toBe('clues');
  expect(source?.components).toEqual([]);
});
