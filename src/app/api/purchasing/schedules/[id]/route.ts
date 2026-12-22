import { NextResponse } from "next/server";
import { db } from "@/db";
import { purchaseSchedules, taskInstances } from "@/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const {
      organizationId,
      locationId,
      vendorId,
      responsibleRoleId,
      reviewRoleId,
      billReviewRoleId,
      frequencyRule,
      reminderTime,
      displayLabel,
      priority,
      taskDefinitionId,
      skipPo,
    } = body;

    if (!responsibleRoleId) {
      return NextResponse.json({ error: "Responsible Role is strictly required to prevent orphaned tasks." }, { status: 400 });
    }

    const normalizedDisplayLabel =
      typeof displayLabel === "string" && displayLabel.trim() ? displayLabel.trim() : null;

    const [updated] = await db
      .update(purchaseSchedules)
      .set({
        organizationId,
        locationId,
        vendorId,
        responsibleRoleId,
        reviewRoleId: reviewRoleId || null,
        billReviewRoleId: billReviewRoleId || null,
        frequencyRule,
        reminderTime,
        displayLabel: normalizedDisplayLabel,
        priority: priority || "medium",
        taskDefinitionId: taskDefinitionId || null,
        ...(typeof skipPo === "boolean" ? { skipPo } : {}),
        updatedAt: new Date(),
      })
      .where(eq(purchaseSchedules.id, id))
      .returning();

    // Sync currently open task instances for this schedule so existing batches reflect the new displayLabel
    const openTasks = await db
      .select({ id: taskInstances.id, contextData: taskInstances.contextData })
      .from(taskInstances)
      .where(
        and(
          inArray(taskInstances.status, ["pending", "in_progress", "overdue", "audit_pending"]),
          sql`${taskInstances.contextData}->>'scheduleId' = ${id}`
        )
      );

    for (const t of openTasks) {
      const prevCtx = (t.contextData as Record<string, any>) || {};
      const nextCtx: Record<string, any> = {
        ...prevCtx,
        displayLabel: normalizedDisplayLabel,
        ...(normalizedDisplayLabel ? { title: normalizedDisplayLabel } : {}),
      };
      await db
        .update(taskInstances)
        .set({ contextData: nextCtx })
        .where(eq(taskInstances.id, t.id));
    }

    return NextResponse.json({ success: true, schedule: updated });
  } catch (error: any) {
    console.error("Failed to update schedule:", error);
    return NextResponse.json(
      { error: "Internal Server Error", details: error.message },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    await db
      .delete(purchaseSchedules)
      .where(eq(purchaseSchedules.id, id));

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("Failed to delete schedule:", error);
    return NextResponse.json(
      { error: "Internal Server Error", details: error.message },
      { status: 500 }
    );
  }
}
