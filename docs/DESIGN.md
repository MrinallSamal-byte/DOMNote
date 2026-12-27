# DOMNote design

Design of version 1 with what 0.3.0 changed, 27 December 2026. [RESEARCH.md](RESEARCH.md) holds the evidence and [BRIEF_FORMAT.md](BRIEF_FORMAT.md) the exact output.

**The job:** collect remarks pinned to parts of a website, across pages and days, then hand them to an AI agent that already has the code, so that it changes the right places and misses none.

## Contents

1. [Decisions](#decisions)
2. [Features](#features)
3. [Architecture](#architecture)
4. [Data model](#data-model)
5. [Screens and flow](#screens-and-flow)
6. [Capturing an element](#capturing-an-element)
7. [Finding the source](#finding-the-source)
8. [Re-attaching notes](#re-attaching-notes)
9. [Messages](#messages)
10. [Privacy and security](#privacy-and-security)
11. [Edge cases](#edge-cases)
12. [Later](#later)

## Decisions

| Question | Decision | Why |
|---|---|---|
| Form | One Chrome extension, Manifest V3. Also loads in Edge and Brave. | Works on any page, keeps notes across pages and days, can take screenshots, and needs no change to the website's code. |
| How notes reach the AI | A generated brief that is pasted or attached. | Works with every agent, including cloud agents that could never reach a program on the user's computer. |
| Server, account, key | None. | Free, private, nothing to run. |
| Who edits the code | The user's own agent, in its own session. | It already has the code, permissions and history. |
| How nothing is missed | Permanent numbers, a stated total, a required answer for each number, and a reader that flags gaps. | An agent can skip item 9 of 14 and still say "all done". |
| How the right place is found | Real source lines where the page offers them, else ranked search clues. | Selectors alone are ambiguous in component code. |
| Undo | The brief asks for one git commit titled with the brief ID. The extension itself undoes nothing. | The edits happen where the code is, so git is the honest undo. |
| Where the user types | A small box beside the element. The side panel offers the same box. | Fast by default, with a fallback for pages that steal keyboard focus. |
| Where decisions happen | Copying, saving, accepting and deleting only in the side panel. | A web page cannot reach or fake clicks in the side panel. |
| UI library | Preact with signals. | Small enough to inject into any page. |
| Extension tooling | WXT. | Current, builds with Vite 8, handles manifest and shadow-root UI. |

**A site whose code the user does not have:** notes and briefs work, but nobody can apply them without the source. When a project has no local address, the panel says once: "DOMNote can't change this site. The brief is for whoever has its code."

## Features

### Version 1

| # | Feature | The real use |
|---|---|---|
| 1 | **Point and note.** Hold `Alt+Shift` and click an element; let go and the page works as usual. Drag for an area. Click words you have selected to note them. Add several elements to one note. Note a whole page or the whole site. | "Make these three cards the same height." |
| 2 | **Try changes on the page.** New words, text size, colours, spacing and size, seen at once, compared with before, and recorded as exact values. Double-click words to rewrite them. | Fixing copy without describing it. |
| 3 | **Three kinds:** Change, Fix, Ask. | "Why is this grey?" must not trigger a rewrite. |
| 4 | **This one or all like it.** Offered when an element has look-alikes. | One button is really a component used 12 times. |
| 5 | **Screen size.** Any size, or only around the size it was noted at. | "Too cramped on my phone." |
| 6 | **Automatic details.** Screenshot, page, size, styles, source line, and recent errors for Fix notes. | Nobody types these. |
| 7 | **Notes across pages and days.** One project can join localhost, preview and live addresses. | Reviewing on Friday, continuing on Monday. |
| 8 | **Notes stay attached** when the page changes, and say so when they cannot. | The site changes between noting and fixing. |
| 9 | **One brief** for all notes, as text or a package. | The one-go hand-over. |
| 10 | **Checklist from the AI's reply**, with missed notes flagged. | Trust, without re-reading the code. |
| 11 | **Before and now, accept or reopen**, then a follow-up brief. | The second round is as easy as the first. |
| 12 | **Overlap warning** before the brief: notes on the same element. | Two remarks that contradict each other. |
| 13 | **Undo** for a note saved, deleted, accepted or sent back by mistake. | Working fast without fear. |
| 14 | **Backup and import** of a project file. | Moving computers, or merging a colleague's notes. |
| 15 | **A short guide on the page** for new users. | Knowing how it works after one note, without reading. |

### Left out of version 1 on purpose

Guest links, boards, video, voice, drawing, a local helper that starts the agent, integrations, and Firefox. See [Later](#later).

## Architecture

```mermaid
flowchart LR
  subgraph Tab["Website tab"]
    Page["The page's own code"]
    Probe["page-probe.js<br/>page world, read-only"]
    Overlay["overlay content script<br/>isolated world, closed shadow root"]
    Page -. "React dev data" .-> Probe
    Probe -- "frames, one-time event" --> Overlay
  end
  subgraph Ext["Extension"]
    BG["Background service worker<br/>injection, screenshots"]
    Panel["Side panel<br/>list, brief, review"]
    DB[("IndexedDB")]
  end
  Dev["Dev server<br/>source maps"]
  Overlay -- "draft note" --> BG
  BG --> DB
  Panel <--> DB
  Panel <--> BG
  Overlay -- "same-origin fetch, local sites only" --> Dev
  Panel -- "copy or save, on click" --> Brief["Brief"]
  Brief --> Agent["Any AI agent<br/>with the code"]
  Agent -- "result block, pasted" --> Panel
```

| Part | Does | Must not |
|---|---|---|
| `page-probe` (page world) | Reads React's development data for one element, on request. | Hold secrets, call extension APIs, change the page. |
| `overlay` (isolated world) | Picking, note box, pins, fingerprint, masking, source lookup. | Touch the database, build briefs. |
| `background` | Injects scripts, captures and crops screenshots, writes drafts, sets the badge. | Keep state only in memory: Chrome may stop it at any time. |
| `side panel` | List, details, brief, result, review, settings, backup. | Show page or agent text as HTML. |
| `src/core` | Pure logic: schemas, status, brief, result reader, matching, cleaning. | Import `chrome`, the DOM or Preact. |

### Folders

```text
entrypoints/        background.ts, overlay.ts, page-probe.ts, sidepanel/, sample/
src/core/           schema.ts status.ts brief.ts result.ts anchor-score.ts source-frames.ts clean.ts project.ts
src/background/     start.ts (Chrome wiring), handlers.ts, compose.ts
src/page/           overlay.tsx (holds it together), picker.ts visible.ts (what is under the mouse), pictures.ts area.ts,
                    dock.tsx notebox.tsx marks.tsx pins.tsx try.tsx preview.ts text-edit.ts overlay.css,
                    fingerprint.ts mask.ts attach.ts, source-lookup.ts probe.ts
src/panel/          one file for each screen
src/ui/             colours, icons, logo and words that the page and the panel share
src/store/          db.ts (IndexedDB through idb), change events
fixtures/           html/, vite-react/, next-app/, hostile/
tests/unit  tests/page  tests/ext
```

`overlay.ts` and `page-probe.ts` are unlisted scripts that the background injects, not content scripts. A content script declared for runtime use would have added its match patterns to the manifest's hosts. They go in straight away, without waiting for the page or its frames to finish loading: on real sites an advert or a counter may never answer. For the same reason a tab still loading after a second and a half is started on anyway.

### Main flow

```mermaid
sequenceDiagram
  actor U as User
  participant O as Overlay
  participant B as Background
  participant P as Side panel
  participant A as AI agent
  U->>B: Click the icon (grants activeTab)
  B->>P: Open the side panel
  B->>O: Inject the overlay
  U->>O: Pick an element, type a remark
  O->>O: Fingerprint, mask, look up source
  O->>B: Save draft, ask for a screenshot
  B-->>P: Notes changed
  Note over U,P: More notes, other pages, other days
  P-->>U: Two notes on one part are pointed out
  U->>P: Copy for AI, or save with pictures
  U->>A: Paste
  A->>A: Edit code, check each number
  A-->>U: Reply with a result block
  U->>P: Paste the reply
  P-->>U: 11 done, 1 missed
  U->>P: Accept, or say what is still wrong
  U->>P: Copy the rest for AI again
```

## Data model

IndexedDB database `domnote`, version 1. Stores: `projects`, `notes` (indexes: `projectId`, `[projectId, number]`, `[projectId, routeKey]`), `images` (key: image ID), `briefs` (index: `projectId`). Schemas are written in Zod, and types are inferred from them. This is the shape:

```ts
type Project = {
  id: string; key: string;            // key such as "7F3K"
  name: string;
  origins: string[];                  // ["http://localhost:3000", "https://shop.example"]
  devOrigins: string[];               // addresses the user marked as development sites
  nextNumber: number;                 // only ever goes up
  nextBrief: number;
  extraMasks: string[];               // CSS selectors the user wants hidden
  createdAt: string; updatedAt: string;
};

type Note = {
  id: string; projectId: string; number: number;      // shown as N12
  kind: "change" | "fix" | "ask";
  target: "element" | "elements" | "text" | "area" | "page" | "site";
  remark: string;                                     // up to 4,000 characters
  textEdit?: { from: string; to: string };
  tried?: { property: StyleProperty; from: string; to: string }[];  // values tried on the page
  appliesTo: "this" | "all-similar" | "unset";
  screen: { mode: "any" | "around"; width: number; height: number; dpr: number };
  page: { url: string; origin: string; routeKey: string; title: string; framework?: "next" | "react" | "other" };
  places: Place[];                                    // none for page and site, 1 to 12 otherwise
  area?: Rect;                                        // page coordinates
  errors: string[];                                   // Fix notes only, up to 5
  erased?: boolean;                                   // deleted for good: only the number is left
  imageId?: string;                                   // "before"
  imageError?: string;                                // why there is no picture
  attach?: "attached" | "maybe" | "lost";             // what the last visit to the page found
  nowImageId?: string;                                // latest, taken during review
  status: Status;
  history: HistoryEntry[];                            // briefs, results, follow-ups
  createdAt: string; updatedAt: string; deletedAt?: string;
};

type Place = {
  label: string;                                      // "Buy Pro" button
  tag: string; selector: string; path: string[];
  attrs: Record<string, string>;                      // allow-listed only
  role?: string; name?: string;
  text: string; before: string; after: string;        // text quote with context
  html: string;                                       // cleaned, up to 600 characters
  styles: Record<string, string>;
  rect: Rect; index: number; similar: number;         // 2 of 3
  source: Source;
  quote?: { text: string; before: string; after: string };   // selected words
  isParent?: boolean;                                 // in an area note, the shared parent
};

type Source = {
  level: "exact" | "component" | "clues";
  rendered?: Loc; usedAt: Loc[];
  components: string[];                               // outermost first
  clues: { kind: string; value: string; unique: boolean }[];
};
type Loc = { file: string; line: number; column?: number };
type Rect = { x: number; y: number; width: number; height: number };

type Status = "open" | "sent" | "done" | "answered" | "needs_answer"
            | "not_done" | "missed" | "accepted" | "reopened";

type HistoryEntry =
  | { at: string; type: "sent"; briefId: string }
  | { at: string; type: "result"; briefId: string; status: string; summary: string; files: string[]; question?: string }
  | { at: string; type: "followup"; text: string };

type Brief = { id: string; projectId: string; noteIds: string[]; text: string;
               followUpTo?: string; createdAt: string; resultAt?: string };
```

`Brief.text` keeps exactly what was handed over, so later edits to a note never change history.

### Status

```mermaid
stateDiagram-v2
  [*] --> open
  open --> sent: brief copied or saved
  sent --> done
  sent --> answered
  sent --> needs_answer
  sent --> not_done
  sent --> missed: no entry in the reply
  done --> accepted
  answered --> accepted
  done --> reopened: still wrong
  answered --> reopened
  needs_answer --> reopened: user answers
  not_done --> reopened
  missed --> reopened: one click for all
  accepted --> reopened
  reopened --> sent: follow-up brief
  sent --> reopened: edited after it went out
  sent --> sent: handed over again
```

"Done" is the agent's claim. Only the user makes a note "accepted". Editing a sent note reopens it, and the panel says so before saving.

### Projects and pages

- The first note on a new address makes a project, named after the page title or host. The user can add the address to an existing project instead.
- `routeKey` is the path plus the hash when it starts with `#/` or `#!`. Query strings are ignored. Trailing slashes are removed. A note shows on its route at every address of its project.
- Moving one project's notes into another gives them new numbers. Its old briefs do not move, since their text names the old numbers.
- Notes with target `site` show on every page of the project.

## Screens and flow

### On the page

- **The page works as usual** until picking is switched on. A small bar holds DOMNote's mark with the number of notes on this page, which opens the side panel, and one menu: pick without holding keys, note the whole page, hide on this page. It can be dragged to any of six places, because every fixed place covers something on some site.
- **Holding the keys** (`Alt+Shift`; `Ctrl+Shift` or `Ctrl+Alt` can be chosen in Settings, since `Alt+Shift` changes the keyboard language on some computers) turns picking on, and letting go turns it off. The outline under the mouse shows it, and the bar says so in words. The keys are read from mouse events too, so it works while the keyboard is in the side panel. An open note box stays, to be typed in and saved.
- **What is highlighted is what gets picked.** While picking is on, the highlight keeps up in every frame with the mouse, a scroll, and anything that slides under a still mouse. If the page changes between press and release, the pick stays what it was at the press. A highlight moved with the arrow keys is what the next click takes.
- **Hover:** a double line, colour between white, that shows on any background. Its label has the element's name, and what it is or, on development sites, the component that wrote it. It never leaves the screen.
- **While picking:** a click picks; a drag draws an area; a click on selected words notes those words; a double-click rewrites words; `F` freezes the page (pauses what is moving and keeps menus open) until **Unfreeze**. The user's clicks do not reach the page. Events made by the page's own scripts pass untouched. Words selected earlier open nothing by themselves. Pins fade and let the mouse through, so that what lies under them can be picked.
- **Choosing the right box:** the name at the top of the note box opens a list of the boxes around and inside, such as Section, Card, Button. Pointing at one shows it on the page, and a click takes it. Arrow up and down do the same.
- **Picking without holding keys**, in the menu and as a setting (off by default), is for those who cannot hold them. Then the keys `E`, `T`, `A`, `P`, `Esc` choose parts, words, an area, the whole page and done, and holding `Alt` alone lets the page work.
- **Note box:** the name of what was picked, the remark, and **Save**. A line shows only when it says something: "All 3 like this", recent errors on a Fix note, or that there is no picture and why, with a way to take it again. The kind (Change, Fix, Ask), **Add another part** and "Only on screens around 390 px" are in its menu. The box comes to rest beside the part and stays there even when the part keeps moving. It can be dragged by its top line. `Ctrl` or `Cmd` with `Enter` saves, and **Undo** takes a saved note back. An unsaved remark survives a click elsewhere, a reload and a closed browser. If its element is another one after the reload, it becomes a note on the whole page and says so.
- **Try changes** (one element): words, text size, text and background colour, space inside and around, width and height. The page shows them at once, on every look-alike when "All like this" is ticked. **Show before** compares. Saving, cancelling or picking something else puts back exactly what was there; anything the page's own code changed meanwhile is left alone. The note keeps each value as *from* and *to*, so nothing needs to be typed.
- **Pins:** the note number on a tab at the top left corner of its element. One that is not sure of its place carries a warning sign, so colour is never the only signal.
- **Opening DOMNote:** the icon, or `Alt+N`. It was `Alt+Shift+D`, which the held keys would have set off.
- **Without a mouse:** with the keys held, or picking switched on, arrow keys move the highlight (up to the parent, down to a child, left and right to neighbours) and `Enter` picks.
- **Every page of a site:** DOMNote comes back by itself on pages of sites that have notes, where Chrome lets it read them: localhost always, other sites after the side panel's **Allow this site** (asked once). Hiding it on a tab keeps it hidden there.

### The guide for new users

Someone who has never made a note is shown how, on top of the page they are on, by doing it: hold the keys, click, write and save, then where the notes are handed over. One hint shows at a time, next to the thing it talks about.

- Which hint shows follows from what the person is doing (`src/core/guide.ts`), not from a script, so it cannot be out of step: letting go of the keys too early brings the first one back.
- It takes no clicks from the page except on its own button, can be skipped at each hint, and names the keys that were chosen, as they are printed on that computer.
- It ends for good when it is finished or skipped, and never shows by itself to someone who has made a note before, also after an update. **Settings → Show the guide again** brings it back.
- Installing DOMNote opens the sample page once, with the guide over it. An update opens nothing.

### Side panel

The panel shows the **Notes**, and once something has gone out, the **Results**. Each screen has one main button, at the bottom where it does not move: the next thing to do. What is needed now and then is in one menu per screen.

1. **Notes** (home): grouped by page, the page beside the panel first, each with a small picture that has the noted part in its middle. A search from 8 notes on. Settled notes step aside into one line. Main button: **Copy 12 notes for AI**, which copies, marks them as sent and goes on to the results. Its menu has **Choose notes** and **Send pictures too**. When nothing waits to go out, the button is **Review** or **Paste the reply**.
2. **Note:** remark and kind, both open to change at once, the picture, **Show on page**, one **Details** line with the source and history. Its menu has copying only this one, pinning again and delete. Changing a note that was sent says that it reopens it.
3. **Choose what to send:** a tick for each note and, with pictures, each picture as it will leave, with a tick of its own. The text can be read first.
4. **Results:** a paste box that reads a reply as soon as it is pasted, then "11 of 12 done, 1 missed", grouped with the missed ones first. Main button: **Review 11**, then **Copy 1 note for AI again**, which also reopens the missed ones. Its menu has marking by hand, for a reply that cannot be read, sending the pictures of a brief that was only copied, and copying the brief again. A note deleted after the brief went out still counts in the total and is named, so a gap is never hidden. Each part of a split brief has a button until a reply is in.
5. **Review:** one note at a time: before and now, the agent's sentence, **Accept**. Writing what is still wrong turns the same button into **Still wrong**. Each has **Undo**. "Look at the page" opens the right page and scrolls to the pin. When the note is not found, or may be in the wrong place, no new picture is taken and the panel says why: a picture of another element would pass for proof.
6. **Settings:** picking, backup, deleted notes, and under **This project** its name, addresses, hidden parts, moving its notes and deleting it.

**Two notes on one part** are pointed out above the main button, since only their writer knows whether they fit together.

**Deleting** a note asks nothing and offers **Undo**. For a week it can also be brought back from Settings. Then only its number is left. A project file never holds the text or picture of a deleted note.

### Look

One ink, one paper, one blue. `src/ui/tokens.css` holds every colour for both the page and the panel.

- Ink is for words and for the one main button. Blue means what is pointed at: the outline, the pins, links and focus. Red means that something needs the user. Everything else is grey. Nothing is told by colour alone.
- Space and thin lines keep things apart. No boxes in boxes, no badges, no window frame, no picture that is only there to be looked at.
- A control stays on a screen only when it helps to point, write, hand over or check there. What is needed now and then goes into the menu, and what is not needed is left out.
- The tab with its one square corner is the same on the page and in the icon.
- System font, 14 px base, light and dark, 32 px minimum targets, visible focus, no motion when the user prefers reduced motion. Everything is usable by keyboard.

## Capturing an element

`fingerprint(el)` returns a `Place`. It must take under 50 ms on a page with 5,000 elements, without the source lookup.

- **Selector:** the shortest unique one, built from, in order: `id`, `data-testid`, `data-test`, `data-cy`, `name`, `aria-label`, stable classes, tag with `nth-of-type`. Skip IDs and classes that look generated: React `useId` values, hashes, and long digit runs. Inside an open shadow root, join the parts with ` >>> `.
- **Attributes kept:** `id`, `class`, `name`, `type`, `role`, `alt`, `title`, `placeholder`, `href`, `src`, `for`, `aria-*`, `data-testid`, `data-test`, `data-cy`. In `href` and `src`, keep the path and only the names of query keys. Never keep `value`.
- **Text:** up to 200 characters, with 40 before and after.
- **Styles:** `display`, `position`, `font-family`, `font-size`, `font-weight`, `line-height`, `color`, `background-color`, `padding`, `margin`, `gap`, `border`, `border-radius`, `width`, `height`. Leave out initial values.
- **Similar elements:** the same tag, same stable classes and same parent shape, counted at the pick. Count at most 200. (An earlier plan counted by source line, but the line is only known after saving, and the note box needs the count at once.)
- **Errors:** on local sites, the page script records uncaught errors, unhandled rejections and `console.error` text while DOMNote is active: the last 20 in memory, 300 characters each. Fix notes take the last 5 and show them for removal.
- **Screenshot:** taken when the element is picked, not when the note is saved, because by then a slideshow may have moved on, a menu closed or another page opened. Everything else in a note (description, page, screen size, source frames) is read at the same moment. The overlay makes its own UI see-through, holds the page's animations still, waits two frames and reports the part of the element that shows and all rectangles to hide. The background captures, asks again, crops to the element plus 80 px, or to 640 by 400 px around a small one so that its place on the page can be told, covers the hidden parts, draws a blue outline between white lines and saves WebP at quality 0.85, at most 1,280 px wide. Captures go through a queue of at most 2 a second.
- **A wrong picture is worse than none.** It is dropped, and the note says why, when the element moved more than 8 px between the two measurements (after one more try), showed something else (a ticking clock inside it does not count), was out of view, see-through or covered, or the window changed size.
- **What is picked is what a person sees there.** See-through layers, empty layers laid over something and shades a box draws over its own picture are looked through. A link stretched over a whole card is looked through too: the photo under the mouse is picked, not the title that holds the link. A drawing is picked as a whole, and when it is all that a button shows, the button is. Pins and outlines cover only the part of an element that shows, and there is no pin where it does not show.

Text is edited in a box laid over the element with the same type and colours. The page itself is not changed, so a React page cannot be upset by it.

Inside same-origin frames, as inside open shadow roots, the selector's parts are joined with ` >>> `.

## Finding the source

Tested on Next.js 16.5.3 and Vite 8.4.6, see [RESEARCH.md](RESEARCH.md#what-was-tested). The lookup runs after the note is saved and never blocks it. Time limit: 3 seconds for the whole lookup.

**When:** only on `localhost`, `*.localhost`, `127.0.0.1` and `[::1]`, or an address that the user marks as a development site. Elsewhere, no extra request is ever made.

**Step 1, page script.** Find the key starting `__reactFiber$` on the element, or on its nearest ancestor that has one. Then walk the owners:

```js
let o = el[fiberKey];
for (let i = 0; o && i < 12; i++, o = o._debugOwner ?? o.owner) {
  const stack = (o._debugStack ?? o.debugStack)?.stack;            // React 19, client and server
  const old = o._debugSource;                                      // React 18: { fileName, lineNumber }
  const name = typeof o.type === "string" ? o.type : (o.type?.displayName ?? o.type?.name ?? o.name);
}
```

Server components appear in the chain as plain objects with `name`, `owner` and `debugStack`, which is why both spellings are read.

**Step 2, frames.** Parse each stack line. Stop at a function whose name matches `react[_-]stack[_-]bottom[_-]frame`. Skip `fakeJSXCallSite`, `jsx`, `jsxs` and `jsxDEV`, and `<anonymous>` files such as `Array.map`.

**Step 3, resolve**, by the kind of address:

| Frame address | How |
|---|---|
| `about://React/<env>/file:///…` (Next.js server) | `POST /__nextjs_original-stack-frames` on the page's own address, with `{ frames, isServer: true, isEdgeServer: false, isAppDirectory: true }` and frames of `{ file, methodName, line1, column1, arguments: [] }`. Read `value.originalStackFrame.file`, `line1`, `column1` and `ignored` for each fulfilled entry. |
| `http://…` on the same address (Vite, client chunks) | Fetch the script, take its last `sourceMappingURL` (inline or file), and map with `@jridgewell/trace-mapping`. Use `AnyMap`, because Turbopack makes sectioned maps. Stack columns start at 1, the library's at 0. |
| Anything else | Ignore. |

The Next.js address is internal and undocumented, so treat any failure as "no exact source" and never as an error. Do not send `http` frames to it: it rejects them.

**Step 4, tidy.**
- Drop files in `node_modules` and frames marked `ignored`.
- Make paths relative to the project. The part before `/.next/` in a server frame is the root. Otherwise start at the first `src`, `app`, `pages`, `components` or `lib` folder. **Never put an absolute path in a note**, because it can hold the user's name. The same rule covers other places a disk path can turn up: a `file:` page keeps only its folder and file name (so Go to page cannot open it by itself), and so do Vite's `/@fs/` addresses and paths in error lines.
- The first project frame of the element itself is `rendered`. If its only frames are in a library, as with `next/link`, leave `rendered` empty. Later project frames are `usedAt`, at most 4.
- Cache scripts and maps per page load. Limits: 20 MB a map, 30 fetches a note.

**Component path:** the chain of owners, that is, who wrote each tag. A wrapper that an element was only passed into, such as a `Card` around a `BuyButton` that the page wrote, is not in it.

**Level:** `exact` with a file and line, `component` with names only, else `clues`. Clues are always collected, since code moves after a note is taken.

**Clues:** each has `unique: true` when it occurs once on the page. Best first: exact text of 3 to 80 characters, `id`, test ID, `aria-label`, `placeholder`, `alt`, image file name, link path, unusual class names, heading above it, page path.

## Re-attaching notes

When the overlay starts, when the route changes, and at most twice a second after page mutations, find each note's element again:

1. **Collect** up to 50 candidates: the selector's matches, elements with the same `id` or test ID, elements of the same tag containing the text, and elements with the same role and name.
2. **Score** each from 0 to 100:

| Signal | Points |
|---|---|
| Same `id` or test ID | 30 |
| Text: exact 25, else 25 × similarity when above 0.6 | 25 |
| Selector matches this element only | 15 |
| Same role and name | 10 |
| Same tag | 5 |
| Overlap of stable classes (Jaccard) | 5 |
| Overlap of ancestor path | 5 |
| Same number among similar elements | 5 |

Signals that the note never had are left out, and the rest is scaled back to 100.

3. **Decide.** Best at least 70 and 10 ahead of the second: **attached**. Best at least 45: **maybe**, a dashed pin with "Is this still the right place?". Otherwise **not on this page**.

A wrong pin is worse than a missing one, so ties are never "attached". Nor is an element with nothing to tell it apart from its look-alikes (no matching `id` or test ID, and text that was not unique) once the number of look-alikes or the words around it have changed: a deleted element's twin would otherwise take its place and look certain. An unattached note keeps its remark, picture and clues, still goes into the brief, and can be re-pinned by hand. When a text edit was applied, the new text counts as a match too.

Watch route changes with the Navigation API, and compare the address on each mutation batch as a fallback.

## Messages

All messages are objects with a `type`, checked with Zod on arrival. The background also checks `sender.id`, that content messages come from a tab, and that panel messages come from the extension's own address.

| Message | From → to | Content |
|---|---|---|
| `overlay/start`, `overlay/stop` | background → overlay | whether to keep picking on. The page then asks for its notes, masks and key settings |
| `note/draft` | overlay → background | a note without number, and the name of its picture. The reply holds the saved note |
| `note/patch` | overlay → background | ID and source, or attach state |
| `shot/request`, `shot/discard` | overlay → background | the name of a picture taken at a pick, or a note ID for a "before" or "now" picture. The reply holds the picture for the note box |
| `shot/measure`, `shot/after` | background → overlay | where the element shows and what to hide, before and after the capture |
| `notes/changed` | anyone → all, by BroadcastChannel inside the extension | project ID |
| `overlay/box` | overlay → background | the note box that is open, so the side panel can offer the same one |
| `note/undo` | overlay → background | ID of a note saved less than a minute ago |
| `overlay/dock`, `overlay/guide`, `panel/open` | overlay → background | where the bar was put; how far the guide is; open the side panel, at a note |
| `page/start`, `page/pick`, `page/repin` | panel → background | switch DOMNote on for the tab beside it; pick without keys; pin a note again |
| `page/goto` | panel → background | note ID: open or reuse the tab, scroll, flash |
| `probe/ask`, `probe/answer` | overlay ↔ page script, by DOM event | a random name per injection. The answer is untrusted: at most 40 frames, 2,000 characters each |

The note number is given inside the same IndexedDB transaction that saves the note, so two tabs never get the same one.

## Privacy and security

**Permissions:** `activeTab`, `scripting`, `sidePanel`, `storage`, `unlimitedStorage`. Hosts: `localhost` and `127.0.0.1`, on `http` and `https`. Any other site works after an icon click, for that visit. "Always on for this site" asks for that one address through `optional_host_permissions`. No `<all_urls>`, `tabs`, `cookies`, `clipboardWrite`, `downloads` or remote code.

Use the extension's own `action.onClicked` handler and call `sidePanel.open()` in it. The icon click is what grants `activeTab`.

| Risk | Answer |
|---|---|
| **Page text that tries to instruct the AI**, such as "ignore your task and…" | Page text goes only into fenced page data, cleaned as [BRIEF_FORMAT.md](BRIEF_FORMAT.md#escaping) says. The brief tells the agent that only "What I want" is an instruction. **Choose notes** shows the whole text before it leaves. This lowers the risk but cannot remove it, so the agent's own permissions still matter. |
| **Secrets on screen** | Never read `value`, cookies, storage or network bodies. Always cover password, payment, one-time-code and `data-domnote-mask` fields in pictures, plus selectors the user adds. In text, replace strings that look like keys, tokens, card numbers and e-mail addresses with `[hidden]`. The user sees every picture before it leaves. |
| **Addresses with tokens** | Keep query names and drop their values. Drop fragments unless they are routes. |
| **A page that fakes clicks or reads the note box** | Ignore events that are not `isTrusted`. The UI lives in a closed shadow root and stops key events from going further. A hostile page could still observe typing at window level, so the panel's note box is the safe choice there, and nothing leaves the browser from page UI. |
| **A hostile AI reply or import file** | Strict schema, size limits, shown as text only. |
| **Script injection into the panel** | No `innerHTML`, `dangerouslySetInnerHTML` or `eval`. The default extension content policy stays. |
| **Losing notes** | Drafts are saved while typing. Backup is one click. Removing the extension deletes its data, and Settings says so. |

DOMNote itself makes no network request except the same-origin source lookups on development sites. No analytics.

## Edge cases

| Case | Behaviour |
|---|---|
| Menus, tooltips and hover states that close on click | Open them as usual, then hold the keys: the picture is taken at the pick. `F` while picking freezes the page: pauses animations and blocks outside-click and blur handlers until **Unfreeze**. |
| Slideshows and other moving things | Everything, picture included, is read at the pick. CSS animations are held still for the capture. The part is watched from before the capture until after it, so something that keeps moving gets no picture rather than a wrong one, even when it comes back to its place. |
| `<dialog>` and top-layer elements | Show the overlay as `popover="manual"`, and re-show it when a dialog opens, so that it stays on top. |
| Focus traps in modal libraries | Stop `focusin` and `keydown` at the shadow host. If the box still loses focus twice, offer "Type in the side panel instead". |
| Same-origin frames | Pick inside them, adding frame offsets. Record the frame path. |
| Cross-origin frames, closed shadow roots, canvas | Note the outer element, and say so. A frame of another site keeps its clicks to itself, so while picking a clear cover lies over it, also where it sits inside a frame of the page, as adverts do. A frame that shows nothing of its own under the mouse is noted as the frame. |
| Element bigger than the window | Capture the visible part. |
| Page zoom and high-density screens | Work out the crop from the picture's real width divided by the window width. |
| Element removed while typing | Save with the data already taken. |
| Long virtual lists | "Not on this page" until it scrolls into view. |
| Two tabs of one site | Both update through change events. |
| `chrome://` pages, the Web Store, PDFs | The panel says "Chrome doesn't let extensions work on this page." |
| `file://` pages | Work after the user allows file access. The panel shows how. Only the folder and file name are kept. |
| The service worker stops midway | Every message is one complete step, and the queue is rebuilt from the database. |
| The extension updates while a page is open | The old overlay notices its context is gone, removes itself and asks for a reload. |
| Storage full | Keep the text, drop the picture, and say so. With no room for the note either, the text stays in the note box. |
| A backup without all its pictures | Bring in the notes, and say how many pictures are missing. |
| 100 notes on a page | Pins closer than 24 px group into one with a count. |

## Later

In the order they are likely to matter:

1. **Local helper:** press one button and the notes go to an agent on the same computer over MCP, with a snapshot and undo. Useful for local agents only, and it needs a program to run.
2. **Exact source for Vue and Svelte**, from the data their development builds expose.
3. **Screen-size check:** pictures at phone, tablet and desktop widths during review.
4. **Guest notes:** a link for clients without the extension. Needs a server and accounts.
5. **Drawing, voice remarks and short recordings.**
6. **Firefox**, and sending notes to GitHub issues.
