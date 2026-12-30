import { createContext, use } from "react";

import { useRightPanelSheetLayout as useWindowSheetLayout } from "../hooks/useRightPanelSheetLayout";

/** True in a tiled pane, where the right panel opens as a sheet instead of squeezing the chat. */
export const NarrowPaneContext = createContext(false);

/** Where a split pane shows an image over its chat. Null with one pane, which uses the window. */
export const PaneMediaContext = createContext<HTMLElement | null>(null);

/** The pane that popups mount in, if it is one: it takes the place of the window. */
export const splitPaneFrame = (container: HTMLElement | undefined) =>
  container?.dataset.splitMedia === undefined ? null : container;

export function useRightPanelSheetLayout(): boolean {
  const windowSheet = useWindowSheetLayout();
  return use(NarrowPaneContext) || windowSheet;
}
