import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ForgotPasswordError,
  verifyOtpAndResetPassword,
} from "@/lib/forgot-password";

const resetSchema = z.object({
  identifier: z.string().trim().min(1, "Mobile number or email is required"),
  otp: z.string().trim().regex(/^\d{6}$/, "Please enter a valid 6-digit OTP"),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters long"),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = resetSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 },
      );
    }

    const result = await verifyOtpAndResetPassword(parsed.data);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ForgotPasswordError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode },
      );
    }
    console.error("Forgot password reset error:", error);
    return NextResponse.json(
      { error: "Unable to reset password" },
      { status: 500 },
    );
  }
}
