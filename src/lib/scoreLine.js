// A saved rating only carries a score once its game is over. Rows saved before
// or during a game have none until the hourly job fills the final in (older
// ones hold 0 and 0). For those this gives the plain matchup, "BAL @ CIN", to
// print in place of a score line that would read as a 0 to 0 result. Gives ""
// when there is a real score to print, and when a team name is missing (it
// would print as the word "null").
// Tennis has no home side, so its players are joined with "vs".
// A side with no stored number is NaN here, so a row holding only one side's
// score counts as having none.
const side = (v) => (v == null || v === "" ? NaN : parseInt(v, 10));
export const bareMatchup = (away, awayScore, home, homeScore, sport) =>
  !away || !home || side(awayScore) + side(homeScore) > 0 ? "" : `${away} ${sport === "tennis" ? "vs" : "@"} ${home}`;
