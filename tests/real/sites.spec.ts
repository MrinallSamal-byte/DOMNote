// The whole flow on real public pages: point, note, try a change, save, reload, find it again,
// hand over. What is counted is printed as numbers only: the log of this run is public, so
// no picture and no text of any site goes into it.
import { appendFileSync } from 'node:fs';
import { type Page, test } from '@playwright/test';
import type { Note } from '../../src/core/schema';
import { dropProfile, Loaded, newProfile } from '../ext/extension';
import { SITES, type Site } from './sites';

const REMARK = "Make this bigger, please / it's hard to read? k j s.";
const POINTS = 12;

type Report = {
  site: string;
  kind: string;
  state: 'tested' | 'turned away' | 'failed';
  why?: string;
  picks: number;
  /** Frames of another site, which can only be noted as a whole. */
  frames: number;
  wrongPicks: string[];
  saved: number;
  pictures: number;
  noPicture: string[];
  tried: string;
  foundAgain: number;
  unsure: number;
  lost: number;
  /** What the lost ones were, by their kind of element. */
  lostWhat: string[];
  wrongPlace: number;
  checkedPlace: number;
  briefWhole: boolean;
  shifted: number;
  /** The same count over the same time before DOMNote came, for pages that move by themselves. */
  shiftedAlone: number;
  newErrors: string[];
  clickReachesPage: boolean;
  leftBehind: boolean;
  slowestHover: number;
  /** Seconds from the start to the end of each part of the test. */
  took: Record<string, number>;
};

const part = Number(process.env.PART ?? 1);
const parts = Number(process.env.PARTS ?? 1);
const only = process.env.SITE;
const mine = SITES.filter((s, i) => (only ? s.name === only : i % parts === part - 1));

const settle = async (page: Page) => {
  await page.waitForLoadState('load', { timeout: 25_000 }).catch(() => undefined);
  await page.waitForTimeout(3500);
};

/** Where the first parts of the page are. */
const layout = (page: Page) =>
  page.evaluate(() =>
    [...document.body.querySelectorAll('*')].slice(0, 700).map((el) => {
      const r = el.getBoundingClientRect();
      return `${el.localName}:${Math.round(r.x)},${Math.round(r.y + scrollY)},${Math.round(r.width)},${Math.round(r.height)}`;
    }),
  );
/** How many parts moved that had been still before. */
const moved = (a: string[], b: string[], c: string[]) =>
  a.filter((spot, i) => spot === b[i] && spot !== c[i]).length;

const outline = (page: Page) => page.locator('domnote-overlay .outline.hover');
const box = (page: Page) => page.getByRole('dialog', { name: 'New note' });

async function hold(page: Page, on: boolean) {
  for (const key of on ? ['Alt', 'Shift'] : ['Shift', 'Alt']) {
    await (on ? page.keyboard.down(key) : page.keyboard.up(key));
  }
}

type Shown = { tag: string; at?: { x: number; y: number; width: number; height: number } };

