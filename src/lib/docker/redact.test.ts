import { describe, expect, it } from "vitest";
import {
  isSensitiveKey,
  REDACTED,
  redactRecord,
  redactSensitiveTokens,
  redactValue,
} from "./redact";

describe("isSensitiveKey", () => {
  it("flags credential-like key names", () => {
    for (const key of [
      "DB_PASSWORD",
      "MYSQL_PASS",
      "PASSPHRASE",
      "JWT_SECRET",
      "APP_SECRET",
      "SMTP_PASSWORD",
      "API_TOKEN",
      "GITHUB_TOKEN",
      "API_KEY",
      "APIKEY",
      "AWS_ACCESS_KEY_ID",
      "PRIVATE_KEY",
      "SECRET_KEY",
      "DATABASE_URL",
      "BASIC_AUTH",
      "AUTH_TOKEN",
      "MONGODB_CREDENTIALS",
      "APP_KEYS",
      "N8N_ENCRYPTION_KEY",
      "TLS_KEY",
    ]) {
      expect(isSensitiveKey(key), key).toBe(true);
    }
  });

  it("does not flag benign key names", () => {
    for (const key of [
      "N8N_PORT",
      "TZ",
      "DOMAIN",
      "NODE_ENV",
      "POSTGRES_VERSION",
      "APP_VERSION",
      "GENERIC_TIMEZONE",
      "SIGNUPS_ALLOWED",
      "WEBHOOK_URL",
      "HOSTNAME",
    ]) {
      expect(isSensitiveKey(key), key).toBe(false);
    }
  });
});

describe("redactValue", () => {
  it("redacts non-empty sensitive values", () => {
    expect(redactValue("DB_PASSWORD", "hunter2")).toBe(REDACTED);
  });

  it("leaves empty values empty", () => {
    expect(redactValue("DB_PASSWORD", "")).toBe("");
  });

  it("leaves non-sensitive values untouched", () => {
    expect(redactValue("N8N_PORT", "5678")).toBe("5678");
  });
});

describe("redactRecord", () => {
  it("redacts sensitive entries and preserves others", () => {
    const input = {
      DB_PASSWORD: "secret",
      TZ: "UTC",
      SMTP_HOST: "mail.example.com",
      API_KEY: "abc123",
      N8N_VERSION: "2.34.6",
    };
    expect(redactRecord(input)).toEqual({
      DB_PASSWORD: REDACTED,
      TZ: "UTC",
      SMTP_HOST: "mail.example.com",
      API_KEY: REDACTED,
      N8N_VERSION: "2.34.6",
    });
  });

  it("returns an empty object for empty input", () => {
    expect(redactRecord({})).toEqual({});
  });
});

describe("redactSensitiveTokens", () => {
  it("redacts key=value tokens in strings", () => {
    expect(redactSensitiveTokens("PASSWORD=hunter2")).toBe(`PASSWORD=${REDACTED}`);
    expect(redactSensitiveTokens("run --token=abc123 --port=8080")).toBe(
      `run --token=${REDACTED} --port=8080`
    );
    expect(redactSensitiveTokens("--secret=xyz")).toBe(`--secret=${REDACTED}`);
  });

  it("leaves non-sensitive tokens intact", () => {
    expect(redactSensitiveTokens("NODE_ENV=production")).toBe("NODE_ENV=production");
    expect(redactSensitiveTokens("npm run start")).toBe("npm run start");
  });

  it("handles null and empty input", () => {
    expect(redactSensitiveTokens(null)).toBeNull();
    expect(redactSensitiveTokens("")).toBe("");
  });
});