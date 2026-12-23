import { describe, expect, it } from "vite-plus/test";

import type { ThreadRouteTarget } from "../threadRoutes";
import {
  allPanes,
  closePane,
  dropZoneAt,
  EMPTY_LAYOUT,
  paneRects,
  placePane,
  placePanes,
  resizeItems,
  syncRoute,
  targetKey,
} from "./layout";

const thread = (threadId: string) =>
  ({
    kind: "server",
    threadRef: { environmentId: "env", threadId },
  }) as unknown as ThreadRouteTarget;
const shape = (layout: Parameters<typeof allPanes>[0]) =>
  layout.columns.map((column) =>
    column.panes.map((pane) => targetKey(pane.target).replace("env:", "")).join("/"),
  );
const ids = () => {
  let next = 0;
  return () => `p${next++}`;
};

describe("split layout", () => {
  it("tiles, focuses, replaces, moves and closes threads", () => {
    let layout = syncRoute(EMPTY_LAYOUT, thread("a"));
    layout = placePane(layout, thread("b"), "main", "right", "b");
    layout = placePane(layout, thread("c"), "b", "bottom", "c");
    expect(shape(layout)).toEqual(["a", "b/c"]);
    // Opening a visible thread focuses it; opening another one replaces the active pane.
    layout = syncRoute(layout, thread("b"));
    expect(shape(layout)).toEqual(["a", "b/c"]);
    layout = syncRoute(layout, thread("d"));
    expect(shape(layout)).toEqual(["a", "d/c"]);
    // A visible thread moves and keeps its pane, and never shows twice.
    layout = placePane(layout, thread("c"), "main", "left", "unused");
    expect(shape(layout)).toEqual(["c", "a", "d"]);
    expect(layout.activePaneId).toBe("c");
    layout = closePane(layout, "c");
    expect(shape(layout)).toEqual(["a", "d"]);
    expect(layout.activePaneId).toBe("main");
  });

  it("keeps the focused pane until the route changes", () => {
    const layout = placePane(
      syncRoute(EMPTY_LAYOUT, thread("a")),
      thread("b"),
      "main",
      "right",
      "b",
    );
    expect(syncRoute(layout, thread("a")).activePaneId).toBe("b");
  });

  it("tiles a dropped group in twos and fills the whole view", () => {
    const start = syncRoute(EMPTY_LAYOUT, thread("a"));
    const layout = placePanes(start, ["b", "c", "d", "e", "f"].map(thread), "main", "right", ids());
    expect(shape(layout)).toEqual(["a", "b/c", "d/e", "f"]);
    const area = paneRects(layout).reduce((sum, rect) => sum + rect.width * rect.height, 0);
    expect(area).toBeCloseTo(1);
  });

  it("opens a selection that includes the open thread on the side it was dropped", () => {
    const start = syncRoute(EMPTY_LAYOUT, thread("a"));
    const drop = (keys: string[], zone: "right" | "center") =>
      shape(placePanes(start, keys.map(thread), "main", zone, ids()));
    expect(drop(["a", "b"], "right")).toEqual(["a", "b"]);
    expect(drop(["b", "a"], "right")).toEqual(["a", "b"]);
    expect(drop(["a", "b"], "center")).toEqual(["a", "b"]);
    expect(drop(["a"], "right")).toEqual(["a"]);
  });

  it("resizes neighbours within limits", () => {
    const items = [{ size: 1 }, { size: 1 }];
    expect(resizeItems(items, 0, 0.25).map((item) => item.size)).toEqual([1.5, 0.5]);
    expect(resizeItems(items, 0, 5)[1]!.size).toBeCloseTo(0.2);
  });

  it("splits at the edges and replaces in the middle", () => {
    expect(dropZoneAt(0.05, 0.5)).toBe("left");
    expect(dropZoneAt(0.5, 0.95)).toBe("bottom");
    // Low on the right is still the right side.
    expect(dropZoneAt(0.8, 0.95)).toBe("right");
    expect(dropZoneAt(0.5, 0.5)).toBe("center");
  });
});
