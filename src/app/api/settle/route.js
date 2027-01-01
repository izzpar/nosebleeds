// src/app/api/settle/route.js
// Server-side settlement backstop, run on a schedule by Vercel Cron.
// Settles EVERY user's pending picks (pick'em + Beat the Streak) once their
// game has finished. Uses the Supabase service-role key to bypass RLS.
//
// Required env vars (set in Vercel project settings + .env.local for local testing):
//   NEXT_PUBLIC_SUPABASE_URL       (already set)
//   SUPABASE_SERVICE_ROLE_KEY      (server-only secret — NEVER prefix with NEXT_PUBLIC_)
//   CRON_SECRET                    (optional; if set, Vercel sends it and we verify)
//
// Two callers:
//   - Vercel Cron (Authorization: Bearer CRON_SECRET) settles everyone's picks.
//     It then fills in final scores on ratings rows: a rating saved before or
//     during a game has no score yet (or the pre-game 0 to 0), so once ESPN says
//     the game is over it gets the real final. Rows with a real score are left alone.
//   - A signed-in user (POST, Authorization: Bearer <their Supabase session token>)
//     settles only their own picks right away. Browsers never write results
//     themselves; the database refuses it (see supabase/setup.sql).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports";
const SPORT_PATHS = { nfl: "football/nfl", mlb: "baseball/mlb", nba: "basketball/nba", nhl: "hockey/nhl" };

// Ratings rows still waiting for a final: score missing, or the pre-game 0 to 0.
const NEEDS_SCORE = "or=(away_score.is.null,home_score.is.null,and(away_score.eq.0,home_score.eq.0))";
// Long enough to cover a row made weeks before its game (hype, rooting). Games
// dated after today are skipped without a lookup, so the wide window is cheap.
const SCORE_LOOKBACK_DAYS = 120; // an older row that still has no score is left alone
const SCORE_GAMES_PER_RUN = 40;
// Measured from the start of the request, to answer inside maxDuration:
const SCORE_STOP_MS = 45000; // no new game is started after this
const SCORE_ABORT_MS = 55000; // whatever is still in flight is dropped here

const EASTERN_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function sb(path, options = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
}

// One game's ESPN summary, or null when it cannot be read.
async function fetchSummary(sportPath, gameId, signal) {
  try {
    const r = await fetch(`${ESPN_BASE}/${sportPath}/summary?event=${gameId}`, signal ? { signal } : undefined);
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}

// The little the score step needs from a summary: is the game over, how it
// ended, and when it was played.
function finalOf(comp) {
  const competitors = comp?.competitors || [];
  const home = competitors.find((c) => c.homeAway === "home");
  const away = competitors.find((c) => c.homeAway === "away");
  return {
    completed: !!comp?.status?.type?.completed,
    awayScore: parseInt(away?.score, 10),
    homeScore: parseInt(home?.score, 10),
    date: comp?.date || null,
  };
}

// The calendar day a game is filed under (US Eastern), as YYYY-MM-DD, or null.
function easternDay(iso) {
  const t = Date.parse(iso || "");
  if (isNaN(t)) return null;
  const day = EASTERN_DAY.format(t);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

export async function GET(request) {
  const startedAt = Date.now();
  // If CRON_SECRET is configured, require Vercel's Authorization header to match.
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    }
  }
  // What the pick step learns from ESPN, so the score step need not ask twice.
  const finals = new Map();
  const res = await settle("", finals);
  if (!res.ok) return res;

  // Cron only: fill in final scores on ratings rows. The picks are already
  // settled, so a failure here is reported next to that result, never instead of it.
  const answer = await res.json();
  try {
    answer.scores = await fillFinalScores(startedAt, finals);
  } catch (e) {
    answer.scores = { checked: 0, filled: 0, deferred: 0, upcoming: 0, error: "score step failed" };
  }
  return Response.json(answer);
}

// A signed-in user settling their own picks on demand.
export async function POST(request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return Response.json({ error: "unauthorized" }, { status: 401 });
  let userId = null;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
    });
    if (r.ok) userId = (await r.json())?.id || null;
  } catch (e) { /* treated as unauthorized */ }
  if (!/^[0-9a-f-]{36}$/i.test(userId || "")) return Response.json({ error: "unauthorized" }, { status: 401 });
  return settle(`&user_id=eq.${userId}`);
}

