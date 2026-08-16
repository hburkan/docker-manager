import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";

const sessionCookieName = getAuthConfig().sessionCookieName;

const PROTECTED_PREFIXES = [
  "/servers",
  "/containers",
  "/images",
  "/volumes",
  "/networks",
  "/compose",
  "/settings",
];

function isProtected(pathname: string): boolean {
  if (pathname === "/") return true;
  return PROTECTED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(p + "/")
  );
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isProtected(pathname) && !request.cookies.has(sessionCookieName)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)"],
};