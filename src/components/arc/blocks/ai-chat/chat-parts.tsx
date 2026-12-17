/*
 * Arc Pro. Copyright (c) Elia Kuratli, https://uiarc.dev. Licensed source, not covered by this project's MIT license.
 * Trimmed for Replayline to the parts that read a conversation: reasoning and tool chips.
 */
"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import { ChevronRight, CircleAlert, Database, FileText, LoaderCircle, Search, SquareTerminal } from "lucide-react";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { Tooltip } from "../../tooltip/tooltip";
import type { ChatModel, ChatTool } from "./chat-types";
import styles from "./chat.module.css";
import { motionTokens } from "../../lib/motion-tokens";

type Bezier = [number, number, number, number];
const EASE: Bezier = [...motionTokens.ease.standard];
/** Critically damped: sizes and folds settle without overshoot. */
export const SETTLE = { ...motionTokens.spring.snappy } as const;
export const FOLD = { ...motionTokens.spring.smooth } as const;

const subscribe = () => () => {};
/** Reduced motion, false during server render so markup matches. */
export function useReduced() {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}

export const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).join(" ");

/* Swaps ------------------------------------------------------------------------------------------------------------ */

/**
 * One minimal crossfade for a label: the old one fades out in 100ms while the new one fades in over 160ms from 2px
 * below. The box follows the measured width on a critically damped spring, so neighbours glide instead of jumping.
 */
export function Swap({ swapKey, children, reduced, className }: { swapKey: string; children: ReactNode; reduced: boolean; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const rest = useRef(0);
  const previous = useRef(swapKey);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node || previous.current === swapKey) return;
    previous.current = swapKey;
    const from = node.style.width ? node.getBoundingClientRect().width : rest.current;
    node.style.width = "";
    const to = node.getBoundingClientRect().width;
    if (reduced || !from || Math.abs(from - to) < 1) return;
    const controls = animate(node, { width: [from, to] }, { ...SETTLE, onComplete: () => { node.style.width = ""; } });
    return () => controls.stop();
  }, [swapKey, reduced]);
  useEffect(() => {
    const node = box.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (!node.style.width) rest.current = node.getBoundingClientRect().width; });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return <span ref={box} className={cx(styles.swap, className)}>
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span key={swapKey} className={styles.swapItem}
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, transition: { duration: reduced ? 0 : motionTokens.duration.instant, ease: EASE } }}
        transition={{ duration: reduced ? 0 : motionTokens.duration.fast, ease: EASE }}>{children}</motion.span>
    </AnimatePresence>
  </span>;
}

/** Icons trade places in a fixed cell with a plain crossfade. */
export function IconSwap({ swapKey, children, reduced, className }: { swapKey: string; children: ReactNode; reduced: boolean; className?: string }) {
  return <span className={cx(styles.iconCell, className)} aria-hidden="true">
    <AnimatePresence initial={false}>
      <motion.span key={swapKey} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduced ? 0 : motionTokens.duration.instant } }}
        transition={{ duration: reduced ? 0 : motionTokens.duration.fast, ease: EASE }}>{children}</motion.span>
    </AnimatePresence>
  </span>;
}

/* Marks -------------------------------------------------------------------------------------------------------- */

export function ModelMark({ model, className }: { model: ChatModel; className?: string }) {
  const Mark = model.mark;
  return <Mark className={cx(styles.mark, className)} style={model.color ? { color: model.color } : undefined} aria-hidden="true" title="" />;
}


/* Reasoning ------------------------------------------------------------------------------------------------------- */

