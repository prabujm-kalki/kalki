import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSelect,
  mockInsert,
  mockUpdate,
  mockDelete,
  mockTransaction,
  mockSendWhatsAppTextMessage,
  mockSendWhatsAppTemplate,
  mockRecordAuditEvent,
  mockHashPassword,
} = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockInsert: vi.fn(),
  mockUpdate: vi.fn(),
  mockDelete: vi.fn(),
  mockTransaction: vi.fn(),
  mockSendWhatsAppTextMessage: vi.fn(),
  mockSendWhatsAppTemplate: vi.fn(),
  mockRecordAuditEvent: vi.fn(),
  mockHashPassword: vi.fn(async (pw: string) => `hashed:${pw}`),
}));

vi.mock("@/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete,
    transaction: mockTransaction,
  },
}));

vi.mock("@/lib/whatsapp", () => ({
  sendWhatsAppTextMessage: mockSendWhatsAppTextMessage,
  sendWhatsAppTemplate: mockSendWhatsAppTemplate,
}));

vi.mock("@/domains/audit/service", () => ({
  recordAuditEvent: mockRecordAuditEvent,
}));

vi.mock("better-auth/crypto", () => ({
  hashPassword: mockHashPassword,
}));

import {
  ForgotPasswordError,
  requestPasswordResetOtp,
  verifyOtpAndResetPassword,
} from "@/lib/forgot-password";

function mockTargetAccountSelects(opts?: { userFound?: boolean }) {
  const userFound = opts?.userFound ?? true;
  let call = 0;
  mockSelect.mockImplementation(() => {
    call++;
    if (call === 1) {
      // authUsers lookup
      return {
        from: () => ({
          where: () => ({
            limit: async () =>
              userFound
                ? [{ id: "user-1", email: "9944193739@kalki.internal" }]
                : [],
          }),
        }),
      };
    }
    if (call === 2) {
      // employees + people lookup
      return {
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () => [
                {
                  employeeId: "emp-1",
                  organizationId: "org-1",
                  locationId: "loc-1",
                  phone: "9944193739",
                },
              ],
            }),
          }),
        }),
      };
    }
    // authVerifications lookup
    return {
      from: () => ({
        where: () => ({
          orderBy: () => ({
            limit: async () => [],
          }),
        }),
      }),
    };
  });
}

