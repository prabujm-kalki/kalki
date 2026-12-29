import cron from "node-cron";
import { runLeaveAccruals } from "../domains/attendance/accrualEngine";
import { generateDailyStockTasks } from "../domains/purchasing/stockAssessmentTasks";
import { generateRoutinePurchaseTasks } from "../domains/purchasing/purchaseScheduleTasks";
import { generateRoutineJobInstances } from "../domains/tasks/routineGenerator";
import { runEscalationSweeper } from "../domains/tasks/sweeper";

// Helper for error logging
const logError = (taskName: string, error: unknown) => {
  console.error(`[CRON ERROR] ${taskName} failed:`, error instanceof Error ? error.message : error);
};

// 0. Minute-by-Minute Universal Escalation Sweeper
cron.schedule("* * * * *", async () => {
  try {
    const result = await runEscalationSweeper();
    const totalEscalated = result.escalatedMissedTasks + result.escalatedStagnantAudits;
    if (result.success && totalEscalated > 0) {
      console.log(`[CRON] Sweeper escalated ${totalEscalated} task(s).`);
    }
  } catch (error) {
    logError("Universal Escalation Sweeper", error);
  }
});

// 0.1 Minute-by-Minute Routine Task Generators
cron.schedule("* * * * *", async () => {
  try {
    const routineJobResult = await generateRoutineJobInstances();
    if (routineJobResult.success && routineJobResult.tasksCreated > 0) {
      console.log(`[CRON] Generated ${routineJobResult.tasksCreated} Routine Checklist Task(s).`);
    }
  } catch (error) {
    logError("Routine Checklist Tasks Generator", error);
  }

  try {
    const result = await generateRoutinePurchaseTasks();
    if (result.success && result.tasksCreated > 0) {
      console.log(`[CRON] Generated ${result.tasksCreated} Routine Purchase Task(s).`);
    }
  } catch (error) {
    logError("Routine Purchase Tasks Generator", error);
  }

  try {
    const { runAutoPunchOut } = await import("../domains/attendance/autoPunchOutService");
    const result = await runAutoPunchOut();
    if (result.success && result.punchedOutCount > 0) {
      console.log(`[CRON] Auto punched out ${result.punchedOutCount} employee(s).`);
    }
  } catch (error) {
    logError("Auto Punch-Out Scheduler", error);
  }

  try {
    const { processAllRunningCampaigns } = await import("../domains/marketing/campaignDispatcher");
    const result = await processAllRunningCampaigns();
    if (result.started > 0) {
      console.log(`[CRON] Resumed ${result.started} running WhatsApp marketing campaign(s).`);
    }
  } catch (error) {
    logError("WhatsApp Campaign Queue Sweeper", error);
  }
});

// 0.2 Hourly Task Engine Check for Daily Stock Assessment
cron.schedule("0 * * * *", async () => {
  console.log("[CRON] Checking for Scheduled Daily Stock Assessment Tasks...");
  try {
    const result = await generateDailyStockTasks();
    if (result.success && result.tasksCreated && result.tasksCreated > 0) {
      console.log(`[CRON] Daily Stock Tasks generated successfully. Count: ${result.tasksCreated}`);
    }
  } catch (error) {
    logError("Daily Stock Assessment Tasks", error);
  }
});

// 0.3 Automated TMBill Sales Synchronization (Checks every 5 minutes against each store's interval)
cron.schedule("*/5 * * * *", async () => {
  try {
    const { runTMBillAutoSync } = await import("../domains/integrations/tmbill-cron");
    await runTMBillAutoSync();
  } catch (error) {
    logError("TMBill Auto Sync", error);
  }

  try {
    const { processDueReportSchedules } = await import("../domains/platform/reports.service");
    const res = await processDueReportSchedules();
    if (res.processed > 0) {
      console.log(`[CRON] Dispatched ${res.processed} scheduled report digest(s).`);
    }
  } catch (error) {
    logError("Scheduled Report Digests", error);
  }
});

// 1. Monthly Accrual: Runs at 00:01 on the 1st of every month
// Minute: 1, Hour: 0, Day of Month: 1, Month: *, Day of Week: *
cron.schedule("1 0 1 * *", async () => {
  console.log("[CRON] Executing Monthly Leave Accruals...");
  try {
    const result = await runLeaveAccruals();
    if (result.success) {
      console.log("[CRON] Monthly Leave Accruals completed successfully.");
    } else {
      console.warn("[CRON] Monthly Leave Accruals completed with warnings/issues:", result);
    }
  } catch (error) {
    logError("Monthly Leave Accruals", error);
  }
});

// 2. Yearly Accrual: Runs at 00:01 on January 1st
// Minute: 1, Hour: 0, Day of Month: 1, Month: 1, Day of Week: *
cron.schedule("1 0 1 1 *", async () => {
  console.log("[CRON] Executing Yearly Leave Accruals...");
  try {
    const result = await runLeaveAccruals();
    if (result.success) {
      console.log("[CRON] Yearly Leave Accruals completed successfully.");
    } else {
      console.warn("[CRON] Yearly Leave Accruals completed with warnings/issues:", result);
    }
  } catch (error) {
    logError("Yearly Leave Accruals", error);
  }
});

// 3. Weekly Marketing Campaigns Runner: Runs every Monday at 09:00 AM
// Minute: 0, Hour: 9, Day of Month: *, Month: *, Day of Week: 1 (Monday)
cron.schedule("0 9 * * 1", async () => {
  console.log("[CRON] Executing Weekly Marketing Campaign Drips...");
  try {
    const { runMarketingCampaigns } = await import("../../scripts/run-marketing-campaigns");
    const result = await runMarketingCampaigns();
    if (result.success) {
      console.log("[CRON] Weekly Marketing Campaigns runner finished successfully.");
    }
  } catch (error) {
    logError("Marketing Campaigns Drips", error);
  }
});

// 4. Automated Lifecycle Marketing & Dynamic Drip Engine: Runs every Monday at 09:30 AM
cron.schedule("30 9 * * 1", async () => {
  console.log("[CRON] Executing KUAB Automated Lifecycle Drips...");
  try {
    const { runAutomatedLifecycleDrips } = await import("../../scripts/automated-lifecycle-drips");
    const result = await runAutomatedLifecycleDrips();
    if (result.success) {
      console.log(`[CRON] Automated Lifecycle Drips finished successfully. Evaluated: ${result.templatesEvaluated}, Enrolled: ${result.newAudiencesEnrolled}`);
    }
  } catch (error) {
    logError("Automated Lifecycle Drips Engine", error);
  }
});

console.log("[CRON] Workers initialized. Listening for scheduled tasks...");
