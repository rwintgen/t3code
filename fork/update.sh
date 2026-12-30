#!/bin/bash
# Moves this fork onto the T3 Code release you have installed, then rebuilds the UI the app loads.
# Usage: fork/update.sh [version]     A failure at any step leaves the current UI in place.
set -euo pipefail
cd "$(dirname "$0")/.."

app="/Applications/T3 Code (Beta).app"
[ -d "$app" ] || app="/Applications/T3 Code.app"
version="${1:-$(defaults read "$app/Contents/Info.plist" CFBundleShortVersionString)}"
tag="v$version"
branch=split-view
base="$(git config fork.base)" # the release the patch sits on

[ "$(git branch --show-current)" = "$branch" ] || { echo "Check out $branch first."; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Commit or stash your changes first."; exit 1; }

if [ "$base" != "$tag" ]; then
  echo "Moving the patch from $base to $tag"
  git fetch --quiet --depth 1 upstream "refs/tags/$tag:refs/tags/$tag"
  if ! git rebase --quiet --onto "$tag" "$base" "$branch"; then
    git diff --name-only --diff-filter=U
    git rebase --abort
    echo "Conflict in the files above. Nothing changed. Ask Claude Code in this folder:"
    echo "  Run 'git rebase --onto $tag $base $branch', resolve it keeping apps/web/src/splitView working,"
    echo "  then 'git config fork.base $tag' and fork/update.sh $version"
    exit 1
  fi
  git config fork.base "$tag"
fi

node_version="$(sed -n 's/.*"node": "\([0-9.]*\)".*/\1/p' package.json | head -1)"
fnm install "$node_version" >/dev/null 2>&1
run() { fnm exec --using="$node_version" -- "$@"; }

CI=1 run pnpm install --frozen-lockfile --ignore-scripts \
  --filter '@t3tools/web...' --filter '@t3tools/monorepo' --filter './oxlint-plugin-t3code'
run pnpm exec effect-tsgo vp check apps/web/src/splitView apps/web/src/usageBars \
  apps/web/src/components/Sidebar.tsx apps/web/src/components/ChatView.tsx \
  apps/web/src/components/ThreadRouteView.tsx apps/web/src/components/chat/ChatComposer.tsx \
  apps/web/src/components/chat/{useChatTerminalActions,threadOverlayRetention}.ts \
  apps/web/src/components/chat/{ExpandedImageDialog,ZoomableImage,ImageAnnotationOverlay}.tsx \
  apps/web/src/components/ui/dialog.tsx \
  apps/web/src/components/{CommandPaletteThreadItems,ThreadNotificationCoordinator}.tsx \
  apps/web/src/components/recentThreads/RecentThreadSwitcher.tsx \
  apps/web/src/components/chat/ThreadDetails{Panel,Usage}.tsx \
  apps/web/src/routes/_chat.tsx apps/web/src/shortcuts/chatRouteCommands.ts \
  apps/web/src/hooks/use{HandleNewThread,ScratchProject}.ts
cd apps/web
run pnpm exec vp test run --project unit src/splitView src/usageBars
run pnpm exec vp build --outDir dist-next --emptyOutDir

# The app reloads when index.html changes, so it goes last. Old assets stay until then.
mkdir -p dist
rsync -a --exclude index.html dist-next/ dist/
rsync -a dist-next/index.html dist/
rsync -a --delete dist-next/ dist/
rm -rf dist-next
echo "Built for T3 Code $version: $PWD/dist"
