import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { purchaseOrders } from "@/db/schema";
import { auth } from "@/lib/auth";
import { eq } from "drizzle-orm";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth.api.getSession({ headers: req.headers });
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    const [updatedPo] = await db.update(purchaseOrders)
      .set({ status: 'pending_receipt', updatedAt: new Date() })
      .where(eq(purchaseOrders.id, id))
      .returning();

    if (!updatedPo) {
      return NextResponse.json({ error: "Not found or unauthorized" }, { status: 404 });
    }

    try {
      revalidatePath("/");
    } catch {
      // Ignore revalidation errors
    }

    return NextResponse.json({ message: "Marked as sent", po: updatedPo });
  } catch (error: any) {
    console.error("Error marking PO as sent:", error);
    return NextResponse.json(
      { error: error.message || "Internal server error" },
      { status: 500 }
    );
  }
}
