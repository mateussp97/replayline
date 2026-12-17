"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { checkChoices, FileProblem, groupSessions, type FoundFile } from "@/lib/session/collect-files";
import { sessionStore } from "@/lib/session/session-store";

export interface OpenFiles {
  /** Null when the person closed a picker without choosing. */
  open: (found: Promise<FoundFile[] | null>) => Promise<void>;
  reading: boolean;
  problem: string | null;
}

/** Turns dropped or chosen files into an open session, and goes to it. */
export function useOpenFiles(): OpenFiles {
  const router = useRouter();
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const open = useCallback(async (found: Promise<FoundFile[] | null>) => {
    setReading(true);
    setProblem(null);
    try {
      const files = await found;
      if (!files) return;
      const choices = checkChoices(files, groupSessions(files));
      const only = choices.length === 1 ? choices[0] : undefined;
      if (only) sessionStore.open(only.files);
      else sessionStore.choose(choices);
      router.push("/session");
    } catch (error) {
      setProblem(error instanceof FileProblem ? error.message : "The browser could not read these files. Try again, or choose the file instead of dropping it.");
    } finally {
      setReading(false);
    }
  }, [router]);

  return { open, reading, problem };
}
