import { create } from "zustand";
import { persist } from "zustand/middleware";

import { allPanes, EMPTY_LAYOUT, type Pane, type SplitLayout, targetKey } from "./layout";

interface SplitViewState {
  readonly layout: SplitLayout;
}

/** Panes saved before tabs existed held one thread. */
export function addMissingTabs({ layout }: SplitViewState): SplitViewState {
  const withTabs = (pane: Omit<Pane, "tabs"> & Partial<Pane>): Pane => ({
    ...pane,
    tabs: pane.tabs ?? [pane.target],
  });
  return {
    layout: {
      ...layout,
      columns: layout.columns.map((column) => ({ ...column, panes: column.panes.map(withTabs) })),
    },
  };
}

export const useSplitViewStore = create<SplitViewState>()(
  persist(() => ({ layout: EMPTY_LAYOUT }), {
    name: "t3code:fork:split-view:v1",
    version: 1,
    migrate: (state) => addMissingTabs(state as SplitViewState),
    // A new window applies its own route.
    partialize: ({ layout }) => ({ layout: { ...layout, routeKey: null } }),
  }),
);

export const updateLayout = (update: (layout: SplitLayout) => SplitLayout) =>
  useSplitViewStore.setState(({ layout }) => ({ layout: update(layout) }));

/** Whether one of several panes shows the thread. One pane shows what the route says. */
export function isInSplitPane(threadKey: string): boolean {
  const panes = allPanes(useSplitViewStore.getState().layout);
  return panes.length > 1 && panes.some((pane) => targetKey(pane.target) === threadKey);
}
