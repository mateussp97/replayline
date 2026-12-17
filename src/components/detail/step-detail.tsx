"use client";

import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Markdown } from "@/components/arc/blocks/ai-chat/chat-markdown";
import { JsonViewer } from "@/components/arc/json-viewer/json-viewer";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/arc/tabs/tabs";
import { Tooltip } from "@/components/arc/tooltip/tooltip";
import { useSession } from "@/components/session/use-session";
import { StepIcon } from "@/components/timeline/step-icon";
import { formatCount, formatDuration, formatMoment } from "@/lib/format/format";
import { toolLabel } from "@/lib/parser/describe-tool";
import { sessionStore, type Selection } from "@/lib/session/session-store";
import type { Step, StepDetail } from "@/lib/session/session-types";
import { ConversationView } from "./conversation-view";
import { DiffView } from "./diff-view";
import { TextBlockView } from "./text-block-view";
import styles from "./step-detail.module.css";

interface DetailTab {
  id: string;
  label: string;
  content: ReactNode;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Inputs with one long text read better as text than as an escaped JSON string. */
function InputView({ input }: { input: unknown }) {
  if (!isPlainObject(input) || Object.keys(input).length === 0) return <p className={styles.quiet}>This call has no input.</p>;
  const command = typeof input.command === "string" ? input.command : null;
  const rest = Object.fromEntries(Object.entries(input).filter(([key]) => key !== "command"));
  return (
    <div className={styles.stack}>
      {command !== null && <TextBlockView label="Command" block={{ text: command, fullLength: command.length }} />}
      {Object.keys(rest).length > 0 && <JsonViewer data={rest} rootName="input" defaultExpandDepth={2} searchable={false} label="Input" />}
    </div>
  );
}

function tabsFor(step: Step, detail: StepDetail): DetailTab[] {
  const tabs: DetailTab[] = [];
  if (detail.diffs.length) tabs.push({ id: "diff", label: "Diff", content: <DiffView diffs={detail.diffs} /> });
  if (detail.text) {
    const prose = step.kind === "reply" || step.kind === "prompt";
    tabs.push({ id: "message", label: step.kind === "thinking" ? "Thinking" : "Message", content: prose ? <div className={styles.prose}><Markdown source={detail.text.text} /></div> : <TextBlockView label="Text" block={detail.text} /> });
  } else if (step.kind === "thinking") {
    tabs.push({ id: "message", label: "Thinking", content: <p className={styles.quiet}>Claude Code did not save the text of this thinking, only that it happened.</p> });
  }
  if (step.kind === "tool") {
    const output = detail.output
      ? <TextBlockView label="Result" block={detail.output} tone={step.status === "error" ? "danger" : undefined} />
      : <p className={styles.quiet}>The session has no result for this call. It was still running, or it was interrupted.</p>;
    tabs.push({ id: "result", label: "Result", content: <div className={styles.stack}>{detail.images.map((image, index) => (
      // The image comes from the session file as data, so there is nothing for an image service to optimize.
      // eslint-disable-next-line @next/next/no-img-element
      <img key={index} className={styles.image} src={image} alt={`Image ${index + 1} in this result`} />
    ))}{output}</div> });
    if (detail.input !== undefined) tabs.push({ id: "input", label: "Input", content: <InputView input={detail.input} /> });
  }
  if (detail.conversation) tabs.push({ id: "conversation", label: "Conversation", content: <ConversationView turn={detail.conversation} /> });
  tabs.push({ id: "raw", label: "Raw", content: <TextBlockView label="Raw lines" block={detail.raw} /> });
  // After a failure the result is the first thing to read, even for an edit.
  return step.status === "error" ? tabs.sort((a, b) => Number(b.id === "result") - Number(a.id === "result")) : tabs;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className={styles.fact}><dt>{label}</dt><dd>{children}</dd></div>;
}

interface StepDetailPaneProps {
  selection: Selection;
  step: Step;
  onMove: (direction: 1 | -1) => void;
  onClose: () => void;
  ref?: Ref<HTMLHeadingElement>;
}

export function StepDetailPane({ selection, step, onMove, onClose, ref }: StepDetailPaneProps) {
  const mask = useSession(state => state.mask);
  const [loaded, setLoaded] = useState<{ key: string; detail: StepDetail | null } | null>(null);
  const [wanted, setWanted] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const { laneId, id } = selection;
  // A result that arrives while the step is open changes its status, and the detail has to be read again.
  const key = `${laneId}:${id}:${mask}:${step.status}`;

  useEffect(() => {
    let current = true;
    void sessionStore.readDetail({ laneId, id }).then(detail => { if (current) setLoaded({ key, detail }); });
    return () => { current = false; };
  }, [laneId, id, key]);
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [laneId, id]);

