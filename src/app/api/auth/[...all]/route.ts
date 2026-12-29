import { NextResponse } from "next/server";
import { authHandler } from "@/lib/auth";
import { resolveLoginIdentifier } from "@/lib/login-identifier";

export const GET = authHandler.GET;
export const PATCH = authHandler.PATCH;
export const PUT = authHandler.PUT;
export const DELETE = authHandler.DELETE;

export async function POST(request: Request) {
  const pathname = new URL(request.url).pathname;

  if (pathname === "/api/auth/sign-in/email") {
    const body = await request
      .clone()
      .json()
      .catch(() => null);

    if (body && typeof body.email === "string") {
      const resolved = await resolveLoginIdentifier(body.email);
      if (resolved.status === "ambiguous") {
        return NextResponse.json(
          {
            message:
              "Multiple accounts are linked to this email address. Please sign in with your mobile number.",
            code: "AMBIGUOUS_EMAIL",
          },
          { status: 400 },
        );
      }

      if (resolved.email !== body.email) {
        const headers = new Headers(request.headers);
        headers.delete("content-length");
        const rewrittenRequest = new Request(request.url, {
          method: request.method,
          headers,
          body: JSON.stringify({ ...body, email: resolved.email }),
        });
        return authHandler.POST(rewrittenRequest);
      }
    }
  }

  return authHandler.POST(request);
}
