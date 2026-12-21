import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { taskInstances, taskAuditLogs } from "@/db/schema";
import { requireAuthenticatedUser, isGlobalUser } from "@/lib/authorization";

/**
 * Allows global users (Owners / Organization-wide roles) to skip stale or unwanted routine tasks
 * without creating dummy purchase orders.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireAuthenticatedUser(req);
    if (!actor) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: taskId } = await props.params;
    const [task] = await db.select().from(taskInstances).where(eq(taskInstances.id, taskId)).limit(1);
    if (!task) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    const allowed = await isGlobalUser(actor.id, task.organizationId);
    if (!allowed) {
      return NextResponse.json({ error: "Only global users can skip routine tasks." }, { status: 403 });
    }

    if (task.status === "completed" || task.status === "skipped" || task.status === "cancelled") {
      return NextResponse.json({ success: true, alreadyClosed: true });
    }

    let reason = "Skipped by global user";
    try {
      const body = await req.json();
      if (typeof body?.reason === "string" && body.reason.trim()) {
        reason = body.reason.trim();
      }
    } catch {
      // Optional body
    }

    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(taskInstances)
        .set({
          status: "skipped",
          completedAt: now,
          updatedAt: now,
          completionData: {
            skippedBy: actor.id,
            skippedAt: now.toISOString(),
            reason,
          },
        })
        .where(eq(taskInstances.id, taskId));

      await tx.insert(taskAuditLogs).values({
        organizationId: task.organizationId,
        taskInstanceId: task.id,
        action: "skipped",
        actorUserId: actor.id,
        metadata: {
          previousStatus: task.status,
          reason,
        },
      });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Failed to skip task:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
