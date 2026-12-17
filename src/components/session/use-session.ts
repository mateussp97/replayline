"use client";

import { useSyncExternalStore } from "react";
import { sessionStore, type SessionState } from "@/lib/session/session-store";

/** Reads one part of the open session. The selector must return a stable reference while its part does not change. */
export function useSession<T>(select: (state: SessionState) => T): T {
  return useSyncExternalStore(sessionStore.subscribe, () => select(sessionStore.getState()), () => select(sessionStore.getServerState()));
}
