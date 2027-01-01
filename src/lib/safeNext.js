// Where to send someone after they sign in (?next= on /login).

// The pages ?next= may lead to, matched against the whole pathname. Left out
// on purpose: /api and /auth (they redirect, one of them off this site),
// /login, and /groups/join (it joins the group as soon as it loads).
const SEG = "[A-Za-z0-9%_.!~*'()-]{1,120}"; // one path segment as encodeURIComponent writes it
const ID = "[A-Za-z0-9_-]{1,64}";
const NEXT_PAGES = new RegExp("^/(?:" + [
  "", // home
  "game/\\d{1,20}",
  "u/[A-Za-z0-9_.-]{1,40}",
  `list/${ID}`,
  "team/(?:nfl|mlb|nba|nhl)/[A-Za-z]{2,4}",
  `tennis/${ID}`,
  `compare/${SEG}/${SEG}`,
  `player/${SEG}`,
  `groups/(?!join$)${ID}`,
  "recap(?:/[a-z0-9]{1,10}/[0-9-]{1,10})?", // the list, a week (season/week) or a day (sport/date)
  "leaderboard", "predictions", "predictions/breakdown", "trending", "live", "streak", "about",
].join("|") + ")$");

// ?next= is honored only for a known page on this site, so a crafted link
// cannot send a fresh sign-in somewhere else or to a page that acts on load.
// Browser only (it compares against this site's origin): call it from an event
// handler, not while rendering.
export function safeNextPath(raw) {
  if (typeof raw !== "string" || !raw || raw.length > 300) return null;
  if (raw[0] !== "/" || raw.includes("//") || raw.includes("\\")) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(raw)) return null;
  try {
    const u = new URL(raw, window.location.origin);
    if (u.origin !== window.location.origin) return null;
    // Test the pathname the browser would really load ("/./" and "/../"
    // already resolved), not the text of the link.
    if (!NEXT_PAGES.test(u.pathname)) return null;
    return u.pathname + u.search;
  } catch (e) { return null; }
}

// Google sign-in returns to the home page (/auth/callback), not to the login
// form, so ?next= would be lost on that path. The login form keeps it here for
// this tab only, and AuthProvider reads it once when the session appears.
const LOGIN_NEXT = "nb_login_next";
const LOGIN_NEXT_MS = 10 * 60 * 1000; // a sign-in takes seconds; an older note is stale

export function keepLoginNext(raw) {
  try {
    const path = safeNextPath(raw);
    if (path && path !== "/") sessionStorage.setItem(LOGIN_NEXT, JSON.stringify({ path, ts: Date.now() }));
    else sessionStorage.removeItem(LOGIN_NEXT);
  } catch (e) {}
}

export function dropLoginNext() {
  try { sessionStorage.removeItem(LOGIN_NEXT); } catch (e) {}
}

// The kept path (checked again), or null. Reading it removes it.
export function takeLoginNext() {
  try {
    const raw = sessionStorage.getItem(LOGIN_NEXT);
    if (!raw) return null;
    sessionStorage.removeItem(LOGIN_NEXT);
    const note = JSON.parse(raw);
    if (!note || typeof note.ts !== "number" || Math.abs(Date.now() - note.ts) > LOGIN_NEXT_MS) return null;
    const path = safeNextPath(note.path);
    return path && path !== "/" ? path : null;
  } catch (e) { return null; }
}
