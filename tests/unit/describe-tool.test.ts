import { describe, expect, it } from "vitest";
import { describeToolInput, inputText, readableText, snippetAround, toolLabel } from "@/lib/parser/describe-tool";

describe("describeToolInput", () => {
  it.each([
    ["Bash", { command: "pnpm test\n  --run", description: "Run tests" }, "pnpm test --run"],
    ["Read", { file_path: "/home/ana/app/src/a.ts" }, "src/a.ts"],
    ["Grep", { pattern: "todo", path: "/src" }, "todo"],
    ["Agent", { description: "Look around", prompt: "long" }, "Look around"],
    ["mcp__x__y", { odd: 1, other: "value" }, "value"],
    ["Bash", null, ""],
  ])("says what %s did", (tool, input, title) => {
    expect(describeToolInput(tool, input)).toBe(title);
  });
});

describe("text helpers", () => {
  it("shortens the name of a connector tool", () => {
    expect(toolLabel("mcp__linear__create_issue")).toBe("linear: create_issue");
    expect(toolLabel("Bash")).toBe("Bash");
    expect(toolLabel("mcp__1a2b3c4d-04da-521d-bda7-000000000000__update")).toBe("update");
  });

  it("drops the markup that wraps a message, and leaves code inside a sentence alone", () => {
    expect(readableText('<wake reason="mention">\n  <message id="m1">Fix the bug</message>\n</wake>').trim()).toBe("Fix the bug");
    expect(readableText("Render <Button size=\"sm\"> here")).toBe("Render <Button size=\"sm\"> here");
    expect(readableText("<empty />")).toBe("<empty />");
  });

  it("reads an input without JSON escapes", () => {
    expect(inputText({ a: "line \"one\"", b: [{ c: "two" }], d: null })).toBe('line "one"\ntwo');
  });

  it("cuts a snippet at whole words", () => {
    const text = `${"before ".repeat(10)}needle ${"after ".repeat(30)}`;
    const snippet = snippetAround(text, text.indexOf("needle"), 6);
    expect(snippet).toMatch(/^… (?:before )+needle (?:after )+…$/);
    expect(snippetAround("needle", 0, 6)).toBe("needle");
  });
});
