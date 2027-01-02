// NFL "week" slots used across the app: 1–18 are regular-season weeks; the
// playoff rounds follow as 19–22 so they sort, store and recap separately.
// ESPN numbers postseason weeks under seasontype=3: 1, 2, 3 are the rounds
// below. The Super Bowl is week 5 in seasons where the Pro Bowl has week 4, and
// week 4 when it does not (as ESPN currently files it for 2026). The slot
// queries week 5; the home page falls back to week 4 when week 5 is empty.
export const NFL_ROUNDS = {
  19: { espn: 1, short: "WC", long: "Wild Card" },
  20: { espn: 2, short: "DIV", long: "Divisional Round" },
  21: { espn: 3, short: "CONF", long: "Conference Championships" },
  22: { espn: 5, short: "SB", long: "Super Bowl" },
};
export const NFL_WEEKS = Array.from({ length: 22 }, (_, i) => i + 1);

// ESPN (season type, week number) -> app slot
export const nflSlot = (seasonType, week) =>
  seasonType === 3 ? ({ 1: 19, 2: 20, 3: 21, 4: 22, 5: 22 }[week] || 19) : week;

// App slot -> ESPN scoreboard query
export const nflQuery = (slot) =>
  NFL_ROUNDS[slot] ? `seasontype=3&week=${NFL_ROUNDS[slot].espn}` : `seasontype=2&week=${slot}`;

// "Wk 7" / "Week 7" / "WC" / "Wild Card"
export const nflWeekLabel = (slot, long = false) =>
  NFL_ROUNDS[slot] ? NFL_ROUNDS[slot][long ? "long" : "short"] : `${long ? "Week" : "Wk"} ${slot || "?"}`;
