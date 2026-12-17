import type { Metadata } from "next";
import { Suspense } from "react";
import { SessionScreen } from "@/components/session/session-screen";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Session",
  description: "The timeline, cost and errors of one Claude Code session.",
};

export default function SessionPage() {
  return (
    <Suspense fallback={<p className={styles.opening} role="status">Opening the session</p>}>
      <SessionScreen />
    </Suspense>
  );
}
