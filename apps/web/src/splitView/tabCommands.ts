import { isCommandPaletteOpen } from "../commandPaletteBus";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import type { AppRouter } from "../router";
import { type CommandHandler, registerCommands } from "../shortcuts/dispatcher";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { openTab } from "./layout";
import { updateLayout } from "./store";
import { closeActiveTab, reopenClosedTab, showAdjacentTab } from "./tabActions";

/** Dialogs and the narrow right panel keep their own Cmd+W. */
const OPEN_LAYER = '[role="dialog"], [role="alertdialog"], [data-slot="sheet-popup"]';

/** Whether the user last clicked or focused a docked right panel, whose tab Cmd+W then closes. */
function trackRightPanel(view: HTMLElement) {
  let inPanel = false;
  const onUse = ({ target }: Event) => {
    inPanel =
      target instanceof Element &&
      target.closest("[data-split-body]") !== null &&
      target.closest("[data-chat-column]") === null;
  };
  view.addEventListener("pointerdown", onUse, true);
  view.addEventListener("focusin", onUse, true);
  return {
    inPanel: () => inPanel && view.querySelector("[data-right-panel-tabbar]") !== null,
    dispose: () => {
      view.removeEventListener("pointerdown", onUse, true);
      view.removeEventListener("focusin", onUse, true);
    },
  };
}

/** The shortcuts editors use for tabs. With a single tab they keep what T3 Code does with them. */
export function installTabCommands(router: AppRouter, view: HTMLElement): () => void {
  const rightPanel = trackRightPanel(view);
  const claim =
    (run: () => boolean): CommandHandler =>
    (event) => {
      if (!run()) return false;
      event.preventDefault();
      event.stopPropagation();
    };
  // Capture, so they run before the chat and the sidebar take the same commands.
  const unregister = registerCommands(
    {
      "rightPanel.close": (event) => {
        if (rightPanel.inPanel() || document.querySelector(OPEN_LAYER)) return false;
        // Holding the key must not close every tab.
        return claim(() => event.repeat || closeActiveTab(router))(event);
      },
      "thread.next": claim(() => showAdjacentTab(router, 1)),
      "thread.previous": claim(() => showAdjacentTab(router, -1)),
      "view.reopenClosed": claim(() => reopenClosedTab(router)),
    },
    {
      capture: true,
      when: () =>
        !isCommandPaletteOpen() &&
        !router.state.matches.some((match) => isAppModalPage(match.pathname)),
    },
  );
  // Back and forward to a closed tab reopen it, where a route alone would take over the current one.
  const unsubscribe = router.history.subscribe(({ location, action }) => {
    if (action.type === "PUSH" || action.type === "REPLACE") return;
    const target = resolveThreadRouteTarget(
      router.matchRoutes(location.pathname, {}).at(-1)?.params ?? {},
    );
    if (target) updateLayout((layout) => openTab(layout, target));
  });
  return () => {
    rightPanel.dispose();
    unregister();
    unsubscribe();
  };
}
