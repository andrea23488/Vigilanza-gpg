// Calcolo puro dello spazio verticale per la griglia mensile.
export function calcolaLayoutGrigliaCalendario({
  viewportHeight,
  topHeight,
  bottomHeight,
  contentPaddingBottom = 12,
  weekCount,
  minCellHeight,
  rowGap = 4,
  weekMinHeights = [],
}) {
  const weeks = Math.max(1, Math.floor(Number(weekCount) || 1));
  const cellMinimum = Math.max(1, Number(minCellHeight) || 1);
  const minimumGridHeight = Array.from({ length: weeks }, (_, week) =>
    Math.max(cellMinimum, Number(weekMinHeights[week]) || 0)
  ).reduce((total, height) => total + height, 0) + (weeks - 1) * rowGap;
  const availableHeight = Math.max(
    0,
    Number(viewportHeight || 0) - Number(topHeight || 0) - Number(bottomHeight || 0) - Number(contentPaddingBottom || 0),
  );
  const fits = availableHeight >= minimumGridHeight;

  return {
    availableHeight,
    minimumGridHeight,
    gridHeight: fits ? availableHeight : minimumGridHeight,
    fits,
    scrollEnabled: !fits,
  };
}
