import { describe, it, expect } from "vitest";
import {
  evaluatePunchInGate,
  evaluatePunchOutGate,
  evaluateCashierEodGate,
} from "./punchOutGateService";

describe("evaluatePunchInGate", () => {
  it("allows punch-in when yesterday had both punch-in and punch-out and no unclosed break", () => {
    const res = evaluatePunchInGate({
      hasYesterdayPunchIn: true,
      hasYesterdayPunchOut: true,
      hasUnclosedYesterdayBreak: false,
      hasRegularizationRequest: false,
    });
    expect(res.allowed).toBe(true);
  });

  it("blocks punch-in when yesterday punch-out is missing without regularization", () => {
    const res = evaluatePunchInGate({
      hasYesterdayPunchIn: true,
      hasYesterdayPunchOut: false,
      hasUnclosedYesterdayBreak: false,
      hasRegularizationRequest: false,
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("punch-out is missing");
  });

  it("blocks punch-in when yesterday break-out is missing without regularization", () => {
    const res = evaluatePunchInGate({
      hasYesterdayPunchIn: true,
      hasYesterdayPunchOut: true,
      hasUnclosedYesterdayBreak: true,
      hasRegularizationRequest: false,
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("break-out is missing");
  });

  it("blocks punch-in with combined message when both punch-out and break-out are missing", () => {
    const res = evaluatePunchInGate({
      hasYesterdayPunchIn: true,
      hasYesterdayPunchOut: false,
      hasUnclosedYesterdayBreak: true,
      hasRegularizationRequest: false,
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("punch-out and break-out are missing");
  });

  it("allows punch-in when regularization request is submitted", () => {
    const res = evaluatePunchInGate({
      hasYesterdayPunchIn: true,
      hasYesterdayPunchOut: false,
      hasUnclosedYesterdayBreak: true,
      hasRegularizationRequest: true,
    });
    expect(res.allowed).toBe(true);
  });
});

describe("evaluatePunchOutGate", () => {
  it("blocks punch-out on pending mandatory tasks (stock close, cashier EOD, PO, cash flow)", () => {
    const res = evaluatePunchOutGate([
      {
        id: "t1",
        status: "pending",
        contextData: { blocksPunchOut: true, taskType: "eod_closing_stock" },
      },
      {
        id: "t2",
        status: "in_progress",
        contextData: { blocksPunchOut: true, taskType: "cashier_eod_sale" },
      },
      {
        id: "t3",
        status: "pending",
        contextData: { blocksPunchOut: true, taskType: "po_placed" },
      },
      {
        id: "t4",
        status: "pending",
        contextData: { blocksPunchOut: true, taskType: "supervisor_cash_flow" },
      },
    ]);

    expect(res.allowed).toBe(false);
    expect(res.blockingTasks.map((t) => t.title)).toEqual([
      "EOD Closing Stock",
      "Cashier EOD Sale Close",
      "Purchase Order Placed",
      "Daily Cash Flow",
    ]);
  });

  it("ignores completed tasks and non-blocking tasks", () => {
    const res = evaluatePunchOutGate([
      {
        id: "t1",
        status: "completed",
        contextData: { blocksPunchOut: true, taskType: "eod_closing_stock" },
      },
      {
        id: "t2",
        status: "pending",
        contextData: { blocksPunchOut: false, taskType: "po_placed" },
      },
    ]);

    expect(res.allowed).toBe(true);
    expect(res.blockingTasks).toHaveLength(0);
  });

  it("respects disabledTaskTypes configuration", () => {
    const res = evaluatePunchOutGate(
      [
        {
          id: "t1",
          status: "pending",
          contextData: { blocksPunchOut: true, taskType: "po_placed" },
        },
      ],
      { disabledTaskTypes: ["po_placed"] }
    );

    expect(res.allowed).toBe(true);
    expect(res.blockingTasks).toHaveLength(0);
  });
});

describe("evaluateCashierEodGate", () => {
  it("allows punch-out for non-cashiers", () => {
    const res = evaluateCashierEodGate({
      isCashier: false,
      gateEnabled: true,
      isDayClosed: false,
      pdfSent: false,
      excelSent: false,
    });
    expect(res).toBeNull();
  });

  it("allows punch-out when gate is disabled in settings", () => {
    const res = evaluateCashierEodGate({
      isCashier: true,
      gateEnabled: false,
      isDayClosed: false,
      pdfSent: false,
      excelSent: false,
    });
    expect(res).toBeNull();
  });

  it("blocks cashier punch-out if EOD day close is not completed", () => {
    const res = evaluateCashierEodGate({
      isCashier: true,
      gateEnabled: true,
      isDayClosed: false,
      pdfSent: false,
      excelSent: false,
    });
    expect(res).not.toBeNull();
    expect(res?.blockingTask.taskType).toBe("cashier_eod_sale");
    expect(res?.reason).toContain("Complete Cashier EOD Day Close");
  });

  it("blocks cashier punch-out if EOD is closed but PDF or Excel not sent", () => {
    const resMissingExcel = evaluateCashierEodGate({
      isCashier: true,
      gateEnabled: true,
      isDayClosed: true,
      pdfSent: true,
      excelSent: false,
    });
    expect(resMissingExcel).not.toBeNull();
    expect(resMissingExcel?.reason).toContain("send both the EOD PDF and Excel");

    const resMissingPdf = evaluateCashierEodGate({
      isCashier: true,
      gateEnabled: true,
      isDayClosed: true,
      pdfSent: false,
      excelSent: true,
    });
    expect(resMissingPdf).not.toBeNull();
  });

  it("allows cashier punch-out only when EOD is closed and both PDF and Excel are sent", () => {
    const res = evaluateCashierEodGate({
      isCashier: true,
      gateEnabled: true,
      isDayClosed: true,
      pdfSent: true,
      excelSent: true,
    });
    expect(res).toBeNull();
  });
});
