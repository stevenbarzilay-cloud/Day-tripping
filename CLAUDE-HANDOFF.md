# Daytripping — The Living Book Edition

> **App 3.0 (newest, section 17 at the end).** The app is now a travel journal whose product is a printed album: a shelf of books (one per trip), chapters instead of fixed days, places saved on a map (no navigation, route or nearby suggestions any more), moments, the food we ate, photos sorted into chapters by the day they were taken with an automatic choice and a tray, cover designs, and printing in A5/A4 as a home booklet or with bleed for a print shop. Where earlier sections describe the route map, live navigation, nearby places or the cookbook, section 17 supersedes them.

> **App 2.1 (section 16).** The album has as many pages per day as needed, laid out automatically in a choice of looks, with an organizer to move photos between pages. Sections 14–15 describe the album as one board per day; section 16 supersedes that.

> **Edition 7 update (newest, read section 13 at the end).** Adds the vintage route map with editable stops and nearby suggestions, a smoother page turn, a designed PDF booklet export that replaces the print view, and PWA install/offline. Where this document or Edition 6 mention a *print view* or *browser print*, that is now the PDF export. Where section "Deliberate boundaries" says there is no real route, location or business search, section 13 supersedes it.
>
> **Edition 6 update.** The latest direction from the owner supersedes the parts of this document that describe an app *around* the book:
>
> 1. **The whole app is the book.** No masthead, intro headline, chapter strip, pagination bar or footer outside the pages. Identity lives on the cover; utilities (quiet turning, print, save status) live on the contents page under "על הספר".
> 2. **Page turning is by swipe**, and the sheet follows the finger (`DaytrippingPaper.drag`). Buttons (inside each page's foot) and arrow keys remain as the explicit alternative. Swipes begin anywhere on the page except form fields; vertical scrolling is left to the browser.
> 3. **Chapters are bookmark tabs on the fore-edge**, kept in portrait (they are not collapsed into a button grid on a phone). The current tab is pulled out and darker.
> 4. **Palette: soft vintage, not green and orange.** Ivory paper, blue-black ink, dusty blue, dusty rose, sand and lilac; denim-blue cloth cover. The artwork received a matching colour pass (`tools/soften_artwork.py`); originals untouched.
>
> Where section 4 below says "persistent chapter switcher outside the changing page content" the bookmarks satisfy it: they sit beside the stage and never turn with the pages. Where it says "provide explicit previous/next controls", they are the foot buttons. The book now opens on the last page read (default: the cover) instead of always on the cookbook. Section 11 describes Edition v5 as it was; Edition 6 changes are listed at the end of this file.

## Handoff purpose

Continue the existing Daytripping project. This document replaces the earlier illustration and page-turn direction; it does not remove the trip-planning features. Preserve the implementation and the user's data when applying it.

The user's latest feedback is clear: the previous small geometric illustrations did not meet the desired quality, and the cookbook should feel like a real three-dimensional book. Apply that physical-book language throughout the application while keeping the app easy to operate on a phone.

**Brand:** Daytripping.  
**Language:** Hebrew, RTL.  
**Audience:** A family using the app before, during, and after a short trip.  
**Established direction:** Retro Road Trip + Independent Editorial; mixed scrapbook/photo book.  
**Illustrative references:** Mid-century matchbook illustration, Saul Bass's cut-paper composition, travel ephemera, and carefully printed editorial books.

## 1. Product idea

Daytripping is one coherent travel book whose chapters are useful tools:

- Overview and preparation.
- Packing and shopping lists.
- Itinerary and contextual reminders.
- The trip cookbook.
- Notes and small memories.
- Photo intake.
- The final scrapbook album.

Treat the book as a navigation and composition system, not a decorative frame around an unrelated dashboard. Every chapter should feel related through paper, binding, typography, color, illustration, and physical transitions. The user must still be able to find a shopping item and complete it immediately.

Do not make routine actions trigger a theatrical page turn. Completing an item, entering text, changing a quantity, or adding a sticker should be direct. Use the book turn for changes of page, recipe, and chapter.

## 2. Illustration quality

Use the supplied new high-resolution illustrations as the visual foundation. Keep their native source assets and record their role in the project. Do not recreate them as a handful of basic SVG polygons.

The illustrations should have:

- Purposeful composition, visual rhythm, and recognizable narrative subjects.
- Convincing cut-paper edges, hand-cut or linocut details, and controlled print texture.
- A limited, intentional palette with rich relationships between warm paper, dark ink, vermilion, mustard, and muted teal.
- Strong silhouettes, but enough internal detail to reward viewing at full size.
- Consistent treatment of landscapes, food, weather, and travel objects.
- Clear space for typeset UI and captions, rather than text painted into the illustration.

Use large, editorial placements. Give a single scene room to breathe; do not wallpaper every panel with small stickers. The landscape can establish the book's world, and the cookbook still life can introduce the food chapter. Images must not carry information that only a screen reader or text alternative can convey.

Functional icons have a separate role. They should be restrained, legible, labeled, and consistent. Do not ask the decorative illustration system to serve as a tiny navigation icon set.

Avoid generic emoji, inflated clip art, shiny gradients, random roughness, excessive paper grain, and repeating the same landscape on every page. Do not describe generated art as hand-painted or commissioned by a human illustrator.

## 3. Physical book behavior

Build one shared page-turn engine that can be used by every chapter and by the cookbook and album.

The intended effect includes:

- A book cover with a clear spine and visible page block.
- Subtle page thickness and a consistent light direction.
- A bending sheet with changing curvature during the turn.
- A visible back of the turning sheet and the correct incoming page below it.
- Contact shadows near the binding and a moving cast shadow beneath the lifted sheet.
- A gentle settling motion at the end without bouncing or repeated movement.

A rigid rectangle rotated with `rotateY()` is insufficient. A segmented DOM sheet or a subdivided mesh is acceptable if it convincingly bends, remains readable at rest, and runs reliably on a phone.

Prefer one accurate, dependable effect to a more complicated effect that shows gaps, mirrors text, flashes an empty page, or drops input. If the implementation uses a practical approximation, describe it accurately as a curved-sheet page-turn effect rather than a full physical paper simulation.

### Reading direction and continuity

- Preserve Hebrew reading order in both layout and focus order.
- A forward turn in an RTL spread lifts the left leaf and moves it toward the right.
- Do not mirror the typeset page contents when showing the sheet's back.
- Never show the outgoing page again as though it were the incoming page.
- Clean up animation snapshots immediately after the new live page is committed.
- Animation clones must be hidden from assistive technology and contain no reachable duplicate controls.
- A chapter jump may use one purposeful turn; do not force the user to wait through every intermediate page.

## 4. Mobile interaction

The phone is the primary usage context.

Show a readable single-page view at narrow widths and an open spread when enough width is available. Do not squeeze a desktop spread into a phone by shrinking text. Preserve the selected chapter and reading position across responsive changes.

Use at least 16px for normal body text and form fields. Keep important labels comfortably readable and touch controls approximately 44px or larger. Maintain appropriate contrast on textured or colored paper.

Always provide explicit previous/next controls. Swiping is an additional interaction, never the only one. Begin a page gesture only on the paper edge or an unoccupied paper area. Ignore gestures that begin on:

- Buttons, links, checkboxes, selects, inputs, or textareas.
- A scrollable list or long recipe.
- A photo viewer or editing control.
- A sticker manipulation surface.

Distinguish a horizontal page gesture from ordinary vertical scrolling. Do not prevent the page from scrolling merely because the finger touched the book. Avoid automatic page turning, continuous animation, and motion triggered by typing.

Respect `prefers-reduced-motion`. Provide an instantaneous page change or a minimal non-spatial transition when it is active. If a manual motion preference is offered, preserve that choice locally.

## 5. Navigation and page layouts

Keep one persistent, plainly labeled chapter switcher outside the changing page content. The active chapter and current page should be clear. Keep utility actions visible rather than burying them under decorative page corners.

Use a varied but related family of page layouts:

- **Overview:** An editorial opening spread with one major illustration and the next useful action.
- **Lists:** Quiet paper, stable checkboxes, progress, and clear grouping.
- **Route:** A vertical journey with stop details and a separately labeled reminder area.
- **Recipes:** A designed cookbook spread with food illustration, servings, time, ingredients, and preparation.
- **Notes:** A writable field-note page with dates and actual user text.
- **Gallery:** A clear photo contact sheet and upload action.
- **Album:** Richly composed keepsake pages combining photos, quotes, and travel ephemera.

Do not repeat the same card layout or full-bleed illustration throughout the book. Balance dense utility pages with visually spacious editorial openings.

## 6. Cookbook requirements

The cookbook is a central demonstration of the new interaction quality.

Keep these sample recipes from the trip:

- פסטה שמנת, שום ופטריות
- לחם שום וסלט אבוקדו
- פנקייקים של בוקר
- שוקו חם בבקתה

The household is vegetarian; avoid onion and allow garlic. Recipes should suit basic cabin equipment such as a stove, pot, and pan. Use useful quantities and complete preparation instructions rather than decorative recipe titles.

Ingredients must add to the shopping list without creating exact duplicates. Give a truthful result such as “נוספו 3 מצרכים” or “המצרכים כבר ברשימה”. Do not reset items already marked as purchased simply because a recipe was reopened.

Turning to another recipe must preserve any unrelated checklist, notes, or gallery state. Recipe text must remain readable at larger text sizes. Long instructions must not be silently clipped by the fixed proportions of a book page.

## 7. Selection, completion, and deletion

The previous checkmark behavior confused the user. Separate these meanings everywhere.

### Checklists

A checkbox means completion only. Use a visible status such as “מוכן”, “נקנה”, or “להשלים”. Unchecking restores the pending state; it must not delete the item.

### Album stickers

Show the target page before editing it. Each decorative asset must use explicit actions:

- “הוספה לעמוד” before it is applied.
- “נוסף לעמוד” as the selected state.
- “הסרה מהעמוד” as the removal action.

Removing an instance from a page must not delete the asset from the symbol collection. Support multiple stickers per page. Keep a clear view of the currently applied items. Do not rely on color or an unexplained tick alone.

### User content

Label destructive actions with the object: “מחיקת הפתק” or “הסרת התמונה”. Prefer an undo opportunity for deletion. Do not use the same ambiguous symbol for selection, completion, closing, and removal.

## 8. State and truthful integration boundaries

Retain data already entered by the user. Avoid replacing the entire live page during text entry; preserve draft values and focus when a local control changes. Save checklist state, preferences, and notes locally where supported. Store photo blobs in IndexedDB when implemented, and report save failures visibly rather than silently discarding them.

Use supplied trip context where needed:

1. The family home.
2. Itzik's house, where the dog stays.
3. Hummus lunch in Ramat Yishai.
4. The cabin in Qela Alon.

Keep the distinction between the current prototype and future integrations explicit:

| Area | Honest prototype treatment | Future integrated behavior |
| --- | --- | --- |
| Route progress | A clearly labeled simulation controlled by the user | Real route and position from a permitted provider |
| Nearby shopping | Example reminders based on unfinished list items | Actual businesses, opening hours, route detour, and proximity |
| Child activities | Example preference-based suggestions | Sourced nearby activities with relevant age, weather, and hours |
| Gallery | Local file selection | An explicitly authorized photo-selection integration |
| Google Photos | No fake connected state | Use the supported current Google Photos selection flow after checking official documentation |
| Printing | A real print view if implemented, with limitations stated | A fully specified print export with appropriate image resolution, margins, and page order |

Do not fabricate businesses, travel times, opening hours, weather, current GPS coordinates, or completed API connections. If a schematic route is shown, label it as schematic. Do not request real location or account access merely to make the visual prototype appear more advanced.

## 9. Album and printing

The scrapbook should feel like a designed family publication, using varied photo layouts and a coherent system of matchbook-style covers, labels, tickets, stamps, and illustrations.

Use real uploaded photos when available. If example artwork stands in for a photograph, label it as illustration or a photo placeholder. Never imply it depicts a real family memory.

Notes must transfer into the correct day or section. Do not drop text because it does not fit in a decorative frame. Use overflow pages, a deliberate continuation layout, or an explicit user editing control.

If providing a print view:

- Include full content, not the viewport's clipped or scrollable portion.
- Exclude navigation, buttons, animated shadows, and temporary empty slots.
- Preserve page order in RTL.
- Avoid splitting a photo or caption across pages.
- Distinguish a home-print PDF from a professional press-ready book.

Do not claim CMYK, a particular physical resolution, bleed compliance, or print-shop readiness unless those properties have actually been generated and checked.

## 10. Acceptance review

Before describing the work as complete, inspect the actual app at phone and desktop widths. Report only the checks performed.

1. The application opens as a working interface; the user is not handed raw source code as the primary experience.
2. Every chapter can be reached and exited from the phone without horizontal overflow.
3. Page turns show a curved sheet, the intended new page, coherent shadows, and no visible blank flash.
4. The app remains usable when motion is reduced or disabled.
5. Toggling a checklist item updates progress and survives a reload if local saving is available.
6. Adding recipe ingredients avoids duplicates and preserves purchased state.
7. Typing a note, changing its type/day, and saving it preserves the text and shows it in the album.
8. Local photo selection, photo removal, and the associated album placement behave consistently.
9. Adding/removing a sticker affects only the stated page and leaves the original asset available.
10. Long text, increased text size, and print mode do not silently lose content.

## 11. Current implementation: Book Edition v5

The accompanying project is a buildless browser application. Its live source is in `dist/index.html`, `dist/style.css`, `dist/app.js`, and `dist/paper.js`, with illustrated assets in `dist/assets/`.

### Implemented in this edition

- **Twenty designed pages and seven chapter tabs:** trip, lists, route, cookbook, journal, photos, and album. The initial view opens the cookbook so the central new interaction is immediately visible.
- **Responsive book layout:** one page at narrow widths, two-page spreads above the layout breakpoint. Previous/next controls and chapter jumps are available independently of gestures.
- **Curved-sheet renderer:** 30 or 44 clipped DOM segments form a bending three-dimensional leaf, with front/back content, an incoming page beneath, tone shading, and a moving shadow. This is a practical rendered approximation, not a physics solver or a WebGL paper mesh.
- **Motion settings:** a local quiet-mode preference plus the operating system's reduced-motion preference. The renderer also supports a safe immediate change.
- **New illustration assets:** an illustrated journey scene, a cookbook still life, and a sheet of six original printed-souvenir illustrations. The supplied illustration assets are raster images. Do not describe them as editable vector drawings or as photographs of the actual cabin.
- **Checklists:** completion status, packing/morning and grocery/pharmacy groups, new items, progress, and local persistence.
- **Route:** editable stop list, manual progress simulation, reminder preferences, and detour preference. Recommendations remain illustrative.
- **Four recipes:** complete ingredient quantities and preparation instructions; servings switch from two to eight in steps of two; exact-name ingredient deduplication when adding to shopping; separate recipe ingredient checkboxes.
- **Journal:** day and type selection, saved draft while moving between chapters, notes reflected in the matching album day, and a confirmation dialog for deletion.
- **Photos:** JPEG/PNG/WebP selection up to 20 MB per image, image decoding before acceptance, day assignment, local object URLs, and an IndexedDB storage path. Storage failure falls back to session-only use and must remain visibly distinguishable.
- **Album:** one day selector for Friday/Saturday/Sunday, notes for the selected day, six decorative choices with explicit add/remove labels, and a photo viewer. The current digital album layout displays the first selected photo for that day; the gallery retains the complete collection and print mode includes all photos for each day. Do not claim a full drag-and-drop photo layout editor.
- **Print view:** a browser print stylesheet and composed print content. It includes both ingredients and methods for recipes and all three album days with their photos and notes. Controls and editing surfaces are excluded.

### Deliberate boundaries

There is no live GPS, real route calculation, background proximity notification, business search, or Google Photos account connection. The detour preference does not calculate route time. The app uses local browser storage; it does not synchronize the family's data across devices. There is no professional prepress pipeline, CMYK conversion, bound-book production specification, or verified print-shop export.

The scrapbook currently has a fixed designed structure and day-based content placement. Free dragging, rotation, scaling, layering, undo history, automatic multi-page photo composition, and a fully editable publishing system are future work. Keep these distinctions clear when extending or presenting the project.

### Validation reported by the project owner

Browser inspection was performed at a simulated 390px mobile width and at desktop width. The owner verified chapter navigation and illustrated layouts, retained note drafts across chapter changes, saved notes appearing in the journal and album, explicit sticker addition/removal, recipe servings changing from two to four, ingredient deduplication, and quiet-mode interaction.

A local test WebP image was uploaded through the browser file chooser, reappeared after page reload with its saved status, and was removed through the confirmation flow. This verifies the basic IndexedDB persistence path in the test browser. Storage-quota failures were not induced. The print composition was reviewed in source; do not claim a validated professional PDF or physical print proof. A simulated mobile browser is not a physical Android/Pixel device test.

### Fixed audit issues and regression checks

- When viewport layout changes during an active turn, rebuild the committed destination with the new layout instead of retaining a stale one/two-page snapshot.
- Rehydrate the destination after a transition if asynchronous photo loading/import finished while it was animating.
- Do not announce successful permanent photo deletion when IndexedDB rejected the deletion; the image can otherwise return after reload.
- Derive motion status and announcements from the effective state, including the system reduced-motion preference.
- Keep session-only photo status visible after transient announcements disappear.
- When revisiting printing, inspect long user notes and many photos for physical page breaks and folio positioning, not only CSS overflow.

The resize-during-turn, asynchronous photo hydration, deletion failure, effective reduced-motion status, and persistent temporary-photo labels were corrected after the source review. Requirements earlier in this document are the approved direction, not a claim that every future capability has already been implemented or tested. Preserve this distinction in all subsequent release notes.



## 12. Edition 6 changes (full-bleed book, swipe, bookmarks, soft palette)

### What changed

- **Layout.** `#daytripping` is fixed full-viewport; the book object (cloth cover, page edges, stage, bookmark nav) is centred in it. One page on phones and tablets in portrait (width capped at 720px), an open spread when `(min-width:900px) and (min-height:560px) and (min-aspect-ratio:5/4)`. The same query is used in CSS and in `app.js`; keep them in step.
- **Bookmarks.** `<nav id="dt-chapters">` holds seven tabs positioned on the left (fore-edge) of the book, vertical text, one soft hue each (`data-tone` 0–6), `aria-current="page"` on the active one. On screens shorter than 520px the nav scrolls and keeps the current tab centred.
- **Turn controls.** Each page's foot has the folio (number, running label) and the turn buttons on the outer corners (spread: previous on the right page, next on the left page; single page: both). Focus returns to the same button after a turn.
- **Swipe.** `setupGestures()` in `app.js`: touch starts anywhere except `input, textarea, select`; mouse/pen only from the outer 56px of the paper and never from a control. Horizontal vs vertical intent is decided after 12–14px; a taps-after-swipe guard suppresses the click that could follow. With quiet mode or reduced motion a swipe changes the page immediately (no sheet).
- **Keys.** The listener is on `document`, so arrows work with nothing focused. Left Arrow = next, Right Arrow = previous (the next pages lie to the left in a Hebrew book). The v5 listener was attached to the app root and ignored keys until something inside had focus.
- **Persistence.** `state.cursor` (last page) is saved with the rest of the state under the unchanged key `daytripping-book-v5`; existing data loads as before.
- **Feedback.** Announcements are a paper-slip toast inside the book plus an `aria-live` region; a separate visually hidden live region announces chapter and page after each turn. A blocked `localStorage` shows a warning in every page foot and on the contents page.
- **Texture.** The paper grain is now a 96px tiled PNG (`assets/paper-grain.png`) instead of an SVG turbulence filter, because every segment of the turning sheet carries a copy of the page.
- **Type sizes.** List rows, ingredients, preferences and method steps are 16px; small notes 14px; touch controls 44px or larger.

### Verified in this edition (headless Chromium, touch emulation)

See `README.md` → Verification for the list and its limits. Nothing was tested on a physical phone, in Safari, or with a screen reader; the swipe feel and frame rate on a mid-range Android phone are the first things to check.

### Known gaps and ideas

- The previous-page turn peels the *current* page away to the left (the engine's single-page semantics); a more book-like "incoming page lands from the left" would need an engine change.
- Print view: long lists flow across several A4 pages and the album/gallery pages are folded into the album days; physical page breaks and folio placement still need a real print proof.
- The colour pass is a per-pixel hue/saturation adjustment on generated art, not a re-illustration; if the red tablecloth or roof should be quieter still, tune `tools/soften_artwork.py` (re-export the WebP from `artwork-originals/` first, the script is not idempotent).



## 13. Edition 7 changes (route map, smoother turning, PDF booklet, PWA)

### Why this is a web app and not only a preview artifact

The Claude artifact preview is a sandbox: it blocks remote images, network requests, service workers, downloads and printing, so the map, the PDF export and offline mode cannot work there. The real product is the static site in `dist/`, hosted anywhere over https and installable on a phone. The artifact stays a *look and feel* preview.

### Route and map

- Data: `state.stops` is `[{id, name, note, lat?, lon?}]` (localStorage key unchanged, `daytripping-book-v5`; older saves are migrated: ids are added and the known default places get coordinates). A stop without coordinates is "unplaced": it is listed, not drawn, and is skipped by the route.
- `geo.js` has no DOM. `route()` asks OSRM for the driving geometry through placed stops; on failure `straightRoute()` draws a straight line with a 1.25 road factor at 60 km/h and the UI says it is an estimate. Results are cached (`daytripping-route-v1`), keyed by the placed coordinates, so reopening the book offline still shows the last real route.
- `map.js` owns its touches (`.dt-map`): the page swipe and arrow keys are excluded there. Tiles are re-inked per pixel into the vintage palette, cached as toned canvases (capped), with ancestor-tile fallback while loading. `DaytrippingMap.create(slot, options)` is driven by a plain data object (`stops`, `path`, `passedIdx`, `suggestions`, `selectedId`, `us`, `placing`); rebuild it with `invalidate()` after state changes. Every pin has an invisible real `<button>` for keyboard and screen-reader users.
- Stops are added at the cheapest-insertion position along the route, can be reordered, edited (name, note, place on map), dragged (selected pin only, so panning is not hijacked) and removed (never the last one; the "we are here" marker follows the stop by id).
- Suggestions: one Overpass query around the simplified route polyline (categories in `Geo.CATEGORIES`, filtered by the detour slider on the alerts page). The result states plainly that hours and quality are unchecked. Errors are shown, not swallowed.
- "Us": a round badge with a two-tone retro camper and pennant (same drawing in `map.js` `drawCamper`, in the SVG `usIcon` in `app.js` and in the PDF). Live location is opt-in per tap, shown with an accuracy ring, never stored.

### Page-turn smoothness

The stutter came from cloning a live page for every strip and from scroll containers and animations inside the clones. Now: one rendered master per face is cloned per strip, canvases are copied as images (`toDataURL`), scrollers and animations inside the overlay are frozen, the cast shadow uses transforms only, the strip count scales with page width (14–22), and the map is swapped for a still image (`renderStill`) during the turn. Measured in headless Chromium: median frame 17 ms, long frames only at the start of a turn. Real-device frame rate is unknown.

### PDF booklet

`booklet.js` replaces the print stylesheet and print DOM (both removed). Pages are laid out in millimetres on A5 (148×210) as lists of draw callbacks, rendered to a 200 dpi canvas and written as JPEG pages in a hand-written PDF (right-to-left reading preference, Hebrew title metadata). Photos are shrunk when loaded to keep memory low. Pitfall found while building it: draw callbacks run later, so they must capture positions in constants (a draw function that reads a mutable `y` draws at the final value). The map in the PDF is a fresh `DaytrippingMap.snapshot`. Trade-offs: text is not selectable and the file is 5–6 MB; a vector PDF with embedded Hebrew fonts would fix both but needs a font-subsetting writer.

### PWA

`manifest.webmanifest`, `icons/` (pennant on dusk blue, any + maskable + Apple touch), `sw.js` (network-first shell with cache fallback, capped tile cache, APIs never stored). Registration is skipped on non-secure origins and in embedded previews.

### Known gaps

Live services untested (see README → Verification); no sync between devices; no turn-by-turn navigation or live traffic; OSRM demo server and Nominatim are rate-limited public services; Safari/iOS untested; the booklet's day pages place photos by the day chosen at upload, two per row.

## 14. Edition 8 changes (album board, sticker pack 2, Android app)

### Album board

- Data: `state.board = {[day]: {items: [...], seen: {...}}}` (storage key still `daytripping-book-v5`; the old `state.stickers` list is migrated into board items and deleted). Item: `{id, kind: sticker|photo|note|text|list, x, y, w, r, z, flip, ref?, text?, style?, ids?}`; `x,y` are the item centre and `w` the width, as fractions of the 4:5 board, so the layout is identical at any size. `ref`/`ids` point at catalog, photo, journal-note or list-item **ids**, never indexes, so deleting or reordering elsewhere cannot re-point an item.
- Photos and journal notes appear on their day's board once (`seen`) after `photosReady`; removing one keeps it removed, and "add to page" puts it back. Cards size with container-query units (`cqw`), so text scales with the item.
- Gestures use pointer events with `touch-action:none` on items (the page swipe and arrow-key turning ignore items): drag, corner handle (scale + rotate), two-finger pinch. Everything is also reachable by keyboard and the tools row. Pitfall: a pinch that hits the width limit makes "bigger" a no-op, so tests must not assume growth after a max-out.
- Sticker catalog: pack 1 is the sprite atlas (`assets/stickers.webp`, ids `dt-v1-0..5`); pack 2 is twelve standalone WebP files in `assets/stickers2/` (ids from `artwork-originals/stickers-volume-2/manifest.json`, `dt-v2-*`). The single-file build swaps in the smaller `-inline.webp` exports.
- The pack-2 pictures show the family (Steve, Roni, Ruth). The repository is public — keep it private if that matters.
- `booklet.js` draws the board per day (`boardCard`, `drawBoardItem`, board is 108×135 mm).

### Android app

- `android/` (see its README). WebView wrapper, minSdk 29, targetSdk 34, package `app.daytripping.book`. Files are packed under `assets/www` and answered in `shouldInterceptRequest` for the fake https host `appassets.androidplatform.net`; every other host (tiles, OSRM, Nominatim, Overpass) uses the network. `AppBridge` (`window.DaytrippingApp`) receives the PDF in base64 pieces and writes it to Downloads through MediaStore (no storage permission). The page checks for the bridge (`nativeApp()` in `app.js`), so the browser path is unchanged. The service worker is not registered inside the app; the back button asks `window.dtBack()`.
- Built without Gradle: `aapt` + `javac --release 8` (no lambdas, `dx` cannot desugar) + `dx` + `zipalign` + `apksigner`, against the Robolectric `android-all` jar. `android/build.sh` documents the packages.
- Camera: `#dt-camera-input` (`capture=environment`, shown only on touch devices) → `onShowFileChooser` sees `isCaptureEnabled()` and starts `ACTION_IMAGE_CAPTURE` with a pending MediaStore URI in Pictures/Daytripping (no CAMERA permission needed); a cancelled or empty shot is deleted; if there is no camera app it falls back to the picker. Version 1.1.0 (code 2).
- Verified: manifest/badging, signature (v1+v2+v3), zip alignment, uncompressed `resources.arsc`, every `dist/` file packed, the packed files running under the app origin in Chromium with a stand-in bridge (PDF bytes arrive intact), and the asset-server logic in a plain JVM.
- **Not verified:** the APK has never been run on a phone or emulator (none available in the build sandbox): WebView behaviour, the file picker, location prompt, MediaStore save, the OSM tile server's response to the app's Referer/User-Agent, and the adaptive icon on a real launcher.

## 15. Edition 9 / Android app 2.0 (a working app: live location, places near us, real photos)

Why: the family reported that photos did not work (neither picking nor taking), that the map did not follow GPS and suggested nothing nearby. Causes found: in the 1.x APK several picked photos came back in `ClipData` and `FileChooserParams.parseResult` dropped them; the camera path depended on a pending MediaStore row and was lost if Android killed the app; the preview artifact cannot reach the map services, the location or the camera at all (now said in a note in the single-file build); nearby suggestions only ran along the route, from one Overpass server.

- **Live location** (`app.js`, "us, live"): `startLive` / `pauseLive` / `stopLive`, `waitForFix`, `locateControl` (start → re-centre when not following → stop), `liveHTML` / `paintLive` (repaints only when the words change, keeps focus). `state.prefs.live` remembers that the family allowed it; then it starts on the route pages by itself and pauses 90 s after leaving them. Following ends on a user pan/zoom-to-fit (`onUserMove` from `map.js`). ETA to the next placed stop via OSRM (`updateEta`, every 1 km or 3 min). Arrival when closer than max(350 m, accuracy ≤ 1 km): "כן, הגענו" sets `state.stage`. Error states: `denied`, `off` (from the bridge's `locationStatus().enabled`), `timeout`/`unavailable`, `unsupported`. Hidden pages are not stopped on purpose (the browser pauses updates, and stopping would cancel the first permission prompt, which hides the WebView).
- **Places** (`geo.js`): `CATEGORIES` (9 kinds with Overpass filters and Nominatim words), `nearby({point|path, categories, radius, ahead=80 km})` → Overpass main (18 s) → mirrors (12 s each; an HTML/runtime-error answer counts as down) → Nominatim structured search per word, 1.1 s apart, bounded viewbox. Path mode keeps the first 80 km and sorts by `along`. `openNow(hours)` reads the common `opening_hours` forms (24/7, day ranges, several ranges, past midnight, off; PH/SH skipped → null). `navLinks()` gives Waze and Google Maps app and web addresses. `app.js`: `runNearNow` (fix or current stop), `runSuggest` (route ahead from our position or the current stop), cache `daytripping-near-v1` (rounded origin, 24 h, within 3 km), `suggestCard` with badges and links; prefs are chips, radius 1–25 km, detour slider for the route mode.
- **Tiles** (`map.js`): `SOURCES` = OSM then CARTO Voyager; tiles are fetched (so a refusal has a status) and decoded with `createImageBitmap`; `judge()` switches after 2 refusals on a source that never worked (4 if it had), or 3 / 8 failures without a status, only while online. The credit follows the source. `DaytrippingMap.source()` reports health.
- **Photos** (`app.js`): `normalizePhoto` (img decode honours EXIF; canvas redraw ≤ 2400 px, paper behind transparency, JPEG .86 → no EXIF), `addPhoto`, `importPhotos` (browser), `pullNativePhotos` + `window.dtNativePhotos(ev)` (app), `photoButtons` (bridge buttons in the app, file inputs in a browser), `photoDialog` (album → "תמונה חדשה"). Native photo ids are `n-<id>`, so a photo stored but not acked is not imported twice. Android side: see `android/README.md`.
- **System check** (`systemCheck`, contents page and route page): version, online, a real tile, OSRM, Nominatim, each Overpass server, location permission/switch/fix (accuracy only), camera, IndexedDB count and usage, pending photos, list storage; copy/share through the bridge or the browser.
- `BOOK_VERSION = '2.0'`; service worker cache `dt-shell-v3`; APK 2.0.0 (code 3), same key.
- Verified and not verified: see the README's Verification section. The main gap is a real phone: the Android picker/camera/HEIC/EXIF paths and the WebView location prompt have only been compiled, reviewed and exercised through a stand-in.

## 16. Edition 10 / app 2.1 (album pages per day, automatic layout)

Why: the family added 22 photos to Friday and they all landed on one page, on top of each other. They asked for better automatic design with a choice of looks, several pages per day, and a way to move photos between pages.

- **Data** (storage key still `daytripping-book-v5`): `state.board[day] = {pages: [{id, items, style, touched, v, dirty?}], seen, per, plan}` and `state.albumAt[day]` (the page shown). `style` is `collage | grid | hero | free`; `plan` (the look of new pages) is `mix | collage | grid | hero`, where `mix` takes turns hero → collage → grid; `per` is the number of photos per page when filling automatically (default 4, 1–6). `touched`: a photo was moved by hand, so the page no longer arranges itself until "לסדר מחדש"; `v`: the arrangement variant; `dirty`: a migrated page waiting for the photo sizes. Photo items add `a` (crop shape, width/height), `frame` (`pol` | `thin`) and `tape` (0–3). Photo records in IndexedDB keep `w`/`h`; a 2.0 book's photos are measured once on load and written back.
- **Migration** (`cleanBoard`, `splitOldPage`): the 2.0 shape `{items, seen}` becomes one page; more than `per` photos are split evenly (`evenSizes`) into pages marked `dirty` (photos only; stickers, notes, text and lists stay on page 1); a page within the limit keeps its hand arrangement (`touched`).
- **Layout engine** `dist/album-layout.js` (`window.DaytrippingLayout`): pure and deterministic (seeded xorshift). `layout(photos, style, {variant, seed, avoid})` → `[{id, x, y, w, r, a, frame, tape}]` on a board 1 wide and 1.25 tall. Candidates are justified rows and uniform rows over the splits of the photos into rows (all splits up to 10 photos, balanced ones beyond), with crops limited per look (collage 0.75–1.33, grid 0.62–1.62, hero 0.7–1.6), scored on area used, balance and cropping; `variants()` lists near-best alternatives ("סידור אחר"). Order is right to left (first photo top right). Text and list cards are `avoid` rectangles: the engine also tries the bands between cards and penalises covering them. **Frame heights must match** the CSS (`.dt-pol`: 4cqw on three sides and a 13cqw caption; thin: 3cqw) and `booklet.js` (`boardPhoto`).
- **`app.js`**: `syncBoard(day)` places new photos: fill the target page (the page the album's photo dialog was opened on, for 10 minutes; otherwise the last page), then new pages inserted right after it; when the photos were added from the album, it turns to the page where they landed. `arrange(pg, force)` and `reflow(pg)` (after a card is added, edited or removed); `movePhotos(day, ids, to)`; `redistribute(day)`. UI: `pageTools` (pager, "עיצוב", "סידור אחר" / "לסדר מחדש" / "מחיקת העמוד", "כל העמודים") under the board, replaced by `boardTools` while an item is picked; `designDialog` (mini previews built from the page's own photos; one page or the whole day); `organizer` (`orgSel`, `repaintDialog` keeps scroll and focus); per-photo "לעמוד אחר" and "לתמונה הראשית".
- **Board size** (`style.css`, end): `.dt-board-content` is a size container. Stacked (phone), the board takes the height left after the page tools; when the page is about square or wider (`@container (min-aspect-ratio:19/20) and (min-width:340px)`) the tools sit in a column beside it. The room kept for the tools does not change when an item is picked, so the board never jumps. Minimum 150px, then the page scrolls (a phone held sideways). On short portrait phones the two shortcuts under the album (`.dt-board-more`) are hidden; both are also in "הוספה לעמוד" and the tabs.
- **PDF** (`booklet.js`): one booklet page per non-empty album page (`· k/n` in the eyebrow, the heading marked as continued), frames in proportion with tape; with more than 12 photos they are drawn at 800 px instead of 1100.
- `BOOK_VERSION = '2.1'`; service worker cache `dt-shell-v4` (new file `album-layout.js`, also in `build-inline.py`); APK 2.1.0 (code 4), same key.
- **Not verified:** a real phone (dragging on the board by finger, the page height inside a real WebView with its own bars).

## 17. Edition 11 / app 3.0 (a travel journal whose product is the album)

Why: the owner's direction (December 2026). This is a travel journal with a product, the album. Navigation goes; saving places through a map stays, and the map becomes the opening page of each chapter, in several map and marker designs, with stickers usable as markers. Several cover and back-cover designs, with illustrations in the style of the one that opens the app. Automation options for the album. Room for text, quotes, stories and moments. Instead of recipes: the food we ate, with a photo or a generated picture, and the app finds a recipe for the dish on the web. The emphasis, "the heart of the app": the user experience of the automation and the customization of the product, easy moving of photos between pages, automatic selection, and a design that prints perfectly and easily. Decided with the owner: recipes and pictures free by default, with the family's own keys as an option (after the first look, the owner asked for OpenAI pictures in the album's illustration language, and for a plain photo of the dish); the lists stay, aside; a shelf with one book per trip.

- **Storage.** The shelf `daytripping-shelf-v1` = `{v:1, current, books:[{id, key, title, sub, when, cover, created, updated}]}`. The first book keeps the 2.x key `daytripping-book-v5` (id `b-first`), so a 2.x family keeps everything; new books use `daytripping-book-<id>`. Switching books sets `current` and reloads. IndexedDB `daytripping-book-photos` / `photos`: records add `book` (missing = `b-first`), `kind` (`photo` by default, `dish`, …), `taken` (local `YYYY-MM-DDTHH:MM:SS`, when known), `q` (0–1) and `dh` (64-bit dHash as 16 hex digits).
- **State v6** (per book): `book` {title, sub, who, when, eyebrow, cover, back, mapStyle, marker, mapLine}; `chapters` [{id, title, sub, date}] (the 2.x day ids `שישי`/`שבת`/`ראשון` are kept as chapter ids, so `day` everywhere means a chapter id); `places` [{id, name, note, lat, lon, chapter, sticker?}]; `notes` (moments); `dishes` [{id, name, chapter, where, note, img, recipe}]; `lists` (aside); `board`, `albumDay`, `albumAt`; `auto` {chapters `date`|`manual`, select `all`|`best`, limit 8|12|20|30, captions, moments, openers, per, plan}; `print` {format `a5`|`a4`, mode `pages`|`booklet`, bleed, paper `warm`|`white`, parts {places, moments, food}}. Removed: stops, stage, the nearby preferences, recipes' servings and ingredient checks.
- **Pages** (`P` in `app.js`): cover 0, contents 1, journey 2, places 3, write 4, moments 5, food 6, dish 7, addPhotos 8, photos 9, album 10, stickers 11, auto 12, design 13, pack 14, shop 15, print 16, back 17. Tabs (`sections`): הספר [0, 1, 17], המסע [2, 3], רגעים [4, 5], אוכל [6, 7], תמונות [8, 9], האלבום [10, 11, 12], הדפסה [13, 16], רשימות [14, 15].
- **Maps** (`map.js`): five looks (`STYLE_DEFS`: vintage, pencil, watercolor, kraft, night), five markers (`MARKER_DEFS`) or a place's sticker, an optional dotted line; `snapshot()` draws a chapter's map for its opener page and for print. Search is Nominatim (`geo.js`); "where we are now" asks for the location once and never stores it.
- **Food** (`food.js`, `window.DaytrippingFood`): Wikibooks (Hebrew cookbook first, the English one through the Hebrew Wikipedia's language link), parsed into ingredients and steps; with a Claude key (the official SDK in `vendor/claude-sdk.js`, loaded on first use) a recipe in Hebrew or a translation; with an OpenAI key a picture of the dish, sent with `assets/style/kitchen-ref.webp` as the style to follow, then given the book's colour pass. Keys live only on the device. Errors are short codes turned into words by the app.
- **The automatic album** (`app.js`, "Photos" and the album region):
  - Capture time: `exifTaken(file)` walks the JPEG markers to the APP1 Exif block and reads TIFF (both byte orders) for DateTimeOriginal 0x9003, then DateTimeDigitized 0x9004, then DateTime 0x0132; `cleanTaken` accepts `YYYY:MM:DD HH:MM:SS` and ISO forms, years 1990–2100. A photo taken in the app's camera path falls back to now (browser) or to the file's write time (Android, `PhotoIntake.prepare(…, writtenAt)`). Android reads the same tags with `ExifInterface` (`PhotoIntake.readTaken`) and passes `taken` with each prepared photo; the stored JPEG still has no EXIF.
  - Photo notes (`photoNotes` on a ≤400 px copy): sharpness (log of the Laplacian's variance), light (mean near the middle, little clipping), depth (contrast); `q = .55·sharp + .25·light + .2·depth`; `dh` from 9×8 grey cells.
  - Chapters by date (`sortsByDate()`: `auto.chapters === 'date'` and either a dated chapter exists or the book has its single untouched first chapter): `datePlan(fallback, dates)` — the chapter with that date; else the lone undated chapter takes the date (unless it is more than 31 days from the batch's median); else a new chapter, only within 31 days of a dated one and up to 62 chapters, titled `dayTitle(i)` counted from the first day's chapter (or the date itself), inserted in date order. Undated photos and far dates go to the chapter chosen on the upload page.
  - Batches: photos arrive with `arriving: true` and stay off the pages until `settlePhotos(batch)`, so a batch is chosen and placed as one. `syncBoard(day)`: when `select === 'best'`, the batch was not aimed at a page from the album and has more than 3 photos, `pickBest(list, room)` (room = limit − photos already on pages) groups near-identical shots (`sameMoment`: dHash distance ≤ 16 within 10 s, ≤ 10 within 2 min, ≤ 5 without times), keeps the best `q` of each group, and if there are still too many, the best of each of `room` equal stretches of the day. The others are marked seen and wait in the tray; `boardPicks` feeds the review dialog (`reviewDialog`).
  - The tray (`trayPhotos`, `trayMarkup`, `trayToPage`, `trayToEnd`), taking a photo off a page (`takeOffPage`, which removes a page left empty), the organizer's tray (`gather` with `tray:<id>` entries), and the drop zones while dragging a photo (`dropBarMarkup`, `setDropBar`, `sendPhoto`): previous page, next page, new page, tray. Tray photos are dragged by pointer; on touch the drag starts only when the finger moves up (sideways scrolls the tray, which is also excluded from the page swipe).
- **Covers** (`booklet.js`): `FRONTS` art, frame, label, map, postcard; `BACKS` road, stats, mosaic, quote, art; `CLOTHS` navy, rose, olive, ochre, linen. Each design is one drawing used both for the app's own cover pages (`DaytrippingBooklet.cover`, at the screen's shape) and for print.
- **Printing** (`booklet.js`). The design is laid out in millimetres on an A5 sheet (148 mm wide); A4 is the same drawing larger (√2), with the sheet's height following the format (`geometry`, `onSheet`). `compose()` loads each picture at the size it is printed (a photo: its width on the page × 1.15) and lays the book out; `renderPage(page, total, assets, pxW)` draws a page at any width, which serves both the 200 dpi file and the preview. Pages-mode files can carry bleed: `withBleed` mirrors the outer 3 mm of the drawn page outwards, and the PDF sheet is trim + 10 mm on every side with `TrimBox`, `BleedBox` and vector crop marks 3–8 mm outside the trim. Booklet mode: `impose(n)` gives the sides in a right-to-left booklet's order (`[2k+1, n−2k]`, `[n−2k−1, 2k+2]` for k = 0 … n/4−1; the front cover is the left half of the outer sheet) on true A4 (or A3) sheets with the pages meeting at the fold. White paper (`WHITE`) leaves out the paper tint and grain on pages and album boards. `previewBook()` returns small JPEGs, one per page; the app shows them as spreads (`openPreview`, `previewMarkup`, `turnPreview`; the object URLs are released when the dialog closes). File names: `daytripping-a5-booklet.pdf`, `daytripping-a4-print.pdf` (bleed), `daytripping-a5.pdf`. The book is still padded with note pages to a multiple of four.
- **Versions.** `BOOK_VERSION = '3.0'`; service worker cache `dt-shell-v8` (with `food.js`); APK 3.0.0 (code 5), same key. `build-inline.py` inlines `food.js` and the style reference too.
- **Not verified:** see the README's Verification section. The main gaps are a real phone (picker, camera, capture times read by `ExifInterface`, dragging on the album and the tray by finger), a real duplex print of a booklet, a print shop's check of the bleed file, and Claude/OpenAI with real keys.
