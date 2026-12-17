"use client";

import { useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import { CircleAlert } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { useFileDrop } from "@/components/shared/use-file-drop";
import { useOpenFiles } from "@/components/shared/use-open-files";
import { canPickFolder, filesFromDrop, filesFromInput, filesFromPicker } from "@/lib/session/collect-files";
import { ReplayLine, type Pointer } from "./replay-line";
import styles from "./session-dropzone.module.css";

const never = () => () => {};

export function SessionDropzone() {
  const area = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const reduced = useReducedMotion();
  const { open, reading, problem } = useOpenFiles();
  const drop = useFileDrop(data => void open(filesFromDrop(data)), area);
  const [pointer, setPointer] = useState<Pointer | null>(null);
  const folders = useSyncExternalStore(never, canPickFolder, () => false);

  const track = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse") return;
    const box = event.currentTarget.getBoundingClientRect();
    setPointer({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
  };

  return (
    <div className={styles.wrap}>
      <motion.div
        ref={area}
        role="group"
        aria-label="Open a session"
        className={styles.area}
        data-over={drop.over || undefined}
        animate={{ scale: drop.over && !reduced ? 1.012 : 1 }}
        transition={motionTokens.spring.snappy}
        onPointerMove={track}
        onPointerLeave={() => setPointer(null)}
      >
        <ReplayLine pointer={drop.at ?? pointer} mood={drop.over || reading ? "hungry" : problem ? "sad" : "calm"} />
        <div className={styles.copy}>
          <p className={styles.title}>{drop.over ? "Drop to open" : "Drop a Claude Code session here"}</p>
          <p className={styles.support}>Only Claude Code sessions for now</p>
          <p className={styles.hint}>Add the folder with the same name to see inside its subagents.</p>
        </div>
        <div className={styles.actions}>
          <Button loading={reading} onClick={() => input.current?.click()}>Choose file</Button>
          {folders && <Button variant="secondary" disabled={reading} onClick={() => void open(filesFromPicker())}>Choose project folder</Button>}
        </div>
        <input
          ref={input}
          className="visually-hidden"
          type="file"
          accept=".jsonl"
          multiple
          tabIndex={-1}
          aria-label="Session file"
          onChange={event => {
            const files = event.target.files;
            if (files?.length) void open(Promise.resolve(filesFromInput(files)));
            event.target.value = "";
          }}
        />
      </motion.div>
      <div role="alert" className={styles.alert}>
        {problem && <p><CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" />{problem}</p>}
      </div>
    </div>
  );
}
