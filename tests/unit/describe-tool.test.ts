import { describe, expect, it } from "vitest";
import { describeToolInput, inputText, snippetAround, toolLabel } from "@/lib/parser/describe-tool";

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
