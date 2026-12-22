import { createContext, use } from "react";

import { useRightPanelSheetLayout as useWindowSheetLayout } from "../hooks/useRightPanelSheetLayout";

/** True in a tiled pane, where the right panel opens as a sheet instead of squeezing the chat. */
export const NarrowPaneContext = createContext(false);

export function useRightPanelSheetLayout(): boolean {
  const windowSheet = useWindowSheetLayout();
  return use(NarrowPaneContext) || windowSheet;
}
