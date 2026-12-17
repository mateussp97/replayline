import type { DiffHunk, DiffLine, FileDiff } from "@/lib/session/session-types";

const CONTEXT_LINES = 3;
/** Past this many cells the middle of the diff is shown as removed, then added, instead of compared line by line. */
const MAX_CELLS = 4_000_000;

const splitLines = (text: string): string[] => {
  if (!text) return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
};

/** Compares two texts by line with a longest common subsequence, after trimming what they share at both ends. */
export function diffLines(oldText: string, newText: string): DiffLine[] {
  const before = splitLines(oldText);
  const after = splitLines(newText);
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head += 1;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;

  const lines: DiffLine[] = [];
  const keep = (i: number, j: number) => lines.push({ kind: "context", text: before[i] ?? "", oldNumber: i + 1, newNumber: j + 1 });
  const remove = (i: number) => lines.push({ kind: "removed", text: before[i] ?? "", oldNumber: i + 1, newNumber: null });
  const insert = (j: number) => lines.push({ kind: "added", text: after[j] ?? "", oldNumber: null, newNumber: j + 1 });

  for (let i = 0; i < head; i += 1) keep(i, i);
  const rows = before.length - head - tail;
  const columns = after.length - head - tail;
  if (rows * columns > MAX_CELLS) {
    for (let i = 0; i < rows; i += 1) remove(head + i);
    for (let j = 0; j < columns; j += 1) insert(head + j);
  } else {
    const width = columns + 1;
    const table = new Uint32Array((rows + 1) * width);
    for (let i = rows - 1; i >= 0; i -= 1) {
      for (let j = columns - 1; j >= 0; j -= 1) {
        table[i * width + j] = before[head + i] === after[head + j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
      }
    }
    let i = 0;
    let j = 0;
    while (i < rows || j < columns) {
      if (i < rows && j < columns && before[head + i] === after[head + j]) {
        keep(head + i, head + j);
        i += 1;
        j += 1;
      } else if (i < rows && (j >= columns || (table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0))) {
        remove(head + i);
        i += 1;
      } else {
        insert(head + j);
        j += 1;
      }
    }
  }
  for (let k = tail; k > 0; k -= 1) keep(before.length - k, after.length - k);
  return lines;
}

/** Keeps three lines around each change and drops the rest. */
export function groupHunks(lines: DiffLine[]): DiffHunk[] {
  const near = new Uint8Array(lines.length);
  lines.forEach((line, index) => {
    if (line.kind === "context") return;
    for (let k = Math.max(0, index - CONTEXT_LINES); k <= Math.min(lines.length - 1, index + CONTEXT_LINES); k += 1) near[k] = 1;
  });
  const hunks: DiffHunk[] = [];
  let current: DiffLine[] = [];
  lines.forEach((line, index) => {
    if (near[index]) current.push(line);
    else if (current.length) {
      hunks.push({ lines: current });
      current = [];
    }
  });
  if (current.length) hunks.push({ lines: current });
  return hunks;
}

function countChanges(hunks: DiffHunk[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const hunk of hunks) {
    for (const line of hunk.lines) {
      if (line.kind === "added") added += 1;
      else if (line.kind === "removed") removed += 1;
    }
  }
  return { added, removed };
}

export function diffFromText(path: string, oldText: string, newText: string, hasFileLines = false): FileDiff {
  const hunks = groupHunks(diffLines(oldText, newText));
  return { path, hunks, ...countChanges(hunks), hasFileLines };
}

export interface PatchHunk {
  oldStart: number;
  newStart: number;
  lines: string[];
}

/** Reads the patch Claude Code saves with an edit, which has the real line numbers of the file. */
export function diffFromPatch(path: string, patch: PatchHunk[]): FileDiff {
  const hunks = patch.map(hunk => {
    let oldNumber = hunk.oldStart;
    let newNumber = hunk.newStart;
    const lines: DiffLine[] = [];
    for (const line of hunk.lines) {
      const text = line.slice(1);
      if (line.startsWith("-")) lines.push({ kind: "removed", text, oldNumber: oldNumber++, newNumber: null });
      else if (line.startsWith("+")) lines.push({ kind: "added", text, oldNumber: null, newNumber: newNumber++ });
      else if (!line.startsWith("\\")) lines.push({ kind: "context", text, oldNumber: oldNumber++, newNumber: newNumber++ });
    }
    return { lines };
  });
  return { path, hunks, ...countChanges(hunks), hasFileLines: true };
}

export interface SideBySideRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

/** Pairs each run of removed lines with the added lines that replaced them. */
export function pairRows(lines: DiffLine[]): SideBySideRow[] {
  const rows: SideBySideRow[] = [];
  let removed: DiffLine[] = [];
  let added: DiffLine[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i += 1) rows.push({ left: removed[i] ?? null, right: added[i] ?? null });
    removed = [];
    added = [];
  };
  for (const line of lines) {
    if (line.kind === "removed") {
      if (added.length) flush();
      removed.push(line);
    } else if (line.kind === "added") added.push(line);
    else {
      flush();
      rows.push({ left: line, right: line });
    }
  }
  flush();
  return rows;
}

export interface TextSpan {
  text: string;
  changed: boolean;
}

/** Marks the middle of a line that changed, between the start and the end both versions share. */
export function changedSpans(text: string, other: string): TextSpan[] {
  const limit = Math.min(text.length, other.length);
  let start = 0;
  while (start < limit && text[start] === other[start]) start += 1;
  let end = 0;
  while (end < limit - start && text[text.length - 1 - end] === other[other.length - 1 - end]) end += 1;
  // Two lines with little in common read better without marks.
  if (start + end < Math.max(text.length, other.length) * 0.3) return [{ text, changed: false }];
  return [
    { text: text.slice(0, start), changed: false },
    { text: text.slice(start, text.length - end), changed: true },
    { text: text.slice(text.length - end), changed: false },
  ].filter(span => span.text);
}
