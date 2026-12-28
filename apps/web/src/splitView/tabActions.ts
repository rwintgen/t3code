import type { AnyRouter } from "@tanstack/react-router";

import { useClosedViewStore } from "../closedViewStore";
import {
  buildDraftThreadRouteParams,
  buildThreadRouteParams,
  type ThreadRouteTarget,
} from "../threadRoutes";
import {
  activePane,
  adjacentTab,
  allPanes,
  allTabs,
  closeTab,
  openTab,
  selectTab,
  targetKey,
} from "./layout";
import { updateLayout, useSplitViewStore } from "./store";

const readLayout = () => useSplitViewStore.getState().layout;

export function openTarget(router: AnyRouter, target: ThreadRouteTarget, replace = false) {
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

/** Points the route at the active pane's tab, after a change that moved it. */
export function followLayout(router: AnyRouter) {
  const layout = readLayout();
  const active = activePane(layout);
  if (active && targetKey(active.target) !== layout.routeKey) openTarget(router, active.target);
}

export function showTab(router: AnyRouter, paneId: string, target: ThreadRouteTarget) {
  updateLayout((layout) => selectTab(layout, paneId, target));
  followLayout(router);
}

export function showAdjacentTab(router: AnyRouter, delta: 1 | -1): boolean {
  const next = adjacentTab(readLayout(), delta);
  if (!next) return false;
  showTab(router, next.paneId, next.target);
  return true;
}

// Newest last. `lastView` is the newest closed panel view at the time, to order the two histories.
const closedTabs: { target: ThreadRouteTarget; lastView: string | undefined }[] = [];
const lastClosedView = () => useClosedViewStore.getState().entries[0]?.id;

/** Closes a tab, unless it is the last one. */
export function closeTabAndFollow(
  router: AnyRouter,
  paneId: string,
  target: ThreadRouteTarget,
  { reopenable = true } = {},
): boolean {
  if (allTabs(readLayout()).length < 2) return false;
  updateLayout((layout) => closeTab(layout, paneId, target));
  if (reopenable) closedTabs.push({ target, lastView: lastClosedView() });
  followLayout(router);
  return true;
}

export function closeActiveTab(router: AnyRouter): boolean {
  const active = activePane(readLayout());
  return active !== undefined && closeTabAndFollow(router, active.id, active.target);
}

/** Closes the tab of a thread that was settled or snoozed. */
export function closeThreadTab(router: AnyRouter, threadKey: string): boolean {
  for (const pane of allPanes(readLayout())) {
    const tab = pane.tabs.find((target) => targetKey(target) === threadKey);
    if (tab) return closeTabAndFollow(router, pane.id, tab);
  }
  return false;
}

/** Reopens the last closed tab, unless a right panel view was closed after it. */
export function reopenClosedTab(router: AnyRouter): boolean {
  const closed = closedTabs.at(-1);
  if (!closed || closed.lastView !== lastClosedView()) return false;
  closedTabs.pop();
  updateLayout((layout) => openTab(layout, closed.target));
  openTarget(router, closed.target);
  return true;
}
