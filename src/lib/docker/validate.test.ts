import { describe, expect, it } from "vitest";
import { CONTAINER_ID_PATTERN, isValidContainerId } from "./validate";

describe("isValidContainerId", () => {
  it("accepts hex ids within 4-64 chars", () => {
    for (const id of ["abcd", "3f2a9c1e8b4d6a7f", "ABCDEF", "a".repeat(64)]) {
      expect(isValidContainerId(id), id).toBe(true);
    }
  });

  it("rejects non-hex, too short, or too long ids", () => {
    for (const id of [
      "",
      "ab",
      "abc",
      "xyz",
      "abcd; rm -rf /",
      "ab cd",
      "abc!",
      "a".repeat(65),
      "abc_def",
      "/etc/passwd",
    ]) {
      expect(isValidContainerId(id), JSON.stringify(id)).toBe(false);
    }
  });

  it("exposes a pattern that matches only the safe charset", () => {
    expect(CONTAINER_ID_PATTERN.test("deadbeef")).toBe(true);
    expect(CONTAINER_ID_PATTERN.test("dead-beef")).toBe(false);
  });
});