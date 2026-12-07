import { expect, test } from "bun:test";
import { shortHash } from "./hash";

test("shortHash is FNV-1a 32 in base 36, so stored hashes stay valid across versions", () => {
  expect([shortHash(""), shortHash("a"), shortHash("foobar")]).toEqual([(0x811c9dc5).toString(36), (0xe40c292c).toString(36), (0xbf9cf968).toString(36)]);
  expect(shortHash("x".repeat(20000))).toMatch(/^[0-9a-z]{1,7}$/);
});
