// Links typed into text (#353, decision 114), as both sides read them: the page draws them as chips
// (web/src/model/textLinks.ts), the server writes them out as words where there is no plan to look them up in.

/** `[[item:<id>]]`, `[[dec:<id>]]`, `[[raid:<id>]]`. Global, for matchAll() and replace(); test with a copy
 * (`new RegExp(LINK_RE.source)`), since a global pattern remembers where it stopped. */
export const LINK_RE = /\[\[(item|dec|raid):([\w-]{1,64})\]\]/g;

/** What stands in for a link whose target was deleted. */
export const GONE: Record<"item" | "dec" | "raid", string> = { item: "item gone", dec: "decision gone", raid: "risk or issue gone" };
