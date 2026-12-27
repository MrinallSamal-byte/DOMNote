# Privacy

Last changed: 27 December 2026, for version 0.4.0.

**DOMNote sends nothing to its maker or to anyone else.** It has no server, no account, no analytics and no advertising. What you note stays in your browser until you copy it or save it yourself.

## What is kept, and where

When you pick a part of a page, DOMNote keeps in this browser's own storage:

- your remark
- the address and title of the page, without the values after the question mark
- what identifies the part: its words, its cleaned HTML, its styles, its size and place
- a picture of that part of the window
- on development sites, the file and line of the code, and recent errors for a Fix note
- your settings

It does this only on pages where you have switched it on, and for the parts you pick. While you type, the unsaved note is kept too, so that a reload does not lose it.

It never reads what is typed into fields, cookies, the page's own storage or your browsing history. Password, payment and one-time-code fields are covered in pictures. Text that looks like a key, a card number or an e-mail address is replaced by `[hidden]`. This cannot catch everything, so look before you share.

## What leaves the browser

Only what you send out yourself:

- **Copy for AI** puts the text of the notes on your clipboard.
- **Send pictures too** and **Back up this project** save a file to your downloads, with the pictures.

Where you paste or send that is your choice, and the rules of that service then apply.

On your own development sites, DOMNote asks that same site for its source maps to find the line of code. It makes no other request.

## How long it is kept

Until you delete it. A deleted note can be brought back for a week, and is then erased. **Settings → Delete project** erases a project at once. Removing DOMNote from Chrome erases everything.

## What it may do in Chrome, and why

| Permission | Why |
|---|---|
| `activeTab`, `scripting` | To show its bar and take a picture on the page where you click its icon |
| `sidePanel` | The list of notes beside the page |
| `storage`, `unlimitedStorage` | To keep notes and pictures in this browser |
| `localhost` and `127.0.0.1` | To work on sites you are building on your own computer |
| Another site, only if you press **Allow this site** | So that the keys work on every page of it. You can take it back in Settings |

## Limited use

The use of information received from Chrome APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements. It is used only to give you the features above. It is not sold, not used for advertising or credit decisions, and no person reads it.

## Questions

Open an issue at <https://github.com/MrinallSamal-byte/DOMNote/issues>.
