/*
 * Arc Pro. Copyright (c) Elia Kuratli, https://uiarc.dev. Licensed source, not covered by this project's MIT license.
 * Trimmed for Replayline to the types the reading parts use.
 */
import type { ComponentType, SVGProps } from "react";

export type MarkProps = SVGProps<SVGSVGElement> & { title?: string };
export type ChatMark = ComponentType<MarkProps>;

export interface ChatModel {
  id: string;
  name: string;
  mark: ChatMark;
  /** Brand color for a mono mark. */
  color?: string;
}

export interface ChatTool {
  id: string;
  /** Done label, such as "Searched the web". */
  name: string;
  /** Running label, such as "Searching the web". */
  activeName?: string;
  status: "running" | "done" | "error";
  /** Short result after the name. */
  summary?: string;
  /** What the tool ran, shown in mono. */
  input?: string[];
  output?: string;
  icon?: "search" | "database" | "code" | "file";
  mark?: ChatMark;
  color?: string;
}
