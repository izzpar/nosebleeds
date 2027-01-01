"use client";
import { useAuth } from "@/components/AuthProvider";
import { useRouter, usePathname } from "next/navigation";
import { Icon } from "@/components/ui";

// onLoginTab (optional): the login page passes it, to handle a tap on the Login
// tab itself.
export default function Nav({ tab, setTab, onLoginTab }) {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const onHomePage = pathname === "/";

  // Home-page tabs use setTab; route tabs navigate. `route` marks the latter.
  const tabs = [
    { id: "games", icon: "scores", label: "Games" },
    { id: "discover", icon: "flame", label: "Discover" },
    { id: "predictions", icon: "target", label: "Predict", route: "/predictions" },
    { id: "friends", icon: "users", label: "Friends" },
    { id: "diary", icon: "book", label: "Diary" },
    { id: "profile", icon: user ? "user" : "login", label: user ? "Profile" : "Login" },
  ];

  const handleTabClick = (t) => {
    if (t.id === "profile" && !user) {
      // Already on the login page: the form switches to "sign in" by itself.
      // No navigation, so every tap works and the address keeps its ?next=.
      if (pathname === "/login" && onLoginTab) { onLoginTab(); return; }
      router.push("/login");
      return;
    }
    if (t.route) {
      router.push(t.route);
      return;
    }
    if (onHomePage && setTab) {
      setTab(t.id);
    } else {
      router.push(`/?tab=${t.id}`);
    }
  };

  // Is this tab the active one?
  const isActive = (t) => {
    if (t.route) return pathname === t.route || pathname.startsWith(t.route + "/");
    return onHomePage && tab === t.id;
  };

  return (
    <nav aria-label="Main" className="fixed bottom-0 left-0 right-0 backdrop-blur-xl bg-[#09090b]/95 border-t border-zinc-800 z-50" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="max-w-2xl mx-auto flex">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => handleTabClick(t)}
            aria-current={isActive(t) ? "page" : undefined}
            className={`flex-1 min-h-[52px] py-2 px-0.5 flex flex-col items-center justify-center transition-colors ${
              isActive(t) ? "text-red-500" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Icon name={t.icon} className="w-[18px] h-[18px]" strokeWidth={isActive(t) ? 2.4 : 2} />
            <div className="text-[11px] font-bold mt-1">{t.label}</div>
          </button>
        ))}
      </div>
    </nav>
  );
}
