"use client";
import { useState, useEffect, use } from "react";
import { nflWeekLabel } from "@/lib/nfl";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import Nav from "@/components/Nav";
import Logo from "@/components/Logo";
import { repScore, repTier, nextTier, tierProgress } from "@/lib/reputation";
import { onColor, readable, ratingColor } from "@/lib/colors";
import { sbFetch, sbJson } from "@/lib/sbrest";
import { bareMatchup } from "@/lib/scoreLine";

// The route hands over the handle as it is in the address bar, still
// percent-encoded. Decode it once so the lookup can encode it exactly once.
const plainHandle = (h) => { try { return decodeURIComponent(h); } catch (e) { return h; } };

// A read with no sign-in attached, the way a signed-out visitor sends it.
// (sbFetch always attaches the saved sign-in when there is one.)
const anonFetch = (path, options = {}) =>
  fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });

// Rows written before the sport column existed are NFL.
const rowSport = (r) => r.sport || "nfl";

// Every row links to its own sport's page. A bare /game/<id> opens as NFL, so
// the other team sports carry ?sport=; tennis has its own page, which finds the
// match by date. Null for a sport that has no page here.
const SPORT_NAME = { nfl: "NFL", mlb: "MLB", nba: "NBA", nhl: "NHL" };
function gameHref(r) {
  const sport = rowSport(r);
  const id = encodeURIComponent(r.game_id);
  if (sport === "tennis") return `/tennis/${id}${r.game_date ? `?d=${encodeURIComponent(r.game_date)}` : ""}`;
  if (!SPORT_NAME[sport]) return null;
  return sport === "nfl" ? `/game/${id}` : `/game/${id}?sport=${sport}`;
}

// A row that opens its game (or just sits there when there is no page to open).
function GameLink({ row, children }) {
  const href = gameHref(row);
  return href ? <Link href={href} className="block">{children}</Link> : <div>{children}</div>;
}

