// Roving-Tabindex als Ersatz, wo das native focusgroup-Attribut fehlt (Firefox, Safari).
// Nicht installieren, wenn der Browser focusgroup selbst kann.
export function wireRovingFocusFallback(container, getItems, orientation = 'horizontal') {
  if (typeof HTMLElement === 'undefined' || 'focusGroup' in HTMLElement.prototype) return;

  function syncTabStops(activeEl = null) {
    const items = getItems();
    if (!items.length) return;
    const chosen = activeEl && items.includes(activeEl) ? activeEl : items[0];
    items.forEach((item) => {
      item.tabIndex = item === chosen ? 0 : -1;
    });
  }

  container.addEventListener('focusin', ({ target }) => {
    const items = getItems();
    if (items.includes(target)) syncTabStops(target);
  });

  container.addEventListener('keydown', (e) => {
    const items = getItems();
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx === -1) return;

    const rtl = getComputedStyle(container).direction === 'rtl';
    const nextKey = orientation === 'vertical' ? 'ArrowDown' : rtl ? 'ArrowLeft' : 'ArrowRight';
    const prevKey = orientation === 'vertical' ? 'ArrowUp' : rtl ? 'ArrowRight' : 'ArrowLeft';

    let nextIdx = null;
    if (e.key === nextKey) nextIdx = (idx + 1) % items.length;
    else if (e.key === prevKey) nextIdx = (idx - 1 + items.length) % items.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = items.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      syncTabStops(items[nextIdx]);
      items[nextIdx].focus();
    }
  });

  return syncTabStops;
}
