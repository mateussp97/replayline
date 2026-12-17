"use client";

import { Dialog, DialogContent } from "@/components/arc/dialog/dialog";
import { Kbd } from "@/components/arc/kbd/kbd";
import styles from "./session.module.css";

const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ["up"], label: "Previous step" },
  { keys: ["down"], label: "Next step" },
  { keys: ["right"], label: "Open a subagent" },
  { keys: ["left"], label: "Close a subagent" },
  { keys: ["enter"], label: "Read the step" },
  { keys: ["esc"], label: "Back to the timeline" },
  { keys: ["e"], label: "Next error" },
  { keys: ["shift", "e"], label: "Previous error" },
  { keys: ["mod", "k"], label: "Search" },
  { keys: ["?"], label: "This list" },
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Keyboard shortcuts" aria-describedby={undefined}>
        <dl className={styles.shortcuts}>
          {SHORTCUTS.map(({ keys, label }) => <div key={label}><dt>{label}</dt><dd><Kbd keys={keys} size="sm" /></dd></div>)}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
