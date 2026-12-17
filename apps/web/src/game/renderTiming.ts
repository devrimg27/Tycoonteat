/**
 * Render timing of screens, recorded as performance measures so it can be read in a real browser:
 * - "commit:<screen>": from navigation start until React committed the new screen to the DOM.
 * - "frame:<screen>": from navigation start until the next animation frame (layout and paint).
 */
const START_MARK = 'screen-nav-start';

/** Marks the start of a navigation; call when the route changes. */
export function markNavigationStart(): void {
  performance.mark(START_MARK);
}

/** Records the commit and next-frame measures for a screen that just mounted. */
export function recordScreenRendered(screen: string): void {
  if (performance.getEntriesByName(START_MARK, 'mark').length === 0) return;
  performance.measure(`commit:${screen}`, START_MARK);
  requestAnimationFrame(() => {
    performance.measure(`frame:${screen}`, START_MARK);
  });
}
