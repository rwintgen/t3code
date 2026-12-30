/* oxlint-disable t3code/no-mock-soup-in-tests -- Same setup as tabs.browser.test.tsx: the whole app, with only the socket and keybindings faked. */
import appCss from "../index.css?inline";
import { createMemoryHistory } from "@tanstack/react-router";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type {
  TerminalMetadataStreamEvent,
  TerminalOpenInput,
  TerminalSessionInput,
  TerminalSummary,
} from "@t3tools/contracts/terminal";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// Lazy chunks; their first transform would eat the test's timeout.
import "~/components/ChatView";
import "~/components/ThreadTerminalDrawer";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import { useTerminalUiStateStore } from "~/terminalUiStateStore";
import {
  answerRpc,
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";
import { activePane, allTabs, EMPTY_LAYOUT, placePane, syncRoute, targetKey } from "./layout";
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
    { key: "mod+j", command: "terminal.toggle" },
    { key: "mod+n", command: "terminal.new", when: "terminalFocus" },
    { key: "mod+w", command: "terminal.close", when: "terminalFocus" },
    { key: "mod+w", command: "rightPanel.close", when: "!terminalFocus" },
  ]);
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(keybindings) };
});

const key = (id: string) => `${ENVIRONMENT_ID}:${id}`;

/** The server's side of terminals: which run, and what the app asked for. */
function installFakeTerminals() {
  const running = new Map<string, TerminalSummary>();
  const calls: string[] = [];
  const feeds = new Set<Queue.Queue<TerminalMetadataStreamEvent>>();
  const publish = (event: TerminalMetadataStreamEvent) => {
    for (const feed of feeds) Queue.offerUnsafe(feed, event);
  };
  const id = (input: TerminalSessionInput) => `${input.threadId}/${input.terminalId}`;
  const start = (input: TerminalSessionInput & { readonly cwd?: string | undefined }) => {
    let terminal = running.get(id(input));
    if (!terminal) {
      terminal = {
        threadId: input.threadId,
        terminalId: input.terminalId,
        cwd: input.cwd ?? "/workspace",
        worktreePath: null,
        status: "running",
        pid: running.size + 1,
        exitCode: null,
        exitSignal: null,
        hasRunningSubprocess: false,
        label: input.terminalId,
        updatedAt: "2026-12-30T00:00:00.000Z",
      };
      running.set(id(input), terminal);
      publish({ type: "upsert", terminal });
    }
    const { hasRunningSubprocess: _, ...snapshot } = terminal;
    return { ...snapshot, history: "$ " };
  };
  const answers = [
    answerRpc(WS_METHODS.subscribeTerminalMetadata, () =>
      Stream.unwrap(
        Effect.gen(function* () {
          const feed = yield* Queue.unbounded<TerminalMetadataStreamEvent>();
          yield* Queue.offer(feed, { type: "snapshot", terminals: [...running.values()] });
          feeds.add(feed);
          yield* Effect.addFinalizer(() => Effect.sync(() => feeds.delete(feed)));
          return Stream.fromQueue(feed);
        }),
      ),
    ),
    answerRpc(WS_METHODS.terminalOpen, (input: TerminalOpenInput) =>
      Effect.sync(() => {
        calls.push(`open ${id(input)}`);
        return start(input);
      }),
    ),
    answerRpc(WS_METHODS.terminalAttach, (input: TerminalSessionInput) =>
      Stream.suspend(() =>
        Stream.make({ type: "snapshot" as const, snapshot: start(input) }).pipe(
          Stream.concat(Stream.never),
        ),
      ),
    ),
    answerRpc(WS_METHODS.terminalResize, () => Effect.void),
    answerRpc(WS_METHODS.terminalWrite, () => Effect.void),
    answerRpc(WS_METHODS.terminalClose, (input: TerminalSessionInput) =>
      Effect.sync(() => {
        calls.push(`close ${id(input)}`);
        running.delete(id(input));
        publish({ type: "remove", threadId: input.threadId, terminalId: input.terminalId });
      }),
    ),
  ];
  return {
    calls,
    [Symbol.dispose]: () => {
      for (const answer of answers) answer[Symbol.dispose]();
    },
  };
}

