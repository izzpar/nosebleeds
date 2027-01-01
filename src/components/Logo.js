import { useId } from "react";

// The Nosebleeds mark: the red drop from the app icon (public/icon.svg), drawn
// on its own with no background square. Use it instead of the 🩸 emoji, which
// looks different on every phone.
//
// It is decorative, so keep the site name next to it as real text. The drop is
// taller than it is wide (3:5): size it by height ("h-6 w-auto") or put it in a
// square box ("w-6 h-6") where it sits centered.
//
// Note: this uses a hook (for a unique gradient id), so it cannot be rendered
// inside next/og's ImageResponse. Copy the path there instead.
export default function Logo({ className = "h-6 w-auto" }) {
  // The mark can appear more than once on a page, and SVG gradients are found
  // by id, so each copy gets its own. Keep only characters that are safe in url(#...).
  const gradientId = `nb-drop-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="148 82 216 360"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ef4444" />
          <stop offset="100%" stopColor="#b91c1c" />
        </linearGradient>
      </defs>
      <path
        d="M256 84 C 206 196 150 268 150 334 A 106 106 0 1 0 362 334 C 362 268 306 196 256 84 Z"
        fill={`url(#${gradientId})`}
      />
      <ellipse cx="218" cy="318" rx="26" ry="40" fill="#ffffff" opacity="0.25" />
    </svg>
  );
}
