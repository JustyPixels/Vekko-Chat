import { describe, expect, it } from "vitest";

import { formatDayDivider, formatMessageTime, getCalendarDayKey } from "./dateFormat";

describe("dateFormat", () => {
  const now = new Date(2026, 11, 14, 18, 0, 0); // Dec 14, 2026

  it("formats today and yesterday timestamps clearly", () => {
    const todayIso = new Date(2026, 11, 14, 9, 30, 0).toISOString();
    const yestIso = new Date(2026, 11, 13, 21, 15, 0).toISOString();
    expect(formatMessageTime(todayIso, now)).toContain("Today at ");
    expect(formatMessageTime(yestIso, now)).toContain("Yesterday at ");
    expect(formatDayDivider(todayIso, now)).toBe("Today");
    expect(formatDayDivider(yestIso, now)).toBe("Yesterday");
  });

  it("includes month/day (and year when different) for older messages", () => {
    const olderSameYear = new Date(2026, 10, 5, 14, 5, 0).toISOString();
    const olderDiffYear = new Date(2025, 4, 20, 8, 0, 0).toISOString();
    expect(formatMessageTime(olderSameYear, now)).toContain("·");
    expect(formatMessageTime(olderSameYear, now)).not.toContain("2026");
    expect(formatMessageTime(olderDiffYear, now)).toContain("2025");
    expect(getCalendarDayKey(olderSameYear)).toBe("2026-11-5");
  });
});
