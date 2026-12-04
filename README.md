# Daytripping — The Living Travel Book

A Hebrew RTL, browser-local travel tool presented as an illustrated book. **The whole app is the book**: there is no toolbar, header or page chrome around it. Chapters are bookmark tabs on the fore-edge, pages turn by swiping, and the turn buttons live on the foot of each page. It installs on a phone like an app (PWA), works offline once opened, plans the route on a vintage map, and exports the whole book as a designed A5 PDF booklet.

## Run

Serve `dist/` with any static web server (for example `python3 -m http.server -d dist`). No build, package installation, API keys or backend are required.

`python3 build-inline.py` writes one self-contained file, `build/daytripping-single-file.html` (not committed), handy for a quick preview. It leaves out the manifest, icons and offline worker, because one file cannot install itself.

### Install as an app (PWA)

Open the site over **https** (or `localhost`) in Chrome/Edge/Safari and choose *Add to Home Screen* / *Install*. `dist/manifest.webmanifest`, `dist/icons/` and `dist/sw.js` make it a standalone app with its own icon. After the first visit the book opens with no connection: `sw.js` keeps the pages and pictures, and keeps the map tiles you have looked at (at most 500; never downloaded in bulk). Route, search and nearby-place requests are never stored. When online, files are fetched fresh first, so an update is not hidden behind an old copy. To publish an update, bump `VERSION` in `sw.js` only if you add or rename files in `SHELL`.

### Android app (APK)

`android/` holds a small native wrapper: one Activity with a full-screen WebView that serves `dist/` from inside the APK (as `https://appassets.androidplatform.net/`, so storage, geolocation and the rest behave as on a hosted site). It adds the things a browser tab gives for free: saving the PDF booklet to the Downloads folder (`AppBridge.java`, via MediaStore), the photo picker (Google Photos appears there as a source when installed — there is no account connection), "צילום עכשיו" (opens the camera app; the picture lands in Pictures/Daytripping and in the book), and the location permission prompt. The back button closes an open dialog first, otherwise leaves the app. `android/build.sh` builds and signs `android/out/daytripping.apk` without Gradle or the Android SDK; the header of the script lists what it needs. The signing key (`android/.keystore`) is created on first build and is **not** committed: keep a copy, because an update only installs over the old version when it is signed with the same key. See `android/README.md`.

Hosting: any static host over https works (GitHub Pages, Netlify, Cloudflare Pages). The repository is public, so so is a Pages site made from it; the family's notes and photos never leave their own browser, only the code and the illustrations are published.

## How it behaves

- **The album is a board you arrange.** Each day has a page: choose a day, then drag stickers, photos, journal notes, free text and list cards wherever you like. Drag to move; drag the corner handle to resize and rotate; pinch with two fingers; with the keyboard use Tab to reach an item, Space/Enter to select it, arrows to move, `+`/`-` to resize, `[`/`]` to turn it, Delete to remove it. A tools row (bigger, smaller, turn, flip, to front, edit, remove) works without dragging. "הוספה" opens: sticker, text (several note styles), a saved list (packing, morning, grocery, pharmacy — you tick the lines to include), and photos/notes from that day. 18 stickers in two packs (the original six, and twelve from *Sticker Expansion 02*), filtered by all / family / journey. The PDF booklet draws each day exactly as arranged.

- **Swipe to turn.** On a touch screen the bending sheet follows the finger from anywhere on the page except form fields. Drag right = next page (Hebrew book), left = previous. Past a third of the way, or on a quick flick, the page settles; otherwise it falls back. Vertical scrolling inside a long page is untouched.
- **Bookmarks.** Seven tabs sit on the left fore-edge in portrait, landscape and desktop. The current chapter is pulled out and darker. On a very short screen (phone held sideways) the tabs scroll.
- **Buttons and keys.** Previous/next sit on the outer foot corners of every page; Left Arrow = next, Right Arrow = previous. The book reopens on the page you left.
- **One page on a phone, a spread when there is room** (width ≥ 900px, height ≥ 560px, landscape). Mouse users can also drag from the paper edge.
- **Quiet turning** (contents page, "על הספר") and the system reduced-motion setting replace the animation with an immediate page change. Swiping still works.
- **Route and map** (chapter "מסלול"). A vintage-toned OpenStreetMap map, drawn on a canvas by `map.js`, with numbered pins, the route as a dotted line (travelled part solid), and the little camper badge for "us" at the current stop. Tap a stop to edit its name or note, move it up/down, drag its pin on the map, place it by tapping the map, or remove it. Add a destination by searching a name (Nominatim) or by tapping the map. The route and times come from OSRM; with no connection a straight-line estimate is drawn and labelled as such. A button asks for the device location once (never stored) and shows the camper at your real position.
- **Suggestions nearby** (second page of the "מסלול" chapter). Pharmacies, supermarkets, cafés, play places and sights along the route (Overpass query around the route line, filtered by the detour slider), shown on the map and as cards with an "add as a stop" button. Opening hours and quality are not checked.
- **PDF booklet** (contents page → "ייצוא ספרון ל־PDF"). Builds an A5 booklet in the browser (`booklet.js`): cover, contents, route with the map, packing and shopping lists, the four recipes, one chapter per day with polaroids, notes and stickers, spare notes pages, back cover; padded to a multiple of four pages. Nothing is uploaded. Each page is one image in the PDF, so text in the file is not selectable or searchable; that is the price of keeping the exact design and Hebrew lettering on every device.

