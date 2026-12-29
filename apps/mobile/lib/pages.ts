/** Rows on one page of every list: even, so a grid of two has no gap at its end. */
export const PAGE = 24;

/** The page numbers to show, at most five places; null is a gap ("…"). */
export function pageSlots(page: number, last: number): (number | null)[] {
  if (last <= 5) return Array.from({ length: last }, (_, i) => i + 1);
  if (page <= 3) return [1, 2, 3, null, last];
  if (page >= last - 2) return [1, null, last - 2, last - 1, last];
  return [1, null, page, null, last];
}

/** Rows on one page of the GST lists, which are read a page at a time rather than scrolled. */
export const GST_PAGE = 10;
