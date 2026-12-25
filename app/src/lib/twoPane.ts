/** Two-pane width maths (R15-14). Left width so the gutter is centred on splitX; null = use equal flex panes. */
export const MIN_LEFT = 280;

export function leftPaneWidth(splitX: number, gutter: number, containerX: number | null, minLeft = MIN_LEFT): number | null {
  if (containerX == null) return null;
  const w = splitX - gutter / 2 - containerX;
  return w >= minLeft ? w : null;
}

/** Rows of `n` items, for a grid inside a single-column FlatList. */
export function chunk<T>(items: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}

/** Visit pages: two panes when expanded or in book posture; one column at large text, like the map page. */
export function visitTwoPanes(expanded: boolean, book: boolean, fontScale: number): boolean {
  return (expanded || book) && fontScale < 1.35;
}
