"use server";

import { db } from "@/db";
import { employeeSalaryStructures, employees, people, payrollRuns, payslips, payslipComponents, salaryComponents } from "@/db/schema";
import { getChartOfAccounts } from "@/domains/accounts/service";
import { eq, and, desc, inArray, lt } from "drizzle-orm";
import { calculateEmployeePayroll, DraftPayslip } from "@/domains/payroll/calculator";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { getSessionContext } from "@/domains/session/service";
import { processAccountingEvent } from "@/domains/finance/event-engine";

export async function generateDraftPayroll(organizationId: string, locationId: string, frequency: string, startDate: string, endDate: string) {
  try {
    const configs = await db
      .select({
        employeeId: employeeSalaryStructures.employeeId,
        employeeCode: employees.employeeCode,
        employeeName: people.displayName
      })
      .from(employeeSalaryStructures)
      .innerJoin(employees, eq(employeeSalaryStructures.employeeId, employees.id))
      .innerJoin(people, eq(employees.personId, people.id))
      .where(and(
        eq(employees.organizationId, organizationId),
        eq(employees.locationId, locationId),
        eq(employeeSalaryStructures.payBasis, frequency),
        eq(employeeSalaryStructures.isActive, true),
        inArray(employees.status, ["ACTIVE"])
      ));

    // Fetch previous run's net pay per employee for cycle-over-cycle variance
    const prevRun = await db
      .select({ id: payrollRuns.id })
      .from(payrollRuns)
      .where(and(
        eq(payrollRuns.organizationId, organizationId),
        eq(payrollRuns.locationId, locationId),
        lt(payrollRuns.periodEnd, startDate)
      ))
      .orderBy(desc(payrollRuns.periodEnd))
      .limit(1);

    const prevNetMap = new Map<string, number>();
    if (prevRun[0]) {
      const prevSlips = await db
        .select({ employeeId: payslips.employeeId, netAmount: payslips.netAmount })
        .from(payslips)
        .where(eq(payslips.payrollRunId, prevRun[0].id));
      prevSlips.forEach((s) => prevNetMap.set(s.employeeId, Number(s.netAmount)));
    }

    // Find employees who already have a payslip for this exact period
    const existingSlips = await db
      .select({ employeeId: payslips.employeeId })
      .from(payslips)
      .innerJoin(payrollRuns, eq(payslips.payrollRunId, payrollRuns.id))
      .where(and(
        eq(payrollRuns.organizationId, organizationId),
        eq(payrollRuns.locationId, locationId),
        eq(payrollRuns.periodStart, startDate),
        eq(payrollRuns.periodEnd, endDate)
      ));
    const processedSet = new Set(existingSlips.map((s) => s.employeeId));

    const results: DraftPayslip[] = [];
    const errors: string[] = [];

    for (const c of configs) {
      if (processedSet.has(c.employeeId)) continue;
      try {
        const slip = await calculateEmployeePayroll(c.employeeId, startDate, endDate);
        if (prevNetMap.has(c.employeeId)) {
          slip.previousNetPay = prevNetMap.get(c.employeeId);
        }
        results.push(slip);
      } catch (e: any) {
        errors.push(`Employee ${c.employeeCode} (${c.employeeName}): ${e.message}`);
      }
    }

    return { success: true, data: results, errors };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

export async function savePayrollRun(organizationId: string, locationId: string, frequency: string, startDate: string, endDate: string, data: DraftPayslip[]) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) throw new Error("Unauthorized");
    
    const employeeIds = data.map((d) => d.employeeId);
    if (employeeIds.length > 0) {
      const duplicateSlips = await db
        .select({ employeeId: payslips.employeeId })
        .from(payslips)
        .innerJoin(payrollRuns, eq(payslips.payrollRunId, payrollRuns.id))
        .where(and(
          eq(payrollRuns.organizationId, organizationId),
          eq(payrollRuns.locationId, locationId),
          eq(payrollRuns.periodStart, startDate),
          eq(payrollRuns.periodEnd, endDate),
          inArray(payslips.employeeId, employeeIds)
        ));

      if (duplicateSlips.length > 0) {
        const dupIds = new Set(duplicateSlips.map((s) => s.employeeId));
        const dupNames = data.filter((d) => dupIds.has(d.employeeId)).map((d) => `${d.employeeName} (${d.employeeCode})`);
        throw new Error(`Payroll already exists in this period for: ${dupNames.join(", ")}`);
      }
    }

    let totalGrossAmount = 0;
    let totalDeductions = 0;
    let totalNetAmount = 0;
    
    data.forEach(d => {
      totalGrossAmount += d.grossPay;
      const tDeductions = d.statutoryDeductions.epf + d.statutoryDeductions.esi + d.statutoryDeductions.pt + d.otherDeductions + d.loansAndAdvances;
      totalDeductions += tDeductions;
      totalNetAmount += d.netPay;
    });

    return await db.transaction(async (tx) => {
      const run = await tx.insert(payrollRuns).values({
        organizationId,
        locationId,
        periodStart: startDate,
        periodEnd: endDate,
        status: "DRAFT",
        totalGrossAmount: totalGrossAmount.toString(),
        totalDeductions: totalDeductions.toString(),
        totalNetAmount: totalNetAmount.toString(),
        processedByUserId: session.user.id,
      }).returning();
      
      const runId = run[0].id;
      
      if (data.length > 0) {
        const slips = await tx.insert(payslips).values(data.map(d => {
          const tDeductions = d.statutoryDeductions.epf + d.statutoryDeductions.esi + d.statutoryDeductions.pt + d.otherDeductions + d.loansAndAdvances;
          return {
            payrollRunId: runId,
            employeeId: d.employeeId,
            grossAmount: d.grossPay.toString(),
            deductionsAmount: tDeductions.toString(),
            netAmount: d.netPay.toString(),
            totalPresentDays: String(d.totalPresentDays ?? 0),
            totalAbsentDays: String(d.totalAbsentDays ?? 0)
          };
        })).returning();
        
        const componentInserts: any[] = [];
        slips.forEach((slip, index) => {
          const draft = data[index];
          if (draft.components && draft.components.length > 0) {
            draft.components.forEach(c => {
              componentInserts.push({
                payslipId: slip.id,
                componentId: c.componentId,
                componentName: c.componentName,
                type: c.type,
                amount: c.amount.toString(),
              });
            });
          }
        });
        
        if (componentInserts.length > 0) {
          await tx.insert(payslipComponents).values(componentInserts);
        }
      }
      
      return { success: true, runId };
    });
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

export async function getPayrollHistory(organizationId: string, locationId: string) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) throw new Error("Unauthorized");
    
    const runs = await db.select().from(payrollRuns).where(
      and(
        eq(payrollRuns.organizationId, organizationId),
        eq(payrollRuns.locationId, locationId)
      )
    ).orderBy(desc(payrollRuns.createdAt));

    return { success: true, data: runs };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

