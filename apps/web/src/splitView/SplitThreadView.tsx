/* oxlint-disable t3code/no-untranslated-copy, effecttsgo/crypto-random-uuid -- Fork-only code: catalog edits would conflict on every upstream release. */
import { type NavigateOptions, RouterContextProvider, useRouter } from "@tanstack/react-router";
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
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
import {
  ComposerHandleContext,
  type ComposerHandleRef,
  useComposerHandleContext,
} from "../composerHandleContext";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { cn } from "../lib/utils";
import type { AppRouter } from "../router";
import { resolveThreadRouteTarget, type ThreadRouteTarget } from "../threadRoutes";
import {
  activePane,
  allPanes,
  allTabs,
  type DropZone,
  dropZoneAt,
  type PaneRect,
  paneRects,
  placePanes,
  resizeItems,
  retargetPane,
  selectTab,
  syncRoute,
  targetKey,
} from "./layout";
import { NarrowPaneContext, PaneMediaContext } from "./narrowPane";
import { openTabFor } from "./newTab";
import { updateLayout, useSplitViewStore } from "./store";
import { TabDragGhost, TabStrip } from "./TabStrip";
import { closeTabAndFollow, followLayout, openTarget } from "./tabActions";
import { installTabCommands } from "./tabCommands";
import { useTabDrag } from "./tabDrag";
import { TerminalBar } from "./TerminalBar";
import { SharedTerminalBarContext } from "./terminalBarState";

const percent = (fraction: number) => `${fraction * 100}%`;

function focusPane(router: AppRouter, paneId: string) {
  const { layout } = useSplitViewStore.getState();
  const pane = allPanes(layout).find((candidate) => candidate.id === paneId);
  if (!pane || layout.activePaneId === paneId) return;
  updateLayout((current) => selectTab(current, paneId, pane.target));
  followLayout(router);
}

const COMPOSER = '[data-testid="composer-editor"]';

/** Tab and Shift+Tab in a prompt go to the next pane's, once the prompt has no use for the key. */
function focusAdjacentPrompt(
  event: ReactKeyboardEvent,
  router: AppRouter,
  composerRef: ComposerHandleRef | null,
) {
  if (event.key !== "Tab" || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.defaultPrevented || event.nativeEvent.isComposing) return;
  const from = event.target instanceof Element ? event.target.closest(COMPOSER) : null;
  const fromId = from?.closest("[data-split-pane]")?.getAttribute("data-split-pane");
  // Layout order, left to right then down. A prompt that waits on a choice cannot take the focus.
  const ids = allPanes(useSplitViewStore.getState().layout)
    .map((pane) => pane.id)
    .filter((id) =>
      event.currentTarget.querySelector(
        // Nor can one behind an open image.
        `[data-split-pane="${CSS.escape(id)}"]:not(:has([data-split-media] > *)) ${COMPOSER}[contenteditable="true"]`,
      ),
    );
  const index = ids.findIndex((id) => id === fromId);
  if (index === -1 || ids.length < 2) return;
  event.preventDefault();
  focusPane(router, ids[(index + (event.shiftKey ? -1 : 1) + ids.length) % ids.length]!);
  // The handle follows the active pane once React has committed it.
  requestAnimationFrame(() => composerRef?.current?.focusAtEnd());
}

/**
 * The router as one pane uses it. The app has one route, the active pane's. A redirect in another
 * pane changes that pane only, a thread that is gone closes its tab, not the whole view, and a link
 * from one thread to another opens a tab.
 */
function createPaneRouter(router: AppRouter, paneId: string): AppRouter {
  const navigate = (options: NavigateOptions) => {
    const { layout } = useSplitViewStore.getState();
    const shown = allPanes(layout).find((pane) => pane.id === paneId)?.target;
    if (!options.replace) {
      // A new thread that is sent, or handed over, becomes the thread it goes to.
      if (shown?.kind === "server") openTabFor(options);
      return router.navigate(options);
    }
    if (
      options.to === "/" &&
      shown &&
      closeTabAndFollow(router, paneId, shown, { reopenable: false })
    ) {
      return Promise.resolve();
    }
    const target =
      typeof options.params === "object" ? resolveThreadRouteTarget(options.params) : null;
    if (target && layout.activePaneId !== paneId && allPanes(layout).length > 1) {
      updateLayout((current) => retargetPane(current, paneId, target));
      return Promise.resolve();
    }
    return router.navigate(options);
  };
  return Object.create(router, { navigate: { value: navigate } });
}

