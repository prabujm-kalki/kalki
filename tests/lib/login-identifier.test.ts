import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockSelectDistinct } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockSelectDistinct: vi.fn(),
}));

vi.mock("@/db", () => ({
  db: {
    select: mockSelect,
    selectDistinct: mockSelectDistinct,
  },
}));

import { resolveLoginIdentifier } from "@/lib/login-identifier";

describe("resolveLoginIdentifier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes through internal @kalki.internal emails trimmed and lowercased", async () => {
    const result = await resolveLoginIdentifier("  9944193739@KALKI.INTERNAL ");
    expect(result).toEqual({
      status: "resolved",
      email: "9944193739@kalki.internal",
    });
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("returns direct authUsers email match when present", async () => {
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [{ email: "Admin@Kalki.com" }],
        }),
      }),
    });

    const result = await resolveLoginIdentifier("admin@kalki.com");
    expect(result).toEqual({ status: "resolved", email: "Admin@Kalki.com" });
    expect(mockSelectDistinct).not.toHaveBeenCalled();
  });

  it("resolves unique people.email to linked authUsers.email", async () => {
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [],
        }),
      }),
    });
    mockSelectDistinct.mockReturnValue({
      from: () => ({
        innerJoin: () => ({
          innerJoin: () => ({
            where: async () => [{ email: "9876543210@kalki.internal" }],
          }),
        }),
      }),
    });

    const result = await resolveLoginIdentifier("  John.Doe@Example.com ");
    expect(result).toEqual({
      status: "resolved",
      email: "9876543210@kalki.internal",
    });
  });

  it("returns ambiguous when multiple accounts share the same profile email", async () => {
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          limit: async () => [],
        }),
      }),
    });
    mockSelectDistinct.mockReturnValue({
      from: () => ({
        innerJoin: () => ({
          innerJoin: () => ({
            where: async () => [
              { email: "8434938031@kalki.internal" },
              { email: "9790014356@kalki.internal" },
            ],
          }),
        }),
      }),
    });

    const result = await resolveLoginIdentifier("prabu.jm@gmail.com");
    expect(result).toEqual({ status: "ambiguous" });
  });
});
