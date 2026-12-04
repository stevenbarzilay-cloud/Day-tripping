# Daytripping curved paper engine

Source: `dist/paper.js`

## Integration

Load `paper.js` before the app script. No external styles or dependencies.

```js
const nextSurface = document.createElement('div');
nextSurface.className = 'book-spread';
nextSurface.innerHTML = renderNextPages();

await DaytrippingPaper.turn({
  stage: bookStage,
  from: currentSurface,
  to: nextSurface,
  direction: 1,
  spread: !isMobile,
  duration: 1180,
  onFinish() {
    currentSurface.replaceWith(nextSurface);
    currentSurface = nextSurface;
  }
});
```

`from` must be mounted and measurable. `to` may be detached; give it the same class/layout as the current surface. The scene measures the current rectangle and makes every snapshot use those dimensions. This engine does not paginate or reflow content and never commits/removes the real content itself. The callback commits it while the final animated sheet still covers the scene.

Set `spread: true` only for a complete, equal-width two-page spread. For RTL next (`direction: 1`), the old left page bends over the spine to the right. Its back is the new right page; the new left page is revealed beneath. The old right page remains visible until the back of the turning leaf covers it. RTL previous reverses this. For a single mobile page or a lone half-page, omit `spread`.

API:

- `DaytrippingPaper.drag(options)` (Edition 6) builds the same sheet but hands control to the caller: `sheet.set(0..1)` draws it at that progress while a finger drags, `sheet.release(true)` settles it forward (calls `onFinish`, which must commit the new page) and `sheet.release(false)` lets it fall back with no commit; `sheet.cancel()` drops it at once. `sheet.progress()` reads the current value. The options are those of `turn()`; `duration` only scales the settle time. Start a drag only when motion is allowed — `turn()` handles reduced motion by committing immediately, `drag()` does not.
- `DaytrippingPaper.turn(options)` resolves `{finished: true, reducedMotion: boolean}` or `{cancelled: true}`.
- `DaytrippingPaper.cancel(stage)` cleans up the currently running turn without committing.
- `DaytrippingPaper.isTurning(stage)` reports whether the stage has an active turn.
- Optional `signal` aborts the animation. A new turn on the same stage cancels the old one first.
- `duration: 0` and `prefers-reduced-motion: reduce` commit immediately.

## Motion

The sheet is divided into 24 segments on narrow surfaces and 30 on wide ones. Each strip has an individual angle, position, front, back and lighting overlay. Angle varies along the physical width, so it bends instead of rotating as one rigid card. Numerical integration puts adjacent strip endpoints at matching coordinates. The free edge leads the hinge, then the curve flattens as the page lands. Page backside content is mapped to its correct new half-page coordinates. An animated underlying shadow changes width and opacity with the curl.

Snapshot clones are inert and hidden from assistive technology. Live form values, SVG paint references and scroll offsets are preserved. IDs are namespaced. All temporary DOM and stage/source inline styles are restored on completion or cancellation. The engine does not own keyboard or pointer gestures: the app should map next/previous buttons, edge swipes and keyboard directions to turns, suppressing navigation while the turn is active.

The root `stage` should have stable page dimensions while the turn runs. Avoid `transform: scale()` on the source surface or stage. Put the physical cover, page stack and binding outside the `from` node; they remain still as the page turns. Do not animate live form control changes as a whole-page turn—commit their local state directly.

## Verification

- `node --check` passed.
- Geometry sweep: 101 progress states × four widths × two strip counts. Maximum adjacent edge error was `2.2737367544323206e-13 px`; no negative lift; initial and final positions flat.
- Browser visual inspection is left to the parent (Sites/CUA workflow).

For a mid-turn screenshot, the temporary `.dt-paper-overlay` reports `data-paper-progress` from 0 to 1. A slow `duration: 2600` helps inspect the curve. Its existence is not a claim of screenshot validation.

## Edition 6 notes

- The app maps a horizontal pointer drag to progress (`travel` is about 95% of the page width on a phone, 85% of the spread width on desktop), starts the sheet 10px past the pointer-down point so a very fast flick still registers, and commits past 30% progress or on a flick faster than 0.45px/ms.
- Snapshots are made when the drag direction is decided (about 12px of horizontal travel), so the first frame of a swipe pays the same cloning cost as a button turn.
- Verified in headless Chromium with CDP touch events and mouse drag: slow drag, cancel, flick, both directions, mid-turn frames on a phone page and on a spread, overlay removal afterwards. Not verified on a physical device, so frame rate on a low-end phone is unknown.

## Edition 7 performance notes

- `mount()` renders each face once (a "master") and clones that master for every strip instead of cloning the live page per strip. Canvases are copied as JPEG data URLs (`toDataURL('image/jpeg', .86)`), not cloned as canvases.
- Inside `.dt-paper-overlay`, animations and transitions are off and `.dt-page-content` is `overflow:hidden`: nested scrollers in the clones were the largest cost found by profiling (frames over 40 ms fell from 21 to 7 at 1× before the other changes).
- Strip count is `clamp(round(leafWidth / 20), 14, 22)` (was 24/30).
- The cast shadow animates `translate3d` and `scaleX` only; no layout, width or filter changes per frame.
- The app swaps live maps for stills (`DaytrippingMap.renderStill`) before cloning and restores them in `commitSpread`.
- Measure with the Playwright perf script pattern: record `requestAnimationFrame` deltas plus `PerformanceObserver('longtask')` across four turns on a phone viewport and a desktop spread.

