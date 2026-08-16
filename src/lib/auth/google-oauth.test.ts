import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAuthConfig, type AuthConfig } from "./config";
import {
  buildGoogleAuthorizationUrl,
  generateGoogleStateAndNonce,
  GoogleAuthError,
  googleAuthEnabled,
  verifyGoogleCallback,
} from "./google-oauth";

const mock = vi.hoisted(() => ({
  claims: null as Record<string, unknown> | null,
  failCallback: false,
}));

vi.mock("openid-client", () => {
  let n = 0;
  return {
    discovery: async () => ({ marker: "config" }),
    buildAuthorizationUrl: (_config: unknown, parameters: Record<string, string>) =>
      new URL(
        "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams(parameters).toString()
      ),
    authorizationCodeGrant: async () => {
      if (mock.failCallback) throw new Error("id token rejected");
      return { claims: () => mock.claims };
    },
    randomState: () => String(++n).padStart(32, "0"),
    randomNonce: () => String(++n).padStart(32, "0"),
  };
});

function cfg(overrides: Record<string, string> = {}): AuthConfig {
  return getAuthConfig({
    GOOGLE_AUTH_ENABLED: "true",
    GOOGLE_CLIENT_ID: "test-client",
    GOOGLE_CLIENT_SECRET: "test-secret",
    GOOGLE_REDIRECT_URI: "http://localhost/api/auth/google/callback",
    ...overrides,
  } as unknown as NodeJS.ProcessEnv);
}

beforeEach(() => {
  mock.claims = { sub: "sub-1", email: "alice@example.com", email_verified: true };
  mock.failCallback = false;
});

describe("googleAuthEnabled", () => {
  it("is true when fully configured", () => {
    expect(googleAuthEnabled(cfg())).toBe(true);
  });

  it("is false when GOOGLE_AUTH_ENABLED is not set", () => {
    expect(googleAuthEnabled(cfg({ GOOGLE_AUTH_ENABLED: "false" }))).toBe(false);
  });

  it("is false when a credential is missing", () => {
    expect(googleAuthEnabled(cfg({ GOOGLE_CLIENT_SECRET: "" }))).toBe(false);
    expect(googleAuthEnabled(cfg({ GOOGLE_REDIRECT_URI: "" }))).toBe(false);
    expect(googleAuthEnabled(cfg({ GOOGLE_CLIENT_ID: "" }))).toBe(false);
  });
});

describe("generateGoogleStateAndNonce", () => {
  it("returns distinct non-empty values", () => {
    const a = generateGoogleStateAndNonce();
    const b = generateGoogleStateAndNonce();
    expect(a.state).not.toBe("");
    expect(a.nonce).not.toBe("");
    expect(a.state).not.toBe(b.state);
    expect(a.nonce).not.toBe(b.nonce);
  });
});

describe("buildGoogleAuthorizationUrl", () => {
  it("includes state, nonce, redirect_uri and the openid scope", async () => {
    const url = await buildGoogleAuthorizationUrl(cfg(), "the-state", "the-nonce");
    expect(url).toContain("state=the-state");
    expect(url).toContain("nonce=the-nonce");
    expect(url).toContain("redirect_uri=http%3A%2F%2Flocalhost%2Fapi%2Fauth%2Fgoogle%2Fcallback");
    expect(url).toContain("scope=");
    expect(decodeURIComponent(url)).toContain("openid");
  });
});

describe("verifyGoogleCallback", () => {
  const baseUrl = "http://localhost/api/auth/google/callback";

  it("rejects a state mismatch", async () => {
    await expect(
      verifyGoogleCallback(cfg(), `${baseUrl}?state=wrong&code=c`, "expected-state", "nonce")
    ).rejects.toMatchObject({ reason: "invalid_state" });
  });

  it("rejects a failed callback as invalid_callback", async () => {
    mock.failCallback = true;
    await expect(
      verifyGoogleCallback(cfg(), `${baseUrl}?state=s&code=c`, "s", "nonce")
    ).rejects.toMatchObject({ reason: "invalid_callback" });
  });

  it("returns normalized claims on success", async () => {
    const claims = await verifyGoogleCallback(cfg(), `${baseUrl}?state=s&code=c`, "s", "nonce");
    expect(claims).toEqual({ sub: "sub-1", email: "alice@example.com", email_verified: true });
  });

  it("rejects when required claims are missing", async () => {
    mock.claims = { sub: "sub-1" };
    await expect(
      verifyGoogleCallback(cfg(), `${baseUrl}?state=s&code=c`, "s", "nonce")
    ).rejects.toBeInstanceOf(GoogleAuthError);
  });
});