it("shows every pane's terminals in one bar", async () => {
  const threads = ["thread-a", "thread-b"].map((id) => threadWithHistory(id, 1));
  using _environment = installFakeEnvironment(threads);
  using terminals = installFakeTerminals();
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    confirmTerminalClose: false,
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

  const bar = () => document.querySelector<HTMLElement>("[data-terminal-bar]");
  const prompt = (id: string) =>
    document
      .querySelector(`[data-split-tab="${key(id)}"]`)!
      .closest("[data-split-pane]")!
      .querySelector<HTMLElement>('[data-testid="composer-editor"]')!;
  const chip = (id: string) =>
    document.querySelector<HTMLElement>(`[data-terminal-thread="${key(id)}"]`)!;
  /** The one drawer on screen is the bar's, on this thread, and says who has the keyboard. */
  const shows = (id: string, focus: "terminal" | "elsewhere") =>
    vi.waitFor(() => {
      const drawers = [...document.querySelectorAll("[data-thread-terminal-drawer]")];
      expect(drawers.filter((drawer) => !drawer.closest("[inert]"))).toHaveLength(1);
      expect(bar()!.contains(drawers[0]!)).toBe(true);
      expect(chip(id).getAttribute("aria-pressed")).toBe("true");
      expect(drawers[0]!.contains(document.activeElement)).toBe(focus === "terminal");
    }, 5_000);
  const hidden = () =>
    vi.waitFor(() => expect(document.querySelector("[data-terminal-thread]")).toBeNull());
  const press = (letter: string) => userEvent.keyboard(`{Meta>}${letter}{/Meta}`);

  await vi.waitFor(() => expect(prompt("thread-b")).not.toBeNull(), 10_000);
  await userEvent.click(prompt("thread-a"));
  await press("j");
  await shows("thread-a", "terminal");
  expect(terminals.calls).toEqual(["open thread-a/term-1"]);
  // The bar spans both panes.
  expect(bar()!.getBoundingClientRect().width).toBe(
    document.querySelector("[data-split-view]")!.getBoundingClientRect().width,
  );

  // Another pane keeps the same terminals, and its shortcut hides and shows them.
  await userEvent.click(prompt("thread-b"));
  await shows("thread-a", "elsewhere");
  await press("j");
  await hidden();
  await vi.waitFor(() => expect(document.activeElement).toBe(prompt("thread-b")));
  await press("j");
  await shows("thread-a", "terminal");
  expect(terminals.calls).toHaveLength(1);

  // The focused session's own terminal is one click away, and new ones join the shown session.
  await userEvent.click(chip("thread-b"));
  await shows("thread-b", "terminal");
  await press("n");
  await vi.waitFor(() =>
    expect(terminals.calls).toEqual([
      "open thread-a/term-1",
      "open thread-b/term-1",
      "open thread-b/term-2",
    ]),
  );
  await shows("thread-b", "terminal");

  // Closing a session's tab leaves its terminal running, and listed.
  await userEvent.click(prompt("thread-a"));
  await press("w");
  await vi.waitFor(() =>
    expect(allTabs(useSplitViewStore.getState().layout).map(targetKey)).toEqual([key("thread-b")]),
  );
  await userEvent.click(chip("thread-a"));
  await shows("thread-a", "terminal");
  expect(terminals.calls).toHaveLength(3);
  expect(targetKey(activePane(useSplitViewStore.getState().layout)!.target)).toBe(key("thread-b"));

  // Cmd+W in the bar closes the terminal it shows, not the focused session's.
  await press("w");
  await hidden();
  expect(terminals.calls.at(-1)).toBe("close thread-a/term-1");
  expect(terminals.calls).toHaveLength(4);

  updateLayout(() => EMPTY_LAYOUT);
  useTerminalUiStateStore.setState({ terminalUiStateByThreadKey: {} });
});
