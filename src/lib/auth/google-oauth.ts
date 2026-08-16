import {
  authorizationCodeGrant,
  buildAuthorizationUrl,
  discovery,
  randomNonce,
  randomState,
  type Configuration,
} from "openid-client";
import type { AuthConfig } from "./config";

export const GOOGLE_ISSUER_URL = "https://accounts.google.com";

export const GOOGLE_OAUTH_COOKIE = "google_oauth_state";

export type GoogleOAuthFailureReason = "invalid_state" | "invalid_callback";

export class GoogleAuthError extends Error {
  constructor(message: string, public readonly reason: GoogleOAuthFailureReason) {
    super(message);
    this.name = "GoogleAuthError";
  }
}

export interface GoogleVerifiedClaims {
  sub: string;
  email: string;
  email_verified: boolean;
}

export function googleAuthEnabled(config: AuthConfig): boolean {
  return (
    config.googleAuthEnabled &&
    !!config.googleClientId &&
    !!config.googleClientSecret &&
    !!config.googleRedirectUri
  );
}

export function generateGoogleStateAndNonce(): { state: string; nonce: string } {
  return { state: randomState(), nonce: randomNonce() };
}

export function googleOauthCookieOptions(): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/api/auth/google";
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth/google",
    maxAge: 600,
  };
}

export function clearGoogleOauthCookieOptions(): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/api/auth/google";
  maxAge: 0;
} {
  return { ...googleOauthCookieOptions(), maxAge: 0 };
}

async function getGoogleConfiguration(config: AuthConfig): Promise<Configuration> {
  const oauthConfig = await discovery(
    new URL(GOOGLE_ISSUER_URL),
    config.googleClientId!,
    {
      client_secret: config.googleClientSecret!,
      redirect_uris: [config.googleRedirectUri!],
    }
  );
  return oauthConfig;
}

export async function buildGoogleAuthorizationUrl(
  config: AuthConfig,
  state: string,
  nonce: string
): Promise<string> {
  const oauthConfig = await getGoogleConfiguration(config);
  const url = buildAuthorizationUrl(oauthConfig, {
    scope: "openid email profile",
    state,
    nonce,
    redirect_uri: config.googleRedirectUri!,
    prompt: "select_account",
  });
  return url.toString();
}

interface TokenSetLike {
  claims(): { sub?: unknown; email?: unknown; email_verified?: unknown } | undefined;
}

export async function verifyGoogleCallback(
  config: AuthConfig,
  currentUrl: string,
  state: string,
  nonce: string
): Promise<GoogleVerifiedClaims> {
  const responseState = new URL(currentUrl).searchParams.get("state");
  if (responseState !== state) {
    throw new GoogleAuthError("OAuth state mismatch", "invalid_state");
  }

  const oauthConfig = await getGoogleConfiguration(config);
  let tokenSet: TokenSetLike;
  try {
    tokenSet = await authorizationCodeGrant(oauthConfig, new URL(currentUrl), {
      expectedState: state,
      expectedNonce: nonce,
    });
  } catch {
    throw new GoogleAuthError("OIDC callback validation failed", "invalid_callback");
  }

  const claims = tokenSet.claims();
  if (
    !claims ||
    typeof claims.sub !== "string" ||
    typeof claims.email !== "string" ||
    typeof claims.email_verified !== "boolean"
  ) {
    throw new GoogleAuthError("ID token missing required claims", "invalid_callback");
  }
  return { sub: claims.sub, email: claims.email, email_verified: claims.email_verified };
}