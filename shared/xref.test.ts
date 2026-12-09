import { expect, test } from "bun:test";
import { followed, xrefOf } from "./xref";

test("only an external's well-formed link counts (#380)", () => {
  expect(xrefOf({ type: "ext", xref: { plan: "p1", item: "t1" } })).toEqual({ plan: "p1", item: "t1" });
  for (const i of [{ type: "task", xref: { plan: "p1", item: "t1" } }, { type: "ext", xref: { plan: "p1" } }, { type: "ext", xref: { plan: "a b", item: "t1" } }, { type: "ext" }])
    expect(xrefOf(i)).toBeNull();
});

test("an external takes the followed item's status and dates", () => {
  expect(["todo", "doing", "blocked", "done"].map(status => followed({ type: "task", status }).status)).toEqual(["pending", "committed", "blocked", "delivered"]);
  expect(followed({ type: "ms", status: "done", due: "2030-01-02" })).toEqual({ status: "delivered", due: "2030-01-02", doneOn: "" });
  expect(followed({ type: "ext", status: "atrisk", due: 5 })).toEqual({ status: "atrisk", due: "", doneOn: "" });
});
