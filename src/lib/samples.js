// The eight accounts seeded before launch so the site had something to show.
// Nobody has ever signed in to them. Their ratings stay on the game pages, but
// they are kept out of every public highlight (the homepage strip, Discover,
// People to Follow) so those only show what people really said.
const SAMPLE_USER = /^11111111-1111-1111-1111-1111111111\d\d$/;
export const isSampleAccount = (userId) => SAMPLE_USER.test(String(userId || ""));

// Someone trying the review box out: "Test", "testing", "Test - how do I...".
// A review that only starts with the word ("Test of nerves") is a real one.
export const isTestReview = (review) => /^\s*test(ing)?\s*([-:.!,]|$)/i.test(String(review || ""));