async function run(site: Site): Promise<Report> {
  const report: Report = {
    site: site.name,
    kind: site.kind,
    state: 'tested',
    picks: 0,
    frames: 0,
    wrongPicks: [],
    saved: 0,
    pictures: 0,
    noPicture: [],
    tried: 'nothing to try it on',
    foundAgain: 0,
    unsure: 0,
    lost: 0,
    lostWhat: [],
    wrongPlace: 0,
    checkedPlace: 0,
    briefWhole: false,
    shifted: 0,
    shiftedAlone: 0,
    newErrors: [],
    clickReachesPage: false,
    leftBehind: false,
    slowestHover: 0,
    took: {},
  };
  const from = Date.now();
  const mark = (name: string) => {
    report.took[name] = Math.round((Date.now() - from) / 1000);
    // Said at once, for a page so long that the test may not come to its end.
    console.log(`${site.name}: ${name} after ${report.took[name]} s`);
  };
  const profile = newProfile();
  const ext = await Loaded.launch(profile);
  try {
    const page = await ext.context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    // What shows at the very moment of the press, read before anything else hears of it.
    await page.addInitScript(() => {
      // A press can land in a frame of the same site, where the highlight is still drawn by
      // the page around it.
      let outer: Window = window;
      try {
        if (window.top?.document) outer = window.top;
      } catch {
        // A frame of another site.
      }
      const w = outer as unknown as { shown?: unknown };
      window.addEventListener(
        'pointerdown',
        () => {
          const root = outer.document.querySelector('domnote-overlay')?.shadowRoot;
          const r = root?.querySelector('.outline.hover')?.getBoundingClientRect();
          w.shown = {
            tag: root?.querySelector('.tag')?.textContent ?? '',
            ...(r ? { at: { x: r.x, y: r.y, width: r.width, height: r.height } } : {}),
          };
        },
        true,
      );
    });
    const errors: string[] = [];
    let phase = 'before';
    const when = new Map<string, string>();
    page.on('pageerror', (error) => {
      const text = error.message.slice(0, 120);
      errors.push(text);
      const ours = /chrome-extension|overlay\.js|page-probe/.test(error.stack ?? '');
      if (!when.has(text)) when.set(text, ours ? `${phase}, in DOMNote's own code` : phase);
    });

    let answer: Awaited<ReturnType<Page['goto']>> = null;
    try {
      answer = await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    } catch (error) {
      report.state = 'turned away';
      report.why = String(error).split('\n')[0]?.slice(0, 100) ?? 'did not open';
      return report;
    }
    await settle(page);
    // Read as a screen reader does, which looks into web components too.
    const size = (
      await page
        .locator('body')
        .ariaSnapshot()
        .catch(() => '')
    ).length;
    const title = await page.title();
    if (
      (answer && answer.status() >= 400) ||
      size < 300 ||
      /just a moment|access denied|attention required|are you a robot|captcha/i.test(title)
    ) {
      report.state = 'turned away';
      report.why = `answered ${answer?.status()}`;
      return report;
    }

    // ---- Does the page stay as it was? ----
    const first = await layout(page);
    await page.waitForTimeout(800);
    const second = await layout(page);
    await page.waitForTimeout(1500);
    report.shiftedAlone = moved(first, second, await layout(page));
    // The mouse moves over it as it will later, to see what the page itself makes of that.
    for (let i = 0; i < 8; i++) {
      await page.mouse.move(90 + ((i * 397) % 1100), 90 + ((i * 251) % 560));
      await page.waitForTimeout(80);
    }
    // And scrolled as it will be, with a click on nothing but the page's edge.
    for (const share of [0, 0.075, 0.15, 0]) {
      await page.evaluate(
        (y) => window.scrollTo(0, y),
        share * (await page.evaluate(() => document.documentElement.scrollHeight)),
      );
      await page.waitForTimeout(900);
    }
    const third = await layout(page);
    await page.waitForTimeout(800);
    const fourth = await layout(page);
    const errorsBefore = new Set(errors);
    phase = 'as it starts';
    mark('looked at alone');
    await ext.start(page, false);
    await page.waitForTimeout(500);
    report.shifted = moved(third, fourth, await layout(page));

    // ---- Is what is highlighted what is picked? ----
    phase = 'while picking';
    mark('started');
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const wanted: { remark: string; text: string }[] = [];
    for (let i = 0; i < POINTS; i++) {
      if (i % 4 === 0) {
        const top = Math.round(((height - 800) * (i / 4) * 0.3) | 0);
        await page.evaluate((y) => window.scrollTo(0, y), Math.max(0, top));
        await page.waitForTimeout(1200);
      }
      const x = 90 + ((i * 397) % 1100);
      const y = 90 + ((i * 251) % 560);
      await hold(page, true);
      const moved = Date.now();
      await page.mouse.move(x, y);
      const there = await outline(page)
        .first()
        .waitFor({ state: 'attached', timeout: 4000 })
        .then(() => true)
        .catch(() => false);
      report.slowestHover = Math.max(report.slowestHover, Date.now() - moved);
      if (!there) {
        const under = await page.evaluate(
          ([px, py]) => {
            const root = document.querySelector('domnote-overlay')?.shadowRoot;
            if (root?.elementFromPoint(px, py)?.closest('.cover')) return 'cover';
            return document
              .elementsFromPoint(px, py)
              .slice(0, 5)
              .map((el) => el.localName)
              .join(' ');
          },
          [x, y] as const,
        );
        if (under === 'cover') report.frames++;
        else report.wrongPicks.push(`${i}: nothing is highlighted (${under})`);
        await hold(page, false);
        continue;
      }
      await page.waitForTimeout(60);
      const url = page.url();
      // A frame that is written anew forgets the listener above, so what shows is read here too.
      await page.evaluate(() => {
        const root = document.querySelector('domnote-overlay')?.shadowRoot;
        const r = root?.querySelector('.outline.hover')?.getBoundingClientRect();
        (window as unknown as { shown: unknown }).shown = {
          tag: root?.querySelector('.tag')?.textContent ?? '',
          ...(r ? { at: { x: r.x, y: r.y, width: r.width, height: r.height } } : {}),
        };
      });
      await page.mouse.click(x, y);
      await hold(page, false);
      report.picks++;
      const opened = await box(page)
        .waitFor({ timeout: 4000 })
        .then(() => true)
        .catch(() => false);
      if (!opened || page.url() !== url) {
        report.wrongPicks.push(`${i}: ${opened ? 'the page went elsewhere' : 'no note box'}`);
        await page.keyboard.press('Escape');
        continue;
      }
      const { tag, at } = (await page.evaluate(
        () => (window as unknown as { shown: unknown }).shown,
      )) as Shown;
      const name = (await box(page).locator('header strong').textContent()) ?? '';
      // A frame that came up meanwhile has an outline of its own kind.
      const frame = !at && (await box(page).getByText('belongs to another site').count()) > 0;
      if (frame) report.frames++;
      else if (
        !at ||
        x < at.x - 2 ||
        x > at.x + at.width + 2 ||
        y < at.y - 2 ||
        y > at.y + at.height + 2
      ) {
        const under = await page.evaluate(
          ([px, py]) => {
            const root = document.querySelector('domnote-overlay')?.shadowRoot;
            const all = [...(root?.elementsFromPoint(px, py) ?? [])].map((el) => el.className);
            const names = document.elementsFromPoint(px, py).map((el) => el.localName);
            return [...all, ...names].slice(0, 9).join(' ');
          },
          [x, y] as const,
        );
        report.wrongPicks.push(`${i}: the highlight was not under the mouse (${under})`);
      }
      // The same part has the same outline before and after. Its name can differ, when a frame
      // was given a title meanwhile.
      const kept = await page.locator('domnote-overlay .outline.selected').first().boundingBox();
      const same =
        !!at &&
        !!kept &&
        Math.abs(kept.x - at.x) + Math.abs(kept.y - at.y) < 3 &&
        Math.abs(kept.width - at.width) + Math.abs(kept.height - at.height) < 3;
      if (!frame && !same && !tag.startsWith(name)) {
        // The kinds alone: no words of the site go into a public log.
        const kind = await box(page)
          .locator('header .kindword')
          .textContent({ timeout: 500 })
          .catch(() => '');
        // DOMNote's own word for a part without words may be shown.
        const own = (text: string) =>
          /^(Frame|Block|Section|Picture|Image|Body|Link|Button|List|Drawing)$/.test(text)
            ? text
            : `${text.length} letters`;
        const shape = `${own(tag)} shown, ${own(name)} picked, a ${kind}; ${JSON.stringify([at, kept])}`;
        report.wrongPicks.push(`${i}: another part was picked (${shape})`);
      }

      // Every third becomes a note, typed key by key as a person does.
      if (i % 3 !== 0) {
        await box(page).getByRole('button', { name: 'Cancel' }).click();
        await box(page).waitFor({ state: 'hidden', timeout: 4000 });
        continue;
      }
      const remark = `${REMARK} ${i}`;
      await page.keyboard.type(remark, { delay: 4 });
      const typed = await box(page).getByRole('textbox', { name: 'Your note' }).inputValue();
      if (typed !== remark) {
        report.wrongPicks.push(`${i}: typing did not reach the note (${typed.length} letters)`);
        await box(page).getByRole('textbox', { name: 'Your note' }).fill(remark);
      }
      const tryIt = box(page).getByRole('button', { name: 'Try changes' });
      if (i === 3 && (await tryIt.isVisible())) {
        await tryIt.click();
        await box(page).getByLabel('Space inside').fill('31');
        const on = await page
          .waitForFunction(
            () =>
              [...document.querySelectorAll<HTMLElement>('[style*="padding"]')].some((el) =>
                /^31px/.test(getComputedStyle(el).padding),
              ),
            undefined,
            { timeout: 2500 },
          )
          .then(() => true)
          .catch(() => false);
        report.tried = on ? 'shown' : 'not seen (inside a frame or component)';
      }
      await box(page).getByRole('button', { name: 'Save', exact: true }).click();
      const done = await box(page)
        .waitFor({ state: 'hidden', timeout: 6000 })
        .then(() => true)
        .catch(() => false);
      if (!done) {
        report.wrongPicks.push(`${i}: the note was not saved`);
        await box(page).getByRole('button', { name: 'Cancel' }).click();
        continue;
      }
      report.saved++;
      if (report.tried === 'shown') {
        const back = await page.evaluate(
          () =>
            ![...document.querySelectorAll<HTMLElement>('[style*="padding"]')].some((el) =>
              /^31px/.test(getComputedStyle(el).padding),
            ),
        );
        report.tried = back ? 'shown and put back' : 'shown, not put back';
      }
      const note = await ext.picture(report.saved).catch(() => undefined);
      if (note?.imageId) report.pictures++;
      else report.noPicture.push(note?.imageError ?? 'nothing was said');
      wanted.push({ remark, text: note?.places[0]?.text ?? '' });
    }

    // ---- Does the page still get its own clicks? ----
    phase = 'with its own clicks';
    mark('noted');
    await page.evaluate(() => {
      const button = document.createElement('button');
      button.id = 'domnote-test-button';
      button.style.cssText =
        'position:fixed;left:300px;top:300px;width:90px;height:40px;z-index:2147483647';
      button.addEventListener('click', () => button.setAttribute('data-pressed', '1'));
      document.body.append(button);
    });
    await page.mouse.click(330, 320);
    report.clickReachesPage = await page.evaluate(() => {
      const button = document.getElementById('domnote-test-button');
      const pressed = button?.getAttribute('data-pressed') === '1';
      button?.remove();
      return pressed;
    });
    report.newErrors = [...new Set(errors.filter((e) => !errorsBefore.has(e)))].map(
      (e) => `${e} (${when.get(e)})`,
    );

    // ---- Taken off the page ----
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(700);
    const bar = page.getByRole('toolbar', { name: 'DOMNote' });
    await bar.getByRole('button', { name: 'More' }).click();
    await bar.getByRole('menuitem', { name: 'Hide on this page' }).click();
    await page.waitForTimeout(300);
    report.leftBehind = (await page.locator('domnote-overlay').count()) > 0;

    // ---- Are the notes found again after a reload? ----
    mark('taken off');
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 45_000 });
    await settle(page);
    await ext.start(page, false);
    await page.waitForTimeout(4500);
    const notes = await ext.notes();
    for (const note of notes) {
      if (note.attach === 'lost') {
        report.lost++;
        report.lostWhat.push(note.places[0]?.selector ?? note.target);
      } else if (note.attach === 'maybe') report.unsure++;
      else if (note.attach === 'attached') {
        report.foundAgain++;
        const right = await samePlace(page, note);
        if (right !== undefined) report.checkedPlace++;
        if (right === false) report.wrongPlace++;
      }
    }

    // ---- One brief with all of them ----
    mark('found again');
    await ext.panel.bringToFront();
    if (notes.length) {
      await ext.panel.getByRole('button', { name: /^Copy \d+ notes? for AI$/ }).click();
      await ext.panel.getByRole('status').filter({ hasText: 'Copied' }).waitFor();
      const brief = await ext.panel.evaluate(
        () =>
          new Promise<string>((done) => {
            const open = indexedDB.open('domnote');
            open.onsuccess = () => {
              const all = open.result.transaction('briefs').objectStore('briefs').getAll();
              all.onsuccess = () =>
                done((all.result as { text: string }[]).map((b) => b.text).join('\n'));
            };
          }),
      );
      report.briefWhole =
        notes.length === wanted.length &&
        wanted.every(({ remark }) => brief.includes(remark)) &&
        (brief.match(/^### N\d+ · /gm) ?? []).length === notes.length;
    }
  } catch (error) {
    mark('stopped');
    report.state = 'failed';
    report.why = String(error).split('\n')[0]?.slice(0, 200) ?? 'unknown';
  } finally {
    await ext.context.close();
    dropProfile(profile);
  }
  return report;
}