// "Jun 3, 2025" from a stored YYYY-MM-DD, read as a plain calendar day.
function dayLabel(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  if (!m) return "";
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
    .toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

// When the game was. Only the NFL has weeks ("Wk 7 · 2025"); every other sport
// goes by date, or by season when an older row has no date. Empty when the row
// has nothing to go on.
function whenLabel(r) {
  if (rowSport(r) !== "nfl") return dayLabel(r.game_date) || (r.season ? String(r.season) : "");
  if (!r.week) return r.season ? String(r.season) : dayLabel(r.game_date);
  return [nflWeekLabel(r.week), r.season].filter(Boolean).join(" · ");
}

// "PIT 24 — CLE 17". Older rows can be missing team names or scores, so use
// what is there.
function matchupLabel(r, sep = " — ") {
  if (!r.away_team && !r.home_team) {
    const league = SPORT_NAME[rowSport(r)];
    return r.sport === "tennis" ? "Tennis match" : league ? `${league} game` : "Game";
  }
  // No score yet, or the 0 and 0 an older row was saved with before the game: the
  // plain matchup ("WSH @ JAX"), as on every other screen, not a 0 to 0 result.
  const bare = bareMatchup(r.away_team, r.away_score, r.home_team, r.home_score, r.sport);
  if (bare) return bare;
  const side = (team, score) => `${team || "?"}${score != null && score !== "" ? ` ${score}` : ""}`;
  return `${side(r.away_team, r.away_score)}${sep}${side(r.home_team, r.home_score)}`;
}

function Bdg({ r }) {
  const bg = ratingColor(r);
  return (
    <div className="w-12 h-12 flex items-center justify-center font-bold rounded-xl text-base shrink-0" style={{ backgroundColor: bg, color: onColor(bg) }}>
      {r.toFixed(1)}
    </div>
  );
}

export default function PublicProfile({ params }) {
  const { handle } = use(params);
  const { user, profile: myProfile } = useAuth();
  const [profile, setProfile] = useState(null);
  const [ratings, setRatings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false); // the profile lookup itself failed
  const [attempt, setAttempt] = useState(0); // bumped by Retry to load again
  const [isFollowing, setIsFollowing] = useState(false);
  const [followerCount, setFollowerCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [commentsPosted, setCommentsPosted] = useState(0);
  const [likesReceived, setLikesReceived] = useState(0);
  const [tasteMatch, setTasteMatch] = useState(null); // { pct, common } vs the viewer
  const [sharedGames, setSharedGames] = useState([]); // head-to-head: games both rated
  const [publicLists, setPublicLists] = useState([]); // lists they made public, with a game count

  useEffect(() => {
    let cancelled = false;
    async function loadProfile() {
      setLoading(true);
      setNotFound(false);
      setLoadError(false);
      let found = false; // this run has the profile row
      try {
        // Look up profile by handle
        const profilePath = `profiles?handle=eq.${encodeURIComponent(plainHandle(handle).toLowerCase())}&select=*`;
        // Profiles are public. A saved sign-in that has expired and cannot be
        // renewed gets 401 for every request, so when that happens read the
        // rest of this page the way a signed-out visitor does.
        let read = sbFetch;
        let pRes = await read(profilePath);
        if (pRes.status === 401) { read = anonFetch; pRes = await read(profilePath); }
        if (cancelled) return;
        // Check ok before reading rows: sbJson turns an error body into a
        // one-item list, which would pass for a profile.
        if (!pRes.ok) throw new Error(`profile ${pRes.status}`);
        const profileData = (await sbJson(pRes))[0];
        if (cancelled) return;

        if (!profileData) {
          setNotFound(true);
          setLoading(false);
          return;
        }
        found = true;
        setProfile(profileData);

        // Load public ratings for this user. A failed request shows none.
        const rRes = await read(`ratings?user_id=eq.${profileData.user_id}&public=eq.true&rating=not.is.null&order=created_at.desc&select=*`);
        const ratingsData = rRes.ok ? await sbJson(rRes) : [];
        setRatings(ratingsData);

        // Lists they made public, on their own: a slow or failed answer must not
        // hold up or cut short the rest of the page. Private and link-only ones are
        // never asked for here, their owner's own view included.
        (async () => {
          try {
            const plRes = await read(`rpc/public_lists?p_user=${profileData.user_id}`);
            const pl = plRes.ok ? await sbJson(plRes) : [];
            if (!cancelled) setPublicLists(pl.filter((l) => l.id).map((l) => ({ ...l, count: l.game_count })));
          } catch (e) { console.error("Profile lists:", e); }
        })();

        // Load follow counts
        const fcRes = await read(`follows?following_id=eq.${profileData.user_id}&select=id`, { headers: { "Prefer": "count=exact" } });
        const fCount = parseInt(fcRes.headers.get("content-range")?.split("/")[1] || "0");
        setFollowerCount(fCount || 0);
        const gcRes = await read(`follows?follower_id=eq.${profileData.user_id}&select=id`, { headers: { "Prefer": "count=exact" } });
        const gCount = parseInt(gcRes.headers.get("content-range")?.split("/")[1] || "0");
        setFollowingCount(gCount || 0);

        // Reputation inputs: comments posted + reactions received
        try {
          const cmRes = await read(`comments?user_id=eq.${profileData.user_id}&select=id`);
          const myComments = await cmRes.json();
          const cIds = Array.isArray(myComments) ? myComments.map((c) => c.id) : [];
          setCommentsPosted(cIds.length);
          if (cIds.length > 0) {
            const rxRes = await read(`comment_reactions?comment_id=in.(${cIds.join(",")})&select=user_id`);
            const rx = await rxRes.json();
            setLikesReceived((Array.isArray(rx) ? rx : []).filter((r) => r.user_id !== profileData.user_id).length);
          }
        } catch (e) {}

        // Am I following them? + taste match
        if (user && user.id !== profileData.user_id) {
          const fcheckRes = await read(`follows?follower_id=eq.${user.id}&following_id=eq.${profileData.user_id}&select=id`);
          const fcheckArr = await fcheckRes.json();
          setIsFollowing(fcheckArr && fcheckArr.length > 0);

          // Taste match + head-to-head: compare ratings on games both have rated
          try {
            const myRes = await read(`ratings?user_id=eq.${user.id}&rating=not.is.null&select=game_id,rating`);
            const mine = await myRes.json();
            // Matched on the game id alone. A person has one row per game, and
            // the sport on an older row can be wrong (non-NFL games opened
            // without ?sport= used to be saved as NFL), so two people's rows
            // for the same game do not always agree on it.
            const myMap = {};
            (Array.isArray(mine) ? mine : []).forEach((r) => { myMap[r.game_id] = parseFloat(r.rating); });
            const shared = [];
            (Array.isArray(ratingsData) ? ratingsData : []).forEach((r) => {
              const myRating = myMap[r.game_id];
              if (myRating != null) {
                const theirs = parseFloat(r.rating);
                shared.push({
                  game_id: r.game_id, sport: r.sport, game_date: r.game_date,
                  away_team: r.away_team, home_team: r.home_team,
                  away_score: r.away_score, home_score: r.home_score,
                  mine: myRating, theirs, diff: Math.abs(theirs - myRating),
                });
              }
            });
            if (shared.length >= 3) {
              const avg = shared.reduce((s, x) => s + x.diff, 0) / shared.length;
              setTasteMatch({ pct: Math.round(100 - (avg / 9) * 100), common: shared.length });
              // Show biggest disagreements first — those are the fun ones
              setSharedGames(shared.sort((a, b) => b.diff - a.diff));
            }
          } catch (e) {}
        }
      } catch (e) {
        console.error(e);
        // Only a failed lookup is an error screen. A later request failing
        // still leaves a profile to show.
        if (!cancelled && !found) setLoadError(true);
      }
      if (!cancelled) setLoading(false);
    }
    loadProfile();
    return () => { cancelled = true; };
  }, [handle, user, attempt]);

  const isOwn = profile && user?.id === profile.user_id;

  const toggleFollow = async () => {
    if (!user) { window.location.href = "/login"; return; }
    if (!profile || isOwn) return;
    try {
      if (isFollowing) {
        await sbFetch(`follows?follower_id=eq.${user.id}&following_id=eq.${profile.user_id}`, { method: "DELETE" });
        setIsFollowing(false);
        setFollowerCount(followerCount - 1);
      } else {
        await sbFetch(`follows`, { method: "POST", body: JSON.stringify({ follower_id: user.id, following_id: profile.user_id }) });
        setIsFollowing(true);
        setFollowerCount(followerCount + 1);
      }
    } catch (e) { console.error("Follow:", e); }
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center text-zinc-400">Loading profile...</div>
  );

  if (notFound) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-4">
      <div className="text-5xl">🤷</div>
      <div className="text-base font-bold text-white">User @{plainHandle(handle)} not found</div>
      <Link href="/?tab=games" className="text-sm text-red-400 hover:text-red-300">← Back to The Nosebleeds</Link>
    </div>
  );

  // Never reach the page below without a profile for this handle.
  if (loadError || !profile) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-4">
      <div className="text-base font-bold text-white">Couldn&apos;t load this profile</div>
      <div className="text-sm text-zinc-400">Check your connection and try again.</div>
      <button onClick={() => setAttempt((n) => n + 1)} className="h-10 px-6 rounded-full bg-red-600 text-white text-sm font-bold">Retry</button>
      <Link href="/?tab=games" className="text-sm text-red-400 hover:text-red-300">← Back to The Nosebleeds</Link>
    </div>
  );

  const games = ratings.length;
  const reviews = ratings.filter(r => r.review).length;
  const avgRating = games > 0 ? (ratings.reduce((s, r) => s + parseFloat(r.rating), 0) / games).toFixed(1) : "—";
  const topRated = [...ratings].sort((a, b) => b.rating - a.rating).slice(0, 3);
  const repPts = repScore({ ratings: games, reviews, comments: commentsPosted, likes: likesReceived, followers: followerCount });
  const tier = repTier(repPts);
  const nt = nextTier(repPts);

  return (
    <div className="min-h-screen pb-24">
      {/* Header */}
      <div className="sticky top-0 z-50 backdrop-blur-xl bg-[#09090b]/90 border-b border-zinc-800">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between">
          <Link href="/?tab=games" className="text-zinc-400 hover:text-white text-sm font-medium">← Back</Link>
          <h1 className="flex items-center gap-1.5 text-base font-bold text-white"><Logo className="w-5 h-5" /><span>The Nosebleeds</span></h1>
          <div className="w-12"></div>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 pt-4">
        {/* Profile header */}
        <div className="rounded-2xl p-5 bg-zinc-900 border border-zinc-800 mb-4 text-center">
          {profile.avatar_url ? (
            <img src={profile.avatar_url} alt="" referrerPolicy="no-referrer" className="w-20 h-20 mx-auto rounded-full mb-3" />
          ) : (
            <div className="w-20 h-20 mx-auto rounded-full bg-gradient-to-br from-red-600 to-red-900 flex items-center justify-center text-white text-2xl font-extrabold mb-3">
              {(profile.display_name || profile.handle || "?")[0].toUpperCase()}
            </div>
          )}
          <div className="text-xl font-extrabold" style={{ color: "#fafafa" }}>{profile.display_name || profile.handle}</div>
          <div className="text-sm text-red-400 mt-0.5">@{profile.handle}</div>
          <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-extrabold px-3 py-1 rounded-full" style={{ background: tier.color + "22", color: readable(tier.color) }}>
            {tier.emoji} {tier.name} · {repPts.toLocaleString()} Cred
          </div>
          {profile.bio && <div className="text-sm text-zinc-400 mt-2 max-w-xs mx-auto">{profile.bio}</div>}

          {/* Follow stats */}
          <div className="flex gap-4 justify-center mt-3 text-xs text-zinc-400">
            <span><span className="text-white font-bold">{followerCount}</span> followers</span>
            <span><span className="text-white font-bold">{followingCount}</span> following</span>
          </div>

          {/* Taste match vs the viewer */}
          {tasteMatch && (
            <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-950 border border-zinc-800">
              <span className="text-base font-extrabold" style={{ color: readable(tasteMatch.pct >= 50 ? "#22c55e" : "#f97316") }}>{tasteMatch.pct}%</span>
              <span className="text-[11px] text-zinc-400">taste match · {tasteMatch.common} shared {tasteMatch.common === 1 ? "game" : "games"}</span>
            </div>
          )}

          {/* Action buttons */}
          <div className="mt-3 flex gap-2 justify-center">
            {isOwn ? (
              <Link href="/?tab=profile" className="inline-flex items-center h-9 px-4 text-xs text-zinc-300 hover:text-white rounded-full bg-zinc-800">Edit profile →</Link>
            ) : (
              <button onClick={toggleFollow} className={`text-sm font-bold px-5 h-9 rounded-full ${isFollowing ? "bg-zinc-800 text-zinc-300" : "bg-red-600 text-white"}`}>
                {isFollowing ? "Following ✓" : "+ Follow"}
              </button>
            )}
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          <div className="p-3 rounded-xl bg-zinc-900 text-center">
            <div className="text-2xl font-extrabold text-white">{games}</div>
            <div className="text-[11px] text-zinc-400 font-bold">GAMES</div>
          </div>
          <div className="p-3 rounded-xl bg-zinc-900 text-center">
            <div className="text-2xl font-extrabold text-white">{reviews}</div>
            <div className="text-[11px] text-zinc-400 font-bold">REVIEWS</div>
          </div>
          <div className="p-3 rounded-xl bg-zinc-900 text-center">
            <div className="text-2xl font-extrabold text-white">{avgRating}</div>
            <div className="text-[11px] text-zinc-400 font-bold">AVG</div>
          </div>
        </div>

        {/* Head-to-head — your ratings vs theirs on shared games */}
        {sharedGames.length > 0 && (
          <div className="rounded-2xl p-4 bg-zinc-900 border border-zinc-800 mb-4">
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-base font-bold text-white">⚔️ You vs {profile.display_name || `@${profile.handle}`}</h3>
              <span className="text-xs font-extrabold" style={{ color: readable(tasteMatch?.pct >= 50 ? "#22c55e" : "#f97316") }}>{tasteMatch?.pct}% match</span>
            </div>
            <p className="text-[11px] text-zinc-400 mb-3">{sharedGames.length} games you both rated · biggest disagreements first</p>
            {sharedGames.slice(0, 6).map((s) => (
              <GameLink key={s.game_id} row={s}>
                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-zinc-950 mb-2 hover:bg-zinc-800 transition-colors">
                  <span className="w-9 h-9 flex items-center justify-center rounded-lg font-extrabold text-sm shrink-0" style={{ backgroundColor: ratingColor(s.mine), color: onColor(ratingColor(s.mine)) }}>{s.mine}</span>
                  <span className="text-[10px] font-bold text-zinc-400">YOU</span>
                  <div className="flex-1 min-w-0 text-center">
                    <div className="text-xs font-bold text-white truncate">{matchupLabel(s, "—")}</div>
                    {s.diff >= 4 && <div className="text-[10px] font-bold text-orange-400">😬 {s.diff.toFixed(1)} apart</div>}
                  </div>
                  <span className="text-[10px] font-bold text-zinc-400">THEM</span>
                  <span className="w-9 h-9 flex items-center justify-center rounded-lg font-extrabold text-sm shrink-0" style={{ backgroundColor: ratingColor(s.theirs), color: onColor(ratingColor(s.theirs)) }}>{s.theirs}</span>
                </div>
              </GameLink>
            ))}
          </div>
        )}

        {/* Public lists */}
        {publicLists.length > 0 && (
          <div className="rounded-2xl p-4 bg-zinc-900 border border-zinc-800 mb-4">
            <h3 className="text-base font-bold text-white mb-3">Lists</h3>
            {publicLists.map((l) => (
              <Link key={l.id} href={`/list/${l.id}`} className="flex items-center gap-3 p-2.5 rounded-lg bg-zinc-950 mb-2 hover:bg-zinc-800 transition-colors">
                <span className="text-lg shrink-0">{l.icon || "📋"}</span>
                <span className="flex-1 min-w-0 text-sm font-bold text-white truncate">{l.name}</span>
                <span className="shrink-0 text-[11px] text-zinc-400">{l.count} {l.count === 1 ? "game" : "games"}</span>
              </Link>
            ))}
          </div>
        )}

        {/* Top Rated */}
        {topRated.length > 0 && (
          <div className="rounded-2xl p-4 bg-zinc-900 border border-zinc-800 mb-4">
            <h3 className="text-base font-bold text-white mb-3">⭐ Top Rated</h3>
            {topRated.map(r => (
              <GameLink key={r.id} row={r}>
                <div className="flex items-center gap-3 p-2.5 rounded-lg bg-zinc-950 mb-2 hover:bg-zinc-800 transition-colors">
                  <Bdg r={parseFloat(r.rating)} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-white">{matchupLabel(r)}</div>
                    {whenLabel(r) && <div className="text-[11px] text-zinc-400">{whenLabel(r)}</div>}
                  </div>
                </div>
              </GameLink>
            ))}
          </div>
        )}

        {/* All ratings */}
        <div className="rounded-2xl p-4 bg-zinc-900 border border-zinc-800">
          <h3 className="text-base font-bold text-white mb-3">📓 All Ratings ({games})</h3>
          {ratings.length === 0 && (
            <div className="text-center py-8">
              <div className="text-4xl mb-2">📓</div>
              <div className="text-sm text-zinc-400">No public ratings yet</div>
            </div>
          )}
          {ratings.map(r => (
            <GameLink key={r.id} row={r}>
              <div className="flex items-center gap-3 p-2.5 rounded-lg bg-zinc-950 mb-2 hover:bg-zinc-800 transition-colors">
                <Bdg r={parseFloat(r.rating)} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-white">{matchupLabel(r)}</div>
                  {whenLabel(r) && <div className="text-[11px] text-zinc-400">{whenLabel(r)}</div>}
                  {r.review && <div className="text-xs text-zinc-400 italic mt-1 break-words">&quot;{r.review}&quot;</div>}
                  {(r.mvp || r.watch_how) && (
                    <div className="flex gap-2 mt-1 flex-wrap">
                      {r.mvp && <span className="text-[11px] text-green-400">🌟 {r.mvp}</span>}
                      {r.watch_how && <span className="text-[11px] text-zinc-400">{r.watch_how}</span>}
                    </div>
                  )}
                </div>
              </div>
            </GameLink>
          ))}
        </div>
      </div>

      <Nav />
    </div>
  );
}
