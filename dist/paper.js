/* Daytripping — curved paper renderer. No dependencies. */
(function () {
  'use strict';

  const active = new WeakMap();
  let snapshotSerial = 0;
  const TAU = Math.PI * 2;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const smooth = value => value * value * (3 - 2 * value);
  const set = (element, values) => Object.assign(element.style, values);

  function node(className, parent, styles) {
    const element = document.createElement('div');
    element.className = className;
    if (styles) set(element, styles);
    if (parent) parent.appendChild(element);
    return element;
  }

  /* Copy live control values: cloneNode alone only preserves initial attributes. */
  function snapshot(source, width, height) {
    const result = source.cloneNode(true);
    const idMap = new Map();
    const prefix = 'dt-paper-copy-' + (++snapshotSerial) + '-';
    const originalFields = [source, ...source.querySelectorAll('*')];
    const clonedFields = [result, ...result.querySelectorAll('*')];
    clonedFields.forEach(element => {
      if (element.id) idMap.set(element.id, prefix + element.id);
    });
    for (let i = 0; i < clonedFields.length; i += 1) {
      const original = originalFields[i];
      const copy = clonedFields[i];
      if (copy.id) copy.id = idMap.get(copy.id);
      copy.removeAttribute('autofocus');
      // Retain local SVG paint-server references without duplicating live IDs.
      for (const attribute of [...copy.attributes]) {
        if (attribute.name === 'id') continue;
        let value = attribute.value;
        value = value.replace(/url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/g,
          (match, id) => idMap.has(id) ? 'url(#' + idMap.get(id) + ')' : match);
        if ((attribute.name === 'href' || attribute.name === 'xlink:href') && value[0] === '#' && idMap.has(value.slice(1))) {
          value = '#' + idMap.get(value.slice(1));
        } else if (['for', 'aria-labelledby', 'aria-describedby', 'aria-controls'].includes(attribute.name)) {
          value = value.split(/\s+/).map(id => idMap.get(id) || id).join(' ');
        }
        if (value !== attribute.value) copy.setAttribute(attribute.name, value);
      }
      if (copy.tagName === 'INPUT') {
        copy.value = original.value;
        copy.checked = original.checked;
      } else if (copy.tagName === 'TEXTAREA') {
        copy.value = original.value;
        copy.textContent = original.value;
      } else if (copy.tagName === 'SELECT') {
        copy.selectedIndex = original.selectedIndex;
      } else if (copy.tagName === 'CANVAS') {
        try { copy.getContext('2d').drawImage(original, 0, 0); } catch (_) { /* Nonessential texture. */ }
      }
      if (original.scrollTop || original.scrollLeft) {
        copy.dataset.paperScrollTop = original.scrollTop;
        copy.dataset.paperScrollLeft = original.scrollLeft;
      }
      copy.style.animationPlayState = 'paused';
      copy.style.transition = 'none';
    }
    result.hidden = false;
    result.inert = true;
    result.setAttribute('aria-hidden', 'true');
    result.removeAttribute('role');
    const display = source.isConnected ? getComputedStyle(source).display : '';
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
      animation: 'none',
      transition: 'none'
    });
    // Detached elements have no computed grid/flex display yet. Let their
    // product classes resolve after mounting instead of forcing block layout.
    if (display && display !== 'none') result.style.display = display;
    else if (result.style.display === 'none') result.style.removeProperty('display');
    return result;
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
   * Animate a real segmented, bending sheet over a page or a two-page spread.
   * `from` must be mounted and measurable. `to` may be a detached element.
   * +1: RTL next, left leaf turns to the right. -1: previous, right leaf to left.
   * The engine owns only the temporary overlay. onFinish must commit `to`.
   */
  function turn(options) {
    const {
      stage, from, to,
      direction = 1,
      duration = 1180,
      spread = false,
      onFinish,
      signal,
      freezeAt
    } = options || {};

    if (!(stage instanceof Element) || !(from instanceof Element) || !(to instanceof Element)) {
      return Promise.reject(new TypeError('DaytrippingPaper.turn requires stage, from and to elements.'));
    }
    cancelled(stage);

    const rect = from.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) {
      return Promise.reject(new Error('The current book page must be visible before turning.'));
    }
    if (signal && signal.aborted) return Promise.resolve({ cancelled: true });
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || duration <= 0) {
      try {
        if (onFinish) onFinish();
        return Promise.resolve({ finished: true, reducedMotion: Boolean(reduced) });
      } catch (error) { return Promise.reject(error); }
    }

    const dir = direction >= 0 ? 1 : -1;
    const width = rect.width;
    const height = rect.height;
    const leafWidth = spread ? width / 2 : width;
    const spine = spread ? width / 2 : dir === 1 ? width : 0;
    const sourceStart = spread && dir === -1 ? leafWidth : 0;
    const backStart = spread && dir === 1 ? leafWidth : 0;
    // Keep one book-width physical sheet smooth without multiplying a whole DOM excessively.
    const count = width < 600 ? 30 : 44;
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
    const scene = node('dt-paper-scene', overlay, {
      position: 'absolute', left: '0', top: verticalOverscan + 'px',
      width: width + 'px', height: height + 'px',
      perspective: Math.max(1500, leafWidth * 4.6) + 'px',
      perspectiveOrigin: spine + 'px ' + height * 0.52 + 'px',
      transformStyle: 'preserve-3d'
    });
    const incoming = node('dt-paper-incoming', scene, {
      position: 'absolute', inset: '0', overflow: 'hidden',
      transform: 'translateZ(0px)', background: '#f8f1e3'
    });
    incoming.appendChild(snapshot(to, width, height));

    if (spread) {
      const stationaryX = dir === 1 ? leafWidth : 0;
      const stationary = node('dt-paper-stationary', scene, {
        position: 'absolute', left: stationaryX + 'px', top: '0',
        width: leafWidth + 'px', height: height + 'px', overflow: 'hidden',
        transform: 'translateZ(.4px)'
      });
      const rest = snapshot(from, width, height);
      rest.style.left = -stationaryX + 'px';
      stationary.appendChild(rest);
    }

    const castShadow = node('dt-paper-cast-shadow', scene, {
      position: 'absolute', top: '2%', height: '96%',
      width: leafWidth * .8 + 'px', left: spine + 'px',
      background: 'linear-gradient(90deg,transparent 0%,rgba(35,24,16,.62) 45%,rgba(35,24,16,.26) 70%,transparent 100%)',
      filter: 'blur(15px)', opacity: '0',
      transform: 'translateZ(1px)', pointerEvents: 'none'
    });

    const segments = [];
    for (let i = 0; i < count; i += 1) {
      const sourceX = sourceStart + i * segmentWidth;
      const overlap = i < count - 1 ? .65 : 0;
      const backX = backStart + leafWidth - (i + 1) * segmentWidth - overlap;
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
        background: '#f8f1e3'
      };
      const front = node('dt-paper-front', plane, { ...commonFace, transform: 'translateZ(.12px)' });
      const frontContent = snapshot(from, width, height);
      frontContent.style.left = -sourceX + 'px';
      front.appendChild(frontContent);
      const back = node('dt-paper-back', plane, {
        ...commonFace, transform: 'rotateY(180deg) translateZ(.12px)'
      });
      const backContent = snapshot(to, width, height);
      backContent.style.left = -backX + 'px';
      back.appendChild(backContent);
      const frontTone = node('dt-paper-front-tone', front, {
        position: 'absolute', inset: '0', background: '#342619', opacity: '0',
        pointerEvents: 'none'
      });
      const backTone = node('dt-paper-back-tone', back, {
        position: 'absolute', inset: '0', background: '#342619', opacity: '0',
        pointerEvents: 'none'
      });
      segments.push({ plane, frontTone, backTone });
    }
    restoreScroll(overlay);
    from.style.visibility = 'hidden';
    from.style.pointerEvents = 'none';

    let handle = 0;
    let settled = false;
    let resolvePromise;
    let rejectPromise;
    const started = performance.now();
    const promise = new Promise((resolve, reject) => {
      resolvePromise = resolve;
      rejectPromise = reject;
    });

    function finish(cancelledTurn) {
      if (settled) return;
      settled = true;
      cancelAnimationFrame(handle);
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
      castShadow.style.width = shadowWidth + 'px';
      castShadow.style.left = (Math.min(spine, freeEdge) - leafWidth * .08) + 'px';
      castShadow.style.opacity = (.56 * Math.sin(Math.PI * phase)).toFixed(3);
      // Data hook is useful for an honest visual inspection of the actual mid-turn state.
      overlay.dataset.paperProgress = progress.toFixed(3);
    }

    function frame(now) {
      if (settled) return;
      if (!stage.isConnected || !from.isConnected) { finish(true); return; }
      const progress = clamp((now - started) / Math.max(160, duration), 0, 1);
      draw(progress);
      if (progress < 1) handle = requestAnimationFrame(frame);
      else finish(false);
    }
    if (Number.isFinite(freezeAt)) {
      // Explicit development-only inspection hook. cancel(stage) releases it.
      draw(clamp(freezeAt, 0, 1));
    } else {
      draw(0);
      handle = requestAnimationFrame(frame);
    }
    return promise;
  }

  window.DaytrippingPaper = Object.freeze({
    turn,
    cancel: cancelled,
    isTurning: stage => active.has(stage)
  });
}());
