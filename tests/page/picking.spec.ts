import { expect, test } from './fixtures';
import { HOSTILE, HTML, NEXT } from './harness';

const pro = 'article:nth-of-type(2)';

test('a click makes an element note, and the page does not get the click', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator(`${pro} .buy`).click();
  await expect(fake.box).toContainText('BuyButton');
  await fake.box.getByRole('checkbox', { name: 'All 3 like this' }).check();
  await fake.box.getByRole('textbox').fill('Make this button bigger on phones.');
  await fake.box.getByRole('textbox').press('Control+Enter');

  const note = await fake.note(1);
  expect(note.target).toBe('element');
  expect(note.kind).toBe('change');
  expect(note.remark).toBe('Make this button bigger on phones.');
  expect(note.appliesTo).toBe('all-similar');
  expect(note.page).toMatchObject({
    routeKey: '/index.html',
    origin: HTML,
    title: 'Fixture Shop | Home',
  });
  expect(note.places).toHaveLength(1);
  expect(note.places[0]).toMatchObject({
    tag: 'button',
    text: 'Buy',
    role: 'button',
    name: 'Buy',
    index: 2,
    similar: 3,
  });
  await expect(page.locator(note.places[0]?.selector ?? 'missing')).toHaveCount(1);
  await expect(page.locator('#count')).toHaveText('0');
  expect(
    await page.evaluate(() => (window as unknown as { bought?: number }).bought),
  ).toBeUndefined();
});

test('shift-click picks several elements', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.getByRole('heading', { name: 'Basic' }).click();
  await page.getByRole('heading', { name: 'Team' }).click({ modifiers: ['Shift'] });
  await expect(fake.box).toContainText('2 parts');
  await fake.write('Make these the same size.');
  const note = await fake.note(1);
  expect(note.target).toBe('elements');
  expect(note.places.map((p) => p.text)).toEqual(['Basic', 'Team']);
});

test('T notes the selected words', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.keyboard.press('t');
  const paragraph = page.getByTestId('intro');
  const box = await paragraph.boundingBox();
  await page.mouse.dblclick((box?.x ?? 0) + 8, (box?.y ?? 0) + (box?.height ?? 0) / 2);
  await expect(fake.box).toContainText('Good');
  await fake.write('Say this more simply.');
  const note = await fake.note(1);
  expect(note.target).toBe('text');
  expect(note.places[0]?.quote?.text).toBe('Good');
  expect(note.places[0]?.quote?.after).toBe('tools, sent the same day.');
  expect(note.places[0]?.text).toBe('Good tools, sent the same day.');
});

test('A notes an area: its largest elements and their shared parent', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.keyboard.press('a');
  const cards = await page.locator('.cards').boundingBox();
  if (!cards) throw new Error('no cards');
  await page.mouse.move(cards.x - 2, cards.y - 2);
  await page.mouse.down();
  // Over the first two cards only, so that the row itself is less than 60% inside.
  const second = await page.locator(pro).boundingBox();
  if (!second) throw new Error('no card');
  await page.mouse.move(second.x + second.width + 2, cards.y + cards.height + 2, { steps: 8 });
  await page.mouse.up();
  await expect(fake.box).toContainText('An area');
  await fake.write('Too much space here.');
  const note = await fake.note(1);
  expect(note.target).toBe('area');
  expect(note.area?.width).toBeGreaterThan(450);
  const [parent, ...inside] = note.places;
  expect(parent?.isParent).toBe(true);
  expect(parent?.tag).toBe('section');
  expect(inside.map((p) => p.tag)).toEqual(['article', 'article']);
});

test('P notes the page or the whole site, with no elements', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.keyboard.press('p');
  await fake.write('Use one heading style.');
  await page.keyboard.press('p');
  await fake.box.getByRole('checkbox', { name: 'The whole site' }).check();
  await fake.write('Add a dark mode.');
  const [first, second] = [await fake.note(1), await fake.note(2)];
  expect([first.target, first.places.length]).toEqual(['page', 0]);
  expect([second.target, second.places.length]).toEqual(['site', 0]);
});

