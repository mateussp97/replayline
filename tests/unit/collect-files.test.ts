import { describe, expect, it } from "vitest";
import { filesFromDrop } from "@/lib/session/collect-files";

const file = (name: string) => new File(["{}"], name);
const fileEntry = (name: string) => ({ name, isFile: true, isDirectory: false, file: (done: (found: File) => void) => done(file(name)) });

/** A folder that hands out its children two at a time, like a browser does in batches. */
function folderEntry(name: string, children: object[]) {
  const queue = [...children];
  return { name, isFile: false, isDirectory: true, createReader: () => ({ readEntries: (done: (entries: object[]) => void) => done(queue.splice(0, 2)) }) };
}

const drop = (items: object[]) => ({ items }) as unknown as DataTransfer;

describe("filesFromDrop", () => {
  it("reads a file and walks the folder next to it", async () => {
    const folder = folderEntry("one", [folderEntry("subagents", [fileEntry("agent-a.jsonl"), fileEntry("agent-b.jsonl"), fileEntry("agent-a.meta.json")])]);
    const found = await filesFromDrop(drop([
      { kind: "file", webkitGetAsEntry: () => fileEntry("one.jsonl"), getAsFile: () => file("one.jsonl") },
      { kind: "file", webkitGetAsEntry: () => folder, getAsFile: () => null },
      { kind: "string", webkitGetAsEntry: () => null, getAsFile: () => null },
    ]));
    expect(found.map(entry => entry.path).sort()).toEqual(["one.jsonl", "one/subagents/agent-a.jsonl", "one/subagents/agent-a.meta.json", "one/subagents/agent-b.jsonl"]);
  });

  it("reads a file when the browser gives no entry for it", async () => {
    const found = await filesFromDrop(drop([{ kind: "file", webkitGetAsEntry: () => null, getAsFile: () => file("one.jsonl") }]));
    expect(found.map(entry => entry.path)).toEqual(["one.jsonl"]);
  });
});
