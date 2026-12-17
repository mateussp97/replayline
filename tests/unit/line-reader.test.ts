import { describe, expect, it } from "vitest";
import { readLines } from "@/lib/parser/line-reader";

/** A blob whose stream hands out chunks of a chosen size, to put line breaks anywhere. */
function chunked(text: string, size: number): Blob {
  const bytes = new TextEncoder().encode(text);
  const blob = new Blob([bytes]);
  blob.stream = () => new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  }) as ReturnType<Blob["stream"]>;
  return blob;
}

async function collect(blob: Blob) {
  const lines: { text: string; offset: number; length: number; number: number }[] = [];
  await readLines(blob, (bytes, offset, length, number) => lines.push({ text: new TextDecoder().decode(bytes), offset, length, number }));
  return lines;
}

describe("readLines", () => {
  const text = "first\nsecónd ✓\n\nfourth\r\nlast without a break";

  it.each([1, 2, 3, 7, 16, 1024])("splits the same lines with chunks of %i bytes", async size => {
    const lines = await collect(chunked(text, size));
    expect(lines.map(line => line.text)).toEqual(["first", "secónd ✓", "fourth", "last without a break"]);
    expect(lines.map(line => line.number)).toEqual([1, 2, 4, 5]);
  });

  it.each([1, 5, 1024])("reports byte offsets that read the same line back with chunks of %i bytes", async size => {
    const blob = new Blob([text]);
    for (const line of await collect(chunked(text, size))) {
      expect(await blob.slice(line.offset, line.offset + line.length).text()).toBe(line.text);
    }
  });

  it("stops when it is cancelled", async () => {
    const controller = new AbortController();
    let seen = 0;
    const run = readLines(chunked("a\nb\nc\nd\n", 2), () => { seen += 1; controller.abort(); }, { signal: controller.signal });
    await expect(run).rejects.toThrow();
    expect(seen).toBe(1);
  });

  it("reads an empty file without lines", async () => {
    expect(await collect(new Blob([""]))).toEqual([]);
  });
});