  // Turning masking on must not leave the old text on screen while the masked one is read.
  const detail = loaded?.key === key ? loaded.detail : null;
  const pending = loaded?.key !== key;
  const tabs = detail ? tabsFor(step, detail) : [];
  const active = tabs.some(tab => tab.id === wanted) ? (wanted ?? "") : (tabs[0]?.id ?? "");

  return (
    <section className={styles.pane} aria-labelledby="step-heading">
      <header className={styles.header}>
        <span className={styles.icon} data-status={step.status}><StepIcon step={step} size={16} /></span>
        <h2 id="step-heading" ref={ref} tabIndex={-1} className={styles.heading}>
          {toolLabel(step.name)}
          {step.statusNote && <span className={styles.statusNote} data-status={step.status}>{step.statusNote}</span>}
        </h2>
        <div className={styles.nav}>
          <Tooltip content="Previous step" side="bottom"><button type="button" className={styles.navButton} aria-label="Previous step" onClick={() => onMove(-1)}><ArrowUp size={16} strokeWidth={1.75} aria-hidden="true" /></button></Tooltip>
          <Tooltip content="Next step" side="bottom"><button type="button" className={styles.navButton} aria-label="Next step" onClick={() => onMove(1)}><ArrowDown size={16} strokeWidth={1.75} aria-hidden="true" /></button></Tooltip>
          <Tooltip content="Back to the overview" side="bottom"><button type="button" className={styles.navButton} aria-label="Back to the overview" onClick={onClose}><X size={16} strokeWidth={1.75} aria-hidden="true" /></button></Tooltip>
        </div>
      </header>
      <div ref={scroller} className={styles.scroller}>
        {step.title && step.kind === "tool" && <p className={styles.summary}>{step.title}</p>}
        <dl className={styles.facts}>
          {step.startedAt !== null && <Fact label="Started">{formatMoment(step.startedAt)}</Fact>}
          {step.durationMs !== null && <Fact label="Took">{formatDuration(step.durationMs)}</Fact>}
          {detail?.model && <Fact label="Model">{detail.model}</Fact>}
          {detail?.usage && <Fact label="Output">{formatCount(detail.usage.output)} tokens</Fact>}
          {detail?.usage && <Fact label="Context read">{formatCount(detail.usage.cacheRead + detail.usage.input)} tokens</Fact>}
          {detail && <Fact label="Line">{detail.line.toLocaleString("en-US")}</Fact>}
        </dl>
        {pending && <Skeleton lines={6} label="Reading the step" />}
        {!pending && !detail && <p className={styles.quiet}>This step could not be read from the file again. If the file changed or moved, open it again.</p>}
        {detail && (
          <Tabs value={active} onValueChange={setWanted} className={styles.tabs}>
            <TabsList aria-label="Parts of this step">{tabs.map(tab => <TabsTrigger key={tab.id} value={tab.id}>{tab.label}</TabsTrigger>)}</TabsList>
            {tabs.map(tab => <TabsContent key={tab.id} value={tab.id}>{tab.content}</TabsContent>)}
          </Tabs>
        )}
      </div>
    </section>
  );
}
