import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";
import {
  buildGoogleAuthorizationUrl,
  generateGoogleStateAndNonce,
  googleAuthEnabled,
  googleOauthCookieOptions,
  GOOGLE_OAUTH_COOKIE,
} from "@/lib/auth/google-oauth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const config = getAuthConfig();
  if (!googleAuthEnabled(config)) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Not found." } },
      { status: 404 }
    );
  }

  const { state, nonce } = generateGoogleStateAndNonce();

  let authorizationUrl: string;
  try {
    authorizationUrl = await buildGoogleAuthorizationUrl(config, state, nonce);
  } catch {
    return NextResponse.redirect(new URL("/login?google=error", req.url));
  }

  const res = NextResponse.redirect(authorizationUrl, 302);
  res.cookies.set(
    GOOGLE_OAUTH_COOKIE,
    JSON.stringify({ state, nonce }),
    googleOauthCookieOptions()
  );
  return res;
}