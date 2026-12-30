/* oxlint-disable t3code/no-untranslated-copy -- Fork-only code: catalog edits would conflict on every upstream release. */
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";
import { useRouter } from "@tanstack/react-router";
import { useMessages } from "gt-react";
import { SquarePenIcon, XIcon } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { resolveThreadLastVisitedAt, resolveThreadStatusPill } from "../components/Sidebar.logic";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useComposerDraftStore } from "../composerDraftStore";
import { cn } from "../lib/utils";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useQuietThreadShell } from "../state/entities";
import { useEnvironmentShellStatus } from "../state/shell";
import { threadFamilies } from "../state/threads";
import { textDirection } from "../textDirection";
import { isThreadRouteSnapshotAuthoritative, type ThreadRouteTarget } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../workspaceTitlebar";
import { type Pane, placePane, promoteTab, targetKey } from "./layout";
import { updateLayout } from "./store";
import { closeTabAndFollow, followLayout, showTab } from "./tabActions";
import { findTabDrop, useTabDrag } from "./tabDrag";

const DRAG_THRESHOLD_PX = 5;

export function useThreadTab(ref: ScopedThreadRef | null) {
  const shell = useQuietThreadShell(ref);
  const live = isThreadRouteSnapshotAuthoritative(
    useEnvironmentShellStatus(ref?.environmentId ?? null),
  );
  // The shell leaves older settled threads out until somebody asks for them. It would drop the row
  // again without the request, so the tab holds on to it.
  const [unlisted, setUnlisted] = useState(false);
  if (ref !== null && live && shell === null && !unlisted) setUnlisted(true);
  const environmentId = ref?.environmentId;
  const threadId = ref?.threadId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the thread's family in the thread family registry while its tab is open
  useEffect(() => {
    if (!unlisted || !environmentId || !threadId) return;
    return threadFamilies.mount(appAtomRegistry, environmentId, threadId);
  }, [environmentId, threadId, unlisted]);
  const visitedHere = useUiStateStore((state) =>
    ref === null ? undefined : state.threadLastVisitedAtById[scopedThreadKey(ref)],
  );
  const status = shell
    ? resolveThreadStatusPill({
        thread: {
          ...shell,
          lastVisitedAt: resolveThreadLastVisitedAt(shell.lastVisitedAt, visitedHere),
        },
      })
    : null;
  return { title: shell?.title ?? null, status };
}

/** A tab's title and status, for a thread or for a new thread that is not sent yet. */
function useTab(target: ThreadRouteTarget) {
  const draftId = target.kind === "draft" ? target.draftId : null;
  const prompt = useComposerDraftStore((store) =>
    draftId === null ? "" : (store.getComposerDraft(draftId)?.prompt ?? ""),
  );
  const sentAs = useComposerDraftStore((store) =>
    draftId === null || store.getDraftSession(draftId) !== null
      ? null
      : store.getPromotedDraftRedirect(draftId),
  );
  const thread = useThreadTab(target.kind === "server" ? target.threadRef : sentAs);
  const preview = composerFileLinksToPlainText(
    replaceComposerContextReferences(prompt, (occurrence) => occurrence.label),
  )
    .trim()
    .split("\n", 1)[0];
  return { sentAs, status: thread.status, title: thread.title ?? (preview || "New thread") };
}

export function TabStrip({
  pane,
  active,
  background,
  atTop,
  atLeft,
  atRight,
}: {
  readonly pane: Pane;
  readonly active: boolean;
  readonly background: boolean;
  readonly atTop: boolean;
  readonly atLeft: boolean;
  readonly atRight: boolean;
}) {
  const dropIndex = useTabDrag(({ drag }) =>
    drag?.drop?.paneId === pane.id ? drag.drop.index : undefined,
  );
  return (
    <div
      inert={background}
      className={cn(
        "flex shrink-0 border-b border-border bg-sidebar",
        // The top row is the window's title bar: it moves the window and clears its controls.
        atTop ? "drag-region h-[var(--workspace-topbar-height)]" : "h-9",
        atTop && atLeft && COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
        atTop && atRight && "wco:pr-(--workspace-native-controls-inset)",
      )}
    >
      <div
        role="tablist"
        aria-label="Open threads"
        data-drag-region-clipped-no-drag
        className="flex min-w-0 overflow-x-auto [scrollbar-width:none]"
      >
        {pane.tabs.map((tab, index) => (
          <Tab
            key={targetKey(tab)}
            paneId={pane.id}
            target={tab}
            selected={targetKey(tab) === targetKey(pane.target)}
            paneActive={active}
            dropBefore={dropIndex === index}
            dropAfter={dropIndex === pane.tabs.length && index === pane.tabs.length - 1}
          />
        ))}
      </div>
    </div>
  );
}

