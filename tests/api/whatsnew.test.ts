// WhatsNewTest: what each person has read of What's new (#988): their own, and it only grows.
import { describe, expect, test } from "bun:test";
import { demoServer, inOrder, MO, SAM, type Json } from "./helpers";

describe("WhatsNewTest", () => {
  const { call, as } = demoServer(), url = "/api/whatsnew";

  inOrder({
    async test_1_it_only_grows() {
      expect(await as(SAM, "GET", url)).toEqual({ start: null, seen: [] });
      expect(await as(SAM, "POST", url, { start: 7 })).toEqual({ start: 7, seen: [] });
      expect(await as(SAM, "POST", url, { seen: ["grid-paste", "grid-paste"] })).toEqual({ start: 7, seen: ["grid-paste"] });
      // a computer that is behind neither brings back what was read nor moves the start on
      expect(await as(SAM, "POST", url, { start: 9, seen: ["item-page"] })).toEqual({ start: 7, seen: ["grid-paste", "item-page"] });
      expect(await as(SAM, "POST", url, { start: 2, seen: [] })).toEqual({ start: 2, seen: ["grid-paste", "item-page"] });
      expect(await as(SAM, "GET", url)).toEqual({ start: 2, seen: ["grid-paste", "item-page"] });
    },

    async test_2_each_person_has_their_own() {
      expect(await as(MO, "GET", url)).toEqual({ start: null, seen: [] });
    },

    async test_3_what_it_refuses() {
      const bad: [number, Json] = [400, { error: "start must be a whole number up to 500 and seen a list of entry ids" }];
      for (const b of [{ start: -1 }, { start: 1.5 }, { start: 501 }, { start: "1" }, { seen: "x" }, { seen: ["<b>"] }, { seen: [1] }, { seen: Array(501).fill("a") }]) expect(await call(SAM, "POST", url, b)).toEqual(bad);
      expect(await call(SAM, "PUT", url, {})).toEqual([404, { error: "Unknown endpoint" }]);
      expect(await call(SAM, "GET", url + "/x")).toEqual([404, { error: "Unknown endpoint" }]);
    },
  }, test);
});
