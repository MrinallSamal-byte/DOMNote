# Build plan

For the session that builds DOMNote. Read [CLAUDE.md](../CLAUDE.md), then [DESIGN.md](DESIGN.md) and [BRIEF_FORMAT.md](BRIEF_FORMAT.md) in full before milestone 0. You need nothing outside this repository.

Work through the milestones in order. Each ends with a working extension, passing tests, one commit or more, and an updated [progress table](#progress). After milestone 6, DOMNote is usable from start to end.

## Versions

Current on 26 December 2026. Pin exact versions. If a newer patch exists, take it. For a newer major, stay on these.

| Package | Version | Note |
|---|---|---|
| Node.js | 24 LTS or newer | 22.12+ also works |
| `wxt` | 0.21.5 | built with the packages below in a trial |
| `vite` | 8.4.6 | comes with WXT |
| `typescript` | 7.1.2 | needs `"types": ["chrome"]` in `tsconfig.json` |
| `@types/chrome` | 0.3.10 | |
| `preact`, `@preact/signals` | 11.3.0, 2.12.0 | set the JSX import source to `preact` in `tsconfig.json`. Do not add `@preact/preset-vite`: its dependencies had open security advisories |
| `zod` | 4.6.7 | |
| `idb` | 8.0.4 | |
| `fflate` | 0.8.4 | zip files |
| `@jridgewell/trace-mapping` | 0.3.31 | source maps |
| `vitest` | 5.1.2 | with `happy-dom` 21.0.4 and `fake-indexeddb` 6.2.9 |
| `@playwright/test` | 1.66.1 | with `@axe-core/playwright` 4.14.1 |
| `@biomejs/biome` | 2.6.12 | format and lint |

Fixtures: `next` 16.5.3, `react` and `react-dom` 19.3.1, and one page with `react` 18.3.x.

Use npm. No other runtime dependency without a written reason in the commit message.

## Three kinds of tests

| Command | What runs | Browser |
|---|---|---|
| `npm test` | `tests/unit`: pure logic | none |
| `npm run test:page` | `tests/page`: the built overlay and page script injected into fixture pages, with a small stand-in for `chrome.runtime` | any Chromium, headless |
| `npm run test:ext` | `tests/ext`: the real packaged extension, loaded as the [Playwright guide](https://playwright.dev/docs/chrome-extensions) shows | Playwright's own full Chromium only |

`npm run check` runs types, lint, unit tests and the build.

**If the browser cannot be downloaded.** Some cloud environments block `cdn.playwright.dev`. The design environment did. Then:

1. Ask the user once to allow `cdn.playwright.dev` in the environment's network settings. Go on without waiting.
2. For `test:page`, set `DOMNOTE_CHROMIUM` to any Chromium. `@sparticuz/chromium` from npm worked for this. It cannot load extensions.
3. `test:ext` runs in GitHub Actions on every push. Read the result there. Never call these tests passed unless you saw them pass in one of the two places.

**What Playwright cannot do:** press the toolbar icon or open the side panel the way a person does. In tests, open `chrome-extension://<id>/sidepanel.html` as a tab, and start the overlay through a test-only message that exists only in builds with `DOMNOTE_TEST=1`. That build may ask for `<all_urls>` so that pictures work without the icon click. The release build must contain neither, and a test checks its manifest for that. List the icon click in the manual checks.

## Milestones

### 0. Scaffold

- WXT project in the folder layout from the design. Manifest exactly as in "Privacy and security". `minimum_chrome_version`: 141.
- Scripts: `dev`, `build`, `zip`, `check`, `test`, `test:page`, `test:ext`, `fixtures`.
- Fixtures:
  - `html/`: a small shop with 4 pages, a form with password and card fields, 3 similar cards, a dialog, an open shadow root, a same-origin frame, and a 5,000-element page.
  - `vite-react/` and `next-app/` (App Router): each has `Card` and `BuyButton` used in a loop over Basic, Pro and Team, as in the [test table](RESEARCH.md#what-was-tested). `next-app` also has a `next/link` and a second route, `/about`.
  - `hostile/`: page text that gives orders to an AI, backtick runs, `</script>`, zero-width characters, fake keys, and a script that clicks on everything.
- GitHub Actions: `check`, `test:page`, then `test:ext` with `npx playwright install --with-deps chromium`. Look up the current major version of each action. If pushing the workflow file is refused, save it as `docs/ci.yml` and tell the user.

**Done when:** `npm run check` passes, the extension builds with no `any` in `src/core`, and each fixture starts with one command.

### 1. Core and storage

- Zod schemas, status changes, project and route rules, cleaning, IndexedDB store.
- **Tests:** every allowed and forbidden status change. 100 notes saved at once get 100 different numbers. A deleted number is never reused. Route keys for query, hash routes and trailing slashes. Cleaning hides sample keys, cards and e-mails, and leaves ordinary text alone.

### 2. Point and note

- Icon click opens the panel and starts the overlay. Picker, toolbar, keyboard, note box, pins, fingerprint, "all like this", screen-size choice, and the element, elements, area, text, page and site targets. Double-click text edit.
- The panel lists notes live, grouped by page.
- **Page tests:** each target saves the right `Place`. The selector finds exactly one element for 200 random elements of each fixture. Arrow up and down change the pick. Password values never appear anywhere in a saved note. The page's own click handlers do not fire while picking. Fake clicks from the hostile page are ignored. The note box works above a dialog and inside a focus trap. `fingerprint` stays under 50 ms at the median on the large page.
- **Done when:** notes made on two pages are still there after the browser restarts.

### 3. Screenshots

- Capture queue, crop, covering of hidden parts, outline, WebP, and leaving a picture out.
- **Tests:** the crop is right at screen ratios 1, 2 and 1.5, at 125% zoom, and after scrolling. Sample pixels inside a password field are the cover colour. Ten notes in quick succession all get pictures, or a stated reason.

### 4. Exact source

- Page script, frame parser, both resolvers and clean-up, as in "Finding the source".
- **Unit tests:** frame parsing from saved samples of Next.js, Vite and React 18. Sectioned and plain maps. An absolute path never comes out.
- **Page tests**, against the running fixtures. Write the expected lines from the fixture files, not from the code's output:

| Click | Next.js | Vite |
|---|---|---|
| page heading | the page file, its line | `App.tsx`, its line |
| card title | `Card.tsx` line, used at the page's line | the same |
| Buy button | `BuyButton.tsx` line, used at the page's line | the same |
| `next/link` | no `rendered`, used at the page's line | not applicable |

- Also check that a non-development address causes no extra request, that a failing Next.js endpoint falls back to clues, and that the lookup never delays saving.

### 5. Notes that stay attached

- Scoring and the three outcomes, re-pinning by hand, route changes, mutation handling.
- **Tests**, each on a changed copy of a fixture: classes renamed, element moved to another parent, text slightly edited, a sibling added before it, a component re-rendered, an element deleted, two identical elements where the right one is gone.
- **Done when:** across at least 40 such cases, no pin is "attached" to the wrong element, and at least 85% of the notes whose element still exists are "attached" or "maybe". Print the table in the test output.

### 6. The brief

- Generator, overlap warning, preview, copy, package, splitting. Everything in BRIEF_FORMAT.md.
- **Unit tests:** snapshot of a 12-note brief with every target and kind. The numbers in the index, sections, checklist and result template match for 500 random sets. Hostile fixtures cannot close a fence, add a heading or add a note number. Every remark appears word for word. Splitting loses nothing.
- **Extension test:** make 5 notes over 3 pages in two browser sessions, make the brief, and compare the clipboard and the zip.
- **Done when:** the whole flow up to the paste works in a real browser. Tag `v0.1.0`.

### 7. Results and follow-up

- Paste box, reader, status view, review with before and now, accept, reopen, answers to questions, follow-up brief, "Mark by hand".
- **Tests:** a full chat message around the block, a block cut short, broken JSON, missing entries, unknown numbers, the wrong brief, a second paste, very long input, and script tags in a summary. A missing entry always shows as Missed.
- **Done when:** 12 notes go out, a reply that leaves out N9 comes back, the panel says "11 of 12 done, 1 missed", and the follow-up brief holds exactly N9.

### 8. Live sites, errors, backup

- "Always on for this site", several addresses in one project, error lines on Fix notes, backup, import with merge, project settings, delete.
- **Tests:** export, delete, import gives equal data with pictures. Importing the same file twice adds nothing. Importing another person's notes gives them new numbers and says so. Notes from localhost show on the live address of the same project.

### 9. Trial with a real agent

- Write 12 notes on a copy of the `next-app` fixture: all three kinds, a text edit, "all like this", "just this one", a phone-only change, two notes on one file, one contradiction and one unclear note.
- Give the brief, and only the brief, to a fresh agent session with that code.
- Record in `docs/TRIAL.md`: per note, the right file or not, the result as asked or not, and an answer or not.
- **Done when:** all 12 are answered, no Ask note changed code, every exact-source note reached the right file, and the contradiction came back as `needs_answer`. If not, improve the brief's wording, update BRIEF_FORMAT.md, and run it again with a fresh session.
- If you cannot start such a session, write the brief and the steps in `docs/TRIAL.md` for the user, and say that it has not been run.

### 10. Ready to use

- First-run screen, sample page, empty states, dark mode, icons, accessibility, and `docs/USER_GUIDE.md` with install steps for "Load unpacked".
- **Tests:** axe finds no serious problem in the panel or the note box. The main flow works with the keyboard alone. With 200 notes on the large page, scrolling keeps up, with no task over 100 ms.
- `npm run zip` makes the package. Attach it to a GitHub release only when the user asks. Do not publish to the Chrome Web Store.

## Manual checks for the user

1. Load the extension, click the icon on a localhost page: the panel opens and picking starts.
2. The same on a live site, then on its second page.
3. Restart Chrome: the notes are still there.
4. Paste a brief into your own agent, then paste its reply back.

## After version 1

Asked for by the user once they had tried it, on 26 December 2026:

- **Accuracy.** A picture could be outlined beside the picked part: it was taken when the note was saved, and a slideshow had moved on. Now read at the pick, and dropped when in doubt.
- **Hold to pick.** The page works as usual until `Alt+Shift` is held.
- **Try changes on the page**, recorded as exact values. This was on the "Later" list.
- **Real layouts:** pages that route without loading, menus that shut on blur, slideshows, scaled frames, phone widths.

Seen passing in GitHub Actions after these (version 0.2.0): 147 unit tests, 121 page tests and 13 extension tests. Not tried: the user's own site, other browsers than Chromium, a Mac or Windows computer, the Chrome permission prompts, and pages whose motion is drawn on a canvas.

### Version 0.3.0, 27 December 2026

The user asked for a fresh, detailed check: more precise, easier to use, better looking, ready for real use. Checked from a clean copy on an invented site built like the user's (`fixtures/html/stage.html`): a slideshow moved by a script, cards that are links all over, a running strip, parts that fade in, floating buttons.

What was wrong, worst first, each with a test that failed before:

1. The highlight vanished as soon as the mouse moved with the keys held, so people picked blind.
2. A photo on a card with a stretched link picked the title elsewhere on the card.
3. A click could take something else than the highlight showed: after moving it with the arrow keys, or when a slide changed between press and release.
4. Words left selected opened a note as soon as the keys went down.
5. Notes were marked "check the pin" without need, because the score looked for a clue under another name than it was kept.
6. **Unfreeze** played animations again that had ended or that the page had stopped.
7. A ticking clock inside a part cost it its picture.

Also found and fixed: pictures that could be of another tab, text that a reload could put on another part, deletes without a way back, project files that still held deleted notes, an empty panel when the database could not be opened. The look was replaced as a whole, see [Look](DESIGN.md#look).

Seen passing here: 163 unit tests and 145 page tests. In GitHub Actions, on commit 0762c7f: the same, and 14 extension tests in Playwright's full Chromium, among them the bar on the page opening the real side panel. With 200 notes on the large page, no task took over 50 ms. On the moving page with 41 notes DOMNote used about 6% of one processor core.

**Not tried:** the user's own site, Windows, a Mac, Edge, Brave, Chrome's own permission prompts, a real click on the icon and the real `Alt+N`. Nothing was sent to the Chrome Web Store.

### Version 0.4.0, 27 December 2026

The user asked for three things: a clean, minimal look with only what is useful; help for new users on top of the website; and a stress test on real websites. What was taken out or put away is in the [changelog](../CHANGELOG.md), and the rules for the look are in [Look](DESIGN.md#look).

**Real websites.** `tests/real` opens 36 public pages once each, as a visitor would, in GitHub's cloud: news, shops, documentation, web apps, a map, right-to-left text, web components, and the HTML standard as one of the longest pages there is. It signs in nowhere, sends no form, and keeps no picture or text of a page. It runs only when those tests change. On each page it picks 12 parts, saves four notes, tries a change and takes it back, reads the brief, reloads and looks for the notes. The last run, on commit 02de155, passed on all 36:

| | |
|---|---|
| Parts picked | 432, all of them the part that was outlined |
| Notes saved | 144, each with its picture and in the brief |
| Found again after a reload | 131 with certainty, 8 marked "check the pin", 5 not found: they were on a popup or an advert that did not come back |
| Pins on a wrong part | 0. For 50 of the notes this could be checked in a second way |
| Page moved, broken, or something left behind | on none |

Earlier runs of it found these faults, each now with a test on a fixture page or in the extension:

1. An advert, picture or script that never finishes loading kept DOMNote from starting at all.
2. A frame that is written anew, as adverts are, was no longer listened to, so a click with the keys held could follow its link.
3. An advert inside a frame of the page showed no outline.
4. On very long pages, looking for the notes again took up to half a second at every change.

**Heavy use.** 1,000 notes with 60 MB of pictures: opened in 1.4 s, searched in 0.1 s, copied in 2.0 s, backed up in 2.1 s. 120 picks in a row left nothing behind in memory. 150 project files damaged at random harmed nothing that was there, but one kind of damage could bring in garbled words, because the unpacking did not compare the check sums. Now it does, and such a file is refused. Six tabs saving at once, a sleeping background, a browser closed in the middle of a sentence and full storage lose no saved note.

**Updating.** 60 notes made with the real builds of 0.2.0 and of 0.3.0, then the new files put into the same folder and the extension reloaded with Chrome open: every note and picture equal to before, numbers going on at 61, pins back on the page, no guide.

Seen passing in GitHub Actions: 175 unit tests, 166 page tests and 20 extension tests, and on commit 02de155 the 36 sites and both updates. The unit and page tests also passed here.

**Not tried:** the user's own site, Windows, a Mac, Edge, Brave, Chrome's own permission prompts, a real click on the icon and the real `Alt+N`. Pages behind a sign-in were not opened. Frames of other sites can only be noted as a whole. Nothing was sent to the Chrome Web Store.

## Progress

Update this table in the commit that finishes a milestone. "Seen passing" names where the tests ran: here or in GitHub Actions.

All milestones were built in one session on 26 December 2026. "Here" is that session's cloud computer, where Playwright's Chromium could not be downloaded (`cdn.playwright.dev` was blocked), so the page tests ran there in the headless Chromium 158 from `@sparticuz/chromium`, and the extension tests ran only in GitHub Actions.

A detailed check the same day, every screen looked at and the code read against the design, found faults that the tests had not: a toolbar cut off on narrow windows, `file:` pages putting the user's folders into notes, page text outside the brief's fence, deleted notes dropping out of totals, later parts of a split brief that could not be copied again, several faults in the panel's note box, and a silent "Go to page". Each is fixed and has a test. The run in GitHub Actions after that passed: 146 unit tests, 83 page tests and 10 extension tests in Playwright's full Chromium.

| Milestone | State | Seen passing | Left open |
|---|---|---|---|
| 0 Scaffold | done | here and GitHub Actions | `npm audit` reports 4 high findings, all in `linkedom`, which `wxt` uses at build time only. No fix was available. |
| 1 Core and storage | done | here and GitHub Actions | |
| 2 Point and note | done | here and GitHub Actions; the browser restart in Actions only | the real icon click and side panel opening (manual check 1) |
| 3 Screenshots | done | here and GitHub Actions; a real `captureVisibleTab` in Actions only | pictures after "Go to page" opens a new tab need the icon click there, except on localhost in tests; a note on the practice page has no picture unless the icon grants one, and says so |
| 4 Exact source | done | here and GitHub Actions (Next.js 16.5.3, Vite 8.4.6, React 18.3.1) | webpack-mode Next.js and other versions not tried |
| 5 Attached notes | done | here and GitHub Actions: 106 cases, no wrong pin, 93% of surviving elements found | |
| 6 The brief | done | here and GitHub Actions; the two-session flow in Actions only | |
| 7 Results and follow-up | done | here and GitHub Actions | |
| 8 Live sites, errors, backup | done | here and GitHub Actions | Chrome's permission prompt for "Always on" (what follows it is tested); `file://` pages in the real extension (the overlay on one is tested) |
| 9 Agent trial | done, passed | see [TRIAL.md](TRIAL.md) | the changed app was not run |
| 10 Ready to use | done | here and GitHub Actions | pressing `Alt+N` for real (that Chrome is told about it is tested) |
