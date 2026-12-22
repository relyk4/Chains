import { expect, test } from "bun:test";
import { nextStory } from "./poker";

const st = (id: string, sp: number | null = null, skipped = false) => ({ id, sp, skipped });

test("the next story is the first one below the current that has no estimate and wasn't skipped", () => {
  expect(nextStory([st("a", 5), st("b"), st("c", null, true), st("d", 3), st("e")], "b")).toBe("e");
  expect(nextStory([st("a"), st("b"), st("c")], "a")).toBe("b");
});

test("with none below, it goes back to the top; the current story is never its own next", () => {
  expect(nextStory([st("a"), st("b", 8), st("c")], "c")).toBe("a");
  expect(nextStory([st("a", 1), st("b")], "b")).toBeNull();
});

test("with no current story it is the first open one, and none when every story is estimated or skipped", () => {
  expect(nextStory([st("a", 2), st("b")], null)).toBe("b");
  expect(nextStory([st("a", 2), st("b", null, true)], null)).toBeNull();
  expect(nextStory([], null)).toBeNull();
});