async function settle(userFilter, finals) {
  if (!SERVICE_KEY) {
    return new Response(JSON.stringify({ error: "missing SUPABASE_SERVICE_ROLE_KEY" }), { status: 500 });
  }

  const nowIso = new Date().toISOString();

  // Pending picks whose game has already locked (started)
  let pending = [];
  try {
    const r = await sb(`predictions?status=eq.pending&locks_at=lt.${nowIso}${userFilter}&select=*`);
    pending = await r.json();
  } catch (e) {
    return new Response(JSON.stringify({ error: "fetch pending failed", detail: String(e) }), { status: 500 });
  }
  if (!Array.isArray(pending)) pending = [];

  // Group picks by game so we fetch each game's result only once
  const byGame = {};
  for (const p of pending) {
    const key = `${p.sport || "nfl"}:${p.game_id}`;
    (byGame[key] = byGame[key] || []).push(p);
  }

  let settled = 0;
  for (const key of Object.keys(byGame)) {
    const sep = key.indexOf(":");
    const sport = key.slice(0, sep);
    const gameId = key.slice(sep + 1);
    const sportPath = SPORT_PATHS[sport] || SPORT_PATHS.nfl;

    const d = await fetchSummary(sportPath, gameId);
    if (!d) continue;

    const comp = d.header?.competitions?.[0];
    // Only a note for the score step: an oddly shaped answer must never stop the picks.
    if (finals) { try { finals.set(key, finalOf(comp)); } catch (e) { /* no note, the score step looks it up itself */ } }
    if (!comp?.status?.type?.completed) continue; // game not final yet

    const competitors = comp.competitors || [];
    const homeC = competitors.find((c) => c.homeAway === "home");
    const awayC = competitors.find((c) => c.homeAway === "away");
    if (!homeC || !awayC) continue;
    const homeAbbr = homeC.team?.abbreviation;
    const awayAbbr = awayC.team?.abbreviation;
    const homeScore = parseInt(homeC.score, 10);
    const awayScore = parseInt(awayC.score, 10);
    const winnerAbbr = homeC.winner ? homeAbbr : awayC.winner ? awayAbbr : null;

    const startedAt = Date.parse(comp.date || d.header?.competitions?.[0]?.date || "");
    for (const pick of byGame[key]) {
      let result = null;
      let units = null;

      // A pick made (or last changed) after the game really started doesn't count.
      if (!isNaN(startedAt) && Date.parse(pick.created_at) > startedAt) {
        result = "void";
        if (pick.pick_type === "winner" || pick.pick_type === "ats") units = 0;
      } else if (pick.pick_type === "winner") {
        if (!winnerAbbr) result = "push";
        else result = pick.pick_value === winnerAbbr ? "won" : "lost";
        if (result === "won") {
          const ml = pick.moneyline;
          units = ml != null ? (ml > 0 ? ml / 100 : 100 / Math.abs(ml)) : 100 / 110;
        } else if (result === "lost") units = -1;
        else units = 0;
        units = Math.round(units * 100) / 100;
      } else if (pick.pick_type === "ats") {
        const pickedIsHome = pick.pick_value === homeAbbr;
        const pickedScore = pickedIsHome ? homeScore : awayScore;
        const oppScore = pickedIsHome ? awayScore : homeScore;
        const margin = pickedScore - oppScore;
        const m = (pick.pick_label || "").match(/([+-]\d+(?:\.\d+)?)\s*$/);
        const signed = m ? parseFloat(m[1]) : 0;
        const adj = margin + signed;
        result = adj > 0 ? "won" : adj < 0 ? "lost" : "push";
        units = result === "won" ? Math.round((100 / 110) * 100) / 100 : result === "lost" ? -1 : 0;
      } else if (pick.pick_type === "team_win") {
        // Beat the Streak — team to win (no units)
        if (!winnerAbbr) result = "void";
        else result = pick.pick_value === winnerAbbr ? "won" : "lost";
      } else if (pick.pick_type === "hitter_hit") {
        // Beat the Streak — hitter to get >= 1 hit
        let found = false;
        let hits = null;
        const players = d.boxscore?.players || [];
        for (const tp of players) {
          const batting = (tp.statistics || []).find((s) => s.type === "batting" || s.name === "batting");
          if (!batting) continue;
          const hIdx = (batting.labels || []).indexOf("H");
          const ath = (batting.athletes || []).find((a) => String(a.athlete?.id) === String(pick.pick_value));
          if (ath) {
            found = true;
            hits = hIdx >= 0 ? parseInt(ath.stats?.[hIdx], 10) : null;
            break;
          }
        }
        if (!found || hits == null || isNaN(hits)) result = "void";
        else result = hits >= 1 ? "won" : "lost";
      }

      if (result) {
        const body = {
          status: result,
          settled_at: new Date().toISOString(),
          result_away: `${awayAbbr} ${awayScore}`,
          result_home: `${homeAbbr} ${homeScore}`,
        };
        if (units != null) body.units = units;
        try {
          const patch = await sb(`predictions?id=eq.${pick.id}`, {
            method: "PATCH",
            body: JSON.stringify(body),
          });
          if (patch.ok) settled++;
        } catch (e) { /* skip this pick */ }
      }
    }
  }

  return Response.json({ ok: true, settled, checked: pending.length });
}

