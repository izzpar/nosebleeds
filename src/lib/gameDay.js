// The calendar day a game is played on, as "YYYY-MM-DD" in US Eastern time:
// the day ESPN's schedule (and this app's date picker) files it under. A
// 7:30pm Eastern start is already "tomorrow" in UTC, so never cut the day out
// of toISOString() for a game.
const ET = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

export function gameDay(iso) {
  const t = iso ? new Date(iso) : null;
  if (!t || Number.isNaN(t.getTime())) return null;
  const p = {};
  for (const part of ET.formatToParts(t)) p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day}`;
}
