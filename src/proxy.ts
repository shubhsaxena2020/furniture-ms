import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate only (cookie present). Real authorisation runs server-side in every page, route
 * handler and server action (requirePage / requirePerm). Public: login, signed share links, health and the API v1
 * (which uses its own API keys).
 */
export function proxy(req: NextRequest) {
  if (!req.cookies.has("fms_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|forbidden|s/|api/v1/|api/health|api/files/|_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|robots.txt).*)"],
};
