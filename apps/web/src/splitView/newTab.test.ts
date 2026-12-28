import {
  type AnyRouter,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { beforeEach, expect, it } from "vite-plus/test";

import type { ThreadRouteTarget } from "../threadRoutes";
import { allTabs, EMPTY_LAYOUT, syncRoute, targetKey } from "./layout";
import { newTabRouter } from "./newTab";
import { updateLayout, useSplitViewStore } from "./store";

const open = {
  kind: "server",
  threadRef: { environmentId: "env", threadId: "a" },
} as unknown as ThreadRouteTarget;
const tabs = () => allTabs(useSplitViewStore.getState().layout).map(targetKey);
const openDraft = (router: AnyRouter, draftId: string, replace = false) =>
  router.navigate({ to: "/draft/$draftId", params: { draftId }, replace });

function testRouter(path: string) {
  const root = createRootRoute();
  return createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/$environmentId/$threadId" }),
      createRoute({ getParentRoute: () => root, path: "/draft/$draftId" }),
      createRoute({ getParentRoute: () => root, path: "/issues" }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  }) as unknown as AnyRouter;
}

beforeEach(() => updateLayout(() => syncRoute(EMPTY_LAYOUT, open)));

it("adds a tab for a thread it opens, from a thread or from another page", async () => {
  for (const path of ["/env/a", "/issues"]) {
    updateLayout(() => syncRoute(EMPTY_LAYOUT, open));
    const router = testRouter(path);
    await router.load();
    await openDraft(newTabRouter(router), "b");
    expect(tabs()).toEqual(["env:a", "draft:b"]);
    expect(router.state.location.pathname).toBe("/draft/b");
    await openDraft(newTabRouter(router), "b");
    expect(tabs()).toEqual(["env:a", "draft:b"]);
  }
});

it("adds no tab for a redirect", async () => {
  await openDraft(newTabRouter(testRouter("/env/a")), "b", true);
  expect(tabs()).toEqual(["env:a"]);
});
