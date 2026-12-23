// Move only the strip, including the tab's close button, without scrolling the page.
export function revealTab(trigger: HTMLButtonElement) {
  const tab = trigger.parentElement;
  const list = tab?.parentElement;
  if (!tab || !list || list.scrollWidth <= list.clientWidth) return;
  const item = tab.getBoundingClientRect();
  const frame = list.getBoundingClientRect();
  const margin = Math.max(0, Math.min(14, (frame.width - item.width) / 2));
  if (item.left < frame.left + margin) list.scrollLeft += item.left - frame.left - margin;
  else if (item.right > frame.right - margin) list.scrollLeft += item.right - frame.right + margin;
}

export function watchTabStrip(trigger: HTMLButtonElement) {
  const list = trigger.parentElement?.parentElement;
  if (!list) return;

  const updateEdges = () => {
    const remaining = list.scrollWidth - list.clientWidth - list.scrollLeft;
    const frame = list.getBoundingClientRect();
    const tabs = Array.from(list.children, (tab) => {
      const { left, right, width } = tab.getBoundingClientRect();
      const visible = Math.min(right, frame.right) - Math.max(left, frame.left);
      // Leave room for a readable label beside the reserved, hidden close button.
      const clipped = visible < width - 1;
      const fragment = clipped && visible < 112;
      const inset = !fragment && left < frame.left - 1 ? frame.left - left + 6 : 0;
      return { tab, clipped, fragment, inset };
    });
    for (const { tab, clipped, fragment, inset } of tabs) {
      if (tab instanceof HTMLElement) {
        if (inset) tab.style.setProperty('--tab-inset', inset + 'px');
        else tab.style.removeProperty('--tab-inset');
      }
      tab.toggleAttribute('data-clipped', clipped);
      tab.toggleAttribute('data-fragment', fragment);
    }
    list.toggleAttribute('data-overflow-left', list.scrollLeft > 1);
    list.toggleAttribute('data-overflow-right', remaining > 1);
  };

  function reveal() {
    revealTab(trigger);
    updateEdges();
  }

  const wheel = (event: WheelEvent) => {
    // Let the browser handle horizontal gestures, zoom and scrolling past either end.
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      Math.abs(event.deltaX) >= Math.abs(event.deltaY)
    )
      return;
    const unit =
      event.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? list.clientWidth
        : event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : 1;
    const from = list.scrollLeft;
    const to = Math.min(
      list.scrollWidth - list.clientWidth,
      Math.max(0, from + event.deltaY * unit)
    );
    if (to === from) return;
    list.scrollLeft = to;
    event.preventDefault();
  };

  reveal();
  const observer = new ResizeObserver(reveal);
  observer.observe(list);
  for (const tab of list.children) observer.observe(tab);
  list.addEventListener('scroll', updateEdges);
  list.addEventListener('wheel', wheel, { passive: false });
  return () => {
    observer.disconnect();
    list.removeEventListener('scroll', updateEdges);
    list.removeEventListener('wheel', wheel);
  };
}