export async function getPayrollPaymentAccounts(organizationId: string) {
  try {
    const coa = await getChartOfAccounts(organizationId);
    const assetTypeIds = new Set(
      (coa.types || []).filter((t: any) => t.category === "ASSET").map((t: any) => t.id)
    );
    const assetGroupIds = new Set(
      (coa.groups || []).filter((g: any) => assetTypeIds.has(g.accountTypeId)).map((g: any) => g.id)
    );
    const accounts = (coa.accounts || [])
      .filter((a: any) => a.isActive !== false && (assetGroupIds.size === 0 || assetGroupIds.has(a.accountGroupId)))
      .map((a: any) => ({
        id: a.id,
        name: a.name,
        code: a.code,
        type: "ASSET",
      }));
    return { success: true, data: accounts };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

export async function disbursePayrollRun(runId: string, paymentRows: any[]) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) throw new Error("Unauthorized");

    const [run] = await db.select().from(payrollRuns).where(eq(payrollRuns.id, runId));
    if (!run) throw new Error("Payroll run not found");

    const totalNet = Number(run.totalNetAmount);
    const validRows = (paymentRows || []).filter((r) => Number(r.amount) > 0);
    if (validRows.length === 0) {
      throw new Error("Please enter at least one payment row with an amount greater than 0");
    }

    const totalPaid = validRows.reduce((sum, r) => sum + Number(r.amount), 0);
    if (Math.abs(totalPaid - totalNet) > 0.01) {
      throw new Error(`Payment total (${totalPaid.toFixed(2)}) must equal Net Payroll (${totalNet.toFixed(2)})`);
    }

    const uniqueModes = Array.from(new Set(validRows.map((r) => r.mode)));
    const paymentMode = uniqueModes.length === 1 ? uniqueModes[0] : "MULTIPLE";

    await db.update(payrollRuns)
      .set({
        status: "DISBURSED",
        paymentMode,
        paymentReference: validRows.map((r) => r.reference).filter(Boolean).join(", ") || "SEE_ATTACHMENTS",
        paymentAttachments: validRows
      })
      .where(eq(payrollRuns.id, runId));

    const creditLines = validRows.map((row) => ({
      mappingType: "SYSTEM_DEFAULT" as const,
      sourceReferenceId: row.accountId || "BANK_CASH",
      accountId: row.accountId || undefined,
      amount: Number(row.amount),
      isDebit: false,
      narration: `${row.mode} payout${row.reference ? ` (Ref: ${row.reference})` : ""}`,
    }));

    await processAccountingEvent({
      organizationId: run.organizationId,
      locationId: run.locationId,
      triggeredByUserId: session.user.id,
      sourceModule: "PAYROLL",
      sourceReferenceId: runId,
      entryDate: new Date(),
      narration: `Payroll Disbursement for ${run.periodStart} to ${run.periodEnd}`,
      lines: [
        {
          mappingType: "SYSTEM_DEFAULT",
          sourceReferenceId: "SALARY_PAYABLE",
          amount: totalNet,
          isDebit: true,
          narration: "Salary payout clearance"
        },
        ...creditLines
      ]
    });

    return { success: true };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

export async function getPayrollRunDetails(runId: string) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) throw new Error("Unauthorized");
    
    const run = await db.select().from(payrollRuns).where(eq(payrollRuns.id, runId)).limit(1);
    if (!run[0]) throw new Error("Payroll run not found");
    
    const slips = await db.select({
      id: payslips.id,
      grossAmount: payslips.grossAmount,
      deductionsAmount: payslips.deductionsAmount,
      netAmount: payslips.netAmount,
      totalPresentDays: payslips.totalPresentDays,
      totalAbsentDays: payslips.totalAbsentDays,
      employeeId: payslips.employeeId,
      employeeCode: employees.employeeCode,
      employeeName: people.displayName,
    })
    .from(payslips)
    .innerJoin(employees, eq(payslips.employeeId, employees.id))
    .innerJoin(people, eq(employees.personId, people.id))
    .where(eq(payslips.payrollRunId, runId));

    const slipIds = slips.map(s => s.id);

    // Let's actually do a cleaner join for components
    const components = await db.select({
      payslipId: payslipComponents.payslipId,
      componentName: payslipComponents.componentName,
      type: payslipComponents.type,
      amount: payslipComponents.amount
    })
    .from(payslipComponents)
    .innerJoin(payslips, eq(payslipComponents.payslipId, payslips.id))
    .where(eq(payslips.payrollRunId, runId));

    const slipsWithComponents = slips.map(s => {
      return {
        ...s,
        components: components.filter(c => c.payslipId === s.id)
      };
    });

    return { success: true, data: { run: run[0], slips: slipsWithComponents } };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

