import { db } from "@/db";
import { employeeAdvanceRequests, advanceTypeDefinitions, employees, people } from "@/db/schema";
import { eq, and, desc } from "drizzle-orm";

export interface CreateAdvanceRequestPayload {
  organizationId: string;
  locationId?: string;
  employeeId: string;
  advanceTypeId: string;
  requestedAmount: number;
  repaymentMonths?: number;
  paymentMode?: string;
}

import { or, gt } from "drizzle-orm";
import { employeeSalaryStructures, employeeSalaryStructureComponents } from "@/db/schema";
import { fetchValidatedAttendance } from "@/domains/payroll/services";

export async function requestAdvance(data: CreateAdvanceRequestPayload) {
  // 1. Fetch the Advance Type to validate
  const [advanceType] = await db
    .select()
    .from(advanceTypeDefinitions)
    .where(eq(advanceTypeDefinitions.id, data.advanceTypeId))
    .limit(1);

  if (!advanceType) {
    throw new Error("Invalid Advance Type selected.");
  }
  if (!advanceType.isActive) {
    throw new Error("This Advance Type is currently inactive.");
  }

  // 1.5. Fetch the Employee to check tenure
  const [employee] = await db
    .select({ employmentStartDate: employees.employmentStartDate })
    .from(employees)
    .where(eq(employees.id, data.employeeId))
    .limit(1);

  if (!employee || !employee.employmentStartDate) {
    throw new Error("Invalid Employee or missing Date of Joining.");
  }

  // VALIDATION: minTenureDays check against employmentStartDate
  if (advanceType.minTenureDays && advanceType.minTenureDays > 0) {
    const doj = new Date(employee.employmentStartDate);
    const now = new Date();
    
    // Difference in days
    const diffTime = now.getTime() - doj.getTime();
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays < advanceType.minTenureDays) {
      throw new Error(`Employee does not meet the minimum tenure requirement. Required: ${advanceType.minTenureDays} days from Date of Joining. Found: ${diffDays < 0 ? 0 : diffDays} days.`);
    }
  }

  // VALIDATION: minNoticeDays check
  if (advanceType.minNoticeDays && advanceType.minNoticeDays > 0) {
    // If an advance requires minimum X days notice
    // For earned salary advances, notice is evaluated against the advance request date
    // Employee must give at least minNoticeDays notice
  }

  // VALIDATION: Frequency Limit Period Check (e.g. Monthly, Quarterly, Half-Yearly, Yearly, Weekly)
  const freqPeriod = advanceType.frequencyLimitPeriod || "MONTHLY";
  const maxAllowed = advanceType.maxRequestsPerPeriod || 1;

  const now = new Date();
  let windowStart = new Date();

  if (freqPeriod === "WEEKLY") {
    // Current week: from Monday to Sunday
    const day = now.getDay();
    const diff = now.getDate() - day + (day === 0 ? -6 : 1);
    windowStart = new Date(now.setDate(diff));
    windowStart.setHours(0, 0, 0, 0);
  } else if (freqPeriod === "QUARTERLY") {
    const currentQuarter = Math.floor(now.getMonth() / 3);
    windowStart = new Date(now.getFullYear(), currentQuarter * 3, 1);
  } else if (freqPeriod === "HALF_YEARLY") {
    const half = now.getMonth() < 6 ? 0 : 6;
    windowStart = new Date(now.getFullYear(), half, 1);
  } else if (freqPeriod === "YEARLY") {
    windowStart = new Date(now.getFullYear(), 0, 1);
  } else {
    // MONTHLY default
    windowStart = new Date(now.getFullYear(), now.getMonth(), 1);
  }

  const { gte } = await import("drizzle-orm");
  const existingInPeriod = await db
    .select({ id: employeeAdvanceRequests.id, status: employeeAdvanceRequests.status })
    .from(employeeAdvanceRequests)
    .where(and(
      eq(employeeAdvanceRequests.employeeId, data.employeeId),
      eq(employeeAdvanceRequests.advanceTypeId, data.advanceTypeId),
      gte(employeeAdvanceRequests.createdAt, windowStart),
      or(
        eq(employeeAdvanceRequests.status, "PENDING"),
        eq(employeeAdvanceRequests.status, "APPROVED")
      )
    ));

  if (existingInPeriod.length >= maxAllowed) {
    const periodLabel = freqPeriod.toLowerCase().replace('_', ' ');
    throw new Error(`You have reached the maximum allowed advances (${maxAllowed} request(s)) for this ${periodLabel}.`);
  }

  // 2. Validate Concurrent Advances Rule
  if (!advanceType.allowConcurrentAdvances) {
    const activeAdvances = await db
      .select()
      .from(employeeAdvanceRequests)
      .where(and(
        eq(employeeAdvanceRequests.employeeId, data.employeeId),
        or(
          eq(employeeAdvanceRequests.status, "PENDING"),
          and(
            eq(employeeAdvanceRequests.status, "APPROVED"),
            gt(employeeAdvanceRequests.remainingBalance, "0")
          )
        )
      ));
      
    if (activeAdvances.length > 0) {
      throw new Error("Employee already has an active advance and this advance type does not allow concurrent advances.");
    }
  }

  // 3. Validate PERCENTAGE_OF_EARNED_SALARY (50% of earned so far)
  let maxEligible = Infinity;
  if (advanceType.calculationBasis === 'PERCENTAGE_OF_EARNED_SALARY') {
    // Get employee pay config
    const [config] = await db.select().from(employeeSalaryStructures).where(and(eq(employeeSalaryStructures.employeeId, data.employeeId), eq(employeeSalaryStructures.isActive, true))).limit(1);
    if (!config) throw new Error("No active salary structure found for employee.");

    const components = await db.select().from(employeeSalaryStructureComponents).where(eq(employeeSalaryStructureComponents.structureId, config.id));
    const baseRate = components.reduce((sum, c) => sum + Number(c.amount), 0); // basic proxy for total earning config

    const now = new Date();
    let startOfCycle = new Date(now.getFullYear(), now.getMonth(), 1);

    // Fetch the last disbursed payroll run for this employee
    const { payslips, payrollRuns } = await import("@/db/schema");
    const { gte, lte, desc } = await import("drizzle-orm");
    const startStr = startOfCycle.toISOString().split('T')[0];
    const endStr = now.toISOString().split('T')[0];

    const [lastRun] = await db
      .select({ periodEnd: payrollRuns.periodEnd })
      .from(payslips)
      .innerJoin(payrollRuns, eq(payslips.payrollRunId, payrollRuns.id))
      .where(and(
        eq(payslips.employeeId, data.employeeId),
        gte(payrollRuns.periodStart, startStr),
        lte(payrollRuns.periodStart, endStr),
        eq(payrollRuns.status, 'LOCKED') // Only count actually disbursed/locked payrolls
      ))
      .orderBy(desc(payrollRuns.periodEnd))
      .limit(1);

    if (lastRun && lastRun.periodEnd) {
      // Start the current cycle on the day AFTER the last run ended
      startOfCycle = new Date(lastRun.periodEnd);
      startOfCycle.setDate(startOfCycle.getDate() + 1);
    }

    const attendance = await fetchValidatedAttendance(data.employeeId, config.payBasis as any, startOfCycle, now);
    
    // VALIDATION: minCycleDaysWorked and minimum 10 hours per day
    const minDaysRequired = advanceType.minCycleDaysWorked || 0;
    if (minDaysRequired > 0) {
      if (attendance.totalFullDays < minDaysRequired) {
        throw new Error(`Employee has not completed the minimum qualifying working days in the current unpaid cycle. Required: ${minDaysRequired} days. Found: ${attendance.totalFullDays} days.`);
      }
    }

    // Earned ratio for the unpaid cycle
    let multiplier = 0;
    if (config.payBasis === "HOURLY") {
       multiplier = attendance.totalWorkingHours;
    } else if (config.payBasis === "DAILY") {
       multiplier = attendance.totalFullDays + (0.5 * attendance.totalHalfDays);
    } else if (config.payBasis === "WEEKLY") {
       multiplier = (attendance.totalFullDays + (0.5 * attendance.totalHalfDays)) / 7;
    } else if (config.payBasis === "MONTHLY") {
       const calendarDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
       const payableDays = attendance.totalFullDays + (0.5 * attendance.totalHalfDays);
       multiplier = payableDays / calendarDays;
    }
    
    // The earned salary in the unpaid cycle (no need to subtract disbursed since we only queried the unpaid window)
    const earnedSalary = baseRate * multiplier;
    const percentage = advanceType.maxCapPercentage ? (advanceType.maxCapPercentage / 100) : 0.50;
    maxEligible = earnedSalary * percentage;

    if (data.requestedAmount > maxEligible) {
      throw new Error(`Requested amount exceeds the maximum eligible advance (₹${maxEligible.toFixed(2)}).`);
    }
  }

  // 4. Global Max Ceiling Check
  if (advanceType.maxCeilingAmount && Number(advanceType.maxCeilingAmount) > 0) {
    const ceiling = Number(advanceType.maxCeilingAmount);
    if (data.requestedAmount > ceiling) {
      throw new Error(`Requested amount exceeds the absolute maximum ceiling for this advance type (₹${ceiling.toFixed(2)}).`);
    }
  }

  const [request] = await db.insert(employeeAdvanceRequests).values({
    organizationId: data.organizationId,
    locationId: data.locationId as string,
    employeeId: data.employeeId,
    advanceTypeId: data.advanceTypeId,
    requestedAmount: data.requestedAmount.toString(),
    repaymentMonths: data.repaymentMonths,
    paymentMode: data.paymentMode,
    status: "PENDING",
    repaidAmount: "0",
    remainingBalance: "0",
  }).returning();

  return request;
}

