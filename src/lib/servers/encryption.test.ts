import { describe, expect, it } from "vitest";
import { deriveEncryptionKey, encryptCredentialPayload, decryptCredentialPayload } from "./encryption";

const KEY = "test-credential-key-not-a-secret";

describe("credential encryption", () => {
  it("round-trips a payload", () => {
    const plain = { cert: "BEGIN CERT...", key: "BEGIN PRIVATE KEY...", ca: "BEGIN CERT..." };
    const envelope = encryptCredentialPayload(KEY, plain);
    expect(envelope).not.toContain("PRIVATE KEY");
    expect(envelope).not.toContain("CERT");
    expect(decryptCredentialPayload(KEY, envelope)).toEqual(plain);
  });

  it("uses a unique IV per encryption (no two envelopes are equal)", () => {
    const e1 = encryptCredentialPayload(KEY, { cert: "a", key: "b" });
    const e2 = encryptCredentialPayload(KEY, { cert: "a", key: "b" });
    expect(e1).not.toBe(e2);
  });

  it("fails on a wrong key (auth tag mismatch)", () => {
    const envelope = encryptCredentialPayload(KEY, { cert: "a", key: "b" });
    expect(() => decryptCredentialPayload("wrong-key", envelope)).toThrow();
  });

  it("fails loudly on a malformed envelope", () => {
    expect(() => decryptCredentialPayload(KEY, "garbage")).toThrow();
  });

  it("derives a stable 32-byte key", () => {
    expect(deriveEncryptionKey(KEY)).toHaveLength(32);
    expect(deriveEncryptionKey(KEY).equals(deriveEncryptionKey(KEY))).toBe(true);
  });
});