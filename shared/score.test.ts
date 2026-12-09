import { expect, test } from "bun:test";
import { scoreFrom } from "./score";

test("scoreFrom: RICE and WSJF, null until every factor is set and the divisor is above 0", () => {
  expect(scoreFrom("rice", [100, 2, 50, 4])).toBe(25);
  expect(scoreFrom("wsjf", [8, 5, 2, 3])).toBe(5);
  expect(scoreFrom("rice", [100, 2, undefined, 4])).toBe(null);
  expect(scoreFrom("wsjf", [8, 5, 2, 0])).toBe(null);
});
