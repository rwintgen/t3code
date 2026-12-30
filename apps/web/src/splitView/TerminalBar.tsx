/* oxlint-disable t3code/no-untranslated-copy -- Fork-only code: catalog edits would conflict on every upstream release. */
import { useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { KeybindingCommand } from "@t3tools/contracts/keybindings";
import { getTerminalLabel } from "@t3tools/shared/terminalLabelsCopy";
import { useMessages } from "gt-react";
import { PlusIcon, TerminalSquareIcon } from "lucide-react";
import { type CSSProperties, useEffect, useLayoutEffect } from "react";

import { ChatTerminalDrawers } from "../components/chat/ChatTerminalDrawers";
import { useThreadTerminalActions } from "../components/terminal/useThreadTerminalActions";
import { useComposerDraftStore } from "../composerDraftStore";
import { useComposerHandleContext } from "../composerHandleContext";
import { useStableCallback } from "../hooks/useStableCallback";
import { shortcutLabelForCommand } from "../keybindings";
import { cycleThreadTerminal } from "../lib/cycleThreadTerminal";
import { confirmTerminalClose, isTerminalCloseConfirmPending } from "../lib/terminalCloseConfirm";
import type { TerminalContextSelection } from "../lib/terminalContext";
import { focusActiveDrawerTerminal, focusTerminal } from "../lib/terminalFocus";
import { cn } from "../lib/utils";
import { usePanelAnimationSettings } from "../panelAnimations";
import { useRightPanelStore } from "../rightPanelStore";
import { registerCommands } from "../shortcuts/dispatcher";
import { primaryServerKeybindingsAtom } from "../state/server";
import { useKnownTerminalSessions } from "../state/terminalSessions";
import { useTerminalUiStateStore } from "../terminalUiStateStore";
import type { ThreadRouteTarget } from "../threadRoutes";
import { MAX_TERMINALS_PER_GROUP } from "../types";
import { useThreadTab } from "./TabStrip";
import { readTerminals, startTerminalBar, useTerminalBar } from "./terminalBarState";

/** The thread a pane shows. An unsent one already has the id its terminals go by. */
function useTargetThread(target: ThreadRouteTarget | undefined): ScopedThreadRef | null {
  const draft = useComposerDraftStore((store) =>
    target?.kind === "draft" ? store.getDraftSession(target.draftId) : null,
  );
  if (target?.kind === "server") return target.threadRef;
  return draft && { environmentId: draft.environmentId, threadId: draft.threadId };
}

/** Threads with a terminal the user opened or that runs something, outside a right panel. */
function useTerminalThreads(environmentId: ScopedThreadRef["environmentId"] | null) {
  // ponytail: one machine's terminals at a time; list every connected one if that is missed.
  const sessions = useKnownTerminalSessions({ environmentId, threadId: null });
  const states = useTerminalUiStateStore((state) => state.terminalUiStateByThreadKey);
  const panels = useRightPanelStore((state) => state.byThreadKey);
  const byThread = new Map<string, string>();
  const listed = new Set<string>();
  for (const { target, state } of sessions ?? []) {
    const key = scopedThreadKey(target);
    const inPanel = panels[key]?.surfaces.some(
      (surface) => surface.kind === "terminal" && surface.terminalIds.includes(target.terminalId),
    );
    if (inPanel) continue;
    byThread.set(key, target.terminalId);
    if (states[key]?.terminalIds.includes(target.terminalId) || state.hasRunningSubprocess) {
      listed.add(key);
    }
  }
  return { terminalByThread: byThread, listed };
}

/**
 * The one terminal bar under every pane. It stays on a thread's terminals when the focus moves or
 * the thread's tab closes; the row at the bottom switches to another thread's.
 */
export function TerminalBar({
  focused,
  visibleThreadKeys,
  background,
}: {
  readonly focused: ThreadRouteTarget | undefined;
  /** The threads on screen, the focused pane's first. */
  readonly visibleThreadKeys: readonly string[];
  readonly background: boolean;
}) {
  const m = useMessages();
  const composerRef = useComposerHandleContext();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const animations = usePanelAnimationSettings();
  const { threadKey, open } = useTerminalBar();
  const shownRef = threadKey === null ? null : parseScopedThreadKey(threadKey);
  const focusedRef = useTargetThread(focused);
  const focusedKey = focusedRef && scopedThreadKey(focusedRef);
  const shownActions = useThreadTerminalActions(shownRef);
  const focusedActions = useThreadTerminalActions(focusedRef);
  const { terminalByThread, listed } = useTerminalThreads(
    focusedRef?.environmentId ?? shownRef?.environmentId ?? null,
  );

  const start = useStableCallback(() => startTerminalBar(visibleThreadKeys));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows the terminal store while the bar is mounted; a layout effect, so old drawers close before they paint
  useLayoutEffect(() => start(), [start]);

  const hide = () => {
    if (!shownRef) return;
    useTerminalUiStateStore.getState().setTerminalOpen(shownRef, false);
    composerRef?.current?.focusAtEnd();
  };

  const launch = (place: (ref: ScopedThreadRef, terminalId: string) => void) => {
    if (!shownRef) return;
    const launched = shownActions.launchTerminal({ place: (id) => place(shownRef, id) });
    if (!launched) return;
    focusTerminal(shownRef, launched.terminalId);
    void launched.result;
  };

  const close = async () => {
    if (!shownRef || !shownActions.canWrite() || isTerminalCloseConfirmPending(window)) return;
    const { activeTerminalId } = readTerminals(shownRef);
    if (!activeTerminalId) return;
    if (!(await confirmTerminalClose([getTerminalLabel(activeTerminalId, m)], window))) return;
    shownActions.closeTerminalSession(activeTerminalId, shownRef);
    useTerminalUiStateStore.getState().closeTerminal(shownRef, activeTerminalId);
    focusActiveDrawerTerminal(shownRef);
  };

  /** The focused chat would run these on its own thread's terminals. */
  const run = useStableCallback((command: KeybindingCommand, event: KeyboardEvent) => {
    event.preventDefault();
    // The chat listens on the window too, and takes a focused terminal's keys even when prevented.
    event.stopImmediatePropagation();
    if (!shownRef) return;
    const store = useTerminalUiStateStore.getState();
    if (command === "terminal.next") cycleThreadTerminal(shownRef, "drawer", "next");
    else if (command === "terminal.previous") cycleThreadTerminal(shownRef, "drawer", "previous");
    else if (event.repeat) return;
    else if (command === "terminal.close") void close();
    else if (command === "terminal.new") launch(store.newTerminal);
    else {
      const { terminalGroups, activeTerminalGroupId } = readTerminals(shownRef);
      const group = terminalGroups.find(({ id }) => id === activeTerminalGroupId);
      if ((group?.terminalIds.length ?? 0) >= MAX_TERMINALS_PER_GROUP) return;
      launch(command === "terminal.split" ? store.splitTerminal : store.splitTerminalVertical);
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the bar's shortcuts while it is mounted
  useEffect(() => {
    const commands = [
      "terminal.new",
      "terminal.split",
      "terminal.splitVertical",
      "terminal.close",
      "terminal.next",
      "terminal.previous",
    ] as const;
    return registerCommands(
      Object.fromEntries(
        commands.map((command) => [command, (event: KeyboardEvent) => run(command, event)]),
      ),
      {
        capture: true,
        when: ({ target }) =>
          target instanceof Element && target.closest("[data-terminal-bar]") !== null,
      },
    );
  }, [run]);

  const showThread = (key: string) => {
    const ref = parseScopedThreadKey(key);
    if (!ref) return;
    const store = useTerminalUiStateStore.getState();
    const existing = terminalByThread.get(key);
    if (readTerminals(ref).terminalIds.length > 0) {
      store.setTerminalOpen(ref, true);
      focusActiveDrawerTerminal(ref);
    } else if (existing !== undefined) {
      store.ensureTerminal(ref, existing, { open: true, active: true });
    } else {
      void focusedActions.launchTerminal({
        place: (id) => store.ensureTerminal(ref, id, { open: true }),
      })?.result;
    }
  };

  if (!shownRef) return null;
  const label = (command: KeybindingCommand) =>
    shortcutLabelForCommand(keybindings, command, {
      context: { terminalFocus: true, terminalOpen: true },
    }) ?? undefined;
  // By id, since the server lists terminals by their last activity.
  const threadKeys = [...new Set([...listed, threadKey!])].toSorted();

  return (
    <div
      data-terminal-bar
      data-panel-animations={animations.active ? "true" : "false"}
      style={{ "--panel-animation-duration": `${animations.durationMs}ms` } as CSSProperties}
      inert={background}
      className="flex shrink-0 flex-col"
    >
      <ChatTerminalDrawers
        activeThreadKey={threadKey}
        activeTerminalOpen={open}
        composerHeight={0}
        launchContext={null}
        onTerminalOpenChange={hide}
        toggleShortcutLabel={label("terminal.toggle")}
        splitShortcutLabel={label("terminal.split")}
        splitVerticalShortcutLabel={label("terminal.splitVertical")}
        newShortcutLabel={label("terminal.new")}
        closeShortcutLabel={label("terminal.close")}
        keybindings={keybindings}
        onAddTerminalContext={(selection: TerminalContextSelection) =>
          composerRef?.current?.addTerminalContext(selection)
        }
      />
      {open ? (
        <div
          role="group"
          aria-label="Terminals by session"
          className="flex h-7 shrink-0 overflow-x-auto border-t border-border bg-sidebar text-xs [scrollbar-width:none]"
        >
          {threadKeys.map((key) => (
            <ThreadTerminals
              key={key}
              threadKey={key}
              shown={key === threadKey}
              onShow={() => showThread(key)}
            />
          ))}
          {focusedKey && !threadKeys.includes(focusedKey) ? (
            <ThreadTerminals
              threadKey={focusedKey}
              empty
              shown={false}
              onShow={() => showThread(focusedKey)}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ThreadTerminals({
  threadKey,
  shown,
  empty = false,
  onShow,
}: {
  readonly threadKey: string;
  readonly shown: boolean;
  /** No terminal yet: showing it opens one. */
  readonly empty?: boolean;
  readonly onShow: () => void;
}) {
  const title = useThreadTab(parseScopedThreadKey(threadKey)).title ?? "New thread";
  const Icon = empty ? PlusIcon : TerminalSquareIcon;
  return (
    <button
      type="button"
      data-terminal-thread={threadKey}
      aria-pressed={shown}
      aria-label={empty ? `New terminal in ${title}` : `Terminals of ${title}`}
      className={cn(
        "flex max-w-52 min-w-20 shrink-0 items-center gap-1.5 border-r border-border px-2.5 outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        shown ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
      onClick={onShow}
    >
      <Icon aria-hidden className="size-3 shrink-0" />
      <span className="truncate">{title}</span>
    </button>
  );
}
