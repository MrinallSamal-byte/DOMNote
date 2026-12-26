// Preact 11 no longer adds "px" to bare numbers in styles.
export function px<T extends Record<string, number>>(box: T): Record<keyof T, string> {
  return Object.fromEntries(
    Object.entries(box).map(([name, value]) => [name, `${Math.round(value * 100) / 100}px`]),
  ) as Record<keyof T, string>;
}
