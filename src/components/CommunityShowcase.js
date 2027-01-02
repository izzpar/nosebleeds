"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { sbFetch, sbJson } from "@/lib/sbrest";
import { avgColor, onColor, readable } from "@/lib/colors";
import { isSampleAccount, isTestReview } from "@/lib/samples";

// What the community is saying, for someone who has never been here: how
// differently each team's fans rated the same game, and the newest reviews.
//   variant "strip"   -> one slim sideways-scrolling row (phones)
//   variant "sidebar" -> stacked sections for a ~320px column (desktop)
//   compact (sidebar only) -> just "Fans can't agree" and "Latest reviews",
//                             without the "More in Discover" link
// Loads its own data and keeps it for the visit, checking for newer ratings
// every few minutes. The sidebar renders nothing until there is something real
// to show; the strip holds its height while loading so the games do not jump.

const SPORTS = ["nfl", "mlb", "nba", "nhl"];
// Profiles store the NFL favorite as `favorite_team`; the others per sport.
const FAV_COLUMN = { nfl: "favorite_team", mlb: "favorite_team_mlb", nba: "favorite_team_nba", nhl: "favorite_team_nhl" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RATINGS_QUERY = "ratings?public=eq.true&rating=not.is.null&order=created_at.desc&limit=400"
  + "&select=id,user_id,game_id,sport,rating,review,away_team,home_team,away_score,home_score,week,season,game_date,created_at";
const PROFILE_COLUMNS = "user_id,handle,display_name,favorite_team,favorite_team_mlb,favorite_team_nba,favorite_team_nhl";

const SPLIT_TITLE = "Fans can't agree";
const REVIEWS_TITLE = "Latest reviews";
const DIVISIVE_TITLE = "Most divisive";
const TOP_TITLE = "Highest rated";
const RECENT_TITLE = "Recently rated";
const MIN_RANKED = 3; // ratings a game needs to be ranked, and ranked games needed to show a ranking

// 1–10 color scale (matches the rest of the app)
function rc(r) {
  const n = Math.round(r);
  if (n <= 1) return "#7f1d1d";
  if (n === 2) return "#dc2626";
  if (n === 3) return "#f87171";
  if (n === 4) return "#fb923c";
  if (n === 5) return "#fbbf24";
  if (n === 6) return "#facc15";
  if (n === 7) return "#a3e635";
  if (n === 8) return "#4ade80";
  if (n === 9) return "#22c55e";
  return "#15803d";
}

// "#rrggbb" -> "rgba(r,g,b,a)" for soft chip backgrounds
function tint(hex, alpha) {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${alpha})`;
}

// The solid color you end up seeing when tint(hex, alpha) lies on a card.
const CARD_RGB = [24, 24, 27]; // bg-zinc-900
function tintOnCard(hex, alpha) {
  const v = parseInt(hex.slice(1), 16);
  return "#" + [v >> 16, v >> 8, v].map((c, i) => Math.round((c & 255) * alpha + CARD_RGB[i] * (1 - alpha)).toString(16).padStart(2, "0")).join("");
}

/* ---------- turning rows into things worth showing ---------- */

const text = (v) => (typeof v === "string" ? v.trim() : "");
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const clip = (s, max) => { const c = Array.from(s); return c.length > max ? `${c.slice(0, max - 1).join("")}…` : s; };
const oneRating = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1)); // one person's rating: "8" or "7.5"
const ratingsLabel = (n) => `${n} ${n === 1 ? "rating" : "ratings"}`;
const gameHref = (g) => (g.sport === "nfl" ? `/game/${g.id}` : `/game/${g.id}?sport=${g.sport}`);

function score(v) {
  const n = typeof v === "number" ? v : parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

// "WSH 23–19 DAL", or "WSH @ DAL" when no row holds a real score
function matchup(g) {
  const away = clip(g.away, 14), home = clip(g.home, 14);
  return g.awayScore != null && g.homeScore != null ? `${away} ${g.awayScore}–${g.homeScore} ${home}` : `${away} @ ${home}`;
}

// Keep only rows we can stand behind: a real sport, both teams named, a
// numeric game id (it goes into a link) and a rating on the 1–10 scale.
function cleanRows(raw) {
  const rows = [];
  for (const r of raw) {
    if (!r || typeof r !== "object" || isSampleAccount(r.user_id)) continue;
    const sport = text(r.sport).toLowerCase();
    const away = text(r.away_team), home = text(r.home_team);
    const id = String(r.game_id ?? "").trim();
    const rating = Number(r.rating);
    if (!SPORTS.includes(sport) || !away || !home || !/^\d{1,20}$/.test(id)) continue;
    if (!Number.isFinite(rating) || rating <= 0 || rating > 10) continue;
    const userId = text(r.user_id).toLowerCase();
    rows.push({
      id, sport, away, home, rating,
      awayScore: score(r.away_score), homeScore: score(r.home_score),
      review: text(r.review),
      rowId: UUID.test(text(r.id)) ? text(r.id).toLowerCase() : null,
      userId: UUID.test(userId) ? userId : null,
      time: Date.parse(text(r.created_at)) || 0,
    });
  }
  return rows.sort((a, b) => b.time - a.time); // newest first
}

function groupGames(rows) {
  const byGame = new Map();
  for (const r of rows) {
    const key = `${r.sport}:${r.id}`;
    if (!byGame.has(key)) byGame.set(key, []);
    byGame.get(key).push(r);
  }
  const pairOf = (r) => `${r.away.toUpperCase()}|${r.home.toUpperCase()}`;
  const games = [];
  for (const [key, all] of byGame) {
    // A few old rows carry the wrong teams for their game id. Keep the matchup
    // most rows agree on (the newest wins a tie) so the teams, score and
    // ratings shown together really belong together.
    const tally = new Map();
    for (const r of all) tally.set(pairOf(r), (tally.get(pairOf(r)) || 0) + 1);
    let pair = pairOf(all[0]);
    for (const r of all) if (tally.get(pairOf(r)) > tally.get(pair)) pair = pairOf(r);
    const rows = all.filter((r) => pairOf(r) === pair);
    const head = rows[0];
    // A row keeps the score from the moment it was made: 0 to 0 before kickoff,
    // a partial score during the game. Scores only go up, so the row with the
    // highest total is the closest to the final, and 0 to 0 is not shown at all.
    let scored = null;
    for (const r of rows) {
      if (r.awayScore == null || r.homeScore == null || r.awayScore + r.homeScore <= 0) continue;
      if (!scored || r.awayScore + r.homeScore > scored.awayScore + scored.homeScore) scored = r;
    }
    const values = rows.map((r) => r.rating);
    const avg = mean(values);
    games.push({
      key, id: head.id, sport: head.sport, away: head.away, home: head.home,
      awayScore: scored ? scored.awayScore : null, homeScore: scored ? scored.homeScore : null,
      rows, count: rows.length, avg, time: head.time,
      low: Math.min(...values), high: Math.max(...values),
      spread: Math.sqrt(mean(values.map((v) => (v - avg) ** 2))),
    });
  }
  return games;
}

// Group one game's ratings by who the rater roots for IN THAT SPORT: the away
// team, the home team, or neither (no account, or no favorite set = neutral).
// It counts as a split when at least two groups rated it and their averages
// sit 1.5 or more apart.
function fanSplit(game, profiles) {
  const sides = { away: [], home: [], neutral: [] };
  for (const r of game.rows) {
    const fav = text(r.userId ? profiles.get(r.userId)?.[FAV_COLUMN[game.sport]] : "").toUpperCase();
    const side = fav && fav === game.away.toUpperCase() ? "away" : fav && fav === game.home.toUpperCase() ? "home" : "neutral";
    sides[side].push(r.rating);
  }
  const away = clip(game.away, 12), home = clip(game.home, 12);
  const chips = [
    { side: "away", label: `${away} fans`, short: away },
    { side: "home", label: `${home} fans`, short: home },
    { side: "neutral", label: "Neutral", short: "Neutral" },
  ].filter((c) => sides[c.side].length > 0).map((c) => ({ ...c, avg: mean(sides[c.side]) }));
  if (chips.length < 2) return null;
  const avgs = chips.map((c) => c.avg);
  const gap = Math.max(...avgs) - Math.min(...avgs);
  return gap >= 1.5 - 1e-9 ? { chips, gap } : null;
}

// Reviewer's first name. Never an email address, never a long string.
function firstName(profile) {
  const first = (text(profile?.display_name) || text(profile?.handle)).split(/\s+/)[0] || "";
  if (!first || first.includes("@")) return "A fan";
  return clip(first, 16);
}

// One line of review, cut at a word near 120 characters.
function clipQuote(review, max = 120) {
  const chars = Array.from(review.replace(/\s+/g, " ").trim());
  if (chars.length <= max) return chars.join("");
  const cut = chars.slice(0, max).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, "")}…`;
}

