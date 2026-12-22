/* oxlint-disable t3code/no-untranslated-copy, effecttsgo/crypto-random-uuid -- Fork-only code: catalog edits would conflict on every upstream release. */
import { type NavigateOptions, RouterContextProvider, useRouter } from "@tanstack/react-router";
import { XIcon } from "lucide-react";
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  THREAD_CONTEXT_DROP_EVENT,
  threadContextDropTargetProps,
  useThreadContextDragGhost,
} from "../components/chat/threadContextDrag";
import type { ThreadContextDropRef } from "../components/chat/threadContextDrop.logic";
import { ThreadRouteView } from "../components/ThreadRouteView";
import { Button } from "../components/ui/button";
import { ComposerHandleContext, useComposerHandleContext } from "../composerHandleContext";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { cn } from "../lib/utils";
import type { AppRouter } from "../router";
import {
  buildDraftThreadRouteParams,
  buildThreadRouteParams,
  resolveThreadRouteTarget,
  type ThreadRouteTarget,
} from "../threadRoutes";
import {
  activePane,
  allPanes,
  closePane,
  type DropZone,
  dropZoneAt,
  type PaneRect,
  paneRects,
  placePanes,
  resizeItems,
  retargetPane,
  syncRoute,
  targetKey,
} from "./layout";
import { NarrowPaneContext } from "./narrowPane";
import { updateLayout, useSplitViewStore } from "./store";

const percent = (fraction: number) => `${fraction * 100}%`;

function openTarget(router: AppRouter, target: ThreadRouteTarget, replace = false) {
  void (target.kind === "server"
    ? router.navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(target.threadRef),
        replace,
      })
    : router.navigate({
        to: "/draft/$draftId",
        params: buildDraftThreadRouteParams(target.draftId),
        replace,
      }));
}

/** Points the route at the active pane, after a change that moved it. */
function openActivePane(router: AppRouter) {
  const { layout } = useSplitViewStore.getState();
  const active = activePane(layout);
  if (active && targetKey(active.target) !== layout.routeKey) openTarget(router, active.target);
}

function closeAndFollow(router: AppRouter, paneId: string) {
  updateLayout((layout) => closePane(layout, paneId));
  openActivePane(router);
}

function focusPane(router: AppRouter, paneId: string) {
  if (useSplitViewStore.getState().layout.activePaneId === paneId) return;
  updateLayout((layout) => ({ ...layout, activePaneId: paneId }));
  openActivePane(router);
}

/**
 * The router as one pane uses it. The app has one route, the active pane's. A redirect in another
 * pane changes that pane only, and a thread that is gone closes its pane, not the whole view.
 */
function createPaneRouter(router: AppRouter, paneId: string): AppRouter {
  const navigate = (options: NavigateOptions) => {
    const { layout } = useSplitViewStore.getState();
    if (options.replace && allPanes(layout).length > 1) {
      if (options.to === "/") {
        closeAndFollow(router, paneId);
        return Promise.resolve();
      }
      const target =
        typeof options.params === "object" ? resolveThreadRouteTarget(options.params) : null;
      if (target && layout.activePaneId !== paneId) {
        updateLayout((current) => retargetPane(current, paneId, target));
        return Promise.resolve();
      }
    }
    return router.navigate(options);
  };
  return Object.create(router, { navigate: { value: navigate } });
}

let started = false;

/** Reopens the saved panes when the app starts on home, before home opens a new draft. */
export function useRestoreSplitView() {
  const router = useRouter();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- navigates once per app start; a layout effect, so it runs before home's effect opens a draft
  useLayoutEffect(() => {
    if (started) return;
    started = true;
    const { layout } = useSplitViewStore.getState();
    const active = activePane(layout);
    if (router.state.location.pathname === "/" && active && allPanes(layout).length > 1) {
      openTarget(router, active.target, true);
    }
  }, [router]);
}

/** Tiles the open threads. With one pane it renders exactly what upstream does. */
export function SplitThreadView({
  target,
  background,
}: {
  readonly target: ThreadRouteTarget;
  readonly background: boolean;
}) {
  const composerRef = useComposerHandleContext();
  const containerRef = useRef<HTMLDivElement>(null);
  const stored = useSplitViewStore((state) => state.layout);
  const layout = syncRoute(stored, target);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- commits the layout derived from the route
  useLayoutEffect(() => {
    if (layout === stored) return;
    updateLayout(() => layout);
    // Opening a visible thread from the sidebar only moves the focus to its pane.
    if (layout.columns === stored.columns && layout.activePaneId !== stored.activePaneId) {
      // Not cancelled on cleanup: committing the layout above runs this effect again.
      requestAnimationFrame(() => composerRef?.current?.focusAtEnd());
    }
  }, [composerRef, layout, stored]);
  const narrow = useMediaQuery("max-md");
  const active = activePane(layout);
  const rects = paneRects(layout);
  const split = rects.length > 1 && !narrow;
  // Sorted by id: a layout change must restyle panes, since moving a DOM node resets its scroll.
  const shown = split
    ? [...rects].sort((a, b) => (a.pane.id < b.pane.id ? -1 : 1))
    : rects.filter((rect) => rect.pane.id === active?.id);

  return (
    <div
      ref={containerRef}
      data-split-view
      className="relative h-svh min-w-0 flex-1 overflow-hidden md:h-dvh"
    >
      {shown.map((rect) => (
        <SplitPane
          key={rect.pane.id}
          rect={rect}
          split={split}
          active={rect.pane.id === active?.id}
          background={background}
        />
      ))}
      {split ? <Dividers container={containerRef} /> : null}
    </div>
  );
}

