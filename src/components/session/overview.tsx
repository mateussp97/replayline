"use client";

import { useMemo } from "react";
import { ArrowRight, CircleCheck } from "lucide-react";
import { MetricCard } from "@/components/arc/metric-card/metric-card";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { formatCount, formatDate, formatDuration, formatMoment, formatUsd, plural, scaleNumber } from "@/lib/format/format";
import { toolLabel } from "@/lib/parser/describe-tool";
import { totalTokens } from "@/lib/parser/usage";
import { MAIN_LANE, type Lane, type SessionSummary, type Step, type TokenUsage } from "@/lib/session/session-types";
import { ActivityChart } from "./activity-chart";
import { LaneMap } from "./lane-map";
import { useSession } from "./use-session";
import styles from "./overview.module.css";

const FAILURES = 5;
const TOOLS = 8;

type Failure = { key: string; name: string; text: string; note: string; open: () => void };

function failuresOf(steps: Step[], lanes: Lane[], openStep: (laneId: string, id: number) => void, openLane: (lane: Lane) => void): Failure[] {
  const inMain = steps.filter(step => step.status === "error").map(step => ({
    at: step.startedAt ?? 0, key: `step:${step.id}`, name: toolLabel(step.name), text: step.title, note: step.statusNote ?? "Failed",
    open: () => openStep(step.laneId, step.id),
  }));
  const inLanes = lanes.filter(lane => lane.errorCount > 0).map(lane => ({
    at: lane.startedAt ?? 0, key: `lane:${lane.id}`, name: "Subagent", text: lane.label, note: plural(lane.errorCount, "error"), open: () => openLane(lane),
  }));
  return [...inMain, ...inLanes].sort((a, b) => a.at - b.at);
}

const TOKEN_KINDS: { key: string; label: string; of: (usage: TokenUsage) => number }[] = [
  { key: "read", label: "Read from cache", of: usage => usage.cacheRead },
  { key: "write", label: "Written to cache", of: usage => usage.cacheWrite5m + usage.cacheWrite1h },
  { key: "input", label: "New input", of: usage => usage.input },
  { key: "output", label: "Output", of: usage => usage.output },
];

function Tokens({ summary }: { summary: SessionSummary }) {
  const total = totalTokens(summary.usage);
  const inLanes = total - totalTokens(summary.mainUsage);
  if (total === 0) return null;
  return (
    <section className={styles.section} aria-labelledby="tokens-heading">
      <h3 id="tokens-heading" className={styles.heading}>Tokens <span className={styles.count}>{formatCount(total)}</span></h3>
      <dl className={styles.tokens}>
        {TOKEN_KINDS.map(kind => {
          const value = kind.of(summary.usage);
          return <div key={kind.key}><dt>{kind.label}</dt><dd>{formatCount(value)}</dd></div>;
        })}
      </dl>
      {inLanes > 0 && <p className={styles.caption}>Subagents used {Math.round((inLanes / total) * 100)}% of them.</p>}
    </section>
  );
}

function costContext(summary: SessionSummary): string {
  const { unpricedModels } = summary.cost;
  if (unpricedModels.length) return `No price known for ${unpricedModels.join(", ")}`;
  return `Estimate at API prices of ${formatDate(Date.parse(`${summary.cost.pricesAsOf}T12:00:00`))}`;
}

interface OverviewProps {
  onOpenStep: (laneId: string, id: number) => void;
  onOpenLane: (lane: Lane) => void;
  onOpenMoment: (time: number) => void;
}

