"use client";

import { useEffect } from "react";
import { animate, motion, useMotionValue, useReducedMotion, useSpring, type Transition } from "motion/react";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import styles from "./buddy.module.css";

export type BuddyMood = "calm" | "hungry" | "sad" | "asleep";

export interface BuddyProps {
  mood?: BuddyMood;
  /** Where to look, from -1 to 1 on each axis. */
  look?: { x: number; y: number };
  className?: string;
}

const STRAIGHT = { x: 0, y: 0.15 };
const MOUTHS: Record<BuddyMood, string> = {
  calm: "M26 57 Q32 63 38 57",
  hungry: "M24 54 Q32 50 40 54 Q41 69 32 69 Q23 69 24 54 Z",
  sad: "M26 62 Q32 55 38 62",
  asleep: "M28 59 Q32 62 36 59",
};
const ARMS: Record<BuddyMood, [left: string, right: string]> = {
  calm: ["M10 56 Q4 60 4 68", "M54 56 Q60 60 60 68"],
  hungry: ["M10 52 Q3 46 4 36", "M54 52 Q61 46 60 36"],
  sad: ["M10 58 Q7 64 8 72", "M54 58 Q57 64 56 72"],
  asleep: ["M10 58 Q6 63 7 70", "M54 58 Q58 63 57 70"],
};
const still: Transition = { duration: 0 };

/**
 * An original character for Replayline: the red bar of the mark, the step that failed, with a face and three steps of a
 * timeline for hair. It sleeps until the playhead gets to it.
 */
export function Buddy({ mood = "calm", look = STRAIGHT, className }: BuddyProps) {
  const reduced = useReducedMotion();
  const spring = { stiffness: 260, damping: 26 };
  const eyeX = useSpring(0, spring);
  const eyeY = useSpring(0, spring);
  const blink = useMotionValue(1);
  const asleep = mood === "asleep";
  const { x, y } = look;

  useEffect(() => {
    if (reduced) {
      eyeX.jump(0);
      eyeY.jump(0);
      return;
    }
    eyeX.set(x * 3.2);
    eyeY.set(y * 3.6);
  }, [x, y, reduced, eyeX, eyeY]);

  useEffect(() => {
    if (reduced || asleep) return;
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      timer = setTimeout(() => {
        animate(blink, [1, 0.08, 1], { duration: 0.18 });
        wait();
      }, 2200 + Math.random() * 3200);
    };
    wait();
    return () => clearTimeout(timer);
  }, [reduced, asleep, blink]);

  const pose = { calm: { y: 0, rotate: 0, scaleY: 1 }, hungry: { y: -8, rotate: 0, scaleY: 1.05 }, sad: { y: 0, rotate: 0, scaleY: 0.95 }, asleep: { y: 0, rotate: 0, scaleY: 0.96 } }[mood];

  return (
    <motion.svg
      className={[styles.buddy, className].filter(Boolean).join(" ")}
      viewBox="0 0 64 104"
      data-mood={mood}
      aria-hidden="true"
      initial={false}
      animate={mood === "sad" && !reduced ? { ...pose, rotate: [0, -7, 6, -4, 0] } : pose}
      transition={reduced ? still : { default: motionTokens.spring.snappy, rotate: { duration: 0.5 } }}
    >
      <rect className={styles.body} x="21" y="7" width="4.5" height="14" rx="2.25" />
      <rect className={styles.body} x="29.75" y="0" width="4.5" height="20" rx="2.25" />
      <rect className={styles.body} x="38.5" y="5" width="4.5" height="16" rx="2.25" />
      <rect className={styles.body} x="19" y="80" width="8" height="22" rx="4" />
      <rect className={styles.body} x="37" y="80" width="8" height="22" rx="4" />
      {ARMS[mood].map((arm, side) => <motion.path key={side} className={styles.arm} initial={false} animate={{ d: arm }} transition={reduced ? still : motionTokens.spring.snappy} />)}
      <rect className={styles.body} x="8" y="14" width="48" height="74" rx="18" />
      {asleep ? (
        <g className={styles.line}>
          <path d="M17 42 Q23 47 29 42" />
          <path d="M35 42 Q41 47 47 42" />
        </g>
      ) : (
        <motion.g style={{ scaleY: blink, transformBox: "fill-box", transformOrigin: "50% 50%" }}>
          <ellipse className={styles.eye} cx="23" cy="40" rx="8" ry={mood === "hungry" ? 9.6 : 8.6} />
          <ellipse className={styles.eye} cx="41" cy="40" rx="8" ry={mood === "hungry" ? 9.6 : 8.6} />
          <motion.g style={{ x: eyeX, y: eyeY }}>
            <circle className={styles.pupil} cx="23" cy="40" r="3.8" />
            <circle className={styles.pupil} cx="41" cy="40" r="3.8" />
          </motion.g>
        </motion.g>
      )}
      <motion.path className={mood === "hungry" ? styles.mouth : styles.line} initial={false} animate={{ d: MOUTHS[mood] }} transition={still} />
    </motion.svg>
  );
}