let started = false;

/** Reopens the saved tabs when the app starts on home, before home opens a new draft. */
export function useRestoreSplitView() {
  const router = useRouter();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- navigates once per app start; a layout effect, so it runs before home's effect opens a draft
  useLayoutEffect(() => {
    if (started) return;
    started = true;
    const { layout } = useSplitViewStore.getState();
    const active = activePane(layout);
    if (router.state.location.pathname === "/" && active && allTabs(layout).length > 1) {
      openTarget(router, active.target, true);
    }
  }, [router]);
}

/** Tiles the open threads. With one tab it renders exactly what upstream does. */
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
  const router = useRouter();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the tab shortcuts and a history listener while the view is mounted
  useEffect(() => {
    const view = containerRef.current;
    return view ? installTabCommands(router, view) : undefined;
  }, [router]);
  const narrow = useMediaQuery("max-md");
  const active = activePane(layout);
  const rects = paneRects(layout);
  const split = rects.length > 1 && !narrow;
  const tabbed = allTabs(layout).length > 1 && !narrow;
  // Sorted by id: a layout change must restyle panes, since moving a DOM node resets its scroll.
  const shown = split
    ? [...rects].sort((a, b) => (a.pane.id < b.pane.id ? -1 : 1))
    : rects.filter((rect) => rect.pane.id === active?.id);

  const visible = [active, ...shown.map((rect) => rect.pane)];

  return (
    <div className="flex h-svh min-w-0 flex-1 flex-col overflow-hidden md:h-dvh">
      <div
        ref={containerRef}
        data-split-view
        className="relative min-h-0 flex-1 overflow-hidden"
        onKeyDown={split ? (event) => focusAdjacentPrompt(event, router, composerRef) : undefined}
      >
        <SharedTerminalBarContext value>
          {shown.map((rect) => (
            <SplitPane
              key={rect.pane.id}
              rect={rect}
              split={split}
              tabbed={tabbed}
              active={rect.pane.id === active?.id}
              background={background}
            />
          ))}
        </SharedTerminalBarContext>
        {split ? <Dividers container={containerRef} /> : null}
        <TabDragGhost />
      </div>
      <TerminalBar
        focused={active?.target}
        visibleThreadKeys={visible.flatMap((pane) => (pane ? [targetKey(pane.target)] : []))}
        background={background}
      />
    </div>
  );
}