function build(rawRatings, rawProfiles) {
  const profiles = new Map();
  for (const p of rawProfiles) {
    const id = text(p?.user_id).toLowerCase();
    if (id) profiles.set(id, p);
  }
  const games = groupGames(cleanRows(rawRatings));
  const base = (g) => ({ href: gameHref(g), matchup: matchup(g), sport: g.sport.toUpperCase(), count: g.count });
  const gameItem = (g, title, note) => ({ kind: "game", key: `${title}:${g.key}`, gameKey: g.key, ...base(g), title, note, avg: g.avg });

  const splits = games.map((g) => ({ g, split: fanSplit(g, profiles) })).filter((x) => x.split)
    .sort((a, b) => b.split.gap - a.split.gap || b.g.count - a.g.count || b.g.time - a.g.time)
    .map(({ g, split }) => ({ kind: "split", key: `split:${g.key}`, gameKey: g.key, ...base(g), chips: split.chips }));

  // Newest written reviews, at most two per game so one busy game can't fill the list.
  const reviews = [];
  const perGame = new Map();
  const newest = games.flatMap((g) => g.rows.map((r) => ({ g, r }))).sort((a, b) => b.r.time - a.r.time);
  for (const { g, r } of newest) {
    if (r.review.length < 3 || isTestReview(r.review)) continue;
    const seen = perGame.get(g.key) || 0;
    if (seen >= 2) continue;
    perGame.set(g.key, seen + 1);
    reviews.push({
      kind: "review", key: `review:${g.key}:${reviews.length}`, gameKey: g.key, ...base(g),
      ...(r.rowId ? { href: `${gameHref(g)}#review-${r.rowId}` } : {}), // lands on the review itself
      rating: r.rating, quote: clipQuote(r.review), name: firstName(r.userId ? profiles.get(r.userId) : null),
    });
    if (reviews.length >= 8) break;
  }

  // Stand-ins for when no game has a fan split yet.
  const divisive = games.filter((g) => g.count >= 3 && g.spread >= 1)
    .sort((a, b) => b.spread - a.spread || b.count - a.count)
    .map((g) => gameItem(g, DIVISIVE_TITLE, `Ratings from ${oneRating(g.low)} to ${oneRating(g.high)} · ${ratingsLabel(g.count)}`));
  // One fan's 10 is not a ranking. Until enough games have enough ratings, the
  // newest rated games are listed instead, under a title that says so.
  const ranked = games.filter((g) => g.count >= MIN_RANKED && g.avg >= 7);
  const isRanking = ranked.length >= MIN_RANKED;
  const topTitle = isRanking ? TOP_TITLE : RECENT_TITLE;
  const top = (isRanking
    ? ranked.sort((a, b) => b.avg - a.avg || b.count - a.count || b.time - a.time)
    : [...games].sort((a, b) => b.time - a.time))
    .map((g) => gameItem(g, topTitle, `${ratingsLabel(g.count)} · ${g.sport.toUpperCase()}`));

  // Phone strip: up to 6 cards, fan splits first, then reviews.
  const lead = splits.length ? splits.slice(0, 3) : divisive.slice(0, 2);
  const strip = [...lead, ...reviews].slice(0, 6);
  for (const g of top) {
    if (strip.length >= 4) break; // only pad a thin row
    if (!strip.some((c) => (c.kind !== "review" || !isRanking) && c.gameKey === g.gameKey)) strip.push(g);
  }

  // Desktop column: titled sections, 3–4 items each.
  const sidebar = [];
  if (splits.length) sidebar.push({ title: SPLIT_TITLE, note: "Same game, rated by each side.", items: splits.slice(0, 3) });
  if (reviews.length) sidebar.push({ title: REVIEWS_TITLE, items: reviews.slice(0, splits.length >= 3 ? 3 : 4) });
  if (!splits.length && divisive.length) sidebar.push({ title: DIVISIVE_TITLE, note: "Games people rated very differently.", items: divisive.slice(0, 3) });
  const shownGames = new Set(sidebar.flatMap((s) => s.items).filter((i) => i.kind !== "review" || !isRanking).map((i) => i.gameKey));
  const itemsSoFar = sidebar.reduce((n, s) => n + s.items.length, 0);
  const moreTop = top.filter((g) => !shownGames.has(g.gameKey)).slice(0, 3);
  if (itemsSoFar <= 7 && moreTop.length) sidebar.push({ title: topTitle, items: moreTop }); // only if there is room

  return { strip, sidebar };
}

