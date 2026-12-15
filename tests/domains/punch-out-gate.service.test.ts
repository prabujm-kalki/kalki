import { describe, it, expect } from "vitest";
import {
  evaluatePunchOutGate,
  evaluatePunchInGate,
} from "@/domains/attendance/punchOutGateService";

describe("Phase 2: Task-Gated Punch-Out", () => {
  it("blocks staff punch-out when EOD Closing Stock task is pending", () => {
    const result = evaluatePunchOutGate([
      {
        id: "task-eod-1",
        status: "pending",
        contextData: {
          taskType: "eod_closing_stock",
          title: "EOD Closing Stock",
          blocksPunchOut: true,
        },
      },
    ]);

    expect(result.allowed).toBe(false);
    expect(result.blockingTasks).toHaveLength(1);
    expect(result.blockingTasks[0].taskType).toBe("eod_closing_stock");
    expect(result.reason).toContain("EOD Closing Stock");
  });

  it("allows staff punch-out once EOD Closing Stock task is completed", () => {
    const result = evaluatePunchOutGate([
      {
        id: "task-eod-1",
        status: "completed",
        contextData: {
          taskType: "eod_closing_stock",
          title: "EOD Closing Stock",
          blocksPunchOut: true,
        },
      },
    ]);

    expect(result.allowed).toBe(true);
    expect(result.blockingTasks).toHaveLength(0);
  });

  it("blocks supervisor punch-out when Purchase Order Placed task is pending", () => {
    const result = evaluatePunchOutGate([
      {
        id: "task-po-1",
        status: "in_progress",
        contextData: {
          taskType: "po_placed",
          title: "Purchase Order Placed",
          blocksPunchOut: true,
        },
      },
    ]);

    expect(result.allowed).toBe(false);
    expect(result.blockingTasks).toHaveLength(1);
    expect(result.blockingTasks[0].taskType).toBe("po_placed");
    expect(result.reason).toContain("Purchase Order Placed");
  });

  it("allows supervisor punch-out once Purchase Order Placed task is completed", () => {
    const result = evaluatePunchOutGate([
      {
        id: "task-po-1",
        status: "completed",
        contextData: {
          taskType: "po_placed",
          title: "Purchase Order Placed",
          blocksPunchOut: true,
        },
      },
    ]);

    expect(result.allowed).toBe(true);
    expect(result.blockingTasks).toHaveLength(0);
  });

  it("blocks next-day punch-in when yesterday punch-out is missing and no regularization exists", () => {
    const result = evaluatePunchInGate({
      hasYesterdayPunchIn: true,
      hasYesterdayPunchOut: false,
      hasRegularizationRequest: false,
    });
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("regularization");
  });

  it("allows next-day punch-in once regularization request is submitted", () => {
    const result = evaluatePunchInGate({
      hasYesterdayPunchIn: true,
      hasYesterdayPunchOut: false,
      hasRegularizationRequest: true,
    });
    expect(result.allowed).toBe(true);
  });
});
