import { describe, expect, it } from "vitest";
import { getAuthConfig, parsePositiveInt } from "./config";

describe("parsePositiveInt", () => {
  it("falls back for undefined, empty, and invalid values", () => {
    expect(parsePositiveInt(undefined, 5)).toBe(5);
    expect(parsePositiveInt("", 5)).toBe(5);
    expect(parsePositiveInt("  ", 5)).toBe(5);
    expect(parsePositiveInt("abc", 5)).toBe(5);
    expect(parsePositiveInt("0", 5)).toBe(5);
    expect(parsePositiveInt("-3", 5)).toBe(5);
  });

  it("parses valid positive integers", () => {
    expect(parsePositiveInt("7", 5)).toBe(7);
    expect(parsePositiveInt("7.9", 5)).toBe(7);
  });
});

describe("getAuthConfig", () => {
  it("uses defaults when nothing is set", () => {
    const cfg = getAuthConfig({} as unknown as NodeJS.ProcessEnv);
    expect(cfg.sessionTtlMs).toBe(24 * 60 * 60 * 1000);
    expect(cfg.sessionCookieName).toBe("dm_session");
    expect(cfg.databasePath).toBe("data/docker-manager.db");
    expect(cfg.adminEmail).toBeNull();
    expect(cfg.adminPassword).toBeNull();
    expect(cfg.loginMaxAttempts).toBe(5);
    expect(cfg.loginWindowMs).toBe(15 * 60 * 1000);
    expect(cfg.loginLockoutMs).toBe(15 * 60 * 1000);
    expect(cfg.credentialKey).toBeNull();
  });

  it("reads custom values from the environment", () => {
    const cfg = getAuthConfig({
      SESSION_TTL_HOURS: "8",
      SESSION_COOKIE_NAME: "dm_sess",
      DATABASE_PATH: "/tmp/db.sqlite",
      DOCKER_MANAGER_ADMIN_EMAIL: "admin@example.com",
      DOCKER_MANAGER_ADMIN_PASSWORD: "correct horse battery staple",
      LOGIN_MAX_ATTEMPTS: "3",
      LOGIN_RATE_WINDOW_MS: "60000",
      LOGIN_LOCKOUT_MS: "120000",
    } as unknown as NodeJS.ProcessEnv);
    expect(cfg.sessionTtlMs).toBe(8 * 60 * 60 * 1000);
    expect(cfg.sessionCookieName).toBe("dm_sess");
    expect(cfg.databasePath).toBe("/tmp/db.sqlite");
    expect(cfg.adminEmail).toBe("admin@example.com");
    expect(cfg.adminPassword).toBe("correct horse battery staple");
    expect(cfg.loginMaxAttempts).toBe(3);
    expect(cfg.loginWindowMs).toBe(60000);
    expect(cfg.loginLockoutMs).toBe(120000);
  });

  it("parses the credential key", () => {
    const cfg = getAuthConfig({
      DOCKER_MANAGER_CREDENTIAL_KEY: "  my-super-secret-key  ",
    } as unknown as NodeJS.ProcessEnv);
    expect(cfg.credentialKey).toBe("my-super-secret-key");
  });

  it("falls back to defaults for invalid numeric overrides", () => {
    const cfg = getAuthConfig({
      SESSION_TTL_HOURS: "nope",
      LOGIN_MAX_ATTEMPTS: "-1",
    } as unknown as NodeJS.ProcessEnv);
    expect(cfg.sessionTtlMs).toBe(24 * 60 * 60 * 1000);
    expect(cfg.loginMaxAttempts).toBe(5);
  });

  it("parses Google OAuth settings", () => {
    const cfg = getAuthConfig({
      GOOGLE_AUTH_ENABLED: "true",
      GOOGLE_CLIENT_ID: " client-id ",
      GOOGLE_CLIENT_SECRET: "secret",
      GOOGLE_REDIRECT_URI: "http://localhost/api/auth/google/callback",
      GOOGLE_ALLOWED_EMAILS: " Alice@Example.com , bob@example.com ",
      GOOGLE_ALLOWED_DOMAINS: " example.com ,Corp.Example ",
    } as unknown as NodeJS.ProcessEnv);
    expect(cfg.googleAuthEnabled).toBe(true);
    expect(cfg.googleClientId).toBe("client-id");
    expect(cfg.googleClientSecret).toBe("secret");
    expect(cfg.googleRedirectUri).toBe("http://localhost/api/auth/google/callback");
    expect(cfg.googleAllowedEmails).toEqual(["alice@example.com", "bob@example.com"]);
    expect(cfg.googleAllowedDomains).toEqual(["example.com", "corp.example"]);
  });

  it("disables Google OAuth by default", () => {
    const cfg = getAuthConfig({} as unknown as NodeJS.ProcessEnv);
    expect(cfg.googleAuthEnabled).toBe(false);
    expect(cfg.googleClientId).toBeNull();
    expect(cfg.googleClientSecret).toBeNull();
    expect(cfg.googleRedirectUri).toBeNull();
    expect(cfg.googleAllowedEmails).toEqual([]);
    expect(cfg.googleAllowedDomains).toEqual([]);
  });
});