/* ---------- loading: one copy of the data, shared by every copy on the page ---------- */

// Sized around the one-minute re-check below. FRESH_MS sits just under five
// minutes, so the check that falls on the minute is not skipped by a few
// milliseconds. RETRY_MS must stay under one minute minus GIVE_UP_MS: a load
// that hangs is given up on 15 seconds in, which leaves 45 seconds until the
// next check, and that check has to be allowed to try again.
const FRESH_MS = 5 * 60000 - 10000; // a complete load is reused for about 5 minutes
const RETRY_MS = 40000;             // a failed or partial load is tried again at the first one-minute check after this wait
const GIVE_UP_MS = 15000;           // a load with no answer by then counts as failed

let cache = null;      // { strip, sidebar, partial } once loaded (both lists may be empty)
let failed = false;    // the load failed and there is nothing older to show
let loading = false;
let stale = false;     // a refresh was asked for and has not started yet
let mounted = 0;       // copies of the component on screen
let loadedAt = 0;
let lastFailure = 0;
const FAILED = { strip: [], sidebar: [] };
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const notify = () => listeners.forEach((fn) => fn());
// null = still loading. A failed first load reads as "nothing to show".
const getSnapshot = () => cache || (failed ? FAILED : null);
const getServerSnapshot = () => null;

