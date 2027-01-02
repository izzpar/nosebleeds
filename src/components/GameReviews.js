"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { onColor, ratingColor } from "@/lib/colors";
import { isSampleAccount } from "@/lib/samples";

// What fans wrote about this game: who, their rating and the full review. Review
// links elsewhere on the site end in #review-<id> and land on that review here.
const SHOWN = 3; // the rest wait behind "Show all", so a busy game keeps its tabs in reach

const subscribeHash = (onChange) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};
const useLinkedReview = () => {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => "");
  return /^#review-([0-9a-f-]{36})$/i.exec(hash)?.[1]?.toLowerCase() || null;
};

const day = (iso) => {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

export default function GameReviews({ ratings }) {
  const linked = useLinkedReview();
  const [showAll, setShowAll] = useState(false);
  const reviews = (ratings || [])
    .filter((r) => r.id && typeof r.review === "string" && r.review.trim() && !isSampleAccount(r.user_id))
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
  const linkedAt = linked ? reviews.findIndex((r) => String(r.id).toLowerCase() === linked) : -1;
  const found = linkedAt >= 0;

  // Has the visitor moved the page since this link was opened? Listened for from
  // the start, not from when the review arrives: on a slow connection they may
  // already be reading something else by then.
  const moved = useRef(false);
  useEffect(() => {
    if (!linked) return;
    moved.current = false; // a newly chosen link starts fresh
    const onMove = () => { moved.current = true; };
    const moves = ["wheel", "touchstart", "pointerdown", "keydown"];
    moves.forEach((e) => window.addEventListener(e, onMove, { passive: true }));
    return () => moves.forEach((e) => window.removeEventListener(e, onMove));
  }, [linked]);

  // Bring the linked review into view. Parts of the page above it are still
  // arriving, so line it up again a few times, until the visitor moves the page.
  useEffect(() => {
    if (!found) return;
    const go = () => { if (!moved.current) document.getElementById(`review-${linked}`)?.scrollIntoView({ block: "center" }); };
    const timers = [0, 300, 900, 1800].map((ms) => setTimeout(go, ms));
    return () => timers.forEach(clearTimeout);
  }, [found, linked]);

  if (reviews.length === 0) return null;
  const list = showAll || linkedAt >= SHOWN ? reviews : reviews.slice(0, SHOWN);
  return (
    <section aria-labelledby="reviews-title" className="rounded-2xl bg-zinc-900 border border-zinc-800 p-4 mb-4">
      <h2 id="reviews-title" className="text-sm font-bold text-white mb-3">
        Reviews <span className="text-zinc-400 font-semibold">({reviews.length})</span>
      </h2>
      <ul className="space-y-2">
        {list.map((r) => {
          const isLinked = String(r.id).toLowerCase() === linked;
          const name = r.profile?.display_name || (r.profile?.handle ? `@${r.profile.handle}` : "A fan");
          const bg = ratingColor(r.rating);
          const who = <span className="text-sm font-bold text-white truncate">{name}</span>;
          return (
            <li key={r.id} id={`review-${String(r.id).toLowerCase()}`}
              className={`rounded-xl bg-zinc-950 border p-3 ${isLinked ? "border-red-500" : "border-zinc-800"}`}>
              <div className="flex items-center gap-2.5">
                <span aria-label={`Rated ${parseFloat(r.rating)} out of 10`} className="w-9 h-9 shrink-0 rounded-lg flex items-center justify-center text-sm font-extrabold" style={{ backgroundColor: bg, color: onColor(bg) }}>{parseFloat(r.rating)}</span>
                <div className="min-w-0">
                  {r.profile?.handle ? <Link href={`/u/${r.profile.handle}`} className="flex min-w-0 hover:underline">{who}</Link> : <div className="flex min-w-0">{who}</div>}
                  <div className="text-[11px] text-zinc-400">{day(r.created_at)}</div>
                </div>
              </div>
              <p className="mt-2 text-sm text-zinc-200 whitespace-pre-line [overflow-wrap:anywhere]">{r.review.trim()}</p>
            </li>
          );
        })}
      </ul>
      {list.length < reviews.length && (
        <button onClick={() => setShowAll(true)} className="mt-3 w-full h-10 rounded-xl bg-zinc-800 text-white text-sm font-semibold hover:bg-zinc-700">Show all {reviews.length} reviews</button>
      )}
    </section>
  );
}
