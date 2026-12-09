import { describe, expect, test } from "bun:test";
import { krPct, krProgress, predictability, voteSummary } from "./objectives";

describe("Objectives (#331)", () => {
  test("predictability is actual BV over the committed objectives' planned BV", () => {
    expect(predictability([{ stretch: false, planned_bv: 8, actual_bv: 6 }, { stretch: false, planned_bv: 2, actual_bv: 2 }])).toEqual({ planned: 10, actual: 8, pct: 80 });
    // an objective not scored yet counts as 0 actual
    expect(predictability([{ stretch: false, planned_bv: 5, actual_bv: 5 }, { stretch: false, planned_bv: 5, actual_bv: null }]).pct).toBe(50);
  });

  test("stretch objectives count in actual but not in planned", () => {
    expect(predictability([{ stretch: false, planned_bv: 10, actual_bv: 9 }, { stretch: true, planned_bv: 4, actual_bv: 3 }])).toEqual({ planned: 10, actual: 12, pct: 120 });
  });

  test("no score until an actual BV is in, or with only stretch objectives", () => {
    expect(predictability([{ stretch: false, planned_bv: 7, actual_bv: null }]).pct).toBeNull();
    expect(predictability([{ stretch: true, planned_bv: 7, actual_bv: 7 }])).toEqual({ planned: 0, actual: 7, pct: null });
    expect(predictability([])).toEqual({ planned: 0, actual: 0, pct: null });
  });

  test("a vote's count, average and spread", () => {
    expect(voteSummary([5, 4, 4, 1])).toEqual({ count: 4, average: 3.5, counts: [1, 0, 0, 2, 1] });
    expect(voteSummary([3, 4, 4])).toEqual({ count: 3, average: 3.7, counts: [0, 0, 1, 2, 0] });
    expect(voteSummary([])).toEqual({ count: 0, average: null, counts: [0, 0, 0, 0, 0] });
  });
});

test("key results' progress caps at 100 and averages (#407)", () => {
  expect([krPct({ name: "a", target: 4, current: 1 }), krPct({ name: "b", target: 10, current: 25 }), krPct({ name: "c", target: 0, current: 3 })]).toEqual([25, 100, 0]);
  expect([krProgress([]), krProgress([{ name: "a", target: 4, current: 1 }, { name: "b", target: 2, current: 2 }])]).toEqual([null, 63]);
});
