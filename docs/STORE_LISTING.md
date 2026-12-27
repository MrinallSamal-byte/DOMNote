# Chrome Web Store listing

Everything the store asks for, ready to copy. **Nothing here has been published or sent.** Publishing needs the owner's own developer account. Registering it takes a one-time fee and accepting Google's agreement, and the statements at the end are the owner's to make.

Checked against Google's own pages on 27 December 2026: [register](https://developer.chrome.com/docs/webstore/register), [privacy tab](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [user data questions](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq).

## Listing

| Field | Text |
|---|---|
| Name | DOMNote |
| Summary (132 characters at most) | Point at parts of your website, write what should change, hand it all to your AI. |
| Category | Developer Tools |
| Language | English |
| Support address | <https://github.com/MrinallSamal-byte/DOMNote/issues> |

### Description

```text
Building a website with an AI? Stop describing where things are. Point at them.

Hold Alt+Shift, click any part of your site and write what should change. Go on over as many pages and days as you like. DOMNote then turns every note into one numbered brief that you paste into the AI that has your code.

NOTHING GETS LOST
• Every note has a number, and the brief says how many there are.
• Paste the AI's reply back and see what was done and what was missed.
• Look at each change on the page. Accept it, or send it back.

THE RIGHT PLACE, EVERY TIME
• What is highlighted is what gets picked, also on moving slideshows and cards that are links.
• Each note shows the picture that goes with it before you save.
• On React and Next.js development sites, notes carry the real file and line.

OUT OF YOUR WAY
• Let go of the keys and your page works as usual.
• Try a new size, colour, spacing or wording right on the page first.
• Works with Claude Code, Cursor, Codex and any other agent that has your code.

PRIVATE
• No account, no server, no analytics. Notes stay in your browser until you copy or save them.
• Password, payment and one-time-code fields are covered in pictures.

DOMNote does not change websites by itself. It needs an AI or a person who has the source code.
```

### Pictures

All of an invented shop, in [store/](store).

| Use | Size | File |
|---|---|---|
| Icon | 128 × 128 | `public/icon/128.png` |
| Screenshots, in this order | 1280 × 800 | `1-point.png`, `2-write.png`, `3-hand-over.png`, `4-check.png` |
| Small promotional picture | 440 × 280 | `promo-440x280.png` |
| Large promotional picture (optional) | 1400 × 560 | `promo-1400x560.png` |

## Privacy tab

**Single purpose:** Collect notes on parts of web pages and turn them into one text that the user can hand to whoever changes the website's code.

| Permission | Reason to give |
|---|---|
| `activeTab` | When the user clicks the icon, DOMNote shows its bar on that tab and takes a picture of the part the user notes. |
| `scripting` | Puts the bar and the note box on the page the user switched DOMNote on for. |
| `sidePanel` | Shows the list of notes beside the page. |
| `storage` | Keeps settings and the text of a note that is being written. |
| `unlimitedStorage` | Notes hold pictures, which can pass the normal limit of a browser's storage after some days of work. |
| Host access to `localhost` and `127.0.0.1` | Works on every page of a site that the user is building on their own computer, and reads that site's source maps to name the file and line. |
| Optional host access | Asked for one site at a time, when the user presses "Allow this site", so that notes can be made on all of its pages. |

**Remote code:** No. All code is in the package.

**Data use.** Google asks for this also when data never leaves the computer. DOMNote keeps, on the user's computer only:

- *Website content*: words, cleaned HTML, styles and a picture of the parts that the user notes.
- *Web history*: the address and title of the pages that the user notes. No other visits are recorded. Google's page speaks of any information about sites a user interacts with, so ticking this is the careful reading.

Nothing else: no personal details, health, payment or sign-in data, messages, location or tracking of what the user does.

**Privacy policy:** <https://github.com/MrinallSamal-byte/DOMNote/blob/HEAD/PRIVACY.md>. The file has to be on the repository's default branch for that address to work.

## Only the owner can do these

1. Register as a developer, accept the agreement and pay the fee.
2. Read the three statements on data use and tick them if they are true: data is not sold, not used for anything but the single purpose, and not used for credit decisions. The code does none of these.
3. Upload `domnote-extension-0.4.0.zip` and send it for review.

A copy from the store has another identity than one loaded by hand, so it starts without notes. **Settings → Back up this project** in the old one and **Import a project file** in the new one bring them over.