export function ReplyHead({ model, reasoning, thinking, thoughtFor, reduced }: { model: ChatModel; reasoning: string; thinking: boolean; thoughtFor?: number; reduced: boolean }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const label = thinking ? "Thinking" : thoughtFor ? `Thought for ${thoughtFor}s` : reasoning ? "Thought briefly" : model.name;
  const foldable = !!reasoning && !thinking || (thinking && !!reasoning);
  return <div className={styles.reasoning}>
    <div className={styles.replyHead}>
      <Tooltip content={model.name}><span className={styles.replyMark}><ModelMark model={model} /></span></Tooltip>
      <button type="button" className={styles.thoughtButton} aria-expanded={foldable ? open : undefined} aria-controls={open ? panelId : undefined} disabled={!foldable} onClick={() => setOpen(!open)}>
        <Swap swapKey={thinking ? "thinking" : label} reduced={reduced}>{thinking ? <TextShimmer>Thinking</TextShimmer> : label}</Swap>
        <ChevronRight className={styles.thoughtChevron} data-open={open || undefined} data-hidden={!foldable || undefined} size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
    <AnimatePresence initial={false}>
      {open && reasoning && <motion.div key="thoughts" id={panelId} className={styles.clip}
        initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
        transition={reduced ? { duration: 0 } : { height: FOLD, opacity: { duration: motionTokens.duration.fast, ease: EASE } }}>
        <p className={styles.thoughtText}>{reasoning}</p>
      </motion.div>}
    </AnimatePresence>
  </div>;
}

/* Tools ----------------------------------------------------------------------------------------------------------- */

const TOOL_ICON = { search: Search, database: Database, code: SquareTerminal, file: FileText };

function ToolChip({ tool, open, onToggle, detailId, reduced }: { tool: ChatTool; open: boolean; onToggle: () => void; detailId: string; reduced: boolean }) {
  const running = tool.status === "running";
  const Icon = TOOL_ICON[tool.icon ?? "search"];
  const Mark = tool.mark;
  const hasDetail = !running && !!(tool.input?.length || tool.output);
  return <button type="button" className={styles.toolChip} data-status={tool.status} aria-expanded={hasDetail ? open : undefined} aria-controls={open ? detailId : undefined} disabled={!hasDetail} onClick={onToggle}>
    <IconSwap swapKey={tool.status} reduced={reduced} className={styles.toolIcon}>
      {running ? <LoaderCircle className={styles.spin} size={14} strokeWidth={1.75} /> : tool.status === "error" ? <CircleAlert size={14} strokeWidth={1.75} /> : Mark ? <Mark className={styles.mark} style={tool.color ? { color: tool.color } : undefined} title="" /> : <Icon size={14} strokeWidth={1.75} />}
    </IconSwap>
    <Swap swapKey={running ? "running" : `${tool.status}-${tool.name}`} reduced={reduced}>
      {running ? <TextShimmer>{tool.activeName ?? tool.name}</TextShimmer> : <>
        <span className={styles.toolName}>{tool.name}</span>
        {tool.summary && <span className={styles.toolSummary}>{tool.summary}</span>}
      </>}
    </Swap>
  </button>;
}

function ToolDetail({ tool }: { tool: ChatTool }) {
  return <div className={styles.toolDetail}>
    {tool.input?.map(line => <pre key={line} className={styles.toolCode}>{line}</pre>)}
    {tool.output && <p className={styles.toolOutput}><span>Result</span><span className={styles.toolOutputValue}>{tool.output}</span></p>}
  </div>;
}

export function Tools({ tools, reduced }: { tools: ChatTool[]; reduced: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const detailId = useId();
  const detail = tools.find(tool => tool.id === open && tool.status !== "running");
  return <div className={styles.tools}>
    <div className={styles.toolRow}>
      {tools.map(tool => <ToolChip key={tool.id} tool={tool} open={open === tool.id} detailId={detailId} reduced={reduced} onToggle={() => setOpen(open === tool.id ? null : tool.id)} />)}
    </div>
    <AnimatePresence initial={false}>
      {detail && <motion.div key="detail" id={detailId} className={styles.clip}
        initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
        transition={reduced ? { duration: 0 } : { height: FOLD, opacity: { duration: motionTokens.duration.fast, ease: EASE } }}>
        <ToolDetail tool={detail} />
      </motion.div>}
    </AnimatePresence>
  </div>;
}
