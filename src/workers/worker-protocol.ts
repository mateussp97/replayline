import type { ActivityData, Lane, SearchHit, SessionSummary, Step, StepDetail, StepPatch } from "@/lib/session/session-types";

export interface LaneFile {
  id: string;
  runId: string | null;
  file: Blob;
  meta: Blob | null;
}

export interface SessionFiles {
  name: string;
  main: Blob;
  lanes: LaneFile[];
  /** One journal per workflow run. It names the agents of that run. */
  journals: Blob[];
}

export type ToWorker =
  | { type: "open"; files: SessionFiles; mask: boolean }
  | { type: "cancel" }
  | { type: "open-lane"; laneId: string }
  | { type: "mask"; mask: boolean }
  | { type: "detail"; requestId: number; laneId: string; id: number }
  | { type: "search"; requestId: number; query: string };

export type FromWorker =
  | { type: "progress"; readBytes: number; totalBytes: number; stage: "main" | "lanes" }
  | { type: "steps"; laneId: string; steps: Step[]; patches: StepPatch[]; complete: boolean }
  | { type: "lanes"; lanes: Lane[] }
  | { type: "summary"; summary: SessionSummary; activity: ActivityData }
  | { type: "main-done" }
  | { type: "done" }
  | { type: "failed"; message: string }
  | { type: "detail"; requestId: number; detail: StepDetail | null }
  | { type: "search"; requestId: number; hits: SearchHit[]; complete: boolean };
