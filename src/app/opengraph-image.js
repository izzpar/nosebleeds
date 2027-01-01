import { ImageResponse } from "next/og";

export const alt = "The Nosebleeds — Rate Every Game";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Branded share preview (shown when the link is posted anywhere).
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column",
          alignItems: "center", justifyContent: "center", textAlign: "center",
          background: "linear-gradient(150deg, #0b2a20 0%, #0a1530 45%, #09090b 100%)",
          color: "white", padding: "0 80px",
        }}
      >
        {/* The site's drop mark, the same shape as components/Logo.js (which
            uses a hook, so it cannot be rendered in here). */}
        <svg width="72" height="120" viewBox="148 82 216 360" style={{ marginBottom: 24 }}>
          <defs>
            <linearGradient id="drop" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ef4444" />
              <stop offset="100%" stopColor="#b91c1c" />
            </linearGradient>
          </defs>
          <path d="M256 84 C 206 196 150 268 150 334 A 106 106 0 1 0 362 334 C 362 268 306 196 256 84 Z" fill="url(#drop)" />
          <ellipse cx="218" cy="318" rx="26" ry="40" fill="#ffffff" opacity="0.25" />
        </svg>
        <div style={{ fontSize: 84, fontWeight: 800, letterSpacing: -2 }}>The Nosebleeds</div>
        <div style={{ fontSize: 40, fontWeight: 700, color: "#fca5a5", marginTop: 8 }}>Rate Every Game</div>
        <div style={{ fontSize: 30, color: "#a1a1aa", marginTop: 24 }}>
          Ratings · reviews · diary · lists · predictions
        </div>
        <div style={{ fontSize: 28, color: "#cbd5e1", marginTop: 10 }}>
          NFL · MLB · NBA · NHL · Tennis
        </div>
        <div style={{ display: "flex", marginTop: 44, background: "#dc2626", color: "white", fontSize: 30, fontWeight: 800, padding: "16px 44px", borderRadius: 999 }}>
          Join free → thenosebleeds.app
        </div>
      </div>
    ),
    { ...size }
  );
}