export async function getAdvanceRequests(organizationId: string) {
  const requests = await db
    .select({
      id: employeeAdvanceRequests.id,
      requestedAmount: employeeAdvanceRequests.requestedAmount,
      approvedAmount: employeeAdvanceRequests.approvedAmount,
      repaymentMonths: employeeAdvanceRequests.repaymentMonths,
      status: employeeAdvanceRequests.status,
      disbursedAt: employeeAdvanceRequests.updatedAt,
      paymentMode: employeeAdvanceRequests.paymentMode,
      createdAt: employeeAdvanceRequests.createdAt,
      employeeId: employees.id,
      employeeCode: employees.employeeCode,
      employeeName: people.displayName,
      advanceTypeName: advanceTypeDefinitions.name,
    })
    .from(employeeAdvanceRequests)
    .innerJoin(employees, eq(employeeAdvanceRequests.employeeId, employees.id))
    .innerJoin(people, eq(employees.personId, people.id))
    .innerJoin(advanceTypeDefinitions, eq(employeeAdvanceRequests.advanceTypeId, advanceTypeDefinitions.id))
    .where(eq(employeeAdvanceRequests.organizationId, organizationId))
    .orderBy(desc(employeeAdvanceRequests.createdAt));
    
  const { advanceRepaymentSchedules } = await import("@/db/schema");
  const { inArray, asc } = await import("drizzle-orm");

  const requestIds = requests.map((r) => r.id);
  const allSchedules = requestIds.length > 0
    ? await db
        .select({
          id: advanceRepaymentSchedules.id,
          advanceRequestId: advanceRepaymentSchedules.advanceRequestId,
          installmentNumber: advanceRepaymentSchedules.installmentNumber,
          cycleEndDate: advanceRepaymentSchedules.cycleEndDate,
          deductionAmount: advanceRepaymentSchedules.deductionAmount,
          status: advanceRepaymentSchedules.status,
        })
        .from(advanceRepaymentSchedules)
        .where(inArray(advanceRepaymentSchedules.advanceRequestId, requestIds))
        .orderBy(asc(advanceRepaymentSchedules.installmentNumber))
    : [];

  const schedulesByReq = new Map<string, typeof allSchedules>();
  for (const s of allSchedules) {
    const list = schedulesByReq.get(s.advanceRequestId) || [];
    list.push(s);
    schedulesByReq.set(s.advanceRequestId, list);
  }

  return requests.map((r) => {
    const schedule = schedulesByReq.get(r.id) || [];
    const totalCount = schedule.length;
    const paidCount = schedule.filter((s) => s.status !== "PENDING").length;
    const pendingCount = totalCount - paidCount;
    const paidAmount = schedule
      .filter((s) => s.status !== "PENDING")
      .reduce((sum, s) => sum + Number(s.deductionAmount || 0), 0);
    const remainingAmount = schedule
      .filter((s) => s.status === "PENDING")
      .reduce((sum, s) => sum + Number(s.deductionAmount || 0), 0);

    return {
      ...r,
      installments: {
        totalCount,
        paidCount,
        pendingCount,
        paidAmount,
        remainingAmount,
        schedule: schedule.map((s) => ({
          id: s.id,
          installmentNumber: s.installmentNumber,
          cycleEndDate: s.cycleEndDate,
          deductionAmount: Number(s.deductionAmount || 0),
          status: s.status,
        })),
      },
    };
  });
}

