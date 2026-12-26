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

1. Open your site and click the DOMNote icon (or press `Alt+Shift+D`). The side panel opens and picking starts.
2. Click the part you want changed. Write what should happen and press **Save note**, or `Ctrl`/`Cmd` with `Enter`.
3. Go on, on as many pages and days as you like.

| To | Do |
|---|---|
| Pick the box around what you clicked | arrow up (down goes back), or the ↑ ↓ buttons |
| Pick several things | Shift-click |
| Rewrite words | double-click them, type, press `Enter` |
| Note selected words | press `T`, then select |
| Note an area | press `A`, then drag |
| Note the whole page or site | press `P` |
| Use the page normally, to open a menu | hold `Alt`, or press **Done** |
| Hold a menu or tooltip open | `Alt+Shift+F` freezes the page, again releases it |
| Pick without a mouse | arrow keys move the highlight, `Enter` picks |

Choose **Fix** for something broken (recent errors on your development site go along) and **Ask** for a question that must not change code.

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
- Pictures need the click on the icon on that site. A tab that DOMNote opened for you may have none.
- DOMNote cannot change a site you do not have the code for, and neither can an AI.
