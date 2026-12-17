"use client";

import { useEffect, useState } from "react";
import { animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useSpring, useTransform, type MotionValue } from "motion/react";
import { Buddy, type BuddyMood } from "@/components/shared/buddy";
import styles from "./replay-line.module.css";

/** Step heights of an imaginary session, as a share of the line. Fixed, so the server and the browser draw the same one. */
const STEPS = [
  22, 34, 18, 46, 30, 24, 58, 38, 20, 28, 44, 66, 32, 22, 26, 50, 36, 18, 42, 74, 40, 28, 20, 34, 54, 30, 24, 46, 62, 38,
  22, 30, 48, 26, 18, 40, 100, 34, 22, 28, 56, 44, 30, 20, 36, 52, 70, 34, 24, 18, 42, 30, 60, 38, 26, 22, 48, 32, 20, 44,
];
const FAILED = 36;
const FAILED_AT = (FAILED + 0.5) / STEPS.length;
const REACH = 0.07;

interface TickProps {
  index: number;
  height: number;
  head: MotionValue<number>;
}

function Tick({ index, height, head }: TickProps) {
  const at = (index + 0.5) / STEPS.length;
  // Steps near the playhead stretch, like a file being read.
  const scaleY = useTransform(head, value => 1 + 0.45 * Math.max(0, 1 - Math.abs(value - at) / REACH));
  const opacity = useTransform(head, value => (value >= at - 0.004 ? 1 : 0.34));
  return <motion.span className={styles.tick} style={{ height: `${height}%`, scaleY, opacity }} />;
}

/** The failed step. It sleeps like the steps that were not read yet, wakes up when the playhead gets to it, and then watches the pointer. */
function FailedStep({ head, pointer, mood }: { head: MotionValue<number>; pointer: Pointer | null; mood: BuddyMood }) {
  const reduced = useReducedMotion();
  const [reached, setReached] = useState(false);
  useMotionValueEvent(head, "change", value => { if (value >= FAILED_AT - 0.01) setReached(true); });
  const awake = reached || reduced === true || mood !== "calm";
  const look = pointer ? { x: clamp((pointer.x - FAILED_AT) * 3), y: clamp((pointer.y - 0.3) * 2.4) } : undefined;
  return (
    <span className={styles.failed} data-asleep={!awake || undefined}>
      <Buddy mood={awake ? mood : "asleep"} look={look} className={styles.buddy} />
    </span>
  );
}

const clamp = (value: number) => Math.max(-1, Math.min(1, value));

/** Position over the drop area, from 0 to 1 on each axis. */
export interface Pointer {
  x: number;
  y: number;
}

export interface ReplayLineProps {
  /** Null lets the playhead rest on the failed step. */
  pointer: Pointer | null;
  mood: BuddyMood;
}

/** The product in one gesture: a playhead runs through the steps and stops where the session failed. */
export function ReplayLine({ pointer, mood }: ReplayLineProps) {
  const at = pointer?.x ?? null;
  const reduced = useReducedMotion();
  const target = useMotionValue(FAILED_AT);
  const head = useSpring(target, { visualDuration: 0.25, bounce: 0 });
  const left = useTransform(head, value => `${value * 100}%`);
  const visible = useTransform(head, value => Math.min(1, Math.abs(value - FAILED_AT) / 0.04));

  useEffect(() => {
    if (reduced) {
      head.jump(FAILED_AT);
      return;
    }
    head.jump(0);
    target.jump(0);
    const run = animate(target, FAILED_AT, { duration: 1.6, ease: [0.45, 0, 0.2, 1], delay: 0.2 });
    return () => run.stop();
  }, [reduced, head, target]);

  useEffect(() => {
    if (at === null && target.get() === 0) return;
    if (reduced) head.jump(at ?? FAILED_AT);
    else target.set(at ?? FAILED_AT);
  }, [at, reduced, head, target]);

  return (
    <div className={styles.line} aria-hidden="true">
      {STEPS.map((height, index) => (index === FAILED
        ? <FailedStep key={index} head={head} pointer={pointer} mood={mood} />
        : <Tick key={index} index={index} height={height} head={head} />))}
      <motion.span className={styles.head} style={{ left, opacity: visible }} />
    </div>
  );
}