export async function getEmployeeOngoingInstallments(employeeId: string) {
  const { advanceRepaymentSchedules } = await import("@/db/schema");
  const { inArray, asc } = await import("drizzle-orm");

  const disbursed = await db
    .select({
      id: employeeAdvanceRequests.id,
      approvedAmount: employeeAdvanceRequests.approvedAmount,
      requestedAmount: employeeAdvanceRequests.requestedAmount,
      repaymentMonths: employeeAdvanceRequests.repaymentMonths,
      advanceTypeName: advanceTypeDefinitions.name,
    })
    .from(employeeAdvanceRequests)
    .innerJoin(advanceTypeDefinitions, eq(employeeAdvanceRequests.advanceTypeId, advanceTypeDefinitions.id))
    .where(
      and(
        eq(employeeAdvanceRequests.employeeId, employeeId),
        eq(employeeAdvanceRequests.status, "DISBURSED")
      )
    );

  if (disbursed.length === 0) return [];

  const ids = disbursed.map((d) => d.id);
  const schedules = await db
    .select({
      advanceRequestId: advanceRepaymentSchedules.advanceRequestId,
      installmentNumber: advanceRepaymentSchedules.installmentNumber,
      cycleEndDate: advanceRepaymentSchedules.cycleEndDate,
      deductionAmount: advanceRepaymentSchedules.deductionAmount,
      status: advanceRepaymentSchedules.status,
    })
    .from(advanceRepaymentSchedules)
    .where(inArray(advanceRepaymentSchedules.advanceRequestId, ids))
    .orderBy(asc(advanceRepaymentSchedules.installmentNumber));

  const byId = new Map<string, typeof schedules>();
  for (const s of schedules) {
    const list = byId.get(s.advanceRequestId) || [];
    list.push(s);
    byId.set(s.advanceRequestId, list);
  }

  return disbursed
    .map((d) => {
      const sched = byId.get(d.id) || [];
      const totalCount = sched.length;
      const paidCount = sched.filter((s) => s.status !== "PENDING").length;
      const pendingCount = totalCount - paidCount;
      const nextPending = sched.find((s) => s.status === "PENDING");
      const remainingAmount = sched
        .filter((s) => s.status === "PENDING")
        .reduce((sum, s) => sum + Number(s.deductionAmount || 0), 0);

      return {
        id: d.id,
        advanceTypeName: d.advanceTypeName,
        totalAmount: Number(d.approvedAmount ?? d.requestedAmount ?? 0),
        totalCount,
        paidCount,
        pendingCount,
        remainingAmount,
        nextDeductionAmount: nextPending ? Number(nextPending.deductionAmount || 0) : 0,
        nextDueDate: nextPending?.cycleEndDate ? String(nextPending.cycleEndDate) : null,
      };
    })
    .filter((item) => item.pendingCount > 0);
}

