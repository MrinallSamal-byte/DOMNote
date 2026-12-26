# Using DOMNote

## Install

You need Chrome 141 or newer (Edge and Brave built on it work too) and Node 22.12 or newer.

1. Get the code and build it:

   ```bash
   git clone https://github.com/MrinallSamal-byte/DOMNote.git
   cd DOMNote
   npm install
   npm run build
   ```

2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Press **Load unpacked** and choose the folder `.output/chrome-mv3` inside the project.
5. Pin DOMNote to the toolbar so that its icon is always there.

After you pull newer code, run `npm run build` again and press the reload arrow on DOMNote's card.

To note pages opened from a file on your computer, also turn on **Allow access to file URLs** on DOMNote's details page. Such a note keeps only the folder and file name, so open the file yourself before pressing **Go to page**.

## Make notes

1. Open your site and click the DOMNote icon (or press `Alt+N`). The side panel opens. The page works as usual.
2. Hold `Alt+Shift` (`Option+Shift` on a Mac) and click the part you want changed. Let go.
3. Write what should happen and press **Save note**, or `Ctrl`/`Cmd` with `Enter`.
4. Go on, on as many pages and days as you like.

On a site that is not on your own computer, the side panel asks once to **Allow this site**, so that the keys work on every page of it.

| To | Do |
|---|---|
| Pick the box around what you clicked | arrow up (down goes back), or the ↑ ↓ buttons |
| Put several things in one note | **Add more elements**, click them, **Done adding** |
| Note an area | hold the keys and drag |
| Note selected words | select them, then press the keys |
| Rewrite words | hold the keys, double-click them, type, press `Enter` |
| Note the whole page or site | **Page** in the toolbar |
| Note an open menu or tooltip | hold the keys while it is open; `F` also freezes the page until **Unfreeze** |
| Pick without holding keys | **Keep picking** in the toolbar, or turn it on in **Settings** |
| Pick without a mouse | arrow keys move the highlight, `Enter` picks |
| Move the note box | drag it by its title |

Choose **Fix** for something broken (recent errors on your development site go along) and **Ask** for a question that must not change code.

## Try a change before you write it

With one element picked, press **Try changes**. Change its words, text size, colours, spacing, width or height and watch the page. **Show before** compares. The note records the old and new values, so the AI gets them exactly, and the page goes back to how it was when you save or cancel. It is only a preview: nothing on your site changes until the AI changes the code.

## Keys

`Alt+Shift` changes the keyboard language on some computers. If it does on yours, pick `Ctrl+Shift` or `Ctrl+Alt` under **Settings → Picking**. The shortcut that opens DOMNote, `Alt+N`, can be changed at `chrome://extensions/shortcuts`. If you loaded an earlier version, Chrome may keep the old `Alt+Shift+D` until you change it there.

## Hand the notes to your AI

1. In the side panel, press **Make brief**. Check the pictures and leave out any you do not want to send.
2. **Copy for AI** puts the brief on the clipboard. Paste it into an agent that has your site's code. **Save package** makes a zip with the brief and the pictures.
3. When the agent is done, paste its whole reply into **Results**. Anything it left out shows as **Missed**. **Copy … again** gives you a brief once more, for instance a later part of a very long one.
4. Press **Review** and check each change: **Accept** it, or say what is **Still wrong** and make a follow-up brief.

## Exact file and line

On a React or Next.js **development** site (`localhost`, or an address you mark in **Settings**), a note carries the real file and line. Anywhere else it carries search clues such as the visible text and the component names.

## What leaves your computer

Nothing, until you press **Copy for AI**, **Save package** or **Back up**. DOMNote has no server, account or analytics. On development sites only, it asks that same site for its source maps.

Password, payment and one-time-code fields are covered in pictures, and text that looks like a key, a card number or an e-mail address is hidden in the notes. This lowers the risk and cannot remove it, so look at the pictures before you send them. Your own remarks are kept word for word.

## Keep your notes safe

Notes live only in this browser. Removing DOMNote deletes them. **Settings → Back up this project** makes a file that **Import** brings back, also on another computer.

## Limits

- Chrome's own pages, the Web Store and PDFs cannot be noted.
- Inside a frame from another site, a closed shadow root or a canvas, only the outer element can be picked.
- Pictures are taken at the moment you pick. There is none, and the note says why, when the element was moving, hidden or covered, or when Chrome has not let DOMNote onto the page (click the icon there).
- **Try changes** is for one element. A page whose own code redraws it may paint over the preview.
- DOMNote cannot change a site you do not have the code for, and neither can an AI.