function SplitPane({
  rect,
  split,
  active,
  background,
}: {
  readonly rect: PaneRect;
  readonly split: boolean;
  readonly active: boolean;
  readonly background: boolean;
}) {
  const { pane } = rect;
  const router = useRouter();
  const [paneRouter] = useState(() => createPaneRouter(router, pane.id));
  const appComposerRef = useComposerHandleContext();
  const dragging = useThreadContextDragGhost() !== null;
  const atLeft = rect.left < 0.001;
  const atTop = rect.top < 0.001;
  const activate = (target: EventTarget) => {
    if (!split || background) return;
    if (target instanceof Element && target.closest("[data-split-close]")) return;
    focusPane(router, pane.id);
  };

  return (
    <section
      data-split-pane={pane.id}
      data-split-active={active}
      className={cn(
        "absolute flex min-h-0 min-w-0 [&>[data-slot=sidebar-inset]]:h-full!",
        // Layout containment anchors the chat's window-fixed title bar controls to the pane.
        split && "contain-layout [&_[data-chat-header]]:pr-10",
        split && !atLeft && "border-l border-border",
        split && !atTop && "border-t border-border",
      )}
      style={
        {
          left: percent(rect.left),
          top: percent(rect.top),
          width: percent(rect.width),
          height: percent(rect.height),
          ...(split
            ? {
                "--workspace-controls-top": "0px",
                "--workspace-controls-right": "2.75rem",
                "--workspace-native-controls-inset": "0px",
                ...(atLeft && atTop ? {} : { "--workspace-titlebar-content-left": "0.75rem" }),
              }
            : {}),
        } as CSSProperties
      }
      onPointerDownCapture={(event) => activate(event.target)}
      onFocusCapture={(event) => {
        // Only a focus the user moved by keyboard; panes also restore their own focus on mount.
        if (event.target.matches(":focus-visible") && event.relatedTarget !== null) {
          activate(event.target);
        }
      }}
    >
      <RouterContextProvider router={paneRouter}>
        <NarrowPaneContext value={split}>
          <ComposerHandleContext value={active ? appComposerRef : null}>
            <ThreadRouteView target={pane.target} background={background} inactivePane={!active} />
          </ComposerHandleContext>
        </NarrowPaneContext>
      </RouterContextProvider>
      {split ? (
        <>
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-x-0 top-0 z-50 h-0.5",
              active && "bg-primary",
            )}
          />
          <div className="absolute top-0 right-2 z-50 flex h-[var(--workspace-topbar-height)] items-center [-webkit-app-region:no-drag]">
            <Button
              data-split-close
              variant="ghost"
              size="icon-xs"
              aria-label="Close pane"
              onClick={() => closeAndFollow(router, pane.id)}
            >
              <XIcon />
            </Button>
          </div>
        </>
      ) : null}
      {dragging && !background ? <PaneDropZone paneId={pane.id} /> : null}
    </section>
  );
}

const ZONE_CLASS: Record<DropZone, string> = {
  left: "inset-y-0 left-0 w-1/2",
  right: "inset-y-0 right-0 w-1/2",
  top: "inset-x-0 top-0 h-1/2",
  bottom: "inset-x-0 bottom-0 h-1/2",
  center: "inset-0",
};

