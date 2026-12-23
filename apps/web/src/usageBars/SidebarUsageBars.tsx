/* oxlint-disable t3code/no-untranslated-copy -- Fork-only code: catalog edits would conflict on every upstream release. */
import { useAtomValue } from "@effect/atom-react";
import { minuteTick } from "@t3tools/client-runtime/clock";
import { environmentIdsKey, refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/model";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import {
  collectLimitAccounts,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useEffect, useEffectEvent } from "react";

import { CollapsibleSectionHeader } from "../components/ui/collapsible-section-header";
import { SidebarGroup } from "../components/ui/sidebar";
import { barColor } from "../components/usage/UsageLimits";
import {
  readUsagePagePreferences,
  saveUsagePagePreferences,
} from "../components/usage/usagePagePreferences";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useNowMinute } from "../hooks/useNowMinute";
import { useClientSettings, usePrimarySettings } from "../hooks/useSettings";
import { environmentPresentations } from "../state/presentation";
import { serverEnvironment } from "../state/server";
import { useAtomCommand } from "../state/use-atom-command";
import { formatUpcomingTimestamp } from "../timestampFormat";

function openUsageLimits() {
  saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
}

/** Always-visible subscription limits, above the thread list. */
export function SidebarUsageBars() {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const [expanded, setExpanded] = useLocalStorage(
    "t3code:sidebar:usage-expanded",
    true,
    Schema.Boolean,
  );
  const now = Date.parse(`${useNowMinute()}:00Z`);

  const connected = [...presentations].flatMap(([environmentId, { connection, serverConfig }]) =>
    connection.phase === "connected" && serverConfig !== null ? [environmentId] : [],
  );
  const connectedKey = environmentIdsKey(connected);
  const refresh = useEffectEvent(() => {
    if (document.visibilityState !== "visible") return;
    for (const environmentId of connected) {
      void refreshUsageLimits(
        environmentId,
        () => refreshProviders({ environmentId, input: { limitsOnly: true } }),
        true,
      );
    }
  });
  // Turns push their own readings; this catches usage spent outside T3 Code.
  // refreshUsageLimits lets one automatic refresh through every five minutes.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls provider limits from the server on the shared minute clock
  useEffect(() => {
    if (!expanded || !connectedKey) return;
    refresh();
    return minuteTick.subscribe(() => refresh());
  }, [expanded, connectedKey]);

  const accounts = collectLimitAccounts(presentations);
  if (accounts.length === 0) return null;
  return (
    <SidebarGroup className="shrink-0">
      <CollapsibleSectionHeader expanded={expanded} onClick={() => setExpanded(!expanded)}>
        Usage
      </CollapsibleSectionHeader>
      {expanded
        ? accounts.map((account) => (
            <Link
              key={account.key}
              to="/usage"
              onClick={openUsageLimits}
              className="flex flex-col gap-2 rounded-md px-2 py-1.5 text-xs outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {accounts.length > 1 ? (
                <span className="truncate font-medium text-sidebar-foreground">
                  {account.displayName ?? PROVIDER_DISPLAY_NAMES[account.driver] ?? account.driver}
                </span>
              ) : null}
              {account.limits.windows
                // A spend cap, not a plan limit; the Usage page still lists it.
                .filter((window) => window.id !== "monthly_spend")
                .map((window) => (
                  <UsageBar
                    key={window.id}
                    window={window}
                    color={account.accentColor ?? barColor(account.driver)}
                    now={now}
                  />
                ))}
            </Link>
          ))
        : null}
    </SidebarGroup>
  );
}

function UsageBar({
  window,
  color,
  now,
}: {
  readonly window: ServerProviderUsageWindow;
  readonly color: string;
  readonly now: number;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const left = remainingPercent(window);
  const displayed = usageLimitDisplayPercent(left, showUsed);
  const fill = left <= 10 ? "var(--error)" : left <= 20 ? "var(--warning)" : color;
  return (
    <span className="flex flex-col gap-1">
      <span className="flex items-baseline gap-2">
        <span className="shrink-0 text-sidebar-foreground">{window.label}</span>
        {window.resetsAt ? (
          <span className="min-w-0 truncate text-2xs text-sidebar-muted-foreground">
            resets {formatUpcomingTimestamp(window.resetsAt, timestampFormat, now)}
          </span>
        ) : null}
        <span className="ms-auto shrink-0 text-sidebar-foreground tabular-nums">
          {displayed}% {showUsed ? "used" : "left"}
        </span>
      </span>
      <span aria-hidden className="h-1 overflow-hidden rounded-full bg-foreground/10">
        <span
          className="block h-full rounded-full"
          style={{ width: `${displayed}%`, backgroundColor: fill }}
        />
      </span>
    </span>
  );
}
