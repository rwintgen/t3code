import { describe, expect, it } from "vite-plus/test";

import { promptCacheReading } from "./PromptCacheRow";

const updatedAt = "2026-12-23T09:00:00.000Z";
const usage = {
  updatedAt,
  promptCacheTtlMs: 3_600_000,
  promptCacheExpiresAt: "2026-12-23T10:00:00.000Z",
};
const at = (time: string) => Date.parse(`2026-12-23T${time}.000Z`);

describe("promptCacheReading", () => {
  it.each([
    ["09:30:00", { value: "30:00", fill: 50, tone: null }],
    ["09:49:55", { value: "10:05", tone: "warning" }],
    ["09:55:00", { value: "5:00", tone: "error" }],
    ["10:00:00", { value: "Expired", fill: null, tone: null }],
  ])("counts down at %s", (time, expected) => {
    expect(promptCacheReading(usage, updatedAt, at(time))).toMatchObject(expected);
  });

  it("hides without a reported cache, or once a compaction replaced the context", () => {
    expect(promptCacheReading({ updatedAt }, updatedAt, at("09:30:00"))).toBeNull();
    expect(promptCacheReading(usage, "2026-12-23T09:10:00.000Z", at("09:30:00"))).toBeNull();
  });
});
