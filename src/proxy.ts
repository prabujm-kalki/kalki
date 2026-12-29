import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Static/public paths should never be intercepted
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/public") ||
    pathname.startsWith("/static") ||
    pathname === "/privacy" ||
    pathname === "/terms" ||
    pathname === "/forgot-password" ||
    pathname === "/favicon.ico" ||
    pathname.includes(".") // Exclude files
  ) {
    return NextResponse.next();
  }

  // Fetch session directly via Better Auth in Node.js runtime (avoids loopback HTTP fetch failures)
  let session: Awaited<ReturnType<typeof auth.api.getSession>> | null = null;
  try {
    session = await auth.api.getSession({
      headers: request.headers,
    });
  } catch (e) {
    console.error("[proxy] Failed to get session:", e);
  }

  const isAuthRoute = pathname === "/login";

  // Case 1: Unauthenticated user trying to access a protected route
  if (!session && !isAuthRoute) {
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") {
      loginUrl.searchParams.set("next", pathname + request.nextUrl.search);
    }
    return NextResponse.redirect(loginUrl);
  }

  // Case 2: Authenticated user trying to access login page
  if (session && isAuthRoute) {
    // Determine where to send them
    const nextUrl = request.nextUrl.searchParams.get("next") || "/";
    return NextResponse.redirect(new URL(nextUrl, request.url));
  }

  // Case 3: Pass through
  return NextResponse.next();
}

export const config = {
  // Apply middleware to all routes except api, _next/static, _next/image, favicon.ico
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
