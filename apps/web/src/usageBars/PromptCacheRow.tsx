/* oxlint-disable t3code/no-untranslated-copy -- Personal fork: English only, so upstream's message catalogs stay untouched. */
import type { OrchestrationV2ProviderTurnTokenUsage } from "@t3tools/contracts/orchestrationV2";

import { UsageRow } from "../components/chat/ThreadDetailsUsage";
import { useNowSecond } from "../hooks/useNowSecond";

export type PromptCacheUsage = Pick<
  OrchestrationV2ProviderTurnTokenUsage,
  "promptCacheExpiresAt" | "promptCacheTtlMs" | "updatedAt"
>;

/** Time left on the prompt cache. Null when the provider reports none, or a compaction replaced it. */
export function promptCacheReading(
  usage: PromptCacheUsage | null | undefined,
  contextUpdatedAt: string,
  now: number,
) {
  if (!usage?.promptCacheExpiresAt || !usage.promptCacheTtlMs) return null;
  if (Date.parse(contextUpdatedAt) > Date.parse(usage.updatedAt)) return null;
  const leftMs = Date.parse(usage.promptCacheExpiresAt) - now;
  if (Number.isNaN(leftMs)) return null;
  if (leftMs <= 0) return { value: "Expired", fill: null, tone: null };
  const seconds = Math.ceil(Math.min(leftMs, usage.promptCacheTtlMs) / 1_000);
  const fill = Math.min(100, (leftMs / usage.promptCacheTtlMs) * 100);
  return {
    value: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
    fill,
    tone: fill <= 10 ? ("error" as const) : fill <= 20 ? ("warning" as const) : null,
  };
}

/** Live countdown shown under the context window in the thread details card. */
export function PromptCacheRow({
  usage,
  contextUpdatedAt,
}: {
  readonly usage: PromptCacheUsage | null | undefined;
  readonly contextUpdatedAt: string;
}) {
  const reading = promptCacheReading(usage, contextUpdatedAt, useNowSecond());
  if (reading === null) return null;
  const expired = reading.fill === null;
  return (
    <UsageRow
      label="Cache"
      {...reading}
      muted
      ariaValue={expired ? "Expired" : `${reading.value} left`}
      tooltip={
        <>
          <span className="text-foreground">
            {expired ? "Prompt cache expired" : `Prompt cache: ${reading.value} left`}
          </span>
          <span className="text-muted-foreground">
            {expired
              ? "The next message re-reads the whole context at full price."
              : "Each request resets the timer. After it, the whole context is re-read at full price."}
          </span>
        </>
      }
    />
  );
}
