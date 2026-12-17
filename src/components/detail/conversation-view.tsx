"use client";

import { Markdown } from "@/components/arc/blocks/ai-chat/chat-markdown";
import { ReplyHead, Tools, useReduced } from "@/components/arc/blocks/ai-chat/chat-parts";
import type { ChatModel, ChatTool } from "@/components/arc/blocks/ai-chat/chat-types";
import { ClaudeMark } from "@/components/arc/blocks/ai-chat/ai-chat-marks";
import chat from "@/components/arc/blocks/ai-chat/chat.module.css";
import { plural } from "@/lib/format/format";
import { toolLabel } from "@/lib/parser/describe-tool";
import type { ConversationTurn } from "@/lib/session/session-types";
import styles from "./step-detail.module.css";

const FILE_TOOLS = new Set(["Read", "Write", "Edit", "MultiEdit", "NotebookEdit"]);
const SEARCH_TOOLS = new Set(["Grep", "Glob", "WebSearch", "WebFetch", "ToolSearch"]);

const iconOf = (name: string): ChatTool["icon"] => (FILE_TOOLS.has(name) ? "file" : SEARCH_TOOLS.has(name) ? "search" : "code");

/** The exchange a step belongs to: what was asked, what ran around it, and what the agent answered. */
export function ConversationView({ turn }: { turn: ConversationTurn }) {
  const reduced = useReduced();
  const model: ChatModel = { id: turn.model ?? "unknown", name: turn.model ?? "Agent", mark: ClaudeMark, color: "#D97757" };
  const tools = turn.tools.map((tool): ChatTool => ({
    id: String(tool.id),
    name: tool.current ? `${toolLabel(tool.name)} (this step)` : toolLabel(tool.name),
    status: tool.status === "error" || tool.status === "denied" ? "error" : "done",
    input: tool.summary ? [tool.summary] : undefined,
    output: tool.output.split("\n").find(line => line.trim())?.slice(0, 160),
    icon: iconOf(tool.name),
  }));
  return (
    <div className={`${chat.root} ${styles.chat}`}>
      {turn.prompt && <div className={chat.userRow}><div className={chat.bubble}><p className={chat.bubbleText}>{turn.prompt}</p></div></div>}
      <div className={chat.reply}>
        <ReplyHead model={model} reasoning={turn.thinking} thinking={false} reduced={reduced} />
        {tools.length > 0 && <Tools tools={tools} reduced={reduced} />}
        {turn.hiddenTools > 0 && <p className={styles.quiet}>{plural(turn.hiddenTools, "more call")} in this turn. The timeline has all of them.</p>}
        {turn.reply ? <Markdown source={turn.reply} /> : <p className={styles.quiet}>The agent did not write a reply in this turn.</p>}
      </div>
    </div>
  );
}
