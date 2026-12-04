/* Daytripping — curved paper renderer. No dependencies. */
(function () {
  'use strict';

  const active = new WeakMap();
  let snapshotSerial = 0;
  const TAU = Math.PI * 2;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const smooth = value => value * value * (3 - 2 * value);
  const set = (element, values) => Object.assign(element.style, values);
  const PAPER = '#f5efe2'; // matches --dt-paper in style.css
  const SHADE = '#2f2a33'; // cool, soft shading for the bending sheet

  function node(className, parent, styles) {
    const element = document.createElement('div');
    element.className = className;
    if (styles) set(element, styles);
    if (parent) parent.appendChild(element);
    return element;
  }

  /* One "master" copy of a page (or half of a spread). Per-element fix-ups run once here;
     every strip then gets a plain native cloneNode(true), which is far cheaper than redoing
     the work for each of the 30+ strips. Live control values, scroll offsets and canvases
     (rendered once to a picture) are preserved. */
  function makeMaster(source, width, height, part) {
    const picked = part === 'whole' || !source.children || source.children.length < 2 ? source
      : part === 'left' ? source.children[source.children.length - 1] : source.children[0];
    const result = picked.cloneNode(true);
    const prefix = 'dt-paper-copy-' + (++snapshotSerial) + '-';
    const originals = [picked, ...picked.querySelectorAll('*')];
    const clones = [result, ...result.querySelectorAll('*')];
    const idMap = new Map();
    for (const element of clones) if (element.id) idMap.set(element.id, prefix + element.id);
    for (let i = 0; i < clones.length; i += 1) {
      const original = originals[i];
      const copy = clones[i];
      if (idMap.size) {
        if (copy.id) copy.id = idMap.get(copy.id);
        for (const attribute of copy.attributes) {
          if (attribute.name === 'id') continue;
          let value = attribute.value;
          if (value.indexOf('url(#') !== -1) {
            value = value.replace(/url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/g,
              (match, id) => idMap.has(id) ? 'url(#' + idMap.get(id) + ')' : match);
          }
          if ((attribute.name === 'href' || attribute.name === 'xlink:href') && value[0] === '#' && idMap.has(value.slice(1))) {
            value = '#' + idMap.get(value.slice(1));
          } else if (attribute.name === 'for' || attribute.name === 'aria-labelledby' || attribute.name === 'aria-describedby' || attribute.name === 'aria-controls') {
            value = value.split(/\s+/).map(id => idMap.get(id) || id).join(' ');
          }
          if (value !== attribute.value) copy.setAttribute(attribute.name, value);
        }
      }
      const tag = copy.tagName;
      if (tag === 'INPUT') {
        copy.value = original.value;
        copy.checked = original.checked;
      } else if (tag === 'TEXTAREA') {
        copy.value = original.value;
        copy.textContent = original.value;
      } else if (tag === 'SELECT') {
        copy.selectedIndex = original.selectedIndex;
      } else if (tag === 'CANVAS') {
        // A canvas clone would copy a whole bitmap per strip. Make one picture and share it.
        try {
          const picture = document.createElement('img');
          picture.src = original.toDataURL('image/jpeg', .86);
          picture.className = copy.className;
          picture.setAttribute('style', copy.getAttribute('style') || '');
          picture.style.width = original.clientWidth + 'px';
          picture.style.height = original.clientHeight + 'px';
          picture.alt = '';
          copy.replaceWith(picture);
        } catch (_) { /* a tainted or empty canvas is a nonessential picture */ }
      }
      if (original.scrollTop || original.scrollLeft) {
        copy.dataset.paperScrollTop = original.scrollTop;
        copy.dataset.paperScrollLeft = original.scrollLeft;
      }
    }
    result.hidden = false;
    result.removeAttribute('role');
    const display = picked.isConnected ? getComputedStyle(picked).display : '';
    set(result, {
      // Absolute coordinates are essential here. A 1000px block in a 16px
      // RTL strip otherwise aligns its *right* edge before our left offset.
      position: 'absolute',
      inset: 'auto',
      left: '0px',
      top: '0px',
      boxSizing: 'border-box',
      width: width + 'px',
      minWidth: width + 'px',
      maxWidth: width + 'px',
      height: height + 'px',
      minHeight: height + 'px',
      maxHeight: height + 'px',
      margin: '0',
      transform: 'none',
      visibility: 'visible',
      opacity: '1',
      pointerEvents: 'none',
      userSelect: 'none',
      overflow: 'hidden',
      flexShrink: '0',
      contain: 'layout paint style'
    });
    // Detached elements have no computed grid/flex display yet. Let their
    // product classes resolve after mounting instead of forcing block layout.
    if (display && display !== 'none') result.style.display = display;
    else if (result.style.display === 'none') result.style.removeProperty('display');
    return result;
  }

  /* A soft darkening along the binding, so a half-spread leaf looks the same as it did inside the spread. */
  function bindingShade(side) {
    const shade = document.createElement('div');
    const edge = side === 'right' ? 'right' : 'left';
    set(shade, {
      position: 'absolute', top: '0', bottom: '0', [edge]: '0', width: '24px', pointerEvents: 'none', zIndex: '4',
      background: side === 'right'
        ? 'linear-gradient(90deg,transparent 0,rgba(42,32,42,.08) 55%,rgba(42,32,42,.22) 92%,rgba(255,251,228,.36) 100%)'
        : 'linear-gradient(270deg,transparent 0,rgba(42,32,42,.08) 55%,rgba(42,32,42,.22) 92%,rgba(255,251,228,.36) 100%)'
    });
    return shade;
  }

  function restoreScroll(root) {
    [root, ...root.querySelectorAll('[data-paper-scroll-top],[data-paper-scroll-left]')].forEach(element => {
      element.scrollTop = Number(element.dataset.paperScrollTop || 0);
      element.scrollLeft = Number(element.dataset.paperScrollLeft || 0);
      delete element.dataset.paperScrollTop;
      delete element.dataset.paperScrollLeft;
    });
  }

  function cancelled(stage) {
    const running = active.get(stage);
    if (running) running.cancel();
  }

  /**
   * Build the temporary segmented, bending sheet over a page or a two-page spread.
   * `from` must be mounted and measurable. `to` may be a detached element.
   * +1: RTL next, left leaf turns to the right. -1: previous, right leaf to left.
   * The engine owns only the temporary overlay. onFinish must commit `to`.
   * Returns a scene: draw(progress 0..1) and finish(cancelled) -> Promise.
   */
  function mount(options) {
    const {
      stage, from, to,
      direction = 1,
      spread = false,
      onFinish,
      signal
    } = options || {};

    if (!(stage instanceof Element) || !(from instanceof Element) || !(to instanceof Element)) {
      throw new TypeError('DaytrippingPaper requires stage, from and to elements.');
    }
    cancelled(stage);

    const rect = from.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) {
      throw new Error('The current book page must be visible before turning.');
    }

    const dir = direction >= 0 ? 1 : -1;
    const width = rect.width;
    const height = rect.height;
    const leafWidth = spread ? width / 2 : width;
    const spine = spread ? width / 2 : dir === 1 ? width : 0;
    const sourceStart = spread && dir === -1 ? leafWidth : 0;
    const backStart = spread && dir === 1 ? leafWidth : 0;
    // Enough strips for a smooth bend, few enough to keep the DOM (and the tap-to-turn delay) light.
    const count = clamp(Math.round(leafWidth / 20), 14, 22);
    const segmentWidth = leafWidth / count;
    // Perspective lifts the top/bottom silhouette beyond the resting rectangle.
    // Keep horizontal clipping for narrow screens, with room above and below.
    const verticalOverscan = Math.ceil(Math.min(130, height * .18));
    const previous = {
      position: stage.style.position,
      visibility: from.style.visibility,
      pointerEvents: from.style.pointerEvents
    };
    const madeRelative = getComputedStyle(stage).position === 'static';
    if (madeRelative) stage.style.position = 'relative';

    // Keep perspective on an unclipped descendant so preserve-3d is not flattened.
    const overlay = node('dt-paper-overlay', stage, {
      position: 'absolute',
      left: rect.left - stageRect.left - stage.clientLeft + stage.scrollLeft + 'px',
      top: rect.top - stageRect.top - stage.clientTop + stage.scrollTop - verticalOverscan + 'px',
      width: width + 'px',
      height: height + verticalOverscan * 2 + 'px',
      overflow: 'hidden',
      pointerEvents: 'none',
      userSelect: 'none',
      zIndex: '30',
      isolation: 'isolate',
      borderRadius: getComputedStyle(from).borderRadius
    });
    overlay.inert = true;
    overlay.setAttribute('aria-hidden', 'true');
    // One rule instead of an inline style on every cloned element: the sheet never animates by itself.
    const frozen = document.createElement('style');
    // Scroll containers are the costly part of a copied page: freeze them (scroll offsets are restored by script).
    frozen.textContent = '.dt-paper-overlay *{animation:none!important;transition:none!important}.dt-paper-overlay .dt-page-content{overflow:hidden!important}';
    overlay.appendChild(frozen);
    const scene = node('dt-paper-scene', overlay, {
      position: 'absolute', left: '0', top: verticalOverscan + 'px',
      width: width + 'px', height: height + 'px',
      perspective: Math.max(1500, leafWidth * 4.6) + 'px',
      perspectiveOrigin: spine + 'px ' + height * 0.52 + 'px',
      transformStyle: 'preserve-3d'
    });
    const incoming = node('dt-paper-incoming', scene, {
      position: 'absolute', inset: '0', overflow: 'hidden',
      transform: 'translateZ(0px)', background: PAPER
    });
    incoming.appendChild(makeMaster(to, width, height, 'whole'));

    // The turning leaf only ever shows one page of the old spread (front) and one of the new (back).
    const frontMaster = makeMaster(from, spread ? leafWidth : width, height, spread ? (dir === 1 ? 'left' : 'right') : 'whole');
    const backMaster = makeMaster(to, spread ? leafWidth : width, height, spread ? (dir === 1 ? 'right' : 'left') : 'whole');
    if (spread) {
      frontMaster.appendChild(bindingShade(dir === 1 ? 'right' : 'left'));
      backMaster.appendChild(bindingShade(dir === 1 ? 'left' : 'right'));
      const stationaryX = dir === 1 ? leafWidth : 0;
      const stationary = node('dt-paper-stationary', scene, {
        position: 'absolute', left: stationaryX + 'px', top: '0',
        width: leafWidth + 'px', height: height + 'px', overflow: 'hidden',
        transform: 'translateZ(.4px)'
      });
      const rest = makeMaster(from, width, height, 'whole');
      rest.style.left = -stationaryX + 'px';
      stationary.appendChild(rest);
    }

    // The cast shadow is a ready-made soft gradient moved by transform: no blur filter to re-render every frame.
    const castShadow = node('dt-paper-cast-shadow', scene, {
      position: 'absolute', top: '1%', height: '98%', left: '0', width: leafWidth + 'px',
      background: 'linear-gradient(90deg,transparent 0%,rgba(38,32,40,.28) 18%,rgba(38,32,40,.62) 46%,rgba(38,32,40,.26) 74%,transparent 100%)',
      opacity: '0', transformOrigin: '0 50%', willChange: 'transform, opacity',
      transform: 'translateZ(1px)', pointerEvents: 'none'
    });

    const segments = [];
    for (let i = 0; i < count; i += 1) {
      const sourceX = i * segmentWidth;
      const overlap = i < count - 1 ? .65 : 0;
      const backX = leafWidth - (i + 1) * segmentWidth - overlap;
      const sliceWidth = segmentWidth + overlap;
      const plane = node('dt-paper-segment', scene, {
        position: 'absolute', left: '0', top: '0',
        width: sliceWidth + 'px', height: height + 'px',
        transformOrigin: '0 50%', transformStyle: 'preserve-3d',
        willChange: 'transform'
      });
      const commonFace = {
        position: 'absolute', inset: '0', overflow: 'hidden',
        backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden',
        background: PAPER, contain: 'strict'
      };
      const front = node('dt-paper-front', plane, { ...commonFace, transform: 'translateZ(.12px)' });
      const frontContent = frontMaster.cloneNode(true);
      frontContent.style.left = -sourceX + 'px';
      front.appendChild(frontContent);
      const back = node('dt-paper-back', plane, {
        ...commonFace, transform: 'rotateY(180deg) translateZ(.12px)'
      });
      const backContent = backMaster.cloneNode(true);
      backContent.style.left = -backX + 'px';
      back.appendChild(backContent);
      // Shading layers promoted on their own, so changing opacity never repaints the page text underneath.
      const toneStyle = { position: 'absolute', inset: '0', background: SHADE, opacity: '0', pointerEvents: 'none', willChange: 'opacity' };
      const frontTone = node('dt-paper-front-tone', front, toneStyle);
      const backTone = node('dt-paper-back-tone', back, toneStyle);
      segments.push({ plane, frontTone, backTone });
    }
    restoreScroll(overlay);
    from.style.visibility = 'hidden';
    from.style.pointerEvents = 'none';

    const handle = { id: 0 };
    let settled = false;
    let resolvePromise;
    let rejectPromise;
    const promise = new Promise((resolve, reject) => {
      resolvePromise = resolve;
      rejectPromise = reject;
    });

    function finish(cancelledTurn) {
      if (settled) return promise;
      settled = true;
      cancelAnimationFrame(handle.id);
      if (signal) signal.removeEventListener('abort', abort);
      let failure;
      // Commit the new real DOM while the completed temporary sheet is still covering it.
      if (!cancelledTurn && onFinish) {
        try { onFinish(); } catch (error) { failure = error; }
      }
      from.style.visibility = previous.visibility;
      from.style.pointerEvents = previous.pointerEvents;
      overlay.remove();
      if (madeRelative && stage.style.position === 'relative') stage.style.position = previous.position;
      if (active.get(stage)?.cancel === abort) active.delete(stage);
      if (failure) rejectPromise(failure);
      else resolvePromise(cancelledTurn ? { cancelled: true } : { finished: true, reducedMotion: false });
      return promise;
    }

    function abort() { finish(true); }
    active.set(stage, { cancel: abort });
    if (signal) signal.addEventListener('abort', abort, { once: true });

    function draw(progress) {
      // The hinge rotates while the free edge leads it. Midpoint integration keeps
      // adjacent strip endpoints identical, even while the leaf changes curvature.
      const phase = smooth(progress);
      const bend = 1.18 * Math.sin(Math.PI * phase);
      const xs = [0];
      const zs = [0];
      const angles = [];
      for (let j = 0; j < count; j += 1) {
        const u = (j + .5) / count;
        const angle = clamp(Math.PI * phase + bend * (2 * u - 1), 0, Math.PI);
        angles.push(angle);
        xs.push(xs[j] + Math.cos(angle) * segmentWidth);
        zs.push(zs[j] + Math.sin(angle) * segmentWidth);
      }
      for (let i = 0; i < count; i += 1) {
        const j = dir === 1 ? count - 1 - i : i;
        const angle = angles[j];
        const x = dir === 1 ? spine - xs[j + 1] : spine + xs[j];
        const z = dir === 1 ? zs[j + 1] : zs[j];
        const degrees = dir * angle * 360 / TAU;
        const segment = segments[i];
        segment.plane.style.transform = `translate3d(${x.toFixed(3)}px,0,${(z + 2).toFixed(3)}px) rotateY(${degrees.toFixed(3)}deg)`;
        const shade = .18 * Math.sin(angle) + .055 * Math.sin(Math.PI * phase);
        segment.frontTone.style.opacity = shade.toFixed(3);
        segment.backTone.style.opacity = (shade * .85).toFixed(3);
      }
      const projection = xs[count];
      const shadowWidth = Math.max(leafWidth * .18, Math.abs(projection) + leafWidth * .15);
      const freeEdge = dir === 1 ? spine - projection : spine + projection;
      const shadowLeft = Math.min(spine, freeEdge) - leafWidth * .08;
      castShadow.style.transform = `translate3d(${shadowLeft.toFixed(2)}px,0,1px) scaleX(${(shadowWidth / leafWidth).toFixed(4)})`;
      castShadow.style.opacity = (.56 * Math.sin(Math.PI * phase)).toFixed(3);
      // Data hook is useful for an honest visual inspection of the actual mid-turn state.
      overlay.dataset.paperProgress = progress.toFixed(3);
    }

    // Animate progress from one value to another. Resolves when the tween ends or the scene settles.
    function tween(fromProgress, toProgress, duration, ease) {
      return new Promise(resolve => {
        const started = performance.now();
        function frame(now) {
          if (settled) { resolve(); return; }
          if (!stage.isConnected || !from.isConnected) { finish(true); resolve(); return; }
          const t = clamp((now - started) / Math.max(1, duration), 0, 1);
          draw(fromProgress + (toProgress - fromProgress) * ease(t));
          if (t < 1) handle.id = requestAnimationFrame(frame);
          else resolve();
        }
        handle.id = requestAnimationFrame(frame);
      });
    }

    return { draw, finish, tween, promise, overlay, isSettled: () => settled };
  }

  /**
   * Animate a real segmented, bending sheet over a page or a two-page spread.
   * Resolves {finished:true, reducedMotion} or {cancelled:true}.
   */
  function turn(options) {
    const { duration = 1180, freezeAt } = options || {};
    if (!options || !(options.stage instanceof Element) || !(options.from instanceof Element) || !(options.to instanceof Element)) {
      return Promise.reject(new TypeError('DaytrippingPaper.turn requires stage, from and to elements.'));
    }
    if (options.signal && options.signal.aborted) return Promise.resolve({ cancelled: true });
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || duration <= 0) {
      cancelled(options.stage);
      try {
        if (options.onFinish) options.onFinish();
        return Promise.resolve({ finished: true, reducedMotion: Boolean(reduced) });
      } catch (error) { return Promise.reject(error); }
    }
    let scene;
    try { scene = mount(options); } catch (error) { return Promise.reject(error); }
    if (Number.isFinite(freezeAt)) {
      // Explicit development-only inspection hook. cancel(stage) releases it.
      scene.draw(clamp(freezeAt, 0, 1));
      return scene.promise;
    }
    scene.draw(0);
    scene.tween(0, 1, Math.max(160, duration), t => t).then(() => scene.finish(false));
    return scene.promise;
  }

  /**
   * Interactive turn that follows a finger or pointer.
   *   const sheet = DaytrippingPaper.drag({stage, from, to, direction, spread, duration, onFinish});
   *   sheet.set(0..1)          // draw the sheet at this progress
   *   sheet.release(true|false) // settle forward (commits via onFinish) or fall back (no commit)
   *   sheet.cancel()            // drop it immediately, no commit
   * `release` resolves {finished:true} or {cancelled:true}. The caller decides motion
   * preferences: do not start a drag when reduced motion is requested.
   */
  function drag(options) {
    const { duration = 1100 } = options || {};
    const scene = mount(options);
    let progress = 0;
    scene.draw(0);
    return {
      set(value) {
        if (scene.isSettled()) return;
        progress = clamp(value, 0, 1);
        scene.draw(progress);
      },
      progress() { return progress; },
      release(commit) {
        if (scene.isSettled()) return scene.promise;
        const target = commit ? 1 : 0;
        const distance = Math.abs(target - progress);
        // Settle gently: decelerate into the final position without bouncing.
        const ms = Math.max(140, duration * distance * .7);
        const ease = t => 1 - Math.pow(1 - t, 2.4);
        return scene.tween(progress, target, ms, ease).then(() => {
          progress = target;
          return scene.finish(!commit);
        });
      },
      cancel() { return scene.finish(true); },
      isActive() { return !scene.isSettled(); }
    };
  }

  window.DaytrippingPaper = Object.freeze({
    turn,
    drag,
    cancel: cancelled,
    isTurning: stage => active.has(stage)
  });
}());
