import { create } from "zustand";
import { persist } from "zustand/middleware";

import { EMPTY_LAYOUT, type SplitLayout } from "./layout";

export const useSplitViewStore = create<{ readonly layout: SplitLayout }>()(
  persist(() => ({ layout: EMPTY_LAYOUT }), {
    name: "t3code:fork:split-view:v1",
    // A new window applies its own route.
    partialize: ({ layout }) => ({ layout: { ...layout, routeKey: null } }),
  }),
);

export const updateLayout = (update: (layout: SplitLayout) => SplitLayout) =>
  useSplitViewStore.setState(({ layout }) => ({ layout: update(layout) }));
