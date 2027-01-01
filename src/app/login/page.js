import LoginForm from "./LoginForm";

// The query string is read here, on the server, so the first HTML for
// /login?mode=signup (the "Join free" links) is already the "Create account"
// form. Reading it in the browser meant the sign-in form showed until
// JavaScript loaded. The form itself, and the guest rating that only the
// browser knows about, are in LoginForm.

// A query value arrives as an array when it is repeated (?mode=a&mode=b);
// the first one counts.
const first = (v) => (Array.isArray(v) ? v[0] : v);

export default async function LoginPage({ searchParams }) {
  const query = await searchParams;
  const mode = first(query?.mode);
  const next = first(query?.next);
  return (
    <LoginForm
      initialMode={mode === "signup" || mode === "signin" ? mode : null}
      // Passed through as text only. LoginForm decides whether it is a safe
      // place to send someone, in the browser, at the moment it is used.
      initialNext={typeof next === "string" && next.length <= 300 ? next : null}
    />
  );
}