// Cron only. Gives ratings rows the final score of their game once ESPN says
// it is over. Writes away_score and home_score, plus game_date where that is
// empty, and only on rows that still match NEEDS_SCORE.
// Counts are games: checked (looked up), filled (final written), deferred (left
// for the next run by the per-run cap or the clock), upcoming (dated after today).
// A game that really ended 0 to 0 keeps matching NEEDS_SCORE, so it is looked up
// again every hour until its rows are 120 days old. That is rare and cheap.
async function fillFinalScores(startedAt, finals) {
  const out = { checked: 0, filled: 0, deferred: 0, upcoming: 0 };
  const signal = AbortSignal.timeout(Math.max(1, SCORE_ABORT_MS - (Date.now() - startedAt)));

  // Only the sports this file has an ESPN path for. Newest rows first, so the
  // games people are rating now are looked at first.
  const since = new Date(Date.now() - SCORE_LOOKBACK_DAYS * 86400000).toISOString();
  const r = await sb(
    `ratings?sport=in.(${Object.keys(SPORT_PATHS).join(",")})&${NEEDS_SCORE}&created_at=gte.${since}` +
      `&select=id,game_id,sport,away_score,home_score,game_date&order=created_at.desc&limit=1000`,
    { signal }
  );
  // An error body is JSON too, so check the status before trusting the rows.
  if (!r.ok) return { ...out, error: "ratings read failed" };
  const rows = await r.json();
  if (!Array.isArray(rows)) return { ...out, error: "ratings read failed" };

  const games = new Map();
  for (const row of rows) {
    if (!row) continue;
    const hasScore = row.away_score != null && row.home_score != null
      && !(Number(row.away_score) === 0 && Number(row.home_score) === 0);
    if (hasScore) continue;
    const sport = row.sport;
    const gameId = String(row.game_id ?? "");
    // Both go into a URL and a filter below, so only known shapes get that far.
    if (typeof sport !== "string" || !Object.hasOwn(SPORT_PATHS, sport) || !/^\d{1,20}$/.test(gameId)) continue;
    const key = `${sport}:${gameId}`;
    let g = games.get(key);
    if (!g) games.set(key, (g = { key, sport, gameId, needsDate: false, day: null }));
    const day = typeof row.game_date === "string" && /^\d{4}-\d{2}-\d{2}/.test(row.game_date) ? row.game_date.slice(0, 10) : null;
    if (!day) g.needsDate = true;
    else if (!g.day || day < g.day) g.day = day;
  }

  // UTC is never behind US Eastern, so a game dated after today's UTC day
  // cannot be over yet. Hype for next week's games would otherwise use up the
  // per-run cap every hour.
  const today = new Date().toISOString().slice(0, 10);
  for (const g of games.values()) {
    if (g.day && g.day > today) { out.upcoming++; continue; }
    if (out.checked >= SCORE_GAMES_PER_RUN || Date.now() - startedAt >= SCORE_STOP_MS) { out.deferred++; continue; }
    out.checked++;
    try {
      let outcome = finals?.get(g.key);
      if (!outcome) {
        const d = await fetchSummary(SPORT_PATHS[g.sport], g.gameId, signal);
        if (!d) continue;
        outcome = finalOf(d.header?.competitions?.[0]);
      }
      if (!outcome.completed || isNaN(outcome.awayScore) || isNaN(outcome.homeScore)) continue;

      const where = `ratings?game_id=eq.${g.gameId}&sport=eq.${g.sport}&${NEEDS_SCORE}`;
      // The day goes in first: once the score is written these rows no longer
      // match NEEDS_SCORE. If it fails the score is still written.
      const day = g.needsDate ? easternDay(outcome.date) : null;
      if (day) {
        try {
          await sb(`${where}&game_date=is.null`, { method: "PATCH", body: JSON.stringify({ game_date: day }), signal });
        } catch (e) { /* the score below matters more */ }
      }
      const patch = await sb(where, {
        method: "PATCH",
        body: JSON.stringify({ away_score: outcome.awayScore, home_score: outcome.homeScore }),
        signal,
      });
      if (patch.ok) out.filled++;
    } catch (e) { /* this game is tried again next run */ }
  }
  return out;
}