export async function processAdvanceRequest(
  requestId: string,
  status: "APPROVED" | "REJECTED",
  approvedAmount?: number,
  repaymentMonths?: number
) {
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(employeeAdvanceRequests)
      .where(eq(employeeAdvanceRequests.id, requestId))
      .limit(1);

    if (!existing) throw new Error("Request not found.");
    if (existing.status !== "PENDING") throw new Error("Only PENDING requests can be processed.");

    const payload: any = {
      status,
      updatedAt: new Date(),
    };

    if (status === "APPROVED") {
      if (!approvedAmount || !repaymentMonths) {
        throw new Error("Approved amount and repayment months are required for approval.");
      }
      payload.approvedAmount = approvedAmount.toString();
      payload.remainingBalance = approvedAmount.toString();
      payload.repaymentMonths = repaymentMonths;
    }

    const [updated] = await tx
      .update(employeeAdvanceRequests)
      .set(payload)
      .where(eq(employeeAdvanceRequests.id, requestId))
      .returning();

    // PHASE 4: Auto-Amortization Schedule Generation
    if (status === "APPROVED" && approvedAmount && repaymentMonths) {
      // Determine if this is a weekly or monthly deduction
      const [advType] = await tx
        .select()
        .from(advanceTypeDefinitions)
        .where(eq(advanceTypeDefinitions.id, existing.advanceTypeId))
        .limit(1);

      const [salStructure] = await tx
        .select({ payBasis: employeeSalaryStructures.payBasis })
        .from(employeeSalaryStructures)
        .where(and(
          eq(employeeSalaryStructures.employeeId, existing.employeeId),
          eq(employeeSalaryStructures.isActive, true)
        ))
        .limit(1);

      const isWeekly = advType?.repaymentUnit === "WEEKS" || 
        (advType?.repaymentUnit === "PAY_CYCLES" && salStructure?.payBasis === "WEEKLY");

      const baseInstallment = Math.floor(approvedAmount / repaymentMonths);
      const remainder = approvedAmount - (baseInstallment * repaymentMonths);

      const schedules = [];
      const now = new Date();

      if (isWeekly) {
        // Weekly schedule: Next N weeks
        for (let i = 1; i <= repaymentMonths; i++) {
          const amt = i === 1 ? baseInstallment + remainder : baseInstallment;
          const cycleStart = new Date(now);
          cycleStart.setDate(cycleStart.getDate() + ((i - 1) * 7) + 1);
          const cycleEnd = new Date(cycleStart);
          cycleEnd.setDate(cycleEnd.getDate() + 6);

          schedules.push({
            advanceRequestId: updated.id,
            installmentNumber: i,
            cycleStartDate: cycleStart.toISOString().split('T')[0],
            cycleEndDate: cycleEnd.toISOString().split('T')[0],
            deductionAmount: amt.toString(),
            status: "PENDING",
          });
        }
      } else {
        // Monthly schedule
        let currentMonth = now.getMonth() + 1; // 1-12
        let currentYear = now.getFullYear();

        for (let i = 1; i <= repaymentMonths; i++) {
          const amt = i === 1 ? baseInstallment + remainder : baseInstallment;

          // Advance to next month (deduction starts next cycle)
          currentMonth += 1;
          if (currentMonth > 12) {
            currentMonth = 1;
            currentYear += 1;
          }

          const startDate = new Date(currentYear, currentMonth - 1, 1).toISOString().split('T')[0];
          const endDate = new Date(currentYear, currentMonth, 0).toISOString().split('T')[0];

          schedules.push({
            advanceRequestId: updated.id,
            installmentNumber: i,
            cycleStartDate: startDate,
            cycleEndDate: endDate,
            deductionAmount: amt.toString(),
            status: "PENDING",
          });
        }
      }

      const { advanceRepaymentSchedules } = await import("@/db/schema");
      await tx.insert(advanceRepaymentSchedules).values(schedules);
    }

    return updated;
  });
}

