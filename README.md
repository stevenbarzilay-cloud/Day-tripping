# Daytripping — The Living Travel Book

A Hebrew RTL, browser-local travel tool presented as a twenty-page illustrated book. **The whole app is the book**: there is no toolbar, header or page chrome around it. Chapters are bookmark tabs on the fore-edge, pages turn by swiping, and the turn buttons live on the foot of each page.

## Run

Serve `dist/` with any static web server (for example `python3 -m http.server -d dist`). No build, package installation, remote scripts, API keys or backend are required.

`python3 build-inline.py` writes one self-contained file, `build/daytripping-single-file.html` (not committed), handy for a quick preview on a phone.

## How it behaves

- **Swipe to turn.** On a touch screen the bending sheet follows the finger from anywhere on the page except form fields. Drag right = next page (Hebrew book), left = previous. Past a third of the way, or on a quick flick, the page settles; otherwise it falls back. Vertical scrolling inside a long page is untouched.
- **Bookmarks.** Seven tabs sit on the left fore-edge in portrait, landscape and desktop. The current chapter is pulled out and darker. On a very short screen (phone held sideways) the tabs scroll.
- **Buttons and keys.** Previous/next sit on the outer foot corners of every page; Left Arrow = next, Right Arrow = previous. The book reopens on the page you left.
- **One page on a phone, a spread when there is room** (width ≥ 900px, height ≥ 560px, landscape). Mouse users can also drag from the paper edge.
- **Quiet turning** (contents page, "על הספר") and the system reduced-motion setting replace the animation with an immediate page change. Swiping still works.

## Source

- `dist/app.js`: pages, data, forms, local persistence, photo import, turning and swipe handling.
- `dist/paper.js`: independently curved DOM strips (front/back faces, shadow); `turn()` for button/key navigation and `drag()` for finger-following swipes. See `notes/paper-engine.md`.
- `dist/style.css`: book construction, bookmark tabs, soft-vintage palette, responsive pages, print rules, local fonts.
- `dist/assets/`: production WebP artwork (colour-softened, see below), a paper-grain tile and locally hosted Hebrew fonts.
- `artwork-originals/`: the untouched full-size PNG originals.
- `tools/soften_artwork.py`: the colour pass applied to the production WebP files.
- `CLAUDE-HANDOFF.md`: approved design direction, current capabilities and limitations.
- `notes/`: illustration prompts, paper-engine notes, font license.
- `build-inline.py`: single-file build.

The digital album shows the first image for each day. The gallery and browser-print view retain all imported images. Routes and proximity alerts are illustrative; no real location or Google Photos connection is active. Data remains local to each browser origin.

## Palette

Soft vintage rather than green and orange: warm ivory paper, blue-black ink, dusty blue (actions, progress), dusty rose (accents), sand and lilac (bookmark tabs), a denim-blue cloth cover. The production artwork was given a matching calmer colour pass (vermilion → dusty rose, bright teal/green → slate blue, ochre → sand, lifted blacks); the PNG originals are unchanged.

## Verification

Checked in headless Chromium with touch emulation at 320, 360, 390 and 412px wide, 844×390 (landscape phone), 768×1024, 1024×768 and 1440×900: layout without horizontal overflow, all seven bookmarks, swipe (slow drag, cancel, flick, left/right, vertical scroll, start on a list row, at the covers), curved sheet mid-turn on phone and spread, resize during a turn, checklists and reload persistence, recipe ingredient de-duplication and purchased state, notes → journal → album, note deletion with confirmation, sticker add/remove, photo upload/reload/removal through IndexedDB, quiet mode, blocked-storage warning, and a print-to-PDF of the print view. Not tested: a physical phone, real touch-pressure scrolling feel, Safari, a screen reader, professional print output.
