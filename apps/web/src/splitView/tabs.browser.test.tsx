/* oxlint-disable t3code/no-mock-soup-in-tests -- Same setup as Sidebar.shortcuts.browser.test.tsx: the whole app, with only the socket and keybindings faked. */
import appCss from "../index.css?inline";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type * as Context from "effect/Context";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  answerRpc,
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
    { key: "mod+w", command: "rightPanel.close", when: "!terminalFocus" },
    { key: "mod+shift+t", command: "view.reopenClosed" },
  ]);
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(keybindings) };
});

const key = (id: string) => `${ENVIRONMENT_ID}:${id}`;
/** Each pane's tabs by thread letter, with the shown one in upper case. */
const layout = () =>
  allPanes(useSplitViewStore.getState().layout).map((pane) =>
    pane.tabs
      .map((tab) => {
        const letter = targetKey(tab).at(-1)!;
        return targetKey(tab) === targetKey(pane.target) ? letter.toUpperCase() : letter;
      })
      .join(""),
  );
const row = (id: string) => document.querySelector<HTMLElement>(`[data-thread-item="${key(id)}"]`)!;
const tab = (id: string) => document.querySelector<HTMLElement>(`[data-split-tab="${key(id)}"]`)!;

/** Drags with the real mouse to a point given as fractions of `onto`. */
async function dragTab(id: string, onto: Element, x: number, y: number) {
  const { width, height } = onto.getBoundingClientRect();
  await userEvent.dragAndDrop(tab(id), onto, {
    sourcePosition: { x: 20, y: 10 },
    targetPosition: { x: width * x, y: height * y },
    steps: 5,
  });
}

it("works like an editor's tabs", async () => {
  const threads = ["thread-a", "thread-b", "thread-c"].map((id) => threadWithHistory(id, 1));
  using _environment = installFakeEnvironment(threads, {
    settings: { promptSuggestionsEnabled: true },
  });
  using _suggestion = answerRpc(ORCHESTRATION_V2_WS_METHODS.subscribePromptSuggestion, () =>
    Stream.make({ runId: threads[2]!.runs[0]!.id, text: "Run the checks" }).pipe(
      Stream.concat(Stream.never),
    ),
  );
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  updateLayout(() => EMPTY_LAYOUT);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  // Drops are read from where things are on screen, so the app needs its layout.
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/thread-a`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const shows = (...panes: string[]) =>
    vi.waitFor(() => {
      expect(layout()).toEqual(panes);
      // The route follows the focused pane's tab.
      const { layout: current } = useSplitViewStore.getState();
      expect(router.history.location.pathname).toBe(
        `/${targetKey(activePane(current)!.target).replace(":", "/")}`,
      );
    });
  await shows("A");
  // One thread looks like it does without tabs.
  expect(document.querySelector("[data-split-tab]")).toBeNull();
  // The sidebar loads its threads after the open one.
  await vi.waitFor(() => expect(row("thread-b")).not.toBeNull(), 8_000);

  await userEvent.click(row("thread-b"));
  await shows("aB");
  await userEvent.click(row("thread-c"));
  await shows("abC");
  await userEvent.click(row("thread-a"));
  await shows("Abc");
  await userEvent.click(tab("thread-b"));
  await shows("aBc");

  await userEvent.keyboard("{Control>}e{/Control}");
  await shows("abC");

  const body = () => document.querySelector("[data-split-body]")!;
  await dragTab("thread-c", body(), 0.95, 0.5);
  await shows("aB", "C");
  await dragTab("thread-c", tab("thread-a"), 0.1, 0.5);
  await shows("Cab");
  await dragTab("thread-c", body(), 0.5, 0.9);
  await shows("aB", "C");

  // Tab and Shift+Tab go round the panes' prompts, and typing lands in the one shown as focused.
  const prompt = (id: string) =>
    tab(id)
      .closest("[data-split-pane]")!
      .querySelector<HTMLElement>('[data-testid="composer-editor"]')!;
  const focused = (id: string) =>
    vi.waitFor(() => {
      expect(document.activeElement).toBe(prompt(id));
      expect(targetKey(activePane(useSplitViewStore.getState().layout)!.target)).toBe(key(id));
    });
  await userEvent.click(prompt("thread-c"));
  await focused("thread-c");
  // A suggested prompt leaves Tab alone here, and takes the right arrow.
  await expect.element(page.getByRole("button", { name: "Use suggested prompt" })).toBeVisible();
  await userEvent.keyboard("{Tab}");
  await focused("thread-b");
  await userEvent.keyboard("hi{Tab}");
  await focused("thread-c");
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await focused("thread-b");
  expect(prompt("thread-b").textContent).toBe("hi");
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await focused("thread-c");
  expect(prompt("thread-c").textContent).toBe("");
  await userEvent.keyboard("{ArrowRight}");
  await vi.waitFor(() => expect(prompt("thread-c").textContent).toBe("Run the checks"));

  // Cmd+W closes the focused tab, and its pane with the last one in it.
  await userEvent.keyboard("{Meta>}w{/Meta}");
  await shows("aB");
  await userEvent.keyboard("{Meta>}{Shift>}t{/Shift}{/Meta}");
  await shows("abC");
  await userEvent.click(tab("thread-a").querySelector("[data-split-close]")!);
  await shows("bC");
  // Back reaches a thread whose tab is closed, and opens it again.
  await userEvent.keyboard("{Meta>}w{/Meta}");
  await shows("B");
  await userEvent.keyboard("{Meta>}w{/Meta}");
  await shows("B");
  router.history.back();
  await shows("bC");
  updateLayout(() => EMPTY_LAYOUT);
});
