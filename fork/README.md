# Split view fork

An unofficial, personal fork of the T3 Code source code. It is not affiliated with T3 Tools, Inc.

It adds four features. Each lives in its own folder, with small hooks elsewhere. Keep it
that way, so releases rebase cleanly.

- Drag threads from the sidebar into a tiled view: `apps/web/src/splitView`, hooked into
  `ChatView.tsx`, `ThreadRouteView.tsx` and `routes/_chat.tsx`.
- Opening or creating a thread adds a pane right of the current one, from the sidebar, the
  shortcuts, the command palette, the recent threads switcher or a notification. Previous/next
  thread, settle and snooze still replace the current pane: `apps/web/src/splitView/newPane.ts`,
  hooked into `useHandleNewThread.ts`, `useScratchProject.ts`, `chatRouteCommands.ts`,
  `Sidebar.tsx`, `CommandPaletteThreadItems.tsx`, `RecentThreadSwitcher.tsx` and
  `ThreadNotificationCoordinator.tsx`.
- Subscription usage bars at the top of the sidebar: `apps/web/src/usageBars`, hooked into
  `Sidebar.tsx`.
- Prompt cache countdown under the thread details card's Context window item (off by default:
  right-click the card to show it): `apps/web/src/usageBars/PromptCacheRow.tsx`, hooked into
  `ThreadDetailsPanel.tsx`, `ThreadDetailsUsage.tsx` and `ChatView.tsx`.

The installed app stays the official one and updates itself. It loads this UI from
`apps/web/dist` through **View → Use Custom Frontend…**. After an app update, run
`fork/update.sh`. **View → Restore Bundled Frontend** goes back to the official UI.
