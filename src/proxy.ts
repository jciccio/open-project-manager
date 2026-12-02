import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { JWT_SECRET } from "@/lib/env";
import { API_TOKEN_AUDIENCE, SESSION_AUDIENCE, hasAllowedClaims } from "@/lib/tokenClaims";

const PUBLIC_PATHS = [
  "/login",
  "/register",
  "/api/v1/auth/login",
  "/api/v1/auth/session-expired",
  "/api/v1/auth/oidc/login",
  "/api/v1/auth/oidc/callback",
  "/api/v1/integrations/discord/interactions",
  "/api/v1/inbound-email",
  "/api/v1/integrations/slack/commands",
  "/api/v1/integrations/slack/events",
];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Check Bearer Token header or Cookie
  let token = request.cookies.get("opm_session")?.value;
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.substring(7).trim();
  }

  let isAuthenticated = false;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, JWT_SECRET, { algorithms: ["HS256"] });
      isAuthenticated = hasAllowedClaims(payload, [SESSION_AUDIENCE, API_TOKEN_AUDIENCE]);
    } catch {
      isAuthenticated = false;
    }
  }

  const isPublicPath = PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));

  // Handle API v1 endpoints
  if (pathname.startsWith("/api/v1")) {
    if (!isAuthenticated && !isPublicPath) {
      return NextResponse.json(
        { error: "Unauthorized. Please provide a valid Bearer token or session cookie." },
        { status: 401 }
      );
    }
    return NextResponse.next();
  }

  // Handle Page routes
  if (!isAuthenticated && !isPublicPath) {
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/" || request.nextUrl.search) {
      const returnTo = `${pathname}${request.nextUrl.search}`;
      loginUrl.searchParams.set("returnTo", returnTo);
    }
    return NextResponse.redirect(loginUrl);
  }

  if (isAuthenticated && isPublicPath) {
    const homeUrl = new URL("/", request.url);
    return NextResponse.redirect(homeUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - images, icons, and static assets in public/ (svg, png, jpg, etc.)
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
