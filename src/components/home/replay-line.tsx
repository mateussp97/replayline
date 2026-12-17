"use client";

import { useEffect } from "react";
import { animate, motion, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from "motion/react";
import styles from "./replay-line.module.css";

/** Step heights of an imaginary session, as a share of the line. Fixed, so the server and the browser draw the same one. */
const STEPS = [
  22, 34, 18, 46, 30, 24, 58, 38, 20, 28, 44, 66, 32, 22, 26, 50, 36, 18, 42, 74, 40, 28, 20, 34, 54, 30, 24, 46, 62, 38,
  22, 30, 48, 26, 18, 40, 96, 34, 22, 28, 56, 44, 30, 20, 36, 52, 70, 34, 24, 18, 42, 30, 60, 38, 26, 22, 48, 32, 20, 44,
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
  return <motion.span className={styles.tick} data-failed={index === FAILED || undefined} style={{ height: `${height}%`, scaleY, opacity }} />;
}

export interface ReplayLineProps {
  /** Pointer position over the area, from 0 to 1. Null lets the playhead rest on the failed step. */
  pointer: number | null;
}

/** The product in one gesture: a playhead runs through the steps and stops where the session failed. */
export function ReplayLine({ pointer }: ReplayLineProps) {
  const reduced = useReducedMotion();
  const target = useMotionValue(FAILED_AT);
  const head = useSpring(target, { visualDuration: 0.25, bounce: 0 });
  const left = useTransform(head, value => `${value * 100}%`);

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
    if (pointer === null && target.get() === 0) return;
    if (reduced) head.jump(pointer ?? FAILED_AT);
    else target.set(pointer ?? FAILED_AT);
  }, [pointer, reduced, head, target]);

  return (
    <div className={styles.line} aria-hidden="true">
      {STEPS.map((height, index) => <Tick key={index} index={index} height={height} head={head} />)}
      <motion.span className={styles.head} style={{ left }} />
    </div>
  );
}
