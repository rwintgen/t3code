/* oxlint-disable t3code/no-mock-soup-in-tests -- Same setup as Sidebar.shortcuts.browser.test.tsx: the whole app, with only the socket and keybindings faked. */
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";
import { activePane, allPanes, EMPTY_LAYOUT, targetKey } from "./layout";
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

vi.mock(import("~/state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  const keybindings = compileResolvedKeybindingsConfig([
    { key: "ctrl+e", command: "thread.next", when: "!terminalFocus" },
  ]);
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(keybindings) };
});

const key = (id: string) => `${ENVIRONMENT_ID}:${id}`;
const panes = () =>
  allPanes(useSplitViewStore.getState().layout).map((pane) => targetKey(pane.target));
const active = () => targetKey(activePane(useSplitViewStore.getState().layout)!.target);
const row = (id: string) => document.querySelector<HTMLElement>(`[data-thread-item="${key(id)}"]`);

it("opens a clicked thread beside the open one, and steps through the list in place", async () => {
  const threads = ["thread-a", "thread-b", "thread-c"].map((id) => threadWithHistory(id, 1));
  using _environment = installFakeEnvironment(threads);
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  updateLayout(() => EMPTY_LAYOUT);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/thread-a`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await vi.waitFor(() => expect(panes()).toEqual([key("thread-a")]));
  // The sidebar loads its threads after the open one.
  await vi.waitFor(() => expect(row("thread-b")).not.toBeNull(), 8_000);

  await userEvent.click(row("thread-b")!);
  await vi.waitFor(() => expect(panes()).toEqual([key("thread-a"), key("thread-b")]));
  expect(active()).toBe(key("thread-b"));
  await vi.waitFor(() => expect(document.querySelectorAll("[data-split-pane]")).toHaveLength(2));

  // A thread already on screen only gets the focus.
  await userEvent.click(row("thread-a")!);
  await vi.waitFor(() => expect(active()).toBe(key("thread-a")));
  expect(panes()).toEqual([key("thread-a"), key("thread-b")]);

  await userEvent.click(row("thread-b")!);
  await vi.waitFor(() => expect(active()).toBe(key("thread-b")));
  await userEvent.keyboard("{Control>}e{/Control}");
  await vi.waitFor(() => expect(panes()).toEqual([key("thread-a"), key("thread-c")]));
  updateLayout(() => EMPTY_LAYOUT);
});
