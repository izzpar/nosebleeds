// Readable text on this app's dark surfaces (WCAG AA), for colors we don't
// control: rating colors (red → yellow → green), team colors, tier colors.
//
//   onColor(bg)      text color to put ON a colored badge: near-black on light
//                    badges (yellow, lime, bright green, orange), white on deep ones.
//   readable(color)  the same color, lightened only as much as needed to be read
//                    as TEXT on a dark card. Keeps the hue, so a navy or purple
//                    team still looks like itself.

const DARK_TEXT = "#0a0a0a";
const LIGHT_TEXT = "#ffffff";
const CARD = "#18181b"; // bg-zinc-900, the darkest common text surface after the page itself

function toRgb(hex) {
  if (typeof hex !== "string") return null;
  let h = hex.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split("").map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
const toHex = (rgb) => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Contrast ratio between two hex colors (1–21), or null if either is not a hex color.
export function contrast(a, b) {
  const ra = toRgb(a), rb = toRgb(b);
  return ra && rb ? ratio(ra, rb) : null;
}

const onCache = new Map();
export function onColor(bg) {
  if (onCache.has(bg)) return onCache.get(bg);
  const rgb = toRgb(bg);
  const out = !rgb ? LIGHT_TEXT : ratio(rgb, toRgb(DARK_TEXT)) >= ratio(rgb, toRgb(LIGHT_TEXT)) ? DARK_TEXT : LIGHT_TEXT;
  onCache.set(bg, out);
  return out;
}

const readCache = new Map();
export function readable(color, bg = CARD, min = 4.5) {
  const key = `${color}|${bg}|${min}`;
  if (readCache.has(key)) return readCache.get(key);
  const rgb = toRgb(color), surface = toRgb(bg) || toRgb(CARD);
  let out = color || "#a1a1aa";
  if (rgb) {
    let c = rgb;
    for (let i = 0; i < 25 && ratio(c, surface) < min; i++) c = c.map((v) => v + (255 - v) * 0.1); // 10% toward white each step
    out = toHex(c);
  }
  readCache.set(key, out);
  return out;
}

// The five-step scale for an AVERAGE rating (community lists, card badges,
// profiles). One person's own rating uses each file's finer 1–10 rc() scale.
export function avgColor(avg) {
  const n = parseFloat(avg);
  return n >= 9 ? "#22c55e" : n >= 7.5 ? "#84cc16" : n >= 6 ? "#eab308" : n >= 4 ? "#f97316" : n >= 2 ? "#ef4444" : "#991b1b";
}

// Rank numerals in ranked lists: gold, silver, bronze, then grey, as text on a
// dark card. i is the zero-based position.
export const rankColor = (i) => readable(i === 0 ? "#fbbf24" : i === 1 ? "#d4d4d8" : i === 2 ? "#b45309" : "#a1a1aa");

// The fine 1–10 scale for ONE person's rating: red (low) → orange → yellow →
// lime → green (high). Same steps as the rc() helpers across the app.
export function ratingColor(r) {
  const n = Math.round(parseFloat(r));
  if (!(n > 1)) return "#7f1d1d";
  return ["#dc2626", "#f87171", "#fb923c", "#fbbf24", "#facc15", "#a3e635", "#4ade80", "#22c55e"][n - 2] || "#15803d";
}
