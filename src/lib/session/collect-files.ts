import type { LaneFile, SessionFiles } from "@/workers/worker-protocol";

/** A file with its path inside whatever was dropped or chosen. */
export interface FoundFile {
  path: string;
  file: File;
}

export interface SessionChoice {
  files: SessionFiles;
  modifiedAt: number;
  size: number;
}

const LANE = /(?:^|\/)([^/]+)\/subagents\/(?:.*\/)?agent-([^/]+)\.jsonl$/;
const LANE_META = /(?:^|\/)([^/]+)\/subagents\/(?:.*\/)?agent-([^/]+)\.meta\.json$/;
const JOURNAL = /(?:^|\/)([^/]+)\/subagents\/workflows\/[^/]+\/journal\.jsonl$/;
const RUN = /\/subagents\/workflows\/([^/]+)\//;

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Sorts loose files into sessions: each main file with the subagents from the folder that shares its name. */
export function groupSessions(found: FoundFile[]): SessionChoice[] {
  const mains: FoundFile[] = [];
  const lanes = new Map<string, LaneFile[]>();
  const metas = new Map<string, Blob>();
  const journals = new Map<string, Blob[]>();
  const push = <T,>(map: Map<string, T[]>, key: string, value: T) => map.set(key, [...(map.get(key) ?? []), value]);

  for (const { path, file } of found) {
    const meta = LANE_META.exec(path);
    if (meta) metas.set(`${meta[1]}/${meta[2]}`, file);
  }
  for (const entry of found) {
    const { path, file } = entry;
    const lane = LANE.exec(path);
    const journal = JOURNAL.exec(path);
    if (lane) {
      const [, session = "", id = ""] = lane;
      push(lanes, session, { id, runId: RUN.exec(path)?.[1] ?? null, file, meta: metas.get(`${session}/${id}`) ?? null });
    } else if (journal) push(journals, journal[1] ?? "", file);
    else if (path.endsWith(".jsonl") && !path.includes("/subagents/")) mains.push(entry);
  }
  return mains
    .map(({ path, file }) => {
      const name = nameOf(path).replace(/\.jsonl$/, "");
      const own = lanes.get(name) ?? [];
      return {
        files: { name, main: file, lanes: own, journals: journals.get(name) ?? [] },
        modifiedAt: file.lastModified,
        size: file.size + own.reduce((sum, lane) => sum + lane.file.size, 0),
      };
    })
    .sort((a, b) => b.modifiedAt - a.modifiedAt);
}

export class FileProblem extends Error {}

/** Says what is wrong with a drop in words the person can act on. */
export function checkChoices(found: FoundFile[], choices: SessionChoice[]): SessionChoice[] {
  if (choices.length > 0) {
    const filled = choices.filter(choice => choice.files.main.size > 0);
    if (filled.length === 0) throw new FileProblem("This session file is empty.");
    return filled;
  }
  if (found.length === 0) throw new FileProblem("This folder has no files in it.");
  if (found.some(({ path }) => LANE.test(path))) throw new FileProblem("This folder only has the subagents. Drop the .jsonl file with the same name together with it.");
  throw new FileProblem("This is not a session. Claude Code saves sessions as .jsonl files.");
}

const readAll = (reader: FileSystemDirectoryReader) => new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
const fileOf = (entry: FileSystemFileEntry) => new Promise<File>((resolve, reject) => entry.file(resolve, reject));

async function walkEntry(entry: FileSystemEntry, path: string, into: FoundFile[]): Promise<void> {
  if (entry.isFile) {
    into.push({ path, file: await fileOf(entry as FileSystemFileEntry) });
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // The browser hands out a folder in batches, and an empty batch means the end.
  for (let batch = await readAll(reader); batch.length > 0; batch = await readAll(reader)) {
    await Promise.all(batch.map(child => walkEntry(child, `${path}/${child.name}`, into)));
  }
}

/**
 * Reads what was dropped. Both the files and the folders must be taken before the first await, or the browser clears them.
 * Files are read directly and only folders go through the entry API, which Safari does not offer for every kind of drop.
 */
export async function filesFromDrop(data: DataTransfer): Promise<FoundFile[]> {
  const found: FoundFile[] = [];
  const folders: FileSystemEntry[] = [];
  for (const item of data.items) {
    if (item.kind !== "file") continue;
    const entry = item.webkitGetAsEntry();
    if (entry?.isDirectory) {
      folders.push(entry);
      continue;
    }
    const file = item.getAsFile();
    if (file) found.push({ path: file.name, file });
  }
  await Promise.all(folders.map(folder => walkEntry(folder, folder.name, found)));
  return found;
}

export const filesFromInput = (files: FileList): FoundFile[] => [...files].map(file => ({ path: file.webkitRelativePath || file.name, file }));

interface DirectoryHandle {
  name: string;
  values(): AsyncIterable<{ kind: "file"; name: string; getFile(): Promise<File> } | ({ kind: "directory" } & DirectoryHandle)>;
}

type DirectoryPicker = (options: { id: string; mode: "read" }) => Promise<DirectoryHandle>;

const pickerOf = (): DirectoryPicker | undefined => (window as Window & { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker?.bind(window);

export const canPickFolder = (): boolean => typeof window !== "undefined" && pickerOf() !== undefined;

async function walkHandle(directory: DirectoryHandle, path: string, into: FoundFile[]): Promise<void> {
  const pending: Promise<void>[] = [];
  for await (const entry of directory.values()) {
    const at = path ? `${path}/${entry.name}` : entry.name;
    if (entry.kind === "directory") pending.push(walkHandle(entry, at, into));
    else if (/\.(?:jsonl|meta\.json)$/.test(entry.name)) pending.push(entry.getFile().then(file => { into.push({ path: at, file }); }));
  }
  await Promise.all(pending);
}

/** Opens the folder picker of Chrome and Edge. Returns null when the person closes it. */
export async function filesFromPicker(): Promise<FoundFile[] | null> {
  const pick = pickerOf();
  if (!pick) return null;
  let directory: DirectoryHandle;
  try {
    directory = await pick({ id: "sessions", mode: "read" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  }
  const found: FoundFile[] = [];
  await walkHandle(directory, "", found);
  return found;
}

/** Claude Code repeats the session title through the file, so the end of it is enough to name a session in a list. */
export async function peekTitle(file: Blob): Promise<string | null> {
  const tail = await file.slice(Math.max(0, file.size - 96_000)).text();
  const last = [...tail.matchAll(/"(?:aiTitle|customTitle)":("(?:[^"\\]|\\.)*")/g)].at(-1)?.[1];
  if (!last) return null;
  try {
    const title: unknown = JSON.parse(last);
    return typeof title === "string" ? title : null;
  } catch {
    return null;
  }
}
