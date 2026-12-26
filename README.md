# DOMNote

**Point at anything on your website, write what should change, and hand every note to your AI coding agent in one go.**

DOMNote is a browser extension for people who build websites with AI. You walk through your site, click the parts you want changed and type a short remark on each. The notes collect across pages and across days. When you are ready, DOMNote turns all of them into one numbered **brief** that you paste into any AI agent that already has your website's code. The brief tells the agent which file and line each note is about, and makes it answer for every number, so nothing is quietly skipped.

> **Status: design finished, not built yet.** This repository holds the design and the build plan. No code exists so far.

## How it works

1. Open your site and click the DOMNote icon.
2. Click a part of the page and write a remark, such as "make this button bigger on phones". Repeat on as many pages and days as you like.
3. Press **Copy for AI**, or save a package that includes the screenshots.
4. Paste it into your agent (Claude Code, Codex, Cursor or any other that has the code).
5. Paste the agent's closing checklist back into DOMNote. It shows what was done, what was not, and what was missed.
6. Look at each change on the page. Accept it, or reopen it, and make a follow-up brief for what is left.

## What makes it different

- **Nothing gets lost.** Every note has a number, the brief states the total, and missing answers are flagged.
- **Exact places in the code.** On a React or Next.js development site, a note carries the real file and line, including server components. Elsewhere it carries ranked search clues.
- **It asks "just this one, or all like it?"** when the same component appears several times.
- **No account, server, API key or cost.** Notes stay in your browser until you copy or save them.

## Sites whose code you do not have

You can still take notes and export them. DOMNote cannot change such a site, and neither can an AI. Only someone who has the source code can act on the brief.

## Documents

| Document | What it holds |
|---|---|
| [docs/DESIGN.md](docs/DESIGN.md) | Product decisions, architecture, data model, screens, edge cases, privacy and security |
| [docs/BRIEF_FORMAT.md](docs/BRIEF_FORMAT.md) | The exact format of the brief and of the agent's reply |
| [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md) | Ordered milestones with acceptance checks and tests |
| [docs/RESEARCH.md](docs/RESEARCH.md) | What similar free and paid tools do, what was tested, and sources |
| [CLAUDE.md](CLAUDE.md) | Rules for whoever builds this |

No licence has been chosen yet.
