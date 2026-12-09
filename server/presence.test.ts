import { expect, test } from "bun:test";
import type { Person } from "./access";
import { present, PRESENT_S, viewers } from "./presence";

const p = (id: number, name: string) => ({ id, name, login: name.toLowerCase() }) as Person;

test("a person counts as present until their page misses a few polls", () => {
  const a = p(1, "Ana"), b = p(2, "Bo");
  present("x", a, 100);
  present("x", b, 100);
  expect(viewers("x", a, 100 + PRESENT_S)).toEqual([{ id: 2, name: "Bo" }]);
  expect(viewers("x", a, 101 + PRESENT_S)).toEqual([]);
  expect(viewers("y", a, 100)).toEqual([]);
});