function SplitPane({
  rect,
  split,
  tabbed,
  active,
  background,
}: {
  readonly rect: PaneRect;
  readonly split: boolean;
  readonly tabbed: boolean;
  readonly active: boolean;
  readonly background: boolean;
}) {
  const { pane } = rect;
  const router = useRouter();
  const [paneRouter] = useState(() => createPaneRouter(router, pane.id));
  const appComposerRef = useComposerHandleContext();
  const [mediaFrame, setMediaFrame] = useState<HTMLDivElement | null>(null);
  const dragging = useThreadContextDragGhost() !== null;
  const atLeft = rect.left < 0.001;
  const atTop = rect.top < 0.001;
  const atRight = rect.left + rect.width > 0.999;
  const dropZone = useTabDrag(({ drag }) =>
    drag?.drop?.paneId === pane.id && drag.drop.index === undefined ? drag.drop.zone : null,
  );
  const activate = (target: EventTarget) => {
    if (!split || background) return;
    if (target instanceof Element && target.closest("[data-split-tab]")) return;
    focusPane(router, pane.id);
  };

  return (
    <section
      data-split-pane={pane.id}
      data-split-active={active}
      className={cn(
        "absolute flex min-h-0 min-w-0 flex-col",
        split && !atLeft && "border-l border-border",
        split && !atTop && "border-t border-border",
      )}
      style={{
        left: percent(rect.left),
        top: percent(rect.top),
        width: percent(rect.width),
        height: percent(rect.height),
      }}
      onPointerDownCapture={(event) => activate(event.target)}
      onFocusCapture={(event) => {
        // Only a focus the user moved by keyboard; panes also restore their own focus on mount.
        if (event.target.matches(":focus-visible") && event.relatedTarget !== null) {
          activate(event.target);
        }
      }}
    >
      {tabbed ? (
        <TabStrip
          pane={pane}
          active={active}
          background={background}
          atTop={atTop}
          atLeft={atLeft}
          atRight={atRight}
        />
      ) : null}
      <div
        data-split-body
        className={cn(
          "relative flex min-h-0 min-w-0 flex-1 [&>[data-slot=sidebar-inset]]:h-full!",
          // Layout containment anchors the chat's window-fixed title bar controls to the pane.
          tabbed && "contain-layout",
        )}
        style={
          tabbed
            ? ({
                // The tabs are the title bar here, so the chat header gives up its part of it.
                "--workspace-topbar-height": "40px",
                "--workspace-controls-top": "0px",
                "--workspace-controls-right": "0.75rem",
                "--workspace-native-controls-inset": "0px",
                "--workspace-titlebar-content-left": "0.75rem",
              } as CSSProperties)
            : undefined
        }
      >
        <RouterContextProvider router={paneRouter}>
          <NarrowPaneContext value={split}>
            <ComposerHandleContext value={active ? appComposerRef : null}>
              <PaneMediaContext value={split ? mediaFrame : null}>
                <ThreadRouteView
                  target={pane.target}
                  background={background}
                  inactivePane={!active}
                />
              </PaneMediaContext>
            </ComposerHandleContext>
          </NarrowPaneContext>
        </RouterContextProvider>
        {split ? (
          <div
            ref={setMediaFrame}
            data-split-media
            // Containment makes a dialog in here fill the pane, where it would fill the window.
            className="pointer-events-none absolute inset-0 z-50 contain-layout [container-type:size] [&>*]:pointer-events-auto"
          />
        ) : null}
        {dropZone ? <DropPreview zone={dropZone} /> : null}
      </div>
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

function DropPreview({ zone }: { readonly zone: DropZone }) {
  return (
    <div
      aria-hidden
      data-split-zone={zone}
      className={cn(
        "pointer-events-none absolute z-50 rounded-md border-2 border-primary/70 bg-primary/15",
        ZONE_CLASS[zone],
      )}
    />
  );
}

/** Takes sidebar threads dropped on the tabs or above the composer, which keeps its own drop. */
function PaneDropZone({ paneId }: { readonly paneId: string }) {
  const router = useRouter();
  const ghost = useThreadContextDragGhost();
  const dropRef = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<{ rect: DOMRect; bodyTop: number } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the pane above its composer once per drag
  useLayoutEffect(() => {
    const pane = dropRef.current?.closest("[data-split-pane]");
    if (!pane) return;
    const bounds = pane.getBoundingClientRect();
    const composer = [...pane.querySelectorAll("[data-thread-context-drop]")].find(
      (element) => element !== dropRef.current,
    );
    const bottom = composer?.getBoundingClientRect().top ?? bounds.bottom;
    setArea({
      rect: new DOMRect(bounds.x, bounds.y, bounds.width, Math.max(bottom - bounds.y, 0)),
      bodyTop: pane.querySelector("[data-split-body]")?.getBoundingClientRect().top ?? bounds.y,
    });
  }, []);

  const over =
    ghost !== null &&
    area !== null &&
    ghost.x >= area.rect.left &&
    ghost.x < area.rect.right &&
    ghost.y >= area.rect.top &&
    ghost.y < area.rect.bottom;
  const zone = !over
    ? null
    : ghost.y < area.bodyTop
      ? "center"
      : dropZoneAt(
          (ghost.x - area.rect.left) / area.rect.width,
          (ghost.y - area.bodyTop) / (area.rect.bottom - area.bodyTop),
        );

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
      followLayout(router);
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
        style={{ height: area?.rect.height ?? 0 }}
      />
      {zone && area ? (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0"
          style={{ top: area.bodyTop - area.rect.top }}
        >
          <DropPreview zone={zone} />
        </div>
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