/** The answer to "what happened here?", shown while no step is open. */
export function Overview({ onOpenStep, onOpenLane, onOpenMoment }: OverviewProps) {
  const summary = useSession(state => state.summary);
  const activity = useSession(state => state.activity);
  const steps = useSession(state => state.steps[MAIN_LANE]);
  const lanes = useSession(state => state.lanes);
  const status = useSession(state => state.status);
  const stopped = useSession(state => state.stopped);
  const failures = useMemo(() => failuresOf(steps ?? [], lanes, onOpenStep, onOpenLane), [steps, lanes, onOpenStep, onOpenLane]);

  if (!summary) {
    return (
      <section className={styles.overview} aria-label="Overview" aria-busy="true">
        <p className={styles.lead}>Reading the session. The steps on the timeline are already there to explore.</p>
        <Skeleton lines={4} label="Adding up the session" />
        <Skeleton lines={8} label="Drawing the activity" />
      </section>
    );
  }

  const tokens = scaleNumber(totalTokens(summary.usage));
  const active = summary.activeMs >= 3_600_000 ? { value: summary.activeMs / 3_600_000, unit: "h" } : summary.activeMs >= 60_000 ? { value: summary.activeMs / 60_000, unit: "min" } : { value: summary.activeMs / 1000, unit: "s" };
  const wall = summary.startedAt !== null && summary.endedAt !== null ? summary.endedAt - summary.startedAt : 0;
  const partial = status === "lanes" || stopped;
  const missing = summary.lanesTotal - summary.lanesRead;

  return (
    <section className={styles.overview} aria-labelledby="overview-heading">
      <header className={styles.intro}>
        <h2 id="overview-heading" className={styles.title}>{summary.title ?? "Untitled session"}</h2>
        <p className={styles.lead}>
          {[summary.startedAt === null ? "" : formatMoment(summary.startedAt), summary.models.join(", ")].filter(Boolean).join(" · ")}
        </p>
        {partial && missing > 0 && <p className={styles.partial} role="status">{stopped ? "Stopped early. " : ""}Totals are partial: {plural(missing, "subagent")} {stopped ? "not read" : "still to read"}.</p>}
      </header>

      <div className={styles.metrics}>
        <MetricCard label="Active time" value={active.value} decimals={active.unit === "s" || active.value >= 10 ? 0 : 1} suffix={`\u00a0${active.unit}`} context={`${formatDuration(wall)} from start to end`} />
        <MetricCard label="Estimated cost" value={summary.cost.usd} prefix="$" decimals={summary.cost.usd >= 1000 ? 0 : 2} context={costContext(summary)} />
        <MetricCard label="Tokens" value={tokens.value} decimals={Number.isInteger(tokens.value) ? 0 : 1} suffix={tokens.suffix} context={`${formatCount(summary.usage.output)} written by the model`} />
        <MetricCard label="Errors" value={summary.errorCount} context={`in ${plural(summary.toolCount, "tool call")}${summary.deniedCount ? `, ${summary.deniedCount} not allowed` : ""}`} />
      </div>

      <section className={styles.section} aria-labelledby="failures-heading">
        <h3 id="failures-heading" className={styles.heading}>Where it failed</h3>
        {failures.length === 0 ? (
          <p className={styles.good}><CircleCheck size={16} strokeWidth={1.75} aria-hidden="true" />No step failed.</p>
        ) : (
          <ol className={styles.failures}>
            {failures.slice(0, FAILURES).map(failure => (
              <li key={failure.key}>
                <button type="button" className={styles.failure} onClick={failure.open}>
                  <span className={styles.failureName}>{failure.name}</span>
                  <span className={styles.failureText}>{failure.text}</span>
                  <span className={styles.failureNote}>{failure.note}</span>
                  <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
        )}
        {failures.length > FAILURES && <p className={styles.caption}>And {failures.length - FAILURES} more. Press E to go through them in order.</p>}
      </section>

      {activity && <ActivityChart activity={activity} onSelect={onOpenMoment} />}
      {activity && <LaneMap lanes={lanes} activity={activity} onOpen={onOpenLane} />}

      {summary.tools.length > 0 && (
        <section className={styles.section} aria-labelledby="tools-heading">
          <h3 id="tools-heading" className={styles.heading}>Most used tools</h3>
          <table className={styles.table}>
            <thead><tr><th scope="col">Tool</th><th scope="col">Calls</th><th scope="col">Errors</th><th scope="col">Total time</th></tr></thead>
            <tbody>
              {summary.tools.slice(0, TOOLS).map(tool => (
                <tr key={tool.name}><th scope="row">{toolLabel(tool.name)}</th><td>{tool.count.toLocaleString("en-US")}</td><td data-failed={tool.errors > 0 || undefined}>{tool.errors.toLocaleString("en-US")}</td><td>{formatDuration(tool.totalMs)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <Tokens summary={summary} />
      <p className={styles.caption}>
        {plural(summary.hiddenLines, "bookkeeping line")} left out{summary.rawLines ? `, ${plural(summary.rawLines, "line")} shown as raw because the format was not recognized` : ""}.
        {summary.cost.unpricedModels.length > 0 && ` Known models cost ${formatUsd(summary.cost.usd)}.`}
      </p>
    </section>
  );
}
