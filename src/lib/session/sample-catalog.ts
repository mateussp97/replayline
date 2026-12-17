export type SampleId = "bug-fix" | "failed-deploy" | "parallel-agents";

export interface Sample {
  id: SampleId;
  name: string;
  description: string;
}

export const SAMPLES: Sample[] = [
  { id: "bug-fix", name: "Bug fix", description: "A failing test, its fix and a passing run." },
  { id: "failed-deploy", name: "Failed deploy", description: "Five errors, a refused command and a recovery." },
  { id: "parallel-agents", name: "Parallel subagents", description: "Ten subagents working side by side." },
];
