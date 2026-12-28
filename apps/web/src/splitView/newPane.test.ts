import {
  type AnyRouter,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { ThreadRouteTarget } from "../threadRoutes";
import { activePane, allPanes, EMPTY_LAYOUT, syncRoute, targetKey } from "./layout";
import { newPaneRouter } from "./newPane";
import { updateLayout, useSplitViewStore } from "./store";

const open = {
  kind: "server",
  threadRef: { environmentId: "env", threadId: "a" },
} as unknown as ThreadRouteTarget;

const setup = (params: Record<string, string>) => {
  const navigate = vi.fn();
  const router = newPaneRouter({
    state: { matches: [{ params }] },
    navigate,
  } as unknown as AnyRouter);
  const newThread = (draftId: string, replace = false) =>
    void router.navigate({ to: "/draft/$draftId", params: { draftId }, replace });
  return { navigate, newThread };
};
const panes = () =>
  allPanes(useSplitViewStore.getState().layout).map((pane) => targetKey(pane.target));

describe("new thread pane", () => {
  beforeEach(() => updateLayout(() => syncRoute(EMPTY_LAYOUT, open)));

  it("opens a new thread right of the one on screen and focuses it", () => {
    const { navigate, newThread } = setup({ environmentId: "env", threadId: "a" });
    newThread("b");
    const { layout } = useSplitViewStore.getState();
    expect(layout.columns).toHaveLength(2);
    expect(panes()).toEqual(["env:a", "draft:b"]);
    expect(targetKey(activePane(layout)!.target)).toBe("draft:b");
    expect(navigate).toHaveBeenCalledOnce();
  });

  it("goes back to a new thread that is already on screen", () => {
    const { navigate, newThread } = setup({ environmentId: "env", threadId: "a" });
    newThread("b");
    newThread("b");
    expect(panes()).toEqual(["env:a", "draft:b"]);
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it("does not split for a redirect, or when no thread is on screen", () => {
    setup({ environmentId: "env", threadId: "a" }).newThread("b", true);
    setup({}).newThread("b");
    expect(panes()).toEqual(["env:a"]);
  });

  it("splits from the real router's current route, then moves that route", async () => {
    const root = createRootRoute();
    const router = createRouter({
      routeTree: root.addChildren([
        createRoute({ getParentRoute: () => root, path: "/$environmentId/$threadId" }),
        createRoute({ getParentRoute: () => root, path: "/draft/$draftId" }),
      ]),
      history: createMemoryHistory({ initialEntries: ["/env/a"] }),
    }) as unknown as AnyRouter;
    await router.load();
    await newPaneRouter(router).navigate({ to: "/draft/$draftId", params: { draftId: "b" } });
    expect(panes()).toEqual(["env:a", "draft:b"]);
    expect(router.state.location.pathname).toBe("/draft/b");
  });
});