test('double-click edits words without changing the page', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.getByRole('link', { name: 'Sign up free' }).dblclick();
  // The note box never covers the element it is about.
  const editor = page.getByRole('textbox', { name: 'New text' });
  await expect(editor).toHaveValue('Sign up free');
  await editor.fill('Start free');
  await editor.press('Enter');
  await expect(fake.box).toContainText('Sign up free');
  await fake.box.getByRole('button', { name: 'Save', exact: true }).click();
  const note = await fake.note(1);
  expect(note.textEdit).toEqual({ from: 'Sign up free', to: 'Start free' });
  expect(note.remark).toBe('');
  await expect(page.locator('.cta-link')).toHaveText('Sign up free');
  await expect(page).toHaveURL(`${HTML}/index.html`);
});

test('arrow up and down change the pick', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator(`${pro} .buy`).click();
  await fake.box.getByRole('textbox').press('ArrowUp');
  await expect(fake.box.locator('header strong')).toHaveText('Pro');
  await fake.box.getByRole('textbox').press('ArrowDown');
  await expect(fake.box.locator('header strong')).toHaveText('Buy');
  await fake.around('Card');
  await fake.write('This card.');
  expect((await fake.note(1)).places[0]?.tag).toBe('article');
});

test('picks inside an open shadow root and a same-origin frame', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.getByRole('button', { name: 'Subscribe to news' }).click();
  await fake.write('In the shadow.');
  await page.frameLocator('#inner-frame').getByRole('button', { name: 'Read more' }).click();
  await fake.write('In the frame.');
  const [shadow, framed] = [await fake.note(1), await fake.note(2)];
  expect(shadow.places[0]?.selector).toBe('#shadow-host >>> button.pill');
  expect(framed.places[0]?.selector).toBe('#inner-frame >>> button.more');
});

test('holding Alt lets the page work', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator('#open-dialog').click({ modifiers: ['Alt'] });
  await expect(page.locator('#offer')).toBeVisible();
  await expect(fake.box).toBeHidden();
  await expect(page.locator('#count')).toHaveText('1');
});

test('the note box works above a modal dialog', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator('#open-dialog').click({ modifiers: ['Alt'] });
  await page.getByRole('heading', { name: 'Spring offer' }).click();
  await expect(fake.box).toBeVisible();
  // Really typed, so an inert box would fail here.
  await fake.box.getByRole('textbox').click();
  await page.keyboard.type('Bigger heading.');
  await fake.box.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await fake.note(1)).remark).toBe('Bigger heading.');
  await expect(page.locator('#offer')).toBeVisible();
});

