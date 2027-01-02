"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { readPendingRating, clearPendingRating, pendingGameHref, draftFromThisTab, releasePendingTab } from "@/lib/pendingRating";
import { takeLoginNext, dropLoginNext } from "@/lib/safeNext";

const AuthContext = createContext({});

// Timestamp of the last guest-rating draft we already sent its owner to.
const PENDING_RATING_SENT = "nb_pending_rating_sent";

// Generate a clean handle from email or name
function generateHandle(user) {
  const emailPrefix = (user.email || "").split("@")[0];
  const nameClean = (user.user_metadata?.full_name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  const base = nameClean || emailPrefix.toLowerCase().replace(/[^a-z0-9]/g, "") || "user";
  // Add random suffix to reduce conflicts
  const suffix = Math.floor(Math.random() * 10000).toString().padStart(4, "0");
  return `${base.slice(0, 16)}${suffix}`;
}

async function ensureProfile(user) {
  if (!user) return null;
  try {
    // Check if profile exists
    const { data: existing, error: readError } = await supabase
      .from("profiles")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();

    // A failed read is not "no profile yet": do not try to create one.
    if (readError) {
      console.error("Profile read error:", readError);
      return null;
    }
    if (existing) return existing;

    // Create profile with auto-generated handle
    let handle = generateHandle(user);
    let attempts = 0;
    let created = null;

    while (attempts < 5 && !created) {
      const { data, error } = await supabase
        .from("profiles")
        .insert({
          user_id: user.id,
          handle,
          display_name: user.user_metadata?.full_name || user.email?.split("@")[0],
          avatar_url: user.user_metadata?.avatar_url || user.user_metadata?.picture || null,
        })
        .select()
        .single();

      if (data) {
        created = data;
      } else if (error?.code === "23505") {
        // Handle conflict, try again with different suffix
        handle = generateHandle(user);
        attempts++;
      } else {
        console.error("Profile create error:", error);
        break;
      }
    }

    return created;
  } catch (e) {
    console.error("ensureProfile error:", e);
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  // Once someone is signed in, finish what they started signed out: a group
  // invite (see /groups/join/[code]), a rating they picked as a guest (see
  // lib/pendingRating), or the page a Google sign-in was started from (see
  // lib/safeNext). The first of these that is waiting, in that order; the
  // invite page itself carries on to a waiting rating. Keyed on the user id,
  // so it runs when a session appears and not on every token refresh.
  const userId = user?.id || null;
  useEffect(() => {
    if (!userId) return;
    const loginNext = takeLoginNext(); // read (and removed) first, so it can never linger
    try {
      const code = localStorage.getItem("nb_pending_group");
      if (code) { localStorage.removeItem("nb_pending_group"); router.replace(`/groups/join/${code}`); return; }
    } catch (e) {}

    const draft = readPendingRating();
    let stopWaiting; // ends a hidden tab's wait to be looked at (below)
    if (draft) {
      // The game page saves the draft and clears it. Send them there once per
      // draft only: if that page could not save it, the leftover draft must not
      // keep pulling them back (it expires on its own after a day).
      const sendOnce = (d) => {
        const mine = draftFromThisTab(d);
        let firstTime = false;
        try {
          const stamp = String(d.ts);
          // The tab that wrote the draft keeps its own once-per-draft mark, so
          // another tab cannot use up its turn. It sets the shared mark too, so
          // a second window that hears of the sign-in later stays where it is.
          const store = mine ? sessionStorage : localStorage;
          if (store.getItem(PENDING_RATING_SENT) !== stamp) {
            store.setItem(PENDING_RATING_SENT, stamp);
            if (mine) localStorage.setItem(PENDING_RATING_SENT, stamp);
            firstTime = true;
          }
        } catch (e) {}
        if (!firstTime) return false;
        const onThatGame = window.location.pathname === `/game/${d.gameId}`
          && (new URLSearchParams(window.location.search).get("sport") || "nfl") === d.sport;
        if (!onThatGame) router.replace(pendingGameHref(d));
        return true;
      };
      if (draftFromThisTab(draft) || document.visibilityState === "visible") {
        if (sendOnce(draft)) return;
      } else {
        // A background tab that did not write the draft leaves it to the tab
        // that did. There may be no such tab, so when this tab is looked at and
        // the draft is still waiting, it takes its turn then. If the tab that
        // wrote it has acted meanwhile, the draft is gone or the shared mark is
        // set, and nothing happens.
        const onLook = () => {
          if (document.visibilityState !== "visible") return;
          document.removeEventListener("visibilitychange", onLook);
          const d = readPendingRating();
          if (d) sendOnce(d);
        };
        document.addEventListener("visibilitychange", onLook);
        stopWaiting = () => document.removeEventListener("visibilitychange", onLook);
      }
    }

    // Google brings them back to the home page; carry on to where they were.
    if (loginNext && window.location.pathname === "/") router.replace(loginNext);
    return stopWaiting;
  }, [userId, router]);

  useEffect(() => {
    // Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setLoading(false);
      // A page that loads signed out, away from the login form: a sign-in this
      // tab left for (the trip to Google) was given up. Like walking away from
      // the form, that ends the tab's claim on a guest rating and forgets the
      // page kept for that sign-in. (A finished sign-in has its session by now.)
      if (!session && window.location.pathname !== "/login") { releasePendingTab(); dropLoginNext(); }
    });

    // Listen for auth changes. This callback must stay synchronous and must
    // never await a Supabase call: the auth library waits for it while holding
    // its lock, and every Supabase query waits for that same lock, so a query
    // awaited in here never returns and the whole client hangs. The profile is
    // loaded by the effect below, after the callback has returned.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user ?? null;
      setUser(u);
      if (!u) setProfile(null);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Load the profile (creating it on a first sign-in) when someone signs in.
  // Keyed on the user id, so a token refresh does not load it again.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    ensureProfile(user).then((p) => { if (!cancelled) setProfile(p); });
    return () => { cancelled = true; };
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  const signOut = async () => {
    // The supabase-js client can hang on network calls in this app, so clear the
    // session locally for an instant, reliable sign-out and revoke server-side
    // best-effort (without awaiting).
    try {
      const tokenKey = Object.keys(localStorage).find((k) => k.includes("auth-token"));
      const session = tokenKey ? JSON.parse(localStorage.getItem(tokenKey) || "null") : null;
      if (session?.access_token) {
        fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/logout`, {
          method: "POST",
          headers: {
            apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
            Authorization: `Bearer ${session.access_token}`,
          },
        }).catch(() => {});
      }
      if (tokenKey) localStorage.removeItem(tokenKey);
    } catch (e) {}
    // A guest rating still waiting in this browser must not be saved under
    // whoever signs in next.
    clearPendingRating();
    setUser(null);
    setProfile(null);
  };

  const refreshProfile = async () => {
    if (!user) return;
    try {
      // Use direct fetch — Supabase JS client hangs silently
      const tokenKey = Object.keys(localStorage).find(k => k.includes("auth-token"));
      const session = tokenKey ? JSON.parse(localStorage.getItem(tokenKey)) : null;
      const token = session?.access_token;
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/profiles?user_id=eq.${user.id}&select=*`,
        {
          headers: {
            "apikey": process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
            "Authorization": `Bearer ${token}`,
          },
        }
      );
      const data = await res.json();
      if (Array.isArray(data) && data[0]) setProfile(data[0]);
    } catch (e) { console.error("refreshProfile:", e); }
  };

  return (
    <AuthContext.Provider value={{ user, profile, loading, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
