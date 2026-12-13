import { clear, el } from '../ui/dom.js';
import { MAX_CANVAS_DIM, MAX_CANVAS_PIXELS } from '../security/limits.js';
import { renderSafeTextLayer } from './text-layer.js';

export function buildSpreadLayout(numPages, viewMode = 'single') {
  const spreads = [];
  if (viewMode === 'single') {
    for (let p = 1; p <= numPages; p++) spreads.push([p]);
    return spreads;
  }
  if (viewMode === 'book') {
    if (numPages >= 1) spreads.push([1]);
    for (let p = 2; p <= numPages; p += 2) {
      spreads.push(p + 1 <= numPages ? [p, p + 1] : [p]);
    }
    return spreads;
  }
  // two-page
  for (let p = 1; p <= numPages; p += 2) {
    spreads.push(p + 1 <= numPages ? [p, p + 1] : [p]);
  }
  return spreads;
}

export function createPdfViewport({
  onCurrentPageChange = () => {},
  onZoomChange = () => {},
  onError = () => {}
} = {}) {
  const scroller = el('div', { className: 'reader-viewport-scroller', tabindex: '0' });
  const pagesHost = el('div', { className: 'reader-pages-host' });
  scroller.appendChild(pagesHost);

  let pdfDoc = null;
  let lastBuiltDoc = null;
  let currentMode = 'single';
  let currentReadingMode = 'original';
  let currentZoom = 1;
  let currentZoomMode = 'fit-width'; // 'fit-width' | 'fit-page' | 'custom'
  let lastComputedScale = 1;
  let currentRotation = 0;
  let searchQuery = '';
  let searchMatches = [];
  let activeMatch = null;
  let observer = null;

  const pageSlots = new Map(); // pageNum -> { wrap, canvas, textLayer, renderState, baseWidth, baseHeight }
  const activeRenderQueue = new Set();
  let renderGeneration = 0;

  let wheelTimer = null;
  let pendingWheelZoom = null;
  let wheelBaseScale = null;
  let spacePanActive = false;
  let panPanned = false;
  let panState = null;

  function computeScaleForPage(baseW, baseH) {
    const availW = Math.max(220, scroller.clientWidth - (currentMode === 'single' ? 48 : 96));
    const availH = Math.max(300, scroller.clientHeight - 48);
    let scale = currentZoom;
    if (currentZoomMode === 'fit-width') {
      const targetW = currentMode === 'single' ? availW : availW / 2;
      scale = targetW / baseW;
    } else if (currentZoomMode === 'fit-page') {
      const targetW = currentMode === 'single' ? availW : availW / 2;
      scale = Math.min(targetW / baseW, availH / baseH);
    }
    scale = Math.max(0.25, Math.min(3.5, scale));

    const maxDimScale = Math.min(MAX_CANVAS_DIM / baseW, MAX_CANVAS_DIM / baseH);
    if (scale > maxDimScale) scale = maxDimScale;
    const area = baseW * scale * (baseH * scale);
    if (area > MAX_CANVAS_PIXELS) {
      scale *= Math.sqrt(MAX_CANVAS_PIXELS / area);
    }
    return scale;
  }

  function applyReadingModeClass() {
    pagesHost.dataset.readingMode = currentReadingMode;
  }

  function releaseFarCanvases(visibleSet) {
    if (pageSlots.size <= 16) return;
    for (const [pNum, slot] of pageSlots.entries()) {
      const minVis = Math.min(...visibleSet);
      const maxVis = Math.max(...visibleSet);
      if (pNum < minVis - 3 || pNum > maxVis + 3) {
        if (slot.rendered) {
          slot.canvas.width = 0;
          slot.canvas.height = 0;
          clear(slot.textLayer);
          slot.rendered = false;
        }
      }
    }
  }

  async function renderSlot(pageNumber, slot, gen = renderGeneration) {
    const docRef = pdfDoc;
    const queueKey = `${gen}:${pageNumber}`;
    if (!docRef || slot.rendered || gen !== renderGeneration || activeRenderQueue.has(queueKey)) return;
    activeRenderQueue.add(queueKey);
    try {
      const page = await docRef.getPage(pageNumber);
      try {
        if (gen !== renderGeneration || pdfDoc !== docRef) return;
        const rot = (page.rotate + currentRotation) % 360;
        const base = page.getViewport({ scale: 1, rotation: rot });
        const scale = computeScaleForPage(base.width, base.height);
        const viewport = page.getViewport({ scale, rotation: rot });

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.max(1, Math.floor(viewport.width));
        const targetH = Math.max(1, Math.floor(viewport.height));

        slot.wrap.style.width = `${targetW}px`;
        slot.wrap.style.height = `${targetH}px`;
        slot.canvas.width = Math.min(MAX_CANVAS_DIM, Math.floor(targetW * dpr));
        slot.canvas.height = Math.min(MAX_CANVAS_DIM, Math.floor(targetH * dpr));
        slot.canvas.style.width = `${targetW}px`;
        slot.canvas.height = slot.canvas.height;
        slot.canvas.style.height = `${targetH}px`;

        const ctx = slot.canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);

        await page.render({ canvasContext: ctx, viewport }).promise;
        if (gen !== renderGeneration || pdfDoc !== docRef) return;

        const textContent = await page.getTextContent();
        if (gen !== renderGeneration || pdfDoc !== docRef) return;
        const pageMatches = searchMatches.filter((m) => m.pageNumber === pageNumber);
        renderSafeTextLayer({
          container: slot.textLayer,
          textContent,
          viewport,
          searchQuery,
          pageMatches,
          activeMatchRef: activeMatch
        });

        slot.rendered = true;
      } finally {
        page.cleanup();
      }
    } catch (err) {
      if (gen === renderGeneration) {
        onError(err instanceof Error ? err.message : 'Fehler beim Rendern der Seite.');
      }
    } finally {
      activeRenderQueue.delete(queueKey);
    }
  }

  function cancelPendingWheelZoom() {
    if (wheelTimer) {
      clearTimeout(wheelTimer);
      wheelTimer = null;
    }
    pendingWheelZoom = null;
    wheelBaseScale = null;
    pagesHost.style.transform = '';
    pagesHost.style.transformOrigin = '';
  }

  async function buildDomSlots({ anchor = null } = {}) {
    const docRef = pdfDoc;
    let scrollPreserve = null;
    if (docRef && docRef === lastBuiltDoc && pageSlots.size > 0) {
      const rect = scroller.getBoundingClientRect();
      const relX = anchor ? Math.max(0, Math.min(scroller.clientWidth, anchor.clientX - rect.left)) : scroller.clientWidth / 2;
      const relY = anchor ? Math.max(0, Math.min(scroller.clientHeight, anchor.clientY - rect.top)) : scroller.clientHeight / 2;
      scrollPreserve = {
        relX,
        relY,
        ratioX: (scroller.scrollLeft + relX) / Math.max(1, scroller.scrollWidth),
        ratioY: (scroller.scrollTop + relY) / Math.max(1, scroller.scrollHeight)
      };
    }

    const gen = ++renderGeneration;
    activeRenderQueue.clear();
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    clear(pagesHost);
    pageSlots.clear();
    if (!docRef) {
      lastBuiltDoc = null;
      return;
    }

    const firstPage = await docRef.getPage(1);
    const firstRot = (firstPage.rotate + currentRotation) % 360;
    const baseVp = firstPage.getViewport({ scale: 1, rotation: firstRot });
    firstPage.cleanup();
    if (gen !== renderGeneration || pdfDoc !== docRef) return;

    const estScale = computeScaleForPage(baseVp.width, baseVp.height);
    lastComputedScale = estScale;
    const estW = Math.round(baseVp.width * estScale);
    const estH = Math.round(baseVp.height * estScale);

    const spreads = buildSpreadLayout(pdfDoc.numPages, currentMode);
    for (const pair of spreads) {
      const spreadRow = el('div', { className: 'reader-spread' });
      for (const pageNum of pair) {
        const canvas = el('canvas', { className: 'reader-page-canvas' });
        const textLayer = el('div', { className: 'reader-text-layer' });
        const badge = el('span', { className: 'reader-page-badge' }, String(pageNum));
        const wrap = el(
          'div',
          {
            className: 'reader-page-frame',
            dataset: { pageNumber: String(pageNum) },
            style: `width:${estW}px;height:${estH}px;`
          },
          canvas,
          textLayer,
          badge
        );
        pageSlots.set(pageNum, { wrap, canvas, textLayer, rendered: false });
        spreadRow.appendChild(wrap);
      }
      pagesHost.appendChild(spreadRow);
    }

    lastBuiltDoc = docRef;
    if (scrollPreserve) {
      scroller.scrollLeft = Math.max(0, scrollPreserve.ratioX * scroller.scrollWidth - scrollPreserve.relX);
      scroller.scrollTop = Math.max(0, scrollPreserve.ratioY * scroller.scrollHeight - scrollPreserve.relY);
    }

    const visibleSet = new Set();
    observer = new IntersectionObserver(
      (entries) => {
        if (gen !== renderGeneration) return;
        for (const entry of entries) {
          const pNum = Number(entry.target.dataset.pageNumber);
          const slot = pageSlots.get(pNum);
          if (!slot) continue;
          if (entry.isIntersecting) {
            visibleSet.add(pNum);
            renderSlot(pNum, slot, gen);
          } else {
            visibleSet.delete(pNum);
          }
        }
        if (visibleSet.size > 0) {
          const firstVisible = Math.min(...visibleSet);
          onCurrentPageChange(firstVisible);
          releaseFarCanvases(visibleSet);
        }
      },
      { root: scroller, rootMargin: '600px 0px', threshold: 0.05 }
    );

    for (const [, slot] of pageSlots) {
      observer.observe(slot.wrap);
    }
    applyReadingModeClass();
  }

  async function setDocument(doc, { initialPage = 1 } = {}) {
    cancelPendingWheelZoom();
    pdfDoc = doc;
    await buildDomSlots();
    if (initialPage > 1) {
      scrollToPage(initialPage);
    }
  }

  function scrollToPage(pageNumber) {
    const slot = pageSlots.get(pageNumber);
    if (!slot) return;
    slot.wrap.scrollIntoView({ behavior: 'auto', block: 'start' });
    renderSlot(pageNumber, slot);
    onCurrentPageChange(pageNumber);
  }

  async function setLayoutOptions({ viewMode, readingMode, zoom, zoomMode, rotation } = {}) {
    let needsRebuild = false;
    if (viewMode && viewMode !== currentMode) {
      currentMode = viewMode;
      needsRebuild = true;
    }
    if (zoom !== undefined && zoom !== currentZoom) {
      currentZoom = zoom;
      needsRebuild = true;
    }
    if (zoomMode && zoomMode !== currentZoomMode) {
      currentZoomMode = zoomMode;
      needsRebuild = true;
    }
    if (rotation !== undefined && rotation !== currentRotation) {
      currentRotation = ((rotation % 360) + 360) % 360;
      needsRebuild = true;
    }
    if (readingMode && readingMode !== currentReadingMode) {
      currentReadingMode = readingMode;
      applyReadingModeClass();
    }
    if (needsRebuild && pdfDoc) {
      cancelPendingWheelZoom();
      await buildDomSlots();
    }
  }

  async function setSearchHighlights({ query, matches, activeMatch: active }) {
    searchQuery = query || '';
    searchMatches = matches || [];
    activeMatch = active || null;
    for (const [pNum, slot] of pageSlots.entries()) {
      if (slot.rendered) {
        slot.rendered = false;
        await renderSlot(pNum, slot);
      }
    }
    if (activeMatch) {
      scrollToPage(activeMatch.pageNumber);
    }
  }

  function getResolvedScale() {
    if (!pdfDoc) return currentZoom;
    if (currentZoomMode === 'custom') return currentZoom;
    return lastComputedScale || currentZoom;
  }

  function getResolvedZoomPercent() {
    return Math.round(getResolvedScale() * 100);
  }

  function setSpacePanMode(active) {
    const next = Boolean(active);
    if (next && !spacePanActive) {
      panPanned = false;
    }
    spacePanActive = next;
    scroller.classList.toggle('is-pan-ready', next);
  }

  function didPanSinceSpace() {
    return panPanned;
  }

  function scrollByViewport(direction) {
    const step = Math.max(120, Math.round(scroller.clientHeight * 0.88));
    scroller.scrollBy({ top: step * direction, behavior: 'auto' });
  }

  function canScrollHorizontally() {
    return scroller.scrollWidth > scroller.clientWidth + 4;
  }

  function onWheel(e) {
    if (!pdfDoc) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const base = pendingWheelZoom ?? (currentZoomMode === 'custom' ? currentZoom : getResolvedScale());
      if (wheelBaseScale === null) wheelBaseScale = base;

      let delta = e.deltaY;
      if (e.deltaMode === 1) delta *= 32;
      else if (e.deltaMode === 2) delta *= 200;
      delta = Math.max(-120, Math.min(120, delta));

      const factor =
        e.deltaMode === 0 && Math.abs(e.deltaY) < 40
          ? Math.exp(-delta * 0.008)
          : (e.deltaY < 0 ? 1.12 : 1 / 1.12);

      const nextZoom = Math.max(0.3, Math.min(3, Math.round(base * factor * 100) / 100));
      pendingWheelZoom = nextZoom;

      const ratio = nextZoom / Math.max(0.1, wheelBaseScale);
      const rect = pagesHost.getBoundingClientRect();
      const originX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const originY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
      pagesHost.style.transformOrigin = `${originX}px ${originY}px`;
      pagesHost.style.transform = `scale(${ratio})`;

      onZoomChange(nextZoom, 'custom');

      const anchor = { clientX: e.clientX, clientY: e.clientY };
      if (wheelTimer) clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        wheelTimer = null;
        const committed = pendingWheelZoom;
        pendingWheelZoom = null;
        wheelBaseScale = null;
        pagesHost.style.transform = '';
        pagesHost.style.transformOrigin = '';
        if (committed !== null && pdfDoc) {
          currentZoom = committed;
          currentZoomMode = 'custom';
          buildDomSlots({ anchor }).catch(() => {});
        }
      }, 90);
      return;
    }

    if (e.shiftKey && !e.altKey && e.deltaY !== 0 && e.deltaX === 0) {
      if (scroller.scrollWidth > scroller.clientWidth + 2) {
        e.preventDefault();
        scroller.scrollLeft += e.deltaY;
      }
    }
  }

  function onPointerDown(e) {
    if (!pdfDoc) return;
    const isMiddle = e.button === 1;
    const isSpaceLeft = e.button === 0 && spacePanActive;
    if (!isMiddle && !isSpaceLeft) return;
    e.preventDefault();
    panState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startLeft: scroller.scrollLeft,
      startTop: scroller.scrollTop,
      moved: false
    };
    scroller.classList.add('is-panning');
    try {
      scroller.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  function onPointerMove(e) {
    if (!panState || e.pointerId !== panState.pointerId) return;
    const dx = e.clientX - panState.startX;
    const dy = e.clientY - panState.startY;
    if (!panState.moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
      panState.moved = true;
      if (spacePanActive) panPanned = true;
    }
    scroller.scrollLeft = panState.startLeft - dx;
    scroller.scrollTop = panState.startTop - dy;
  }

  function endPan(e) {
    if (!panState) return;
    if (e && e.pointerId !== undefined && e.pointerId !== panState.pointerId) return;
    try {
      if (panState.pointerId !== undefined) scroller.releasePointerCapture(panState.pointerId);
    } catch {
      // ignore
    }
    panState = null;
    scroller.classList.remove('is-panning');
  }

  scroller.addEventListener('wheel', onWheel, { passive: false });
  scroller.addEventListener('pointerdown', onPointerDown);
  scroller.addEventListener('pointermove', onPointerMove);
  scroller.addEventListener('pointerup', endPan);
  scroller.addEventListener('pointercancel', endPan);

  let lastScrollerW = 0;
  let resizeTimer = null;
  const resizeObs =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver((entries) => {
          const w = entries[0]?.contentRect?.width || 0;
          if (!pdfDoc || currentZoomMode === 'custom' || Math.abs(w - lastScrollerW) < 12) return;
          lastScrollerW = w;
          if (resizeTimer) clearTimeout(resizeTimer);
          resizeTimer = setTimeout(() => {
            if (pdfDoc) buildDomSlots().catch(() => {});
          }, 90);
        })
      : null;
  if (resizeObs) resizeObs.observe(scroller);

  async function refit() {
    if (!pdfDoc || currentZoomMode === 'custom') return;
    lastScrollerW = scroller.clientWidth;
    await buildDomSlots();
  }

  function destroy() {
    renderGeneration++;
    activeRenderQueue.clear();
    cancelPendingWheelZoom();
    scroller.removeEventListener('wheel', onWheel);
    scroller.removeEventListener('pointerdown', onPointerDown);
    scroller.removeEventListener('pointermove', onPointerMove);
    scroller.removeEventListener('pointerup', endPan);
    scroller.removeEventListener('pointercancel', endPan);
    if (resizeObs) resizeObs.disconnect();
    if (resizeTimer) clearTimeout(resizeTimer);
    if (observer) observer.disconnect();
    for (const [, slot] of pageSlots) {
      slot.canvas.width = 0;
      slot.canvas.height = 0;
    }
    pageSlots.clear();
    clear(pagesHost);
    pdfDoc = null;
    lastBuiltDoc = null;
  }

  return {
    element: scroller,
    setDocument,
    scrollToPage,
    setLayoutOptions,
    setSearchHighlights,
    getResolvedScale,
    getResolvedZoomPercent,
    setSpacePanMode,
    didPanSinceSpace,
    scrollByViewport,
    canScrollHorizontally,
    refit,
    destroy
  };
}
