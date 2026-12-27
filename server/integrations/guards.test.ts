import { describe, expect, test } from "bun:test";
import { allow, gitAllowed, gitEntry, gitKeyOk, gitPath, refKey, refScope } from "./common";
import { IntError } from "./http";
import { Jira, jql } from "./jira";

const cfg = (a: string) => ({ allow: a });

describe("Jira JQL inside the allow-list", () => {
  test("wraps the editor's JQL and keeps ORDER BY at the end", () => {
    expect(jql(cfg("plat, ini"), "status = Done ORDER BY rank, created DESC")).toEqual([
      "project in (PLAT, INI) AND (status = Done) ORDER BY rank, created DESC", new Set(["PLAT", "INI"])]);
    expect(jql(cfg("PLAT"), "  ")[0]).toBe("project in (PLAT)");
    expect(jql(cfg("PLAT"), "order by rank")[0]).toBe("project in (PLAT) order by rank");
  });

  test("brackets that would step out of the wrapper are refused, quotes and escapes counted", () => {
    for (const bad of ["x) OR (project = SECRET", 'summary ~ "a) OR (b', "(a", "a)", "summary ~ 'x"]) {
      expect(() => jql(cfg("PLAT"), bad)).toThrow(IntError);
    }
    expect(jql(cfg("PLAT"), 'summary ~ "a ) b" AND (x = 1)')[0]).toBe('project in (PLAT) AND (summary ~ "a ) b" AND (x = 1))');
    expect(jql(cfg("PLAT"), 'summary ~ "say \\" )"')[0]).toBe('project in (PLAT) AND (summary ~ "say \\" )")');
  });

  test("needs an allow-list of project keys", () => {
    expect(() => jql(cfg(""), "x = 1")).toThrow("No projects are allowed for Jira yet");
    expect(() => jql(cfg("acme/shop"), "x = 1")).toThrow("Allowed Jira projects must be project keys");
    expect(allow(cfg(" PLAT,, OPS \n INI "))).toEqual(["PLAT", "OPS", "INI"]);
  });

  test("a push key must be a Jira key in a project allowed now", () => {
    expect(Jira.key_ok(cfg("PLAT"), "plat-12")).toBe(true);
    expect(Jira.key_ok(cfg("PLAT"), "OPS-1")).toBe(false);
    expect(Jira.key_ok(cfg("PLAT"), "PLAT-x")).toBe(false);
  });
});

describe("git paths and keys stay inside the allow-list", () => {
  const what: [string, string] = ["repository", "owner/repo"];

  test("paths are word segments, never . or .., nothing URL-special", () => {
    expect(gitPath("/acme/shop/", what)).toBe("acme/shop");
    for (const bad of ["acme", "acme/../shop", "acme/./web", "acme/web?x=1", "acme/web#1", "acme%2Fshop/x", "acme//shop"]) {
      expect(() => gitPath(bad, what)).toThrow(IntError);
    }
    expect(refScope("acme/shop  milestone: v1.0 ", what)).toEqual(["acme/shop", "v1.0"]);
  });

  test("an allowed entry is an exact repository or a whole owner, case-insensitive, never a name prefix", () => {
    expect(gitAllowed(cfg("ACME"), "acme/shop", "GitHub")).toBe("acme/shop");
    expect(gitAllowed(cfg("acme/shop/"), "acme/shop", "GitHub")).toBe("acme/shop");
    expect(() => gitAllowed(cfg("acm"), "acme/shop", "GitHub")).toThrow("is not in the repositories an admin allowed");
    expect(() => gitAllowed(cfg("acme/web"), "acme/shop", "GitHub")).toThrow(IntError);
  });

  test("an allow-list entry that can match nothing is told apart", () => {
    for (const ok of ["acme", "acme/shop", "/acme/shop/", "acme/tools/cli", "acme-labs/x_1.y"]) expect([ok, gitEntry(ok)]).toEqual([ok, true]);
    for (const bad of ["acme/../x", ".", "..", "acme/shop?x", "acme/shop#1", "acme%2Fshop", "<script>", "acme//shop", "/", "x".repeat(400)]) expect([bad, gitEntry(bad)]).toEqual([bad, false]);
    expect([gitEntry("acme/tools/cli", 2), Jira.entry_ok("plat"), Jira.entry_ok("acme/shop")]).toEqual([false, true, false]);
  });

  test("issue keys", () => {
    expect(refKey("group/sub/project#12")).toEqual(["group/sub/project", "12"]);
    expect(refKey("group/../project#12")).toBeNull();
    expect(refKey("project#12")).toBeNull();
    expect(refKey("g/p#1234567890")).toBeNull();
    expect(gitKeyOk(cfg("acme"), "acme/shop#2")).toBe(true);
    expect(gitKeyOk(cfg("other"), "acme/shop#2")).toBe(false);
  });
});
