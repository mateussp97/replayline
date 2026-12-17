"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CircleAlert, CornerDownRight, Eye, EyeOff, Filter, FolderOpen, Layers, RotateCcw } from "lucide-react";
import { CommandPalette, type CommandItem } from "@/components/arc/command-palette/command-palette";
import { Dialog, DialogContent } from "@/components/arc/dialog/dialog";
import { StepIcon } from "@/components/timeline/step-icon";
import { plural } from "@/lib/format/format";
import { toolLabel } from "@/lib/parser/describe-tool";
import { sessionStore } from "@/lib/session/session-store";
import { MAIN_LANE, type SearchHit, type Step } from "@/lib/session/session-types";
import { toolOptions } from "@/lib/session/timeline-rows";
import { useSession } from "./use-session";
import type { SessionFilters } from "./use-session-view";
import styles from "./session.module.css";

const ICON = { size: 16, strokeWidth: 1.75 } as const;
const SEARCH_AFTER_MS = 180;
const NO_STEPS: Step[] = [];

interface SessionPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: SessionFilters;
  onFiltersChange: (filters: SessionFilters) => void;
  onFailure: (from: "start" | "selection") => void;
  onOpenStep: (laneId: string, id: number) => void;
  onLeave: () => void;
}

export function SessionPalette({ open, onOpenChange, filters, onFiltersChange, onFailure, onOpenStep, onLeave }: SessionPaletteProps) {
  const mainSteps = useSession(state => state.steps[MAIN_LANE]) ?? NO_STEPS;
  const allSteps = useSession(state => state.steps);
  const mask = useSession(state => state.mask);
  const lanes = useSession(state => state.lanes);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; hits: SearchHit[]; complete: boolean }>({ query: "", hits: [], complete: true });
  const actions = useRef(new Map<string, () => void>());

  const wanted = query.trim();
  useEffect(() => {
    if (!open || wanted.length < 2) return;
    let stop = () => {};
    const timer = setTimeout(() => {
      stop = sessionStore.search(wanted, (hits, complete) => setFound({ query: wanted, hits, complete }));
    }, SEARCH_AFTER_MS);
    return () => { clearTimeout(timer); stop(); };
  }, [open, wanted]);

  const searching = wanted.length >= 2 && (found.query !== wanted || !found.complete);
  const { items, run } = useMemo(() => {
    const list: CommandItem[] = [];
    const handlers = new Map<string, () => void>();
    const add = (item: CommandItem, handler: () => void) => { list.push(item); handlers.set(item.id, handler); };

    const stepNumber = /^#?(\d+)$/.exec(wanted)?.[1];
    const target = stepNumber ? mainSteps[Number(stepNumber) - 1] : undefined;
    if (target) add({ id: "go-to", group: "Steps", matched: true, label: `Step ${stepNumber}: ${toolLabel(target.name)}`, description: target.title, icon: <CornerDownRight {...ICON} /> }, () => onOpenStep(target.laneId, target.id));
    if (wanted.length >= 2 && found.query === wanted) {
      for (const hit of found.hits) {
        const step = allSteps[hit.laneId]?.[hit.id];
        const lane = hit.laneId === MAIN_LANE ? null : lanes.find(candidate => candidate.id === hit.laneId);
        add({
          id: `hit-${hit.laneId}-${hit.id}`, group: "Steps", matched: true, label: hit.snippet,
          description: [step ? toolLabel(step.name) : "Step", lane ? `in ${lane.label}` : ""].filter(Boolean).join(" "),
          icon: step ? <StepIcon step={step} size={16} /> : <CornerDownRight {...ICON} />,
        }, () => onOpenStep(hit.laneId, hit.id));
      }
    }

    add({ id: "first-error", group: "Go to", label: "First error", keywords: ["fail", "problem"], icon: <CircleAlert {...ICON} /> }, () => onFailure("start"));
    add({ id: "next-error", group: "Go to", label: "Next error", shortcut: "E", keywords: ["fail", "problem"], icon: <CircleAlert {...ICON} /> }, () => onFailure("selection"));
    add({ id: "only-errors", group: "Show", label: filters.errorsOnly ? "Show steps that worked too" : "Show only errors", keywords: ["filter"], icon: <Filter {...ICON} /> }, () => onFiltersChange({ ...filters, errorsOnly: !filters.errorsOnly }));
    add({ id: "quiet", group: "Show", label: filters.showQuiet ? "Hide injected context" : "Show injected context", description: "Reminders, hooks and thinking without text", keywords: ["hidden", "everything"], icon: <Layers {...ICON} /> }, () => onFiltersChange({ ...filters, showQuiet: !filters.showQuiet }));
    add({ id: "mask", group: "Show", label: mask ? "Show secrets" : "Hide secrets", keywords: ["mask", "password", "token", "key"], icon: mask ? <Eye {...ICON} /> : <EyeOff {...ICON} /> }, () => sessionStore.setMask(!mask));
    if (filters.tools.size || filters.errorsOnly) add({ id: "clear", group: "Show", label: "Clear filters", icon: <RotateCcw {...ICON} /> }, () => onFiltersChange({ ...filters, errorsOnly: false, tools: new Set() }));
    for (const option of toolOptions(mainSteps)) {
      const on = filters.tools.has(option.value);
      add({ id: `tool-${option.value}`, group: "Filter by tool", label: `${on ? "Remove" : "Only"} ${option.label}`, description: plural(option.count, "call"), keywords: [option.label, "filter"], icon: <StepIcon step={{ kind: "tool", name: option.value, status: "ok" }} size={16} /> }, () => {
        const tools = new Set(filters.tools);
        if (on) tools.delete(option.value);
        else tools.add(option.value);
        onFiltersChange({ ...filters, tools });
      });
    }
    add({ id: "leave", group: "Session", label: "Open another session", keywords: ["close", "home", "file"], icon: <FolderOpen {...ICON} /> }, onLeave);
    return { items: list, run: handlers };
  }, [wanted, found, mainSteps, allSteps, lanes, filters, mask, onFiltersChange, onFailure, onOpenStep, onLeave]);
  useEffect(() => { actions.current = run; }, [run]);

  const change = (next: boolean) => {
    if (!next) setQuery("");
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent title="Search this session" className={styles.paletteDialog} aria-describedby={undefined}>
        <CommandPalette
          autoFocus
          label="Search this session"
          placeholder="Search text, a tool or a step number"
          items={items}
          status={searching ? "Searching the session" : undefined}
          onQueryChange={setQuery}
          onClose={() => change(false)}
          onSelect={item => {
            change(false);
            actions.current.get(item.id)?.();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
