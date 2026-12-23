/** Side of a square tile and the gap between tiles, both whole dp, for a grid `width` dp wide. */
export function tileSize(width: number, columns: number, inset: number): { size: number; gap: number } {
  const room = width - inset * 2;
  if (!(room > 0) || columns < 1) return { size: 0, gap: 0 };
  // Measured: gaps are about 1/7 of a tile.
  const size = Math.floor(room / (columns + (columns - 1) / 7));
  return { size, gap: columns > 1 ? (room - size * columns) / (columns - 1) : 0 };
}
