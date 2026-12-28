/* oxlint-disable effecttsgo/crypto-random-uuid -- Fork-only code, outside any Effect runtime. */
import type { AnyRouter, NavigateOptions } from "@tanstack/react-router";

import { resolveThreadRouteTarget } from "../threadRoutes";
import { placeBeside } from "./layout";
import { updateLayout } from "./store";

/**
 * The router for actions that open a thread: with one on screen, the other opens in a pane right of
 * it instead of replacing it. A thread already on screen gets the focus.
 */
export function newPaneRouter(router: AnyRouter): AnyRouter {
  const navigate = (options: NavigateOptions) => {
    const shown = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
    const target =
      typeof options.params === "object" ? resolveThreadRouteTarget(options.params) : null;
    if (shown && target && !options.replace) {
      updateLayout((layout) => placeBeside(layout, target, crypto.randomUUID()));
    }
    return router.navigate(options);
  };
  return Object.create(router, { navigate: { value: navigate } });
}
