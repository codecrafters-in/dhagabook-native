/** What was known when a screen last loaded its data: how many changes this phone had saved, and when. */
export interface Read { changes: number; at: number }

/** Others also enter bills, from the website or their own phone, so data older than this is read again. */
export const OLD_MS = 30_000;

/** Should a screen that shows again read its data again? Yes when something was saved from this phone since, or it is old, or it failed (`null`). */
export const isStale = (read: Read | null, changes: number, now: number): boolean => !read || read.changes !== changes || now - read.at > OLD_MS;
