/**
 * Wails v3 generated bindings type Go pointers as nullable (e.g. `(T | null)[]`).
 * This drops null/undefined entries and tolerates a null/undefined array.
 */
export function compact<T>(items: ReadonlyArray<T | null | undefined> | null | undefined): T[] {
  return (items ?? []).filter((item): item is T => item !== null && item !== undefined);
}
