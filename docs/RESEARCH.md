# Research

Done on 26 December 2026. Tool facts come from each maker's own pages unless noted. Prices are as listed that day.

## The field is crowded, so what is DOMNote for?

| Tool | What it does | Gap that DOMNote fills |
|---|---|---|
| [Chrome DevTools agent context comments](https://developer.chrome.com/blog/devtools-agents-context-comments) (Chrome 159, December 2026) | Comment on an element, request or trace. Several comments can be sent together to a connected agent, which replies and resolves. | Needs an agent connected to that browser. A [community write-up](https://dev.to/arhan_khan/chrome-devtools-agent-comments-point-at-the-bug-instead-of-describing-it-51ch) and Google's own skill file say comments last only until DevTools closes. Lives in developer tools. |
| [Agentation](https://github.com/benjitaylor/agentation) | Toolbar installed in a React app. Copies Markdown, or syncs over MCP. | Must be installed in the project. React 18+ and desktop only. PolyForm Shield licence. |
| [Vibe Annotations](https://chromewebstore.google.com/detail/gkofobaeeepjopdpahbicefmljcmpeof) | Extension with notes, CSS tweaks, screenshots, `.md`/`.html`/`.json` export and an optional MCP server. The closest match. | Public sites are a per-site beta. Its listing describes no completeness check on the agent's work. |
| [React Grab](https://cdn.jsdelivr.net/npm/react-grab@0.1.48/README.md) | Copies one element with its component stack and file location. | One element at a time, no collection of remarks. |
| [Domscribe](https://mcpservers.org/id/servers/patchorbit/domscribe) | Build plugin plus local relay for exact mapping (read from a mirrored copy of its README). | Needs build changes and a running relay. |
| [Cursor's visual editor](https://cursor.com/blog/browser-visual-editor), [Lovable's preview toolbar](https://docs.lovable.dev/features/preview-toolbar) | Select, comment or draw inside that product. | Tied to that product. |

DOMNote's own ground: **notes that build up across pages and days, one brief any agent can read, and a receipt that proves every note was answered.**

## What paid tools provide

| Tool | Listed price | Features worth learning from | In DOMNote |
|---|---|---|---|
| [BugHerd](https://bugherd.com/website-annotation-tool) | from $42 a month, billed yearly | Pins on elements, automatic screenshot, browser, screen size and URL | v1 |
| | | Text edit suggestions | v1 |
| | | Finding similar tasks | v1 as an overlap warning |
| | | Guests with no login, Kanban board, video, session replay, integrations | Later, or not at all |
| [Marker.io](https://marker.io/pricing) | from $39 a month, billed yearly | Console logs with a report | v1, for "Fix" notes |
| | | AI rewriting, titles and translation, MCP, session replay | Not needed: the coding agent reads plain remarks |
| [Pastel](https://usepastel.com/plans) | free for 1 user, Pro $29 a month, billed yearly | Labels, approvals, responsive tester | Accept and reopen, and screen size, in v1 |
| | | Versions, deadlines, guest reviewers | Later |
| [Jam](https://www.jam.dev/pricing) | free tier, Team $14 per creator a month, billed yearly | Recording with console and network details | Error lines in v1, recording later |

Paid tools charge mostly for hosting, guests and team workflow. A solo builder with an AI agent needs the capture and the follow-through, which need no server.

## What users praise and complain about

- **Praise:** pointing beats describing. One [small independent test](https://news.sulat.com/2026/12/24/chrome-devtools-agent-comments/) found comments took about a third of the typing of chat (22 words against 69).
- **Repeated components confuse agents.** In [a review of Agentation](https://habr.com/ru/articles/1000726), selectors may match several places in a large project and generated class names are useless. *Answer: exact source lines, "which one of how many", and the scope question.*
- **Design drift.** A [critique by Builder](https://www.builder.io/blog/cursor-design-mode-visual-editing), a competitor, says agents hardcode values or duplicate components, and that changes break other screen sizes. *Answer: the brief's working rules and the screen-size choice.*
- **Questions get treated as orders.** In the same small test, one model rewrote code in all four runs when it was only asked a question. *Answer: a separate "Ask" kind that forbids code changes.*
- **Pins drift.** A BugHerd [reviewer](https://www.capterra.com/p/224784/BugHerd/reviews/) wrote that a "marker can sometimes point to a wrong location". *Answer: scored re-attachment that prefers "lost" over "wrong".*

## What was tested

Throwaway tests on Node 22 with a headless Chromium 158, React 19.3.1, Next.js 16.5.3 (Turbopack, App Router) and Vite 8.4.6. None of that code is in this repository.

1. **Exact source, Next.js, from inside the page.** Reading React's development data and posting the frames to Next's own dev endpoint gave correct lines for server components:

   | Clicked | Resolved to |
   |---|---|
   | `h1` in a server page | `src/app/page.tsx:8:7` |
   | `h2` in a server component used in a loop | `src/components/Card.tsx:4:7`, used at `src/app/page.tsx:11:11` |
   | `button` in a client component | used at `src/app/page.tsx:12:13`. The endpoint rejects `http` frames, so its own line needs the browser source map, which gave `src/components/BuyButton.tsx:7:5` |
   | `a` rendered by `next/link` | used at `src/app/page.tsx:16:7` |

2. **Exact source, Vite.** Fetching the module's inline source map gave `App.tsx:7:7`, `Card.tsx:4:7`, `BuyButton.tsx:7:5`, plus the call sites.
3. **The library `bippy` 0.7.3** found the Vite and client-component lines but returned unresolved `.next/dev/server/...` paths for server components. That is why DOMNote does its own small resolver.
4. **The toolchain builds together:** WXT 0.21.5, Vite 8.4.6, TypeScript 7.1.2 and Preact 11.3.0 produced a valid Manifest V3 extension with a side panel, a runtime content script and a page script.

### Not tested

- A packaged extension running in a real browser. Playwright's Chromium could not be downloaded in the design environment (`cdn.playwright.dev` was blocked), and the substitute headless build cannot load extensions.
- React 18, webpack-mode Next.js, Vue, Svelte, and Next.js versions other than 16.5.3.
- A real agent following the brief. Milestone 9 covers it.
- Pages on github.com were mostly unreachable through the fetch service, so Agentation's issue list was not read.

## Platform facts the design relies on

- `captureVisibleTab` needs `activeTab` or `<all_urls>`, and allows 2 calls a second ([tabs](https://developer.chrome.com/docs/extensions/reference/api/tabs)).
- `activeTab` is granted by an icon click, a keyboard command or a context-menu item, and lasts while the user stays on that site ([activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)).
- `sidePanel.open()` needs a user gesture, Chrome 116+. `onOpened` and `close()` need 141+ ([sidePanel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)).
- `activeTab`, `scripting`, `sidePanel`, `storage` and `unlimitedStorage` have no listed install warning. `clipboardWrite` and `downloads` do ([permissions](https://developer.chrome.com/docs/extensions/reference/permissions-list)).
- Page scripts calling localhost can trigger a permission prompt ([Local Network Access](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)). An app served from localhost calling itself does not.
- Extensions can be side-loaded for tests only in Playwright's bundled Chromium, not in Chrome or Edge ([Playwright](https://playwright.dev/docs/chrome-extensions)).
- Publishing on the Chrome Web Store needs a developer account and a one-time fee ([register](https://developer.chrome.com/docs/webstore/register)). Loading the extension unpacked needs neither.
- Re-attachment borrows the "try several anchors, then fuzzy match" idea from [Hypothesis](https://web.hypothes.is/blog/fuzzy-anchoring/).
