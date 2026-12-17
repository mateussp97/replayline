"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Keyboard, Search } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { EmptyState } from "@/components/arc/empty-state/empty-state";
import { Kbd } from "@/components/arc/kbd/kbd";
import { ResizablePanel, ResizablePanels } from "@/components/arc/resizable-panels/resizable-panels";
import { Switch } from "@/components/arc/switch/switch";
import { ToastStack, ToastStackProvider, useToastStack } from "@/components/arc/toast-stack/toast-stack";
import { Tooltip } from "@/components/arc/tooltip/tooltip";
import { StepDetailPane } from "@/components/detail/step-detail";
import { Brand } from "@/components/shared/brand";
import { Buddy } from "@/components/shared/buddy";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { useFileDrop } from "@/components/shared/use-file-drop";
import { useOpenFiles } from "@/components/shared/use-open-files";
import { Timeline, type TimelineHandle } from "@/components/timeline/timeline";
import { formatDuration, plural } from "@/lib/format/format";
import { filesFromDrop } from "@/lib/session/collect-files";
import { isSampleId, loadSample } from "@/lib/session/samples";
import { sessionStore } from "@/lib/session/session-store";
import { MAIN_LANE, type Lane } from "@/lib/session/session-types";
import { stepKey } from "@/lib/session/timeline-rows";
import { Overview } from "./overview";
import { SessionPalette } from "./session-palette";
import { SessionPicker } from "./session-picker";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { useSession } from "./use-session";
import { useSessionView } from "./use-session-view";
import styles from "./session.module.css";

const NARROW = "(max-width: 900px)";
const watchNarrow = (onChange: () => void) => {
  const query = matchMedia(NARROW);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const useNarrow = () => useSyncExternalStore(watchNarrow, () => matchMedia(NARROW).matches, () => false);

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** Says once, after a long read, that the whole file is in. Short reads speak for themselves. */
function useReadNotice() {
  const status = useSession(state => state.status);
  const rawLines = useSession(state => state.summary?.rawLines ?? 0);
  const steps = useSession(state => state.summary?.stepCount ?? 0);
  const { toast } = useToastStack();
  const startedAt = useRef(0);
  useEffect(() => {
    if (status === "reading") startedAt.current = performance.now();
    if (status !== "ready" || startedAt.current === 0) return;
    const took = performance.now() - startedAt.current;
    startedAt.current = 0;
    if (took < 1500) return;
    toast({ type: "success", title: `${plural(steps, "step")} read in ${formatDuration(took)}`, description: rawLines ? `${plural(rawLines, "line")} could not be recognized and shows as raw.` : undefined });
  }, [status, rawLines, steps, toast]);
}

function Workspace({ onLeave }: { onLeave: () => void }) {
  const selected = useSession(state => state.selected);
  const step = useSession(state => (selected && selected.id >= 0 ? state.steps[selected.laneId]?.[selected.id] : undefined));
  const mask = useSession(state => state.mask);
  const name = useSession(state => state.summary?.title ?? state.name);
  const errors = useSession(state => state.summary?.errorCount ?? 0);
  const { rows, filters, setFilters, goToFailure } = useSessionView();
  const { toast } = useToastStack();
  const narrow = useNarrow();
  const [detailOpen, setDetailOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const timeline = useRef<TimelineHandle>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useReadNotice();

  const showDetail = useCallback((focus: boolean) => {
    setDetailOpen(true);
    // The pane mounts in the next frame the first time, so focus waits for it.
    if (focus) requestAnimationFrame(() => requestAnimationFrame(() => heading.current?.focus()));
  }, []);
  const closeDetail = useCallback(() => {
    // The step stays selected, so the arrow keys go on from where they were.
    setDetailOpen(false);
    timeline.current?.focus();
  }, []);

  const onFailure = useCallback(async (from: "start" | "selection", direction: 1 | -1 = 1) => {
    if (await goToFailure(from, direction)) {
      setDetailOpen(true);
      timeline.current?.focus();
    } else toast({ type: "info", title: "No step failed in this session" });
  }, [goToFailure, toast]);

  const onOpenStep = useCallback((laneId: string, id: number) => {
    // A search can land on a step that the filters hide.
    const quiet = sessionStore.getState().steps[laneId]?.[id]?.quiet ?? laneId !== MAIN_LANE;
    setFilters({ tools: new Set(), errorsOnly: false, showQuiet: filters.showQuiet || quiet });
    if (laneId !== MAIN_LANE) sessionStore.reveal(laneId);
    sessionStore.select({ laneId, id });
    setDetailOpen(true);
    timeline.current?.focus();
  }, [filters.showQuiet, setFilters]);

  const onOpenLane = useCallback((lane: Lane) => {
    setFilters({ ...filters, tools: new Set(), errorsOnly: false });
    sessionStore.reveal(lane.id);
    sessionStore.select({ laneId: lane.id, id: 0 });
    setDetailOpen(true);
    timeline.current?.focus();
  }, [filters, setFilters]);

  const onOpenMoment = useCallback((time: number) => {
    const row = rows.find(candidate => candidate.type === "step" && (candidate.step.startedAt ?? 0) >= time) ?? rows.findLast(candidate => candidate.type === "step");
    if (row?.type !== "step") return;
    sessionStore.select({ laneId: row.step.laneId, id: row.step.id });
    setDetailOpen(true);
  }, [rows]);

  const onMove = (direction: 1 | -1) => {
    if (!selected) return;
    const from = rows.findIndex(row => row.key === stepKey(selected.laneId, selected.id));
    for (let index = from + direction; index >= 0 && index < rows.length; index += direction) {
      const row = rows[index];
      if (row?.type !== "step") continue;
      sessionStore.select({ laneId: row.step.laneId, id: row.step.id });
      return;
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target) || paletteOpen || shortcutsOpen) return;
      if (event.key.toLowerCase() === "e") {
        event.preventDefault();
        void onFailure("selection", event.shiftKey ? -1 : 1);
      } else if (event.key === "?") setShortcutsOpen(true);
      else if (event.key === "Escape" && !event.defaultPrevented) closeDetail();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onFailure, closeDetail, paletteOpen, shortcutsOpen]);

  const timelinePane = <Timeline ref={timeline} rows={rows} filters={filters} onFiltersChange={setFilters} onOpen={showDetail} />;
  const detailPane = detailOpen && selected && step ? <StepDetailPane ref={heading} selection={selected} step={step} onMove={onMove} onClose={closeDetail} /> : null;
  const overview = <Overview onOpenStep={onOpenStep} onOpenLane={onOpenLane} onOpenMoment={onOpenMoment} />;

  return (
    <div className={styles.workspace}>
      <header className={styles.header}>
        <Brand />
        <h1 className={styles.sessionName} title={name}>{name}</h1>
        <div className={styles.tools}>
          <Button variant="secondary" size="sm" className={styles.searchButton} onClick={() => setPaletteOpen(true)}>
            <Search size={16} strokeWidth={1.75} aria-hidden="true" /><span className={styles.searchLabel}>Search</span><span className={styles.wide} aria-hidden="true"><Kbd keys={["mod", "k"]} size="sm" /></span>
          </Button>
          <Button size="sm" disabled={errors === 0} onClick={() => void onFailure("start")}>{errors === 0 ? "No errors" : "First error"}</Button>
          <Switch className={styles.mask} label="Hide secrets" checked={mask} onCheckedChange={next => sessionStore.setMask(next)} />
          <span className={styles.wide}>
            <Tooltip content="Keyboard shortcuts" side="bottom"><button type="button" className={styles.iconButton} aria-label="Keyboard shortcuts" onClick={() => setShortcutsOpen(true)}><Keyboard size={18} strokeWidth={1.75} aria-hidden="true" /></button></Tooltip>
          </span>
          <ThemeToggle />
        </div>
      </header>
      <main className={styles.main}>
        {narrow ? (
          <div className={styles.stacked}>
            {detailPane && <div className={styles.sheet}>{detailPane}</div>}
            <div className={styles.stackedOverview} inert={detailPane !== null}>{overview}</div>
            <div className={styles.stackedTimeline} inert={detailPane !== null}>{timelinePane}</div>
          </div>
        ) : (
          <ResizablePanels label="Session" className={styles.panels}>
            <ResizablePanel id="timeline-panel" label="Timeline" defaultSize={54} minSize={420}>{timelinePane}</ResizablePanel>
            <ResizablePanel id="detail-panel" label="Details" defaultSize={46} minSize={380}>{detailPane ?? overview}</ResizablePanel>
          </ResizablePanels>
        )}
      </main>
      <SessionPalette open={paletteOpen} onOpenChange={setPaletteOpen} filters={filters} onFiltersChange={setFilters} onFailure={from => void onFailure(from)} onOpenStep={onOpenStep} onLeave={onLeave} />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </div>
  );
}

