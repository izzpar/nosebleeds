"use client";
import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { avgColor, onColor, readable } from "@/lib/colors";

// "in 2h 15m" countdown, only in the last 12 hours before kickoff (further
// out, the kickoff time itself is more useful). Returns "" otherwise.
function fmtCountdown(iso) {
  if (!iso) return "";
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0 || diff > 12 * 3600000) return "";
  const mins = Math.floor(diff / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `in ${h}h ${m}m` : `in ${m}m`;
}

// Kickoff in the viewer's own time zone.
function kickoff(iso) {
  const dt = new Date(iso || "");
  if (isNaN(dt.getTime())) return null;
  return {
    time: dt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
    day: dt.toLocaleDateString("en-US", { weekday: "short" }),
    date: dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
  };
}

function autoMoods(g) {
  const m = [];
  if (g.sport === "mlb") {
    // MLB-ish moods
    if (g.total >= 15) m.push("💣 Slugfest");
    if (g.diff <= 1 && g.isFinal) m.push("🎯 Nail-biter");
    if (g.diff >= 8) m.push("💨 Blowout");
    if (g.ot) m.push("🔟 Extras");
    if (g.total <= 4 && g.isFinal) m.push("⚡ Pitcher's Duel");
  } else if (g.sport === "nba") {
    if (g.total >= 240) m.push("🔥 Shootout");
    if (g.diff <= 3 && g.isFinal) m.push("🎯 Clutch");
    if (g.diff >= 20) m.push("💨 Blowout");
    if (g.ot) m.push("⏱️ OT");
    if (g.total <= 190 && g.isFinal) m.push("🛡️ Defensive");
  } else if (g.sport === "nhl") {
    if (g.total >= 9) m.push("🚨 Goal Fest");
    if (g.diff <= 1 && g.isFinal) m.push("🎯 Nail-biter");
    if (g.diff >= 5) m.push("💨 Blowout");
    if (g.ot) m.push("⏱️ OT");
    if (g.total <= 3 && g.isFinal) m.push("🥅 Goalie Duel");
  } else {
    // NFL moods (default)
    if (g.total >= 55) m.push("🔥 Shootout");
    if (g.diff <= 3 && g.isFinal) m.push("🎯 Clutch");
    if (g.diff >= 21) m.push("💨 Blowout");
    if (g.ot) m.push("⏱️ OT");
    if (g.total <= 30 && g.isFinal) m.push("🛡️ Defensive");
  }
  return m;
}

function isLive(g) {
  return g.status === "STATUS_IN_PROGRESS" || g.status === "STATUS_HALFTIME"
    || g.status === "STATUS_END_PERIOD" || g.status === "STATUS_END_OF_INNING"
    || g.status === "STATUS_DELAYED" || g.status === "STATUS_RAIN_DELAY";
}

// 1-10 color scale (matches the rest of the app)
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

// Two ways this scale meets text (see lib/colors):
//   a number ON a rating square  -> onColor(rc(x)): near-black on the light
//                                   yellows and greens, white on the deep ends
//   a number IN a rating color   -> readable(rc(x)): the darkest shades (1, 2
//                                   and 10) are lightened until they can be read
//                                   on the dark card

// "3 ratings" / "1 rating" / "1.2k ratings"
function ratingsLabel(n) {
  const shown = n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(n);
  return `${shown} ${n === 1 ? "rating" : "ratings"}`;
}

