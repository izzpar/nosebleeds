// The eight accounts seeded before launch so the site had something to show.
// Nobody has ever signed in to them. Their ratings stay on the game pages, but
// they are kept out of every public highlight and ranking (the homepage strip,
// Discover, Trending, player picks, the leaderboard, People to Follow) so those
// only show what people really said.
const SAMPLE_USER = /^11111111-1111-1111-1111-1111111111\d\d$/;
export const isSampleAccount = (userId) => SAMPLE_USER.test(String(userId || ""));

// Someone trying the review box out. Either the whole text is a test ("Test",
// "test test", "Testing 123", "Test post", "This is a test"), or it is a question
// labelled as one ("Test - how do I..."). A review that only starts with the word
// ("Test of nerves", "Testing, exhausting, brilliant") is a real one.
const ONLY_A_TEST = /^\s*(?:this is )?(?:just )?(?:a )?(?:test(?:ing)?[\W\d_]*)+(?:(?:review|post|rating|comment|message|only|(?:please )?ignore(?: this| me)?)[\W\d_]*)?$/i;
const LABELLED_TEST = /^\s*test\s*(?:[-\u2013\u2014]+\s|:\s)/i;
export const isTestReview = (review) => { const t = String(review || ""); return ONLY_A_TEST.test(t) || LABELLED_TEST.test(t); };
