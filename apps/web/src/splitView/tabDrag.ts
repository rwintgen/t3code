import { create } from "zustand";

import type { ThreadRouteTarget } from "../threadRoutes";
import { type DropZone, dropZoneAt } from "./layout";

/** Where a dragged tab would land: beside or in a pane, or between two of its tabs. */
export type TabDrop =
  | { readonly paneId: string; readonly zone: DropZone; readonly index?: undefined }
  | { readonly paneId: string; readonly zone: "center"; readonly index: number };

interface TabDrag {
  readonly target: ThreadRouteTarget;
  readonly title: string;
  readonly x: number;
  readonly y: number;
  readonly drop: TabDrop | null;
}

export const useTabDrag = create<{ readonly drag: TabDrag | null }>()(() => ({ drag: null }));

export function findTabDrop(x: number, y: number): TabDrop | null {
  const pane = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-split-pane]");
  const paneId = pane?.dataset.splitPane;
  const body = pane?.querySelector("[data-split-body]")?.getBoundingClientRect();
  if (!pane || !paneId || !body) return null;
  if (y < body.top) {
    const index = [...pane.querySelectorAll("[data-split-tab]")].filter((tab) => {
      const { left, width } = tab.getBoundingClientRect();
      return left + width / 2 < x;
    }).length;
    return { paneId, zone: "center", index };
  }
  return { paneId, zone: dropZoneAt((x - body.left) / body.width, (y - body.top) / body.height) };
}
