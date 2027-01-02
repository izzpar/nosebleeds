"use client";
import { useState, useEffect, useMemo, useRef, useSyncExternalStore, useTransition, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Nav from "@/components/Nav";
import GameCard from "@/components/GameCard";
import TennisCard from "@/components/TennisCard";
import PullToRefresh from "@/components/PullToRefresh";
import { fetchTennisMatches } from "@/lib/tennis";
import { useAuth } from "@/components/AuthProvider";
import { repScore, repTier, nextTier, tierProgress } from "@/lib/reputation";
import { NFL_WEEKS, NFL_ROUNDS, nflSlot, nflQuery, nflWeekLabel } from "@/lib/nfl";
import Link from "next/link";
import GameAlerts from "@/components/GameAlerts";
import MyTeamsBar from "@/components/MyTeamsBar";
import RecapStories from "@/components/RecapStories";
import GroupsPanel from "@/components/GroupsPanel";
import CommunityShowcase, { refreshShowcase, useShowcaseEmpty } from "@/components/CommunityShowcase";
import Logo from "@/components/Logo";
import { savePendingRating, readPendingRating, draftFromThisTab } from "@/lib/pendingRating";
import { onColor, readable, avgColor, rankColor } from "@/lib/colors";
import { bareMatchup } from "@/lib/scoreLine";
import { isSampleAccount, isTestReview } from "@/lib/samples";
import { gameDay } from "@/lib/gameDay";

const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports";
const SPORT_PATHS = {
  nfl: "football/nfl",
  mlb: "baseball/mlb",
  nba: "basketball/nba",
  nhl: "hockey/nhl",
};
const ESPN = `${ESPN_BASE}/${SPORT_PATHS.nfl}`; // legacy for any remaining refs

// Sport switcher config (also drives diary/profile toggles). Order = display order.
// `team: false` sports (tennis) are not favorite-team based — no
// favorite-team picker.
const SPORTS = [
  { id: "nfl", emoji: "🏈", label: "NFL", team: true },
  { id: "mlb", emoji: "⚾", label: "MLB", team: true },
  { id: "nba", emoji: "🏀", label: "NBA", team: true },
  { id: "nhl", emoji: "🏒", label: "NHL", team: true },
  { id: "tennis", emoji: "🎾", label: "Tennis", team: false },
];
const FAV_SPORTS = SPORTS.filter((s) => s.team); // sports that have favorite-team pickers
const VALID_SPORTS = SPORTS.map((s) => s.id);
// The tabs this page can show. Anything else in ?tab= (a mistyped or old link)
// opens Games instead of a page with no tab at all.
const HOME_TABS = ["games", "discover", "friends", "diary", "profile", "players"];
const tabOf = (sp) => (HOME_TABS.includes(sp.get("tab")) ? sp.get("tab") : "games");
// A real user id. Some old rating rows have none, and "null" must never reach an in.() filter.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// NFL is week/season based; everyone else is fetched by calendar date.
const isDateSport = (s) => s !== "nfl";
const sportLabel = (s) => SPORTS.find((x) => x.id === s)?.label || "NFL";
const sportEmoji = (s) => SPORTS.find((x) => x.id === s)?.emoji || "🏈";
// Profiles store the NFL favorite as `favorite_team`; others as `favorite_team_<sport>`.
const favKey = (s) => (s === "nfl" ? "favorite_team" : `favorite_team_${s}`);
// Game-detail href. Tennis has its own player-based detail page; team sports
// carry ?sport so the shared game page hits the right ESPN endpoint.
const gameHref = (gameId, gameSport, date) =>
  gameSport === "tennis" ? `/tennis/${gameId}${date ? `?d=${date}` : ""}`
    : gameSport && gameSport !== "nfl" ? `/game/${gameId}?sport=${gameSport}`
    : `/game/${gameId}`;

const ALL_TEAMS = ["ARI","ATL","BAL","BUF","CAR","CHI","CIN","CLE","DAL","DEN","DET","GB","HOU","IND","JAX","KC","LAC","LAR","LV","MIA","MIN","NE","NO","NYG","NYJ","PHI","PIT","SEA","SF","TB","TEN","WSH"];
const ALL_MLB_TEAMS = ["ARI","ATL","BAL","BOS","CHC","CHW","CIN","CLE","COL","DET","HOU","KC","LAA","LAD","MIA","MIL","MIN","NYM","NYY","OAK","PHI","PIT","SD","SEA","SF","STL","TB","TEX","TOR","WSH"];
const ALL_NBA_TEAMS = ["ATL","BKN","BOS","CHA","CHI","CLE","DAL","DEN","DET","GS","HOU","IND","LAC","LAL","MEM","MIA","MIL","MIN","NO","NY","OKC","ORL","PHI","PHX","POR","SAC","SA","TOR","UTAH","WSH"];
const ALL_NHL_TEAMS = ["ANA","BOS","BUF","CAR","CBJ","CGY","CHI","COL","DAL","DET","EDM","FLA","LA","MIN","MTL","NJ","NSH","NYI","NYR","OTT","PHI","PIT","SEA","SJ","STL","TB","TOR","UTAH","VAN","VGK","WPG","WSH"];
const TEAMS_BY_SPORT = { nfl: ALL_TEAMS, mlb: ALL_MLB_TEAMS, nba: ALL_NBA_TEAMS, nhl: ALL_NHL_TEAMS };
const TEAM_NAMES = {
  nfl: { ARI:"Cardinals", ATL:"Falcons", BAL:"Ravens", BUF:"Bills", CAR:"Panthers", CHI:"Bears", CIN:"Bengals", CLE:"Browns", DAL:"Cowboys", DEN:"Broncos", DET:"Lions", GB:"Packers", HOU:"Texans", IND:"Colts", JAX:"Jaguars", KC:"Chiefs", LAC:"Chargers", LAR:"Rams", LV:"Raiders", MIA:"Dolphins", MIN:"Vikings", NE:"Patriots", NO:"Saints", NYG:"Giants", NYJ:"Jets", PHI:"Eagles", PIT:"Steelers", SEA:"Seahawks", SF:"49ers", TB:"Buccaneers", TEN:"Titans", WSH:"Commanders" },
  mlb: { ARI:"D-backs", ATL:"Braves", BAL:"Orioles", BOS:"Red Sox", CHC:"Cubs", CHW:"White Sox", CIN:"Reds", CLE:"Guardians", COL:"Rockies", DET:"Tigers", HOU:"Astros", KC:"Royals", LAA:"Angels", LAD:"Dodgers", MIA:"Marlins", MIL:"Brewers", MIN:"Twins", NYM:"Mets", NYY:"Yankees", OAK:"Athletics", PHI:"Phillies", PIT:"Pirates", SD:"Padres", SEA:"Mariners", SF:"Giants", STL:"Cardinals", TB:"Rays", TEX:"Rangers", TOR:"Blue Jays", WSH:"Nationals" },
  nba: { ATL:"Hawks", BKN:"Nets", BOS:"Celtics", CHA:"Hornets", CHI:"Bulls", CLE:"Cavaliers", DAL:"Mavericks", DEN:"Nuggets", DET:"Pistons", GS:"Warriors", HOU:"Rockets", IND:"Pacers", LAC:"Clippers", LAL:"Lakers", MEM:"Grizzlies", MIA:"Heat", MIL:"Bucks", MIN:"Timberwolves", NO:"Pelicans", NY:"Knicks", OKC:"Thunder", ORL:"Magic", PHI:"76ers", PHX:"Suns", POR:"Trail Blazers", SAC:"Kings", SA:"Spurs", TOR:"Raptors", UTAH:"Jazz", WSH:"Wizards" },
  nhl: { ANA:"Ducks", BOS:"Bruins", BUF:"Sabres", CAR:"Hurricanes", CBJ:"Blue Jackets", CGY:"Flames", CHI:"Blackhawks", COL:"Avalanche", DAL:"Stars", DET:"Red Wings", EDM:"Oilers", FLA:"Panthers", LA:"Kings", MIN:"Wild", MTL:"Canadiens", NJ:"Devils", NSH:"Predators", NYI:"Islanders", NYR:"Rangers", OTT:"Senators", PHI:"Flyers", PIT:"Penguins", SEA:"Kraken", SJ:"Sharks", STL:"Blues", TB:"Lightning", TOR:"Maple Leafs", UTAH:"Mammoth", VAN:"Canucks", VGK:"Golden Knights", WPG:"Jets", WSH:"Capitals" },
};
const teamName = (sport, abbr) => TEAM_NAMES[sport]?.[abbr] || abbr;

// ESPN team IDs (stable) — used to fetch full league rosters for the Players tab.
// The league /teams list endpoint is CORS-blocked in the browser, so IDs are hardcoded.
const ESPN_TEAM_IDS = {
  nfl: ["1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25","26","27","28","29","30","33","34"],
  mlb: ["1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25","26","27","28","29","30"],
  nba: ["1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25","26","27","28","29","30"],
  nhl: ["1","2","3","4","5","6","7","8","9","10","11","12","13","14","15","16","17","18","19","20","21","22","23","25","26","27","28","29","30","37","124292","129764"],
};

// Module-level roster cache so the Players tab only fetches once per session
const rosterCache = { nfl: null, mlb: null, nba: null, nhl: null };

async function loadFullRoster(sport, onProgress) {
  if (rosterCache[sport]) return rosterCache[sport];
  const sportPath = SPORT_PATHS[sport] || SPORT_PATHS.nfl;
  const ids = ESPN_TEAM_IDS[sport] || [];
  const players = [];
  const seen = new Set();
  let done = 0;
  for (const teamId of ids) {
    try {
      const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${sportPath}/teams/${teamId}/roster`);
      if (r.ok) {
        const d = await r.json();
        const abbr = d.team?.abbreviation || "";
        // Grouped (NFL/MLB/NHL) vs flat (NBA) roster shapes — flatten both.
        const athletes = [];
        (d.athletes || []).forEach((entry) => {
          if (entry && Array.isArray(entry.items)) athletes.push(...entry.items);
          else if (entry && entry.displayName) athletes.push(entry);
        });
        athletes.forEach((p) => {
          const name = p.displayName;
          if (!name || seen.has(name)) return;
          seen.add(name);
          players.push({
            id: p.id || "",
            name,
            team: abbr,
            position: p.position?.abbreviation || "",
            headshot: p.headshot?.href || "",
          });
        });
      }
    } catch (e) { /* skip a failed team */ }
    done++;
    if (onProgress) onProgress(done, ids.length);
  }
  rosterCache[sport] = players;
  return players;
}


// Each badge's `ck` receives a context: { logs (rated), reviews, sports (Set),
// streak, rep, mvpPicks }.
const BADGES = [
  { id: "first", n: "First Log", i: "📝", d: "Log your first game", ck: (c) => c.logs.length >= 1 },
  { id: "five", n: "Starting 5", i: "⭐", d: "Log 5 games", ck: (c) => c.logs.length >= 5 },
  { id: "ten", n: "Double Digits", i: "🔟", d: "Log 10 games", ck: (c) => c.logs.length >= 10 },
  { id: "fifty", n: "Half Century", i: "🏅", d: "Log 50 games", ck: (c) => c.logs.length >= 50 },
  { id: "hundred", n: "Centurion", i: "💯", d: "Log 100 games", ck: (c) => c.logs.length >= 100 },
  { id: "harsh", n: "Harsh Critic", i: "😤", d: "Rate a game ≤ 2", ck: (c) => c.logs.some((x) => x.rating <= 2) },
  { id: "fan", n: "True Fan", i: "❤️", d: "Give a perfect 10", ck: (c) => c.logs.some((x) => x.rating >= 10) },
  { id: "coaster", n: "Rollercoaster", i: "🎢", d: "Give both a ≤2 and a ≥9", ck: (c) => c.logs.some((x) => x.rating <= 2) && c.logs.some((x) => x.rating >= 9) },
  { id: "writer", n: "Wordsmith", i: "✍️", d: "Write 3 reviews", ck: (c) => c.reviews >= 3 },
  { id: "critic", n: "The Critic", i: "🎙️", d: "Write 15 reviews", ck: (c) => c.reviews >= 15 },
  { id: "stad", n: "Live & Loud", i: "🏟️", d: "Watch one at the stadium", ck: (c) => c.logs.some((x) => x.watchHow === "🏟️ Stadium") },
  { id: "scout", n: "Talent Scout", i: "🌟", d: "Pick 5 MVPs", ck: (c) => c.mvpPicks >= 5 },
  { id: "multi", n: "Multi-Sport", i: "🔀", d: "Rate 2+ sports", ck: (c) => c.sports.size >= 2 },
  { id: "omni", n: "Omnivore", i: "🏆", d: "Rate all 5 sports", ck: (c) => c.sports.size >= 5 },
  { id: "streak3", n: "On Fire", i: "🔥", d: "3-day rating streak", ck: (c) => c.streak >= 3 },
  { id: "streak7", n: "Unmissable", i: "📆", d: "7-day rating streak", ck: (c) => c.streak >= 7 },
  { id: "vet", n: "Respected", i: "🎯", d: "Reach Veteran reputation", ck: (c) => c.rep >= 200 },
  { id: "allstar", n: "All-Star", i: "🥇", d: "Reach All-Star reputation", ck: (c) => c.rep >= 500 },
];

const TOP_RATERS = [
  { n: "@GridironGuru", likes: 12400, reviews: 342, avg: 7.2, badge: "🏆" },
  { n: "@NFLAnalytics", likes: 9800, reviews: 289, avg: 6.8, badge: "📊" },
  { n: "@DetroitDan", likes: 8200, reviews: 256, avg: 7.9, badge: "🔥" },
  { n: "@SportsJunkie99", likes: 6500, reviews: 198, avg: 7.4, badge: "⭐" },
  { n: "@BillsMafia", likes: 5100, reviews: 167, avg: 8.1, badge: "💪" },
];

const COMMUNITY_LISTS = [
  { name: "Best Games of 2024", by: "@GridironGuru", count: 5, likes: 2400, icon: "🏆" },
  { name: "Heartbreakers", by: "@DetroitDan", count: 8, likes: 1800, icon: "💔" },
  { name: "Defensive Masterclasses", by: "@NFLAnalytics", count: 6, likes: 950, icon: "🛡️" },
  { name: "OT Thrillers", by: "@SportsJunkie99", count: 4, likes: 1200, icon: "⏱️" },
];

const FRIENDS = [
  { n: "Marcus", a: "M", c: "#3b82f6", logs: [{ g: "KC 27 — BUF 31", r: 9.5, w: 18, t: "2h" }, { g: "DET 31 — SF 24", r: 8, w: 17, t: "1d" }] },
  { n: "Sarah", a: "S", c: "#ec4899", logs: [{ g: "DET 31 — MIN 28", r: 7, w: 18, t: "3h", rv: "Ugly blowout" }] },
  { n: "Tyler", a: "T", c: "#22c55e", logs: [{ g: "PHI 20 — NYG 13", r: 4, w: 18, t: "5h", rv: "Ugly but a W" }] },
  { n: "Jess", a: "J", c: "#f59e0b", logs: [{ g: "BAL 35 — CLE 10", r: 3.5, w: 17, t: "1d" }] },
];

function rc(r) {
  // Smooth gradient: red (low) → orange → yellow → lime → green (high)
  const n = Math.round(r);
  if (n <= 1) return "#7f1d1d"; // dark red
  if (n === 2) return "#dc2626"; // red
  if (n === 3) return "#f87171"; // light red
  if (n === 4) return "#fb923c"; // orange
  if (n === 5) return "#fbbf24"; // amber
  if (n === 6) return "#facc15"; // yellow
  if (n === 7) return "#a3e635"; // lime
  if (n === 8) return "#4ade80"; // green
  if (n === 9) return "#22c55e"; // bright green
  return "#15803d"; // dark green for 10
}

// A rating badge: the rating color as the background, and on top of it
// whichever of near-black or white can be read on that color.
const badgeStyle = (bg) => ({ backgroundColor: bg, color: onColor(bg) });

// When a rated game was played, for the community and profile lists. Only the
// NFL has weeks ("Wk 7 · 2026"); every other sport shows the game date, or the
// season when the row has no date. Returns "" rather than ever printing "Wk ?".
function whenLabel(sport, week, season, date) {
  if ((sport || "nfl") === "nfl") {
    const w = Number(week);
    return [NFL_WEEKS.includes(w) ? nflWeekLabel(w) : "", season || ""].filter(Boolean).join(" · ");
  }
  const dt = date ? new Date(`${String(date).slice(0, 10)}T12:00:00`) : null;
  if (dt && !isNaN(dt.getTime())) return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return season ? String(season) : "";
}

// True at Tailwind's lg breakpoint and up. The community showcase has a phone
// row and a desktop sidebar; only the one that is on screen gets mounted, so
// the page never carries a hidden second copy. False on the server and until
// hydration.
const DESKTOP_QUERY = "(min-width: 64rem)";
const subscribeDesktop = (onChange) => {
  const mq = window.matchMedia(DESKTOP_QUERY);
  if (!mq.addEventListener) { mq.addListener(onChange); return () => mq.removeListener(onChange); } // Safari 13 and older
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
};
const useIsDesktop = () => useSyncExternalStore(subscribeDesktop, () => window.matchMedia(DESKTOP_QUERY).matches, () => false);

// True when this browser holds no saved sign-in (the key sbFetch looks for).
// Read straight from storage while rendering, so it is known on the very first
// render in the browser. False on the server, while hydrating, and when storage
// is blocked: then the page waits for the session check as before. Also false
// when a sign-in is arriving in the address (back from Google or an email
// link): it is not stored yet, so the page waits for the session check.
let signInArriving = false; // kept for this page load: the address is cleaned once the session is stored
const noSessionKey = () => {
  try {
    if (signInArriving || /(^|[#&])access_token=/.test(window.location.hash)) { signInArriving = true; return false; }
    return !Object.keys(localStorage).some((k) => k.includes("auth-token"));
  } catch (e) { return false; }
};
const subscribeNothing = () => () => {}; // nothing to listen for: the answer is only needed before sign-in state is known
const useNoSavedSession = () => useSyncExternalStore(subscribeNothing, noSessionKey, () => false);

function RBars({ dist, onBarClick }) {
  const mx = Math.max(...dist, 1);
  const total = dist.reduce((a, b) => a + b, 0);
  return (
    <div>
      <div className="flex gap-1 mb-1" style={{ height: "64px" }}>
        {dist.map((c, i) => {
          const fillPct = c > 0 ? Math.max((c / mx) * 100, 8) : 0;
          const pct = total > 0 ? Math.round((c / total) * 100) : 0;
          const clickable = c > 0 && onBarClick;
          // The first and last bars hang their tooltip from the bar's own edge: centred, it
          // would reach past the card and (on the last bar) make the whole page wider.
          const first = i === 0, last = i === dist.length - 1;
          return (
            <div
              key={i}
              className={`group flex-1 relative ${clickable ? "cursor-pointer" : "cursor-help"}`}
              onClick={() => clickable && onBarClick(i + 1)}
            >
              {/* Tooltip - sits OUTSIDE the clipped track */}
              <div className={`absolute -top-10 ${first ? "left-0" : last ? "right-0" : "left-1/2 -translate-x-1/2"} opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity bg-zinc-800 border border-zinc-700 text-white text-[11px] font-bold px-2 py-1 rounded-md whitespace-nowrap z-30 shadow-lg`}>
                {c} {c === 1 ? "game" : "games"} ({pct}%){clickable && " · click"}
                <div className={`absolute top-full ${first ? "left-3" : last ? "right-3" : "left-1/2 -translate-x-1/2"} w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-zinc-700`} />
              </div>
              {/* Track - clipped */}
              <div className={`absolute inset-0 bg-zinc-800/40 rounded overflow-hidden ${clickable ? "hover:ring-2 hover:ring-red-600 transition-all" : ""}`}>
                <div className="absolute bottom-0 left-0 right-0 transition-all" style={{ height: `${fillPct}%`, backgroundColor: rc(i + 1) }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex gap-1">
        {dist.map((_, i) => (
          <div key={i} className="flex-1 text-center">
            <span className="text-[11px] text-zinc-400 font-bold">{i + 1}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Bdg({ r, size = "md" }) {
  const s = size === "sm" ? "w-7 h-7 text-[11px] rounded-lg" : "w-9 h-9 text-xs rounded-xl";
  return (
    <div className={`${s} flex items-center justify-center font-bold shrink-0`} style={badgeStyle(rc(r))}>
      {r.toFixed(1)}
    </div>
  );
}


// Both scoreboard loaders throw when the request fails (no answer, or an error
// status), so the Games tab can say it could not load and offer a retry. An
// empty list always means ESPN answered and there are no games.
async function fetchNflWeek(year, week) {
  try {
    const get = async (query) => {
      const r = await fetch(`${ESPN_BASE}/${SPORT_PATHS.nfl}/scoreboard?${query}&dates=${year}`);
      if (!r.ok) throw new Error(`scoreboard ${r.status}`);
      const d = await r.json();
      return d.events || [];
    };
    let events = await get(nflQuery(week));
    // ESPN files the Super Bowl under postseason week 5 in seasons where the
    // Pro Bowl has week 4, and under week 4 when it does not (2026). Keep only
    // the Super Bowl, so the Pro Bowl never lands in this slot.
    if (week === 22 && events.length === 0) {
      events = (await get("seasontype=3&week=4")).filter((e) =>
        /super bowl/i.test(`${e.name} ${(e.competitions?.[0]?.notes || []).map((n) => n.headline).join(" ")}`));
    }
    return events.map((e) => {
      const c = e.competitions?.[0];
      if (!c) return null;
      const ts = c.competitors || [];
      const ho = ts.find((t) => t.homeAway === "home");
      const aw = ts.find((t) => t.homeAway === "away");
      if (!ho || !aw) return null;
      const dt = new Date(e.date);
      const st = c.status?.type?.name || "STATUS_FINAL";
      return {
        id: e.id, sport: "nfl", week, season: year, startISO: e.date,
        date: dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
        shortDate: dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
        net: c.broadcasts?.[0]?.names?.[0] || "", status: st,
        statusDetail: c.status?.type?.shortDetail || c.status?.type?.detail || "",
        isPre: st === "STATUS_SCHEDULED", isFinal: st === "STATUS_FINAL",
        home: { name: ho.team.displayName, short: ho.team.shortDisplayName, abbr: ho.team.abbreviation, color: "#" + (ho.team.color || "333"), logo: ho.team.logo, record: ho.records?.[0]?.summary || "", score: parseInt(ho.score) || 0 },
        away: { name: aw.team.displayName, short: aw.team.shortDisplayName, abbr: aw.team.abbreviation, color: "#" + (aw.team.color || "333"), logo: aw.team.logo, record: aw.records?.[0]?.summary || "", score: parseInt(aw.score) || 0 },
        ot: (ho.linescores || []).length > 4,
        diff: Math.abs((parseInt(ho.score) || 0) - (parseInt(aw.score) || 0)),
        total: (parseInt(ho.score) || 0) + (parseInt(aw.score) || 0),
      };
    }).filter(Boolean);
  } catch (e) { console.error(e); throw e; }
}

// Period count that signals overtime/extras, per date-based sport
// (MLB = 9 innings, NBA = 4 quarters, NHL = 3 periods)
const DATE_SPORT_OT = { mlb: 9, nba: 4, nhl: 3 };

// Generic calendar-date scoreboard fetch — shared by MLB / NBA / NHL.
async function fetchSportDate(sport, dateStr) {
  try {
    const sportPath = SPORT_PATHS[sport] || SPORT_PATHS.mlb;
    // dateStr is YYYY-MM-DD; ESPN wants YYYYMMDD
    const dateParam = dateStr.replace(/-/g, "");
    const r = await fetch(`${ESPN_BASE}/${sportPath}/scoreboard?dates=${dateParam}`);
    if (!r.ok) throw new Error(`scoreboard ${r.status}`);
    const d = await r.json();
    const otThreshold = DATE_SPORT_OT[sport] ?? 4;
    return (d.events || []).map((e) => {
      const c = e.competitions?.[0];
      if (!c) return null;
      const ts = c.competitors || [];
      const ho = ts.find((t) => t.homeAway === "home");
      const aw = ts.find((t) => t.homeAway === "away");
      if (!ho || !aw) return null;
      const dt = new Date(e.date);
      // Use ESPN's reliable lifecycle state (pre|in|post) so soccer's status names
      // (full-time, etc.) normalize to the canonical strings the UI expects.
      const state = c.status?.type?.state;
      const rawName = c.status?.type?.name || "STATUS_FINAL";
      const isPre = state ? state === "pre" : rawName === "STATUS_SCHEDULED";
      const isFinal = state ? state === "post" : rawName === "STATUS_FINAL";
      const st = state === "in" ? "STATUS_IN_PROGRESS" : state === "post" ? "STATUS_FINAL" : state === "pre" ? "STATUS_SCHEDULED" : rawName;
      const dateStrLocal = dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
      const timeStr = dt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      return {
        id: e.id, sport, startISO: e.date,
        // Synthesize "week" as day-of-year so existing sort logic still works
        week: Math.floor((dt - new Date(dt.getFullYear(), 0, 0)) / 86400000),
        season: dt.getFullYear(),
        gameDate: dateStr,
        date: `${dateStrLocal} · ${timeStr}`,
        shortDate: dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
        net: c.broadcasts?.[0]?.names?.[0] || "", status: st,
        statusDetail: c.status?.type?.shortDetail || c.status?.type?.detail || "",
        isPre, isFinal,
        home: { name: ho.team.displayName, short: ho.team.shortDisplayName, abbr: ho.team.abbreviation, color: "#" + (ho.team.color || "333"), logo: ho.team.logo, record: ho.records?.[0]?.summary || "", score: parseInt(ho.score) || 0 },
        away: { name: aw.team.displayName, short: aw.team.shortDisplayName, abbr: aw.team.abbreviation, color: "#" + (aw.team.color || "333"), logo: aw.team.logo, record: aw.records?.[0]?.summary || "", score: parseInt(aw.score) || 0 },
        ot: (ho.linescores || []).length > otThreshold,
        diff: Math.abs((parseInt(ho.score) || 0) - (parseInt(aw.score) || 0)),
        total: (parseInt(ho.score) || 0) + (parseInt(aw.score) || 0),
      };
    }).filter(Boolean);
  } catch (e) { console.error(e); throw e; }
}

// Legacy alias - some old code may still call fetchWeek
const fetchWeek = fetchNflWeek;

// Names one week (NFL) or one day (every other sport) of the Games tab.
const scopeKeyOf = (sport, year, week, date) => (sport === "nfl" ? `nfl ${year} ${week}` : `${sport} ${date}`);

function HomeContent() {
  const { user, profile, signOut, refreshProfile, loading: authLoading } = useAuth();
  const [games, setGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [gamesFailedFor, setGamesFailedFor] = useState(null); // the week or day whose scoreboard request failed (a scopeKeyOf value)
  const [refreshKey, setRefreshKey] = useState(0); // bumped by pull-to-refresh to re-run the games load effect
  const [sport, setSportInternal] = useState("nfl"); // nfl | mlb | nba | nhl | tennis
  // NFL week/season — synced to ESPN's live scoreboard by the effect below.
  // Fallback guess until it answers: the season year rolls over in March.
  const [week, setWeek] = useState(1);
  const [year, setYear] = useState(() => { const d = new Date(); return d.getMonth() >= 2 ? d.getFullYear() : d.getFullYear() - 1; });
  const [nflSynced, setNflSynced] = useState(false);
  const [nflSyncFailed, setNflSyncFailed] = useState(false); // the live-week request failed: the week on screen is only the guess
  const [nflSyncTry, setNflSyncTry] = useState(0); // bumped to ask for the live week again
  const weekPicked = useRef(false); // the visitor chose a week or season: the live-week answer must not move them
  // The live season/week as ESPN reports them — remembered so switching back
  // from last season returns to the current week.
  const [liveSeason, setLiveSeason] = useState(year);
  const [liveWeek, setLiveWeek] = useState(1);
  const [nflDoneWeek, setNflDoneWeek] = useState(0); // last fully played week of liveSeason (0 = none yet)
  const [nflJustPlayed, setNflJustPlayed] = useState(false); // a finished game on the live scoreboard kicked off in the last 6 days
  // Date-based sports (MLB/NBA/NHL) use a date string YYYY-MM-DD instead of week/year
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  });
  // Profile tab: which sport's stats to show (defaults to global sport)
  const [profileSport, setProfileSport] = useState("nfl");
  // Persist sport choice
  const setSport = (s) => {
    setSportInternal(s);
    setProfileSport(s);
    setMyTeams([]); // clear team filter - different teams per sport
    setGameStatus("all");
    try { sessionStorage.setItem("nb_sport", s); } catch (e) {}
  };
  useEffect(() => {
    // Every fresh visit opens on NFL. An explicit ?sport= wins, and the sport
    // picked during this visit survives trips into a game and back.
    try { localStorage.removeItem("nb_sport"); } catch (e) {} // pre-sessionStorage leftover
    let fromUrl = null;
    try { fromUrl = new URLSearchParams(window.location.search).get("sport"); } catch (e) {}
    if (VALID_SPORTS.includes(fromUrl)) {
      setSportInternal(fromUrl); setProfileSport(fromUrl);
      try { sessionStorage.setItem("nb_sport", fromUrl); } catch (e) {}
    } else {
      try {
        const saved = sessionStorage.getItem("nb_sport");
        if (VALID_SPORTS.includes(saved)) { setSportInternal(saved); setProfileSport(saved); }
      } catch (e) {}
    }
  }, []);
  // Point the NFL feed at the live season + week. ESPN's bare scoreboard
  // reports both; playoff rounds get their own slots after week 18 (see lib/nfl).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let ok = false;
      try {
        const ask = async () => {
          const r = await fetch(`${ESPN_BASE}/${SPORT_PATHS.nfl}/scoreboard`);
          if (!r.ok) throw new Error(`scoreboard ${r.status}`); // an error answer is not an offseason
          return r.json();
        };
        // One dropped request must not leave the page on a guessed Week 1: ask once more.
        const d = await ask().catch(async () => { await new Promise((res) => setTimeout(res, 800)); return cancelled ? null : ask(); });
        if (cancelled) return;
        const live = d?.season?.year;
        if (live) {
          // A picked week keeps its season only if the selector offers that season; otherwise it was just the guess.
          setYear((y) => (weekPicked.current && (y === live || y === live - 1) ? y : live));
          setLiveSeason(live);
        }
        const w = d?.week?.number;
        const lw = d?.season?.type === 2 && w >= 1 && w <= 18 ? w
          : d?.season?.type === 1 ? 1 // preseason → upcoming week 1
          : d?.season?.type === 3 ? nflSlot(3, w) // playoffs → that round
          : 22; // offseason → the Super Bowl
        if (!weekPicked.current) setWeek(lw);
        setLiveWeek(lw);
        const allFinal = (d?.events || []).length > 0 && d.events.every((e) => e?.status?.type?.completed);
        setNflDoneWeek(d?.season?.type === 2 || d?.season?.type === 3 ? (allFinal ? lw : lw - 1) : d?.season?.type === 1 ? 0 : 22);
        const lastFinal = Math.max(0, ...(d?.events || []).filter((e) => e?.status?.type?.completed).map((e) => Date.parse(e.date) || 0));
        setNflJustPlayed(Date.now() - lastFinal < 6 * 86400000);
        ok = true;
      } catch (e) { /* keep the guessed defaults */ }
      if (!cancelled) { setNflSyncFailed(!ok); setNflSynced(true); }
    })();
    return () => { cancelled = true; };
  }, [nflSyncTry]);
  const [search, setSearch] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [pickTeams, setPickTeams] = useState({}); // onboarding team picks, sport -> abbr
  const [savingTeams, setSavingTeams] = useState(false);
  const [showStories, setShowStories] = useState(false); // weekly recap stories
  const [sort, setSort] = useState("date");
  // Onboarding: prompt new users (no favorite teams) to set up their profile
  const [onboardDismissed, setOnboardDismissed] = useState(true);
  useEffect(() => { try { setOnboardDismissed(localStorage.getItem("nb_onboard_done") === "1"); } catch (e) {} }, []);
  const dismissOnboard = () => { setOnboardDismissed(true); try { localStorage.setItem("nb_onboard_done", "1"); } catch (e) {} };
  // Notifications: new ratings from people you follow since your last visit
  const [notifs, setNotifs] = useState([]);
  const [notifUnread, setNotifUnread] = useState(0);
  const [showNotifs, setShowNotifs] = useState(false);
  const router = useRouter();
  const [joining, startJoin] = useTransition(); // true while the sign-up page is on its way
  const searchParams = useSearchParams();
  const initialTab = tabOf(searchParams);
  const [tab, setTabInternal] = useState(initialTab);
  // Follow the URL when it changes under us (Back, or a link to another tab).
  // No tab in the URL means Games, so Back to the bare "/" leaves Discover.
  // This only reads the URL; setTab below is what writes it.
  const urlQuery = searchParams.toString();
  const [seenQuery, setSeenQuery] = useState(urlQuery);
  if (urlQuery !== seenQuery) {
    setSeenQuery(urlQuery);
    const urlTab = tabOf(searchParams);
    if (urlTab !== tab) setTabInternal(urlTab);
  }
  const setTab = (newTab) => {
    setTabInternal(newTab);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", newTab);
    window.history.replaceState({}, "", url.toString());
  };
  const [myTeams, setMyTeams] = useState([]);
  const [showTeams, setShowTeams] = useState(false);
  const [gameStatus, setGameStatus] = useState("all"); // all | upcoming | live | finished
  const [logs, setLogs] = useState([]);
  const [pinned, setPinned] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [likesReceived, setLikesReceived] = useState(0); // reactions on this user's comments (Rep)
  const [commentsPosted, setCommentsPosted] = useState(0);
  const [followerCount, setFollowerCount] = useState(0);
  const [lists, setLists] = useState([]);
  const [listGames, setListGames] = useState({});
  const [selectedListId, setSelectedListId] = useState(null);
  const [showNewList, setShowNewList] = useState(false);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [editHandle, setEditHandle] = useState("");
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editBio, setEditBio] = useState("");
  // Favorite team per sport while editing: { nfl, mlb, nba, nhl } → abbr
  const [editTeams, setEditTeams] = useState({});
  const [editAvatarUrl, setEditAvatarUrl] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState(null);
  const [latestRecap, setLatestRecap] = useState(null); // { season, week } of most recent week with ratings
  const [barDrilldown, setBarDrilldown] = useState(null); // { rating: int, games: [] }
  const [wrappedSeason, setWrappedSeason] = useState("all"); // Season Wrapped drill-in
  const [handleError, setHandleError] = useState("");
  const [profileSaved, setProfileSaved] = useState(false);
  const [newListName, setNewListName] = useState("");
  const [followed, setFollowed] = useState([]);
  const [topRaters, setTopRaters] = useState([]);
  const [hotGames, setHotGames] = useState([]);
  const [topRatedGames, setTopRatedGames] = useState([]);
  const [divisiveGames, setDivisiveGames] = useState([]);
  const [communityLists, setCommunityLists] = useState([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState(false); // the last Discover load failed
  const [discoverRetry, setDiscoverRetry] = useState(0); // bumped by "Try again"
  const discoverListsFor = useRef(null); // the sport the Discover lists on screen were loaded for
  const [playersList, setPlayersList] = useState([]);
  const [playersLoading, setPlayersLoading] = useState(false);
  const [playerSearch, setPlayerSearch] = useState("");
  const [rosterProgress, setRosterProgress] = useState(0);
  const [following, setFollowing] = useState([]);
  const [friendRatings, setFriendRatings] = useState({}); // gameId -> [{ name, rating }] from people you follow
  const [communityRatings, setCommunityRatings] = useState({}); // gameId -> { avg, count } from everyone, for the games in view
  const [communityTick, setCommunityTick] = useState(0); // bumped after a quick-rate so the averages reload
  const [friendsFeed, setFriendsFeed] = useState([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [suggestedUsers, setSuggestedUsers] = useState([]);

  // Direct REST helper with JWT auto-refresh
  const sbFetch = async (path, options = {}, retried = false) => {
    const tokenKey = Object.keys(localStorage).find(k => k.includes("auth-token"));
    const session = tokenKey ? JSON.parse(localStorage.getItem(tokenKey)) : null;
    const token = session?.access_token;
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${path}`, {
      ...options,
      headers: {
        "apikey": process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        ...(token ? { "Authorization": `Bearer ${token}` } : {}),
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    // If JWT expired (401), try to refresh once and retry
    if (res.status === 401 && !retried && session?.refresh_token) {
      try {
        const refreshRes = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
          method: "POST",
          headers: {
            "apikey": process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ refresh_token: session.refresh_token }),
        });
        if (refreshRes.ok) {
          const newSession = await refreshRes.json();
          // Merge new tokens into stored session
          const merged = { ...session, ...newSession };
          localStorage.setItem(tokenKey, JSON.stringify(merged));
          return sbFetch(path, options, true);
        } else {
          // Refresh failed - session truly dead, send to login
          console.warn("Session refresh failed, redirecting to login");
        }
      } catch (e) { console.error("Refresh error:", e); }
    }
    return res;
  };

  // Array-safe JSON parse - returns [] for error responses
  const sbJson = async (res) => {
    try {
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    } catch (e) {
      return [];
    }
  };

  const weeks = NFL_WEEKS;
  // Keep the selected week centered in its scroll row — from ~Week 11 on it
  // would otherwise sit off-screen on phones. Scrolls the row only, never the page.
  const weekRowRef = useRef(null);
  const dayRowRef = useRef(null);
  useEffect(() => {
    for (const row of [weekRowRef.current, dayRowRef.current]) {
      const btn = row?.querySelector('[data-active="true"]');
      if (!row || !btn) continue;
      const left = btn.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft - (row.clientWidth - btn.clientWidth) / 2;
      row.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
    }
  }, [week, year, sport, tab, selectedDate]);
  const nflSeasons = [liveSeason, liveSeason - 1]; // current + last season only
  // Last season opens on its Super Bowl; the current season on the live week.
  // Choosing the current season means "take me to the live week", so it is not a pick.
  const pickSeason = (y) => { weekPicked.current = y !== liveSeason; setYear(y); setWeek(y === liveSeason ? liveWeek : 22); };
  const pickWeek = (w) => { weekPicked.current = true; setWeek(w); };
  // Reload the games on screen (Try again, pull to refresh). If the live week
  // was never learned, ask for it again first: the games load waits for it, so a
  // retry opens the live week, or stays on the week the visitor picked.
  const reloadGames = () => {
    if (nflSyncFailed) { setNflSynced(false); setNflSyncTry((n) => n + 1); }
    setRefreshKey((k) => k + 1);
  };

  // A scoreboard load that failed is only reported while the week or day it
  // was for is still the one on screen.
  const gamesFailed = gamesFailedFor === scopeKeyOf(sport, year, week, selectedDate);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        if (sport === "nfl") {
          if (!nflSynced) return; // hold until the live-week sync answers (keeps the spinner up)
          const data = await fetchNflWeek(year, week);
          if (cancelled) return;
          setGames((prev) => [...prev.filter((g) => !(g.sport === "nfl" && g.week === week && g.season === year)), ...data]);
        } else if (sport === "tennis") {
          const data = await fetchTennisMatches(selectedDate);
          if (cancelled) return;
          setGames((prev) => [...prev.filter((g) => !(g.sport === "tennis" && g.gameDate === selectedDate)), ...data]);
        } else {
          // MLB / NBA / NHL — calendar-date based
          const data = await fetchSportDate(sport, selectedDate);
          if (cancelled) return;
          setGames((prev) => [...prev.filter((g) => !(g.sport === sport && g.gameDate === selectedDate)), ...data]);
        }
        setGamesFailedFor(null);
      } catch (e) {
        // The loader has logged it. A failed request is not "no games": any
        // games already loaded for this week or day stay on screen, and with
        // none loaded the tab says it could not load.
        if (cancelled) return;
        setGamesFailedFor(scopeKeyOf(sport, year, week, selectedDate));
      }
      setLoading(false);
    }
    load();
    return () => { cancelled = true; };
  }, [sport, week, year, selectedDate, refreshKey, nflSynced]);

  // If user lands on profile tab without being logged in, redirect to /login
  useEffect(() => {
    if (tab === "profile" && !authLoading && user === null) {
      router.push("/login");
    }
  }, [tab, user, authLoading, profileSport]);

  // Load the user's predictions for the profile picks section
  useEffect(() => {
    if (tab !== "profile" || !user) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await sbFetch(`predictions?user_id=eq.${user.id}&mode=eq.pickem&order=created_at.desc&select=*`);
        const data = await sbJson(res);
        if (!cancelled) setMyPredictions(data);
      } catch (e) { console.error("Profile predictions:", e); }
    })();
    return () => { cancelled = true; };
  }, [tab, user]);

  // Reputation inputs: comments posted, reactions received, followers
  useEffect(() => {
    if (tab !== "profile" || !user) return;
    let cancelled = false;
    (async () => {
      try {
        const cRes = await sbFetch(`comments?user_id=eq.${user.id}&select=id`);
        const myComments = await sbJson(cRes);
        const ids = myComments.map((c) => c.id);
        if (!cancelled) setCommentsPosted(ids.length);
        if (ids.length > 0) {
          const rRes = await sbFetch(`comment_reactions?comment_id=in.(${ids.join(",")})&select=user_id`);
          const reacts = await sbJson(rRes);
          if (!cancelled) setLikesReceived(reacts.filter((r) => r.user_id !== user.id).length);
        } else if (!cancelled) setLikesReceived(0);
        const fRes = await sbFetch(`follows?following_id=eq.${user.id}&select=follower_id`);
        const followers = await sbJson(fRes);
        if (!cancelled) setFollowerCount(followers.length);
      } catch (e) { /* leave at defaults */ }
    })();
    return () => { cancelled = true; };
  }, [tab, user]);

  // Build the per-sport favorite-team map from a profile row
  const teamsFromProfile = (p) => Object.fromEntries(FAV_SPORTS.map((s) => [s.id, p?.[favKey(s.id)] || ""]));

  useEffect(() => {
    if (profile) {
      setEditHandle(profile.handle || "");
      setEditDisplayName(profile.display_name || "");
      setEditBio(profile.bio || "");
      setEditTeams(teamsFromProfile(profile));
      setEditAvatarUrl(profile.avatar_url || "");
    }
  }, [profile]);

  // Re-sync form fields each time the modal opens (in case profile changed)
  useEffect(() => {
    if (showEditProfile && profile) {
      setEditHandle(profile.handle || "");
      setEditDisplayName(profile.display_name || "");
      setEditBio(profile.bio || "");
      setEditTeams(teamsFromProfile(profile));
      setEditAvatarUrl(profile.avatar_url || "");
      setAvatarPreview(null);
      setHandleError("");
    }
  }, [showEditProfile]);

  // Upload a chosen image: resize via canvas, upload to Supabase Storage, save URL
  const uploadAvatar = async (file) => {
    if (!user) return;
    if (!file.type.startsWith("image/")) {
      setHandleError("Only images allowed");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setHandleError("Image too big (max 5MB)");
      return;
    }
    setAvatarUploading(true);
    setHandleError("");
    try {
      // Resize to max 256x256 via canvas
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = URL.createObjectURL(file);
      });
      const maxSide = 256;
      const scale = Math.min(maxSide / img.width, maxSide / img.height, 1);
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.9));

      // Upload to Storage. Path: {user_id}/avatar-{timestamp}.jpg (timestamp busts cache)
      const tokenKey = Object.keys(localStorage).find(k => k.includes("auth-token"));
      const session = tokenKey ? JSON.parse(localStorage.getItem(tokenKey)) : null;
      const token = session?.access_token;
      const fileName = `${user.id}/avatar-${Date.now()}.jpg`;
      const uploadRes = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/avatars/${fileName}`, {
        method: "POST",
        headers: {
          "apikey": process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
          "Authorization": `Bearer ${token}`,
          "Content-Type": "image/jpeg",
          "x-upsert": "true",
        },
        body: blob,
      });
      if (!uploadRes.ok) {
        const t = await uploadRes.text();
        setHandleError(`Upload failed: ${t.substring(0, 100)}`);
        setAvatarUploading(false);
        return;
      }
      const publicUrl = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars/${fileName}`;
      setEditAvatarUrl(publicUrl);
      setAvatarPreview(publicUrl);
      setHandleError("✓ Photo uploaded — click Save to apply");
    } catch (e) {
      setHandleError(`Upload error: ${e.message}`);
    }
    setAvatarUploading(false);
  };

  const clearAvatar = () => {
    setEditAvatarUrl("");
    setAvatarPreview(null);
    setHandleError("Photo cleared — click Save to apply");
  };

  // Load all of the user's ratings from Supabase whenever user changes OR tab is visited
  useEffect(() => {
    async function loadRatings() {
      if (!user) { setLogs([]); return; }
      try {
        const res = await sbFetch(`ratings?user_id=eq.${user.id}&select=*`);
        const data = await sbJson(res);
        if (data) {
          const mapped = data.map(r => ({
            gameId: r.game_id,
            anticipation: parseFloat(r.anticipation) || 0,
            rootingFor: r.rooting_for || "",
            sport: r.sport || "nfl",
            awayTeam: r.away_team || "",
            homeTeam: r.home_team || "",
            awayScore: r.away_score || 0,
            homeScore: r.home_score || 0,
            favorited: r.favorited || false,
            pinned: r.pinned || false,
            rating: parseFloat(r.rating) || 0,
            refRating: parseFloat(r.ref_rating) || 5,
            entRating: parseFloat(r.ent_rating) || 7,
            mvp: r.mvp || "",
            letdown: r.letdown || "",
            watchHow: r.watch_how || "",
            worthIt: r.worth_it || "",
            review: r.review || "",
            week: r.week || 0,
            season: r.season || 0,
            gameDate: r.game_date || "",
            createdAt: r.created_at || "",
          }));
          setLogs(mapped);
          setPinned(mapped.filter(l => l.pinned).map(l => l.gameId));
        }
      } catch (e) { console.error("Load ratings exception:", e); }
    }
    async function loadLists() {
      if (!user) { setLists([]); setListGames({}); return; }
      try {
        const lRes = await sbFetch(`lists?user_id=eq.${user.id}&order=created_at.asc&select=*`);
        const listData = await sbJson(lRes);
        if (listData) setLists(listData);
        const gRes = await sbFetch(`list_games?user_id=eq.${user.id}&select=*`);
        const gameData = await sbJson(gRes);
        if (gameData) {
          const byList = {};
          gameData.forEach(lg => {
            if (!byList[lg.list_id]) byList[lg.list_id] = [];
            byList[lg.list_id].push(lg);
          });
          setListGames(byList);
        }
      } catch (e) { console.error("Load lists:", e); }
    }
    loadRatings();
    loadLists();
  }, [user, tab]);

  // Load Discover tab data from real users
  useEffect(() => {
    if (tab !== "discover") return;
    let cancelled = false;
    // Where a load that failed, or never answered, ends up: the message and "Try again".
    const failed = () => {
      setDiscoverError(true);
      // Lists already on screen may stay under the message only when they are
      // this sport's. Right after a sport switch they are the last sport's.
      if (discoverListsFor.current !== sport) { setTopRaters([]); setHotGames([]); setTopRatedGames([]); setDivisiveGames([]); }
    };
    // A request that never answers would leave "Loading community..." up for
    // good. After 15 seconds stop waiting, drop the request, and treat the load
    // as failed. From then on this run counts as cancelled, so nothing it
    // still has in flight can change the page.
    const ctl = new AbortController();
    const giveUp = setTimeout(() => {
      if (cancelled) return;
      cancelled = true;
      ctl.abort();
      console.error("Discover load: no answer after 15 seconds");
      failed();
      setDiscoverLoading(false);
    }, 15000);
    const opts = { signal: ctl.signal };
    async function loadDiscover() {
      setDiscoverLoading(true);
      setDiscoverError(false);
      try {
        const arRes = await sbFetch(`ratings?public=eq.true&rating=not.is.null&sport=eq.${sport}&select=user_id,game_id,rating,review,away_team,home_team,away_score,home_score,week,season,game_date,created_at,sport&order=created_at.desc&limit=1500`, opts);
        // A failed request is not "nobody has rated": say so instead (see `failed`).
        if (!arRes.ok) throw new Error(`ratings ${arRes.status}`);
        const allRatings = (await sbJson(arRes)).filter((r) => r && !isSampleAccount(r.user_id));
        if (cancelled) return;
        // Some old rows were saved without team names. A game is only listed when
        // at least one of its rows can say who played.
        const named = (r) => !!(r && r.away_team && r.home_team);
        // The row each game is shown from: one that names both teams and, among
        // those, the highest combined score. Scores only go up, so a row saved
        // before kickoff (0 to 0) or mid-game never beats one saved after the final.
        const points = (r) => (parseInt(r.away_score) || 0) + (parseInt(r.home_score) || 0);
        const sampleOf = {};
        (allRatings || []).forEach((r) => {
          if (!r || !r.game_id) return;
          const cur = sampleOf[r.game_id];
          if (!cur || (named(r) && (!named(cur) || points(r) > points(cur)))) sampleOf[r.game_id] = r;
        });

        if (allRatings && allRatings.length > 0) {
          // Top Raters by rating count
          const byUser = {};
          allRatings.forEach(r => {
            if (!byUser[r.user_id]) byUser[r.user_id] = { count: 0, sum: 0, reviews: 0 };
            byUser[r.user_id].count++;
            byUser[r.user_id].sum += parseFloat(r.rating);
            if (r.review && !isTestReview(r.review)) byUser[r.user_id].reviews++;
          });
          // Rank first, then look up names only for the 10 shown — one lookup for
          // every rater made the request too long and it failed (nameless rows).
          const raterIds = Object.keys(byUser).filter((uid) => UUID.test(uid))
            .sort((a, b) => byUser[b].count - byUser[a].count).slice(0, 10);
          let profiles = [];
          if (raterIds.length > 0) {
            const pRes = await sbFetch(`profiles?user_id=in.(${raterIds.join(",")})&select=user_id,handle,display_name,avatar_url`, opts);
            profiles = pRes.ok ? await sbJson(pRes) : [];
          }
          if (cancelled) return;
          const profMap = {};
          profiles.forEach(p => { profMap[p.user_id] = p; });
          const raters = raterIds.map(uid => ({
            user_id: uid,
            profile: profMap[uid],
            count: byUser[uid].count,
            reviews: byUser[uid].reviews,
            avg: (byUser[uid].sum / byUser[uid].count).toFixed(1),
          })).sort((a, b) => b.count - a.count).slice(0, 10);
          setTopRaters(raters);

          // Hot Games this Week
          const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
          const recent = allRatings.filter(r => r.created_at >= weekAgo);
          const byGameRecent = {};
          recent.forEach(r => {
            if (!r.game_id) return;
            if (!byGameRecent[r.game_id]) byGameRecent[r.game_id] = { count: 0, sum: 0, sample: sampleOf[r.game_id] };
            byGameRecent[r.game_id].count++;
            byGameRecent[r.game_id].sum += parseFloat(r.rating);
          });
          setHotGames(Object.entries(byGameRecent).filter(([, d]) => named(d.sample)).map(([gid, d]) => ({
            game_id: gid, count: d.count, avg: (d.sum / d.count).toFixed(1), sample: d.sample,
          })).sort((a, b) => b.count - a.count).slice(0, 5));

          // Highest Rated Of All Time + Most Divisive (rating spread)
          const byGameAll = {};
          allRatings.forEach(r => {
            if (!r.game_id) return;
            if (!byGameAll[r.game_id]) byGameAll[r.game_id] = { count: 0, sum: 0, vals: [], sample: sampleOf[r.game_id], newest: "" };
            if (String(r.created_at || "") > byGameAll[r.game_id].newest) byGameAll[r.game_id].newest = String(r.created_at);
            byGameAll[r.game_id].count++;
            byGameAll[r.game_id].sum += parseFloat(r.rating);
            byGameAll[r.game_id].vals.push(parseFloat(r.rating));
          });
          const namedGames = Object.entries(byGameAll).filter(([, d]) => named(d.sample));
          // One fan's 10 is not a ranking: a game needs three ratings to be in it.
          // Until three games have that many, list the newest rated games instead.
          const asItem = ([gid, d]) => ({ game_id: gid, count: d.count, avg: (d.sum / d.count).toFixed(1), sample: d.sample, newest: d.newest });
          const qualified = namedGames.filter(([, d]) => d.count >= 3);
          setTopRatedGames(qualified.length >= 3
            ? qualified.map(asItem).map((x) => ({ ...x, ranked: true })).sort((a, b) => parseFloat(b.avg) - parseFloat(a.avg) || b.count - a.count).slice(0, 5)
            : namedGames.map(asItem).sort((a, b) => b.newest.localeCompare(a.newest)).slice(0, 5));

          // Most Divisive — highest standard deviation among games with 3+ raters
          const stdev = (vals, mean) => Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length);
          setDivisiveGames(namedGames
            .filter(([, d]) => d.count >= 3)
            .map(([gid, d]) => { const avg = d.sum / d.count; return { game_id: gid, count: d.count, avg: avg.toFixed(1), spread: stdev(d.vals, avg), sample: d.sample }; })
            .sort((a, b) => b.spread - a.spread)
            .slice(0, 5));
        } else {
          // Nobody has rated this sport: clear the lists so the last sport's games don't linger
          setTopRaters([]);
          setHotGames([]);
          setTopRatedGames([]);
          setDivisiveGames([]);
        }
        discoverListsFor.current = sport; // the four lists above now belong to this sport

        // Community Lists
        const alRes = await sbFetch(`lists?order=created_at.desc&limit=30&select=id,name,icon,user_id,created_at`, opts);
        const allLists = (await sbJson(alRes)).filter((l) => l && !isSampleAccount(l.user_id));
        if (cancelled) return;
        if (allLists && allLists.length > 0) {
          const listIds = allLists.map(l => l.id);
          const lgRes = await sbFetch(`list_games?list_id=in.(${listIds.join(",")})&select=list_id`, opts);
          const listGameRows = await sbJson(lgRes);
          const userIdsL = [...new Set(allLists.map(l => l.user_id))];
          const lpRes = await sbFetch(`profiles?user_id=in.(${userIdsL.join(",")})&select=user_id,handle,display_name`, opts);
          const lProfiles = await sbJson(lpRes);
          if (cancelled) return;
          const lProfMap = {};
          (lProfiles || []).forEach(p => { lProfMap[p.user_id] = p; });
          const countByList = {};
          (listGameRows || []).forEach(lg => { countByList[lg.list_id] = (countByList[lg.list_id] || 0) + 1; });
          setCommunityLists(allLists
            .map(l => ({ ...l, gameCount: countByList[l.id] || 0, profile: lProfMap[l.user_id] }))
            .filter(l => l.gameCount > 0)
            .sort((a, b) => b.gameCount - a.gameCount)
            .slice(0, 10));
        }
      } catch (e) {
        if (cancelled) return; // left the tab or sport, or gave up above: already dealt with
        console.error("Discover load:", e);
        failed();
      }
      clearTimeout(giveUp);
      if (!cancelled) setDiscoverLoading(false);
    }
    loadDiscover();
    return () => { cancelled = true; clearTimeout(giveUp); };
  }, [tab, sport, discoverRetry]);

  // Load players list — full league roster merged with community MVP/Letdown picks
  useEffect(() => {
    if (tab !== "players") return;
    let cancelled = false;
    async function loadPlayers() {
      setPlayersLoading(true);
      setRosterProgress(rosterCache[sport] ? 100 : 0);
      try {
        // 1. Community picks from Supabase
        const res = await sbFetch(`ratings?public=eq.true&sport=eq.${sport}&or=(mvp.not.is.null,letdown.not.is.null)&select=user_id,mvp,letdown,rating,game_id&order=created_at.desc&limit=2000`);
        const rows = (await sbJson(res)).filter((r) => r && !isSampleAccount(r.user_id));
        if (cancelled) return;
        const picks = {};
        rows.forEach(r => {
          if (r.mvp) {
            const p = picks[r.mvp] || (picks[r.mvp] = { mvp: 0, letdown: 0, games: new Set(), ratingSum: 0, ratingN: 0 });
            p.mvp++;
            if (r.game_id) p.games.add(r.game_id);
            if (r.rating != null) { p.ratingSum += parseFloat(r.rating); p.ratingN++; }
          }
          if (r.letdown) {
            const p = picks[r.letdown] || (picks[r.letdown] = { mvp: 0, letdown: 0, games: new Set(), ratingSum: 0, ratingN: 0 });
            p.letdown++;
            if (r.game_id) p.games.add(r.game_id);
          }
        });

        // 2. Full league roster (cached after first load)
        const roster = await loadFullRoster(sport, (done, total) => {
          if (!cancelled) setRosterProgress(Math.round((done / total) * 100));
        });
        if (cancelled) return;

        // 3. Merge — roster players, enriched with any community pick data
        const rosterNames = new Set(roster.map(p => p.name));
        const merged = roster.map(p => {
          const pk = picks[p.name];
          const total = pk ? pk.mvp + pk.letdown : 0;
          return {
            name: p.name,
            team: p.team,
            position: p.position,
            headshot: p.headshot,
            mvp: pk?.mvp || 0,
            letdown: pk?.letdown || 0,
            total,
            gameCount: pk ? pk.games.size : 0,
            mvpRate: total > 0 ? Math.round((pk.mvp / total) * 100) : 0,
            hasPicks: total > 0,
          };
        });
        // Any picked players NOT on a current roster (traded, retired, name variant) — keep them too
        Object.keys(picks).forEach(name => {
          if (!rosterNames.has(name)) {
            const pk = picks[name];
            const total = pk.mvp + pk.letdown;
            merged.push({
              name, team: "", position: "", headshot: "",
              mvp: pk.mvp, letdown: pk.letdown, total,
              gameCount: pk.games.size,
              mvpRate: total > 0 ? Math.round((pk.mvp / total) * 100) : 0,
              hasPicks: total > 0,
            });
          }
        });
        // Sort: picked players first (by activity), then the rest alphabetically
        merged.sort((a, b) => {
          if (a.hasPicks !== b.hasPicks) return a.hasPicks ? -1 : 1;
          if (a.hasPicks) return b.total - a.total || b.mvp - a.mvp;
          return a.name.localeCompare(b.name);
        });
        if (!cancelled) setPlayersList(merged);
      } catch (e) { console.error("Players load:", e); }
      if (!cancelled) setPlayersLoading(false);
    }
    loadPlayers();
    return () => { cancelled = true; };
  }, [tab, sport]);

  // NFL recap shortcut: the latest fully played week of the live season that
  // people rated. Recaps are built from ratings, so a week nobody rated would
  // be empty; older seasons stay reachable through the /recap archive.
  useEffect(() => {
    if (!nflSynced || nflDoneWeek < 1) { setLatestRecap(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const res = await sbFetch(`ratings?public=eq.true&rating=not.is.null&sport=eq.nfl&season=eq.${liveSeason}&week=gte.1&week=lte.${nflDoneWeek}&order=week.desc&limit=1&select=season,week`);
        const [row] = await sbJson(res);
        if (!cancelled) setLatestRecap(row ? { season: row.season, week: row.week } : null);
      } catch (e) {}
    })();
    return () => { cancelled = true; };
  }, [nflSynced, liveSeason, nflDoneWeek]);

  // Load my "following" list whenever user changes
  useEffect(() => {
    if (!user) { setFollowing([]); return; }
    let cancelled = false;
    async function loadFollowing() {
      try {
        const r = await sbFetch(`follows?follower_id=eq.${user.id}&select=following_id`);
        const data = await sbJson(r);
        if (cancelled) return;
        if (data) setFollowing(data.map(f => f.following_id));
      } catch (e) { console.error("Following:", e); }
    }
    loadFollowing();
    return () => { cancelled = true; };
  }, [user]);

  // Notifications — recent ratings from people you follow. Polls while the app
  // is open and fires a native browser notification for genuinely-new activity
  // (if the user opted in). Background push when the app is CLOSED needs server
  // infra (VAPID keys) — see notes.
  useEffect(() => {
    if (!user) { setNotifs([]); setNotifUnread(0); return; }
    let cancelled = false;
    const load = async () => {
      try {
        const items = [];
        const profileIds = new Set();

        // 1) Ratings from people you follow
        if (following.length > 0) {
          const rows = await sbJson(await sbFetch(`ratings?user_id=in.(${following.join(",")})&public=eq.true&rating=not.is.null&order=created_at.desc&limit=20&select=id,user_id,game_id,sport,away_team,home_team,away_score,home_score,rating,created_at,game_date`));
          rows.forEach((x) => { items.push({ type: "rating", id: "r-" + x.id, actor: x.user_id, created_at: x.created_at, data: x }); profileIds.add(x.user_id); });
        }
        if (cancelled) return;

        // 2) New followers
        const fr = await sbJson(await sbFetch(`follows?following_id=eq.${user.id}&order=created_at.desc&limit=20&select=id,follower_id,created_at`));
        fr.forEach((f) => { items.push({ type: "follow", id: "f-" + f.id, actor: f.follower_id, created_at: f.created_at, data: f }); profileIds.add(f.follower_id); });
        if (cancelled) return;

        // 3) Reactions on your comments
        const myComments = await sbJson(await sbFetch(`comments?user_id=eq.${user.id}&select=id`));
        const myCommentIds = myComments.map((c) => c.id);
        if (myCommentIds.length > 0) {
          const rx = await sbJson(await sbFetch(`comment_reactions?comment_id=in.(${myCommentIds.join(",")})&order=created_at.desc&limit=20&select=id,comment_id,user_id,emoji,created_at`));
          rx.filter((x) => x.user_id !== user.id).forEach((x) => { items.push({ type: "reaction", id: "x-" + x.id, actor: x.user_id, created_at: x.created_at, data: x }); profileIds.add(x.user_id); });
        }
        if (cancelled) return;

        let profs = [];
        if (profileIds.size) profs = await sbJson(await sbFetch(`profiles?user_id=in.(${[...profileIds].join(",")})&select=user_id,handle,display_name,avatar_url`));
        const pmap = {};
        profs.forEach((p) => { pmap[p.user_id] = p; });
        if (cancelled) return;

        const merged = items
          .map((it) => ({ ...it, profile: pmap[it.actor] }))
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
          .slice(0, 30);
        setNotifs(merged);

        let seen = "";
        try { seen = localStorage.getItem("nb_notif_seen") || ""; } catch (e) {}
        setNotifUnread(merged.filter((x) => !seen || x.created_at > seen).length);

        // Fire an OS notification for new activity since we last fired (opt-in)
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          let firedAt = "";
          try { firedAt = localStorage.getItem("nb_notif_fired") || ""; } catch (e) {}
          const fresh = merged.filter((x) => x.created_at > firedAt);
          if (firedAt && fresh.length > 0) {
            const top = fresh[0];
            const who = top.profile?.display_name || (top.profile?.handle ? `@${top.profile.handle}` : "Someone");
            const body = top.type === "follow" ? `${who} followed you`
              : top.type === "reaction" ? `${who} reacted ${top.data.emoji} to your comment`
              : `${who} rated ${top.data.away_team}–${top.data.home_team}`;
            try { new Notification("🩸 The Nosebleeds", { body: fresh.length === 1 ? body : `${fresh.length} new notifications`, tag: "nb-activity" }); } catch (e) {}
          }
          if (merged[0]) { try { localStorage.setItem("nb_notif_fired", merged[0].created_at); } catch (e) {} }
        }
      } catch (e) { console.error("Notifications:", e); }
    };
    load();
    const timer = setInterval(load, 90000); // poll every 90s while open
    return () => { cancelled = true; clearInterval(timer); };
  }, [user, following]);

  const [notifPerm, setNotifPerm] = useState(typeof Notification !== "undefined" ? Notification.permission : "unsupported");
  const enableNotifs = async () => {
    if (typeof Notification === "undefined") return;
    try { const p = await Notification.requestPermission(); setNotifPerm(p); } catch (e) {}
  };

  const openNotifs = () => {
    setShowNotifs(true);
    setNotifUnread(0);
    try { localStorage.setItem("nb_notif_seen", new Date().toISOString()); } catch (e) {}
  };

  // Load Friends tab data
  useEffect(() => {
    if (tab !== "friends" || !user) return;
    let cancelled = false;
    async function loadFriends() {
      setFriendsLoading(true);
      try {
        // Followings
        const fRes = await sbFetch(`follows?follower_id=eq.${user.id}&select=following_id`);
        const follows = await sbJson(fRes);
        const followingIds = (follows || []).map(f => f.following_id);
        if (cancelled) return;

        if (followingIds.length > 0) {
          // Get recent ratings from followed users
          const frRes = await sbFetch(`ratings?user_id=in.(${followingIds.join(",")})&public=eq.true&rating=not.is.null&sport=eq.${sport}&order=created_at.desc&limit=50&select=*`);
          const feedRatings = await sbJson(frRes);
          if (cancelled) return;
          if (feedRatings && feedRatings.length > 0) {
            const userIds = [...new Set(feedRatings.map(r => r.user_id))];
            let profiles = [];
            if (userIds.length > 0) {
              const fpRes = await sbFetch(`profiles?user_id=in.(${userIds.join(",")})&select=user_id,handle,display_name,avatar_url`);
              profiles = await sbJson(fpRes);
            }
            const pmap = {};
            profiles.forEach(p => { pmap[p.user_id] = p; });
            setFriendsFeed(feedRatings.map(r => ({ ...r, profile: pmap[r.user_id] })));
          } else {
            setFriendsFeed([]);
          }
        } else {
          setFriendsFeed([]);
        }

        // Suggested users: top raters that I don't follow yet (and not me)
        const arRes2 = await sbFetch(`ratings?public=eq.true&rating=not.is.null&select=user_id`);
        const allRatings = await sbJson(arRes2);
        if (cancelled) return;
        if (allRatings.length > 0) {
          const counts = {};
          allRatings.forEach(r => {
            if (!UUID.test(r.user_id || "") || isSampleAccount(r.user_id)) return; // rows with no user would become the id "null"
            if (r.user_id !== user.id && !followingIds.includes(r.user_id)) {
              counts[r.user_id] = (counts[r.user_id] || 0) + 1;
            }
          });
          const sugIds = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([uid]) => uid);
          if (sugIds.length > 0) {
            const spRes = await sbFetch(`profiles?user_id=in.(${sugIds.join(",")})&select=user_id,handle,display_name,avatar_url`);
            const sugProfiles = spRes.ok ? await sbJson(spRes) : [];
            const psug = {};
            sugProfiles.forEach(p => { psug[p.user_id] = p; });
            setSuggestedUsers(sugIds.map(uid => ({ user_id: uid, profile: psug[uid], count: counts[uid] })).filter(s => s.profile));
          } else {
            setSuggestedUsers([]);
          }
        }
      } catch (e) { console.error("Friends:", e); }
      if (!cancelled) setFriendsLoading(false);
    }
    loadFriends();
    return () => { cancelled = true; };
  }, [tab, user, sport]);

  const toggleFollow = async (targetUserId) => {
    if (!user) { router.push("/login"); return; }
    if (targetUserId === user.id) return;
    const isFollowing = following.includes(targetUserId);
    try {
      if (isFollowing) {
        await sbFetch(`follows?follower_id=eq.${user.id}&following_id=eq.${targetUserId}`, { method: "DELETE" });
        setFollowing(following.filter(id => id !== targetUserId));
      } else {
        await sbFetch(`follows`, { method: "POST", body: JSON.stringify({ follower_id: user.id, following_id: targetUserId }) });
        setFollowing([...following, targetUserId]);
      }
    } catch (e) { console.error("Follow toggle:", e); }
  };

  // Game-detail href that carries sport so the page hits the right ESPN endpoint
  const gh = (gameId, gameSport, date) => gameHref(gameId, gameSport || sport, date);

  // Is this game in the currently-selected scope (NFL week/season, or a date)?
  // Sports with favorite-team filters / rosters (NFL/MLB/NBA/NHL). Tennis & World
  // Cup are team-less for the purpose of the team chips and the Players browser.
  const hasTeams = !!SPORTS.find((s) => s.id === sport)?.team;

  const inCurrentScope = (x) => sport === "nfl"
    ? (x.sport === "nfl" && x.week === week && x.season === year)
    : (x.sport === sport && x.gameDate === selectedDate);

  const filtered = useMemo(() => {
    let g = games.filter(inCurrentScope);
    if (search) {
      const s = search.toLowerCase();
      g = g.filter((x) => x.sport === "tennis"
        ? `${x.p1?.name || ""} ${x.p2?.name || ""}`.toLowerCase().includes(s)
        : (x.away.name.toLowerCase().includes(s) || x.home.name.toLowerCase().includes(s) || x.away.abbr.toLowerCase().includes(s) || x.home.abbr.toLowerCase().includes(s)));
    }
    if (myTeams.length > 0) g = g.filter((x) => x.sport === "tennis" ? true : (myTeams.includes(x.away.abbr) || myTeams.includes(x.home.abbr)));
    if (gameStatus === "upcoming") g = g.filter((x) => x.status === "STATUS_SCHEDULED");
    else if (gameStatus === "live") g = g.filter((x) => x.status === "STATUS_IN_PROGRESS" || x.status === "STATUS_HALFTIME" || x.status === "STATUS_END_PERIOD" || x.status === "STATUS_END_OF_INNING");
    else if (gameStatus === "finished") g = g.filter((x) => x.status === "STATUS_FINAL");
    if (sort === "score") g = [...g].sort((a, b) => b.total - a.total);
    else if (sort === "close") g = [...g].sort((a, b) => a.diff - b.diff);
    return g;
  }, [games, sport, week, year, selectedDate, search, sort, myTeams, gameStatus]);

  // Counts for status pills
  const statusCounts = useMemo(() => {
    const inScope = games.filter(inCurrentScope);
    return {
      all: inScope.length,
      upcoming: inScope.filter(g => g.status === "STATUS_SCHEDULED").length,
      live: inScope.filter(g => g.status === "STATUS_IN_PROGRESS" || g.status === "STATUS_HALFTIME" || g.status === "STATUS_END_PERIOD" || g.status === "STATUS_END_OF_INNING").length,
      finished: inScope.filter(g => g.status === "STATUS_FINAL").length,
    };
  }, [games, sport, week, year, selectedDate]);

  const ratedLogs = logs.filter(l => l.rating > 0);
  // Sport-filtered logs for the Profile tab (default 'nfl' for rows without sport set)
  const sportLogs = logs.filter(l => (l.sport || "nfl") === profileSport);
  const sportRatedLogs = sportLogs.filter(l => l.rating > 0);

  const gl = (id) => logs.find((l) => l.gameId === id);

  // Ratings from people you follow, for the games in view (shown on each card).
  const scopeIds = games.filter(inCurrentScope).map((g) => g.id).slice(0, 60).join(",");
  useEffect(() => {
    if (!user || following.length === 0 || !scopeIds) { setFriendRatings({}); return; }
    let cancelled = false;
    (async () => {
      try {
        const ids = following.slice(0, 100).join(",");
        const rows = await sbJson(await sbFetch(`ratings?user_id=in.(${ids})&game_id=in.(${scopeIds})&public=eq.true&rating=not.is.null&select=user_id,game_id,rating`));
        if (cancelled) return;
        if (rows.length === 0) { setFriendRatings({}); return; }
        const who = [...new Set(rows.map((r) => r.user_id))].join(",");
        const profs = await sbJson(await sbFetch(`profiles?user_id=in.(${who})&select=user_id,display_name,handle`));
        if (cancelled) return;
        const nameOf = Object.fromEntries(profs.map((p) => [p.user_id, (p.display_name || p.handle || "Friend").split(" ")[0]]));
        const byGame = {};
        rows.forEach((r) => { (byGame[r.game_id] = byGame[r.game_id] || []).push({ name: nameOf[r.user_id] || "Friend", rating: parseFloat(r.rating) }); });
        Object.values(byGame).forEach((list) => list.sort((x, y) => y.rating - x.rating));
        setFriendRatings(byGame);
      } catch (e) { /* cards just show without friends */ }
    })();
    return () => { cancelled = true; };
  }, [user, following, scopeIds]);

  // Everyone's average for the games in view (shown on each card). Public
  // ratings only, so this works signed out too. Keyed by game id, so results
  // from the previous week or day are simply never looked up.
  useEffect(() => {
    const ids = scopeIds.split(",").filter((id) => /^\d+$/.test(id)).join(",");
    if (!ids || sport === "tennis") return; // tennis has its own card
    let cancelled = false;
    (async () => {
      try {
        const res = await sbFetch(`ratings?game_id=in.(${ids})&public=eq.true&rating=not.is.null&select=game_id,rating`);
        if (!res.ok) return; // keep whatever the cards already show
        const rows = await sbJson(res);
        if (cancelled) return;
        const byGame = {};
        rows.forEach((r) => {
          const v = parseFloat(r.rating);
          if (!r.game_id || !(v > 0)) return;
          const t = byGame[r.game_id] || (byGame[r.game_id] = { sum: 0, count: 0 });
          t.sum += v; t.count++;
        });
        setCommunityRatings(Object.fromEntries(Object.entries(byGame).map(([id, t]) => [id, { avg: Number((t.sum / t.count).toFixed(1)), count: t.count }])));
      } catch (e) { /* cards just show without a community average */ }
    })();
    return () => { cancelled = true; };
  }, [scopeIds, sport, refreshKey, communityTick]);
  // For diary: show all rated games even if not in current games list
  const diaryEntries = [...logs].sort((a, b) => (b.week || 0) - (a.week || 0));

  // Quick-rate from a game card: upsert the rating and update local logs.
  // Answers true when the rating is stored and false when it is not, so the
  // card can keep its panel open for another try.
  const quickRate = async (g, rating) => {
    if (!user) { router.push("/login"); return false; }
    const existing = gl(g.id);
    // A score is only stored once the game is over. A row saved during play
    // would keep that moment's score for good, so it is left empty and the
    // server fills the final in later.
    const finalScore = g.isFinal ? { away_score: g.away.score, home_score: g.home.score } : null;
    const base = {
      game_id: g.id, user_id: user.id, sport: g.sport,
      away_team: g.away.abbr, home_team: g.home.abbr,
      away_score: null, home_score: null, ...finalScore,
      season: g.season, week: g.week,
      game_date: g.gameDate || gameDay(g.startISO) || null, // NFL cards go by week and carry no gameDate
      rating,
    };
    try {
      const look = await sbFetch(`ratings?game_id=eq.${g.id}&user_id=eq.${user.id}&select=id`);
      // A failed lookup reads as "no row yet" and would post a second row for the game.
      if (!look.ok) throw new Error(`rating lookup ${look.status}`);
      const rows = await sbJson(look);
      // An existing row may date from before kickoff (hype, rooting), so a
      // finished game brings its score up to date too.
      const res = rows.length > 0
        ? await sbFetch(`ratings?id=eq.${rows[0].id}`, { method: "PATCH", body: JSON.stringify({ rating, ...finalScore }) })
        : await sbFetch(`ratings`, { method: "POST", body: JSON.stringify(base) });
      // Nothing was stored: leave the card as it was and say so below.
      if (!res.ok) throw new Error(`rating save ${res.status}`);
      // Update local logs so the card + diary reflect it immediately. They
      // carry the same score as the stored row (0 stands for none, as in loadRatings).
      const shown = finalScore ? { awayScore: g.away.score, homeScore: g.home.score } : null;
      setLogs((prev) => {
        if (prev.some((l) => l.gameId === g.id)) {
          return prev.map((l) => l.gameId === g.id ? { ...l, rating, ...shown } : l);
        }
        return [...prev, {
          gameId: g.id, sport: g.sport, awayTeam: g.away.abbr, homeTeam: g.home.abbr,
          awayScore: 0, homeScore: 0, ...shown, favorited: false, pinned: false,
          rating, refRating: 5, entRating: 7, mvp: "", letdown: "", watchHow: "", worthIt: "",
          review: "", week: g.week || 0, season: g.season || 0, gameDate: g.gameDate || "",
          createdAt: new Date().toISOString(),
        }];
      });
      setCommunityTick((n) => n + 1); // the card's community average now includes this rating
      refreshShowcase(); // and so does the community sidebar / strip
      return true;
    } catch (e) {
      console.error("Quick rate:", e);
      window.alert("Couldn't save your rating. Check your connection and try again.");
      return false;
    }
  };

  // Signed-out visitors pick a rating first: keep it in this browser, then ask
  // them to make an account. The game page saves it once they are signed in.
  // Held back while the session is still loading, so a signed-in visitor never
  // sees the guest version of a card.
  const isGuest = !user && !authLoading;
  // With no saved sign-in the visitor is a guest for certain, before the
  // session check answers. Lets the phone strip take its place on the first
  // paint, instead of pushing the page down a moment later.
  const noSavedSession = useNoSavedSession();
  // Returns true when the visitor is on their way to sign up, false when they stay here.
  const guestRate = (g, rating) => {
    const waiting = readPendingRating();
    const same = !!waiting && String(waiting.gameId) === String(g.id) && waiting.sport === g.sport;
    // Only a draft this tab wrote a moment ago is this visitor's own. One left
    // by an earlier visit may be someone else's on a shared device, so it is
    // treated like a draft for another game, even when the game matches.
    const mine = same && draftFromThisTab(waiting);
    // A review that is not being carried over cannot be brought back with a tap, so ask first.
    const review = waiting?.fields?.review;
    if (!mine && typeof review === "string" && review.trim()
      && !window.confirm(`You have an unsaved review for ${waiting.label || "another game"}. Replace it with this rating?`)) return false;
    const held = savePendingRating({
      gameId: g.id, sport: g.sport, rating, label: `${g.away.abbr} @ ${g.home.abbr}`,
      // Their own draft for this game: only the number changes, the review and
      // other answers stay. Saving stamps the draft as this tab's, so answers
      // from anyone else's draft must never be copied in here.
      ...(mine && waiting.fields ? { fields: waiting.fields } : {}),
    });
    if (!held) {
      window.alert("This browser is blocking storage for this site, so we can't hold your rating while you sign up.");
      return false;
    }
    router.push("/login?mode=signup");
    return true;
  };

  const reviewCount = logs.filter((l) => l.review).length;

  // Reputation (derived standing). Tier shown on profile + as comment flair.
  const myRep = repScore({ ratings: ratedLogs.length, reviews: reviewCount, comments: commentsPosted, likes: likesReceived, followers: followerCount });
  const myTier = repTier(myRep);
  const myNextTier = nextTier(myRep);

  // Daily rating streak — consecutive days (ending today or yesterday) with a rating
  const ratingStreak = (() => {
    const ymd = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    const days = new Set(ratedLogs.map((l) => (l.createdAt || "").slice(0, 10)).filter(Boolean));
    if (days.size === 0) return 0;
    const cur = new Date();
    let streak = 0;
    if (!days.has(ymd(cur))) { cur.setDate(cur.getDate() - 1); if (!days.has(ymd(cur))) return 0; }
    while (days.has(ymd(cur))) { streak++; cur.setDate(cur.getDate() - 1); }
    return streak;
  })();

  // Achievements — earned badges, computed from a rich activity context
  const badgeCtx = {
    logs: ratedLogs,
    reviews: reviewCount,
    sports: new Set(ratedLogs.map((l) => l.sport || "nfl")),
    streak: ratingStreak,
    rep: myRep,
    mvpPicks: ratedLogs.filter((l) => l.mvp).length,
  };
  const earned = BADGES.filter((b) => b.ck(badgeCtx));

  // "On This Day" — your own ratings logged on this calendar date in past years
  const onThisDay = (() => {
    const now = new Date();
    // created_at is UTC: compare the day and the year on the visitor's own calendar.
    return ratedLogs
      .filter((l) => {
        const d = new Date(l.createdAt);
        return !isNaN(d) && d.getMonth() === now.getMonth() && d.getDate() === now.getDate() && d.getFullYear() < now.getFullYear();
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  })();

  // Games and Discover get a second column on desktop (lg and up): the page
  // and the header widen together and a community sidebar sits on the right.
  // Every other tab, and every phone, keeps the single max-w-2xl column. So
  // does a desktop whose sidebar is known to have nothing to show (no ratings
  // yet, or the request failed): the page goes back to one centred column
  // instead of sitting beside a blank one.
  const isDesktop = useIsDesktop();
  const hasSidebar = tab === "games" || tab === "discover";
  const showcaseEmpty = useShowcaseEmpty(tab === "discover"); // same `compact` as the sidebar below
  const wide = hasSidebar && !(isDesktop && showcaseEmpty);
  const shell = wide ? "max-w-2xl lg:max-w-5xl" : "max-w-2xl";

  return (
    <div className="min-h-screen pb-24">
      {/* Header */}
      <div className="sticky top-0 z-50 backdrop-blur-xl border-b border-zinc-800 bg-[#09090b]/90">
        <div className={`${shell} mx-auto px-4 py-3 flex justify-between items-center`}>
          {/* The drop is narrower than its 24px box, so pull the box left a touch
              to line the mark up with the page's left edge. */}
          <h1 className="flex items-center gap-1 text-xl font-extrabold text-white">
            <Logo className="w-6 h-6 -ml-1 shrink-0" />
            <span>The Nosebleeds</span>
          </h1>
          <div className="flex items-center gap-2">
            {/* Notifications bell */}
            {user && (
              <button onClick={openNotifs} className="relative w-8 h-8 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-sm hover:border-zinc-600 transition-colors shrink-0">
                🔔
                {notifUnread > 0 && <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">{notifUnread > 9 ? "9+" : notifUnread}</span>}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className={`${shell} mx-auto px-4 pt-3 ${wide ? "lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-6 lg:items-start" : ""}`}>
        <div className="min-w-0">
        {/* Your teams' live / latest / next games, every sport */}
        {tab === "games" && user && profile && (
          <MyTeamsBar favorites={FAV_SPORTS.map((s) => ({ sport: s.id, abbr: profile[favKey(s.id)] })).filter((f) => f.abbr)} />
        )}
        {/* Sport tabs — labelled at every width. Hidden on Diary/Profile, which have their own toggle. */}
        {tab !== "diary" && tab !== "profile" && (
          <div className="flex gap-1 p-1 mb-3 rounded-2xl bg-zinc-900 border border-zinc-800" role="tablist" aria-label="Sport">
            {SPORTS.map((s) => (
              <button key={s.id} role="tab" aria-selected={sport === s.id} onClick={() => setSport(s.id)}
                className={`flex-1 min-w-0 h-10 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1 transition-all ${sport === s.id ? "bg-red-600 text-white" : "text-zinc-400 hover:text-white"}`}>
                <span aria-hidden="true">{s.emoji}</span><span className="truncate">{s.label}</span>
              </button>
            ))}
          </div>
        )}
        {/* Cold open — what this is, for logged-out visitors (year-round identity first) */}
        {!user && (tab === "games" || tab === "discover") && (
          <div className="rounded-2xl px-4 py-3 mb-3 bg-gradient-to-r from-red-800 via-red-900 to-zinc-950 border border-red-500/30 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <h2 className="text-[15px] font-extrabold tracking-tight text-white leading-snug text-balance">Every game has a story. Keep yours.</h2>
              <p className="hidden sm:block text-xs text-red-100/80 mt-0.5">Rate the games you watch, build your sports diary, and see what your friends think.</p>
            </div>
            <button onClick={() => startJoin(() => router.push("/login?mode=signup"))} disabled={joining} aria-busy={joining}
              className="shrink-0 bg-white text-red-700 font-extrabold px-4 h-10 rounded-xl text-sm transition-opacity disabled:opacity-60">Join free</button>
          </div>
        )}
        {/* What the community is saying, as one slim scrolling row. Phones and
            tablets only: on desktop the sidebar carries it. Guests only; a
            browser with no saved sign-in does not wait for the session check. */}
        {!user && (!authLoading || noSavedSession) && tab === "games" && !isDesktop && (
          <div className="lg:hidden">
            <CommunityShowcase variant="strip" />
          </div>
        )}
        {/* Onboarding — pick your teams right here (their games then show first + in the scores bar) */}
        {tab === "games" && user && profile && !onboardDismissed && !FAV_SPORTS.some((s) => profile[favKey(s.id)]) && (
          <div className="rounded-2xl p-4 mb-3 bg-gradient-to-br from-red-900/50 via-zinc-900 to-zinc-900 border border-red-600/30">
            <div className="text-sm font-bold text-white">👋 Pick your teams</div>
            <div className="text-xs text-zinc-400 mt-0.5 mb-3">Their games show up first, with live scores up top.</div>
            <div className="grid grid-cols-2 gap-2">
              {FAV_SPORTS.map((sp) => (
                <label key={sp.id} className="relative">
                  <span className="sr-only">{sp.label} team</span>
                  <select value={pickTeams[sp.id] || ""} onChange={(e) => setPickTeams((t) => ({ ...t, [sp.id]: e.target.value }))}
                    className="w-full h-10 pl-3 pr-7 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white appearance-none outline-none focus:border-red-600">
                    <option value="">{sp.emoji} {sp.label} — none</option>
                    {(TEAMS_BY_SPORT[sp.id] || []).map((t) => <option key={t} value={t}>{sp.emoji} {teamName(sp.id, t)}</option>)}
                  </select>
                  <span aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-zinc-500">▼</span>
                </label>
              ))}
            </div>
            <div className="flex gap-2 mt-3">
              <button disabled={savingTeams || !Object.values(pickTeams).some(Boolean)} onClick={async () => {
                setSavingTeams(true);
                try {
                  const updates = Object.fromEntries(FAV_SPORTS.filter((sp) => pickTeams[sp.id]).map((sp) => [favKey(sp.id), pickTeams[sp.id]]));
                  const res = await sbFetch(`profiles?user_id=eq.${user.id}`, { method: "PATCH", body: JSON.stringify(updates) });
                  if (res.ok) { await refreshProfile(); dismissOnboard(); }
                } catch (e) {} finally { setSavingTeams(false); }
              }} className="flex-1 h-10 rounded-xl bg-red-600 text-white text-sm font-bold disabled:opacity-40">{savingTeams ? "Saving…" : "Save my teams"}</button>
              <button onClick={dismissOnboard} className="h-10 px-4 rounded-xl bg-zinc-800 text-zinc-400 text-sm font-bold">Later</button>
            </div>
          </div>
        )}

        {/* On This Day — your ratings from this date in past years */}
        {tab === "games" && onThisDay.length > 0 && (
          <div className="rounded-2xl p-3 mb-3 bg-zinc-900 border border-zinc-800">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-lg">📆</span>
              <span className="text-sm font-bold text-white">On This Day</span>
            </div>
            <div className="space-y-1.5">
              {onThisDay.slice(0, 3).map((l) => {
                const yrsAgo = new Date().getFullYear() - new Date(l.createdAt).getFullYear();
                return (
                  <Link key={l.gameId} href={gameHref(l.gameId, l.sport, l.gameDate)} className="flex items-center gap-2.5 p-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 transition-colors">
                    <span className="w-9 h-9 flex items-center justify-center rounded-lg font-extrabold text-sm shrink-0" style={badgeStyle(rc(l.rating))}>{l.rating}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-white truncate">{bareMatchup(l.awayTeam, l.awayScore, l.homeTeam, l.homeScore, l.sport) || <>{l.awayTeam} {l.awayScore} — {l.homeTeam} {l.homeScore}</>}</div>
                      <div className="text-[11px] text-zinc-400">{sportEmoji(l.sport)} {yrsAgo} {yrsAgo === 1 ? "year" : "years"} ago today</div>
                    </div>
                    <span className="text-zinc-500 text-xs shrink-0">→</span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* ===== GAMES TAB ===== */}
        {tab === "games" && (
          <div>
            <PullToRefresh enabled={tab === "games"} onRefresh={async () => {
              reloadGames();
              refreshShowcase();
              await new Promise((r) => setTimeout(r, 900));
            }} />
            {sport === "nfl" && (
              <div className="flex items-center gap-2 mb-3">
                <label className="relative shrink-0">
                  <select value={year} onChange={(e) => pickSeason(Number(e.target.value))} aria-label="Season"
                    className="h-9 pl-3 pr-7 rounded-full bg-red-600 text-white text-xs font-bold appearance-none outline-none cursor-pointer">
                    {nflSeasons.map((y) => <option key={y} value={y} className="bg-zinc-900">{y}</option>)}
                  </select>
                  <span aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-white/80">▼</span>
                </label>
                <div ref={weekRowRef} className="flex gap-1.5 overflow-x-auto min-w-0">
                  {weeks.map((w) => (
                    <button key={w} onClick={() => pickWeek(w)} data-active={week === w} aria-label={nflWeekLabel(w, true)}
                      className={`min-w-9 h-9 px-2.5 rounded-full text-xs font-bold shrink-0 transition-all ${week === w ? "bg-zinc-700 text-white" : "bg-zinc-900 text-zinc-400"}`}>{NFL_ROUNDS[w] ? NFL_ROUNDS[w].short : w}</button>
                  ))}
                </div>
              </div>
            )}

            {isDateSport(sport) && (() => {
              // Build a +/- 3 day window around the chosen date for quick nav
              const base = new Date(selectedDate + "T12:00:00");
              const days = [];
              for (let i = -3; i <= 3; i++) {
                const d = new Date(base);
                d.setDate(d.getDate() + i);
                const ds = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
                const today = new Date();
                const isToday = ds === `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;
                days.push({ ds, isToday, label: d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) });
              }
              const today = new Date();
              const todayStr = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;
              return (
                <div className="flex items-center gap-2 mb-3">
                  <label className="relative shrink-0 w-9 h-9 rounded-full bg-zinc-900 border border-zinc-800 flex items-center justify-center text-sm cursor-pointer" title="Pick a date">
                    <span aria-hidden="true">📅</span>
                    <input type="date" value={selectedDate} aria-label="Pick a date"
                      onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                      onClick={(e) => { try { e.currentTarget.showPicker(); } catch (err) {} }}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
                  </label>
                  <div ref={dayRowRef} className="flex gap-1.5 overflow-x-auto min-w-0">
                    {days.map(d => (
                      <button key={d.ds} onClick={() => setSelectedDate(d.ds)} data-active={selectedDate === d.ds}
                        className={`h-9 px-3 rounded-full text-xs font-bold shrink-0 transition-all ${selectedDate === d.ds ? "bg-zinc-700 text-white" : "bg-zinc-900 text-zinc-400"}`}>
                        {d.isToday ? "Today" : d.label}
                      </button>
                    ))}
                  </div>
                  {!days.some((d) => d.isToday) && (
                    <button onClick={() => setSelectedDate(todayStr)} className="shrink-0 h-9 px-3 rounded-full text-xs font-bold bg-red-600 text-white">Today</button>
                  )}
                </div>
              );
            })()}

            {/* One filter row: search, status (only when there's variety), My Teams, sort */}
            <div className="flex items-center gap-1.5 mb-3 overflow-x-auto">
              <button onClick={() => { if (showSearch) setSearch(""); setShowSearch(!showSearch); }} aria-label={showSearch ? "Close search" : "Search teams"} aria-pressed={showSearch}
                className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-sm border transition-all ${showSearch || search ? "bg-red-600/10 border-red-600/40 text-red-400" : "bg-zinc-900 border-zinc-800 text-zinc-400"}`}>
                {showSearch ? "✕" : "🔍"}
              </button>
              {(statusCounts.upcoming > 0 || statusCounts.live > 0) && statusCounts.all > 0 && [
                { v: "all", l: "All", count: statusCounts.all, color: "" },
                ...(statusCounts.live > 0 ? [{ v: "live", l: "🔴 Live", count: statusCounts.live, color: "red" }] : []),
                ...(statusCounts.upcoming > 0 ? [{ v: "upcoming", l: "Upcoming", count: statusCounts.upcoming, color: "" }] : []),
                ...(statusCounts.finished > 0 ? [{ v: "finished", l: "Final", count: statusCounts.finished, color: "" }] : []),
              ].map(f => (
                <button key={f.v} onClick={() => setGameStatus(f.v)} aria-pressed={gameStatus === f.v}
                  className={`shrink-0 h-9 px-3 text-xs font-bold rounded-full whitespace-nowrap transition-all ${gameStatus === f.v ? (f.color === "red" ? "bg-red-600 text-white animate-pulse" : "bg-red-600 text-white") : "bg-zinc-900 text-zinc-400 border border-zinc-800"}`}>
                  {f.l} {f.count}
                </button>
              ))}
              {hasTeams && (
                <button onClick={() => setShowTeams(!showTeams)} aria-pressed={showTeams}
                  className={`shrink-0 h-9 px-3 rounded-full text-xs font-bold border whitespace-nowrap ${myTeams.length ? "bg-red-600/10 text-red-400 border-red-600/30" : "bg-zinc-900 text-zinc-400 border-zinc-800"}`}>
                  ★ {myTeams.length ? `My teams (${myTeams.length})` : "My teams"}
                </button>
              )}
              <label className="relative shrink-0 ml-auto">
                <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort games"
                  className="h-9 pl-3 pr-7 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 text-xs font-bold appearance-none outline-none cursor-pointer">
                  <option value="date">By time</option>
                  <option value="score">Most points</option>
                  <option value="close">Closest</option>
                </select>
                <span aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-zinc-500">▼</span>
              </label>
            </div>
            {(showSearch || search) && (
              <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search teams…" aria-label="Search teams"
                className="w-full h-10 px-4 rounded-xl bg-zinc-900 border border-zinc-800 text-white text-sm outline-none focus:border-red-600 mb-3" />
            )}

            {showTeams && hasTeams && (
              <div className="rounded-xl p-3 bg-zinc-900 border border-zinc-800 mb-3">
                <div className="flex justify-between mb-2">
                  <span className="text-xs font-semibold text-white">Follow Teams</span>
                  {myTeams.length > 0 && <button onClick={() => setMyTeams([])} className="text-[11px] text-red-400">Clear</button>}
                </div>
                <div className="flex gap-1 flex-wrap">
                  {(TEAMS_BY_SPORT[sport] || ALL_TEAMS).map((t) => (
                    <button key={t} onClick={() => setMyTeams((p) => p.includes(t) ? p.filter((x) => x !== t) : [...p, t])}
                      className={`h-8 px-2.5 rounded-full text-[11px] font-semibold border ${myTeams.includes(t) ? "bg-red-600/10 text-red-400 border-red-600" : "bg-zinc-950 text-zinc-400 border-zinc-800"}`}>{t}</button>
                  ))}
                </div>
              </div>
            )}

            {loading && (
              <div className="animate-pulse">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="rounded-2xl bg-zinc-900 border border-zinc-800 mb-3 overflow-hidden">
                    <div className="h-[3px] bg-zinc-800" />
                    <div className="p-3.5">
                      <div className="h-3 w-32 rounded bg-zinc-800 mb-3" />
                      <div className="flex items-center gap-2.5 mb-2"><div className="w-7 h-7 rounded-lg bg-zinc-800" /><div className="h-3.5 flex-1 max-w-[140px] rounded bg-zinc-800" /><div className="w-6 h-5 rounded bg-zinc-800" /></div>
                      <div className="flex items-center gap-2.5"><div className="w-7 h-7 rounded-lg bg-zinc-800" /><div className="h-3.5 flex-1 max-w-[120px] rounded bg-zinc-800" /><div className="w-6 h-5 rounded bg-zinc-800" /></div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {/* The scoreboard request failed and there is nothing loaded to show: say so and offer a retry. */}
            {!loading && gamesFailed && statusCounts.all === 0 && (
              <div className="text-center py-16" role="status">
                <div className="text-sm text-zinc-300">Couldn&apos;t load games right now.</div>
                <button onClick={reloadGames} className="mt-3 px-5 h-10 rounded-xl bg-zinc-800 border border-zinc-700 text-white text-sm font-bold">Try again</button>
              </div>
            )}
            {!loading && filtered.length === 0 && !(gamesFailed && statusCounts.all === 0) && <div className="text-center py-16"><div className="text-5xl mb-3">🔍</div><div className="text-zinc-400">No games found</div></div>}
            <GameAlerts user={user} variant="card" />
            {/* Your week in ratings — stories */}
            {user && (() => {
              const weekAgo = Date.now() - 7 * 86400000;
              const weekLogs = logs.filter((l) => l.rating > 0 && l.createdAt && new Date(l.createdAt).getTime() >= weekAgo);
              if (weekLogs.length === 0) return null;
              return (
                <>
                  <button onClick={() => setShowStories(true)} className="w-full mb-3 rounded-2xl p-3 bg-gradient-to-r from-red-700/70 via-red-900/50 to-zinc-900 border border-red-600/40 flex items-center gap-3 text-left">
                    <span className="w-11 h-11 rounded-full p-[2px] bg-gradient-to-tr from-orange-400 to-red-600 shrink-0"><span className="w-full h-full rounded-full bg-zinc-950 flex items-center justify-center text-lg">📖</span></span>
                    <span className="flex-1 min-w-0"><span className="block text-sm font-bold text-white">Your week in ratings</span><span className="block text-xs text-red-100/70">{weekLogs.length} {weekLogs.length === 1 ? "game" : "games"} · tap to play</span></span>
                    <span className="text-white text-xl">›</span>
                  </button>
                  {showStories && <RecapStories logs={weekLogs} name={(profile?.display_name || "").split(" ")[0]} sbFetch={sbFetch} sbJson={sbJson} onClose={() => setShowStories(false)} />}
                </>
              );
            })()}
            {/* Nudge: games you hyped or rooted in have finished — rate them while they're fresh */}
            {user && !loading && (() => {
              const toRate = games.filter(inCurrentScope).filter((g) => g.isFinal && (() => { const l = gl(g.id); return l && !(l.rating > 0) && (l.anticipation > 0 || l.rootingFor); })());
              if (toRate.length === 0) return null;
              return (
                <div className="rounded-2xl p-3 mb-3 bg-gradient-to-r from-red-900/40 to-zinc-900 border border-red-600/30">
                  <div className="text-sm font-bold text-white mb-2">⭐ {toRate.length === 1 ? "A game you were into just finished" : `${toRate.length} games you were into have finished`} — rate {toRate.length === 1 ? "it" : "them"}</div>
                  <div className="flex gap-2 flex-wrap">
                    {toRate.slice(0, 6).map((g) => (
                      <Link key={g.id} href={gameHref(g.id, g.sport, g.gameDate)} className="h-9 px-3 rounded-full bg-zinc-950 border border-zinc-800 hover:border-red-600/50 text-xs font-bold text-white flex items-center gap-1.5">
                        {g.away?.abbr} {g.away?.score}–{g.home?.score} {g.home?.abbr} <span className="text-red-400">Rate →</span>
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })()}
            {(() => {
              const byKickoff = sport === "nfl" && sort === "date";
              const card = (g, grouped = byKickoff) => g.sport === "tennis"
                ? <TennisCard key={g.id} match={g} logged={!!(gl(g.id) && gl(g.id).rating > 0)} />
                : <GameCard key={g.id} game={g} grouped={grouped} logged={!!(gl(g.id) && gl(g.id).rating > 0)}
                    myRating={user ? (gl(g.id)?.rating > 0 ? gl(g.id).rating : null) : null}
                    friends={friendRatings[g.id]}
                    community={communityRatings[g.id]}
                    guest={isGuest}
                    onQuickRate={user ? quickRate : isGuest ? guestRate : null} />;
              // Your favorite team's games go first (in "by time" order)
              const fav = user && profile && hasTeams ? profile[favKey(sport)] : "";
              const mine = fav && sort === "date" ? filtered.filter((g) => g.away?.abbr === fav || g.home?.abbr === fav) : [];
              const rest = mine.length ? filtered.filter((g) => !mine.includes(g)) : filtered;
              const yourTeam = mine.length > 0 && (
                <section key="your-team" aria-label="Your team">
                  <h3 className="flex items-baseline justify-between gap-2 px-1 mb-2 mt-1 text-xs font-bold text-red-300">
                    <span>★ Your team · {teamName(sport, fav)}</span>
                  </h3>
                  {mine.map((g) => card(g, false))}
                </section>
              );
              if (!byKickoff) return [yourTeam, ...rest.map((g) => card(g))];
              // NFL by time: one heading per kickoff slot (TNF, Sunday early/late, SNF, MNF...)
              const groups = [];
              [...rest].sort((x, y) => (x.startISO || "").localeCompare(y.startISO || "")).forEach((g) => {
                const dt = new Date(g.startISO);
                const ok = !isNaN(dt.getTime());
                const key = ok ? `${dt.toDateString()} ${dt.getHours()}:${dt.getMinutes()}` : "tbd";
                const last = groups[groups.length - 1];
                if (last && last.key === key) last.games.push(g);
                else groups.push({ key, games: [g], label: ok ? `${dt.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })} · ${dt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : "Time TBD" });
              });
              return [yourTeam, ...groups.map((grp) => (
                <section key={grp.key} aria-label={grp.label}>
                  <h3 className="flex items-baseline justify-between gap-2 px-1 mb-2 mt-1 text-xs font-bold text-zinc-300">
                    <span>{grp.label}</span>
                    <span className="text-[11px] font-semibold text-zinc-400 shrink-0">{grp.games.length} {grp.games.length === 1 ? "game" : "games"}</span>
                  </h3>
                  {grp.games.map((g) => card(g))}
                </section>
              ))];
            })()}
          </div>
        )}

        {/* ===== DISCOVER TAB ===== */}
        {tab === "discover" && (
          <div>
            <h2 className="text-xl font-extrabold text-white mb-1">Discover</h2>
            <p className="text-sm text-zinc-400 mb-4">What the community is rating</p>

            {(() => {
              const d = new Date();
              d.setDate(d.getDate() - 1);
              const yday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
              // Only advertise a week's recap while it is current (the last played week
              // or the one before). An older one would read as stale next to this
              // week's schedule, so the tile points at the recap archive instead.
              const recapFresh = !!latestRecap && latestRecap.week >= nflDoneWeek - 1;
              // "Just dropped" needs a game that finished in the last few days, so the
              // Super Bowl recap is not announced again every Tuesday of the off season.
              const justOut = recapFresh && new Date().getDay() === 2 && latestRecap.week === nflDoneWeek && nflJustPlayed;
              const tiles = [
                { key: "trending", href: "/trending", icon: "📈", label: "Trending", sub: "Most-rated games" },
                { key: "live", href: "/live", icon: "🔴", label: "Live now", sub: "Games in progress" },
                hasTeams && { key: "players", onClick: () => setTab("players"), icon: "🧢", label: "Players", sub: "Ratings & MVP picks" },
                sport === "nfl" && (recapFresh
                  ? { key: "recap", href: `/recap/${latestRecap.season}/${latestRecap.week}`, icon: "📰", label: `${nflWeekLabel(latestRecap.week, true)} recap`, sub: justOut ? "Just dropped" : "Best games & MVPs", hot: justOut }
                  : { key: "recap", href: "/recap", icon: "📰", label: "Weekly recaps", sub: "Browse past weeks" }),
                sport !== "nfl" && hasTeams && { key: "recap", href: `/recap/${sport}/${yday}`, icon: "📰", label: "Yesterday", sub: d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) + " recap" },
              ].filter(Boolean);
              return (
                <div className="grid grid-cols-2 gap-2 mb-4">
                  {tiles.map((t, i) => {
                    const cls = `w-full h-full rounded-2xl p-3 flex items-center gap-2.5 text-left transition-all border ${t.hot ? "bg-gradient-to-br from-red-900/50 to-zinc-900 border-red-600/50 hover:border-red-600" : "bg-zinc-900 border-zinc-800 hover:border-red-600/40"}`;
                    const body = (
                      <>
                        <span className="text-xl shrink-0">{t.icon}</span>
                        <span className="min-w-0">
                          <span className="block text-sm font-bold text-white truncate">{t.label}</span>
                          <span className="block text-[11px] text-zinc-400 truncate">{t.sub}</span>
                        </span>
                      </>
                    );
                    const span = tiles.length % 2 === 1 && i === tiles.length - 1 ? "col-span-2" : "";
                    return t.href
                      ? <Link key={t.key} href={t.href} className={span}><span className={cls}>{body}</span></Link>
                      : <button key={t.key} onClick={t.onClick} className={span}><span className={cls}>{body}</span></button>;
                  })}
                </div>
              );
            })()}

            {discoverLoading && <div className="text-center py-8 text-zinc-400 text-sm">Loading community...</div>}
            {!discoverLoading && discoverError && (
              <div className="text-center py-6 mb-3" role="status">
                <div className="text-sm text-zinc-300">Couldn&apos;t load the community right now.</div>
                <button onClick={() => setDiscoverRetry((n) => n + 1)} className="mt-3 px-5 h-10 rounded-xl bg-zinc-800 border border-zinc-700 text-white text-sm font-bold">Try again</button>
              </div>
            )}

            {/* Hot This Week */}
            {hotGames.length > 0 && (
              <div className="mb-5">
                <h3 className="text-base font-bold text-white mb-3">🔥 Hot This Week</h3>
                {hotGames.map((g, i) => (
                  <Link key={g.game_id} href={gh(g.game_id, g.sample?.sport, g.sample?.game_date)} className="block">
                    <div className="flex items-center gap-3 p-3 rounded-xl mb-2 bg-zinc-900 border border-zinc-800 hover:border-red-600/40 transition-all">
                      <span className="text-lg font-extrabold w-6 text-center text-red-500">#{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-white truncate">{bareMatchup(g.sample.away_team, g.sample.away_score, g.sample.home_team, g.sample.home_score, g.sample.sport) || <>{g.sample.away_team} {g.sample.away_score} — {g.sample.home_team} {g.sample.home_score}</>}</div>
                        <div className="text-[11px] text-zinc-400">{[whenLabel(g.sample.sport, g.sample.week, g.sample.season, g.sample.game_date), `${g.count} ${g.count === 1 ? "rating" : "ratings"}`].filter(Boolean).join(" · ")}</div>
                      </div>
                      <div className="w-11 h-11 flex items-center justify-center font-bold rounded-xl text-base shrink-0" style={badgeStyle(avgColor(g.avg))}>{g.avg}</div>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            {/* Highest Rated */}
            {topRatedGames.length > 0 && (
              <div className="mb-5">
                <h3 className="text-base font-bold text-white mb-3">{topRatedGames[0].ranked ? "⭐ Highest Rated" : "Recently Rated"}</h3>
                {topRatedGames.map((g, i) => (
                  <Link key={g.game_id} href={gh(g.game_id, g.sample?.sport, g.sample?.game_date)} className="block">
                    <div className="flex items-center gap-3 p-3 rounded-xl mb-2 bg-zinc-900 border border-zinc-800 hover:border-red-600/40 transition-all">
                      {g.ranked && <span className="text-base font-extrabold w-5 text-center" style={{ color: rankColor(i) }}>{i + 1}</span>}
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-white truncate">{bareMatchup(g.sample.away_team, g.sample.away_score, g.sample.home_team, g.sample.home_score, g.sample.sport) || <>{g.sample.away_team} {g.sample.away_score} — {g.sample.home_team} {g.sample.home_score}</>}</div>
                        <div className="text-[11px] text-zinc-400">{[whenLabel(g.sample.sport, g.sample.week, g.sample.season, g.sample.game_date), `${g.count} ${g.count === 1 ? "rating" : "ratings"}`].filter(Boolean).join(" · ")}</div>
                      </div>
                      <div className="w-11 h-11 flex items-center justify-center font-bold rounded-xl text-base shrink-0" style={badgeStyle(avgColor(g.avg))}>{g.avg}</div>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            {/* Most Divisive */}
            {divisiveGames.length > 0 && (
              <div className="mb-5">
                <h3 className="text-base font-bold text-white mb-1">⚔️ Most Divisive</h3>
                <p className="text-xs text-zinc-400 mb-3">Games the community can&apos;t agree on</p>
                {divisiveGames.map((g, i) => (
                  <Link key={g.game_id} href={gh(g.game_id, g.sample?.sport, g.sample?.game_date)} className="block">
                    <div className="flex items-center gap-3 p-3 rounded-xl mb-2 bg-zinc-900 border border-zinc-800 hover:border-red-600/40 transition-all">
                      <span className="text-base font-extrabold w-5 text-center" style={{ color: readable(i === 0 ? "#a855f7" : "#a1a1aa") }}>{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-white truncate">{bareMatchup(g.sample.away_team, g.sample.away_score, g.sample.home_team, g.sample.home_score, g.sample.sport) || <>{g.sample.away_team} {g.sample.away_score} — {g.sample.home_team} {g.sample.home_score}</>}</div>
                        <div className="text-[11px] text-zinc-400">{g.count} {g.count === 1 ? "rating" : "ratings"} · avg {g.avg} · ±{g.spread.toFixed(1)} spread</div>
                      </div>
                      <div className="w-11 h-11 flex flex-col items-center justify-center font-bold rounded-xl text-purple-300 bg-purple-500/15 border border-purple-500/30 shrink-0">
                        <span className="text-sm leading-none">±{g.spread.toFixed(1)}</span>
                        <span className="text-[10px] leading-none mt-0.5">SPLIT</span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            {/* Top Raters */}
            {topRaters.length > 0 && (
              <div className="mb-5">
                <h3 className="text-base font-bold text-white mb-3">🏆 Top Raters</h3>
                {topRaters.map((r, i) => (
                  <div key={r.user_id} className="flex items-center gap-3 p-3 rounded-xl mb-2 bg-zinc-900 border border-zinc-800 hover:border-red-600/40 transition-all">
                    <Link href={r.profile?.handle ? `/u/${r.profile.handle}` : "#"} className="flex items-center gap-3 flex-1 min-w-0">
                      <span className="text-base font-extrabold w-5 text-center" style={{ color: rankColor(i) }}>{i + 1}</span>
                      {r.profile?.avatar_url ? (
                        <img src={r.profile.avatar_url} referrerPolicy="no-referrer" className="w-9 h-9 rounded-full shrink-0" />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-red-600 to-red-900 flex items-center justify-center text-xs font-bold text-white shrink-0">
                          {(r.profile?.display_name || r.profile?.handle || "?")[0]?.toUpperCase()}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-white truncate">{r.profile?.display_name || (r.profile?.handle ? `@${r.profile.handle}` : "Anonymous")}</div>
                        <div className="text-[11px] text-zinc-400 truncate">{r.count} {r.count === 1 ? "rating" : "ratings"} · avg {r.avg}{r.reviews > 0 && ` · ${r.reviews} ${r.reviews === 1 ? "review" : "reviews"}`}</div>
                      </div>
                    </Link>
                    {user && r.user_id !== user.id && (
                      <button onClick={() => toggleFollow(r.user_id)} className={`shrink-0 text-xs px-3 py-1.5 rounded-full font-bold whitespace-nowrap ${following.includes(r.user_id) ? "bg-zinc-700 text-zinc-300" : "bg-red-600/10 text-red-400"}`}>
                        {following.includes(r.user_id) ? "Following" : "+ Follow"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Community Lists */}
            {communityLists.length > 0 && (
              <div className="mb-5">
                <h3 className="text-base font-bold text-white mb-3">📋 Community Lists</h3>
                {communityLists.map(l => (
                  <Link key={l.id} href={`/list/${l.id}`} className="block">
                    <div className="flex items-center gap-3 p-3 rounded-xl mb-2 bg-zinc-900 border border-zinc-800 hover:border-red-600/40 transition-all">
                      <span className="text-2xl shrink-0">{l.icon || "📋"}</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-white truncate">{l.name}</div>
                        <div className="text-[11px] text-zinc-400 truncate">by {l.profile?.display_name || (l.profile?.handle ? `@${l.profile.handle}` : "anon")} · {l.gameCount} {l.gameCount === 1 ? "game" : "games"}</div>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}

            {/* Empty state */}
            {!discoverLoading && !discoverError && hotGames.length === 0 && topRatedGames.length === 0 && topRaters.length === 0 && communityLists.length === 0 && (
              <div className="text-center py-12">
                <div className="text-5xl mb-3">🌱</div>
                <div className="text-base font-bold text-white">Nothing here yet</div>
                <div className="text-sm text-zinc-400 mt-1 max-w-xs mx-auto">Rate some games and they&apos;ll show up here for everyone to discover</div>
                <button onClick={() => setTab("games")} className="mt-4 px-6 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold">Browse Games →</button>
              </div>
            )}
          </div>
        )}

        {/* ===== PLAYERS TAB ===== */}
        {tab === "players" && (() => {
          const q = playerSearch.trim().toLowerCase();
          const pickedPlayers = playersList.filter(p => p.hasPicks);
          // When searching, show all matches; otherwise just the picked players
          const searchResults = q ? playersList.filter(p => p.name.toLowerCase().includes(q)).slice(0, 60) : [];
          const showList = q ? searchResults : pickedPlayers;

          const renderRow = (p, i, showRank) => (
            <Link key={p.name} href={`/player/${encodeURIComponent(p.name)}`} className="block">
              <div className="flex items-center gap-3 p-3 rounded-xl mb-2 bg-zinc-900 border border-zinc-800 hover:border-red-600/40 transition-all">
                {showRank && (
                  <span className="text-sm font-extrabold w-5 text-center shrink-0" style={{ color: rankColor(i) }}>{i + 1}</span>
                )}
                {p.headshot ? (
                  <img src={p.headshot} alt={p.name} referrerPolicy="no-referrer" className="w-9 h-9 rounded-xl object-cover bg-zinc-800 shrink-0" />
                ) : (
                  <div className="w-9 h-9 rounded-xl bg-zinc-800 flex items-center justify-center text-[11px] font-extrabold text-white shrink-0">
                    {p.name.split(" ").map(w => w[0]).slice(0, 2).join("")}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-white truncate">{p.name}</div>
                  <div className="text-[11px] text-zinc-400 flex items-center gap-2">
                    {(p.team || p.position) && <span>{p.team}{p.team && p.position && " · "}{p.position}</span>}
                    {p.hasPicks && <span className="text-green-400">🌟 {p.mvp}</span>}
                    {p.hasPicks && <span className="text-red-400">😤 {p.letdown}</span>}
                  </div>
                </div>
                {p.hasPicks ? (
                  <div className="text-right shrink-0">
                    <div className="text-sm font-extrabold" style={{ color: readable(p.mvpRate >= 50 ? "#22c55e" : "#ef4444") }}>{p.mvpRate}%</div>
                    <div className="text-[10px] text-zinc-400 font-bold tracking-wider">MVP RATE</div>
                  </div>
                ) : (
                  <span className="text-zinc-500 text-xs shrink-0">→</span>
                )}
              </div>
            </Link>
          );

          return (
            <div>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-xl font-extrabold text-white">{sportEmoji(sport)} Players</h2>
                {!playersLoading && <span className="text-[11px] text-zinc-400 font-semibold">{playersList.length} players</span>}
              </div>
              <p className="text-xs text-zinc-400 mb-3">Search any player in the league, or browse the most-picked below.</p>

              {/* Search */}
              <input
                value={playerSearch}
                onChange={(e) => setPlayerSearch(e.target.value)}
                placeholder={`Search all ${sportLabel(sport)} players…`}
                className="w-full px-3 py-2.5 mb-3 rounded-xl bg-zinc-900 border border-zinc-800 text-white text-sm outline-none focus:border-red-600 placeholder:text-zinc-400"
              />

              {/* Loading with progress */}
              {playersLoading && (
                <div className="text-center py-10">
                  <div className="inline-block w-6 h-6 border-2 border-zinc-700 border-t-red-500 rounded-full animate-spin mb-3" />
                  <div className="text-sm text-zinc-400">Loading league rosters…</div>
                  {rosterProgress > 0 && rosterProgress < 100 && (
                    <div className="mt-2 max-w-[200px] mx-auto">
                      <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                        <div className="h-full bg-red-600 transition-all" style={{ width: `${rosterProgress}%` }} />
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-1">{rosterProgress}%</div>
                    </div>
                  )}
                </div>
              )}

              {/* Search results */}
              {!playersLoading && q && (
                <>
                  <div className="text-[11px] font-bold text-zinc-400 tracking-widest uppercase mb-2">
                    {searchResults.length} {searchResults.length === 1 ? "result" : "results"}
                  </div>
                  {searchResults.length === 0 && (
                    <div className="text-center py-10 text-zinc-400 text-sm">No players match &quot;{playerSearch}&quot;</div>
                  )}
                  {searchResults.map((p, i) => renderRow(p, i, false))}
                </>
              )}

              {/* Default: most-picked players */}
              {!playersLoading && !q && (
                <>
                  {pickedPlayers.length > 0 ? (
                    <>
                      <div className="text-[11px] font-bold text-zinc-400 tracking-widest uppercase mb-2">🔥 Most Picked by Community</div>
                      {pickedPlayers.map((p, i) => renderRow(p, i, true))}
                      <div className="text-[11px] text-zinc-400 text-center mt-3">Search above to find any other player in the league</div>
                    </>
                  ) : (
                    <div className="text-center py-12">
                      <div className="text-5xl mb-3">🧢</div>
                      <div className="text-base font-bold text-white">No community picks yet</div>
                      <div className="text-sm text-zinc-400 mt-1">Search for any player above, or pick MVPs when you rate games.</div>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })()}

        {/* ===== FRIENDS TAB ===== */}
        {tab === "friends" && (
          <div>
            <h2 className="text-xl font-extrabold text-white mb-1">Friends</h2>
            <p className="text-sm text-zinc-400 mb-4">See what your crew is watching</p>
            <GroupsPanel user={user} />

            {!user && (
              <div className="text-center py-12">
                <div className="text-5xl mb-3">👥</div>
                <div className="text-base font-bold text-white">Sign in to follow friends</div>
                <button onClick={() => router.push("/login")} className="mt-4 px-6 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold">Sign In →</button>
              </div>
            )}

            {user && friendsLoading && <div className="text-center py-8 text-zinc-400 text-sm">Loading feed...</div>}

            {user && !friendsLoading && (
              <>
                {/* Following avatars row */}
                {friendsFeed.length > 0 && (
                  <div className="flex gap-3 mb-5 overflow-x-auto pb-1">
                    {[...new Map(friendsFeed.map(r => [r.user_id, r])).values()].slice(0, 10).map((r) => (
                      <Link key={r.user_id} href={r.profile?.handle ? `/u/${r.profile.handle}` : "#"} className="text-center shrink-0">
                        {r.profile?.avatar_url ? (
                          <img src={r.profile.avatar_url} referrerPolicy="no-referrer" className="w-12 h-12 rounded-full border-2 border-zinc-800" />
                        ) : (
                          <div className="w-12 h-12 rounded-full flex items-center justify-center text-base font-bold text-white border-2 border-zinc-800 bg-gradient-to-br from-red-600 to-red-900">
                            {(r.profile?.display_name || r.profile?.handle || "?")[0]?.toUpperCase()}
                          </div>
                        )}
                        <div className="text-[11px] font-semibold text-zinc-400 mt-1 truncate w-12">{r.profile?.display_name || r.profile?.handle || "?"}</div>
                      </Link>
                    ))}
                  </div>
                )}

                {/* Activity feed */}
                {friendsFeed.length === 0 && suggestedUsers.length === 0 && (
                  <div className="text-center py-12">
                    <div className="text-5xl mb-3">👋</div>
                    <div className="text-base font-bold text-white">No one to follow yet</div>
                    <div className="text-sm text-zinc-400 mt-1 max-w-xs mx-auto">As more people join, you can follow them to see their ratings here</div>
                  </div>
                )}

                {friendsFeed.map((r) => (
                  <Link key={r.id} href={gh(r.game_id, r.sport, r.game_date)} className="block">
                    <div className="flex gap-3 p-3.5 rounded-2xl mb-2 bg-zinc-900 border border-zinc-800 hover:border-red-600/40 transition-all">
                      {r.profile?.avatar_url ? (
                        <img src={r.profile.avatar_url} referrerPolicy="no-referrer" className="w-9 h-9 rounded-full shrink-0" />
                      ) : (
                        <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0 bg-gradient-to-br from-red-600 to-red-900">
                          {(r.profile?.display_name || r.profile?.handle || "?")[0]?.toUpperCase()}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-sm text-white">
                          <span className="font-bold">{r.profile?.display_name || `@${r.profile?.handle || "anon"}`}</span>
                          <span className="text-zinc-400"> rated</span>
                        </div>
                        <div className="text-sm font-bold text-white mt-0.5">{bareMatchup(r.away_team, r.away_score, r.home_team, r.home_score, r.sport) || <>{r.away_team} {r.away_score} — {r.home_team} {r.home_score}</>}</div>
                        {r.review && <div className="text-xs text-zinc-400 italic mt-1 min-w-0 [overflow-wrap:anywhere]">&quot;{r.review}&quot;</div>}
                        <div className="text-[11px] text-zinc-400 mt-1">{[(r.sport || "nfl") === "nfl" ? whenLabel("nfl", r.week) : "", new Date(r.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })].filter(Boolean).join(" · ")}</div>
                      </div>
                      <div className="w-11 h-11 flex items-center justify-center font-bold rounded-xl text-base shrink-0" style={badgeStyle(avgColor(r.rating))}>{parseFloat(r.rating).toFixed(1)}</div>
                    </div>
                  </Link>
                ))}

                {/* Suggested users to follow */}
                {suggestedUsers.length > 0 && (
                  <div className="mt-6 mb-5">
                    <h3 className="text-base font-bold text-white mb-3">👀 People to Follow</h3>
                    {suggestedUsers.map((s) => (
                      <div key={s.user_id} className="flex items-center gap-3 p-3 rounded-xl mb-2 bg-zinc-900 border border-zinc-800">
                        <Link href={s.profile?.handle ? `/u/${s.profile.handle}` : "#"} className="flex items-center gap-3 flex-1 min-w-0">
                          {s.profile?.avatar_url ? (
                            <img src={s.profile.avatar_url} referrerPolicy="no-referrer" className="w-9 h-9 rounded-full shrink-0" />
                          ) : (
                            <div className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-xs font-bold text-white bg-gradient-to-br from-red-600 to-red-900">
                              {(s.profile?.display_name || s.profile?.handle || "?")[0]?.toUpperCase()}
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-bold text-white truncate">{s.profile?.display_name || `@${s.profile?.handle}`}</div>
                            <div className="text-[11px] text-zinc-400 truncate">{s.count} {s.count === 1 ? "rating" : "ratings"}</div>
                          </div>
                        </Link>
                        <button onClick={() => toggleFollow(s.user_id)} className={`shrink-0 text-xs px-3 py-1.5 rounded-full font-bold ${following.includes(s.user_id) ? "bg-zinc-700 text-zinc-300" : "bg-red-600 text-white"}`}>
                          {following.includes(s.user_id) ? "Following" : "+ Follow"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ===== DIARY TAB ===== */}
        {tab === "diary" && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-extrabold text-white">Your Diary</h2>
              <div className="flex gap-0.5 p-0.5 rounded-full bg-zinc-900 border border-zinc-800">
                {SPORTS.map((s) => (
                  <button key={s.id} onClick={() => setProfileSport(s.id)} className={`px-2 py-1 rounded-full text-[11px] font-bold transition-all ${profileSport === s.id ? "bg-red-600 text-white" : "text-zinc-400"}`}>{s.emoji}<span className="hidden sm:inline ml-1">{s.label}</span></button>
                ))}
              </div>
            </div>
            {sportRatedLogs.length === 0 && (
              <div className="text-center py-16">
                <div className="text-5xl mb-3">📓</div>
                <div className="text-base font-bold text-white">No {sportLabel(profileSport)} games logged yet</div>
                <div className="text-sm text-zinc-400 mt-1">Rate {sportLabel(profileSport)} games to build your diary</div>
                <button onClick={() => { setSport(profileSport); setTab("games"); }} className="mt-4 px-5 py-2 rounded-xl bg-red-600 text-white text-sm font-bold">Browse Games →</button>
              </div>
            )}
            {/* Activity heatmap — last 26 weeks, colored by that day's avg rating */}
            {sportRatedLogs.length > 0 && (() => {
              const ymd = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
              const byDay = {};
              sportRatedLogs.forEach((l) => {
                const d = (l.createdAt || "").slice(0, 10);
                if (!d) return;
                if (!byDay[d]) byDay[d] = { sum: 0, n: 0 };
                byDay[d].sum += l.rating; byDay[d].n++;
              });
              const WEEKS = 26;
              const today = new Date();
              // Start on the Sunday WEEKS-1 weeks before this week
              const start = new Date(today);
              start.setDate(start.getDate() - start.getDay() - (WEEKS - 1) * 7);
              const cols = [];
              let monthMarks = [];
              for (let w = 0; w < WEEKS; w++) {
                const col = [];
                for (let dow = 0; dow < 7; dow++) {
                  const cell = new Date(start);
                  cell.setDate(cell.getDate() + w * 7 + dow);
                  const key = ymd(cell);
                  const day = byDay[key];
                  col.push({ key, future: cell > today, avg: day ? day.sum / day.n : null, n: day ? day.n : 0 });
                  if (dow === 0) monthMarks.push(cell.getDate() <= 7 ? cell.toLocaleDateString("en-US", { month: "short" }) : "");
                }
                cols.push(col);
              }
              const activeDays = Object.keys(byDay).length;
              return (
                <div className="rounded-2xl p-4 bg-zinc-900 border border-zinc-800 mb-4">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-bold text-white">📅 Activity</h3>
                    <span className="text-[11px] text-zinc-400">{activeDays} active {activeDays === 1 ? "day" : "days"} · 26 wks</span>
                  </div>
                  <div className="overflow-x-auto pb-1">
                    <div className="flex gap-[3px] min-w-max">
                      {cols.map((col, wi) => (
                        <div key={wi} className="flex flex-col gap-[3px]">
                          {col.map((cell) => (
                            <div key={cell.key} title={cell.n > 0 ? `${cell.key}: ${cell.n} rated · avg ${cell.avg.toFixed(1)}` : cell.key}
                              className="w-[10px] h-[10px] rounded-[2px]"
                              style={{ backgroundColor: cell.future ? "transparent" : cell.avg != null ? rc(cell.avg) : "#27272a" }} />
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-1.5 mt-2 text-[10px] text-zinc-400">
                    <span>Low</span>
                    {[2, 4, 6, 8, 10].map((r) => <span key={r} className="w-[10px] h-[10px] rounded-[2px]" style={{ backgroundColor: rc(r) }} />)}
                    <span>High</span>
                  </div>
                </div>
              );
            })()}

            {[...sportRatedLogs].sort((a, b) => (b.season || 0) - (a.season || 0) || (b.week || 0) - (a.week || 0)).map((l) => {
              const g = games.find((x) => x.id === l.gameId);
              return (
                <Link key={l.gameId} href={gameHref(l.gameId, l.sport, l.gameDate)} className="block">
                <div className="flex items-center gap-3 p-3 rounded-xl mb-2 bg-zinc-900 border border-zinc-800 cursor-pointer hover:-translate-y-0.5 transition-transform">
                  <Bdg r={l.rating} />
                  <div className="flex-1 min-w-0">
                    {g && g.away && g.home ? (/* tennis matches have no home and away: use the stored row */
                      <>
                        <div className="text-sm font-bold text-white">{g.away.abbr} {g.away.score} — {g.home.abbr} {g.home.score}</div>
                        <div className="text-[11px] text-zinc-400">{isDateSport(l.sport) ? g.shortDate : `${nflWeekLabel(g.week)} · ${g.shortDate}`}</div>
                      </>
                    ) : (
                      <>
                        <div className="text-sm font-bold text-white">{l.awayTeam && l.homeTeam ? (bareMatchup(l.awayTeam, l.awayScore, l.homeTeam, l.homeScore, l.sport) || `${l.awayTeam} ${l.awayScore} — ${l.homeTeam} ${l.homeScore}`) : "Game rated"}</div>
                        <div className="text-[11px] text-zinc-400">{whenLabel(l.sport, l.week, l.season, l.gameDate)}</div>
                      </>
                    )}
                    <div className="flex gap-2 mt-1 flex-wrap">
                      {l.mvp && <span className="text-[11px] text-green-400">🌟 {l.mvp}</span>}
                      {l.watchHow && <span className="text-[11px] text-zinc-400">{l.watchHow}</span>}
                      {l.worthIt && <span className="text-[11px]" style={{ color: l.worthIt === "yes" ? "#22c55e" : l.worthIt === "no" ? "#ef4444" : "#eab308" }}>{l.worthIt === "yes" ? "👍" : l.worthIt === "no" ? "👎" : "😐"}</span>}
                    </div>
                    {l.review && <div className="text-[11px] text-zinc-400 italic mt-1 min-w-0 [overflow-wrap:anywhere]">&quot;{l.review}&quot;</div>}
                  </div>
                </div>
                </Link>
              );
            })}
          </div>
        )}

        {/* ===== PROFILE TAB ===== */}
        {tab === "profile" && (
          <div>
            {!user && (
              <div className="text-center py-16">
                <div className="text-5xl mb-3">👤</div>
                <div className="text-base font-bold text-white">Sign in to track your games</div>
                <div className="text-xs text-zinc-400 mt-1">Rate games, build your diary, and earn badges</div>
                <Link href="/login" className="inline-block mt-4 px-6 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold">Sign In →</Link>
              </div>
            )}
            {user && <>
            {/* User card - sleeker design */}
            <div className="rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 mb-4">
              {/* Banner gradient */}
              <div className="h-16 bg-gradient-to-br from-red-900/40 via-red-700/20 to-zinc-900" />
              <div className="px-5 pb-5 -mt-10">
                {/* Avatar centered */}
                <div className="flex justify-center mb-3">
                  {(profile?.avatar_url || user?.user_metadata?.avatar_url) ? (
                    <img src={profile?.avatar_url || user.user_metadata.avatar_url} referrerPolicy="no-referrer" className="w-20 h-20 rounded-full border-4 border-zinc-900 object-cover" />
                  ) : (
                    <div className="w-20 h-20 rounded-full border-4 border-zinc-900 bg-gradient-to-br from-red-600 to-red-900 flex items-center justify-center text-white text-2xl font-extrabold">{(profile?.display_name || user?.user_metadata?.full_name || "U")[0]?.toUpperCase()}</div>
                  )}
                </div>
                {/* Name & handle */}
                <div className="text-center mb-1">
                  <div className="text-xl font-extrabold" style={{ color: "#fafafa" }}>{profile?.display_name || user?.user_metadata?.full_name || "User"}</div>
                  {profile?.handle ? (
                    <div className="text-sm text-red-400 mt-0.5">@{profile.handle}</div>
                  ) : (
                    <div className="text-xs text-zinc-400 mt-0.5">{user?.email || ""}</div>
                  )}
                </div>
                {/* Team badges */}
                {FAV_SPORTS.some((s) => profile?.[favKey(s.id)]) && (
                  <div className="flex justify-center gap-1.5 mb-2 flex-wrap">
                    {FAV_SPORTS.filter((s) => profile?.[favKey(s.id)]).map((s) => (
                      <span key={s.id} className="text-xs font-bold px-2.5 py-1 rounded-full bg-red-600/15 text-red-300 border border-red-600/30">{s.emoji} {teamName(s.id, profile[favKey(s.id)])}</span>
                    ))}
                  </div>
                )}
                {/* Bio */}
                {profile?.bio && <div className="text-sm text-zinc-400 text-center mb-3 max-w-xs mx-auto">{profile.bio}</div>}
                {/* Streak + Joined date */}
                {ratingStreak > 1 && (
                  <div className="flex justify-center mb-2">
                    <span className="text-xs font-extrabold px-3 py-1 rounded-full bg-orange-500/15 text-orange-400 border border-orange-500/30">🔥 {ratingStreak}-day rating streak</span>
                  </div>
                )}
                {profile?.created_at && (
                  <div className="text-[11px] text-zinc-400 text-center mb-3">Joined {new Date(profile.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" })}</div>
                )}
                {/* Profile sport switcher */}
                <div className="flex gap-0.5 p-0.5 mb-3 rounded-full bg-zinc-950 border border-zinc-800 mx-auto w-fit">
                  {SPORTS.map((s) => (
                    <button key={s.id} onClick={() => setProfileSport(s.id)} className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${profileSport === s.id ? "bg-red-600 text-white" : "text-zinc-400"}`}>{s.emoji}<span className="hidden sm:inline ml-1">{s.label}</span></button>
                  ))}
                </div>
                {/* Stats row */}
                <div className="grid grid-cols-3 gap-2 text-center mb-3">
                  {[
                    { v: sportRatedLogs.length, l: "RATED", action: () => setTab("diary") },
                    { v: sportLogs.filter((l) => l.review).length, l: "WROTE", action: () => setTab("diary") },
                    { v: sportRatedLogs.length ? (sportRatedLogs.reduce((s, l) => s + l.rating, 0) / sportRatedLogs.length).toFixed(1) : "—", l: "AVG", action: () => { document.getElementById("rating-dist")?.scrollIntoView({ behavior: "smooth" }); } },
                  ].map((s) => (
                    <button key={s.l} onClick={s.action} className="p-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 transition-colors cursor-pointer text-center">
                      <div className="text-2xl font-extrabold text-white">{s.v}</div>
                      <div className="text-[11px] text-zinc-400 font-bold tracking-widest">{s.l}</div>
                    </button>
                  ))}
                </div>
                {/* Action buttons */}
                <div className={profile?.handle ? "grid grid-cols-2 gap-2" : ""}>
                  {profile?.handle && (
                    <Link href={`/u/${profile.handle}`} className="py-2 rounded-xl bg-zinc-800 text-zinc-300 text-sm font-semibold text-center hover:bg-zinc-700 transition-all">
                      👁️ View Public
                    </Link>
                  )}
                  <button onClick={() => setShowEditProfile(true)} className="w-full py-2 rounded-xl bg-zinc-800 text-zinc-300 text-sm font-semibold hover:bg-zinc-700 transition-all">
                    ✏️ Edit Profile
                  </button>
                </div>
                <GameAlerts user={user} />
                <Link href="/about" className="block w-full mt-2 py-2 rounded-xl bg-zinc-950 text-zinc-400 text-xs font-semibold hover:bg-zinc-800 hover:text-zinc-300 transition-all text-center">ℹ️ How It Works</Link>
                <button onClick={async () => { await signOut(); router.push("/login"); }} className="w-full mt-2 py-2 rounded-xl bg-zinc-950 text-zinc-400 text-xs font-semibold hover:bg-zinc-800 hover:text-zinc-300 transition-all">Sign Out</button>
              </div>
            </div>

            {/* Your Picks — prediction record + recent */}
            {myPredictions.length > 0 && (() => {
              const settled = myPredictions.filter(p => p.status !== "pending");
              const pending = myPredictions.filter(p => p.status === "pending");
              const w = settled.filter(p => p.status === "won").length;
              const l = settled.filter(p => p.status === "lost").length;
              const pu = settled.filter(p => p.status === "push").length;
              const wpct = (w + l) > 0 ? Math.round((w / (w + l)) * 100) : 0;
              const units = settled.reduce((s, p) => s + (parseFloat(p.units) || 0), 0);
              const uStr = (units >= 0 ? "+" : "") + units.toFixed(2);
              const recent = myPredictions.slice(0, 4);
              const statusStyle = (st) => st === "won" ? { bg: "bg-green-500/15", tx: "text-green-400", lbl: "W" }
                : st === "lost" ? { bg: "bg-red-500/15", tx: "text-red-400", lbl: "L" }
                : st === "push" ? { bg: "bg-zinc-800", tx: "text-zinc-400", lbl: "P" }
                : { bg: "bg-zinc-800", tx: "text-zinc-400", lbl: "•" };
              return (
                <div className="rounded-2xl p-4 bg-zinc-900 border border-zinc-800 mb-4">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-base font-bold text-white">🔮 Your Picks</h3>
                    <Link href="/predictions/breakdown" className="text-[11px] font-bold text-red-400 hover:text-red-300">Full history ›</Link>
                  </div>
                  {/* Record row */}
                  <div className="grid grid-cols-3 gap-2 mb-3">
                    <div className="rounded-xl bg-zinc-950 p-3 text-center">
                      <div className="text-xl font-extrabold text-white">{w}-{l}{pu > 0 && `-${pu}`}</div>
                      <div className="text-[10px] font-bold text-zinc-400 tracking-wider uppercase">Record</div>
                    </div>
                    <div className="rounded-xl bg-zinc-950 p-3 text-center">
                      <div className="text-xl font-extrabold" style={{ color: readable(wpct >= 50 ? "#22c55e" : "#ef4444") }}>{wpct}%</div>
                      <div className="text-[10px] font-bold text-zinc-400 tracking-wider uppercase">Win Rate</div>
                    </div>
                    <Link href="/predictions/breakdown" className="rounded-xl bg-zinc-950 p-3 text-center hover:bg-zinc-800 transition-colors">
                      <div className="text-xl font-extrabold" style={{ color: readable(units > 0 ? "#22c55e" : units < 0 ? "#ef4444" : "#a1a1aa") }}>{uStr}u</div>
                      <div className="text-[10px] font-bold text-zinc-400 tracking-wider uppercase">Units</div>
                    </Link>
                  </div>
                  {/* Recent picks */}
                  <div className="space-y-1.5">
                    {recent.map(p => {
                      const s = statusStyle(p.status);
                      return (
                        <Link key={p.id} href={gameHref(p.game_id, p.sport)}
                          className="flex items-center gap-2.5 p-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 transition-colors">
                          <span className={`w-5 h-5 rounded-md flex items-center justify-center text-[11px] font-extrabold shrink-0 ${s.bg} ${s.tx}`}>{s.lbl}</span>
                          <span className="text-xs font-semibold text-white flex-1 truncate">{p.pick_label}</span>
                          <span className="text-[10px] text-zinc-400">{sportEmoji(p.sport)}</span>
                        </Link>
                      );
                    })}
                  </div>
                  {pending.length > 0 && (
                    <div className="text-[11px] text-zinc-400 text-center mt-2">{pending.length} pick{pending.length === 1 ? "" : "s"} pending</div>
                  )}
                </div>
              );
            })()}

            {/* 🏅 Reputation */}
            <div className="rounded-2xl p-4 bg-zinc-900 border border-zinc-800 mb-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-bold text-white">🏅 Reputation</h3>
                <span className="text-xs font-extrabold px-2.5 py-1 rounded-full" style={{ background: myTier.color + "22", color: readable(myTier.color) }}>{myTier.emoji} {myTier.name}</span>
              </div>
              <div className="flex items-end justify-between mb-1">
                <div className="text-3xl font-extrabold text-white">{myRep.toLocaleString()}<span className="text-sm font-bold text-zinc-400 ml-1">Cred</span></div>
                {myNextTier && <div className="text-[11px] text-zinc-400 text-right">{(myNextTier.min - myRep).toLocaleString()} to {myNextTier.emoji} {myNextTier.name}</div>}
              </div>
              {/* Progress to next tier */}
              <div className="h-2 rounded-full bg-zinc-950 overflow-hidden mb-3">
                <div className="h-full rounded-full transition-all" style={{ width: `${Math.round(tierProgress(myRep) * 100)}%`, backgroundColor: myTier.color }} />
              </div>
              {/* Breakdown */}
              <div className="grid grid-cols-5 gap-1.5 text-center">
                {[
                  { v: ratedLogs.length, l: "Rated" },
                  { v: reviewCount, l: "Reviews" },
                  { v: commentsPosted, l: "Comments" },
                  { v: likesReceived, l: "Likes" },
                  { v: followerCount, l: "Followers" },
                ].map((s) => (
                  <div key={s.l} className="rounded-lg bg-zinc-950 p-2">
                    <div className="text-base font-extrabold text-white">{s.v}</div>
                    <div className="text-[10px] font-bold text-zinc-400 tracking-wider uppercase">{s.l}</div>
                  </div>
                ))}
              </div>
              <div className="text-[11px] text-zinc-400 mt-2">Earn Cred from rating games, writing reviews, and the likes your comments get.</div>
            </div>

            {/* Pinned */}
            {pinned.length > 0 && (
              <div className="rounded-2xl p-4 bg-zinc-900 border border-zinc-800 mb-4">
                <h3 className="text-base font-bold text-white mb-3">📌 Pinned Games</h3>
                <div className="grid grid-cols-2 gap-2">
                  {pinned.slice(0, 4).map((id) => {
                    const g = games.find((x) => x.id === id);
                    const l = gl(id);
                    // Use ESPN game data if available, otherwise fall back to log metadata
                    const awayAbbr = g?.away?.abbr || l?.awayTeam || "?";
                    const homeAbbr = g?.home?.abbr || l?.homeTeam || "?";
                    const awayScore = g?.away?.score ?? l?.awayScore ?? "—";
                    const homeScore = g?.home?.score ?? l?.homeScore ?? "—";
                    const sp = l?.sport || g?.sport || "nfl";
                    const when = whenLabel(sp, g?.week || l?.week, g?.season || l?.season, g?.gameDate || l?.gameDate);
                    return (
                      <Link key={id} href={gameHref(id, sp, l?.gameDate || g?.gameDate)} className="block">
                        <div className="p-2.5 rounded-lg bg-zinc-950 border-l-2 border-red-600 hover:bg-zinc-900 transition-colors">
                          <div className="text-xs font-bold text-white">{bareMatchup(awayAbbr, awayScore, homeAbbr, homeScore, sp) || <>{awayAbbr} {awayScore}—{homeAbbr} {homeScore}</>}</div>
                          {when && <div className="text-[11px] text-zinc-400">{when}</div>}
                          {l?.rating > 0 && <div className="text-base font-extrabold mt-1" style={{ color: readable(rc(l.rating)) }}>{l.rating}</div>}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Your Lists */}
            <div className="rounded-2xl p-4 bg-zinc-900 border border-zinc-800 mb-4">
              <div className="flex justify-between items-center mb-3">
                <h3 className="text-sm font-bold text-white">📋 Your Lists</h3>
                <button onClick={() => setShowNewList(true)} className="text-[11px] text-red-400 font-semibold">+ New List</button>
              </div>
              {lists.length === 0 && <div className="text-[11px] text-zinc-400 text-center py-4">No lists yet. Create one above or while rating a game.</div>}
              {lists.map((l) => {
                const games = listGames[l.id] || [];
                return (
                  <div key={l.id} onClick={() => setSelectedListId(selectedListId === l.id ? null : l.id)} className="p-2.5 rounded-lg bg-zinc-950 mb-2 cursor-pointer hover:bg-zinc-900 transition-colors">
                    <div className="flex justify-between items-center">
                      <div className="text-sm font-bold text-white">{l.icon} {l.name}</div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-zinc-400">{games.length} {games.length === 1 ? "game" : "games"}</span>
                        <Link href={`/list/${l.id}`} onClick={(e) => e.stopPropagation()} className="text-[11px] text-red-400 hover:text-red-300 font-semibold">Open ↗</Link>
                        <span className="text-zinc-500 text-xs">{selectedListId === l.id ? "▼" : "▶"}</span>
                      </div>
                    </div>
                    {selectedListId === l.id && (
                      <div className="mt-2 pt-2 border-t border-zinc-800">
                        {games.length === 0 && <div className="text-[11px] text-zinc-400 py-2">No games in this list yet.</div>}
                        {games.map((gm) => {
                          const mine = gl(gm.game_id); // list rows carry no sport; your own rating of the game does
                          const when = whenLabel(mine?.sport, gm.week, gm.season, mine?.gameDate);
                          return (
                          <div key={gm.id} className="flex items-center justify-between rounded-lg hover:bg-zinc-800 transition-colors">
                            <Link href={gameHref(gm.game_id, mine?.sport, mine?.gameDate)} className="flex-1 min-w-0 p-2">
                              <div className="text-xs font-bold text-white">{bareMatchup(gm.away_team, gm.away_score, gm.home_team, gm.home_score, mine?.sport) || <>{gm.away_team} {gm.away_score} — {gm.home_team} {gm.home_score}</>}</div>
                              {when && <div className="text-[11px] text-zinc-400">{when}</div>}
                            </Link>
                            <button onClick={async (e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              try {
                                const res = await sbFetch(`list_games?id=eq.${gm.id}`, { method: "DELETE" });
                                // Still in the list on the server: keep the row here too.
                                if (!res.ok) throw new Error(`list remove ${res.status}`);
                                setListGames(prev => ({ ...prev, [l.id]: (prev[l.id] || []).filter(x => x.id !== gm.id) }));
                              } catch (err) { console.error(err); window.alert("Couldn't remove it. Try again."); }
                            }} className="shrink-0 p-2 text-[11px] text-zinc-400 hover:text-red-400">remove</button>
                          </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Badges */}
            <div className="rounded-2xl p-4 bg-zinc-900 border border-zinc-800 mb-4">
              <h3 className="text-sm font-bold text-white mb-3">🏆 Badges</h3>
              <div className="grid grid-cols-2 gap-2">
                {BADGES.map((b) => {
                  const e = earned.includes(b);
                  // Not earned yet: the tile and its icon fade back, but the name and
                  // how to earn it stay readable.
                  return (
                    <div key={b.id} className={`p-2.5 rounded-lg ${e ? "bg-zinc-950 border border-red-600/30" : "bg-zinc-950/30"}`}>
                      <div className="flex items-center gap-2">
                        <span aria-hidden="true" className={`text-lg ${e ? "" : "grayscale opacity-40"}`}>{b.i}</span>
                        <div>
                          <div className={`text-[11px] font-bold ${e ? "text-white" : "text-zinc-400"}`}>{b.n}{!e && <span className="sr-only"> (not earned yet)</span>}</div>
                          <div className="text-[11px] text-zinc-400">{b.d}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Season Wrapped — reflects the selected profile sport, drillable by season */}
            {sportRatedLogs.length >= 3 && (() => {
              // Seasons this sport has ratings in (most recent first)
              const seasons = [...new Set(sportRatedLogs.map((l) => l.season).filter(Boolean))].sort((a, b) => b - a);
              const wrapLogs = wrappedSeason === "all" ? sportRatedLogs : sportRatedLogs.filter((l) => String(l.season) === String(wrappedSeason));
              if (wrapLogs.length === 0) return null;
              const avg = (wrapLogs.reduce((s, l) => s + l.rating, 0) / wrapLogs.length).toFixed(1);
              const best = [...wrapLogs].sort((a, b) => b.rating - a.rating)[0];
              const mvpCounts = {};
              wrapLogs.forEach((l) => { if (l.mvp) mvpCounts[l.mvp] = (mvpCounts[l.mvp] || 0) + 1; });
              const topMvp = Object.entries(mvpCounts).sort((a, b) => b[1] - a[1])[0];
              const label = wrappedSeason === "all" ? "All-Time" : wrappedSeason;
              return (
                <div className="rounded-2xl p-5 mb-4 bg-gradient-to-br from-red-600 via-red-800 to-red-950 text-white relative overflow-hidden">
                  <div className="absolute -top-5 -right-5 text-8xl opacity-5">{sportEmoji(profileSport)}</div>
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <div className="text-[11px] font-bold tracking-widest uppercase">{sportEmoji(profileSport)} {sportLabel(profileSport)} Wrapped</div>
                      <div className="text-lg font-extrabold mt-0.5">Your {label} {wrappedSeason === "all" ? "Recap" : "Season"}</div>
                    </div>
                  </div>
                  {/* Season selector */}
                  {seasons.length > 1 && (
                    <div className="flex gap-1.5 mb-3 overflow-x-auto pb-1 -mx-1 px-1">
                      <button onClick={() => setWrappedSeason("all")} className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 transition-all ${wrappedSeason === "all" ? "bg-white text-red-700" : "bg-white/15 text-white"}`}>All-Time</button>
                      {seasons.map((yr) => (
                        <button key={yr} onClick={() => setWrappedSeason(yr)} className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 transition-all ${String(wrappedSeason) === String(yr) ? "bg-white text-red-700" : "bg-white/15 text-white"}`}>{yr}</button>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { v: wrapLogs.length, l: "Games" },
                      { v: avg, l: "Avg Rating" },
                      { v: wrapLogs.filter((l) => l.worthIt === "yes").length, l: "Worth It" },
                      { v: wrappedSeason === "all" ? `${earned.length}/${BADGES.length}` : wrapLogs.filter((l) => l.review).length, l: wrappedSeason === "all" ? "Badges" : "Reviews" },
                    ].map((s, i) => (
                      <div key={i} className="bg-white/10 rounded-lg p-2">
                        <div className="text-xl font-extrabold">{s.v}</div>
                        <div className="text-[11px]">{s.l}</div>
                      </div>
                    ))}
                  </div>
                  {/* Highlights */}
                  {(best || topMvp) && (
                    <div className="mt-2 space-y-1.5">
                      {best && (
                        <Link href={gameHref(best.gameId, best.sport, best.gameDate)} className="flex items-center gap-2 bg-white/10 rounded-lg p-2 hover:bg-white/15 transition-colors">
                          <span className="text-[10px] font-bold uppercase tracking-wider w-16 shrink-0">Top game</span>
                          <span className="text-xs font-bold flex-1 truncate">{bareMatchup(best.awayTeam, best.awayScore, best.homeTeam, best.homeScore, best.sport) || <>{best.awayTeam} {best.awayScore}–{best.homeTeam} {best.homeScore}</>}</span>
                          <span className="text-sm font-extrabold shrink-0">{best.rating}</span>
                        </Link>
                      )}
                      {topMvp && (
                        <Link href={`/player/${encodeURIComponent(topMvp[0])}`} className="flex items-center gap-2 bg-white/10 rounded-lg p-2 hover:bg-white/15 transition-colors">
                          <span className="text-[10px] font-bold uppercase tracking-wider w-16 shrink-0">Your MVP</span>
                          <span className="text-xs font-bold flex-1 truncate">🌟 {topMvp[0]}</span>
                          <span className="text-[11px] opacity-80 shrink-0">×{topMvp[1]}</span>
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Your Stats */}
            {logs.filter(l => l.rating > 0).length > 0 && (() => {
              const rated = logs.filter(l => l.rating > 0);
              const total = rated.length;
              const avgRating = (rated.reduce((s, l) => s + l.rating, 0) / total).toFixed(1);

              // Per-team breakdown (combine home + away appearances)
              const teamStats = {};
              rated.forEach(l => {
                [l.awayTeam, l.homeTeam].forEach(t => {
                  if (!t) return;
                  if (!teamStats[t]) teamStats[t] = { count: 0, sum: 0 };
                  teamStats[t].count++;
                  teamStats[t].sum += l.rating;
                });
              });
              const topTeams = Object.entries(teamStats)
                .filter(([, s]) => s.count >= 1)
                .map(([t, s]) => ({ team: t, count: s.count, avg: (s.sum / s.count).toFixed(1) }))
                .sort((a, b) => parseFloat(b.avg) - parseFloat(a.avg));
              const bestTeams = topTeams.slice(0, 3);
              const worstTeams = [...topTeams].reverse().slice(0, 3);

              // Worth-it breakdown (only those with answers)
              const withWorth = rated.filter(l => l.worthIt);
              const yesCount = withWorth.filter(l => l.worthIt === "yes").length;
              const noCount = withWorth.filter(l => l.worthIt === "no").length;
              const mehCount = withWorth.filter(l => l.worthIt === "meh").length;
              const worthPct = withWorth.length > 0 ? Math.round((yesCount / withWorth.length) * 100) : 0;

              // Watch-how breakdown
              const watchCounts = {};
              rated.forEach(l => { if (l.watchHow) watchCounts[l.watchHow] = (watchCounts[l.watchHow] || 0) + 1; });
              const topWatch = Object.entries(watchCounts).sort((a, b) => b[1] - a[1]).slice(0, 3);

              // By season
              const seasonStats = {};
              rated.forEach(l => {
                const s = l.season || "?";
                if (!seasonStats[s]) seasonStats[s] = { count: 0, sum: 0 };
                seasonStats[s].count++;
                seasonStats[s].sum += l.rating;
              });
              const seasonRows = Object.entries(seasonStats)
                .map(([s, v]) => ({ season: s, count: v.count, avg: (v.sum / v.count).toFixed(1) }))
                .sort((a, b) => parseInt(b.season) - parseInt(a.season));

              // Top rated of all-time
              const topRated = [...rated].sort((a, b) => b.rating - a.rating).slice(0, 5);

              return (
                <div className="rounded-2xl p-4 bg-zinc-900 border border-zinc-800 mb-4">
                  <h3 className="text-base font-bold text-white mb-3">📊 Your Stats</h3>

                  {/* Worth-it pie */}
                  {withWorth.length > 0 && (
                    <div className="mb-4 p-3 rounded-xl bg-zinc-950">
                      <div className="flex justify-between items-baseline mb-2">
                        <span className="text-sm font-semibold text-white">👀 Worth Watching</span>
                        <span className="text-2xl font-extrabold text-green-400">{worthPct}%</span>
                      </div>
                      <div className="flex h-2 rounded-full overflow-hidden bg-zinc-900">
                        {yesCount > 0 && <div style={{ width: `${(yesCount / withWorth.length) * 100}%`, backgroundColor: "#22c55e" }} />}
                        {mehCount > 0 && <div style={{ width: `${(mehCount / withWorth.length) * 100}%`, backgroundColor: "#eab308" }} />}
                        {noCount > 0 && <div style={{ width: `${(noCount / withWorth.length) * 100}%`, backgroundColor: "#ef4444" }} />}
                      </div>
                      <div className="flex justify-between mt-1 text-[11px] text-zinc-400">
                        <span>👍 {yesCount}</span>
                        <span>😐 {mehCount}</span>
                        <span>👎 {noCount}</span>
                      </div>
                    </div>
                  )}

                  {/* Best & Worst teams */}
                  {topTeams.length > 1 && (
                    <div className="grid grid-cols-2 gap-2 mb-4">
                      <div className="p-3 rounded-xl bg-zinc-950">
                        <div className="text-[11px] font-bold text-green-400 tracking-widest uppercase mb-2">Most Fun</div>
                        {bestTeams.map(t => (
                          <div key={t.team} className="flex justify-between items-center mb-1">
                            <span className="text-sm font-bold text-white">{t.team}</span>
                            <span className="text-sm font-bold" style={{ color: readable(rc(parseFloat(t.avg))) }}>{t.avg}</span>
                          </div>
                        ))}
                      </div>
                      <div className="p-3 rounded-xl bg-zinc-950">
                        <div className="text-[11px] font-bold text-red-400 tracking-widest uppercase mb-2">Most Painful</div>
                        {worstTeams.map(t => (
                          <div key={t.team} className="flex justify-between items-center mb-1">
                            <span className="text-sm font-bold text-white">{t.team}</span>
                            <span className="text-sm font-bold" style={{ color: readable(rc(parseFloat(t.avg))) }}>{t.avg}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Where you watch */}
                  {topWatch.length > 0 && (
                    <div className="mb-4 p-3 rounded-xl bg-zinc-950">
                      <div className="text-[11px] font-bold text-zinc-400 tracking-widest uppercase mb-2">How You Watch</div>
                      {topWatch.map(([w, count]) => (
                        <div key={w} className="flex justify-between items-center mb-1">
                          <span className="text-sm text-white">{w}</span>
                          <span className="text-xs font-bold text-zinc-400">{count}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* By season */}
                  {seasonRows.length > 1 && (
                    <div className="mb-4 p-3 rounded-xl bg-zinc-950">
                      <div className="text-[11px] font-bold text-zinc-400 tracking-widest uppercase mb-2">By Season</div>
                      {seasonRows.map(r => (
                        <div key={r.season} className="flex justify-between items-center mb-1">
                          <span className="text-sm text-white">{r.season} <span className="text-zinc-400 text-xs">({r.count})</span></span>
                          <span className="text-sm font-bold" style={{ color: readable(rc(parseFloat(r.avg))) }}>{r.avg}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Your top rated */}
                  {topRated.length > 0 && (
                    <div className="p-3 rounded-xl bg-zinc-950">
                      <div className="text-[11px] font-bold text-zinc-400 tracking-widest uppercase mb-2">⭐ Your Top Rated</div>
                      {topRated.map((l, i) => (
                        <Link key={l.gameId} href={gameHref(l.gameId, l.sport, l.gameDate)} className="flex items-center gap-2 py-1.5 hover:bg-zinc-900 rounded-lg px-1.5 -mx-1.5 transition-colors">
                          <span className="text-xs font-extrabold w-4" style={{ color: rankColor(i) }}>{i + 1}</span>
                          <div className="flex-1 text-xs font-bold text-white">{bareMatchup(l.awayTeam, l.awayScore, l.homeTeam, l.homeScore, l.sport) || <>{l.awayTeam} {l.awayScore}—{l.homeTeam} {l.homeScore}</>}</div>
                          <span className="text-xs text-zinc-400 shrink-0">{whenLabel(l.sport, l.week, null, l.gameDate)}</span>
                          <span className="text-sm font-extrabold" style={{ color: readable(rc(l.rating)) }}>{l.rating}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Rating Distribution */}
            {sportLogs.length > 0 && (
              <div id="rating-dist" className="rounded-2xl p-4 bg-zinc-900 border border-zinc-800 scroll-mt-20">
                <h3 className="text-base font-bold text-white mb-3">{profileSport === "mlb" ? "⚾" : "🏈"} Rating Distribution</h3>
                <RBars
                  dist={Array(10).fill(0).map((_, i) => sportLogs.filter((l) => l.rating > 0 && Math.round(l.rating) === i + 1).length)}
                  onBarClick={(rating) => {
                    const games = sportLogs.filter(l => l.rating > 0 && Math.round(l.rating) === rating);
                    setBarDrilldown({ rating, games });
                  }}
                />
              </div>
            )}
            </>}
          </div>
        )}
        </div>
        {/* Desktop sidebar: what the community is rating and arguing about.
            Sticks under the header and scrolls on its own if it is taller than
            the window (the bottom nav covers the last 52px of the page). Its
            column is reserved while it loads, so the games never jump sideways
            when it fills in. With nothing to show it is hidden and the page is
            one column (see `wide`); it stays mounted so it can still load later. */}
        {hasSidebar && (
          <aside className="hidden lg:block lg:empty:hidden lg:sticky lg:top-16 lg:max-h-[calc(100dvh_-_9rem)] lg:overflow-y-auto">
            {isDesktop && <CommunityShowcase variant="sidebar" compact={tab === "discover"} />}
          </aside>
        )}
      </div>

      {/* Bar drilldown modal */}
      {barDrilldown && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto" onClick={() => setBarDrilldown(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-zinc-950 rounded-t-3xl sm:rounded-3xl border border-zinc-800 max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 z-10 bg-zinc-950 px-5 pt-4 pb-3 border-b border-zinc-800 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold text-zinc-400 tracking-widest uppercase">Games You Rated</div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-lg font-bold text-white">{barDrilldown.games.length} {barDrilldown.games.length === 1 ? "game" : "games"} at</span>
                  <span className="text-xl font-extrabold px-2 py-0.5 rounded-lg" style={badgeStyle(rc(barDrilldown.rating))}>{barDrilldown.rating}</span>
                </div>
              </div>
              <button onClick={() => setBarDrilldown(null)} className="w-8 h-8 rounded-full bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center text-lg font-bold">×</button>
            </div>
            <div className="p-5">
              {barDrilldown.games.map(l => (
                <Link key={l.gameId} href={gameHref(l.gameId, l.sport, l.gameDate)} onClick={() => setBarDrilldown(null)} className="block">
                  <div className="flex items-center gap-3 p-3 rounded-xl mb-2 bg-zinc-900 border border-zinc-800 hover:border-red-600/40 transition-all">
                    <div className="flex-1">
                      <div className="text-sm font-bold text-white">{bareMatchup(l.awayTeam, l.awayScore, l.homeTeam, l.homeScore, l.sport) || <>{l.awayTeam} {l.awayScore}—{l.homeTeam} {l.homeScore}</>}</div>
                      <div className="text-[11px] text-zinc-400">{whenLabel(l.sport, l.week, l.season, l.gameDate)}</div>
                      {l.review && <div className="text-xs text-zinc-400 italic mt-1 line-clamp-2">&quot;{l.review}&quot;</div>}
                    </div>
                    <div className="w-11 h-11 flex items-center justify-center font-extrabold rounded-xl text-base shrink-0" style={badgeStyle(rc(l.rating))}>{l.rating}</div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {showEditProfile && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          {/* Success overlay */}
          {profileSaved && (
            <>
              <style>{`
                @keyframes nbCheckPop {
                  0% { opacity: 0; transform: scale(0.3); }
                  60% { opacity: 1; transform: scale(1.15); }
                  100% { opacity: 1; transform: scale(1); }
                }
                @keyframes nbCheckRing {
                  0% { transform: scale(0.6); opacity: 0.8; }
                  100% { transform: scale(1.8); opacity: 0; }
                }
                @keyframes nbFadeIn { from { opacity: 0; } to { opacity: 1; } }
              `}</style>
              <div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/70 backdrop-blur-sm" style={{ animation: "nbFadeIn 0.2s ease-out" }}>
                <div className="flex flex-col items-center">
                  <div className="relative">
                    <div className="absolute inset-0 rounded-full bg-green-500/40" style={{ animation: "nbCheckRing 0.9s ease-out" }} />
                    <div className="w-20 h-20 rounded-full bg-green-600 flex items-center justify-center text-white text-4xl font-bold" style={{ animation: "nbCheckPop 0.45s cubic-bezier(0.34,1.56,0.64,1)" }}>
                      ✓
                    </div>
                  </div>
                  <div className="mt-4 text-lg font-extrabold text-white" style={{ animation: "nbFadeIn 0.3s ease-out 0.2s both" }}>Profile Saved</div>
                </div>
              </div>
            </>
          )}
          <div className="w-full max-w-md bg-zinc-950 rounded-t-3xl sm:rounded-3xl border border-zinc-800 max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 z-10 bg-zinc-950 px-5 pt-5 pb-3 border-b border-zinc-800 flex items-center justify-between">
              <div className="text-lg font-bold text-white">Edit Profile</div>
              <button onClick={() => setShowEditProfile(false)} className="w-8 h-8 rounded-full bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center text-lg font-bold">×</button>
            </div>
            <div className="p-5">{/* scrollable body */}

            {/* Status banner */}
            {handleError && (
              <>
                <style>{`
                  @keyframes nbBannerIn {
                    0% { opacity: 0; transform: translateY(-8px); }
                    100% { opacity: 1; transform: translateY(0); }
                  }
                `}</style>
                <div
                  className={`mb-4 px-3 py-2.5 rounded-lg text-sm font-bold text-center flex items-center justify-center gap-2 ${
                    handleError.startsWith("✓") ? "bg-green-700/95 text-white" :
                    handleError === "Saving..." ? "bg-zinc-800 text-zinc-200" :
                    "bg-red-600/90 text-white"
                  }`}
                  style={{ animation: "nbBannerIn 0.22s ease-out" }}
                >
                  {handleError === "Saving..." && (
                    <span className="inline-block w-3.5 h-3.5 border-2 border-zinc-500 border-t-white rounded-full animate-spin" />
                  )}
                  {handleError.startsWith("✓") && <span className="text-base leading-none">✓</span>}
                  <span>{handleError.replace("✓ ", "").replace("...", "…")}</span>
                </div>
              </>
            )}

            {/* Avatar upload */}
            <div className="mb-4 flex items-center gap-4">
              <div className="relative shrink-0">
                {editAvatarUrl ? (
                  <img src={editAvatarUrl} referrerPolicy="no-referrer" className="w-20 h-20 rounded-full border-2 border-zinc-800 object-cover" />
                ) : (
                  <div className="w-20 h-20 rounded-full border-2 border-zinc-800 bg-gradient-to-br from-red-600 to-red-900 flex items-center justify-center text-white text-2xl font-extrabold">
                    {(editDisplayName || profile?.handle || "U")[0]?.toUpperCase()}
                  </div>
                )}
                {avatarUploading && (
                  <div className="absolute inset-0 rounded-full bg-black/60 flex items-center justify-center text-white text-xs font-bold">...</div>
                )}
              </div>
              <div className="flex-1">
                <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider">Profile Photo</label>
                <div className="flex gap-2 mt-1.5">
                  <label className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold cursor-pointer hover:bg-red-700 transition-colors">
                    📷 Upload
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                      onChange={(e) => { if (e.target.files?.[0]) uploadAvatar(e.target.files[0]); e.target.value = ""; }} />
                  </label>
                  {editAvatarUrl && (
                    <button onClick={clearAvatar} className="px-3 py-1.5 rounded-lg bg-zinc-800 text-zinc-300 text-xs font-bold hover:bg-zinc-700 transition-colors">
                      Remove
                    </button>
                  )}
                </div>
                <div className="text-[11px] text-zinc-400 mt-1">JPG, PNG, or WEBP · max 5MB</div>
              </div>
            </div>

            <div className="mb-3">
              <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider">Handle</label>
              <div className="flex items-center mt-1 rounded-xl bg-zinc-900 border border-zinc-800 px-3">
                <span className="text-zinc-400 text-sm">@</span>
                <input value={editHandle} onChange={(e) => { setEditHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "")); setHandleError(""); }}
                  className="flex-1 py-2.5 bg-transparent text-white text-sm outline-none" />
              </div>
              <div className="text-xs text-zinc-400 mt-1">3-20 chars, letters/numbers/underscores only</div>
            </div>

            <div className="mb-3">
              <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider">Display Name</label>
              <input value={editDisplayName} onChange={(e) => setEditDisplayName(e.target.value)}
                className="w-full mt-1 px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white text-sm outline-none focus:border-red-600" />
            </div>

            <div className="mb-4">
              <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider">Bio</label>
              <textarea value={editBio} onChange={(e) => setEditBio(e.target.value.slice(0, 160))} rows={3} placeholder="Tell people about yourself..."
                className="w-full mt-1 px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white text-sm outline-none focus:border-red-600 resize-none" />
              <div className="text-xs text-zinc-400 mt-1">{editBio.length}/160</div>
            </div>

            {FAV_SPORTS.map((s) => {
              const sel = editTeams[s.id] || "";
              const pick = (t) => setEditTeams((prev) => ({ ...prev, [s.id]: t }));
              return (
                <div key={s.id} className="mb-4">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-zinc-400 uppercase tracking-wider">{s.emoji} Favorite {s.label} Team</label>
                    <span className="text-xs font-bold text-red-400">{sel ? teamName(s.id, sel) : "Not set"}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto p-2 mt-1 rounded-xl bg-zinc-900 border border-zinc-800">
                    <button onClick={() => pick("")} className={`px-2.5 py-1 rounded-full text-xs font-bold border ${sel === "" ? "bg-zinc-700 text-white border-zinc-600" : "bg-zinc-950 text-zinc-400 border-transparent"}`}>None</button>
                    {(TEAMS_BY_SPORT[s.id] || []).map((t) => (
                      <button key={t} onClick={() => pick(t)} className={`px-2.5 py-1 rounded-full text-xs font-bold border ${sel === t ? "bg-red-600 text-white border-red-600" : "bg-zinc-950 text-zinc-400 border-transparent"}`}>{t}</button>
                    ))}
                  </div>
                </div>
              );
            })}
            <div className="text-[11px] text-zinc-400 mb-4 -mt-2">Used for fandom filters on each sport&apos;s games.</div>

            <div className="flex gap-2">
              <button onClick={() => setShowEditProfile(false)} className="flex-1 py-2.5 rounded-xl bg-zinc-800 text-zinc-400 font-semibold text-sm">Cancel</button>
              <button onClick={async () => {
                if (!editHandle.trim() || editHandle.length < 3) {
                  setHandleError("Handle must be at least 3 characters");
                  return;
                }
                if (editHandle.length > 20) {
                  setHandleError("Handle max 20 characters");
                  return;
                }
                setHandleError("Saving...");
                try {
                  const tRes = await sbFetch(`profiles?handle=eq.${editHandle}&select=user_id`);
                  const tArr = await tRes.json();
                  const taken = tArr && tArr[0];
                  if (taken && taken.user_id !== user.id) {
                    setHandleError("Handle already taken");
                    return;
                  }
                  const uRes = await sbFetch(`profiles?user_id=eq.${user.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({
                      handle: editHandle,
                      display_name: editDisplayName || null,
                      bio: editBio || null,
                      ...Object.fromEntries(FAV_SPORTS.map((s) => [favKey(s.id), editTeams[s.id] || null])),
                      avatar_url: editAvatarUrl || null,
                      updated_at: new Date().toISOString(),
                    }),
                  });
                  if (!uRes.ok) {
                    const errTxt = await uRes.text();
                    setHandleError(`Save failed: ${errTxt.substring(0, 80)}`);
                    return;
                  }
                  await refreshProfile();
                  setHandleError("");
                  setProfileSaved(true);
                  setTimeout(() => { setProfileSaved(false); setShowEditProfile(false); }, 1500);
                } catch (e) { console.error(e); setHandleError(`Error: ${e.message}`); }
              }} disabled={handleError === "Saving..."} className="flex-1 py-2.5 rounded-xl bg-red-600 text-white font-bold text-sm disabled:opacity-60 flex items-center justify-center gap-2">
                {handleError === "Saving..." && <span className="inline-block w-3.5 h-3.5 border-2 border-red-300 border-t-white rounded-full animate-spin" />}
                {handleError === "Saving..." ? "Saving…" : "Save Changes"}
              </button>
            </div>
            </div>{/* /scrollable body */}
          </div>
        </div>
      )}

      {/* New List Modal */}
      {showNewList && (
        <div className="fixed inset-0 bg-black/60 z-[200] flex items-center justify-center p-5" onClick={() => setShowNewList(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-zinc-900 rounded-2xl p-5 border border-zinc-800">
            <div className="text-base font-bold text-white mb-3">Create New List</div>
            <input value={newListName} onChange={(e) => setNewListName(e.target.value)} placeholder="List name..." autoFocus
              className="w-full p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-sm outline-none mb-3" />
            <div className="flex gap-2">
              <button onClick={async () => {
                if (!newListName.trim() || !user) return;
                try {
                  const cRes = await sbFetch(`lists`, {
                    method: "POST",
                    headers: { "Prefer": "return=representation" },
                    body: JSON.stringify({ user_id: user.id, name: newListName.trim(), icon: "📋" })
                  });
                  if (cRes.ok) {
                    const arr = await sbJson(cRes);
                    const data = Array.isArray(arr) ? arr[0] : arr;
                    if (data) setLists([...lists, data]);
                  }
                } catch (e) { console.error("Create list:", e); }
                setNewListName("");
                setShowNewList(false);
              }}
                className="flex-1 py-2.5 bg-red-600 text-white rounded-xl font-bold text-sm">Create</button>
              <button onClick={() => setShowNewList(false)} className="px-4 py-2.5 bg-zinc-800 text-zinc-400 rounded-xl font-semibold text-sm">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Notifications panel */}
      {showNotifs && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto" onClick={() => setShowNotifs(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-zinc-950 rounded-t-3xl sm:rounded-3xl border border-zinc-800 max-h-[85vh] overflow-y-auto">
            <div className="sticky top-0 z-10 bg-zinc-950 px-5 pt-4 pb-3 border-b border-zinc-800 flex items-center justify-between">
              <div className="text-base font-bold text-white">🔔 Notifications</div>
              <button onClick={() => setShowNotifs(false)} className="w-8 h-8 rounded-full bg-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center text-lg font-bold">×</button>
            </div>
            <div className="p-4">
              {notifPerm === "default" && (
                <button onClick={enableNotifs} className="w-full mb-3 py-2.5 rounded-xl bg-red-600/10 border border-red-600/30 text-red-400 text-xs font-bold">
                  🔔 Enable browser alerts for new activity
                </button>
              )}
              {notifPerm === "denied" && (
                <div className="mb-3 text-[11px] text-zinc-400 text-center">Browser alerts are blocked — enable them in your browser&apos;s site settings.</div>
              )}
              {notifs.length === 0 ? (
                <div className="text-center py-10">
                  <div className="text-4xl mb-2">🔕</div>
                  <div className="text-sm font-bold text-white">Nothing yet</div>
                  <div className="text-xs text-zinc-400 mt-1">Follow people, rate games, and join discussions to see activity here.</div>
                </div>
              ) : notifs.map((n) => {
                const name = n.profile?.display_name || `@${n.profile?.handle || "someone"}`;
                const when = new Date(n.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
                const avatar = n.profile?.avatar_url ? (
                  <img src={n.profile.avatar_url} referrerPolicy="no-referrer" className="w-9 h-9 rounded-full shrink-0" />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-gradient-to-br from-red-600 to-red-900 flex items-center justify-center text-xs font-bold text-white shrink-0">{(n.profile?.display_name || n.profile?.handle || "?")[0]?.toUpperCase()}</div>
                );
                if (n.type === "follow") {
                  return (
                    <Link key={n.id} href={n.profile?.handle ? `/u/${n.profile.handle}` : "#"} onClick={() => setShowNotifs(false)} className="block">
                      <div className="flex items-center gap-3 p-2.5 rounded-xl mb-2 bg-zinc-900 border border-zinc-800 hover:border-red-600/40 transition-all">
                        {avatar}
                        <div className="flex-1 min-w-0">
                          <div className="text-xs text-white"><span className="font-bold">{name}</span><span className="text-zinc-400"> followed you</span></div>
                          <div className="text-[11px] text-zinc-400">{when}</div>
                        </div>
                        <span className="text-lg shrink-0">👤</span>
                      </div>
                    </Link>
                  );
                }
                if (n.type === "reaction") {
                  return (
                    <div key={n.id} className="flex items-center gap-3 p-2.5 rounded-xl mb-2 bg-zinc-900 border border-zinc-800">
                      {avatar}
                      <div className="flex-1 min-w-0">
                        <div className="text-xs text-white"><span className="font-bold">{name}</span><span className="text-zinc-400"> reacted to your comment</span></div>
                        <div className="text-[11px] text-zinc-400">{when}</div>
                      </div>
                      <span className="text-xl shrink-0">{n.data.emoji}</span>
                    </div>
                  );
                }
                const r = n.data;
                return (
                  <Link key={n.id} href={gameHref(r.game_id, r.sport, r.game_date)} onClick={() => setShowNotifs(false)} className="block">
                    <div className="flex items-center gap-3 p-2.5 rounded-xl mb-2 bg-zinc-900 border border-zinc-800 hover:border-red-600/40 transition-all">
                      {avatar}
                      <div className="flex-1 min-w-0">
                        <div className="text-xs text-white"><span className="font-bold">{name}</span> <span className="text-zinc-400">rated</span></div>
                        <div className="text-sm font-bold text-white truncate">{bareMatchup(r.away_team, r.away_score, r.home_team, r.home_score, r.sport) || <>{r.away_team} {r.away_score} — {r.home_team} {r.home_score}</>}</div>
                        <div className="text-[11px] text-zinc-400">{when}</div>
                      </div>
                      <div className="w-9 h-9 flex items-center justify-center font-extrabold rounded-lg text-sm shrink-0" style={badgeStyle(rc(parseFloat(r.rating)))}>{parseFloat(r.rating).toFixed(1)}</div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <Nav tab={tab} setTab={setTab} />
    </div>
  );
}


export default function Home() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#09090b]" />}>
      <HomeContent />
    </Suspense>
  );
}
