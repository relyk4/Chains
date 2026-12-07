import { describe, expect, test } from "bun:test";
import { adfText, jiraText, wikiText } from "./jiratext";

const t = (text: string, marks?: unknown[]) => ({ type: "text", text, ...(marks ? { marks } : {}) });
const p = (...content: unknown[]) => ({ type: "paragraph", content });
const doc = (...content: unknown[]) => ({ type: "doc", version: 1, content });
const li = (...content: unknown[]) => ({ type: "listItem", content });

describe("adfText", () => {
  test("paragraphs, headings, hard breaks and marks", () => {
    expect(adfText(doc(
      { type: "heading", attrs: { level: 2 }, content: [t("Goal")] },
      p(t("Sign in with "), t("SSO", [{ type: "link", attrs: { href: "https://sso.example.mil" } }]), { type: "hardBreak" }, t("then "), t("done", [{ type: "strong" }])),
      p(t("Run "), t("make", [{ type: "code" }, { type: "link", attrs: { href: "https://x.mil" } }])),
    ))).toBe("## Goal\n\nSign in with [SSO](https://sso.example.mil)\nthen **done**\n\nRun [`make`](https://x.mil)");
  });

  test("lists nest, ordered lists keep their start, code blocks keep their text", () => {
    expect(adfText(doc(
      { type: "bulletList", content: [li(p(t("one")), { type: "bulletList", content: [li(p(t("inner")))] }), li(p(t("two")))] },
      { type: "orderedList", attrs: { order: 3 }, content: [li(p(t("third"))), li(p(t("fourth")))] },
      { type: "codeBlock", attrs: { language: "sql" }, content: [t("select 1;\nselect 2;")] },
    ))).toBe("- one\n  - inner\n- two\n\n3. third\n4. fourth\n\n```sql\nselect 1;\nselect 2;\n```");
  });

  test("quotes, mentions, cards and unknown blocks keep their text; media is dropped", () => {
    expect(adfText(doc(
      { type: "blockquote", content: [p(t("quoted"))] },
      { type: "panel", attrs: { panelType: "info" }, content: [p(t("Ask "), { type: "mention", attrs: { id: "a1", text: "@Priya" } })] },
      { type: "mediaSingle", content: [{ type: "media", attrs: { id: "m" } }] },
      p({ type: "inlineCard", attrs: { url: "https://jira.example.mil/browse/PLAT-1" } }),
    ))).toBe("> quoted\n\nAsk @Priya\n\nhttps://jira.example.mil/browse/PLAT-1");
  });

  test("anything that isn't ADF reads as empty", () => {
    expect([adfText(null), adfText("text"), adfText([1]), adfText(doc())]).toEqual(["", "", "", ""]);
  });
});

describe("wikiText", () => {
  test("headings, lists, links, monospace and code blocks", () => {
    expect(wikiText("h1. Title\r\n* a\n** b\n# first\nSee [the wiki|https://w.mil/x] or [https://w.mil]\nUse {{npm ci}}\n{code:java}\n* not a list\n{code}\nbq. quoted"))
      .toBe("# Title\n- a\n  - b\n1. first\nSee [the wiki](https://w.mil/x) or https://w.mil\nUse `npm ci`\n```java\n* not a list\n```\n> quoted");
  });
  test("plain text passes through, and an open code block is closed", () => {
    expect(wikiText("Just text.\n\nTwo paragraphs.")).toBe("Just text.\n\nTwo paragraphs.");
    expect(wikiText("{noformat}raw")).toBe("```\nraw\n```");
  });
});

describe("jiraText", () => {
  test("options, users and lists by their value; ADF either way; wiki only when asked", () => {
    expect([jiraText({ value: "High" }, false), jiraText({ displayName: "Sam Lee" }, false), jiraText([{ value: "a" }, { value: "b" }], false),
      jiraText(doc(p(t("x"))), true), jiraText("* a", true), jiraText("* a", false), jiraText(null, true), jiraText(3, false)])
      .toEqual(["High", "Sam Lee", "a, b", "x", "- a", "* a", "", "3"]);
  });
});
test("20,000 levels of nesting end in text, not a stack overflow; long names are cut", () => {
  let inl: unknown = t("deep"), blk: unknown = { type: "paragraph", content: [t("deep")] }, arr: unknown = "deep";
  for (let i = 0; i < 20000; i++) { inl = { type: "strong-ish", content: [inl] }; blk = { type: "panel", content: [blk] }; arr = [arr] }
  expect([adfText({ type: "doc", content: [{ type: "paragraph", content: [t("top "), inl] }] }), adfText({ type: "doc", content: [blk] }), jiraText(arr, false)])
    .toEqual(["top", "", ""]);
  expect(jiraText({ value: "x".repeat(500) }, false)).toHaveLength(200);
});
