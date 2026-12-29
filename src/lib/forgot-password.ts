import crypto from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import { db } from "@/db";
import {
  authAccounts,
  authSessions,
  authUsers,
  authVerifications,
  employees,
  organizationMemberships,
  people,
} from "@/db/schema";
import { recordAuditEvent } from "@/domains/audit/service";
import { resolveLoginIdentifier } from "@/lib/login-identifier";
import { sendWhatsAppTemplate, sendWhatsAppTextMessage } from "@/lib/whatsapp";

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_COOLDOWN_MS = 60 * 1000; // 60 seconds
const MAX_OTP_ATTEMPTS = 5;

export class ForgotPasswordError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400,
    public readonly code: string = "FORGOT_PASSWORD_ERROR",
  ) {
    super(message);
    this.name = "ForgotPasswordError";
  }
}

interface ResetTarget {
  userId: string;
  phone: string;
  organizationId?: string;
  locationId?: string;
  employeeId?: string;
}

interface VerificationPayload {
  otpHash: string;
  attempts: number;
  phone: string;
}

function hashOtp(userId: string, otp: string): string {
  const secret = process.env.BETTER_AUTH_SECRET || "kalki-otp-secret";
  return crypto
    .createHmac("sha256", secret)
    .update(`${userId}:${otp}`)
    .digest("hex");
}

function safeCompareHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractTenDigitPhone(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  return null;
}

export async function findAccountForPasswordReset(
  rawIdentifier: string,
): Promise<ResetTarget | null> {
  const trimmed = rawIdentifier.trim();
  if (!trimmed) {
    throw new ForgotPasswordError("Mobile number or email is required", 400, "INVALID_INPUT");
  }

  let candidateAuthEmail: string;
  if (trimmed.includes("@")) {
    const resolved = await resolveLoginIdentifier(trimmed);
    if (resolved.status === "ambiguous") {
      throw new ForgotPasswordError(
        "Multiple accounts are linked to this email address. Please enter your mobile number.",
        400,
        "AMBIGUOUS_EMAIL",
      );
    }
    candidateAuthEmail = resolved.email;
  } else {
    const digits = extractTenDigitPhone(trimmed);
    candidateAuthEmail = `${digits ?? trimmed}@kalki.internal`;
  }

  const [userRow] = await db
    .select({ id: authUsers.id, email: authUsers.email })
    .from(authUsers)
    .where(sql`LOWER(TRIM(${authUsers.email})) = ${candidateAuthEmail.toLowerCase()}`)
    .limit(1);

  if (!userRow) return null;

  const [empRow] = await db
    .select({
      employeeId: employees.id,
      organizationId: employees.organizationId,
      locationId: employees.locationId,
      phone: people.phone,
    })
    .from(employees)
    .innerJoin(people, eq(people.id, employees.personId))
    .where(eq(employees.userId, userRow.id))
    .limit(1);

  let phone = empRow?.phone ?? null;
  if (!phone && userRow.email.endsWith("@kalki.internal")) {
    phone = extractTenDigitPhone(userRow.email.split("@")[0]);
  }
  if (!phone) {
    throw new ForgotPasswordError(
      "No mobile number is linked to this account for WhatsApp OTP delivery. Please contact your administrator.",
      400,
      "NO_PHONE_LINKED",
    );
  }

  let organizationId = empRow?.organizationId;
  if (!organizationId) {
    const [orgMember] = await db
      .select({ organizationId: organizationMemberships.organizationId })
      .from(organizationMemberships)
      .where(eq(organizationMemberships.userId, userRow.id))
      .limit(1);
    organizationId = orgMember?.organizationId;
  }

  return {
    userId: userRow.id,
    phone,
    organizationId,
    locationId: empRow?.locationId,
    employeeId: empRow?.employeeId,
  };
}

