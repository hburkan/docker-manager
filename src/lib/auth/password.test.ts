import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword, isStrongPassword } from "./password";

describe("password hashing", () => {
  it("hashes to an Argon2id string", async () => {
    const hash = await hashPassword("a-reasonably-long-passphrase");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(hash).not.toContain("a-reasonably-long-passphrase");
  });

  it("verifies a correct password", async () => {
    const hash = await hashPassword("a-reasonably-long-passphrase");
    expect(await verifyPassword(hash, "a-reasonably-long-passphrase")).toBe(true);
  });

  it("rejects an incorrect password", async () => {
    const hash = await hashPassword("a-reasonably-long-passphrase");
    expect(await verifyPassword(hash, "wrong-password-here")).toBe(false);
  });

  it("produces distinct hashes for the same password (random salt)", async () => {
    const a = await hashPassword("same-passphrase-long-enough");
    const b = await hashPassword("same-passphrase-long-enough");
    expect(a).not.toBe(b);
  });
});

describe("password policy", () => {
  it("accepts a long passphrase", () => {
    expect(isStrongPassword("correct horse battery staple").ok).toBe(true);
  });

  it("rejects short passwords", () => {
    const r = isStrongPassword("short");
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("at least 12");
  });

  it("rejects empty passwords", () => {
    expect(isStrongPassword("").ok).toBe(false);
    expect(isStrongPassword("").reason).toBe("Password is required.");
  });

  it("rejects blocklisted passwords", () => {
    expect(isStrongPassword("password123").ok).toBe(false);
    expect(isStrongPassword("admin123").ok).toBe(false);
  });

  it("rejects all-same-character passwords", () => {
    expect(isStrongPassword("aaaaaaaaaaaa").ok).toBe(false);
  });

  it("rejects sequential character runs", () => {
    expect(isStrongPassword("abcdefghijklm").ok).toBe(false);
    expect(isStrongPassword("012345678901").ok).toBe(false);
  });

  it("accepts a valid password and returns ok", () => {
    const r = isStrongPassword("hunter2-hunter2-hunter2");
    expect(r.ok).toBe(true);
    expect(r.reason).toBeUndefined();
  });
});