// `grouped`: the list shows a day + kickoff heading above this card, so the
// card itself doesn't repeat them.
// `friends`: ratings from people you follow, [{ name, rating }], best first.
// `community`: { avg, count } from everyone who rated this game. Shown next to
// the score once the game has started and at least one person has rated it.
// `guest`: the viewer is signed out. Quick-rate still works (the parent's
// onQuickRate keeps the rating and sends them to sign up), only the wording changes.
export default function GameCard({ game: g, logged, myRating, onQuickRate, grouped = false, friends, community, guest = false }) {
  const moods = autoMoods(g);
  const live = isLive(g);
  const dateBased = g.sport && g.sport !== "nfl"; // mlb/nba/nhl are shown by date, not week
  // Carry ?sport= so the game page hits the right ESPN endpoint
  const href = dateBased ? `/game/${g.id}?sport=${g.sport}` : `/game/${g.id}`;
  // Low-scoring sports (MLB/NHL) are "close" within 1; high-scoring within 3
  const closeWithin = (g.sport === "mlb" || g.sport === "nhl") ? 1 : 3;
  // Quick-rate only makes sense once a game has started (not for upcoming)
  const canQuickRate = onQuickRate && !g.isPre;
  // Everyone's average. Never on upcoming games, never without a real number.
  const crowdCount = Math.floor(Number(community?.count)) || 0;
  const crowdAvg = Number(community?.avg);
  const showCrowd = !g.isPre && crowdCount > 0 && Number.isFinite(crowdAvg) && crowdAvg > 0;
  const crowdShown = showCrowd ? Math.min(crowdAvg, 10).toFixed(1) : "";
  // Averages share one scale across the app. Colored by the number as printed,
  // so the square can never disagree with the figure inside it at a step.
  const crowdBg = showCrowd ? avgColor(Number(crowdShown)) : "";
  const myBg = myRating != null ? rc(myRating) : "";

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(myRating || 7);
  const [saving, setSaving] = useState(false);

  // Live countdown for upcoming games; re-ticks each minute.
  const [countdown, setCountdown] = useState(() => (g.isPre ? fmtCountdown(g.startISO) : ""));
  useEffect(() => {
    if (!g.isPre || !g.startISO) { setCountdown(""); return; }
    setCountdown(fmtCountdown(g.startISO));
    const t = setInterval(() => setCountdown(fmtCountdown(g.startISO)), 60000);
    return () => clearInterval(t);
  }, [g.isPre, g.startISO]);

  // A guest's Continue leads to the login page, which takes a moment to
  // arrive. Until then the panel stays open with the button busy, so the tap
  // visibly did something. The timer only frees the button if we never leave.
  const unstick = useRef(null);
  useEffect(() => () => clearTimeout(unstick.current), []);

  const save = async () => {
    setSaving(true);
    if (guest) {
      clearTimeout(unstick.current);
      unstick.current = setTimeout(() => setSaving(false), 8000);
      // The parent answers false when the visitor is staying on this page after all.
      if (onQuickRate(g, draft) === false) { clearTimeout(unstick.current); setSaving(false); }
      return;
    }
    // The parent answers false when the rating was not stored (it says so
    // itself). The panel then stays open with the chosen number, ready to try
    // again. Any other answer, including none at all, closes it.
    let ok;
    try { ok = await onQuickRate(g, draft); } finally { setSaving(false); }
    if (ok !== false) setOpen(false);
  };

  return (
    // Per Next docs (nesting.md): Link is a full-bleed overlay sibling, not a
    // wrapper, so the quick-rate control can be interactive without invalid <a>.
    // The link's own focus ring is clipped by overflow-hidden, so the card shows it.
    <div className="relative rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 mb-3 hover:-translate-y-0.5 transition-transform has-[>a:focus-visible]:outline-2 has-[>a:focus-visible]:outline-offset-2 has-[>a:focus-visible]:outline-red-500">
      <Link href={href} aria-label={`Open ${g.away.name} vs ${g.home.name}`} className="absolute inset-0 z-0" />
      <div className="relative z-10 pointer-events-none">
        <div className="h-[3px]" style={{ background: `linear-gradient(90deg, ${g.away.color} 50%, ${g.home.color} 50%)` }} />
        <div className="p-3.5">
          <div className="flex justify-between items-center mb-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {g.ot && <span className="text-[10px] px-2 py-0.5 rounded-full bg-yellow-500/10 text-yellow-400 font-bold shrink-0">{g.sport === "mlb" ? "EXTRAS" : "OT"}</span>}
              <span className="text-[11px] font-bold text-zinc-400 tracking-wide uppercase truncate">
                {(() => {
                  // Date sports are listed one day at a time, and grouped NFL lists carry
                  // the day + time in the heading -- so only say what the list doesn't.
                  const k = kickoff(g.startISO);
                  const when = !k ? "" : g.isPre
                    ? (grouped ? "" : dateBased ? k.time : `${k.day} ${k.time}`)
                    : (grouped || dateBased ? "" : k.date);
                  return [g.isFinal ? "Final" : "", when, g.net].filter(Boolean).join(" · ");
                })()}
              </span>
            </div>
            <div className="flex gap-1 shrink-0">
              {live && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-600 text-white font-bold animate-pulse">
                  🔴 {g.statusDetail || "LIVE"}
                </span>
              )}
              {g.isPre && countdown && <span className="text-[10px] px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-400 font-bold">⏳ {countdown}</span>}
              {g.diff <= closeWithin && g.isFinal && <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-600/10 text-red-400 font-bold">CLOSE</span>}
              {logged && <span className="text-[10px] px-2 py-0.5 rounded-full bg-green-500/10 text-green-400 font-bold" aria-label="You rated this">✓</span>}
            </div>
          </div>
          <div className={`flex items-center ${showCrowd ? "gap-2.5" : "gap-3"}`}>
            <div className="flex-1 min-w-0">
              {[g.away, g.home].map((team, i) => {
                const isWinner = g.isFinal && team.score > (i === 0 ? g.home : g.away).score;
                return (
                  <div key={i} className="flex items-center gap-2.5 mb-1.5 last:mb-0">
                    {team.logo ? (
                      <img src={team.logo} alt={team.abbr} className="w-7 h-7 object-contain" />
                    ) : (
                      <div className="w-7 h-7 rounded-lg flex items-center justify-center text-white text-[10px] font-bold" style={{ backgroundColor: team.color }}>{team.abbr}</div>
                    )}
                    <span className={`flex-1 text-sm truncate ${isWinner ? "font-bold text-white" : g.isPre ? "text-white" : live ? "text-white" : "text-zinc-400"}`}>
                      {/* The community square takes 50px: on narrow phones the short name ("Bengals") fits where the full one would be cut. */}
                      {showCrowd ? (
                        <>
                          <span className="min-[400px]:hidden">{team.short || team.name}</span>
                          <span className="hidden min-[400px]:inline">{team.name}</span>
                        </>
                      ) : team.name}
                    </span>
                    <span className={`text-xl font-extrabold tabular-nums ${isWinner || live ? "text-white" : "text-zinc-500"}`}>{g.isPre ? "" : team.score}</span>
                  </div>
                );
              })}
            </div>
            {/* Everyone's average, beside the score. The count hangs below the
                square in a zero-height line, so the square lines up with the
                quick-rate button and the card is no taller than without it.
                The column is as wide as the square: a long count spills into
                the gaps either side instead of taking room from the names. */}
            {showCrowd && (
              <div className="shrink-0 w-10 flex flex-col items-center">
                <span className="sr-only">Fans rated this {crowdShown} out of 10, {ratingsLabel(crowdCount)}.</span>
                <span aria-hidden="true" className="w-10 h-10 rounded-xl flex items-center justify-center text-base font-extrabold tabular-nums" style={{ backgroundColor: crowdBg, color: onColor(crowdBg) }}>
                  {crowdShown}
                </span>
                <span aria-hidden="true" className="h-0 overflow-visible whitespace-nowrap text-[10px] leading-none font-semibold text-zinc-400">
                  <span className="block pt-[3px]">{ratingsLabel(crowdCount)}</span>
                </span>
              </div>
            )}
            {/* Quick-rate control — interactive island above the link overlay */}
            {canQuickRate && (
              <button
                onClick={() => { setDraft(myRating || 7); setOpen((v) => !v); }}
                className="pointer-events-auto shrink-0 w-11 h-11 rounded-xl flex flex-col items-center justify-center font-extrabold transition-all border"
                style={myRating != null
                  ? { backgroundColor: myBg, color: onColor(myBg), borderColor: "transparent" }
                  : { backgroundColor: "rgba(63,63,70,0.4)", color: "#a1a1aa", borderColor: "#3f3f46" }}
                aria-label={myRating != null ? `Your rating: ${myRating}. Change it` : "Rate this game"}
                aria-expanded={open}
              >
                {myRating != null ? <span className="text-base leading-none">{myRating}</span> : <span className="text-lg leading-none">＋</span>}
                <span className="text-[10px] font-bold tracking-wide mt-0.5">{myRating != null ? "RATED" : "RATE"}</span>
              </button>
            )}
          </div>

          {/* Inline quick-rate stepper */}
          {open && canQuickRate && (
            <div className="pointer-events-auto mt-3 p-2.5 rounded-xl bg-zinc-950 border border-zinc-800">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Quick rate</span>
                <span className="text-lg font-extrabold" style={{ color: readable(rc(draft)) }}>{draft}</span>
              </div>
              {/* The slider is 24px tall to be easy to touch; the thin track is drawn behind it. */}
              <div className="relative h-6">
                <div aria-hidden="true" className="absolute inset-x-0 top-[9px] h-1.5 rounded-full"
                  style={{ background: `linear-gradient(to right, ${rc(draft)} ${((draft - 1) / 9) * 100}%, #27272a ${((draft - 1) / 9) * 100}%)` }} />
                <input
                  type="range" min="1" max="10" step="0.5" value={draft}
                  onChange={(e) => setDraft(parseFloat(e.target.value))}
                  aria-label="Your rating, 1 to 10"
                  className="relative block w-full h-6 bg-transparent appearance-none cursor-pointer"
                />
              </div>
              <div className="flex gap-2 mt-2.5">
                <button onClick={() => setOpen(false)} className="flex-1 h-9 rounded-lg bg-zinc-800 text-zinc-300 text-xs font-bold">Cancel</button>
                <button onClick={save} disabled={saving} className="flex-1 h-9 rounded-lg bg-red-600 text-white text-xs font-bold disabled:opacity-50">
                  {guest ? (saving ? "One moment…" : "Continue") : saving ? "Saving…" : myRating != null ? "Update" : "Save"}
                </button>
              </div>
              {guest && <p className="text-center text-[11px] text-zinc-400 mt-2">You need a free account to save your rating.</p>}
              <Link href={href} className="flex items-center justify-center h-9 mt-1 text-[11px] font-semibold text-zinc-400 hover:text-red-300">Add a review & details →</Link>
            </div>
          )}

          {friends?.length > 0 && (
            <div className="mt-2 text-xs text-zinc-400 truncate" aria-label="Ratings from people you follow">
              👥 {friends.slice(0, 3).map((f, i) => (
                <span key={i}>{i > 0 && " · "}{f.name} <span className="font-bold" style={{ color: readable(rc(f.rating)) }}>{f.rating}</span></span>
              ))}
              {friends.length > 3 && <span className="text-zinc-400"> +{friends.length - 3}</span>}
            </div>
          )}

          {moods.length > 0 && (
            <div className="flex gap-1.5 mt-2 flex-wrap">
              {moods.slice(0, 3).map((m) => (
                <span key={m} className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400 font-semibold">{m}</span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
