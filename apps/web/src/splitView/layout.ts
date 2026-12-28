import type { ThreadRouteTarget } from "../threadRoutes";

/** Fork feature: threads tiled in columns, each column a stack of panes, each pane a row of tabs. */
export interface Pane {
  readonly id: string;
  /** The tab on screen. */
  readonly target: ThreadRouteTarget;
  /** Includes `target`. A thread has one tab in the whole layout. */
  readonly tabs: readonly ThreadRouteTarget[];
  /** Keys of the tabs shown before `target`, newest last. May name tabs that are gone. */
  readonly recent?: readonly string[];
  /** Share of the column's height, relative to its siblings. */
  readonly size: number;
}

export interface Column {
  readonly id: string;
  readonly size: number;
  readonly panes: readonly Pane[];
}

export interface SplitLayout {
  readonly columns: readonly Column[];
  /** The pane that shows the app's route. Shortcuts and the sidebar highlight follow it. */
  readonly activePaneId: string | null;
  /** The route last applied, so only a route change moves the active pane. */
  readonly routeKey: string | null;
}

export type DropZone = "left" | "right" | "top" | "bottom" | "center";

export interface PaneRect {
  readonly pane: Pane;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export const EMPTY_LAYOUT: SplitLayout = { columns: [], activePaneId: null, routeKey: null };

export function targetKey(target: ThreadRouteTarget): string {
  return target.kind === "draft"
    ? `draft:${target.draftId}`
    : `${target.threadRef.environmentId}:${target.threadRef.threadId}`;
}

export const allPanes = (layout: SplitLayout) => layout.columns.flatMap((column) => column.panes);

export const allTabs = (layout: SplitLayout) => allPanes(layout).flatMap((pane) => pane.tabs);

const findPane = (layout: SplitLayout, key: string) =>
  allPanes(layout).find((pane) => pane.tabs.some((tab) => targetKey(tab) === key));

export const activePane = (layout: SplitLayout) =>
  allPanes(layout).find((pane) => pane.id === layout.activePaneId) ?? allPanes(layout)[0];

const createPane = (id: string, target: ThreadRouteTarget, size = 1): Pane => ({
  id,
  target,
  tabs: [target],
  size,
});

/** Shows another of the pane's tabs, and remembers the one it leaves. */
function showTarget(pane: Pane, target: ThreadRouteTarget): Pane {
  const left = targetKey(pane.target);
  const key = targetKey(target);
  if (left === key) return pane;
  const open = new Set(pane.tabs.map(targetKey));
  const recent = (pane.recent ?? []).filter((id) => id !== left && id !== key && open.has(id));
  return { ...pane, target, recent: [...recent, left] };
}

const mapPane = (
  layout: SplitLayout,
  paneId: string,
  update: (pane: Pane) => Pane,
): SplitLayout => ({
  ...layout,
  columns: layout.columns.map((column) => ({
    ...column,
    panes: column.panes.map((pane) => (pane.id === paneId ? update(pane) : pane)),
  })),
});

/** Shows `target` in the pane's current tab, in place of the thread there. */
export function retargetPane(
  layout: SplitLayout,
  paneId: string,
  target: ThreadRouteTarget,
): SplitLayout {
  return mapPane(layout, paneId, (pane) => replaceTab(pane, pane.target, target));
}

/** Points one tab at another thread, such as a sent draft at the thread it became. */
export function replaceTab(pane: Pane, from: ThreadRouteTarget, to: ThreadRouteTarget): Pane {
  const fromKey = targetKey(from);
  const toKey = targetKey(to);
  const swap = (tab: ThreadRouteTarget) => (targetKey(tab) === fromKey ? to : tab);
  return {
    ...pane,
    target: swap(pane.target),
    tabs: pane.tabs
      .filter((tab) => targetKey(tab) === fromKey || targetKey(tab) !== toKey)
      .map(swap),
  };
}

/** Follows a draft that became a thread while its tab was in the background. */
export function promoteTab(
  layout: SplitLayout,
  draft: ThreadRouteTarget,
  thread: ThreadRouteTarget,
): SplitLayout {
  const pane = findPane(layout, targetKey(draft));
  if (!pane) return layout;
  const open = findPane(layout, targetKey(thread));
  return open && open.id !== pane.id
    ? closeTab(layout, pane.id, draft)
    : mapPane(layout, pane.id, (current) => replaceTab(current, draft, thread));
}

/** Focuses a pane and shows one of its tabs. */
export function selectTab(
  layout: SplitLayout,
  paneId: string,
  target: ThreadRouteTarget,
): SplitLayout {
  const shown = allPanes(layout).find((pane) => pane.id === paneId);
  // Unchanged columns tell the view that only the focus moved.
  const next =
    shown && targetKey(shown.target) !== targetKey(target)
      ? mapPane(layout, paneId, (pane) => showTarget(pane, target))
      : layout;
  return { ...next, activePaneId: paneId };
}

/** Follows the route: shows the tab that has it, or shows it in the current tab. */
export function syncRoute(layout: SplitLayout, target: ThreadRouteTarget): SplitLayout {
  const routeKey = targetKey(target);
  if (layout.routeKey === routeKey && layout.columns.length > 0) return layout;
  const shown = findPane(layout, routeKey);
  if (shown) return { ...selectTab(layout, shown.id, target), routeKey };
  const active = activePane(layout);
  if (active) {
    return { ...retargetPane(layout, active.id, target), activePaneId: active.id, routeKey };
  }
  const pane = createPane("main", target);
  return { columns: [{ id: "main", size: 1, panes: [pane] }], activePaneId: pane.id, routeKey };
}

/** Opens `target` in a new tab after the current one. A thread that has a tab keeps it. */
export function openTab(layout: SplitLayout, target: ThreadRouteTarget): SplitLayout {
  const active = activePane(layout);
  if (!active || findPane(layout, targetKey(target))) return layout;
  const index = active.tabs.findIndex((tab) => targetKey(tab) === targetKey(active.target));
  return {
    ...mapPane(layout, active.id, (pane) => insertTab(pane, target, index + 1)),
    activePaneId: active.id,
  };
}

const insertTab = (pane: Pane, target: ThreadRouteTarget, index = pane.tabs.length): Pane => ({
  ...showTarget(pane, target),
  tabs: [...pane.tabs.slice(0, index), target, ...pane.tabs.slice(index)],
});

/** Closes a tab, and its pane with the last one. The last tab of all stays. */
export function closeTab(
  layout: SplitLayout,
  paneId: string,
  target: ThreadRouteTarget,
): SplitLayout {
  const key = targetKey(target);
  const pane = allPanes(layout).find((candidate) => candidate.id === paneId);
  const index = pane?.tabs.findIndex((tab) => targetKey(tab) === key) ?? -1;
  if (!pane || index === -1) return layout;
  if (pane.tabs.length === 1) return closePane(layout, paneId);
  const tabs = pane.tabs.filter((tab) => targetKey(tab) !== key);
  // Back to the tab used last, as in an editor, or to the neighbour when that is unknown.
  const previous = pane.recent?.findLast((id) => tabs.some((tab) => targetKey(tab) === id));
  const next = tabs.find((tab) => targetKey(tab) === previous) ?? tabs[Math.max(index - 1, 0)]!;
  return mapPane(layout, paneId, (current) => ({
    ...current,
    tabs,
    target: targetKey(current.target) === key ? next : current.target,
  }));
}

/** The tab `delta` steps from the current one, across panes and around the ends. */
export function adjacentTab(layout: SplitLayout, delta: 1 | -1) {
  const tabs = allPanes(layout).flatMap((pane) =>
    pane.tabs.map((target) => ({ paneId: pane.id, target })),
  );
  const active = activePane(layout);
  if (!active || tabs.length < 2) return null;
  const key = targetKey(active.target);
  const index = tabs.findIndex((tab) => targetKey(tab.target) === key);
  return tabs[(index + delta + tabs.length) % tabs.length]!;
}

function closePane(layout: SplitLayout, paneId: string): SplitLayout {
  const order = allPanes(layout);
  const index = order.findIndex((pane) => pane.id === paneId);
  if (index === -1 || order.length === 1) return layout;
  const neighbour = order[index - 1] ?? order[index + 1];
  return {
    ...layout,
    columns: layout.columns
      .map((column) => ({ ...column, panes: column.panes.filter((pane) => pane.id !== paneId) }))
      .filter((column) => column.panes.length > 0),
    activePaneId: layout.activePaneId === paneId ? neighbour!.id : layout.activePaneId,
  };
}

const average = (items: readonly { readonly size: number }[]) =>
  items.reduce((sum, item) => sum + item.size, 0) / Math.max(items.length, 1);

/**
 * Shows `target` in a new pane beside `overId`, or as one of its tabs at `index`. A thread that
 * has a tab moves there.
 */
export function placePane(
  layout: SplitLayout,
  target: ThreadRouteTarget,
  overId: string,
  zone: DropZone,
  newId: string,
  index?: number,
): SplitLayout {
  const key = targetKey(target);
  const existing = findPane(layout, key);
  // A pane's only tab has nowhere to go within it.
  if (
    existing?.id === overId &&
    (existing.tabs.length === 1 || (zone === "center" && index === undefined))
  ) {
    return selectTab(layout, overId, target);
  }
  const base = existing ? closeTab(layout, existing.id, target) : layout;
  const columnIndex = base.columns.findIndex((column) =>
    column.panes.some((pane) => pane.id === overId),
  );
  const column = base.columns[columnIndex];
  if (!column) return layout;
  if (zone === "center") {
    const from =
      existing?.id === overId ? existing.tabs.findIndex((tab) => targetKey(tab) === key) : -1;
    // `index` counts the dragged tab, which has left its place by now.
    const at = index !== undefined && from !== -1 && from < index ? index - 1 : index;
    return {
      ...mapPane(base, overId, (pane) => insertTab(pane, target, at)),
      activePaneId: overId,
    };
  }
  // A thread that was alone in its pane takes the pane along, so its view is not rebuilt.
  const id = existing?.tabs.length === 1 ? existing.id : newId;
  const rowIndex = column.panes.findIndex((pane) => pane.id === overId);
  const columns = [...base.columns];
  if (zone === "left" || zone === "right") {
    columns.splice(columnIndex + (zone === "right" ? 1 : 0), 0, {
      id: `column:${newId}`,
      size: average(columns),
      panes: [createPane(id, target)],
    });
  } else {
    const panes = [...column.panes];
    panes.splice(rowIndex + (zone === "bottom" ? 1 : 0), 0, createPane(id, target, average(panes)));
    columns[columnIndex] = { ...column, panes };
  }
  return { ...base, columns, activePaneId: id };
}

/** Places several threads, such as a dragged group: as tabs, or beside as new columns of two. */
export function placePanes(
  layout: SplitLayout,
  targets: readonly ThreadRouteTarget[],
  overId: string,
  zone: DropZone,
  newId: () => string,
): SplitLayout {
  if (zone === "center") {
    return targets.reduce((next, target) => placePane(next, target, overId, zone, newId()), layout);
  }
  // A multi-selection often includes the thread already open in the pane under the pointer. When
  // alone there it stays, so the first thread that does move gets the side the user aimed at.
  const shown = allPanes(layout).find((pane) => pane.id === overId);
  const moving = targets.filter(
    (target) => shown?.tabs.length !== 1 || targetKey(target) !== targetKey(shown.target),
  );
  let next = layout;
  let over = overId;
  moving.forEach((target, index) => {
    next = placePane(
      next,
      target,
      over,
      index === 0 ? zone : index % 2 ? "bottom" : "right",
      newId(),
    );
    over = next.activePaneId ?? over;
  });
  return next;
}

/** Moves the border after item `index` by `delta`, a fraction of the whole. */
export function resizeItems<T extends { readonly size: number }>(
  items: readonly T[],
  index: number,
  delta: number,
): readonly T[] {
  const before = items[index];
  const after = items[index + 1];
  if (!before || !after) return items;
  const total = items.reduce((sum, item) => sum + item.size, 0);
  const pair = before.size + after.size;
  const min = Math.min(0.1 * total, pair / 2);
  const size = Math.min(Math.max(before.size + delta * total, min), pair - min);
  return items.map((item, i) =>
    i === index ? { ...item, size } : i === index + 1 ? { ...item, size: pair - size } : item,
  );
}

/** Pane positions as fractions of the split view. */
export function paneRects(layout: SplitLayout): readonly PaneRect[] {
  const width = layout.columns.reduce((sum, column) => sum + column.size, 0);
  let left = 0;
  return layout.columns.flatMap((column) => {
    const height = column.panes.reduce((sum, pane) => sum + pane.size, 0);
    const columnLeft = left;
    left += column.size / width;
    let top = 0;
    return column.panes.map((pane) => {
      const rect = {
        pane,
        left: columnLeft,
        top,
        width: column.size / width,
        height: pane.size / height,
      };
      top += rect.height;
      return rect;
    });
  });
}

/**
 * The half of the pane a drop at (x, y), in fractions of it, would take. The middle adds a tab.
 * The sides win over their whole height, so a drop on the right never splits top and bottom.
 */
export function dropZoneAt(x: number, y: number): DropZone {
  if (x < 0.3) return "left";
  if (x > 0.7) return "right";
  if (y < 0.3) return "top";
  if (y > 0.7) return "bottom";
  return "center";
}