function Tab({
  paneId,
  target,
  selected,
  paneActive,
  dropBefore,
  dropAfter,
}: {
  readonly paneId: string;
  readonly target: ThreadRouteTarget;
  readonly selected: boolean;
  readonly paneActive: boolean;
  readonly dropBefore: boolean;
  readonly dropAfter: boolean;
}) {
  const router = useRouter();
  const m = useMessages();
  const { title, status, sentAs } = useTab(target);
  const ref = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const cancelDrag = useRef<(() => void) | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the strip, a DOM container, to the tab that was just shown
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the tab on screen follows its own redirect; one in the background has no view to do it
  useEffect(() => {
    if (sentAs && !selected) {
      updateLayout((layout) => promoteTab(layout, target, { kind: "server", threadRef: sentAs }));
    }
  }, [selected, sentAs, target]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a tab closed mid-drag must not leave its ghost behind
  useEffect(() => () => cancelDrag.current?.(), []);

  const endDrag = () => {
    press.current = null;
    cancelDrag.current?.();
    cancelDrag.current = null;
  };
  const startDrag = () => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      endDrag();
    };
    window.addEventListener("keydown", onKeyDown, true);
    cancelDrag.current = () => {
      window.removeEventListener("keydown", onKeyDown, true);
      useTabDrag.setState({ drag: null });
    };
  };
  const onPointerMove = (event: ReactPointerEvent) => {
    const { clientX: x, clientY: y } = event;
    if (!press.current) return;
    if (!cancelDrag.current) {
      if (Math.hypot(x - press.current.x, y - press.current.y) < DRAG_THRESHOLD_PX) return;
      startDrag();
    }
    useTabDrag.setState({ drag: { target, title, x, y, drop: findTabDrop(x, y) } });
  };
  const onPointerUp = () => {
    const drop = useTabDrag.getState().drag?.drop;
    const dragged = cancelDrag.current !== null;
    endDrag();
    if (!dragged || !drop) return;
    updateLayout((layout) =>
      // oxlint-disable-next-line effecttsgo/crypto-random-uuid -- Fork-only code, outside any Effect runtime.
      placePane(layout, target, drop.paneId, drop.zone, crypto.randomUUID(), drop.index),
    );
    followLayout(router);
  };

  return (
    <div
      ref={ref}
      data-split-tab={targetKey(target)}
      className={cn(
        "group/tab relative flex w-48 min-w-24 shrink items-center border-r border-border text-xs select-none",
        selected ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground",
        selected && "before:absolute before:inset-x-0 before:top-0 before:h-0.5",
        selected && (paneActive ? "before:bg-primary" : "before:bg-border"),
      )}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        if (event.target instanceof Element && event.target.closest("[data-split-close]")) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        press.current = { x: event.clientX, y: event.clientY };
        showTab(router, paneId, target);
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onLostPointerCapture={endDrag}
      onMouseDown={(event) => {
        // A middle press would start autoscroll instead of closing the tab.
        if (event.button === 1) event.preventDefault();
      }}
      onAuxClick={(event) => {
        if (event.button === 1) closeTabAndFollow(router, paneId, target);
      }}
    >
      <SharedTooltipTrigger
        label={title}
        render={
          <button
            type="button"
            role="tab"
            aria-selected={selected}
            className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-3 text-left outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            // The press already showed the tab; a click without one comes from the keyboard.
            onClick={(event) => {
              if (event.detail === 0) showTab(router, paneId, target);
            }}
          />
        }
      >
        {status ? (
          <span
            role="img"
            aria-label={m(status.label)}
            className={cn(
              "size-2 shrink-0 rounded-full",
              status.dotClass,
              status.pulse && "motion-safe:animate-status-pulse",
            )}
          />
        ) : target.kind === "draft" ? (
          <SquarePenIcon aria-hidden className="size-3 shrink-0" />
        ) : null}
        <span className="min-w-0 truncate" dir={textDirection(title)}>
          {title}
        </span>
      </SharedTooltipTrigger>
      <button
        type="button"
        data-split-close
        aria-label={`Close ${title}`}
        className={cn(
          "mx-1.5 flex size-5 shrink-0 items-center justify-center rounded-sm outline-hidden group-hover/tab:opacity-100 hover:bg-accent focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          !selected && "opacity-0",
        )}
        onClick={() => closeTabAndFollow(router, paneId, target)}
      >
        <XIcon className="size-3.5" />
      </button>
      {dropBefore || dropAfter ? (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-primary",
            dropBefore ? "left-0" : "right-0",
          )}
        />
      ) : null}
    </div>
  );
}

export function TabDragGhost() {
  const drag = useTabDrag((state) => state.drag);
  if (!drag) return null;
  return createPortal(
    <div
      aria-hidden
      className="pointer-events-none fixed top-0 left-0 z-[100] max-w-60 truncate rounded-md border bg-popover px-3 py-1.5 text-xs shadow-lg"
      style={{ transform: `translate(${drag.x + 12}px, ${drag.y + 12}px)` }}
    >
      {drag.title}
    </div>,
    document.body,
  );
}
