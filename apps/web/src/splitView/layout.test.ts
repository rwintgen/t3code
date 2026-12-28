import { describe, expect, it } from "vite-plus/test";

import type { ThreadRouteTarget } from "../threadRoutes";
import {
  adjacentTab,
  allPanes,
  allTabs,
  closeTab,
  dropZoneAt,
  EMPTY_LAYOUT,
  openTab,
  paneRects,
  placePane,
  placePanes,
  promoteTab,
  resizeItems,
  selectTab,
  type SplitLayout,
  syncRoute,
  targetKey,
} from "./layout";
import { addMissingTabs } from "./store";

const thread = (threadId: string) =>
  ({
    kind: "server",
    threadRef: { environmentId: "env", threadId },
  }) as unknown as ThreadRouteTarget;
const draft = (draftId: string) => ({ kind: "draft", draftId }) as unknown as ThreadRouteTarget;
const name = (target: ThreadRouteTarget) => targetKey(target).replace("env:", "");
/** Panes in a column are split by "/", tabs by a space, and the shown tab is in brackets. */
const shape = (layout: SplitLayout) =>
  layout.columns.map((column) =>
    column.panes
      .map((pane) =>
        pane.tabs
          .map((tab) => (name(tab) === name(pane.target) ? `[${name(tab)}]` : name(tab)))
          .join(" "),
      )
      .join("/"),
  );
const ids = () => {
  let next = 0;
  return () => `p${next++}`;
};
const open = (...names: string[]) =>
  names.reduce(
    (layout, id) => syncRoute(openTab(layout, thread(id)), thread(id)),
    syncRoute(EMPTY_LAYOUT, thread("a")),
  );

describe("tabs", () => {
  it("open after the current one, and a thread keeps its only tab", () => {
    let layout = open("b", "c");
    expect(shape(layout)).toEqual(["a b [c]"]);
    layout = syncRoute(openTab(layout, thread("a")), thread("a"));
    expect(shape(layout)).toEqual(["[a] b c"]);
    layout = syncRoute(openTab(layout, thread("d")), thread("d"));
    expect(shape(layout)).toEqual(["a [d] b c"]);
    // A route nobody opened a tab for, such as a redirect, stays in the current tab.
    expect(shape(syncRoute(layout, thread("e")))).toEqual(["a [e] b c"]);
  });

  it("close onto the tab used last", () => {
    let layout = selectTab(open("b", "c", "d"), "main", thread("a"));
    layout = selectTab(layout, "main", thread("d"));
    expect(shape(layout)).toEqual(["a b c [d]"]);
    expect(shape(placePane(layout, thread("d"), "main", "right", "p"))).toEqual(["[a] b c", "[d]"]);
    layout = closeTab(closeTab(layout, "main", thread("a")), "main", thread("d"));
    expect(shape(layout)).toEqual(["b [c]"]);
  });

  it("close onto the tab they were opened from, and never the last one", () => {
    let layout = selectTab(open("b"), "main", thread("a"));
    layout = openTab(layout, thread("c"));
    expect(shape(layout)).toEqual(["a [c] b"]);
    layout = closeTab(layout, "main", thread("c"));
    expect(shape(layout)).toEqual(["[a] b"]);
    layout = closeTab(layout, "main", thread("b"));
    expect(shape(layout)).toEqual(["[a]"]);
    expect(closeTab(layout, "main", thread("a"))).toBe(layout);
  });

  it("drag into a split, back as a tab, and within the row", () => {
    let layout = placePane(open("b", "c"), thread("c"), "main", "right", "p");
    expect(shape(layout)).toEqual(["a [b]", "[c]"]);
    expect(layout.activePaneId).toBe("p");
    layout = placePane(layout, thread("c"), "main", "center", "unused", 0);
    expect(shape(layout)).toEqual(["[c] a b"]);
    layout = placePane(layout, thread("c"), "main", "center", "unused", 2);
    expect(shape(layout)).toEqual(["a [c] b"]);
    expect(shape(placePane(layout, thread("c"), "main", "center", "unused", 2))).toEqual([
      "a [c] b",
    ]);
    expect(shape(placePane(layout, thread("c"), "main", "center", "unused", 3))).toEqual([
      "a b [c]",
    ]);
  });

  it("do not split a pane from its only tab", () => {
    const layout = placePane(open("b"), thread("b"), "main", "right", "p");
    expect(shape(placePane(layout, thread("b"), "p", "bottom", "q"))).toEqual(["[a]", "[b]"]);
  });

  it("cycle across panes and around the ends", () => {
    const layout = placePane(open("b", "c"), thread("c"), "main", "right", "p");
    expect(adjacentTab(layout, 1)).toEqual({ paneId: "main", target: thread("a") });
    expect(adjacentTab(layout, -1)).toEqual({ paneId: "main", target: thread("b") });
    expect(adjacentTab(open(), 1)).toBeNull();
  });

  it("follow a draft that became a thread in the background", () => {
    const layout = openTab(syncRoute(EMPTY_LAYOUT, draft("x")), thread("a"));
    expect(shape(promoteTab(layout, draft("x"), thread("b")))).toEqual(["b [a]"]);
    // The thread already got a tab of its own, so the draft's goes.
    expect(shape(promoteTab(layout, draft("x"), thread("a")))).toEqual(["[a]"]);
    const split = placePane(layout, thread("a"), "main", "right", "p");
    expect(shape(promoteTab(split, draft("x"), thread("a")))).toEqual(["[a]"]);
  });

  it("are added to panes saved before tabs existed", () => {
    const pane = { id: "main", target: thread("a"), size: 1 };
    const saved = { ...EMPTY_LAYOUT, columns: [{ id: "main", size: 1, panes: [pane] }] };
    const { layout } = addMissingTabs({ layout: saved as unknown as SplitLayout });
    expect(allTabs(layout)).toEqual([thread("a")]);
  });
});

