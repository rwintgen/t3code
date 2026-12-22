# Split view fork

An unofficial, personal fork of the T3 Code source code. It is not affiliated with T3 Tools, Inc.

It adds one feature: drag threads from the sidebar into a tiled view. The code is in
`apps/web/src/splitView`, with small hooks in `ChatView.tsx`, `ThreadRouteView.tsx`
and `routes/_chat.tsx`. Keep it that way, so releases rebase cleanly.

The installed app stays the official one and updates itself. It loads this UI from
`apps/web/dist` through **View → Use Custom Frontend…**. After an app update, run
`fork/update.sh`. **View → Restore Bundled Frontend** goes back to the official UI.
