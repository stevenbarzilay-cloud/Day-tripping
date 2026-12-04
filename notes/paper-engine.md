# Daytripping curved paper engine

Source: `/workspace/sites/daytripping-book/dist/paper.js`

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