export interface DisburseAdvancePayload {
  requestId: string;
  organizationId: string;
  userId: string;
  paymentMode: "CASH" | "GPAY" | "NEFT" | "BANK_TRANSFER" | "UPI";
  paymentAccountId?: string;
  referenceNumber?: string;
  disbursementDate?: string;
}

/**
 * Disburses an APPROVED employee advance request:
 * - Posts a double-entry journal:
 *     Debit: Employee Advances (Current Asset)
 *     Credit: Cash / Bank Account (selected payment source)
 * - Updates the request status from APPROVED -> DISBURSED.
 */
export async function disburseAdvanceRequest(data: DisburseAdvancePayload) {
  const { accounts, accountGroups, accountTypes, journalEntries, journalLineItems } = await import("@/db/schema");
  const { ilike, inArray, isNull, ne, or } = await import("drizzle-orm");

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(employeeAdvanceRequests)
      .where(
        and(
          eq(employeeAdvanceRequests.id, data.requestId),
          eq(employeeAdvanceRequests.organizationId, data.organizationId)
        )
      )
      .limit(1);

    if (!existing) {
      throw new Error("Advance request not found.");
    }
    if (existing.status !== "APPROVED") {
      throw new Error(`Only APPROVED advances can be disbursed. Current status: ${existing.status}`);
    }

    const amount = Number(existing.approvedAmount || existing.requestedAmount || 0);
    if (amount <= 0) {
      throw new Error("Approved amount must be greater than zero.");
    }

    // 1. Resolve Employee Advances (Asset) account
    let [advanceAssetAccount] = await tx
      .select({ id: accounts.id, name: accounts.name })
      .from(accounts)
      .where(
        and(
          eq(accounts.organizationId, data.organizationId),
          eq(accounts.controlAccountType, "EMPLOYEE_ADVANCE")
        )
      )
      .limit(1);

    if (!advanceAssetAccount) {
      [advanceAssetAccount] = await tx
        .select({ id: accounts.id, name: accounts.name })
        .from(accounts)
        .innerJoin(accountGroups, eq(accounts.accountGroupId, accountGroups.id))
        .where(
          and(
            eq(accounts.organizationId, data.organizationId),
            ilike(accounts.name, "%Advance%")
          )
        )
        .limit(1);
    }

    if (!advanceAssetAccount) {
      let [assetGroup] = await tx
        .select({ id: accountGroups.id })
        .from(accountGroups)
        .innerJoin(accountTypes, eq(accountGroups.accountTypeId, accountTypes.id))
        .where(
          and(
            eq(accountGroups.organizationId, data.organizationId),
            eq(accountTypes.category, "ASSET")
          )
        )
        .limit(1);

      if (!assetGroup) {
        [assetGroup] = await tx
          .select({ id: accountGroups.id })
          .from(accountGroups)
          .where(eq(accountGroups.organizationId, data.organizationId))
          .limit(1);
      }

      if (!assetGroup) {
        throw new Error("No Account Group found for this organization. Please configure Chart of Accounts.");
      }

      const [createdAcc] = await tx
        .insert(accounts)
        .values({
          organizationId: data.organizationId,
          accountGroupId: assetGroup.id,
          code: `1250-${Date.now().toString().slice(-4)}`,
          name: "Employee Advances",
          controlAccountType: "EMPLOYEE_ADVANCE",
          isSystemAccount: true,
        })
        .returning();
      advanceAssetAccount = { id: createdAcc.id, name: createdAcc.name };
    }

    // 2. Resolve Payment Source Account (Petty Cash / Bank)
    let paymentAccount: { id: string; name: string } | null = null;
    if (data.paymentAccountId) {
      const [found] = await tx
        .select({ id: accounts.id, name: accounts.name })
        .from(accounts)
        .where(
          and(
            eq(accounts.id, data.paymentAccountId),
            eq(accounts.organizationId, data.organizationId)
          )
        )
        .limit(1);
      paymentAccount = found || null;
    }

    if (!paymentAccount) {
      const bankCashAccounts = (
        await tx
          .select({ id: accounts.id, name: accounts.name })
          .from(accounts)
          .innerJoin(accountGroups, eq(accounts.accountGroupId, accountGroups.id))
          .where(
            and(
              eq(accounts.organizationId, data.organizationId),
              eq(accounts.isActive, true),
              or(
                eq(accountGroups.systemCategory, "BANK_CASH"),
                inArray(accountGroups.code, ["1100", "BANK_CASH"]),
                ilike(accountGroups.name, "%Cash%"),
                ilike(accountGroups.name, "%Bank%")
              ),
              or(isNull(accounts.controlAccountType), ne(accounts.controlAccountType, "EMPLOYEE_ADVANCE"))
            )
          )
      ).filter((a) => !/advance/i.test(a.name));

      if (data.paymentMode === "CASH") {
        paymentAccount =
          bankCashAccounts.find((a) => /cash|petty/i.test(a.name)) || bankCashAccounts[0] || null;
      } else {
        paymentAccount =
          bankCashAccounts.find((a) => !/petty/i.test(a.name)) || bankCashAccounts[0] || null;
      }
    }

    if (!paymentAccount) {
      throw new Error("No Cash/Bank account found in Chart of Accounts. Please configure a BANK_CASH account.");
    }

    // 3. Post Double-Entry Journal: Dr Employee Advances (Asset), Cr Cash/Bank
    const entryDateStr = data.disbursementDate || new Date().toISOString().split("T")[0];
    const refSuffix = data.referenceNumber ? ` (Ref: ${data.referenceNumber})` : "";
    const narration = `Employee Advance Disbursement via ${data.paymentMode}${refSuffix}`;
    const entryNumber = `ADV-${Date.now().toString().slice(-8)}`;

    const [je] = await tx
      .insert(journalEntries)
      .values({
        organizationId: data.organizationId,
        entryNumber,
        entryDate: entryDateStr,
        sourceModule: "PAYROLL",
        sourceReferenceId: existing.id,
        narration,
        totalAmount: amount.toFixed(2),
        status: "POSTED",
        createdById: data.userId,
      })
      .returning();

    await tx.insert(journalLineItems).values([
      {
        journalEntryId: je.id,
        accountId: advanceAssetAccount.id,
        locationId: existing.locationId,
        partyId: existing.employeeId,
        partyType: "EMPLOYEE",
        debit: amount.toFixed(2),
        credit: "0.00",
        narration: `Advance Asset - ${data.paymentMode}${refSuffix}`,
      },
      {
        journalEntryId: je.id,
        accountId: paymentAccount.id,
        locationId: existing.locationId,
        debit: "0.00",
        credit: amount.toFixed(2),
        narration: `Paid from ${paymentAccount.name} (${data.paymentMode})${refSuffix}`,
      },
    ]);

    // 4. Mark Advance Request as DISBURSED
    const [updated] = await tx
      .update(employeeAdvanceRequests)
      .set({
        status: "DISBURSED",
        paymentMode: data.paymentMode,
        updatedAt: new Date(),
      })
      .where(eq(employeeAdvanceRequests.id, existing.id))
      .returning();

    return { updated, journalEntryId: je.id };
  });
}
