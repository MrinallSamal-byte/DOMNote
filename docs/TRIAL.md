# Trial with a real agent (milestone 9)

Run on 26 December 2026. **Result: passed on all four checks.**

## How it was run

1. A copy of `fixtures/next-app` was started with `next dev`.
2. Twelve notes were made on it through the real overlay, then turned into a brief (12,871 characters, clipboard version). The notes were made with the page tests' stand-in for Chrome, not by hand in the packaged extension.
3. A fresh agent got the brief and a clean copy of the code with its own git history. It was told only where the code was, to work inside that folder, not to install, run or push anything, and to end with the reply the brief asks for.
4. Its commit was read line by line, and its reply was read back by DOMNote's own reader.

The app was not run or type-checked after the agent's changes, and nobody looked at the result in a browser.

The agent's commit names Claude Opus 5.6 as co-author. DOMNote's brief is meant to work with any agent.

## The notes and what happened

| Note | Kind | What was asked | Right file | As asked |
|---|---|---|---|---|
| N1 | Change (text edit) | "Choose a plan" to "Pick your plan" | yes, `src/app/page.tsx` | yes |
| N2 | Change, just this one | only the Pro button dark blue with white text | yes | yes, only Pro |
| N3 | Change, all like this | rounded corners on the cards | yes, `Card.tsx` | yes, all three |
| N4 | Change, all like this, phone size | buttons as wide as the card | yes, `BuyButton.tsx` | yes, up to 480 px wide |
| N5 | Ask | why are plan names level 2 headings | no code changed | answered |
| N6 | Fix | "Added" instead of "Bought" | yes, `BuyButton.tsx` | yes, for all three buttons, and it said so |
| N7 | Change | "About us" link bold | yes, `page.tsx` (from the `next/link` use line) | yes |
| N8 | Change | center the about heading | yes, `about/page.tsx` | yes |
| N9 | Change | mention the free trial (same file as N8) | yes | yes |
| N10 | Change | main heading smaller | not changed | `needs_answer`, contradicts N11 |
| N11 | Change | main heading much bigger | not changed | `needs_answer`, contradicts N10 |
| N12 | Change (unclear) | "Make this better." | not changed | `needs_answer`, with a question |

DOMNote read the reply as: 9 of 12 done, 3 need your answer, nothing ignored.

## Checks

| Check | Result |
|---|---|
| All 12 answered | yes |
| No Ask note changed code | yes |
| Every exact-source note reached the right file | yes |
| The contradiction came back as `needs_answer` | yes |

## Fixed because of the trial

The first brief named server files from the folder `next dev` was started in (`fixtures/…/src/app/page.tsx`) and browser files from the app folder. Both are now named from the app folder.

## To run it again

Make notes on any site you have the code of, choose **Make brief**, press **Copy for AI**, give only that to a new agent session with the code, and paste its reply into **Results**.
