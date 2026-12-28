import { expect, test } from "bun:test";
import { dupQuestion, questionCols, uniqueQuestions } from "./pulse";

test("a question repeats an earlier one whatever its capitals and spacing", () => {
  expect(dupQuestion(["Pace", "Fun", "Learning"])).toBe(-1);
  expect(dupQuestion(["We help each other", "Fun", " we  help each OTHER "])).toBe(2);
  expect(dupQuestion(["Fun", "", ""])).toBe(-1);
  expect(uniqueQuestions(["Pace", "Fun", "pace", "Learning", "PACE"])).toEqual(["Pace", "Fun", "Learning"]);
});

test("a question an old round asked twice keeps a column for each", () => {
  expect(questionCols(["Pace", "Fun", "Pace"])).toEqual(["Pace", "Fun", "Pace (2)"]);
});
