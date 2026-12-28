import type { AnyRouter, NavigateOptions } from "@tanstack/react-router";

import { composerDraftHasUserContent, useComposerDraftStore } from "../composerDraftStore";
import { resolveThreadRouteTarget, type ThreadRouteTarget } from "../threadRoutes";
import { activePane, openTab } from "./layout";
import { updateLayout, useSplitViewStore } from "./store";

/** A new thread nobody typed in, such as the one the app starts on. */
function isUntouchedDraft(target: ThreadRouteTarget): boolean {
  if (target.kind !== "draft") return false;
  const drafts = useComposerDraftStore.getState();
  const session = drafts.getDraftSession(target.draftId);
  return (
    session !== null &&
    session.promotedTo == null &&
    !composerDraftHasUserContent(drafts.getComposerDraft(target.draftId))
  );
}

/** Adds the tab a navigation is about to show. A redirect keeps to the current tab. */
export function openTabFor(options: NavigateOptions): void {
  const target =
    typeof options.params === "object" ? resolveThreadRouteTarget(options.params) : null;
  if (!target || options.replace) return;
  const current = activePane(useSplitViewStore.getState().layout)?.target;
  // An untouched new thread is worth no tab, so the thread takes its place.
  if (current && isUntouchedDraft(current)) return;
  updateLayout((layout) => openTab(layout, target));
}

/**
 * The router for actions that open a thread: it gets a new tab instead of taking over the current
 * one. A thread that already has a tab is shown there.
 */
export function newTabRouter(router: AnyRouter): AnyRouter {
  const navigate = (options: NavigateOptions) => {
    openTabFor(options);
    return router.navigate(options);
  };
  return Object.create(router, { navigate: { value: navigate } });
}
