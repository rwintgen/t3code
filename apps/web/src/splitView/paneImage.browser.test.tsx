/* oxlint-disable t3code/no-mock-soup-in-tests -- Same setup as tabs.browser.test.tsx: the whole app, with only the socket faked. */
import appCss from "../index.css?inline";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import { openExpandedImagePreview } from "~/components/chat/ExpandedImageDialog";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";
import { activePane, EMPTY_LAYOUT, placePane, syncRoute } from "./layout";
import { updateLayout, useSplitViewStore } from "./store";

// The socket is the only fake layer.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

it("shows an image over its own split pane, or full screen", async () => {
  const threads = ["thread-a", "thread-b"].map((id) => threadWithHistory(id, 1));
  using _environment = installFakeEnvironment(threads);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const [a, b] = threads.map(({ id }) => ({
    kind: "server" as const,
    threadRef: { environmentId: ENVIRONMENT_ID, threadId: id },
  }));
  updateLayout(() => ({
    ...placePane(syncRoute(EMPTY_LAYOUT, a!), b!, "main", "right", "pane-b"),
    activePaneId: "main",
  }));
  await page.viewport(1400, 900);
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/thread-a`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  const body = (pane: string) =>
    document.querySelector<HTMLElement>(`[data-split-pane="${pane}"] [data-split-body]`)!;
  const prompt = (pane: string) =>
    body(pane)?.querySelector<HTMLElement>('[data-testid="composer-editor"]') ?? null;
  const backdrop = () => document.querySelector<HTMLElement>('[data-slot="dialog-backdrop"]');
  const bounds = (element: Element) => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return [left, top, right, bottom].map(Math.round);
  };
  const covers = (area: () => number[]) =>
    vi.waitFor(() => {
      expect(bounds(backdrop()!)).toEqual(area());
      const [left, top, right, bottom] = area() as [number, number, number, number];
      const image = bounds(document.querySelector('[data-slot="media-dialog-popup"] img')!);
      expect(image[0]).toBeGreaterThan(left);
      expect(image[1]).toBeGreaterThan(top);
      expect(image[2]).toBeLessThan(right);
      expect(image[3]).toBeLessThan(bottom);
      // It has loaded, and been fitted to the area.
      expect(image[2]! - image[0]!).toBeGreaterThan(300);
    });
  const canvas = document.createElement("canvas");
  canvas.width = 2400;
  canvas.height = 1500;
  canvas.getContext("2d")!.fillStyle = "teal";
  canvas.getContext("2d")!.fillRect(0, 0, 2400, 1500);
  const src = canvas.toDataURL("image/png");
  const open = () =>
    openExpandedImagePreview(
      `${ENVIRONMENT_ID}:thread-a`,
      { images: [{ src, name: "shot.png" }], index: 0 },
      true,
    );

  await vi.waitFor(() => expect(prompt("pane-b")).not.toBeNull());
  await userEvent.click(prompt("main")!);
  open();
  await covers(() => bounds(body("main")));

  // The other pane stays in use, and leaves the image open.
  await userEvent.click(prompt("pane-b")!);
  await userEvent.keyboard("hello{Escape}");
  await vi.waitFor(() =>
    expect(activePane(useSplitViewStore.getState().layout)!.id).toBe("pane-b"),
  );
  expect(prompt("pane-b")!.textContent).toBe("hello");
  await covers(() => bounds(body("main")));

  await page.getByRole("button", { name: "Open full screen" }).click();
  await covers(() => [0, 0, 1400, 900]);
  await page.getByRole("button", { name: "Exit full screen" }).click();
  await covers(() => bounds(body("main")));
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(backdrop()).toBeNull());

  // So does a click beside the image.
  open();
  await covers(() => bounds(body("main")));
  await userEvent.click(body("main"), { position: { x: 8, y: 300 } });
  await vi.waitFor(() => expect(backdrop()).toBeNull());
  updateLayout(() => EMPTY_LAYOUT);
});