describe("WhatsApp Forgot Password", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.WHATSAPP_OTP_TEMPLATE_NAME;
    mockDelete.mockReturnValue({ where: async () => undefined });
    mockInsert.mockReturnValue({ values: async () => undefined });
    mockUpdate.mockReturnValue({ set: () => ({ where: async () => undefined }) });
  });

  it("returns generic success without sending WhatsApp when account does not exist", async () => {
    mockTargetAccountSelects({ userFound: false });

    const res = await requestPasswordResetOtp("9999999999");
    expect(res.success).toBe(true);
    expect(mockSendWhatsAppTextMessage).not.toHaveBeenCalled();
  });

  it("stores hashed OTP and sends WhatsApp template for valid account", async () => {
    mockTargetAccountSelects({ userFound: true });
    mockSendWhatsAppTemplate.mockResolvedValue({ success: true, messageId: "wamid.1" });

    const res = await requestPasswordResetOtp("9944193739");
    expect(res.success).toBe(true);
    expect(res.maskedPhone).toBe("******3739");
    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockSendWhatsAppTemplate).toHaveBeenCalledWith(
      "9944193739",
      "kalki_password_reset_otp",
      [expect.stringMatching(/^\d{6}$/)],
      "org-1",
      "en",
      undefined,
      {
        buttonParams: [
          {
            index: 0,
            subType: "copy_code",
            text: expect.stringMatching(/^\d{6}$/),
          },
        ],
      },
    );
  });

  it("cleans up verification and throws 502 if WhatsApp delivery fails", async () => {
    mockTargetAccountSelects({ userFound: true });
    mockSendWhatsAppTemplate.mockResolvedValue({
      success: false,
      error: "Template error",
    });
    mockSendWhatsAppTextMessage.mockResolvedValue({
      success: false,
      error: "Credentials missing",
    });

    await expect(requestPasswordResetOtp("9944193739")).rejects.toMatchObject({
      statusCode: 502,
      code: "WHATSAPP_DELIVERY_FAILED",
    });
    expect(mockDelete).toHaveBeenCalledTimes(2);
  });

  it("enforces 60-second cooldown between OTP requests", async () => {
    let call = 0;
    mockSelect.mockImplementation(() => {
      call++;
      if (call === 1) {
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: "user-1", email: "9944193739@kalki.internal" }],
            }),
          }),
        };
      }
      if (call === 2) {
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    employeeId: "emp-1",
                    organizationId: "org-1",
                    locationId: "loc-1",
                    phone: "9944193739",
                  },
                ],
              }),
            }),
          }),
        };
      }
      return {
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: async () => [
                {
                  id: "ver-1",
                  identifier: "pwd-reset:user-1",
                  value: "{}",
                  expiresAt: new Date(Date.now() + 600_000),
                  createdAt: new Date(Date.now() - 10_000),
                },
              ],
            }),
          }),
        }),
      };
    });

    await expect(requestPasswordResetOtp("9944193739")).rejects.toMatchObject({
      statusCode: 429,
      code: "RATE_LIMITED",
    });
  });

  it("verifies OTP, hashes new password, revokes sessions, and records audit event", async () => {
    let capturedOtp = "";
    mockTargetAccountSelects({ userFound: true });
    mockSendWhatsAppTemplate.mockImplementation(async (_phone, _tpl, params: string[]) => {
      capturedOtp = params[0] ?? "";
      return { success: true, messageId: "wamid.1" };
    });

    let storedValue = "";
    mockInsert.mockReturnValue({
      values: async (vals: { value: string }) => {
        storedValue = vals.value;
      },
    });

    await requestPasswordResetOtp("9944193739");
    expect(capturedOtp).toMatch(/^\d{6}$/);

    // Now mock selects for verifyOtpAndResetPassword
    let verifyCall = 0;
    mockSelect.mockImplementation(() => {
      verifyCall++;
      if (verifyCall === 1) {
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: "user-1", email: "9944193739@kalki.internal" }],
            }),
          }),
        };
      }
      if (verifyCall === 2) {
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    employeeId: "emp-1",
                    organizationId: "org-1",
                    locationId: "loc-1",
                    phone: "9944193739",
                  },
                ],
              }),
            }),
          }),
        };
      }
      return {
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: async () => [
                {
                  id: "ver-1",
                  identifier: "pwd-reset:user-1",
                  value: storedValue,
                  expiresAt: new Date(Date.now() + 300_000),
                },
              ],
            }),
          }),
        }),
      };
    });

    const txUpdate = vi.fn().mockReturnValue({ set: () => ({ where: async () => undefined }) });
    const txDelete = vi.fn().mockReturnValue({ where: async () => undefined });
    mockTransaction.mockImplementation(async (fn) =>
      fn({ update: txUpdate, delete: txDelete }),
    );

    const resetRes = await verifyOtpAndResetPassword({
      identifier: "9944193739",
      otp: capturedOtp,
      newPassword: "NewPassword@123",
    });

    expect(resetRes.success).toBe(true);
    expect(mockHashPassword).toHaveBeenCalledWith("NewPassword@123");
    expect(txUpdate).toHaveBeenCalledTimes(1);
    expect(txDelete).toHaveBeenCalledTimes(2);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("rejects wrong OTP and increments attempt counter", async () => {
    let call = 0;
    mockSelect.mockImplementation(() => {
      call++;
      if (call === 1) {
        return {
          from: () => ({
            where: () => ({
              limit: async () => [{ id: "user-1", email: "9944193739@kalki.internal" }],
            }),
          }),
        };
      }
      if (call === 2) {
        return {
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [
                  {
                    employeeId: "emp-1",
                    organizationId: "org-1",
                    locationId: "loc-1",
                    phone: "9944193739",
                  },
                ],
              }),
            }),
          }),
        };
      }
      return {
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: async () => [
                {
                  id: "ver-1",
                  identifier: "pwd-reset:user-1",
                  value: JSON.stringify({
                    otpHash: "00".repeat(32),
                    attempts: 1,
                    phone: "9944193739",
                  }),
                  expiresAt: new Date(Date.now() + 300_000),
                },
              ],
            }),
          }),
        }),
      };
    });

    await expect(
      verifyOtpAndResetPassword({
        identifier: "9944193739",
        otp: "123456",
        newPassword: "NewPassword@123",
      }),
    ).rejects.toThrow(ForgotPasswordError);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });
});
