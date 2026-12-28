import { expect, test } from "bun:test";
import { EMOJI, emojiName, emojiOf, emojiOnly, emojiTrigger, QUICK, searchEmoji } from "./emoji";

const all = EMOJI.flatMap(g => g.list);

test("the list: eight groups, about 300, each one emoji spelt the way reactions are stored, under its own name", () => {
  expect(EMOJI.map(g => g.name)).toEqual(["Smileys", "People", "Animals", "Food", "Activities", "Travel", "Objects", "Symbols"]);
  expect(all.length).toBeGreaterThanOrEqual(300);
  expect(all.filter(x => emojiOf(x.e) !== x.e || !x.name || !x.words)).toEqual([]);
  expect(all.map(x => x.e).filter((e, i, xs) => xs.indexOf(e) !== i)).toEqual([]);
  expect(all.map(x => x.name).filter((n, i, xs) => xs.indexOf(n) !== i)).toEqual([]);
  expect(QUICK.filter(e => emojiName(e) === e)).toEqual([]);
});

test("one emoji, in the list or not, and nothing else", () => {
  for (const e of ["👍", "👍🏽", "🇵🇹", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "👨‍👩‍👧‍👦", "🧑🏽‍💻", "🫠", "1️⃣", "❤️‍🔥"]) expect(emojiOf(e)).toBe(e);
  expect([emojiOf("❤"), emojiOf(" 👍\uFE0F "), emojiOf("1\u20E3")]).toEqual(["❤️", "👍", "1️⃣"]);
  for (const v of ["", "a", "1", "#", "©", "👍👍", "👍a", "🇵", "<b>", "\u200D", "👍\u200D", 5, null, "👍" + "\u200D👍".repeat(40)]) expect(emojiOf(v)).toBe("");
});

test("a message of one to three emoji is drawn large; words, digits or a fourth are not", () => {
  for (const s of ["🎉", "🎉 🎉", " 👍🏽❤️🚀 ", "❤"]) expect(emojiOnly(s)).toBe(true);
  for (const s of ["", "5", "1 2 3", "🎉🎉🎉🎉", "nice 🎉", "©", ":)"]) expect(emojiOnly(s)).toBe(false);
});

test("search and the :name match", () => {
  const first = (q: string) => searchEmoji(q)[0]?.e;
  expect([first("thu"), first("Thumbs down"), first("tada"), first("heart eyes"), first("fire"), first("heart")]).toEqual(["👍", "👎", "🎉", "😍", "🔥", "❤️"]);
  expect([searchEmoji(""), searchEmoji("  "), searchEmoji("zzzzz")]).toEqual([[], [], []]);
  expect(searchEmoji("heart", 5).length).toBe(5);
  expect(emojiTrigger("ok :thu", 7)).toEqual({ start: 3, q: "thu" });
  expect(emojiTrigger(":thu later", 4)).toEqual({ start: 0, q: "thu" });
  for (const s of [":)", ":t", "10:30", "http://ab", "a:thu", ": thu", ":thu "]) expect(emojiTrigger(s, s.length)).toBeNull();
});
test("a skin tone keeps the emoji's name; one outside the list is its own", () => {
  expect([emojiName("👍🏽"), emojiName("✌🏽"), emojiName("🫠")]).toEqual(["thumbs up", "victory hand", "🫠"]);
});
