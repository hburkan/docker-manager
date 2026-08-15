import { describe, expect, it } from "vitest";
import { formatBytes, formatPercent, formatUptime, relativeTime } from "./format";

describe("formatBytes", () => {
  it("returns em dash for null/undefined/NaN", () => {
    expect(formatBytes(null)).toBe("—");
    expect(formatBytes(undefined)).toBe("—");
    expect(formatBytes(Number.NaN)).toBe("—");
  });

  it("formats bytes correctly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(1024 * 1024)).toBe("1 MB");
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe("2 GB");
  });
});

describe("formatPercent", () => {
  it("returns em dash for null/undefined", () => {
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent(undefined)).toBe("—");
  });

  it("formats with one decimal", () => {
    expect(formatPercent(0)).toBe("0.0%");
    expect(formatPercent(12.345)).toBe("12.3%");
  });
});

describe("formatUptime", () => {
  it("returns em dash for null/negative", () => {
    expect(formatUptime(null)).toBe("—");
    expect(formatUptime(-1)).toBe("—");
  });

  it("formats durations", () => {
    expect(formatUptime(90)).toBe("1m");
    expect(formatUptime(3600 + 120)).toBe("1h 2m");
    expect(formatUptime(86400 + 7200 + 180)).toBe("1d 2h 3m");
  });
});

describe("relativeTime", () => {
  const now = 1_700_000_000_000;

  it("returns em dash for invalid input", () => {
    expect(relativeTime(null, now)).toBe("—");
    expect(relativeTime("not-a-date", now)).toBe("—");
  });

  it("renders relative labels", () => {
    expect(relativeTime(new Date(now - 2000).toISOString(), now)).toBe("just now");
    expect(relativeTime(new Date(now - 30_000).toISOString(), now)).toBe("30s ago");
    expect(relativeTime(new Date(now - 3 * 60_000).toISOString(), now)).toBe("3m ago");
    expect(relativeTime(new Date(now - 2 * 3_600_000).toISOString(), now)).toBe("2h ago");
    expect(relativeTime(new Date(now - 4 * 86_400_000).toISOString(), now)).toBe("4d ago");
  });
});