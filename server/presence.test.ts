import { expect, test } from "bun:test";
import type { Person } from "./access";
import { forget, present, PRESENT_S, viewers } from "./presence";

const p = (id: number, name: string) => ({ id, name, login: name.toLowerCase() }) as Person;
const all = () => true;

test("a person counts as present until their page misses a few polls", () => {
  const a = p(1, "Ana"), b = p(2, "Bo");
  present("x", a, 100);
  present("x", b, 100);
  expect(viewers("x", a, 100 + PRESENT_S, all)).toEqual([{ id: 2, name: "Bo" }]);
  expect(viewers("x", a, 101 + PRESENT_S, all)).toEqual([]);
  expect(viewers("y", a, 100, all)).toEqual([]);
});

test("one plan per person, stale entries swept on every poll, and a removed plan forgotten", () => {
  const a = p(11, "Cy"), b = p(12, "Di"), c = p(13, "Ed");
  present("p1", a, 1000); present("p1", b, 1000);
  present("p2", a, 1001);
  expect(viewers("p1", c, 1001, all)).toEqual([{ id: 12, name: "Di" }]);
  // Di's page stopped; a poll for another plan sweeps her out of p1 too
  present("p3", c, 1000 + PRESENT_S + 1);
  expect(viewers("p1", c, 1000, all)).toEqual([]);
  present("p4", a, 2000); present("p4", b, 2000);
  forget("p4");
  expect(viewers("p4", c, 2000, all)).toEqual([]);
});

test("people who lost access to the plan drop out", () => {
  const a = p(21, "Fay"), b = p(22, "Gus"), c = p(23, "Hal");
  present("q", a, 3000); present("q", b, 3000);
  expect(viewers("q", c, 3000, id => id !== 22)).toEqual([{ id: 21, name: "Fay" }]);
});