async function load() {
  const res = await sbFetch(RATINGS_QUERY);
  if (!res.ok) throw new Error(`ratings ${res.status}`); // an error body would parse as one bogus row
  const ratings = await sbJson(res);

  // Names and favorite teams for the people behind those ratings. If this
  // part fails we still show the games, just with everyone as a neutral "fan",
  // and mark the result partial so it is loaded again soon.
  const ids = [...new Set(ratings.map((r) => text(r?.user_id).toLowerCase()).filter((id) => UUID.test(id)))];
  const chunks = [];
  for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
  let partial = false;
  const found = await Promise.all(chunks.map(async (chunk) => {
    try {
      const pRes = await sbFetch(`profiles?user_id=in.(${chunk.join(",")})&select=${PROFILE_COLUMNS}`);
      if (pRes.ok) return await sbJson(pRes);
      partial = true;
      return [];
    } catch (e) { partial = true; return []; }
  }));
  return { ...build(ratings, found.flat()), partial };
}

// Loads when there is nothing yet, when the last load was partial or failed
// (after a short wait), when the data is a few minutes old, or when a refresh
// was asked for. What is on screen stays there until the new data arrives.
function ensureLoaded() {
  if (loading) return;
  const now = Date.now();
  if (!stale) {
    if (cache && !cache.partial && now - loadedAt < FRESH_MS) return;
    if (now - lastFailure < RETRY_MS) return;
  }
  stale = false;
  loading = true;
  // A request that never answers would otherwise hold the strip's empty box
  // (and the sidebar's column) open for the rest of the visit.
  let timer;
  const gaveUp = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("showcase timed out")), GIVE_UP_MS); });
  Promise.race([load(), gaveUp])
    .then((data) => {
      cache = data;
      failed = false;
      loadedAt = Date.now();
      if (data.partial) lastFailure = loadedAt;
      notify();
    })
    .catch(() => {
      lastFailure = Date.now();
      loadedAt = 0; // whatever is cached is no longer known to be current
      if (!cache && !failed) { failed = true; notify(); }
    })
    .finally(() => {
      clearTimeout(timer);
      loading = false;
      if (stale && mounted) ensureLoaded(); // asked for while this load was running
    });
}

// Reload now, for example right after the viewer saved a rating. When no copy
// is on screen there is nobody to reload for: it loads the next time one is.
export function refreshShowcase() {
  stale = true;
  if (mounted) ensureLoaded();
}

// compact keeps only the two sections that say what this place is. When the
// data has neither, show the sections there are instead of an empty column.
function sidebarSections(data, compact) {
  if (!compact) return data.sidebar;
  const core = data.sidebar.filter((s) => s.title === SPLIT_TITLE || s.title === REVIEWS_TITLE);
  return core.length ? core : data.sidebar;
}

// For the page layout: true once it is KNOWN the sidebar has nothing to show
// (loaded with no sections, or the load failed). False while still loading, so
// the column stays reserved until then. Only reads; the component does the loading.
export function useShowcaseEmpty(compact = false) {
  const data = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return data ? sidebarSections(data, compact).length === 0 : false;
}

/* ---------- pieces ---------- */

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-red-500";