/** Takes sidebar threads dropped above the composer. The composer keeps its own drop. */
function PaneDropZone({ paneId }: { readonly paneId: string }) {
  const router = useRouter();
  const ghost = useThreadContextDragGhost();
  const dropRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<DOMRect | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the pane above its composer once per drag
  useLayoutEffect(() => {
    const pane = dropRef.current?.closest("[data-split-pane]");
    if (!pane) return;
    const bounds = pane.getBoundingClientRect();
    const composer = [...pane.querySelectorAll("[data-thread-context-drop]")].find(
      (element) => element !== dropRef.current,
    );
    const bottom = composer?.getBoundingClientRect().top ?? bounds.bottom;
    setArea(new DOMRect(bounds.x, bounds.y, bounds.width, Math.max(bottom - bounds.y, 0)));
  }, []);

  const over =
    ghost !== null &&
    area !== null &&
    ghost.x >= area.left &&
    ghost.x < area.right &&
    ghost.y >= area.top &&
    ghost.y < area.bottom;
  const zone = over
    ? dropZoneAt((ghost.x - area.left) / area.width, (ghost.y - area.top) / area.height)
    : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes the overlay to the sidebar's thread drop event
  useEffect(() => {
    const element = dropRef.current;
    if (!element || zone === null) return;
    const onDrop = (event: Event) => {
      const refs = (event as CustomEvent<ReadonlyArray<ThreadContextDropRef>>).detail;
      const targets = refs.map(({ environmentId, threadId }): ThreadRouteTarget => ({
        kind: "server",
        threadRef: { environmentId, threadId },
      }));
      updateLayout((layout) =>
        placePanes(layout, targets, paneId, zone, () => crypto.randomUUID()),
      );
      openActivePane(router);
    };
    element.addEventListener(THREAD_CONTEXT_DROP_EVENT, onDrop);
    return () => element.removeEventListener(THREAD_CONTEXT_DROP_EVENT, onDrop);
  }, [paneId, router, zone]);

  return (
    <>
      <div
        ref={dropRef}
        {...threadContextDropTargetProps()}
        className="absolute inset-x-0 top-0 z-50"
        style={{ height: area?.height ?? 0 }}
      />
      {zone ? (
        <div
          aria-hidden
          data-split-zone={zone}
          className={cn(
            "pointer-events-none absolute z-50 rounded-md border-2 border-primary/70 bg-primary/15",
            ZONE_CLASS[zone],
          )}
        />
      ) : null}
    </>
  );
}

function Dividers({ container }: { readonly container: React.RefObject<HTMLDivElement | null> }) {
  const layout = useSplitViewStore((state) => state.layout);
  const rects = paneRects(layout);
  const resizeColumn = (index: number, delta: number) =>
    updateLayout((current) => ({
      ...current,
      columns: resizeItems(current.columns, index, delta),
    }));
  const resizeRow = (columnId: string, index: number, delta: number) =>
    updateLayout((current) => ({
      ...current,
      columns: current.columns.map((column) =>
        column.id === columnId
          ? { ...column, panes: resizeItems(column.panes, index, delta) }
          : column,
      ),
    }));
  return layout.columns.map((column, columnIndex) =>
    column.panes.map((pane, rowIndex) => {
      const rect = rects.find((entry) => entry.pane.id === pane.id);
      if (!rect) return null;
      return (
        <div key={pane.id} className="contents">
          {rowIndex === 0 && columnIndex > 0 ? (
            <Divider
              container={container}
              axis="x"
              label="Resize columns"
              style={{ left: percent(rect.left), top: 0, height: "100%" }}
              onResize={(delta) => resizeColumn(columnIndex - 1, delta)}
            />
          ) : null}
          {rowIndex > 0 ? (
            <Divider
              container={container}
              axis="y"
              label="Resize rows"
              style={{
                left: percent(rect.left),
                top: percent(rect.top),
                width: percent(rect.width),
              }}
              onResize={(delta) => resizeRow(column.id, rowIndex - 1, delta)}
            />
          ) : null}
        </div>
      );
    }),
  );
}

function Divider({
  container,
  axis,
  label,
  style,
  onResize,
}: {
  readonly container: React.RefObject<HTMLDivElement | null>;
  readonly axis: "x" | "y";
  readonly label: string;
  readonly style: CSSProperties;
  readonly onResize: (delta: number) => void;
}) {
  const last = useRef<number | null>(null);
  const position = (event: ReactPointerEvent) => {
    const bounds = container.current?.getBoundingClientRect();
    if (!bounds) return 0;
    return axis === "x"
      ? (event.clientX - bounds.left) / bounds.width
      : (event.clientY - bounds.top) / bounds.height;
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      className={cn(
        "absolute z-50 touch-none outline-hidden hover:bg-primary/40 focus-visible:bg-primary/40 [-webkit-app-region:no-drag]",
        axis === "x" ? "-ml-0.5 w-1.5 cursor-col-resize" : "-mt-0.5 h-1.5 cursor-row-resize",
      )}
      style={style}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        last.current = position(event);
      }}
      onPointerMove={(event) => {
        if (last.current === null) return;
        const next = position(event);
        onResize(next - last.current);
        last.current = next;
      }}
      onLostPointerCapture={() => {
        last.current = null;
      }}
      onKeyDown={(event) => {
        const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
        if (step === undefined) return;
        event.preventDefault();
        onResize(step * 0.02);
      }}
    />
  );
}
