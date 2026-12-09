/** Today's date in India (YYYY-MM-DD). The server runs in UTC, where the day changes at 5:30 am India time. */
export const istToday = (): string => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