/**
 * Whether the pin of a note stands on an element with the noted words. Judged from the words
 * alone, not with DOMNote's own way of finding, so only where they stand once on the page.
 */
async function samePlace(page: Page, note: Note): Promise<boolean | undefined> {
  const place = note.places[0];
  if (!place?.text || place.text.length < 4 || place.selector.includes('>>>')) return undefined;
  return page.evaluate(
    ([selector, tag, text]) => {
      const words = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      const all = [...document.querySelectorAll(tag)].filter((el) =>
        words(el).startsWith(text.slice(0, 60)),
      );
      if (all.length !== 1) return undefined;
      const found = [...document.querySelectorAll(selector)];
      return found.length === 1 ? found[0] === all[0] : undefined;
    },
    [place.selector, place.tag, place.text] as const,
  );
}

test.describe.configure({ mode: 'default' });

for (const site of mine) {
  test(site.name, async () => {
    test.setTimeout(site.slow ? 900_000 : 240_000);
    const report = await run(site);
    console.log(`REPORT ${JSON.stringify(report)}`);
    const file = process.env.GITHUB_STEP_SUMMARY;
    if (file) {
      appendFileSync(
        file,
        `| ${report.site} | ${report.kind} | ${report.state}${report.why ? `: ${report.why}` : ''} | ${report.picks - report.wrongPicks.length}/${report.picks} | ${report.saved} | ${report.foundAgain}/${report.unsure}/${report.lost} | ${report.briefWhole ? 'yes' : 'no'} |\n`,
      );
    }
    // A site that turns the browser away is no fault of DOMNote.
    test.skip(report.state === 'turned away', report.why ?? '');
    const faults = [
      ...(report.state === 'failed' ? [`stopped: ${report.why}`] : []),
      ...report.wrongPicks,
      ...(report.wrongPlace ? [`${report.wrongPlace} pins on the wrong part`] : []),
      ...(report.saved && !report.briefWhole ? ['the brief is not whole'] : []),
      ...(report.clickReachesPage ? [] : ['clicks no longer reach the page']),
      ...(report.leftBehind ? ['something was left on the page'] : []),
      ...(/not put back/.test(report.tried) ? ['a tried change stayed on the page'] : []),
    ];
    if (faults.length) throw new Error(faults.join('; '));
  });
}