// A rating on its own color. The number is near-black on the light yellows and
// greens and white on the deep ends of the scale. `average`: the value is a
// game's average, which has its own coarser scale across the app. An average
// is colored by the number as printed (one decimal), so an 8.96 shown as
// "9.0" gets the color of 9.0, the same as on the game's card.
function RatingSquare({ value, label, className, average = false }) {
  const bg = average ? avgColor(Number(value.toFixed(1))) : rc(value);
  return (
    <span className={`shrink-0 flex items-center justify-center font-extrabold tabular-nums ${className}`} style={{ backgroundColor: bg, color: onColor(bg) }}>
      {label}
    </span>
  );
}

// One chip per group of fans: "DAL fans 3.5", "Neutral 7.5".
// `wrap`: let chips run onto a second line (sidebar). Otherwise they stay on
// one line, and three chips drop the word "fans" so they fit a 260px card.
// When space is tight only the team names give way; "Neutral" stays whole.
function SplitChips({ chips, wrap = false }) {
  const short = !wrap && chips.length > 2;
  return (
    <div className={`flex gap-1.5 ${wrap ? "flex-wrap" : "overflow-hidden"}`}>
      {chips.map((c) => {
        // A chip shows a group's average, so it takes the average scale, by the
        // number as printed (like the squares). The tint is lightened where
        // that scale is too dark to show on a card (the deep red under 2). The
        // number sits on that tint, so it is checked against the tint, not the
        // bare card.
        const shown = c.avg.toFixed(1);
        const color = readable(avgColor(Number(shown)));
        const number = readable(color, tintOnCard(color, 0.14));
        return (
          <span key={c.side} className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md border text-[11px] leading-4 font-semibold text-zinc-200 whitespace-nowrap ${c.side === "neutral" ? "shrink-0" : "min-w-0"}`}
            style={{ backgroundColor: tint(color, 0.14), borderColor: tint(color, 0.45) }}>
            <span className="truncate">{short ? c.short : c.label}</span>
            <span className="shrink-0 text-xs font-extrabold tabular-nums" style={{ color: number }}>{shown}</span>
          </span>
        );
      })}
    </div>
  );
}

// Compact card for the phone strip. Fixed height, so the row never grows.
function StripCard({ item }) {
  const shell = `h-[92px] rounded-xl bg-zinc-900 border border-zinc-800 p-2.5 overflow-hidden hover:border-zinc-600 transition-colors ${FOCUS}`;
  if (item.kind === "split") {
    return (
      <Link href={item.href} prefetch={false} className={`block ${shell}`}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[11px] leading-4 font-bold text-red-400 truncate">{SPLIT_TITLE}</span>
          <span className="text-[11px] leading-4 text-zinc-400 shrink-0">{item.sport} · {ratingsLabel(item.count)}</span>
        </div>
        <div className="text-sm font-bold text-white truncate mt-0.5">{item.matchup}</div>
        <div className="mt-1.5"><SplitChips chips={item.chips} /></div>
      </Link>
    );
  }
  if (item.kind === "review") {
    return (
      <Link href={item.href} prefetch={false} className={`flex items-center gap-2.5 ${shell}`}>
        <RatingSquare value={item.rating} label={oneRating(item.rating)} className="w-9 h-9 rounded-lg text-sm" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-[18px] text-zinc-100 line-clamp-2 break-words">“{item.quote}”</p>
          <p className="text-[11px] leading-4 text-zinc-400 truncate mt-1"><span className="font-semibold text-zinc-300">{item.name}</span> · {item.matchup}</p>
        </div>
      </Link>
    );
  }
  return (
    <Link href={item.href} prefetch={false} className={`flex items-center gap-2.5 ${shell}`}>
      <RatingSquare average value={item.avg} label={item.avg.toFixed(1)} className="w-10 h-10 rounded-xl text-base" />
      <div className="min-w-0 flex-1">
        <div className="text-[11px] leading-4 font-bold text-red-400 truncate">{item.title}</div>
        <div className="text-sm font-bold text-white truncate">{item.matchup}</div>
        <div className="text-[11px] leading-4 text-zinc-400 truncate">{item.note}</div>
      </div>
    </Link>
  );
}

// Roomier card for the desktop column.
function SideCard({ item }) {
  const shell = `rounded-xl bg-zinc-900 border border-zinc-800 p-3 hover:border-zinc-600 transition-colors ${FOCUS}`;
  if (item.kind === "split") {
    return (
      <Link href={item.href} prefetch={false} className={`block ${shell}`}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-bold text-white truncate">{item.matchup}</span>
          <span className="text-[11px] leading-4 text-zinc-400 shrink-0">{item.sport} · {ratingsLabel(item.count)}</span>
        </div>
        <div className="mt-2"><SplitChips chips={item.chips} wrap /></div>
      </Link>
    );
  }
  if (item.kind === "review") {
    return (
      <Link href={item.href} prefetch={false} className={`flex items-start gap-3 ${shell}`}>
        <RatingSquare value={item.rating} label={oneRating(item.rating)} className="w-9 h-9 rounded-lg text-sm" />
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-5 text-zinc-100 line-clamp-3 break-words">“{item.quote}”</p>
          <p className="text-xs text-zinc-400 truncate mt-1"><span className="font-semibold text-zinc-300">{item.name}</span> · {item.matchup}</p>
        </div>
      </Link>
    );
  }
  return (
    <Link href={item.href} prefetch={false} className={`flex items-center gap-3 ${shell}`}>
      <RatingSquare average value={item.avg} label={item.avg.toFixed(1)} className="w-10 h-10 rounded-xl text-base" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-white truncate">{item.matchup}</div>
        <div className="text-xs text-zinc-400 truncate">{item.note}</div>
      </div>
    </Link>
  );
}

// Last line of the desktop column. The column also sits beside the Discover
// tab itself, where this link would lead nowhere, so it is left out there.
// Only ever rendered in the browser, after the data has loaded. `replace`:
// like the tab bar, switching tabs leaves no extra step for the Back button.
function MoreInDiscover() {
  const pathname = usePathname();
  const tab = useSearchParams()?.get("tab");
  if (pathname === "/" && tab === "discover") return null;
  return (
    <Link href="/?tab=discover" replace className={`inline-flex items-center gap-1 h-9 rounded-lg text-sm font-bold text-red-400 hover:text-red-300 ${FOCUS}`}>
      More in Discover <span aria-hidden="true">→</span>
    </Link>
  );
}

export default function CommunityShowcase({ variant = "strip", compact = false }) {
  // Reads the shared cache. It is always empty on the server and during
  // hydration, so the first paint matches; remounts and tab switches reuse it.
  const data = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  // A strip that has closed up (nothing to show, or the load failed) stays
  // closed while it is on screen: filling it in after a later retry would push
  // the games down under the visitor's finger.
  const [closed, setClosed] = useState(false);
  if (variant === "strip" && data && data.strip.length === 0 && !closed) setClosed(true);
  // Load now, then look again every minute: that retries a failed or partial
  // load and picks up newer ratings. Does nothing while the data is fresh.
  useEffect(() => {
    mounted += 1;
    ensureLoaded();
    const t = setInterval(() => { if (!document.hidden) ensureLoaded(); }, 60000);
    return () => { mounted -= 1; clearInterval(t); };
  }, []);
  // Still loading: the strip holds the height it is about to fill (16px heading
  // + 6px gap + 92px card), so the games below it do not jump when it arrives.
  if (!data) return variant === "strip" ? <div aria-hidden="true" className="mb-3 h-[114px]" /> : null;

  if (variant === "sidebar") {
    // compact: only the two sections that say what this place is, and no link out.
    const sections = sidebarSections(data, compact);
    if (sections.length === 0) return null;
    return (
      <section aria-label="From the stands" className="min-w-0">
        {sections.map((s) => (
          <div key={s.title} className="mb-5">
            <h2 className="text-sm font-bold text-white">{s.title}</h2>
            {s.note && <p className="text-xs text-zinc-400 mt-0.5">{s.note}</p>}
            <ul role="list" className="mt-2 space-y-2">
              {s.items.map((item) => <li key={item.key}><SideCard item={item} /></li>)}
            </ul>
          </div>
        ))}
        {!compact && <MoreInDiscover />}
      </section>
    );
  }

  if (closed || data.strip.length === 0) return null;
  const single = data.strip.length === 1;
  return (
    <section aria-label="From the stands" className="mb-3 min-w-0">
      <h2 className="text-[11px] leading-4 font-bold uppercase tracking-wide text-zinc-400 mb-1.5 px-1">From the stands</h2>
      <ul role="list" className="flex gap-2 overflow-x-auto snap-x snap-mandatory [scrollbar-width:none]">
        {data.strip.map((item) => (
          <li key={item.key} className={`snap-start shrink-0 ${single ? "w-full" : "w-[260px]"}`}>
            <StripCard item={item} />
          </li>
        ))}
      </ul>
    </section>
  );
}
