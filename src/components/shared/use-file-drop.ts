"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

export interface FileDrop {
  over: boolean;
  /** Pointer position over the target while a file is over it, from 0 to 1 on each axis. */
  at: { x: number; y: number } | null;
}

const share = (distance: number, size: number) => Math.min(1, Math.max(0, distance / size));
const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

/** Accepts files dropped on an element, or anywhere on the page when no element is given. */
export function useFileDrop(onDrop: (data: DataTransfer) => void, ref?: RefObject<HTMLElement | null>): FileDrop {
  const [state, setState] = useState<FileDrop>({ over: false, at: null });
  const handler = useRef(onDrop);
  useEffect(() => { handler.current = onDrop; });

  useEffect(() => {
    const target: HTMLElement | Window = ref?.current ?? window;
    let depth = 0;
    const leave = () => setState({ over: false, at: null });
    const onEnter = (event: Event) => {
      if (!hasFiles(event as DragEvent)) return;
      event.preventDefault();
      depth += 1;
    };
    const onOver = (event: Event) => {
      const drag = event as DragEvent;
      if (!hasFiles(drag)) return;
      drag.preventDefault();
      if (drag.dataTransfer) drag.dataTransfer.dropEffect = "copy";
      const box = target instanceof Window ? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight } : target.getBoundingClientRect();
      setState({ over: true, at: { x: share(drag.clientX - box.left, box.width), y: share(drag.clientY - box.top, box.height) } });
    };
    const onLeave = (event: Event) => {
      if (!hasFiles(event as DragEvent)) return;
      depth -= 1;
      if (depth <= 0) { depth = 0; leave(); }
    };
    const onDropEvent = (event: Event) => {
      const drag = event as DragEvent;
      if (!hasFiles(drag) || !drag.dataTransfer) return;
      drag.preventDefault();
      depth = 0;
      leave();
      handler.current(drag.dataTransfer);
    };
    target.addEventListener("dragenter", onEnter);
    target.addEventListener("dragover", onOver);
    target.addEventListener("dragleave", onLeave);
    target.addEventListener("drop", onDropEvent);
    return () => {
      target.removeEventListener("dragenter", onEnter);
      target.removeEventListener("dragover", onOver);
      target.removeEventListener("dragleave", onLeave);
      target.removeEventListener("drop", onDropEvent);
    };
  }, [ref]);

  return state;
}
