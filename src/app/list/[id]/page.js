"use client";
import { useState, useEffect, use } from "react";
import { nflWeekLabel } from "@/lib/nfl";
import Link from "next/link";
import Nav from "@/components/Nav";
import { bareMatchup } from "@/lib/scoreLine";
import ListPrivacy, { setListVisibility } from "@/components/ListPrivacy";
import { useAuth } from "@/components/AuthProvider";
import { sbFetch as renewingFetch } from "@/lib/sbrest";

export default function ListPage({ params }) {
  const { id } = use(params);
  const { user } = useAuth();
  const [list, setList] = useState(null);
  const [games, setGames] = useState([]);
  const [sportOf, setSportOf] = useState({}); // game_id -> "nfl" | "mlb" | "nba" | "nhl"
  const [scoreOf, setScoreOf] = useState({}); // game_id -> { away, home }, the final score from its ratings
  const [owner, setOwner] = useState(undefined); // undefined: not known yet, null: no profile
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false); // the list or its games could not be read
  const [attempt, setAttempt] = useState(0); // bumped by "Try again" to load again
  const [copied, setCopied] = useState(false);

  // `anon` leaves the session token off. Shared lists are readable signed out, so
  // a request turned away for an expired token can be asked again without one.
  const sbFetch = (path, anon = false) => {
    let token = null;
    if (!anon) {
      try {
        const tokenKey = Object.keys(localStorage).find((k) => k.includes("auth-token"));
        token = tokenKey ? JSON.parse(localStorage.getItem(tokenKey))?.access_token : null;
      } catch (e) {}
    }
    return fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${path}`, {
      headers: {
        apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  };
  const sbJson = async (res) => { try { const d = await res.json(); return Array.isArray(d) ? d : []; } catch (e) { return []; } };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setNotFound(false);
      setLoadError(false);
      let listData = null;
      let g = [];
      let read = sbFetch; // swapped for the no-token version if the stored session has expired
      try {
        // Check ok before reading rows: a failed answer reads as no rows, which
        // would pass for "no such list" or "no games in it".
        // shared_list answers with the list and its games when this person may see
        // it: their own, or one shared by link or made public. Otherwise null.
        const ask = `rpc/shared_list?p_list=${encodeURIComponent(id)}`;
        let lRes = await sbFetch(ask);
        // Expired sign-in: renew it and ask again, so owners still see their private
        // lists. Only when it cannot be renewed, ask the way a visitor does.
        if (lRes.status === 401) lRes = await renewingFetch(ask);
        if (lRes.status === 401) { read = (path) => sbFetch(path, true); lRes = await read(ask); }
        if (lRes.ok) {
          const found = await lRes.json();
          listData = found?.list || null;
          g = Array.isArray(found?.games) ? found.games : [];
        } else {
          // The one failed answer that does mean "no such list": the id in the
          // address is not an id at all (a cut-off link), which the database
          // turns away with code 22P02. Trying again would never help.
          const err = lRes.status === 400 ? await lRes.json().catch(() => null) : null;
          if (err?.code !== "22P02") throw new Error(`lists ${lRes.status}`);
        }
        if (cancelled) return;
        if (!listData) { setNotFound(true); setLoading(false); return; }
      } catch (e) {
        console.error("List load:", e);
        if (!cancelled) { setLoadError(true); setLoading(false); }
        return;
      }
      if (cancelled) return;
      // Show the list now. The sports and the owner's name fill in when they
      // arrive, so a slow lookup cannot hold the page on "Loading".
      setList(listData);
      setGames(g);
      setSportOf({});
      setScoreOf({});
      setOwner(undefined);
      setLoading(false);

      // list_games has no sport column, so take each game's sport from its
      // ratings (the list owner's own rating wins). A game with no rating on
      // record is treated as NFL, which is what every link assumed before.
      // Until this lookup answers, and if it fails, links go to /game/<id>,
      // which finds the right sport itself.
      (async () => {
        try {
          const sports = {};
          const scores = {};
          const ids = [...new Set(g.map((x) => x.game_id).filter(Boolean))];
          if (ids.length > 0) {
            // Only the four sports with a game page: an id shared with some other
            // sport's rating must not relabel or re-route an NFL game.
            const srRes = await read(`ratings?game_id=in.(${ids.join(",")})&sport=in.(nfl,mlb,nba,nhl)&select=game_id,sport,user_id,away_score,home_score`);
            const sr = srRes.ok ? await sbJson(srRes) : [];
            sr.forEach((r) => { if (!sports[r.game_id] || r.user_id === listData.user_id) sports[r.game_id] = r.sport; });
            // A game added to a list before its final has no score on the list
            // row. Its ratings get the final filled in, so borrow it from there
            // (same sport only; the highest total is the final).
            const total = (x) => (parseInt(x.away) || 0) + (parseInt(x.home) || 0);
            sr.forEach((r) => {
              if (r.sport !== sports[r.game_id]) return;
              const sc = { away: r.away_score, home: r.home_score };
              if (total(sc) > total(scores[r.game_id] || {})) scores[r.game_id] = sc;
            });
          }
          if (!cancelled) { setSportOf(sports); setScoreOf(scores); }
        } catch (e) { console.error("List sports:", e); }
      })();
      // Who made the list. A failed lookup leaves the name off.
      (async () => {
        try {
          const pRes = await read(`profiles?user_id=eq.${listData.user_id}&select=handle,display_name,avatar_url`);
          if (!pRes.ok) return;
          const p = await sbJson(pRes);
          if (!cancelled) setOwner(p[0] || null);
        } catch (e) { console.error("List owner:", e); }
      })();
    })();
    return () => { cancelled = true; };
  }, [id, attempt]);

  const isOwner = !!user && !!list && list.user_id === user.id;
  const share = async () => {
    // The link of a private list opens for nobody else: offer to open it up first
    if (isOwner && list.visibility === "private") {
      if (!window.confirm("This list is private. Let anyone with the link see it?")) return;
      const stored = await setListVisibility(list.id, "link");
      if (stored) setList({ ...list, visibility: stored });
      if (stored !== "link" && stored !== "public") { window.alert("Couldn't change it. Try again."); return; }
    }
    const url = typeof window !== "undefined" ? window.location.href : "";
    const text = `${list?.icon || "📋"} ${list?.name || "List"} on The Nosebleeds`;
    if (navigator.share) { try { await navigator.share({ title: text, url }); return; } catch (e) {} }
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch (e) {}
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center text-zinc-400">Loading list…</div>;
  if (notFound) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4">
      <div className="text-4xl">📋</div>
      <div className="text-zinc-400">List not found</div>
      <Link href="/?tab=games" className="text-red-400 text-sm font-semibold">← Back to The Nosebleeds</Link>
    </div>
  );

  // Never reach the page below without a list to show.
  if (loadError || !list) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-4">
      <div className="text-base font-bold text-white">Couldn&apos;t load this list.</div>
      <button onClick={() => setAttempt((n) => n + 1)} className="h-10 px-6 rounded-full bg-red-600 text-white text-sm font-bold">Try again</button>
      <Link href="/?tab=games" className="text-red-400 text-sm font-semibold">← Back to The Nosebleeds</Link>
    </div>
  );

  // Empty until the owner lookup has answered, so nobody is called
  // "Anonymous" just because their name has not arrived yet.
  const ownerName = owner === undefined ? "" : owner?.display_name || (owner?.handle ? `@${owner.handle}` : "Anonymous");

  return (
    <div className="min-h-screen pb-24">
      <div className="sticky top-0 z-50 backdrop-blur-xl bg-[#09090b]/90 border-b border-zinc-800">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <Link href="/?tab=games" className="text-zinc-400 hover:text-white text-sm font-medium">← Back</Link>
          <h1 className="text-sm font-bold text-white flex-1 text-center truncate">{list.icon} {list.name}</h1>
          <button onClick={share} className="text-zinc-400 hover:text-white text-sm font-medium w-12 text-right">{copied ? "✓" : "🔗"}</button>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 pt-4">
        {/* Hero */}
        <div className="rounded-2xl p-5 bg-gradient-to-br from-red-900/30 via-zinc-900 to-zinc-900 border border-zinc-800 mb-4">
          <div className="flex items-center gap-4">
            <div className="text-4xl shrink-0">{list.icon || "📋"}</div>
            <div className="min-w-0">
              <div className="text-xl font-extrabold text-white truncate">{list.name}</div>
              <Link href={owner?.handle ? `/u/${owner.handle}` : "#"} className="text-xs text-zinc-400 hover:text-red-400 mt-0.5 inline-flex items-center gap-1.5">
                {owner?.avatar_url && <img src={owner.avatar_url} referrerPolicy="no-referrer" className="w-4 h-4 rounded-full" />}
                {ownerName ? `by ${ownerName} · ` : ""}{games.length} {games.length === 1 ? "game" : "games"}
              </Link>
            </div>
          </div>
          {isOwner && <div className="mt-4"><ListPrivacy list={list} games={games.length} onChange={setList} /></div>}
        </div>

        {games.length === 0 ? (
          <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-8 text-center">
            <div className="text-5xl mb-3">📋</div>
            <div className="text-base font-bold text-white">This list is empty</div>
            <div className="text-sm text-zinc-400 mt-1">No games have been added yet.</div>
          </div>
        ) : (
          games.map((gm, i) => {
            const sp = sportOf[gm.game_id];
            const isNfl = !sp || sp === "nfl";
            // The list row's own score, or the final from the game's ratings when the row has none
            const own = { away: gm.away_score, home: gm.home_score };
            const sc = (parseInt(own.away) || 0) + (parseInt(own.home) || 0) > 0 ? own : (scoreOf[gm.game_id] || own);
            const href = sp === "mlb" || sp === "nba" || sp === "nhl" ? `/game/${gm.game_id}?sport=${sp}` : `/game/${gm.game_id}`;
            // Only NFL has weeks. Other sports show the league and season.
            const sub = [isNfl ? (gm.week ? nflWeekLabel(gm.week) : "") : sp.toUpperCase(), gm.season].filter(Boolean).join(" · ");
            return (
              <Link key={gm.id} href={href} className="block">
                <div className="flex items-center gap-3 p-3 rounded-xl mb-2 bg-zinc-900 border border-zinc-800 hover:border-red-600/40 transition-all">
                  <span className="text-sm font-extrabold w-6 text-center text-zinc-400 shrink-0">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-white">{bareMatchup(gm.away_team, sc.away, gm.home_team, sc.home, sp) || <>{gm.away_team} {sc.away} — {gm.home_team} {sc.home}</>}</div>
                    <div className="text-[10px] text-zinc-400">{sub}</div>
                  </div>
                  <span className="text-zinc-500 text-xs shrink-0">→</span>
                </div>
              </Link>
            );
          })
        )}
      </div>

      <Nav />
    </div>
  );
}
