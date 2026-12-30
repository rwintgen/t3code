# Split view fork

An unofficial, personal fork of the T3 Code source code. It is not affiliated with T3 Tools, Inc.

It adds the features below. Each lives in its own folder, with small hooks elsewhere. Keep it
that way, so releases rebase cleanly.

- Tabs and split panes, as in VS Code: `apps/web/src/splitView`, hooked into `ChatView.tsx`,
  `ThreadRouteView.tsx` and `routes/_chat.tsx`. Each pane has its own row of tabs. Dragging a tab,
  or threads from the sidebar, to a side of a pane splits it; the middle or the row adds a tab.
  Cmd+W, Ctrl+Tab and Cmd+Shift+T close, cycle and reopen tabs (`tabCommands.ts`). Tab and
  Shift+Tab in a prompt go to the next and previous pane's prompt, so there the right arrow alone
  accepts a suggested prompt (`ChatComposer.tsx`).
- One terminal bar under all panes instead of one in each chat: `TerminalBar.tsx` and
  `terminalBarState.ts` in the same folder, hooked into `ChatView.tsx` and
  `useChatTerminalActions.ts`. It stays on a thread's terminals when the focus moves or the
  thread's tab closes, and its bottom row switches to another thread's.
- An image opened from a chat covers its split pane only, with a button for the whole window:
  `PaneMediaContext` in `narrowPane.ts`, hooked into `ExpandedImageDialog.tsx`,
  `ZoomableImage.tsx`, `ImageAnnotationOverlay.tsx`, `threadOverlayRetention.ts` and
  `ui/dialog.tsx`.
- Opening or creating a thread adds a tab, from the sidebar, the shortcuts, the command palette,
  the recent threads switcher, a notification or a link in a chat. Settling or snoozing the open
  thread closes its tab: `newTab.ts` and `tabActions.ts` in the same folder, hooked into
  `useHandleNewThread.ts`, `useScratchProject.ts`, `chatRouteCommands.ts`, `Sidebar.tsx`,
  `CommandPaletteThreadItems.tsx`, `RecentThreadSwitcher.tsx` and
  `ThreadNotificationCoordinator.tsx`.
- Subscription usage bars at the top of the sidebar: `apps/web/src/usageBars`, hooked into
  `Sidebar.tsx`.
- Prompt cache countdown under the thread details card's Context window item (off by default:
  right-click the card to show it): `apps/web/src/usageBars/PromptCacheRow.tsx`, hooked into
  `ThreadDetailsPanel.tsx`, `ThreadDetailsUsage.tsx` and `ChatView.tsx`.

The installed app stays the official one and updates itself. It loads this UI from
`apps/web/dist` through **View → Use Custom Frontend…**. After an app update, run
`fork/update.sh`. **View → Restore Bundled Frontend** goes back to the official UI.
