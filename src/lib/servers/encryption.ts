import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export function deriveEncryptionKey(rawKey: string): Buffer {
  return createHash("sha256").update(rawKey, "utf8").digest();
}

interface Envelope {
  v: 1;
  keyVersion: 1;
  iv: string;
  tag: string;
  data: string;
}

export function encryptCredentialPayload(key: string, plain: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveEncryptionKey(key), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(plain), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope: Envelope = {
    v: 1,
    keyVersion: 1,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: data.toString("base64"),
  };
  return JSON.stringify(envelope);
}

export function decryptCredentialPayload(key: string, envelope: string): unknown {
  let parsed: Envelope;
  try {
    parsed = JSON.parse(envelope) as Envelope;
  } catch {
    throw new Error("Malformed credential envelope.");
  }
  if (parsed.v !== 1 || parsed.keyVersion !== 1) {
    throw new Error("Unsupported credential envelope version.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    deriveEncryptionKey(key),
    Buffer.from(parsed.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(parsed.tag, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(parsed.data, "base64")),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString("utf8"));
}