test('the note box keeps the keyboard inside a focus trap and away from page shortcuts', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`);
  await page.evaluate(() => {
    const trap = document.createElement('input');
    trap.id = 'trap';
    document.body.append(trap);
    const pull = (event: Event) => {
      if (event.target !== trap) trap.focus();
    };
    document.addEventListener('focusin', pull);
    document.addEventListener('focusout', () => setTimeout(() => trap.focus()));
    (window as unknown as { keys: string[] }).keys = [];
    document.addEventListener('keydown', (e) =>
      (window as unknown as { keys: string[] }).keys.push(e.key),
    );
    trap.focus();
  });
  await page.getByRole('heading', { name: 'Everything for your desk' }).click();
  await expect(fake.box).toBeVisible();
  await fake.box.getByRole('textbox').click();
  await page.keyboard.type('Shorter, please.');
  await expect(fake.box.getByRole('textbox')).toHaveValue('Shorter, please.');
  await expect(page.locator('#trap')).toHaveValue('');
  expect(await page.evaluate(() => (window as unknown as { keys: string[] }).keys)).toEqual([]);
});

test('a written remark survives a click elsewhere and a reload', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator(`${pro} .buy`).click();
  await fake.box.getByRole('textbox').fill('Half written');
  await page.getByRole('heading', { name: 'Everything for your desk' }).click();
  await expect(fake.box).toContainText('Save or cancel this note first.');
  await expect(fake.box.getByRole('textbox')).toHaveValue('Half written');
  const typed = () => [...fake.local.keys()].filter((key) => key !== 'settings').length;
  await expect.poll(typed).toBe(1);

  await page.reload();
  await fake.start();
  await expect(fake.box.getByRole('textbox')).toHaveValue('Half written');
  await expect(fake.box.locator('header strong')).toHaveText('Buy');
  await fake.box.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(typed).toBe(0);
});

test('a Fix note takes the recent errors along', async ({ fake, page }) => {
  await fake.open(`${HTML}/cart.html`);
  await page.evaluate(() => console.error('Total failed for user@fixture.example'));
  await page.locator('.total').click();
  await fake.choose('Fix');
  await expect(fake.box).toContainText('Total failed');
  await fake.write('The total is wrong.');
  const note = await fake.note(1);
  expect(note.kind).toBe('fix');
  expect(note.errors).toEqual(['Total failed for [hidden]']);
});

test('pins show the number and survive a reload', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator(`${pro} .buy`).click();
  await fake.write('One.');
  await expect(page.getByRole('button', { name: 'Note N1, Open' })).toBeVisible();
  await page.reload();
  await fake.start();
  await expect(page.getByRole('button', { name: 'Note N1, Open' })).toBeVisible();
});

test('clicks and keys made by a script are ignored', async ({ fake, page }) => {
  await fake.open(`${HOSTILE}/index.html`);
  await expect
    .poll(async () => Number(await page.locator('#count').textContent()), { timeout: 10_000 })
    .toBeGreaterThan(8);
  await expect(fake.box).toBeHidden();
  await page.locator('#victim').click();
  await fake.box.getByRole('textbox').fill('Still my note');
  await page.waitForTimeout(600);
  // The page's scripted Ctrl+Enter neither saved it nor moved it.
  await expect(fake.box.getByRole('textbox')).toHaveValue('Still my note');
  expect(await fake.notes()).toEqual([]);
});

test('Done stops picking, and the menu takes DOMNote off the page', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator('#open-dialog').click();
  await expect(page.locator('#offer')).toBeVisible();
  await expect(fake.box).toBeHidden();
  await page.locator('#close-dialog').click();
  await fake.bar('Hide on this page');
  await expect(page.locator('domnote-overlay')).toHaveCount(0);
});

test('pins follow a route change inside a single-page app', async ({ fake, page }) => {
  await fake.open(`${NEXT}/`);
  await page.getByRole('heading', { name: 'Choose a plan' }).click();
  await fake.write('On the home page.');
  const pin = page.getByRole('button', { name: 'Note N1, Open' });
  await expect(pin).toBeVisible();
  // Alt lets the link work while picking.
  await page.getByRole('link', { name: 'About us' }).click({ modifiers: ['Alt'] });
  await expect(page).toHaveURL(`${NEXT}/about`);
  await expect(pin).toBeHidden();
  await page.getByRole('link', { name: 'Back home' }).click({ modifiers: ['Alt'] });
  await expect(pin).toBeVisible();
});

test('a doubtful pin asks, and "pick again" moves it', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator(`${pro} .buy`).click();
  await fake.write('Bigger.');
  // Take the noted button away: its twins remain.
  await page.locator(pro).evaluate((card) => card.remove());
  const maybe = page.getByRole('button', { name: 'Note N1, Open, maybe the wrong place' });
  await expect(maybe).toBeVisible();
  await expect.poll(async () => (await fake.note(1)).attach).toBe('maybe');
  await maybe.click();
  await expect(page.getByText('Is this still the right place?')).toBeVisible();
  await page.getByRole('button', { name: 'Pick again' }).click();
  await page.getByRole('heading', { name: 'Team' }).click();
  await expect.poll(async () => (await fake.note(1)).places[0]?.text).toBe('Team');
  expect((await fake.note(1)).attach).toBe('attached');
  expect(await fake.notes()).toHaveLength(1);
});

test('notes from localhost show on the live address of the same project', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator(`${pro} .buy`).click();
  await fake.write('Bigger.');
  const [project] = await fake.projects();
  await fake.store.updateProject(project?.id ?? '', (p) => ({
    ...p,
    origins: [...p.origins, 'http://live.example'],
  }));
  await page.route('http://live.example/**', async (route) => {
    const url = route.request().url().replace('http://live.example', 'http://127.0.0.1:4100');
    await route.fulfill({ response: await route.fetch({ url }) });
  });
  await fake.open('http://live.example/index.html');
  await expect(page.getByRole('button', { name: 'Note N1, Open' })).toBeVisible();
});

test("the page's own scripts keep working while picking", async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.evaluate(() => document.getElementById('open-dialog')?.click());
  await expect(page.locator('#offer')).toBeVisible();
  await expect(fake.box).toBeHidden();
});

test('a frame of another site is noted as a whole, and says so', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.evaluate(() => {
    const frame = document.createElement('iframe');
    frame.id = 'ad';
    frame.title = 'Advert';
    frame.src = 'http://127.0.0.1:4100/frame.html';
    frame.width = '300';
    frame.height = '120';
    document.querySelector('main')?.prepend(frame);
  });
  await page.getByRole('button', { name: 'Note this frame' }).click();
  await expect(fake.box).toContainText('belongs to another site');
  await fake.write('Too big.');
  expect((await fake.note(1)).places[0]?.tag).toBe('iframe');
});

test('a frame inside a frame, and what lies on top of a frame, are outlined and picked', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`, false);
  // As adverts are put on news sites: a frame of the page itself that holds one of another site.
  await page.evaluate(() => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:200px;top:100px;width:600px;height:200px;border:0';
    document.body.append(frame);
    const advert = frame.contentDocument?.createElement('iframe') as HTMLIFrameElement;
    advert.src = 'http://127.0.0.1:4100/frame.html';
    advert.style.cssText = 'width:500px;height:180px;border:0';
    frame.contentDocument?.body.append(advert);
    const button = document.createElement('button');
    button.textContent = 'Play';
    button.style.cssText = 'position:fixed;left:380px;top:160px;width:60px;height:40px';
    document.body.append(button);
  });
  await page.waitForTimeout(500);
  const outline = page.locator('domnote-overlay .outline.hover');
  const pickAt = async (x: number, y: number, words: string) => {
    await page.keyboard.down('Alt');
    await page.keyboard.down('Shift');
    await page.mouse.move(x, y, { steps: 3 });
    await expect(outline).toHaveCount(1);
    await expect(page.locator('domnote-overlay .tag')).toContainText(words);
    const at = await outline.boundingBox();
    await page.mouse.click(x, y);
    await page.keyboard.up('Shift');
    await page.keyboard.up('Alt');
    await fake.write('Here.');
    return at;
  };
  const inner = await pickAt(300, 250, 'Frame');
  const play = await pickAt(410, 180, 'Play');
  // The rim of the outer frame, where it shows nothing of its own.
  await pickAt(780, 290, 'Frame');
  expect(inner?.width).toBeCloseTo(500, -1);
  expect(play?.width).toBeCloseTo(60, 0);
  const places = (await fake.notes()).map((n) => n.places[0]);
  expect(places.map((p) => p?.tag)).toEqual(['iframe', 'button', 'iframe']);
  expect(places[0]?.selector).toContain('>>>');
  expect(places[2]?.selector).not.toContain('>>>');
});

