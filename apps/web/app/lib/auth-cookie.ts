export const COOKIE = "dhagabook_rt";
export const cookieOpts = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/api/auth", maxAge: 60 * 60 * 24 * 30 };
/** Only calls made by this site's own pages may set or use the cookie. */
export const sameSite = (req: Request) => { const f = req.headers.get("sec-fetch-site"); return !f || f === "same-origin" || f === "none"; };
