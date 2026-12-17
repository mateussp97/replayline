import manifest from "../../../public/samples/manifest.json";
import { groupSessions } from "./collect-files";
import type { SampleId } from "./sample-catalog";
import type { SessionFiles } from "@/workers/worker-protocol";

export const isSampleId = (value: string | null): value is SampleId => value !== null && value in manifest;

/** Samples are static files of this site. They go through the same path as a dropped folder. */
export async function loadSample(id: SampleId): Promise<SessionFiles> {
  const found = await Promise.all(manifest[id].map(async path => {
    const response = await fetch(`/samples/${id}/${path}`);
    if (!response.ok) throw new Error(`The sample could not be loaded (${response.status}).`);
    return { path, file: new File([await response.blob()], path.slice(path.lastIndexOf("/") + 1)) };
  }));
  const choice = groupSessions(found)[0];
  if (!choice) throw new Error("The sample has no session in it.");
  return choice.files;
}