test('a frame that shows something new stays pickable, and its links stay put', async ({
  fake,
  page,
}) => {
  await fake.open(`${HTML}/index.html`, false);
  await page.evaluate(() => {
    const frame = document.createElement('iframe');
    frame.id = 'advert';
    frame.style.cssText = 'position:fixed;left:200px;top:100px;width:400px;height:200px';
    document.body.append(frame);
  });
  const frame = page.frameLocator('#advert');
  const outline = page.locator('domnote-overlay .outline.hover');
  /** The link, once picked, must be noted and must not have been followed. */
  const pickLink = async (words: string) => {
    await page.mouse.move(700, 500);
    await page.keyboard.down('Alt');
    await page.keyboard.down('Shift');
    const box = await frame.getByRole('link', { name: words }).boundingBox();
    if (!box) throw new Error('no link');
    await page.mouse.move(box.x + 5, box.y + 5, { steps: 3 });
    await expect(page.locator('domnote-overlay .tag')).toContainText(words);
    await expect(outline).toHaveCount(1);
    await page.mouse.click(box.x + 5, box.y + 5);
    await page.keyboard.up('Shift');
    await page.keyboard.up('Alt');
    await fake.write(words);
    await expect(frame.getByRole('link', { name: words })).toBeVisible();
  };
  // Written by a script, as adverts are, which makes the frame forget who listened. Twice, for
  // an advert that is replaced by the next.
  for (const words of ['First offer', 'Second offer']) {
    await page.evaluate((text) => {
      const inner = (document.querySelector('#advert') as HTMLIFrameElement).contentDocument;
      inner?.open();
      inner?.write(`<body><a href="/cart.html">${text}</a></body>`);
      inner?.close();
    }, words);
    await pickLink(words);
  }
  // Written without an end, so that no "loaded" is ever heard, while the mouse is outside.
  await page.evaluate(() => {
    const inner = (document.querySelector('#advert') as HTMLIFrameElement).contentDocument;
    inner?.open();
    inner?.write('<body><a href="/cart.html">Third offer</a>');
  });
  await pickLink('Third offer');
  // And another page of the same site.
  await page.locator('#advert').evaluate((el) => {
    (el as HTMLIFrameElement).src = '/frame.html';
  });
  await expect(frame.getByRole('button', { name: 'Read more' })).toBeVisible();
  await page.keyboard.down('Alt');
  await page.keyboard.down('Shift');
  await frame.getByRole('button', { name: 'Read more' }).click();
  await page.keyboard.up('Shift');
  await page.keyboard.up('Alt');
  await fake.write('On the new page.');
  const notes = await fake.notes();
  expect(notes.map((n) => n.places[0]?.tag)).toEqual(['a', 'a', 'a', 'button']);
});

