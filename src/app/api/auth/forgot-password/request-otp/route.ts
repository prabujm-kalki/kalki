import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ForgotPasswordError,
  requestPasswordResetOtp,
} from "@/lib/forgot-password";

const requestOtpSchema = z.object({
  identifier: z.string().trim().min(1, "Mobile number or email is required"),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = requestOtpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 },
      );
    }

    const result = await requestPasswordResetOtp(parsed.data.identifier);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ForgotPasswordError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode },
      );
    }
    console.error("Forgot password request-otp error:", error);
    return NextResponse.json(
      { error: "Unable to process password reset request" },
      { status: 500 },
    );
  }
}