export async function deletePayrollRun(runId: string) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) throw new Error("Unauthorized");
    
    // Only allow deletion if not disbursed
    const runResult = await db.select().from(payrollRuns).where(eq(payrollRuns.id, runId)).limit(1);
    const run = runResult[0];
    
    if (!run) throw new Error("Payroll run not found.");
    if (run.status === "DISBURSED") throw new Error("Cannot delete a payroll run that has already been disbursed.");
    
    // Note: payslips and payslipComponents will be deleted automatically due to foreign key ON DELETE CASCADE
    await db.delete(payrollRuns).where(eq(payrollRuns.id, runId));
    
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

export async function recalculateDraftPayrollRun(runId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const [run] = await db.select().from(payrollRuns).where(eq(payrollRuns.id, runId)).limit(1);
    if (!run) return { success: false, error: "Payroll run not found" };
    if (run.status !== "DRAFT") return { success: false, error: "Only DRAFT runs can be recalculated" };

    const existingSlips = await db
      .select({ employeeId: payslips.employeeId })
      .from(payslips)
      .where(eq(payslips.payrollRunId, runId));

    const recalculated: DraftPayslip[] = [];
    for (const s of existingSlips) {
      const slip = await calculateEmployeePayroll(s.employeeId, run.periodStart, run.periodEnd);
      recalculated.push(slip);
    }

    let totalGrossAmount = 0;
    let totalDeductions = 0;
    let totalNetAmount = 0;
    recalculated.forEach((d) => {
      totalGrossAmount += d.grossPay;
      totalDeductions += d.statutoryDeductions.epf + d.statutoryDeductions.esi + d.statutoryDeductions.pt + d.otherDeductions + d.loansAndAdvances;
      totalNetAmount += d.netPay;
    });

    await db.transaction(async (tx) => {
      await tx.delete(payslips).where(eq(payslips.payrollRunId, runId));
      if (recalculated.length > 0) {
        const insertedSlips = await tx.insert(payslips).values(recalculated.map((d) => {
          const tDed = d.statutoryDeductions.epf + d.statutoryDeductions.esi + d.statutoryDeductions.pt + d.otherDeductions + d.loansAndAdvances;
          return {
            payrollRunId: runId,
            employeeId: d.employeeId,
            grossAmount: d.grossPay.toString(),
            deductionsAmount: tDed.toString(),
            netAmount: d.netPay.toString(),
            totalPresentDays: String(d.totalPresentDays ?? 0),
            totalAbsentDays: String(d.totalAbsentDays ?? 0),
          };
        })).returning();

        const componentInserts: any[] = [];
        insertedSlips.forEach((slip, idx) => {
          recalculated[idx].components.forEach((c) => {
            componentInserts.push({
              payslipId: slip.id,
              componentId: c.componentId,
              componentName: c.componentName,
              type: c.type,
              amount: c.amount.toString(),
            });
          });
        });
        if (componentInserts.length > 0) {
          await tx.insert(payslipComponents).values(componentInserts);
        }
      }
      await tx.update(payrollRuns).set({
        totalGrossAmount: totalGrossAmount.toString(),
        totalDeductions: totalDeductions.toString(),
        totalNetAmount: totalNetAmount.toString(),
      }).where(eq(payrollRuns.id, runId));
    });

    return { success: true };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

export async function approvePayrollRun(runId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session || !session.user) return { success: false, error: "Unauthorized" };

    return await db.transaction(async (tx) => {
      // 1. Fetch the run
      const [run] = await tx.select().from(payrollRuns).where(eq(payrollRuns.id, runId)).limit(1);
      if (!run) return { success: false, error: "Run not found" };
      if (run.status !== "DRAFT") return { success: false, error: "Run is not in DRAFT state" };
      if (run.processedByUserId && run.processedByUserId === session.user.id) {
        return { success: false, error: "Maker-Checker violation: The user who created the draft cannot approve it." };
      }

      // 2. Fetch all payslip components
      const components = await tx
        .select({
          amount: payslipComponents.amount,
          type: payslipComponents.type,
          ledgerAccountMapping: salaryComponents.ledgerAccountMapping
        })
        .from(payslipComponents)
        .innerJoin(payslips, eq(payslipComponents.payslipId, payslips.id))
        .innerJoin(salaryComponents, eq(payslipComponents.componentId, salaryComponents.id))
        .where(eq(payslips.payrollRunId, runId));

      // 3. Aggregate for Journal Entry
      const accountingLines: any[] = [];
      
      const aggregated = components.reduce((acc: any, comp) => {
        const mapping = comp.ledgerAccountMapping || (comp.type === "EARNING" ? "SALARY_EXPENSE" : "SALARY_PAYABLE");
        const key = `${mapping}_${comp.type}`;
        if (!acc[key]) acc[key] = { mapping, amount: 0, type: comp.type };
        acc[key].amount += parseFloat(comp.amount);
        return acc;
      }, {});

      let totalGross = 0;
      let totalDeds = 0;

      for (const key in aggregated) {
        const val = aggregated[key];
        if (val.type === "EARNING") {
          totalGross += val.amount;
          accountingLines.push({
            mappingType: "SYSTEM_DEFAULT",
            sourceReferenceId: val.mapping,
            amount: val.amount,
            isDebit: true,
            narration: "Payroll Expense"
          });
        } else {
          totalDeds += val.amount;
          accountingLines.push({
            mappingType: "SYSTEM_DEFAULT",
            sourceReferenceId: val.mapping,
            amount: val.amount,
            isDebit: false,
            narration: "Payroll Deduction Liability"
          });
        }
      }

      const netPay = totalGross - totalDeds;
      if (netPay > 0) {
        accountingLines.push({
          mappingType: "SYSTEM_DEFAULT",
          sourceReferenceId: "SALARY_PAYABLE",
          amount: netPay,
          isDebit: false,
          narration: "Net Salary Payable"
        });
      }

      // 4. Update status
      await tx.update(payrollRuns).set({ status: "APPROVED", processedByUserId: session.user.id }).where(eq(payrollRuns.id, runId));

      // 4b. Auto-settle pending advance repayment schedules for employees in this run
      const runSlips = await tx
        .select({ employeeId: payslips.employeeId })
        .from(payslips)
        .where(eq(payslips.payrollRunId, runId));
      const runEmployeeIds = runSlips.map((s) => s.employeeId);
      if (runEmployeeIds.length > 0 && run.periodEnd) {
        const { advanceRepaymentSchedules, employeeAdvanceRequests } = await import("@/db/schema");
        const { sql } = await import("drizzle-orm");
        const end = new Date(run.periodEnd);
        const disbursedAdvances = await tx
          .select({ id: employeeAdvanceRequests.id })
          .from(employeeAdvanceRequests)
          .where(and(
            inArray(employeeAdvanceRequests.employeeId, runEmployeeIds),
            eq(employeeAdvanceRequests.status, "DISBURSED")
          ));
        const advanceIds = disbursedAdvances.map((a) => a.id);
        if (advanceIds.length > 0) {
          await tx
            .update(advanceRepaymentSchedules)
            .set({ status: "DEDUCTED", updatedAt: new Date() })
            .where(and(
              inArray(advanceRepaymentSchedules.advanceRequestId, advanceIds),
              eq(advanceRepaymentSchedules.status, "PENDING"),
              sql`EXTRACT(MONTH FROM ${advanceRepaymentSchedules.cycleEndDate}) = ${end.getMonth() + 1}`,
              sql`EXTRACT(YEAR FROM ${advanceRepaymentSchedules.cycleEndDate}) = ${end.getFullYear()}`
            ));
        }
      }

      // 5. Fire double-entry accounting event
      await processAccountingEvent({
        organizationId: run.organizationId,
        locationId: run.locationId,
        triggeredByUserId: session.user.id,
        sourceModule: "PAYROLL",
        sourceReferenceId: run.id,
        entryDate: new Date(),
        narration: `Payroll Run Approved for ${run.periodStart} to ${run.periodEnd}`,
        lines: accountingLines
      });

      return { success: true };
    });
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

export async function generateFnFPayroll(
  employeeId: string, 
  startDate: string, 
  endDate: string, 
  organizationId: string, 
  locationId: string,
  adHocEarnings: number = 0,
  adHocDeductions: number = 0
) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.id) throw new Error("Unauthorized");

    // 0. Check if a payroll run for this employee and period already exists
    const existingRun = await db.select({ id: payslips.id })
      .from(payslips)
      .innerJoin(payrollRuns, eq(payslips.payrollRunId, payrollRuns.id))
      .where(and(
        eq(payslips.employeeId, employeeId),
        eq(payrollRuns.periodStart, startDate),
        eq(payrollRuns.periodEnd, endDate)
      ))
      .limit(1);

    if (existingRun.length > 0) {
      return { success: false, error: "A payroll run for this employee and period already exists." };
    }

    // 1. Calculate payroll for this employee specifically
    const slip = await calculateEmployeePayroll(employeeId, startDate, endDate);
    
    // Apply ad-hoc F&F adjustments
    const finalGrossPay = slip.grossPay + adHocEarnings;
    const standardDeductions = slip.statutoryDeductions.epf + slip.statutoryDeductions.esi + slip.statutoryDeductions.pt + slip.otherDeductions + slip.loansAndAdvances;
    const finalDeductionsAmount = standardDeductions + adHocDeductions;
    const finalNetPay = finalGrossPay - finalDeductionsAmount;

    if (adHocEarnings > 0) {
      slip.components.push({
        componentName: "F&F Additional Earnings (Encashment, Bonus)",
        type: "EARNING",
        amount: adHocEarnings
      });
    }

    if (adHocDeductions > 0) {
      slip.components.push({
        componentName: "F&F Recoveries (Asset Damage, Notice Period)",
        type: "DEDUCTION",
        amount: adHocDeductions
      });
    }

    // 2. Save it as a distinct payroll run just for them
    // We treat it as an ad-hoc run
    const [run] = await db.insert(payrollRuns).values({
      organizationId,
      locationId,
      periodStart: startDate,
      periodEnd: endDate,
      status: "PENDING_DISBURSEMENT",
      totalGrossAmount: finalGrossPay.toString(),
      totalDeductions: finalDeductionsAmount.toString(),
      totalNetAmount: finalNetPay.toString(),
      processedByUserId: session.user.id,
    }).returning();

    const [dbSlip] = await db.insert(payslips).values({
      payrollRunId: run.id,
      employeeId: employeeId,
      totalPresentDays: String(slip.totalPresentDays ?? 0),
      totalAbsentDays: String(slip.totalAbsentDays ?? 0),
      grossAmount: finalGrossPay.toString(),
      deductionsAmount: finalDeductionsAmount.toString(),
      netAmount: finalNetPay.toString(),
      status: "DRAFT",
    }).returning();

    for (const comp of slip.components) {
      await db.insert(payslipComponents).values({
        payslipId: dbSlip.id,
        componentId: comp.componentId || null,
        componentName: comp.componentName,
        type: comp.type,
        amount: comp.amount.toString(),
      });
    }

    return { success: true, runId: run.id };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}