test('a refresh does not bring back a DOMNote that was closed', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.getByRole('button', { name: 'Done' }).click();
  await fake.bar('Hide on this page');
  await fake.send({ type: 'overlay/refresh' });
  await expect(page.locator('domnote-overlay')).toHaveCount(0);
});

test('the side panel can finish the note box that is open on the page', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.locator(`${pro} .buy`).click();
  await expect.poll(() => fake.tabs.get(1)?.box?.title).toBe('"Buy" button');
  await fake.send({
    type: 'overlay/save-box',
    kind: 'ask',
    remark: 'Typed in the panel.',
    appliesTo: 'this',
  });
  await expect(fake.box).toBeHidden();
  const note = await fake.note(1);
  expect([note.kind, note.remark, note.appliesTo]).toEqual(['ask', 'Typed in the panel.', 'this']);
});

test('Alt+Shift+F freezes what moves, and releases it', async ({ fake, page }) => {
  await fake.open(`${HTML}/index.html`);
  await page.evaluate(() => {
    document
      .getElementById('headline')
      ?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000, iterations: 1e9 });
  });
  const state = () => page.evaluate(() => document.getAnimations()[0]?.playState);
  await page.keyboard.press('Alt+Shift+F');
  await expect.poll(state).toBe('paused');
  await page.keyboard.press('Alt+Shift+F');
  await expect.poll(state).toBe('running');
});