export function SessionScreen() {
  const router = useRouter();
  const sample = useSearchParams().get("sample");
  const status = useSession(state => state.status);
  const problem = useSession(state => state.problem);
  const choices = useSession(state => state.choices);
  const { open, problem: dropProblem } = useOpenFiles();
  const drop = useFileDrop(data => void open(filesFromDrop(data)));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isSampleId(sample)) return;
    let current = true;
    sessionStore.markOpening(sample);
    loadSample(sample).then(
      files => { if (current) sessionStore.open(files, sample); },
      (error: unknown) => { if (current) sessionStore.fail(error instanceof Error ? error.message : "The sample could not be loaded."); },
    );
    return () => { current = false; };
  }, [sample, attempt]);

  const leave = useCallback(() => {
    sessionStore.close();
    router.push("/");
  }, [router]);

  const alone = (children: React.ReactNode) => (
    <div className={styles.alone}>
      <header className={styles.header}><Brand /><div className={styles.tools}><ThemeToggle /></div></header>
      <main className={styles.center}>{children}</main>
    </div>
  );

  let content: React.ReactNode;
  if (status === "failed") {
    content = alone(<EmptyState className={styles.withBuddy} icon={<Buddy mood="sad" className={styles.buddy} />} title="This session could not be opened" description={problem ?? "The file could not be read."} action={isSampleId(sample) ? <Button onClick={() => setAttempt(attempt + 1)}>Try again</Button> : <Button onClick={leave}>Choose another file</Button>} />);
  } else if (status === "choosing") {
    content = alone(<SessionPicker choices={choices} />);
  } else if (status === "opening" || (status === "empty" && isSampleId(sample))) {
    content = alone(<p className={styles.opening} role="status">Opening the sample</p>);
  } else if (status === "empty") {
    content = alone(<EmptyState className={styles.withBuddy} icon={<Buddy mood="asleep" className={styles.buddy} />} title="No session is open" description="Nothing is saved when you reload or close the page. Drop your session file here to open it again." action={<Button onClick={leave}>Choose a session</Button>} />);
  } else {
    content = <Workspace onLeave={leave} />;
  }

  return (
    <ToastStackProvider>
      {content}
      {dropProblem && <p className={styles.dropProblem} role="alert">{dropProblem}</p>}
      {drop.over && <div className={styles.dropOver} aria-hidden="true">Drop to open this session</div>}
      <ToastStack />
    </ToastStackProvider>
  );
}
