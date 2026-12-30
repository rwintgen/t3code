import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { createContext } from "react";
import { create } from "zustand";

import { focusActiveDrawerTerminal } from "../lib/terminalFocus";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { useThreadPopoutStore } from "../threadPopoutStore";

/** True for chats that leave their terminals to the bar under the panes. */
export const SharedTerminalBarContext = createContext(false);

/**
 * The thread whose terminals the bar shows, or showed last. The bar is open while that thread's
 * drawer is, so everything that opens a thread's terminal shows it here.
 */
const useTerminalBarStore = create<{ readonly threadKey: string | null }>()(() => ({
  threadKey: null,
}));

type TerminalUiStates = ReturnType<
  typeof useTerminalUiStateStore.getState
>["terminalUiStateByThreadKey"];

const readStates = () => useTerminalUiStateStore.getState().terminalUiStateByThreadKey;

export const readTerminals = (ref: ScopedThreadRef) =>
  selectThreadTerminalUiState(readStates(), ref);

/** Threads with an open drawer, without those in their own window, which draws it there. */
function openThreadKeys(states: TerminalUiStates): string[] {
  const { popouts } = useThreadPopoutStore.getState();
  return Object.keys(states).filter(
    (key) => states[key]!.terminalOpen && !popouts.some((popout) => popout.key === key),
  );
}

/** Shows one thread's terminals at the bar's current height, and closes the other drawers. */
function showOnly(threadKey: string | null) {
  const { setTerminalHeight, setTerminalOpen } = useTerminalUiStateStore.getState();
  const previous = useTerminalBarStore.getState().threadKey;
  const height = previous === null ? undefined : readStates()[previous]?.terminalHeight;
  const shown = threadKey === null ? null : parseScopedThreadKey(threadKey);
  useTerminalBarStore.setState({ threadKey });
  if (shown && height !== undefined) setTerminalHeight(shown, height);
  for (const key of openThreadKeys(readStates())) {
    const other = key === threadKey ? null : parseScopedThreadKey(key);
    if (other) setTerminalOpen(other, false);
  }
}

/** Keeps the bar on the thread whose terminal was opened last. */
export function startTerminalBar(visibleThreadKeys: readonly string[]): () => void {
  // Each pane had its own drawer before, so several can be open: the focused pane's stays.
  const open = openThreadKeys(readStates());
  const first = open.length === 1 ? open[0] : visibleThreadKeys.find((key) => open.includes(key));
  if (first !== undefined || open.length > 0) showOnly(first ?? null);
  return useTerminalUiStateStore.subscribe((state, before) => {
    const states = state.terminalUiStateByThreadKey;
    if (states === before.terminalUiStateByThreadKey) return;
    const opened = openThreadKeys(states).findLast(
      (key) => !before.terminalUiStateByThreadKey[key]?.terminalOpen,
    );
    const ref = opened === undefined ? null : parseScopedThreadKey(opened);
    if (opened === undefined || !ref) return;
    showOnly(opened);
    // The chat whose drawer just closed takes the focus back first.
    requestAnimationFrame(() => focusActiveDrawerTerminal(ref));
  });
}

export function useTerminalBar() {
  const threadKey = useTerminalBarStore((state) => state.threadKey);
  const poppedOut = useThreadPopoutStore((state) =>
    state.popouts.some((popout) => popout.key === threadKey),
  );
  const open = useTerminalUiStateStore(
    (state) =>
      threadKey !== null && state.terminalUiStateByThreadKey[threadKey]?.terminalOpen === true,
  );
  return { threadKey, open: open && !poppedOut };
}

/**
 * Hides the bar, or brings back the terminals it showed last, whichever pane has the focus.
 * Null when it has none to show: the caller then opens one for its own thread.
 */
export function toggleTerminalBar(): "shown" | "hidden" | null {
  const { threadKey } = useTerminalBarStore.getState();
  const ref = threadKey === null ? null : parseScopedThreadKey(threadKey);
  if (!ref) return null;
  const { popouts } = useThreadPopoutStore.getState();
  if (popouts.some((popout) => popout.key === scopedThreadKey(ref))) return null;
  const { terminalOpen, terminalIds } = readTerminals(ref);
  if (!terminalOpen && terminalIds.length === 0) return null;
  useTerminalUiStateStore.getState().setTerminalOpen(ref, !terminalOpen);
  return terminalOpen ? "hidden" : "shown";
}
