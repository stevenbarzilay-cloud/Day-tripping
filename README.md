# Daytripping — The Living Travel Book

A Hebrew RTL, browser-local travel tool presented as a twenty-page illustrated book.

## Run

Serve `dist/` with a static web server. No build, package installation, remote scripts, API keys, or backend are required. The Site hosting configuration uses the same directory.

## Source

- `dist/app.js`: actual pages, data, forms, local persistence and photo import.
- `dist/paper.js`: independently curved DOM strips, front/back faces and shadow.
- `dist/style.css`: book construction, responsive pages, print rules and local fonts.
- `dist/assets/`: production WebP artwork and locally hosted Hebrew fonts.
- `artwork-originals/`: the full PNG illustration originals for further design work.
- `CLAUDE-HANDOFF.md`: approved design direction, exact current capabilities and limitations.
- `notes/illustration-prompts.md`: original generation prompts and atlas mapping.
- `build-inline.py`: prepares the matching self-contained conversation preview.

The current digital album shows the first image for each day. The gallery and browser-print view retain all imported images. Routes and proximity alerts are illustrative; no real location or Google Photos connection is active. Data remains local to each browser origin.

## Verification

Browser checks at desktop and 390px mobile width covered layout, curved front/back page rendering, chapter navigation, recipe portions and deduplication, note drafts and album inclusion, explicit sticker add/remove, photo upload, IndexedDB persistence after reload, and removal of the test photo. Browser errors from the environment's extension were unrelated to the app. No physical Android device, background GPS, or professional print export was tested.

## Artwork and typography

The scenic, food and souvenir artwork is newly generated raster illustration. It is not a photograph of the family, a factual depiction of the accommodation, or editable SVG. Fonts are subsetted Noto Hebrew; their license is included under `notes/font-license.txt`.