## Source

- `dist/app.js`: pages, data, forms, local persistence, photo import, turning and swipe handling, route planner UI, export flow.
- `dist/geo.js`: distances, route simplification, cheapest-insertion, OSRM / Nominatim / Overpass clients, formatting. Endpoints can be overridden with `window.DT_CONFIG` (`tileUrl`, and `services: {osrm, nominatim, overpass}`) before the scripts load.
- `dist/map.js`: the canvas map (tiles re-inked per pixel into the vintage palette, pins, route, camper, gestures, stills for the page-turn, snapshot for the PDF).
- `dist/booklet.js`: the PDF booklet (layout in millimetres, canvas drawing, a small PDF writer).
- `dist/sw.js`, `dist/manifest.webmanifest`, `dist/icons/`: install and offline.
- `dist/paper.js`: independently curved DOM strips (front/back faces, shadow); `turn()` for button/key navigation and `drag()` for finger-following swipes. See `notes/paper-engine.md`.
- `dist/style.css`: book construction, bookmark tabs, soft-vintage palette, responsive pages, map, local fonts.
- `dist/assets/`: production WebP artwork (colour-softened, see below), a paper-grain tile and locally hosted Hebrew fonts.
- `artwork-originals/`: the untouched full-size PNG originals.
- `tools/soften_artwork.py`: the colour pass applied to the production WebP files.
- `CLAUDE-HANDOFF.md`: approved design direction, current capabilities and limitations.
- `notes/`: illustration prompts, paper-engine notes, font license.
- `build-inline.py`: single-file build.

The digital album shows the first image for each day. The gallery and the PDF booklet retain all imported images. Location is requested only when you tap the location button and is never stored; there is no Google Photos connection. Data remains local to each browser origin.

### Outside services

The map needs the network for tiles, routes, search and nearby places, and uses public OpenStreetMap-based services: `tile.openstreetmap.org`, `router.project-osrm.org` (demo server), `nominatim.openstreetmap.org` and `overpass-api.de`. They are free and rate-limited; the app searches only when you submit a search or ask for suggestions, never while typing, and credits OpenStreetMap on the map. For heavy or commercial use, host or buy your own tile/route/search service and point `DT_CONFIG` at it (the public tile server's usage policy does not allow heavy use).

## Palette

Soft vintage rather than green and orange: warm ivory paper, blue-black ink, dusty blue (actions, progress), dusty rose (accents), sand and lilac (bookmark tabs), a denim-blue cloth cover. The production artwork was given a matching calmer colour pass (vermilion → dusty rose, bright teal/green → slate blue, ochre → sand, lifted blacks); the PNG originals are unchanged.

## Verification

Checked in headless Chromium (Playwright) with touch emulation at 320, 360, 390 and 412px wide, 844×390 (landscape phone), 768×1024, 1024×768 and 1440×900: layout without horizontal overflow, all seven bookmarks, swipe (slow drag, cancel, flick, left/right, vertical scroll, start on a list row, at the covers), curved sheet mid-turn on phone and spread, resize during a turn, checklists and reload persistence, recipe ingredient de-duplication and purchased state, notes → journal → album, note deletion with confirmation, sticker add/remove, photo upload/reload/removal through IndexedDB, quiet mode, blocked-storage warning.

Edition 7 additions: page-turn frame times (median 17 ms at 1× in headless Chromium, a few one-off long frames when a turn starts), map pan/zoom/pin drag/placing/search/suggestions/live location, route recompute and offline fallback, stop add/edit/reorder/remove (including the current and last stop), PDF export on desktop and phone viewports (download, cancel, repeat, large photos, single-file build) with the pages rendered with `pdftoppm` and inspected, service-worker install, offline reload and tile cache cap.

**Not verified:** the live OpenStreetMap, OSRM, Nominatim and Overpass services (the build sandbox cannot reach them; tests use a local tile server and mocked responses, so tile appearance on real map data and the services' real response quirks are untested); a physical phone (touch feel, frame rate, GPS), Safari/iOS (install, PDF download, canvas memory limits), a screen reader, professional print output of the PDF.
