import { describe, expect, it } from "vitest";
import { changedSpans, diffFromPatch, diffFromText, diffLines, pairRows } from "@/lib/diff/line-diff";

const shape = (oldText: string, newText: string) => diffLines(oldText, newText).map(line => `${{ context: " ", removed: "-", added: "+" }[line.kind]}${line.text}`);

describe("line diff", () => {
  it("finds the smallest change", () => {
    expect(shape("a\nb\nc\n", "a\nx\nc\n")).toEqual([" a", "-b", "+x", " c"]);
    expect(shape("", "a\nb")).toEqual(["+a", "+b"]);
    expect(shape("a\nb", "")).toEqual(["-a", "-b"]);
    expect(shape("same", "same")).toEqual([" same"]);
  });

  it("rebuilds both texts from the diff", () => {
    const before = "one\ntwo\nthree\nfour\nfive\nsix";
    const after = "zero\none\nthree\nfour and a half\nsix\nseven";
    const lines = diffLines(before, after);
    expect(lines.filter(line => line.kind !== "added").map(line => line.text).join("\n")).toBe(before);
    expect(lines.filter(line => line.kind !== "removed").map(line => line.text).join("\n")).toBe(after);
  });

  it("keeps three lines around each change", () => {
    const before = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n");
    const diff = diffFromText("a.ts", before, before.replace("line 5\n", "LINE 5\n").replace("line 30\n", "LINE 30\n"));
    expect(diff).toMatchObject({ added: 2, removed: 2, hasFileLines: false });
    expect(diff.hunks.map(hunk => hunk.lines.length)).toEqual([8, 8]);
  });

  it("reads a saved patch with its file line numbers", () => {
    const diff = diffFromPatch("a.ts", [{ oldStart: 10, newStart: 12, lines: [" keep", "-old", "+new", "+more", "\\ No newline at end of file"] }]);
    expect(diff).toMatchObject({ added: 2, removed: 1, hasFileLines: true });
    expect(diff.hunks[0]?.lines.map(line => [line.oldNumber, line.newNumber])).toEqual([[10, 12], [11, null], [null, 13], [null, 14]]);
  });

  it("pairs removed lines with the lines that replaced them", () => {
    const rows = pairRows(diffLines("a\nb\nc\nd", "a\nB\nc2\nextra\nd"));
    expect(rows.map(row => [row.left?.text ?? null, row.right?.text ?? null])).toEqual([["a", "a"], ["b", "B"], ["c", "c2"], [null, "extra"], ["d", "d"]]);
  });

  it("marks only the part of a line that changed", () => {
    expect(changedSpans("const total = 1;", "const total = 25;")).toEqual([{ text: "const total = ", changed: false }, { text: "1", changed: true }, { text: ";", changed: false }]);
    expect(changedSpans("abc", "xyz")).toEqual([{ text: "abc", changed: false }]);
  });
});
