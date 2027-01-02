"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Nav from "@/components/Nav";
import { Icon } from "@/components/ui";
import { useAuth } from "@/components/AuthProvider";
import { settleMyPicks } from "@/lib/sbrest";

const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports";
const SPORT_PATHS = { nfl: "football/nfl", mlb: "baseball/mlb", nba: "basketball/nba", nhl: "hockey/nhl" };
const SPORT_EMOJI = { nfl: "🏈", mlb: "⚾", nba: "🏀", nhl: "🏒" };
// Sports whose daily slate we pull team-to-win props from (NFL is weekly, still works by date)
const STREAK_SPORTS = ["mlb", "nba", "nhl", "nfl"];

// Local calendar day (user timezone)
function localDay(iso) {
  const d = iso ? new Date(iso) : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function fmtTime(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}
// Moneyline → implied win probability (0-1)
function mlToProb(ml) {
  if (ml == null) return null;
  return ml > 0 ? 100 / (ml + 100) : Math.abs(ml) / (Math.abs(ml) + 100);
}

export default function StreakPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [props, setProps] = useState([]);       // today's curated propositions
  const [myStreakPicks, setMyStreakPicks] = useState([]);
  // "loading" until my picks have been read once, "failed" when that read did
  // not come back. A pick is only placed from "ready": without the list there
  // is no telling whether today already has one, and a second would be stored.
  const [picksState, setPicksState] = useState("loading");
  const saveOut = useRef(false); // a pick save is on its way
  const [saving, setSaving] = useState(null);
  const [toast, setToast] = useState("");
  const [checking, setChecking] = useState(false);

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
    if (res.status === 401 && !retried && session?.refresh_token) {
      try {
        const refreshRes = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
          method: "POST",
          headers: { "apikey": process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: session.refresh_token }),
        });
        if (refreshRes.ok) {
          const newSession = await refreshRes.json();
          localStorage.setItem(tokenKey, JSON.stringify({ ...session, ...newSession }));
          return sbFetch(path, options, true);
        }
      } catch (e) {}
    }
    return res;
  };
  const sbJson = async (res) => {
    try { const d = await res.json(); return Array.isArray(d) ? d : []; }
    catch (e) { return []; }
  };
  // My streak picks, oldest first. Throws unless the answer is a list of rows:
  // an error body must never be taken for "no picks".
  const readPicks = async () => {
    const res = await sbFetch(`predictions?user_id=eq.${user.id}&mode=eq.streak&order=game_date.asc&select=*`);
    if (!res.ok) throw new Error(`streak picks ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error("streak picks: not a list");
    return rows;
  };

  // ---- Build today's prop pool across sports. Team-to-win for all; plus the
  // signature MLB hitter-to-get-a-hit props. ----
  useEffect(() => {
    let cancelled = false;
    async function loadProps() {
      setLoading(true);
      try {
        const all = [];
        const d = new Date();
        const dateParam = `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,"0")}${String(d.getDate()).padStart(2,"0")}`;

        // Pull every sport's slate in parallel
        const slates = await Promise.all(STREAK_SPORTS.map(async (sp) => {
          try {
            const r = await fetch(`${ESPN_BASE}/${SPORT_PATHS[sp]}/scoreboard?dates=${dateParam}`);
            if (!r.ok) return { sport: sp, scheduled: [] };
            const d2 = await r.json();
            const scheduled = [];
            (d2.events || []).forEach(e => {
              const c = e.competitions?.[0];
              if (!c || c.status?.type?.name !== "STATUS_SCHEDULED") return;
              const ho = (c.competitors || []).find(t => t.homeAway === "home");
              const aw = (c.competitors || []).find(t => t.homeAway === "away");
              if (!ho || !aw) return;
              scheduled.push({ e, ho, aw, comp: c });
            });
            return { sport: sp, scheduled };
          } catch (e) { return { sport: sp, scheduled: [] }; }
        }));
        if (cancelled) return;

        for (const { sport, scheduled } of slates) {
          scheduled.sort((a, b) => new Date(a.e.date) - new Date(b.e.date));

          if (sport === "mlb") {
            // MLB keeps the richer two-pass: summary per game for moneylines + hitters
            for (const { e, ho, aw } of scheduled.slice(0, 20)) {
              if (cancelled) return;
              let homeML = null, awayML = null;
              try {
                const sumR = await fetch(`${ESPN_BASE}/${SPORT_PATHS.mlb}/summary?event=${e.id}`);
                if (!sumR.ok) continue;
                const sd = await sumR.json();
                const pc = sd.pickcenter?.[0];
                if (pc) {
                  if (pc.homeTeamOdds?.moneyLine != null) homeML = pc.homeTeamOdds.moneyLine;
                  if (pc.awayTeamOdds?.moneyLine != null) awayML = pc.awayTeamOdds.moneyLine;
                }
                [
                  { side: ho, ml: homeML, opp: aw },
                  { side: aw, ml: awayML, opp: ho },
                ].forEach(({ side, ml, opp }) => {
                  const prob = mlToProb(ml);
                  if (prob == null || prob < 0.30 || prob > 0.70) return;
                  all.push({
                    key: `${e.id}-${side.team.abbreviation}-win`,
                    propClass: "team", game_id: e.id, sport: "mlb", date: e.date,
                    pick_type: "team_win", pick_value: side.team.abbreviation,
                    pick_label: `${side.team.displayName} to beat ${opp.team.abbreviation}`,
                    teamAbbr: side.team.abbreviation, teamName: side.team.displayName,
                    teamLogo: side.team.logo, oppAbbr: opp.team.abbreviation,
                    prob, moneyline: ml,
                  });
                });
                (sd.leaders || []).forEach(teamL => {
                  const teamAbbr = teamL.team?.abbreviation;
                  const teamLogo = teamL.team?.logos?.[0]?.href || teamL.team?.logo;
                  const oppAbbr = teamAbbr === ho.team.abbreviation ? aw.team.abbreviation : ho.team.abbreviation;
                  const avgCat = (teamL.leaders || []).find(c => c.name === "avg");
                  (avgCat?.leaders || []).slice(0, 1).forEach(l => {
                    const ath = l.athlete;
                    if (!ath) return;
                    const avg = parseFloat(l.displayValue);
                    if (isNaN(avg)) return;
                    const hitProb = 1 - Math.pow(1 - avg, 3.8);
                    all.push({
                      key: `${e.id}-${ath.id}-hit`,
                      propClass: "hitter", game_id: e.id, sport: "mlb", date: e.date,
                      pick_type: "hitter_hit", pick_value: String(ath.id),
                      pick_label: `${ath.displayName} to get a hit`,
                      playerName: ath.displayName, playerId: String(ath.id),
                      playerAvg: l.displayValue, playerPos: ath.position?.abbreviation || "",
                      teamAbbr, teamName: teamL.team?.displayName, teamLogo, oppAbbr,
                      headshot: ath.headshot?.href || `https://a.espncdn.com/i/headshots/mlb/players/full/${ath.id}.png`,
                      prob: hitProb,
                    });
                  });
                });
              } catch (err) { /* skip game */ }
            }
          } else {
            // NFL / NBA / NHL: team-win props from scoreboard-level odds (one fetch, no per-game summaries)
            for (const { e, ho, aw, comp } of scheduled) {
              const odds = (comp.odds || [])[0] || {};
              [
                { side: ho, opp: aw, ml: odds.homeTeamOdds?.moneyLine },
                { side: aw, opp: ho, ml: odds.awayTeamOdds?.moneyLine },
              ].forEach(({ side, opp, ml }) => {
                const prob = mlToProb(ml);
                all.push({
                  key: `${e.id}-${side.team.abbreviation}-win`,
                  propClass: "team", game_id: e.id, sport, date: e.date,
                  pick_type: "team_win", pick_value: side.team.abbreviation,
                  pick_label: `${side.team.displayName} to beat ${opp.team.abbreviation}`,
                  teamAbbr: side.team.abbreviation, teamName: side.team.displayName,
                  teamLogo: side.team.logo, oppAbbr: opp.team.abbreviation,
                  prob, moneyline: ml,
                });
              });
            }
          }
        }

        // Hitters first (the signature prop); within a class, surface the strongest plays
        all.sort((a, b) => {
          if (a.propClass !== b.propClass) return a.propClass === "hitter" ? -1 : 1;
          if (a.propClass === "hitter") return b.prob - a.prob;
          // team props: known favorites first, then unknown-odds games
          if (a.prob == null && b.prob == null) return 0;
          if (a.prob == null) return 1;
          if (b.prob == null) return -1;
          return b.prob - a.prob;
        });
        if (!cancelled) setProps(all);
      } catch (e) { console.error("Streak props:", e); }
      if (!cancelled) setLoading(false);
    }
    loadProps();
    return () => { cancelled = true; };
  }, []);

  // ---- Load user's streak picks + settle finished ones ----
  useEffect(() => {
    if (!user) { setMyStreakPicks([]); setPicksState("loading"); return; }
    let cancelled = false;
    async function load() {
      let data;
      try {
        data = await readPicks();
      } catch (e) {
        console.error("Streak load:", e);
        // A list read earlier (same person, session renewed) stays as it is.
        if (!cancelled) setPicksState((s) => (s === "ready" ? s : "failed"));
        return;
      }
      if (cancelled) return;
      setMyStreakPicks(data);
      setPicksState("ready");
      try {
        const settled = await settleStreak(data);
        if (settled > 0 && !cancelled) {
          const refreshed = await readPicks();
          if (!cancelled) setMyStreakPicks(refreshed);
        }
      } catch (e) { console.error("Streak reload after settle:", e); } // the list above stays
    }
    load();
    return () => { cancelled = true; };
  }, [user]);

  // ---- Settlement for streak picks ----
  async function settleStreak(picks) {
    // Results are written only by the server (/api/settle); the database
    // refuses result changes from browsers.
    const now = Date.now();
    const due = picks.some((p) => p.status === "pending" && p.locks_at && new Date(p.locks_at).getTime() < now);
    return due ? settleMyPicks() : 0;
  }

  // Today's pick (if any) — one per calendar day across all sports
  const today = localDay();
  const todaysPick = myStreakPicks.find(p => p.game_date === today || localDay(p.locks_at) === today);

  // Compute streak stats (chronological — a loss zeroes the running streak)
  const settled = myStreakPicks.filter(p => p.status === "won" || p.status === "lost")
    .sort((a, b) => (a.game_date || "").localeCompare(b.game_date || ""));
  let curStreak = 0, bestStreak = 0, run = 0;
  settled.forEach(p => {
    if (p.status === "won") { run++; if (run > bestStreak) bestStreak = run; }
    else { run = 0; }
  });
  // current streak = trailing run of wins
  for (let i = settled.length - 1; i >= 0; i--) {
    if (settled[i].status === "won") curStreak++;
    else break;
  }

  async function pickProp(prop) {
    if (!user) { setToast("Sign in to play"); setTimeout(() => setToast(""), 2000); return; }
    if (prop.date && new Date(prop.date).getTime() < Date.now()) { setToast("That game already started"); setTimeout(() => setToast(""), 2000); return; }
    // One save at a time: a tap on another row while a save is out does not know of that pick yet.
    if (saveOut.current) return;
    if (picksState !== "ready") {
      setToast(picksState === "failed" ? "Couldn't load your picks. Reload the page." : "Still loading your picks…");
      setTimeout(() => setToast(""), 2200);
      return;
    }
    saveOut.current = true;
    setSaving(prop.key);
    try {
      const body = {
        user_id: user.id, sport: prop.sport, mode: "streak",
        game_id: prop.game_id, game_date: today,
        pick_type: prop.pick_type, pick_value: prop.pick_value, pick_label: prop.pick_label,
        moneyline: prop.moneyline ?? null,
        locks_at: prop.date, status: "pending",
      };
      let res;
      if (todaysPick) {
        // Replace today's single pick
        res = await sbFetch(`predictions?id=eq.${todaysPick.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            sport: body.sport, game_id: body.game_id, pick_type: body.pick_type,
            pick_value: body.pick_value, pick_label: body.pick_label, moneyline: body.moneyline,
            locks_at: body.locks_at, status: "pending",
          }),
        });
      } else {
        res = await sbFetch(`predictions`, { method: "POST", headers: { "Prefer": "return=representation" }, body: JSON.stringify(body) });
      }
      if (res.ok) {
        // The pick is stored. Show it from what was sent (a new row: from what
        // came back), so a failed reload can neither hide it nor read as a failed save.
        const saved = todaysPick
          ? { ...todaysPick, sport: body.sport, game_id: body.game_id, pick_type: body.pick_type, pick_value: body.pick_value, pick_label: body.pick_label, moneyline: body.moneyline, locks_at: body.locks_at, status: "pending" }
          : (await sbJson(res))[0];
        if (saved) setMyStreakPicks((cur) => (todaysPick ? cur.map((p) => (p.id === todaysPick.id ? saved : p)) : [...cur, saved]));
        else setPicksState("failed"); // stored, but the row did not come back: no more picks until the list is read
        setToast(todaysPick ? "Today's pick changed" : "Locked in — good luck! 🔥");
        try {
          const refreshed = await readPicks();
          setMyStreakPicks(refreshed);
          setPicksState("ready");
        } catch (e) { console.error("Streak reload after save:", e); }
      } else {
        console.error("Streak pick save:", res.status);
        setToast("Couldn't save your pick. Try again.");
      }
    } catch (e) {
      console.error("Streak pick save:", e);
      setToast("Couldn't save your pick. Try again.");
    }
    saveOut.current = false;
    setSaving(null);
    setTimeout(() => setToast(""), 2200);
  }

  async function handleCheck() {
    if (!user || checking) return;
    setChecking(true);
    try {
      const n = await settleStreak(myStreakPicks);
      // A failed reload must not empty the list: readPicks throws instead.
      setMyStreakPicks(await readPicks());
      setPicksState("ready");
      setToast(n > 0 ? `${n} result${n === 1 ? "" : "s"} in` : "No finished games yet");
    } catch (e) {
      console.error("Streak check:", e);
      setToast("Couldn't check results");
    }
    setChecking(false);
    setTimeout(() => setToast(""), 2200);
  }

  const hasPickedToday = !!todaysPick;
  const pendingCount = myStreakPicks.filter(p => p.status === "pending").length;

  return (
    <div className="min-h-screen pb-24">
      <div className="sticky top-0 z-50 backdrop-blur-xl bg-[#09090b]/90 border-b border-zinc-800">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <Link href="/predictions" className="text-zinc-400 hover:text-white text-sm font-medium">← Predictions</Link>
          <h1 className="text-sm font-bold text-white flex-1 flex items-center justify-center gap-1.5"><Icon name="flame" className="w-4 h-4 text-orange-500" /> Beat the Streak</h1>
          <div className="w-20" />
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 pt-4">
        {/* Streak counter hero */}
        <div className="rounded-2xl overflow-hidden bg-gradient-to-br from-orange-900/50 via-zinc-900 to-zinc-900 border border-orange-600/30 p-5 mb-4 text-center">
          <div className="text-[10px] font-bold text-orange-400 tracking-widest uppercase">Current Streak</div>
          <div className="text-6xl font-extrabold text-white mt-1 mb-1 flex items-center justify-center gap-1">{curStreak}<Icon name="flame" className="w-7 h-7 text-orange-500" /></div>
          <div className="text-[11px] text-zinc-400">Best ever: {bestStreak} · {settled.filter(p => p.status === "won").length} correct all-time</div>
        </div>

        {/* How it works */}
        <div className="rounded-xl bg-zinc-900/60 border border-zinc-800 p-3 mb-4 text-center">
          <span className="text-[11px] text-zinc-400">One pick per day across all sports. Pick a team to win — or a hot MLB hitter to get a hit. Hit it and your streak grows; miss and you're back to zero.</span>
        </div>

        {user && picksState === "failed" && (
          <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4 mb-4 text-center">
            <div className="text-sm font-bold text-white">{"Couldn't load your picks"}</div>
            <div className="text-[11px] text-zinc-400 mt-0.5">{"Your streak and today's pick may not be shown. Reload the page to try again."}</div>
          </div>
        )}

        {/* Today's pick status */}
        {hasPickedToday && (
          <div className="rounded-2xl bg-zinc-900 border-2 border-orange-600/40 p-4 mb-4">
            <div className="text-[10px] font-bold text-orange-400 tracking-widest uppercase mb-1 flex items-center gap-1"><Icon name="check" className="w-3 h-3" /> Today's Pick</div>
            <div className="text-base font-bold text-white">{todaysPick.pick_label}</div>
            <div className="text-[10px] text-zinc-400 mt-0.5">
              {todaysPick.status === "pending" ? `Locks at ${fmtTime(todaysPick.locks_at)} · you can still change it below` : `Result: ${todaysPick.status.toUpperCase()}`}
            </div>
          </div>
        )}

        {pendingCount > 0 && (
          <div className="flex justify-end mb-3">
            <button onClick={handleCheck} disabled={checking}
              className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-zinc-800 text-zinc-300 hover:bg-zinc-700 disabled:opacity-50 transition-colors inline-flex items-center gap-1">
              <Icon name="refresh" className={`w-3 h-3 ${checking ? "animate-spin" : ""}`} /> {checking ? "Checking…" : "Check results"}
            </button>
          </div>
        )}

        {/* Today's prop pool */}
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-base font-bold text-white">Today's Picks</h2>
          <Link href="/leaderboard" className="text-[10px] font-bold text-orange-400 hover:text-orange-300 inline-flex items-center gap-1"><Icon name="trophy" className="w-3 h-3" /> Streak leaders ›</Link>
        </div>

        {loading && <div className="text-center py-12 text-zinc-400 text-sm">Loading today's slate…</div>}

        {!loading && props.length === 0 && (
          <div className="text-center py-16">
            <Icon name="flame" className="w-12 h-12 text-orange-500/70 mx-auto mb-3" />
            <div className="text-base font-bold text-white">No games on the board today</div>
            <div className="text-sm text-zinc-400 mt-1 max-w-xs mx-auto">Beat the Streak runs on each day's slate across NFL, MLB, NBA & NHL. Check back on a game day for matchups to pick.</div>
          </div>
        )}

        {(() => {
          const hitters = props.filter(p => p.propClass === "hitter");
          const teams = props.filter(p => p.propClass === "team");

          const renderProp = (prop) => {
            const selected = todaysPick && todaysPick.game_id === prop.game_id && todaysPick.pick_value === prop.pick_value;
            const isSaving = saving === prop.key;
                const gameHref = prop.sport === "nfl" ? `/game/${prop.game_id}` : `/game/${prop.game_id}?sport=${prop.sport}`;
            return (
              <div key={prop.key}
                className={`rounded-2xl border-2 p-3.5 mb-2.5 transition-all ${selected ? "bg-orange-500/15 border-orange-500/60" : "bg-zinc-900 border-zinc-800"}`}>
                {/* Tap the top row to open the game */}
                <Link href={gameHref} className="flex items-center gap-3 hover:opacity-80 transition-opacity">
                  {prop.propClass === "hitter" ? (
                    <img src={prop.headshot} alt={prop.playerName} referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-full bg-zinc-800 object-cover shrink-0"
                      onError={(e) => { e.target.style.display = "none"; }} />
                  ) : prop.teamLogo ? (
                    <img src={prop.teamLogo} alt={prop.teamAbbr} className="w-10 h-10 object-contain shrink-0" />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-zinc-800 flex items-center justify-center text-xs font-bold text-white shrink-0">{prop.teamAbbr}</div>
                  )}
                  <div className="flex-1 min-w-0">
                    {prop.propClass === "hitter" ? (
                      <>
                        <div className="text-sm font-bold text-white truncate">{prop.playerName} <span className="text-zinc-400 font-normal">to get a hit</span></div>
                        <div className="text-[10px] text-zinc-400">⚾ {prop.teamAbbr} {prop.playerPos && `· ${prop.playerPos}`} · {prop.playerAvg} AVG · vs {prop.oppAbbr}</div>
                      </>
                    ) : (
                      <>
                        <div className="text-sm font-bold text-white truncate">{prop.teamName} <span className="text-zinc-400 font-normal">to win</span></div>
                        <div className="text-[10px] text-zinc-400">{SPORT_EMOJI[prop.sport] || ""} vs {prop.oppAbbr} · {fmtTime(prop.date)}</div>
                      </>
                    )}
                  </div>
                  <span className="text-zinc-500 text-xs shrink-0">→</span>
                </Link>
                {/* Pick / selected button */}
                <button onClick={() => pickProp(prop)} disabled={isSaving}
                  className={`w-full mt-3 py-2 rounded-xl text-xs font-bold transition-all inline-flex items-center justify-center gap-1.5 ${selected ? "bg-orange-700 text-white" : "bg-zinc-950 text-zinc-300 border border-zinc-700 hover:border-orange-600"}`}>
                  {selected && !isSaving && <Icon name="check" className="w-3.5 h-3.5" strokeWidth={3} />}
                  {isSaving ? "Saving…" : selected ? "Your pick today — tap to keep" : "Make this my pick"}
                </button>
              </div>
            );
          };

          return (
            <>
              {hitters.length > 0 && (
                <div className="mb-4">
                  <div className="text-[10px] font-bold text-orange-400 tracking-widest uppercase mb-2">⚾ Hitters to get a hit</div>
                  {hitters.map(renderProp)}
                </div>
              )}
              {STREAK_SPORTS.filter((sp) => teams.some((t) => t.sport === sp)).map((sp) => (
                <div key={sp} className="mb-4">
                  <div className="text-[10px] font-bold text-orange-400 tracking-widest uppercase mb-2">{SPORT_EMOJI[sp]} {sp.toUpperCase()} — teams to win</div>
                  {teams.filter((t) => t.sport === sp).map(renderProp)}
                </div>
              ))}
            </>
          );
        })()}

        {/* Recent streak history */}
        {settled.length > 0 && (
          <div className="mt-6">
            <h2 className="text-base font-bold text-white mb-2">Your Streak History</h2>
            <div className="flex flex-wrap gap-1.5">
              {settled.slice().reverse().map(p => (
                <div key={p.id} title={p.pick_label}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center ${p.status === "won" ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400"}`}>
                  <Icon name={p.status === "won" ? "check" : "x"} className="w-4 h-4" strokeWidth={3} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {toast && (
        <div className="fixed bottom-24 left-0 right-0 z-[150] flex justify-center pointer-events-none">
          <div className="px-5 py-2.5 rounded-full text-sm font-bold bg-zinc-800/95 text-white backdrop-blur-md shadow-xl">{toast}</div>
        </div>
      )}

      <Nav />
    </div>
  );
}
