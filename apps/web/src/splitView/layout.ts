import type { ThreadRouteTarget } from "../threadRoutes";

/** Fork feature: threads tiled in columns, each column a stack of panes. */
export interface Pane {
  readonly id: string;
  readonly target: ThreadRouteTarget;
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

const findPane = (layout: SplitLayout, key: string) =>
  allPanes(layout).find((pane) => targetKey(pane.target) === key);

export const activePane = (layout: SplitLayout) =>
  allPanes(layout).find((pane) => pane.id === layout.activePaneId) ?? allPanes(layout)[0];

export function retargetPane(
  layout: SplitLayout,
  paneId: string,
  target: ThreadRouteTarget,
): SplitLayout {
  return {
    ...layout,
    columns: layout.columns.map((column) => ({
      ...column,
      panes: column.panes.map((pane) => (pane.id === paneId ? { ...pane, target } : pane)),
    })),
  };
}

/** Follows the route: focuses the pane that shows it, or shows it in the active pane. */
export function syncRoute(layout: SplitLayout, target: ThreadRouteTarget): SplitLayout {
  const routeKey = targetKey(target);
  if (layout.routeKey === routeKey && layout.columns.length > 0) return layout;
  const shown = findPane(layout, routeKey);
  if (shown) return { ...layout, routeKey, activePaneId: shown.id };
  const active = activePane(layout);
  if (active) {
    return { ...retargetPane(layout, active.id, target), activePaneId: active.id, routeKey };
  }
  const pane = { id: "main", target, size: 1 };
  return { columns: [{ id: "main", size: 1, panes: [pane] }], activePaneId: pane.id, routeKey };
}

export function closePane(layout: SplitLayout, paneId: string): SplitLayout {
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

/** Shows `target` beside or in place of `overId`. A thread already on screen moves there. */
export function placePane(
  layout: SplitLayout,
  target: ThreadRouteTarget,
  overId: string,
  zone: DropZone,
  newId: string,
): SplitLayout {
  const existing = findPane(layout, targetKey(target));
  if (existing?.id === overId) return { ...layout, activePaneId: overId };
  const id = existing?.id ?? newId;
  const base = existing ? closePane(layout, existing.id) : layout;
  const columnIndex = base.columns.findIndex((column) =>
    column.panes.some((pane) => pane.id === overId),
  );
  const column = base.columns[columnIndex];
  if (!column) return layout;
  const rowIndex = column.panes.findIndex((pane) => pane.id === overId);
  const columns = [...base.columns];
  if (zone === "left" || zone === "right") {
    columns.splice(columnIndex + (zone === "right" ? 1 : 0), 0, {
      id: `column:${newId}`,
      size: average(columns),
      panes: [{ id, target, size: 1 }],
    });
  } else {
    const panes = [...column.panes];
    if (zone === "center") panes[rowIndex] = { id, target, size: panes[rowIndex]!.size };
    else {
      panes.splice(rowIndex + (zone === "bottom" ? 1 : 0), 0, {
        id,
        target,
        size: average(panes),
      });
    }
    columns[columnIndex] = { ...column, panes };
  }
  return { ...base, columns, activePaneId: id };
}

/** Places several threads, such as a dragged group, as new columns of two. */
export function placePanes(
  layout: SplitLayout,
  targets: readonly ThreadRouteTarget[],
  overId: string,
  zone: DropZone,
  newId: () => string,
): SplitLayout {
  // A multi-selection often includes the thread already open in the pane under the pointer. It
  // stays where it is, so the first thread that does move gets the side the user aimed at.
  const shown = allPanes(layout).find((pane) => pane.id === overId);
  const moving = targets.filter(
    (target) => !shown || targetKey(target) !== targetKey(shown.target),
  );
  // Replacing the pane would close a thread the user dragged, so the middle opens beside it.
  const first = zone === "center" && moving.length < targets.length ? "right" : zone;
  let next = layout;
  let over = overId;
  moving.forEach((target, index) => {
    next = placePane(
      next,
      target,
      over,
      index === 0 ? first : index % 2 ? "bottom" : "right",
      newId(),
    );
    over = next.activePaneId ?? over;
  });
  return next;
}

/** Shows `target` in a new pane right of the active one. A thread already on screen stays put. */
export function placeBeside(
  layout: SplitLayout,
  target: ThreadRouteTarget,
  newId: string,
): SplitLayout {
  const active = activePane(layout);
  if (!active || findPane(layout, targetKey(target))) return layout;
  return placePane(layout, target, active.id, "right", newId);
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
 * The half of the pane a drop at (x, y), in fractions of it, would take. The middle replaces it.
 * The sides win over their whole height, so a drop on the right never splits top and bottom.
 */
export function dropZoneAt(x: number, y: number): DropZone {
  if (x < 0.3) return "left";
  if (x > 0.7) return "right";
  if (y < 0.3) return "top";
  if (y > 0.7) return "bottom";
  return "center";
}
