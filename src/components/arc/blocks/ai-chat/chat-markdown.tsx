/*
 * Arc Pro. Copyright (c) Elia Kuratli, https://uiarc.dev. Licensed source, not covered by this project's MIT license.
 * Trimmed for Replayline: citations and streaming removed.
 */
"use client";

import { memo } from "react";
import type { ReactNode } from "react";
import { CopyButton } from "../../copy-button/copy-button";
import styles from "./chat.module.css";

/** A small markdown reader for chat answers: paragraphs, lists, short headings, fenced code, **bold** and `inline code`. */

type Run = { text: string; start: number; strong: boolean; code: boolean };
type Segment = Run;
export type Block =
  | { kind: "p" | "h"; start: number; segments: Segment[] }
  | { kind: "ol" | "ul"; start: number; first: number; items: { start: number; segments: Segment[] }[] }
  | { kind: "code"; start: number; lang: string; code: string; codeStart: number; closed: boolean };

function inline(line: string, offset: number, into: Segment[]) {
  let strong = false, code = false, buffer = "", bufferStart = offset;
  const flush = (next: number) => {
    if (buffer) into.push({ text: buffer, start: bufferStart, strong, code });
    buffer = "";
    bufferStart = next;
  };
  for (let i = 0; i < line.length;) {
    if (!code && line.startsWith("**", i)) { flush(offset + i + 2); strong = !strong; i += 2; continue; }
    if (line[i] === "`") { flush(offset + i + 1); code = !code; i += 1; continue; }
    if (!buffer) bufferStart = offset + i;
    buffer += line[i];
    i += 1;
  }
  flush(offset + line.length);
}

const LIST = /^(\s*)(\d+\.|[-*])\s+/;
const HEADING = /^#{1,4}\s+/;
const FENCE = /^\s*```/;

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.split("\n");
  const offsets: number[] = [];
  lines.reduce((at, line) => { offsets.push(at); return at + line.length + 1; }, 0);
  let paragraph: Extract<Block, { kind: "p" | "h" }> | null = null;
  let list: Extract<Block, { kind: "ol" | "ul" }> | null = null;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i], at = offsets[i];
    if (FENCE.test(line)) {
      paragraph = null; list = null;
      const lang = line.trim().slice(3).trim();
      const body: string[] = [];
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== "```") body.push(lines[j++]);
      blocks.push({ kind: "code", start: at, lang, code: body.join("\n"), codeStart: offsets[i + 1] ?? source.length, closed: j < lines.length });
      i = j + 1;
      continue;
    }
    if (!line.trim()) { paragraph = null; list = null; i += 1; continue; }
    const item = LIST.exec(line);
    if (item) {
      paragraph = null;
      const kind = item[2].endsWith(".") ? "ol" : "ul";
      if (!list || list.kind !== kind) { list = { kind, start: at, first: kind === "ol" ? parseInt(item[2], 10) : 1, items: [] }; blocks.push(list); }
      const segments: Segment[] = [];
      inline(line.slice(item[0].length), at + item[0].length, segments);
      list.items.push({ start: at, segments });
      i += 1;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      list = null;
      paragraph = { kind: "h", start: at, segments: [] };
      inline(line.slice(heading[0].length), at + heading[0].length, paragraph.segments);
      blocks.push(paragraph);
      paragraph = null;
      i += 1;
      continue;
    }
    // A plain line after a list item continues that item; otherwise it continues or opens a paragraph.
    const target = list ? list.items[list.items.length - 1].segments : paragraph?.segments;
    if (target) {
      target.push({ text: " ", start: at - 1, strong: false, code: false });
      inline(line.trim(), at + (line.length - line.trimStart().length), target);
    } else {
      paragraph = { kind: "p", start: at, segments: [] };
      inline(line, at, paragraph.segments);
      blocks.push(paragraph);
    }
    i += 1;
  }
  return blocks;
}

/* Rendering ------------------------------------------------------------------------------------------------------- */

const SQL = /\b(SELECT|FROM|WHERE|AND|OR|NOT|NULL|IS|ALTER|TABLE|ADD|COLUMN|CONSTRAINT|CHECK|VALID|VALIDATE|SET|DROP|UPDATE|INSERT|INTO|VALUES|CREATE|INDEX|CONCURRENTLY|ON|AS|IN|BEGIN|COMMIT|text|bigint|integer|count|now)\b|('[^']*')|(\$\d+|\b\d[\d_]*\b)|(--.*$)/gm;

/** A light pass that tints keywords, strings and numbers. It runs per piece, and pieces always end between words. */
function highlight(value: string): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of value.matchAll(SQL)) {
    const at = match.index ?? 0;
    if (at > last) out.push(value.slice(last, at));
    const tone = match[1] ? styles.tokKeyword : match[2] ? styles.tokString : match[3] ? styles.tokNumber : styles.tokComment;
    out.push(<span key={at} className={tone}>{match[0]}</span>);
    last = at + match[0].length;
  }
  if (last < value.length) out.push(value.slice(last));
  return out.length === 1 ? out[0] : out;
}

function Segments({ segments }: { segments: Segment[] }) {
  return segments.map(segment => {
    if (segment.code) return <code key={segment.start} className={styles.inlineCode}>{segment.text}</code>;
    if (segment.strong) return <strong key={segment.start} className={styles.strong}>{segment.text}</strong>;
    return <span key={segment.start}>{segment.text}</span>;
  });
}

function CodeBlock({ block }: { block: Extract<Block, { kind: "code" }> }) {
  return <div className={styles.codeBlock}>
    <div className={styles.codeHead}>
      <span className={styles.codeLang}>{block.lang || "code"}</span>
      <CopyButton value={block.code} label="Copy" variant="plain" className={styles.codeCopy} disabled={!block.closed} />
    </div>
    <pre className={styles.codePre} tabIndex={0}><code>{block.lang === "sql" ? highlight(block.code) : block.code}</code></pre>
  </div>;
}

export const Markdown = memo(function Markdown({ source }: { source: string }) {
  return <div className={styles.markdown}>
    {parseMarkdown(source).map(block => {
      if (block.kind === "code") return <CodeBlock key={`code${block.start}`} block={block} />;
      if (!("items" in block)) return block.kind === "h"
        ? <h3 key={`h${block.start}`} className={styles.heading}><Segments segments={block.segments} /></h3>
        : <p key={`p${block.start}`} className={styles.paragraph}><Segments segments={block.segments} /></p>;
      const items = block.items.map(item => <li key={item.start}><Segments segments={item.segments} /></li>);
      return block.kind === "ol"
        ? <ol key={`ol${block.start}`} className={styles.list} start={block.first !== 1 ? block.first : undefined}>{items}</ol>
        : <ul key={`ul${block.start}`} className={styles.list}>{items}</ul>;
    })}
  </div>;
});
