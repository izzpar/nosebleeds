"use client";
import { supabase } from "@/lib/supabase";
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Nav from "@/components/Nav";
import Logo from "@/components/Logo";
import { useAuth } from "@/components/AuthProvider";
import { readPendingRating, clearPendingRating, pendingGameHref, releasePendingTab } from "@/lib/pendingRating";
import { safeNextPath, keepLoginNext, dropLoginNext } from "@/lib/safeNext";

const fmtRating = (r) => (Number.isInteger(r) ? String(r) : r.toFixed(1));

// What to show when signing in or up fails. The auth server's own sentence is
// shown only for the answers it writes for people (wrong password, address
// already registered, too many tries: all 4xx). A cut connection or a server
// fault gets plain words; the raw reply goes to the console.
const authErrorText = (err) => {
  const status = typeof err?.status === "number" ? err.status : 0;
  const text = typeof err?.message === "string" ? err.message.trim() : "";
  if (status >= 400 && status < 500 && text && !/^[{[<]/.test(text)) return text;
  console.error("Auth error:", err);
  return err?.name === "AuthRetryableFetchError" && !status
    ? "Can't reach the server. Check your connection and try again."
    : "Something went wrong on our side. Try again in a minute.";
};

// The release of this tab's claim on a guest rating, queued when the form
// unmounts (see the effect in LoginForm). Kept out here so the next mount can
// cancel it: in development React's Strict Mode mounts the form, unmounts it
// and mounts it again straight away, and that is not someone leaving.
let releaseTimer = null;

// initialMode ("signup" | "signin" | null) and initialNext (string | null) are
// ?mode= and ?next=, read on the server by page.js so the first HTML is already
// the right form. Both are checked again here; the props are not trusted.
export default function LoginForm({ initialMode = null, initialNext = null }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [modeChoice, setModeChoice] = useState(null); // set once the visitor picks a mode
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState(null); // { type: 'error' | 'success', text }

  // ?mode= can change while the form is open (Back and Forward between two
  // login addresses). The form follows it only while nothing has been typed, so
  // a URL change cannot flip the form under someone who is filling it in. The
  // nav's Login tab does not change the address: see onLoginTab below.
  const propMode = initialMode === "signup" || initialMode === "signin" ? initialMode : null;
  const [urlMode, setUrlMode] = useState(propMode);
  const [seenMode, setSeenMode] = useState(propMode);
  if (propMode !== seenMode) {
    setSeenMode(propMode);
    if (!email && !password) { setUrlMode(propMode); setModeChoice(null); }
  }
  // Kept as it was when the form first rendered.
  const [rawNext] = useState(() => (typeof initialNext === "string" ? initialNext : null));

  // A guest rating waiting in this browser (lib/pendingRating). The server
  // cannot know about it, so the first render has none, the same as the
  // server's HTML. It is read once in a layout effect: after hydration, and
  // before the browser paints the update.
  const [draft, gotDraft] = useReducer((_notRead, read) => read, null);
  useLayoutEffect(() => {
    // Anything typed before JavaScript loaded is in the inputs but not in
    // state yet. Take it into state first, or the re-render below would write
    // the empty state back into both fields. (Reading the page once, which is
    // what an effect is for, so the lint rule does not apply.)
    const typedEmail = document.getElementById("login-email")?.value;
    const typedPassword = document.getElementById("login-password")?.value;
    /* eslint-disable react-hooks/set-state-in-effect */
    if (typedEmail) setEmail(typedEmail);
    if (typedPassword) setPassword(typedPassword);
    /* eslint-enable react-hooks/set-state-in-effect */
    gotDraft(readPendingRating());
    // A way back kept for a Google sign-in is stale once this form shows again:
    // they came Back without signing in. (A finished Google sign-in returns to
    // the home page and never shows this form, so its way back is not touched.)
    dropLoginNext();
  }, []);

  // Leaving this page without signing in ends this tab's claim on a waiting
  // guest rating (releasePendingTab): whoever signs in here later is shown the
  // rating and presses Save themselves. Leaving is not walking away while
  // someone is signed in (AuthProvider moves them on the moment the session
  // appears) or while a sign-in from this form is under way.
  const { user } = useAuth();
  const hasSession = useRef(false);
  const signInStarted = useRef(false); // an email sign-in is running or worked, or the tab is off to Google
  const formShown = useRef(false);
  useEffect(() => { hasSession.current = !!user; }, [user]);
  useEffect(() => {
    formShown.current = true;
    clearTimeout(releaseTimer); // see releaseTimer above
    releaseTimer = null;
    const walkedAway = () => !hasSession.current && !signInStarted.current;
    // Left by a full page load: a typed address, a reload, a closed tab.
    const onPageHide = () => { if (walkedAway()) releasePendingTab(); };
    // Back from Google with this page restored just as it was left: that
    // sign-in is over, so its way back goes and the buttons work again.
    const onPageShow = (e) => {
      if (!e.persisted) return;
      signInStarted.current = false;
      dropLoginNext();
      setLoading(false);
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      formShown.current = false;
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      // Left by a link or a nav tab.
      if (walkedAway()) releaseTimer = setTimeout(releasePendingTab, 0);
    };
  }, []);
  // A sign-in from this form did not happen after all. If they have left the
  // page in the meantime, they left without one.
  const signInOver = () => {
    signInStarted.current = false;
    if (!formShown.current && !hasSession.current) releasePendingTab();
  };

  // 'signin' | 'signup'. Sign-in by default; ?mode=signup (the "Join free"
  // links) or a waiting guest rating opens on account creation.
  const mode = modeChoice || urlMode || (draft ? "signup" : "signin");
  const draftLabel = draft && typeof draft.label === "string" ? draft.label.trim().slice(0, 40) : "";
  const draftHasReview = !!draft && typeof draft.fields?.review === "string" && draft.fields.review.trim() !== "";

  // Signed in. Finish what they came for: a group invite first, then a guest
  // rating, then ?next=. Otherwise home, as before. `from`, `groupCode` and
  // `pending` are what submitEmail noted before signing in.
  const goAfterAuth = (from, groupCode, pending) => {
    // AuthProvider also sends them to the invite or the game once the session
    // appears. If that has already moved them off this page, leave them where
    // they are.
    if (window.location.pathname !== from) return;
    const dest = groupCode ? `/groups/join/${groupCode}` : pending ? pendingGameHref(pending) : safeNextPath(rawNext);
    if (dest) router.replace(dest);
    else router.push("/");
  };

  const signInWithGoogle = async () => {
    setLoading(true);
    setMsg(null);
    // Google comes back to the home page, not to this form, so ?next= would be
    // lost. Keep it for this tab; AuthProvider finishes the trip.
    keepLoginNext(rawNext);
    signInStarted.current = true; // the tab is about to leave for Google
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: typeof window !== "undefined" ? window.location.origin + "/auth/callback" : "https://thenosebleeds.app/auth/callback",
      },
    });
    if (error) {
      signInOver();
      console.error("Login error:", error);
      setMsg({ type: "error", text: authErrorText(error) });
      setLoading(false);
    }
  };

  const submitEmail = async (e) => {
    e?.preventDefault();
    const mail = email.trim();
    if (!mail || !password) { setMsg({ type: "error", text: "Enter your email and password." }); return; }
    if (mode === "signup" && password.length < 6) { setMsg({ type: "error", text: "Password must be at least 6 characters." }); return; }
    setLoading(true);
    setMsg(null);
    signInStarted.current = true; // cleared by signInOver() on every path that ends without a session
    dropLoginNext(); // a way back kept for an abandoned Google sign-in is stale now
    // Note what is waiting before signing in. The moment a session appears,
    // AuthProvider clears a pending group invite, and the game page can save a
    // guest rating (and clear it) before the sign-in call here has returned.
    // Looking afterwards would find nothing and send them home instead.
    const from = window.location.pathname;
    let groupCode = null;
    try {
      const code = localStorage.getItem("nb_pending_group");
      if (code && /^[A-Za-z0-9_-]{1,64}$/.test(code)) groupCode = code;
    } catch (err) {}
    const pending = readPendingRating();
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: mail,
          password,
          options: { emailRedirectTo: typeof window !== "undefined" ? window.location.origin + "/auth/callback" : undefined },
        });
        if (error) { signInOver(); setMsg({ type: "error", text: authErrorText(error) }); setLoading(false); return; }
        if (data.session) {
          // Confirmation disabled: signed in immediately
          goAfterAuth(from, groupCode, pending);
          return;
        }
        // Confirmation required
        signInOver();
        setMsg({ type: "success", text: "Check your email to confirm your account, then sign in." });
        setModeChoice("signin");
        setLoading(false);
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (error) { signInOver(); setMsg({ type: "error", text: authErrorText(error) }); setLoading(false); return; }
        goAfterAuth(from, groupCode, pending);
      }
    } catch (err) {
      signInOver();
      setMsg({ type: "error", text: authErrorText(err) });
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#09090b] px-4 pt-8 pb-24">
      <div className="w-full max-w-sm text-center">
        {/* Logo. The header is tighter while a waiting rating is shown, so the
            buttons below are not pushed further down a small screen. */}
        <div className={`flex justify-center ${draft ? "mb-2" : "mb-4"}`}><Logo className={draft ? "w-12 h-12" : "w-14 h-14"} /></div>
        <h1 className="text-3xl font-extrabold text-white mb-2">The Nosebleeds</h1>
        <p className={`text-zinc-400 text-sm ${draft ? "mb-4" : "mb-6"}`}>Rate and review every game you watch</p>

        {/* A rating picked before signing in, waiting to be saved */}
        {draft && (
          <div className="mb-4 px-3 pt-2.5 pb-1 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-zinc-300">
            <p>
              {draftLabel
                ? <>Your <span className="font-bold text-white">{fmtRating(draft.rating)}</span> for <span className="font-bold text-white">{draftLabel}</span> is waiting.</>
                : <>Your rating of <span className="font-bold text-white">{fmtRating(draft.rating)}</span> is waiting.</>}{" "}
              {mode === "signup" ? "Create a free account" : "Sign in"} to save {draftHasReview ? "your rating and review" : "it"}.
            </p>
            {/* The draft belongs to this browser, not to a person. Keep the
                form on the mode it is showing, so discarding does not flip it. */}
            <button
              type="button"
              onClick={() => { clearPendingRating(); setModeChoice(mode); gotDraft(null); }}
              className="inline-flex items-center h-9 px-3 text-xs text-zinc-400 underline underline-offset-2 hover:text-red-300 transition-colors"
            >
              Not yours? Discard
            </button>
          </div>
        )}

        {/* Status message */}
        {msg && (
          <div className={`mb-4 px-3 py-2.5 rounded-xl text-sm font-semibold ${msg.type === "error" ? "bg-red-600/15 text-red-300 border border-red-600/30" : "bg-green-600/15 text-green-300 border border-green-600/30"}`}>
            {msg.text}
          </div>
        )}

        {/* Email / password form */}
        <div>
            <form onSubmit={submitEmail} className="text-left mb-2">
              <label htmlFor="login-email" className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Email</label>
              <input
                id="login-email"
                type="email" value={email} autoComplete="email"
                onChange={(e) => { setEmail(e.target.value); setMsg(null); }}
                placeholder="you@example.com"
                className="w-full mt-1 mb-3 px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white text-sm outline-none focus:border-red-600 placeholder:text-zinc-400"
              />
              <label htmlFor="login-password" className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">Password</label>
              <input
                id="login-password"
                type="password" value={password} autoComplete={mode === "signup" ? "new-password" : "current-password"}
                onChange={(e) => { setPassword(e.target.value); setMsg(null); }}
                placeholder={mode === "signup" ? "Create a password" : "Your password"}
                aria-describedby={mode === "signup" ? "login-password-hint" : undefined}
                className={`w-full mt-1 ${mode === "signup" ? "mb-1.5" : "mb-4"} px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-white text-sm outline-none focus:border-red-600 placeholder:text-zinc-400`}
              />
              {mode === "signup" && <p id="login-password-hint" className="mb-4 text-xs text-zinc-400">At least 6 characters</p>}
              <button
                type="submit" disabled={loading}
                className="w-full py-3.5 rounded-xl bg-red-600 text-white font-bold text-sm hover:bg-red-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {loading && <span className="inline-block w-3.5 h-3.5 border-2 border-red-300 border-t-white rounded-full animate-spin" />}
                {loading ? "Working…" : mode === "signup" ? "Create account" : "Sign in"}
              </button>
            </form>
            <button
              type="button"
              onClick={() => { setModeChoice(mode === "signup" ? "signin" : "signup"); setMsg(null); }}
              className="inline-flex items-center h-9 px-3 text-xs text-zinc-400 hover:text-red-300 transition-colors mb-4"
            >
              {mode === "signup" ? "Already have an account? Sign in" : "New here? Create an account"}
            </button>
        </div>

        {/* Divider */}
        <div className="flex items-center gap-3 mb-6">
          <div className="flex-1 h-px bg-zinc-800" />
          <span className="text-[11px] text-zinc-400 font-bold uppercase tracking-wider">or</span>
          <div className="flex-1 h-px bg-zinc-800" />
        </div>

        {/* Google Sign In */}
        <button
          onClick={signInWithGoogle}
          disabled={loading}
          className="w-full flex items-center justify-center gap-3 px-6 py-3.5 rounded-xl bg-white text-zinc-900 font-bold text-sm hover:bg-zinc-100 transition-all disabled:opacity-50"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/>
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
          </svg>
          {loading ? "Signing in..." : "Continue with Google"}
        </button>

        {/* Browse without account */}
        <Link href="/?tab=games" className="block mt-6 py-2 text-sm text-zinc-400 hover:text-red-300 transition-colors">
          Browse games without signing in →
        </Link>
        <Link href="/about" className="block py-2 text-xs text-zinc-400 hover:text-red-300 transition-colors">
          New here? See how it works
        </Link>
      </div>
      {/* A tap on the nav's Login tab here means "sign in". Like a ?mode=
          change, it is followed only while nothing has been typed. */}
      <Nav onLoginTab={() => { if (!email && !password) { setModeChoice("signin"); setMsg(null); } }} />
    </div>
  );
}