export async function requestPasswordResetOtp(rawIdentifier: string) {
  const target = await findAccountForPasswordReset(rawIdentifier);

  // Avoid leaking whether an unknown identifier exists
  if (!target) {
    return {
      success: true,
      message: "If an account exists for this mobile number or email, a WhatsApp OTP has been sent.",
    };
  }

  const verificationIdentifier = `pwd-reset:${target.userId}`;
  const now = new Date();

  const [recent] = await db
    .select()
    .from(authVerifications)
    .where(eq(authVerifications.identifier, verificationIdentifier))
    .orderBy(desc(authVerifications.createdAt))
    .limit(1);

  if (recent?.createdAt && now.getTime() - recent.createdAt.getTime() < OTP_COOLDOWN_MS) {
    const waitSeconds = Math.ceil(
      (OTP_COOLDOWN_MS - (now.getTime() - recent.createdAt.getTime())) / 1000,
    );
    throw new ForgotPasswordError(
      `Please wait ${waitSeconds} seconds before requesting another OTP.`,
      429,
      "RATE_LIMITED",
    );
  }

  const otp = crypto.randomInt(100000, 1000000).toString();
  const verificationId = crypto.randomUUID();
  const payload: VerificationPayload = {
    otpHash: hashOtp(target.userId, otp),
    attempts: 0,
    phone: target.phone,
  };

  await db.delete(authVerifications).where(eq(authVerifications.identifier, verificationIdentifier));
  await db.insert(authVerifications).values({
    id: verificationId,
    identifier: verificationIdentifier,
    value: JSON.stringify(payload),
    expiresAt: new Date(now.getTime() + OTP_TTL_MS),
    createdAt: now,
    updatedAt: now,
  });

  const otpTemplateName =
    process.env.WHATSAPP_OTP_TEMPLATE_NAME?.trim() || "kalki_password_reset_otp";
  const otpTemplateLang = process.env.WHATSAPP_OTP_TEMPLATE_LANG?.trim() || "en";

  let waResult = await sendWhatsAppTemplate(
    target.phone,
    otpTemplateName,
    [otp],
    target.organizationId,
    otpTemplateLang,
    undefined,
    {
      buttonParams: [{ index: 0, subType: "copy_code", text: otp }],
    },
  );

  if (!waResult.success && !process.env.WHATSAPP_OTP_TEMPLATE_NAME?.trim()) {
    waResult = await sendWhatsAppTextMessage(
      target.phone,
      `Your Kalki BOS password reset OTP is: *${otp}*\n\nThis code is valid for 10 minutes. Do not share it with anyone.`,
      target.organizationId,
    );
  }

  if (!waResult.success) {
    await db.delete(authVerifications).where(eq(authVerifications.id, verificationId));
    throw new ForgotPasswordError(
      waResult.error || "Failed to send WhatsApp OTP. Please contact your administrator.",
      502,
      "WHATSAPP_DELIVERY_FAILED",
    );
  }

  const maskedPhone = `******${target.phone.slice(-4)}`;
  return {
    success: true,
    maskedPhone,
    message: `A 6-digit OTP has been sent to your WhatsApp (${maskedPhone}).`,
  };
}

export async function verifyOtpAndResetPassword(params: {
  identifier: string;
  otp: string;
  newPassword: string;
}) {
  const otp = params.otp.trim();
  if (!/^\d{6}$/.test(otp)) {
    throw new ForgotPasswordError("Please enter a valid 6-digit OTP.", 400, "INVALID_OTP");
  }
  if (!params.newPassword || params.newPassword.length < 8) {
    throw new ForgotPasswordError(
      "Password must be at least 8 characters long.",
      400,
      "WEAK_PASSWORD",
    );
  }

  const target = await findAccountForPasswordReset(params.identifier);
  if (!target) {
    throw new ForgotPasswordError("Invalid or expired OTP.", 400, "INVALID_OTP");
  }

  const verificationIdentifier = `pwd-reset:${target.userId}`;
  const [record] = await db
    .select()
    .from(authVerifications)
    .where(eq(authVerifications.identifier, verificationIdentifier))
    .orderBy(desc(authVerifications.createdAt))
    .limit(1);

  if (!record || record.expiresAt.getTime() <= Date.now()) {
    if (record) {
      await db.delete(authVerifications).where(eq(authVerifications.id, record.id));
    }
    throw new ForgotPasswordError(
      "OTP has expired or was not requested. Please request a new OTP.",
      400,
      "EXPIRED_OTP",
    );
  }

  let parsedValue: VerificationPayload;
  try {
    parsedValue = JSON.parse(record.value) as VerificationPayload;
  } catch {
    throw new ForgotPasswordError("Invalid OTP state. Please request a new OTP.", 400, "INVALID_OTP");
  }

  if (parsedValue.attempts >= MAX_OTP_ATTEMPTS) {
    await db.delete(authVerifications).where(eq(authVerifications.id, record.id));
    throw new ForgotPasswordError(
      "Too many invalid OTP attempts. Please request a new OTP.",
      429,
      "TOO_MANY_ATTEMPTS",
    );
  }

  const submittedHash = hashOtp(target.userId, otp);
  if (!safeCompareHex(submittedHash, parsedValue.otpHash)) {
    const nextAttempts = parsedValue.attempts + 1;
    await db
      .update(authVerifications)
      .set({
        value: JSON.stringify({ ...parsedValue, attempts: nextAttempts }),
        updatedAt: new Date(),
      })
      .where(eq(authVerifications.id, record.id));

    throw new ForgotPasswordError(
      `Incorrect OTP. ${MAX_OTP_ATTEMPTS - nextAttempts} attempt(s) remaining.`,
      400,
      "INVALID_OTP",
    );
  }

  const hashedPassword = await hashPassword(params.newPassword);
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx
      .update(authAccounts)
      .set({ password: hashedPassword, updatedAt: now })
      .where(
        and(
          eq(authAccounts.userId, target.userId),
          eq(authAccounts.providerId, "credential"),
        ),
      );

    await tx.delete(authSessions).where(eq(authSessions.userId, target.userId));
    await tx
      .delete(authVerifications)
      .where(eq(authVerifications.identifier, verificationIdentifier));

    if (target.organizationId && target.locationId && target.employeeId) {
      await recordAuditEvent(
        {
          organizationId: target.organizationId,
          locationId: target.locationId,
          actorUserId: target.userId,
          eventType: "SELF_SERVICE_PASSWORD_RESET",
          action: "UPDATE",
          entityType: "employee",
          entityId: target.employeeId,
        },
        tx,
      );
    }
  });

  return {
    success: true,
    message: "Your password has been reset successfully. You can now log in.",
  };
}
