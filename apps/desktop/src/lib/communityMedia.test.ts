import { describe, expect, it } from "vitest";

import type { ChannelDto } from "./ipc";
import { computeReorderedChannels, formatSlowmodeLabel } from "./communityMedia";

const SAMPLE_CHANNELS: ChannelDto[] = [
  { id: "c1", name: "general", kind: "text", position: 0, category_id: "cat-1" },
  { id: "c2", name: "clips", kind: "text", position: 1, category_id: "cat-1" },
  { id: "c3", name: "lounge", kind: "voice", position: 2, category_id: "cat-2" },
];

describe("communityMedia helpers", () => {
  it("reorders channels within and across categories", () => {
    const movedUp = computeReorderedChannels(SAMPLE_CHANNELS, "c2", "c1", "cat-1");
    expect(movedUp.map((i) => i.channel_id)).toEqual(["c2", "c1", "c3"]);
    expect(movedUp.map((i) => i.position)).toEqual([0, 1, 2]);

    const movedAcross = computeReorderedChannels(SAMPLE_CHANNELS, "c1", null, "cat-2");
    expect(movedAcross.map((i) => i.channel_id)).toEqual(["c2", "c3", "c1"]);
    expect(movedAcross[2]?.category_id).toBe("cat-2");
  });

  it("formats slowmode labels cleanly", () => {
    expect(formatSlowmodeLabel(0)).toBeNull();
    expect(formatSlowmodeLabel(15)).toBe("15s");
    expect(formatSlowmodeLabel(300)).toBe("5m");
    expect(formatSlowmodeLabel(7200)).toBe("2h");
  });
});
