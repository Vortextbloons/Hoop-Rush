/**
 * Marks a horizontal scroller with left/right fade attributes only when more
 * content exists in that direction, so the first and last items never sit
 * under a permanent mask.
 */
export function trackScrollEdges(node: HTMLElement): { destroy(): void } {
  const update = (): void => {
    const max = node.scrollWidth - node.clientWidth;
    const canScroll = max > 2;
    node.toggleAttribute('data-fade-left', canScroll && node.scrollLeft > 2);
    node.toggleAttribute('data-fade-right', canScroll && node.scrollLeft < max - 2);
  };
  const listener = (): void => {
    update();
  };
  node.addEventListener('scroll', listener, { passive: true });
  let observer: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(update);
    observer.observe(node);
  }
  window.addEventListener('resize', listener, { passive: true });
  update();
  return {
    destroy() {
      node.removeEventListener('scroll', listener);
      window.removeEventListener('resize', listener);
      observer?.disconnect();
    },
  };
}
