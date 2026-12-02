/** How many rows were created strictly after the given instant; `null` counts all of them. Pure. */
export function countCreatedAfter(rows: { createdAt: string }[], instant: string | null): number {
  return instant === null ? rows.length : rows.filter((row) => row.createdAt > instant).length;
}
