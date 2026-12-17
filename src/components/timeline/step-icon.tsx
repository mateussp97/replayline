import { createElement } from "react";
import {
  Bell, BookOpen, Bot, Braces, Brain, CircleAlert, FilePlus, FileText, Flag, Globe, Layers, ListChecks, MessageCircleQuestion,
  MessageSquare, NotebookPen, Pencil, Plug, Search, SquareTerminal, User, Workflow, Wrench, type LucideIcon,
} from "lucide-react";
import type { Step } from "@/lib/session/session-types";

const TOOL_ICONS: Record<string, LucideIcon> = {
  Bash: SquareTerminal, BashOutput: SquareTerminal, KillShell: SquareTerminal,
  Read: FileText, Write: FilePlus, Edit: Pencil, MultiEdit: Pencil, NotebookEdit: NotebookPen,
  Grep: Search, Glob: Search, ToolSearch: Search,
  WebFetch: Globe, WebSearch: Globe, web_search: Globe,
  Agent: Bot, Task: Bot, Workflow, Skill: BookOpen,
  TodoWrite: ListChecks, TaskCreate: ListChecks, TaskUpdate: ListChecks, TaskList: ListChecks,
  AskUserQuestion: MessageCircleQuestion,
};

const KIND_ICONS: Record<Exclude<Step["kind"], "tool">, LucideIcon> = {
  prompt: User, reply: MessageSquare, thinking: Brain, event: Bell, marker: Flag, context: Layers, raw: Braces,
};

function iconFor(step: Pick<Step, "kind" | "name" | "status">): LucideIcon {
  if (step.kind === "marker" && step.status === "error") return CircleAlert;
  if (step.kind !== "tool") return KIND_ICONS[step.kind];
  return TOOL_ICONS[step.name] ?? (step.name.startsWith("mcp__") ? Plug : Wrench);
}

export function StepIcon({ step, size = 14 }: { step: Pick<Step, "kind" | "name" | "status">; size?: number }) {
  return createElement(iconFor(step), { size, strokeWidth: 1.75, "aria-hidden": true });
}
