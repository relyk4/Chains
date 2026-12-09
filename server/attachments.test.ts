import { describe, expect, test } from "bun:test";
import { disposition, fileName } from "./attachments";

describe("attachments", () => {
  test("a stored name is the last path part, without control characters, at most 200 characters", () => {
    expect(["C:\\temp\\Spec <v2> é.html", "/etc/passwd", " a\u0000b\u001f.txt ", "x".repeat(250)].map(fileName)).toEqual(["Spec <v2> é.html", "passwd", "ab.txt", "x".repeat(200)]);
    for (const bad of ["", "  ", ".", "..", "dir/", "a/..", 42, null]) expect(fileName(bad)).toBeNull();
  });
  test("a download is always an attachment, with an ASCII fallback and the real name encoded", () => {
    expect(disposition('Spec "v2" é.html')).toBe("attachment; filename=\"Spec _v2_ _.html\"; filename*=UTF-8''Spec%20%22v2%22%20%C3%A9.html");
  });
});
