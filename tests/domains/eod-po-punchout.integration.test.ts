import { describe, it, expect } from "vitest";
import { computeSuggestedPoFromClosingStock } from "@/domains/purchasing/eodClosingStockService";
import { evaluatePunchOutGate } from "@/domains/attendance/punchOutGateService";

describe("Integration: EOD Closing Stock -> PO Queue -> Task-Gated Punch-Out", () => {
  it("enforces full end-to-end workflow for staff and supervisor", () => {
    // 1. Staff has pending EOD Closing Stock task -> punch-out is blocked
    const staffBefore = evaluatePunchOutGate([
      {
        id: "staff-eod-task",
        status: "pending",
        contextData: {
          taskType: "eod_closing_stock",
          title: "EOD Closing Stock",
          blocksPunchOut: true,
        },
      },
    ]);
    expect(staffBefore.allowed).toBe(false);

    // 2. Staff submits EOD Closing Stock -> PO Queue suggestions are computed
    const suggestedPo = computeSuggestedPoFromClosingStock([
      { itemId: "tomato", closingStock: 4, parLevel: 15, openPoQty: 2 },
    ]);
    expect(suggestedPo[0].suggestedOrderQty).toBe(9);

    // 3. Staff's EOD Closing Stock task is now completed -> staff can punch out
    const staffAfter = evaluatePunchOutGate([
      {
        id: "staff-eod-task",
        status: "completed",
        contextData: {
          taskType: "eod_closing_stock",
          title: "EOD Closing Stock",
          blocksPunchOut: true,
        },
      },
    ]);
    expect(staffAfter.allowed).toBe(true);

    // 4. Supervisor has pending Purchase Order Placed task -> punch-out is blocked
    const supervisorBefore = evaluatePunchOutGate([
      {
        id: "sup-po-task",
        status: "pending",
        contextData: {
          taskType: "po_placed",
          title: "Purchase Order Placed",
          blocksPunchOut: true,
        },
      },
    ]);
    expect(supervisorBefore.allowed).toBe(false);

    // 5. Supervisor places PO -> task is completed -> supervisor can punch out
    const supervisorAfter = evaluatePunchOutGate([
      {
        id: "sup-po-task",
        status: "completed",
        contextData: {
          taskType: "po_placed",
          title: "Purchase Order Placed",
          blocksPunchOut: true,
        },
      },
    ]);
    expect(supervisorAfter.allowed).toBe(true);
  });
});