describe("split layout", () => {
  it("tiles, focuses, moves and closes threads", () => {
    let layout = placePane(open(), thread("b"), "main", "right", "b");
    layout = placePane(layout, thread("c"), "b", "bottom", "c");
    expect(shape(layout)).toEqual(["[a]", "[b]/[c]"]);
    layout = syncRoute(layout, thread("b"));
    expect(layout.activePaneId).toBe("b");
    // A thread alone in its pane takes the pane along, and never shows twice.
    layout = placePane(layout, thread("c"), "main", "left", "unused");
    expect(shape(layout)).toEqual(["[c]", "[a]", "[b]"]);
    expect(allPanes(layout).map((pane) => pane.id)).toEqual(["c", "main", "b"]);
    layout = closeTab(layout, "c", thread("c"));
    expect(shape(layout)).toEqual(["[a]", "[b]"]);
    expect(layout.activePaneId).toBe("main");
  });

  it("keeps the focused pane until the route changes", () => {
    const layout = placePane(open(), thread("b"), "main", "right", "b");
    expect(syncRoute(layout, thread("a")).activePaneId).toBe("b");
  });

  it("tiles a group dropped at a side, and adds tabs for one dropped in the middle", () => {
    const group = ["b", "c", "d", "e", "f"].map(thread);
    const layout = placePanes(open(), group, "main", "right", ids());
    expect(shape(layout)).toEqual(["[a]", "[b]/[c]", "[d]/[e]", "[f]"]);
    const area = paneRects(layout).reduce((sum, rect) => sum + rect.width * rect.height, 0);
    expect(area).toBeCloseTo(1);
    expect(shape(placePanes(open(), group, "main", "center", ids()))).toEqual(["a b c d e [f]"]);
  });

  it("opens a selection that includes the open thread on the side it was dropped", () => {
    const drop = (keys: string[]) =>
      shape(placePanes(open(), keys.map(thread), "main", "right", ids()));
    expect(drop(["a", "b"])).toEqual(["[a]", "[b]"]);
    expect(drop(["b", "a"])).toEqual(["[a]", "[b]"]);
    expect(drop(["a"])).toEqual(["[a]"]);
  });

  it("resizes neighbours within limits", () => {
    const items = [{ size: 1 }, { size: 1 }];
    expect(resizeItems(items, 0, 0.25).map((item) => item.size)).toEqual([1.5, 0.5]);
    expect(resizeItems(items, 0, 5)[1]!.size).toBeCloseTo(0.2);
  });

  it("splits at the edges and adds a tab in the middle", () => {
    expect(dropZoneAt(0.05, 0.5)).toBe("left");
    expect(dropZoneAt(0.5, 0.95)).toBe("bottom");
    // Low on the right is still the right side.
    expect(dropZoneAt(0.8, 0.95)).toBe("right");
    expect(dropZoneAt(0.5, 0.5)).toBe("center");
  });
});
