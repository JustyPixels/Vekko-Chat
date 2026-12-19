import { describe, expect, it } from "vitest";

import { type QuickSwitcherItem, rankQuickSwitcherItems } from "./QuickSwitcherModal";

describe("QuickSwitcherModal ranking", () => {
  const sample: QuickSwitcherItem[] = [
    { id: "1", kind: "channel", label: "#general", subtitle: "Vekko Core", onSelect: () => {} },
    {
      id: "2",
      kind: "voice",
      label: "Engineering Lounge",
      subtitle: "Vekko Core",
      onSelect: () => {},
    },
    { id: "3", kind: "dm", label: "Elena Vance", subtitle: "Direct message", onSelect: () => {} },
    { id: "4", kind: "view", label: "Settings", subtitle: "Desktop, Hotkeys", onSelect: () => {} },
  ];

  it("ranks prefix matches before substring and subtitle matches", () => {
    const res = rankQuickSwitcherItems(sample, "el");
    expect(res.map((r) => r.id)).toEqual(["3"]);

    const lounge = rankQuickSwitcherItems(sample, "lounge");
    expect(lounge.map((r) => r.id)).toEqual(["2"]);

    const subtitleMatch = rankQuickSwitcherItems(sample, "hotkeys");
    expect(subtitleMatch.map((r) => r.id)).toEqual(["4"]);
  });
});
