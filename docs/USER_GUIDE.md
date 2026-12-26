# Using DOMNote

- [Install](#install) and [update without losing notes](#update-without-losing-notes)
- [Make notes](#make-notes)
- [Hand them to your AI](#hand-the-notes-to-your-ai) and [check its work](#check-the-work)
- [When something does not work](#when-something-does-not-work)

## Install

You need Chrome 141 or newer. Edge and Brave built on it can load it the same way, but it has not been tried in them.

1. Unzip `domnote-extension-0.3.0.zip` into a folder that will stay where it is, such as `Documents/domnote`.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Press **Load unpacked** and choose that folder. It is the one with `manifest.json` in it.
4. Press the puzzle piece in Chrome's toolbar and pin DOMNote, so that its icon is always there.

To build it yourself you need Node 22.12 or newer: `npm install`, then `npm run build`. The folder to load is `.output/chrome-mv3`.

To note pages opened from a file on your computer, also turn on **Allow access to file URLs** on DOMNote's details page. Such a note keeps only the folder and file name, so open the file yourself before pressing **Show on page**.

## Update without losing notes

1. Open the side panel, then **Settings → Back up this project** for each project. This is only to be safe.
2. Unzip the new version **into the same folder**, replacing what is there.
3. Open `chrome://extensions` and press the round arrow on DOMNote's card.
4. Reload the pages you have open.

Do not press **Remove**: that deletes the notes. Do not load the new version from another folder either. Chrome would treat it as another extension with no notes in it. If that has happened, go back to the old folder, back up, and import the file into the new one.

## Make notes

1. Open your site and click the DOMNote icon, or press `Alt+N`. The side panel opens and a small bar shows on the page. The page works as usual.
2. Hold `Alt+Shift` (`Option+Shift` on a Mac). The bar turns blue and the part under the mouse is outlined. Click the one you want changed and let go of the keys.
3. Look at the small picture in the note box. If it is not what you meant, pick a bigger or smaller box in the row under the name, such as **Section › Card › Button**.
4. Write what should happen and press **Save note**, or `Ctrl`/`Cmd` with `Enter`. **Undo** takes it back.
5. Go on, on as many pages and days as you like.

On a site that is not on your own computer, the side panel asks once to **Allow this site**, so that the keys work on every page of it.

| To | Do |
|---|---|
| Put several things in one note | **Add another part**, click them, **Done adding** |
| Note an area | hold the keys and drag |
| Note some words | select them, then hold the keys and click them |
| Rewrite words | hold the keys, double-click them, type, press `Enter` |
| Note the whole page or site | the page button in the bar |
| Note an open menu or tooltip | hold the keys while it is open; `F` also freezes the page until **Unfreeze** |
| Pick without holding keys | the target button in the bar (**Keep picking**), or turn it on in **Settings** |
| Pick without a mouse | hold the keys, move the highlight with the arrow keys, press `Enter` |
| Move the bar or the note box | drag the bar by its icon, the note box by its title |

Choose **Fix** for something broken (recent errors on your development site go along) and **Ask** for a question that must not change code.

### Try a change before you write it

With one part picked, press **Try changes**. Change its words, text size, colours, spacing, width or height and watch the page. **Show before** compares. The note records the old and new values, so the AI gets them exactly, and the page goes back to how it was when you save or cancel. It is only a preview: nothing on your site changes until the AI changes the code.

### Change or delete a note

Open it in the side panel and type. A deleted note comes back with **Undo**, or for a week from **Settings → Deleted notes**. After that it is erased, and only its number stays taken.

## Hand the notes to your AI

1. In the side panel, press **Make brief**. Untick what should wait.
2. **Copy for AI** puts the brief on the clipboard. Paste it into an agent that has your site's code, such as Claude Code, Cursor or Codex.
3. If the pictures matter, press **Save package** instead. It makes a zip with the brief and the pictures. Look at each picture first and untick any you do not want to send.

To send one note at once, open it and press **Send only this**.

On a React or Next.js **development** site (`localhost`, or an address you mark in **Settings**), a note carries the real file and line. Anywhere else it carries search clues such as the visible text and the component names.

## Check the work

1. When the agent is done, copy its whole reply and paste it under **Check**. Anything it left out shows as **Missed**.
2. Press **Review** and look at each change on the page: **Accept** it, or say what is **Still wrong**.
3. **Make follow-up brief** sends only what is left.

If the agent forgot its answer block, press **Mark by hand**.

## When something does not work

| You see | Do |
|---|---|
| Nothing happens when you hold the keys | Click the DOMNote icon on that page once. Pages that were open before an update need a reload. |
| `Alt+Shift` changes your keyboard language | Choose other keys in **Settings → Picking**. |
| `Alt+N` does nothing | Another program or extension uses it. Change it at `chrome://extensions/shortcuts`. |
| A note has no picture | It says why. Open it and press **Show on page** to take one. |
| A pin with a warning sign | The page has changed and DOMNote is not sure of the place. Press the pin and say whether it is right, or pick again. |
| "Reload this page" | DOMNote was updated while the page was open. |

## What leaves your computer

Nothing, until you copy a brief, save a package or make a backup. The whole answer is in [PRIVACY.md](../PRIVACY.md).

Password, payment and one-time-code fields are covered in pictures, and text that looks like a key, a card number or an e-mail address is hidden in the notes. This lowers the risk and cannot remove it, so look at the pictures before you send them. Your own remarks are kept word for word.

## Keep your notes safe

Notes live only in this browser. Removing DOMNote deletes them. **Settings → Back up this project** makes a file that **Import a project file** brings back, also on another computer.

## Limits

- Chrome's own pages, the Web Store and PDFs cannot be noted.
- Inside a frame from another site, a closed shadow root or a canvas, only the outer part can be picked.
- There is no picture, and the note says why, when the part was moving, hidden or covered, or when Chrome has not let DOMNote onto the page (click the icon there).
- An address is kept without the values after its question mark, because they can hold secrets. **Show on page** may then open such a page without its search or filter.
- **Try changes** is for one part. A page whose own code redraws it may paint over the preview.
- DOMNote cannot change a site you do not have the code for, and neither can an AI.
