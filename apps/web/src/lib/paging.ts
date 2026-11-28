// Numbers for the "1–50 of 230 · Page 1 of 5" line under a paged table. Pure, tested.

export type PageInfo = {
  first: number;
  last: number;
  pageCount: number;
  hasPrev: boolean;
  hasNext: boolean;
  /** The page is after the last page while there are rows. */
  pastEnd: boolean;
};

export function pageInfo(page: number, pageSize: number, total: number): PageInfo {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize + 1;
  // A page past the end (e.g. an old link with page=99) has no rows: show 0–0, not 4901–230.
  const pastEnd = start > total;
  const first = pastEnd ? 0 : start;
  const last = pastEnd ? 0 : Math.min(total, page * pageSize);
  return { first, last, pageCount, hasPrev: page > 1, hasNext: page < pageCount, pastEnd: pastEnd && total > 0 };
}

/** A page number from the URL: a whole number from 1, else 1. */
export function parsePage(value: string | null): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}
