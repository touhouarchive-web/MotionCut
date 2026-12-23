/** Where each row starts, and at the end where the last one stops. */
export function rowTops(heights: readonly number[], from = 0): number[] {
  const tops = [from];
  for (const height of heights) tops.push(tops[tops.length - 1]! + height);
  return tops;
}

/** The row at `y`; the first or last one beyond the ends. */
export function rowAt(tops: readonly number[], y: number): number {
  let low = 0;
  let high = Math.max(0, tops.length - 2);
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (tops[middle]! <= y) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** A list cut into rows of `columns`. */
export function inRows<T>(items: readonly T[], columns: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns));
  return rows;
}
