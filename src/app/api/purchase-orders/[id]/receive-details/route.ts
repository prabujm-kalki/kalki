import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { purchaseOrders, purchaseOrderLines, items, vendors } from "@/db/schema";
import { auth } from "@/lib/auth";
import { getSessionContext } from "@/domains/session/service";
import { eq, and, sql } from "drizzle-orm";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth.api.getSession({ headers: req.headers });
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: "PO ID is required" }, { status: 400 });
    }

    const context = await getSessionContext(session.user);
    const userOrgIds = context.scopes.map((s) => s.organizationId);

    const poQuery = await db
      .select({
        po: purchaseOrders,
        vendorName: vendors.name,
      })
      .from(purchaseOrders)
      .innerJoin(vendors, eq(purchaseOrders.vendorId, vendors.id))
      .where(eq(purchaseOrders.id, id))
      .limit(1);

    if (poQuery.length === 0) {
      return NextResponse.json({ error: "PO not found" }, { status: 404 });
    }

    const po = poQuery[0].po;
    if (!context.isOwner && !userOrgIds.includes(po.organizationId)) {
      return NextResponse.json({ error: "Unauthorized access to PO" }, { status: 403 });
    }

    const isPendingReview = po.status === "pending_approval" || po.status === "pending_review" || po.status === "draft";
    const lines = await db
      .select({
        line: purchaseOrderLines,
        itemName: items.nameEn,
        unit: items.unit,
        purchaseUnit: items.purchaseUnit,
        purchaseUnitConversion: items.purchaseUnitConversion,
      })
      .from(purchaseOrderLines)
      .innerJoin(items, eq(purchaseOrderLines.itemId, items.id))
      .where(
        isPendingReview
          ? eq(purchaseOrderLines.poId, id)
          : and(
              eq(purchaseOrderLines.poId, id),
              sql`CAST(${purchaseOrderLines.orderedQuantity} AS NUMERIC) > 0`
            )
      );

    // Fetch latest EOD closing stock snapshot for this location/vendor to display alongside suggested qty
    const closingStockMap = new Map<string, number>();
    try {
      const { taskInstances } = await import("@/db/schema");
      const { desc } = await import("drizzle-orm");
      const recentEodTasks = await db
        .select({ completionData: taskInstances.completionData })
        .from(taskInstances)
        .where(
          and(
            eq(taskInstances.organizationId, po.organizationId),
            eq(taskInstances.status, "completed"),
            sql`${taskInstances.contextData}->>'locationId' = ${po.locationId}`,
            sql`${taskInstances.completionData}->>'type' = 'eod_closing_stock'`
          )
        )
        .orderBy(desc(taskInstances.completedAt))
        .limit(10);

      for (const t of recentEodTasks) {
        const entries = (t.completionData as any)?.entries;
        if (Array.isArray(entries)) {
          for (const e of entries) {
            if (e?.itemId && !closingStockMap.has(e.itemId)) {
              closingStockMap.set(e.itemId, Number(e.closingStock ?? 0));
            }
          }
        }
      }
    } catch {
      // non-fatal
    }

    return NextResponse.json({
      po: po,
      vendorName: poQuery[0].vendorName,
      lines: lines.map(l => ({
        ...l.line,
        itemName: l.itemName,
        unit: l.unit,
        purchaseUnit: l.purchaseUnit,
        purchaseUnitConversion: l.purchaseUnitConversion ? Number(l.purchaseUnitConversion) : null,
        unitOfMeasure: l.purchaseUnit || l.unit || "",
        eodClosingStock: closingStockMap.has(l.line.itemId) ? closingStockMap.get(l.line.itemId) : null,
      }))
    });
  } catch (error: any) {
    console.error("Error fetching PO receive details:", error);
    return NextResponse.json(
      { error: error.message || "Internal server error" },
      { status: 500 }
    );
  }
}
