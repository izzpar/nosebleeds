// Guest ratings: a signed-out visitor picks a rating first. We keep that draft
// in this browser, send them to create a free account, and once they are signed
// in the game page saves it for real (see "pending rating" in game/[id]/page.js).
// Nothing here talks to the server; the draft is saved later through the normal
// signed-in rating path, so it gets the same database rules as any rating.

const KEY = "nb_pending_rating";
export const PENDING_KEY = KEY; // for pages that watch this key change in another tab
const TAB_KEY = "nb_pending_rating_tab"; // sessionStorage: the ts of the draft THIS tab wrote
const MAX_AGE_MS = 24 * 60 * 60 * 1000; // a day-old draft is stale; drop it
const CLOCK_SLACK_MS = 5 * 60 * 1000; // a draft dated further ahead than this is not one we wrote
const OWN_TAB_MS = 30 * 60 * 1000; // how long "the person signing in is the person who rated" holds
const SPORTS = ["nfl", "mlb", "nba", "nhl"];

// draft: {
//   gameId: string (ESPN event id, digits), sport: "nfl" | "mlb" | "nba" | "nhl",
//   rating: number 1–10 (0.5 steps),
//   label?: string  e.g. "PIT @ CLE" (for "your 8.5 for PIT @ CLE is waiting"),
//   fields?: object  optional extras from the full rating sheet (worthIt, refR,
//                    entR, mvp, letdown, review, watchHow, moods, ...)
// }
export function savePendingRating(draft) {
  try {
    if (!isValid(draft)) return false;
    const ts = Date.now();
    localStorage.setItem(KEY, JSON.stringify({ ...draft, gameId: String(draft.gameId), ts }));
    // Remember that this tab wrote it (see draftFromThisTab). Best effort.
    try { sessionStorage.setItem(TAB_KEY, String(ts)); } catch (e) {}
    return true;
  } catch (e) { return false; }
}

// The stored draft, or null when there is none / it is malformed / too old.
export function readPendingRating() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    const age = Date.now() - d.ts;
    if (!isValid(d) || typeof d.ts !== "number" || age > MAX_AGE_MS || age < -CLOCK_SLACK_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return d;
  } catch (e) { return null; }
}

export function clearPendingRating() {
  try { localStorage.removeItem(KEY); } catch (e) {}
  try { sessionStorage.removeItem(TAB_KEY); } catch (e) {}
}

// True when this browser tab wrote the draft within the last half hour, so the
// person signing in here is the person who just picked the rating.
// sessionStorage is per tab and survives the trip to the login form and back
// (including the Google sign-in redirect). A draft left by an earlier visit,
// another tab, or someone else on a shared device does NOT count: the game page
// then shows it prefilled and lets the signed-in person press Save themselves,
// instead of posting it under their name on its own. The claim also ends when
// the visitor leaves the login page without signing in, or comes back from a
// Google sign-in they gave up (releasePendingTab): whoever signs in later in
// this tab may be someone else.
export function draftFromThisTab(d) {
  try {
    return !!d && sessionStorage.getItem(TAB_KEY) === String(d.ts) && Date.now() - d.ts <= OWN_TAB_MS;
  } catch (e) { return false; }
}

// This tab gives up its claim on the draft (see draftFromThisTab). The draft
// itself stays: the login page still shows it and the game page still offers
// it in the rating sheet, but it is no longer saved without a press on Save.
export function releasePendingTab() {
  try { sessionStorage.removeItem(TAB_KEY); } catch (e) {}
}

// Where the draft gets saved: that game's page (which applies it once signed in).
export function pendingGameHref(d) {
  return d.sport === "nfl" ? `/game/${d.gameId}` : `/game/${d.gameId}?sport=${d.sport}`;
}

function isValid(d) {
  return !!d && /^\d{1,20}$/.test(String(d.gameId)) && SPORTS.includes(d.sport)
    && typeof d.rating === "number" && d.rating >= 1 && d.rating <= 10;
}
