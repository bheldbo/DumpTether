import { useLayoutEffect, useRef } from 'react';

// Keep DOM and keyboard order sorted. Use the existing responsive CSS tracks
// for widths, and place each following card in the shortest available track.
export function usePackedWall(enabled: boolean, items: readonly unknown[]) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid || !enabled || !items.length || typeof ResizeObserver === 'undefined') return;

    const cards = Array.from(grid.querySelectorAll<HTMLElement>(':scope > article'));
    if (!cards.length) return;
    let lastHeight = '';
    let lastWidth = -1;
    const pack = () => {
      // Remove old placements before a narrower viewport can create implicit tracks.
      const width = grid.clientWidth;
      if (width !== lastWidth) {
        cards.forEach(card => {
          card.style.removeProperty('grid-column');
          card.style.removeProperty('grid-row');
        });
        lastWidth = width;
      }
      const style = getComputedStyle(grid);
      const columns = style.gridTemplateColumns.split(' ').length;
      const gap = parseFloat(style.rowGap) || 0;
      const heights = cards.map(card => card.getBoundingClientRect().height);
      const ends = Array<number>(columns).fill(0);
      cards.forEach((card, i) => {
        const col = ends.indexOf(Math.min(...ends));
        card.style.gridColumn = String(col + 1);
        card.style.gridRow = '1';
        card.style.top = ends[col] + 'px';
        ends[col] += heights[i] + gap;
      });
      const height = Math.ceil(Math.max(...ends) - gap) + 'px';
      if (height !== lastHeight) {
        grid.style.height = height;
        lastHeight = height;
      }
    };
    const observer = new ResizeObserver(pack);
    observer.observe(grid);
    cards.forEach(card => observer.observe(card));
    pack();
    return () => {
      observer.disconnect();
      grid.style.removeProperty('height');
      cards.forEach(card => {
        card.style.removeProperty('top');
        card.style.removeProperty('grid-column');
        card.style.removeProperty('grid-row');
      });
    };
  }, [enabled, items]);

  return ref;
}
