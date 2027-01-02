"use client";
import { useState } from "react";
import { sbFetch, sbJson } from "@/lib/sbrest";

const CHOICES = [
  { id: "private", label: "Private", note: "Only you can see this list." },
  { id: "link", label: "Link only", note: "Anyone you send the link to can see it. It isn't shown anywhere else." },
  { id: "public", label: "Public", note: "Anyone can see it. It shows on your profile and can appear in Discover." },
];

// Stores who can see a list. Returns what the server has afterwards, or null when
// that is not known.
export async function setListVisibility(listId, visibility) {
  const ask = async (path, options = {}) => {
    try {
      const res = await sbFetch(path, { ...options, signal: AbortSignal.timeout(15000) });
      return res.ok ? (await sbJson(res))[0]?.visibility || null : null;
    } catch (e) { console.error("List privacy:", e); return null; }
  };
  const saved = await ask(`lists?id=eq.${listId}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ visibility }) });
  // No usable answer does not mean nothing was saved: read it back, so the switch
  // never says Private about a list that is public.
  return saved || ask(`lists?id=eq.${listId}&select=visibility`);
}

// The owner's Private / Link only / Public switch for one list.
export default function ListPrivacy({ list, games, onChange }) {
  const [saving, setSaving] = useState(null);
  const [failed, setFailed] = useState(false);
  const now = list.visibility || "private";
  const pick = async (id) => {
    if (saving) return; // the highlighted choice may be sent again: it can be out of date
    setSaving(id); setFailed(false);
    const stored = await setListVisibility(list.id, id);
    setSaving(null);
    if (stored) onChange({ ...list, visibility: stored });
    setFailed(stored !== id);
  };
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <div role="group" aria-label="Who can see this list" className="flex gap-1 p-1 rounded-full bg-zinc-800/70">
        {CHOICES.map((c) => (
          <button key={c.id} type="button" onClick={() => pick(c.id)} aria-pressed={now === c.id} disabled={!!saving}
            className={`flex-1 h-9 rounded-full text-xs font-semibold transition-colors ${now === c.id ? "bg-white text-zinc-900" : "text-zinc-300 hover:text-white"} disabled:opacity-60`}>
            {saving === c.id ? "Saving…" : c.label}
          </button>
        ))}
      </div>
      <p role="status" className={`mt-1.5 text-[11px] ${failed ? "text-red-300" : "text-zinc-400"}`}>
        {failed ? "Couldn't change it. Try again."
          : now === "public" && games === 0 ? "Anyone with the link can see it. It will show on your profile once it has a game."
          : CHOICES.find((c) => c.id === now)?.note}
      </p>
    </div>
  );
}
